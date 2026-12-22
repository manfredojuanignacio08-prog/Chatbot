// Almacén en el navegador: chats, proyectos y plugins de cada persona, en su propio IndexedDB.
// Si IndexedDB no está disponible (o falla al abrir) usa memoria con la misma interfaz.
//
// Chat: { id, proyectoId, titulo, fijado, noLeido, archivado, modelo ('auto' o el id elegido),
// anclado (id de un mensaje o null), artefactos: [{ id, mensajeId, nombre, lenguaje, codigo,
// lineas, modelo? }] (los de la rama que se ve), mensajes, creado, actualizado }. "mensajes" es el camino que se ve; un mensaje con ramas suma
// versiones: [{ texto, ...campos de esa versión, siguientes?: [mensajes] }] y version (la que se
// ve, cuyos campos también están en el mensaje). "siguientes" guarda la continuación de cada
// versión que no se ve. Un mensaje archivado lleva archivado: true. Los chats guardados antes de
// estos campos se leen igual: listar y obtener completan modelo, anclado, artefactos, fijado,
// noLeido y archivado.
//
// rev: cambia en cada guardado de un chat (los de antes no lo traen: vale 0). Quien guarda dice de qué
// copia partió; si otra pestaña lo cambió en el medio, se unen las dos (unir.js), y si lo borró no se lo
// vuelve a crear. Todo en una sola transacción. Después de cada cambio se avisa a las otras pestañas.
//
// Plugin (desde la versión 2 de la base): los de GitHub y los propios se guardan enteros, { id, origen:
// 'github' | 'propio', nombre, descripcion, instrucciones, ejemplos?, repo?, ruta?, licencia?, tipo?,
// recortado?, instalado, activo, creado, actualizado }. De los del paquete solo se guarda si la persona
// los desinstaló o los prendió: { id, origen: 'quantum', instalado, activo }.
import { t } from './textos.js';
import { avisarPestanas } from './pestanas.js';
import { unirChats } from './unir.js';
import { enUnaLinea, limpiarTexto, MAX_DESCRIPCION, MAX_INSTRUCCIONES_PLUGIN, MAX_NOMBRE_PLUGIN, textoCompleto } from './skill.js';

const NOMBRE_BD = 'quantum';
const VERSION_BD = 2; // la 2 suma los plugins

// Importar: tope de tamaño (se mira antes de leer el archivo) y de cantidad.
// Exportar avisa si la copia lo pasa: así nadie borra todo confiando en un archivo que no va a entrar.
export const MAX_BYTES_IMPORTAR = 200 * 1024 * 1024;
const MAX_PROYECTOS = 20000;
const MAX_CHATS = 200000;
const MAX_PLUGINS_GUARDADOS = 5000;
const TIENDAS = ['proyectos', 'chats', 'plugins'];
const MAX_PROFUNDIDAD = 400; // versiones dentro de versiones
// Las instrucciones de un proyecto: el mismo tope que acepta el Worker (src/chat.js). La página del
// proyecto lo usa también como maxlength de lo que se escribe.
export const MAX_INSTRUCCIONES = 4000;
// Títulos de chats y nombres de proyectos: lo más largo que guarda la app (cambiar el nombre en la
// barra, una rama de una rama...). Lo que se importa más largo se recorta, no se rechaza.
export const MAX_NOMBRE = 200;
const ROLES = new Set(['usuario', 'asistente']); // los únicos que escribe la app
// Claves que se sacan al leer el archivo, estén donde estén: nunca llegan a un objeto de la app.
const CLAVES_PELIGROSAS = new Set(['__proto__', 'constructor', 'prototype']);

// ---------- Utilidades ----------

// Recorta un título o un nombre a max caracteres (unidades de UTF-16, como maxlength), con "…" al
// final si no entraba. Si el corte cae en medio de un emoji (un par de UTF-16), corta antes del par:
// nunca deja medio carácter, que se vería como "�".
export function acortar(texto, max = MAX_NOMBRE) {
  const s = String(texto ?? '');
  if (s.length <= max) return s;
  let corte = s.slice(0, max - 1);
  if (/[\uD800-\uDBFF]$/.test(corte)) corte = corte.slice(0, -1);
  return `${corte.trimEnd()}…`;
}

function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

// Busca en los mensajes, en sus otras versiones y en lo que siguió a cada una.
function hayTexto(mensajes, consulta) {
  return (Array.isArray(mensajes) ? mensajes : []).some((m) => normalizar(m?.texto).includes(consulta)
    || (Array.isArray(m?.versiones) && m.versiones.some((v) => normalizar(v?.texto).includes(consulta)
      || hayTexto(v?.siguientes, consulta))));
}

function coincide(chat, consulta) {
  return normalizar(chat.titulo).includes(consulta) || hayTexto(chat.mensajes, consulta);
}

// Completa los campos que no tenían los chats viejos, sin tocar el resto.
function completarChat(chat) {
  return {
    ...chat,
    modelo: typeof chat.modelo === 'string' && chat.modelo ? chat.modelo : 'auto',
    anclado: chat.anclado ?? null,
    fijado: chat.fijado === true,
    noLeido: chat.noLeido === true,
    archivado: chat.archivado === true,
    artefactos: Array.isArray(chat.artefactos) ? chat.artefactos : [],
    mensajes: Array.isArray(chat.mensajes) ? chat.mensajes : [],
  };
}

const revDe = (chat) => (Number.isSafeInteger(chat?.rev) ? chat.rev : 0);
// Con la hora, un mismo número es siempre el mismo guardado, también si en el medio se borró e importó.
const revNuevo = (...copias) => Math.max(Date.now(), ...copias.map((c) => revDe(c) + 1));

function ordenar(chats) {
  return chats.sort(
    (a, b) => Number(Boolean(b.fijado)) - Number(Boolean(a.fijado)) || (b.actualizado || 0) - (a.actualizado || 0),
  );
}

function pedir(peticion) {
  return new Promise((resolver, rechazar) => {
    peticion.onsuccess = () => resolver(peticion.result);
    peticion.onerror = () => rechazar(peticion.error);
  });
}

function transaccion(bd, tiendas, modo, trabajo) {
  return new Promise((resolver, rechazar) => {
    const tx = bd.transaction(tiendas, modo);
    let resultado;
    tx.oncomplete = () => resolver(resultado);
    tx.onabort = () => rechazar(tx.error || new Error('Se canceló la operación en el almacén.'));
    Promise.resolve(trabajo(tx)).then((r) => { resultado = r; }, (e) => {
      rechazar(e);
      try { tx.abort(); } catch { /* ya terminó */ }
    });
  });
}

// Un chat importado de un proyecto que no existe (ni acá ni en el archivo) queda sin proyecto.
function sinHuerfanos(chats, proyectosValidos) {
  return chats.map((c) => (c.proyectoId != null && !proyectosValidos.has(c.proyectoId) ? { ...c, proyectoId: null } : c));
}

// ---------- Soportes: IndexedDB y memoria ----------
// Cada soporte ofrece: todos(tienda), uno(tienda, id), poner(tienda, obj),
// modificar(tienda, id, fn) (lee, y guarda lo que devuelva fn(lo que hay o null); undefined no toca nada y
// null lo borra: nadie se mete en el medio), vaciar() (todo), quitarProyecto(id) y
// sumar({ proyectos, chats, plugins }) -> conteos de lo añadido.

function soporteIndexedDB(bd) {
  return {
    todos: (tienda) => transaccion(bd, tienda, 'readonly', (tx) => pedir(tx.objectStore(tienda).getAll())),
    uno: (tienda, id) => transaccion(bd, tienda, 'readonly', (tx) => pedir(tx.objectStore(tienda).get(id))),
    poner: (tienda, obj) => transaccion(bd, tienda, 'readwrite', (tx) => pedir(tx.objectStore(tienda).put(obj))),
    modificar: (tienda, id, fn) => transaccion(bd, tienda, 'readwrite', async (tx) => {
      const lugar = tx.objectStore(tienda);
      const nuevo = fn((await pedir(lugar.get(id))) ?? null);
      if (nuevo === null) await pedir(lugar.delete(id));
      else if (nuevo !== undefined) await pedir(lugar.put(nuevo));
    }),
    vaciar: () => transaccion(bd, TIENDAS, 'readwrite', (tx) => Promise.all(TIENDAS.map((x) => pedir(tx.objectStore(x).clear())))),
    quitarProyecto: (id) => transaccion(bd, ['proyectos', 'chats'], 'readwrite', async (tx) => {
      tx.objectStore('proyectos').delete(id);
      const chats = await pedir(tx.objectStore('chats').index('proyectoId').getAll(id));
      for (const c of chats) tx.objectStore('chats').put({ ...c, proyectoId: null, rev: revNuevo(c) });
    }),
    // Todo en una transacción: o entra lo nuevo entero o no entra nada.
    sumar: ({ proyectos, chats, plugins }) => transaccion(bd, TIENDAS, 'readwrite', async (tx) => {
      const conteo = { proyectos: 0, chats: 0, plugins: 0, repetidos: { proyectos: 0, chats: 0, plugins: 0 } };
      const existentes = await pedir(tx.objectStore('proyectos').getAllKeys());
      const validos = new Set([...existentes, ...proyectos.map((p) => p.id)]);
      const intentos = [];
      for (const [tienda, lista] of [['proyectos', proyectos], ['chats', sinHuerfanos(chats, validos)], ['plugins', plugins]]) {
        for (const obj of lista) {
          intentos.push(new Promise((resolver, rechazar) => {
            const peticion = tx.objectStore(tienda).add(obj);
            peticion.onsuccess = () => { conteo[tienda] += 1; resolver(); };
            peticion.onerror = (evento) => {
              if (peticion.error && peticion.error.name === 'ConstraintError') {
                evento.preventDefault(); // ya existía: no se pisa, se cuenta como repetido
                conteo.repetidos[tienda] += 1;
                resolver();
              } else rechazar(peticion.error);
            };
          }));
        }
      }
      await Promise.all(intentos);
      return conteo;
    }),
  };
}

function soporteMemoria() {
  const tiendas = { proyectos: new Map(), chats: new Map(), plugins: new Map() };
  return {
    todos: async (tienda) => [...tiendas[tienda].values()].map((o) => structuredClone(o)),
    uno: async (tienda, id) => (tiendas[tienda].has(id) ? structuredClone(tiendas[tienda].get(id)) : undefined),
    poner: async (tienda, obj) => { tiendas[tienda].set(obj.id, structuredClone(obj)); },
    modificar: async (tienda, id, fn) => {
      const nuevo = fn(tiendas[tienda].has(id) ? structuredClone(tiendas[tienda].get(id)) : null);
      if (nuevo === null) tiendas[tienda].delete(id);
      else if (nuevo !== undefined) tiendas[tienda].set(id, structuredClone(nuevo));
    },
    vaciar: async () => {
      for (const tienda of TIENDAS) tiendas[tienda].clear();
    },
    quitarProyecto: async (id) => {
      tiendas.proyectos.delete(id);
      for (const c of tiendas.chats.values()) if (c.proyectoId === id) Object.assign(c, { proyectoId: null, rev: revNuevo(c) });
    },
    sumar: async ({ proyectos, chats, plugins }) => {
      const conteo = { proyectos: 0, chats: 0, plugins: 0, repetidos: { proyectos: 0, chats: 0, plugins: 0 } };
      const validos = new Set([...tiendas.proyectos.keys(), ...proyectos.map((p) => p.id)]);
      for (const [tienda, lista] of [['proyectos', proyectos], ['chats', sinHuerfanos(chats, validos)], ['plugins', plugins]]) {
        for (const obj of lista) {
          if (tiendas[tienda].has(obj.id)) {
            conteo.repetidos[tienda] += 1;
            continue;
          }
          tiendas[tienda].set(obj.id, structuredClone(obj));
          conteo[tienda] += 1;
        }
      }
      return conteo;
    },
  };
}

function abrirIndexedDB() {
  return new Promise((resolver, rechazar) => {
    let peticion;
    try {
      peticion = indexedDB.open(NOMBRE_BD, VERSION_BD);
    } catch (error) {
      rechazar(error);
      return;
    }
    peticion.onupgradeneeded = () => {
      const bd = peticion.result;
      if (!bd.objectStoreNames.contains('proyectos')) bd.createObjectStore('proyectos', { keyPath: 'id' });
      if (!bd.objectStoreNames.contains('chats')) {
        bd.createObjectStore('chats', { keyPath: 'id' }).createIndex('proyectoId', 'proyectoId');
      }
      if (!bd.objectStoreNames.contains('plugins')) bd.createObjectStore('plugins', { keyPath: 'id' });
    };
    peticion.onsuccess = () => {
      const bd = peticion.result;
      bd.onversionchange = () => bd.close();
      resolver(bd);
    };
    peticion.onerror = () => rechazar(peticion.error);
    peticion.onblocked = () => rechazar(new Error('La base de datos está bloqueada por otra pestaña.'));
  });
}

// ---------- Interfaz común ----------

// ---- validar lo que se importa ----
// El archivo puede venir de cualquier lado: se revisa la forma de todo lo que la app lee después
// (los textos se muestran siempre con textContent o pasan por renderizarMarkdown). Si algo no
// cierra, no entra nada.

export class ErrorDeImportacion extends Error {}
const fallar = (clave, ...args) => { throw new ErrorDeImportacion(t(`datos.${clave}`, ...args)); };

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const esId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 200;
const esTexto = (v) => typeof v === 'string';
const esNumero = (v) => typeof v === 'number' && Number.isFinite(v);
const esBool = (v) => typeof v === 'boolean';
const opcional = (v, prueba) => v === undefined || v === null || prueba(v);

// Campos de un mensaje (o de una de sus versiones) que, si están, tienen que ser de ese tipo.
const CAMPOS_MENSAJE = {
  modelo: esTexto, motivo: esTexto, razonamiento: esTexto, pedido: esTexto, origen: esTexto, intencion: esTexto,
  valoracion: esTexto, fecha: esNumero, ms: esNumero, cortado: esBool, detenido: esBool, archivado: esBool,
  donde: esTexto, casa: esBool, recortado: esBool, propiaFallo: esTexto, error: esObjeto,
};
// Los de error: uno que no es de su tipo se saca, no hace rechazar el archivo.
const CAMPOS_ERROR = {
  tipo: esTexto, mensaje: esTexto, estado: esNumero, proveedor: esTexto, limite: esNumero, usados: esNumero, modelo: esTexto,
  hoy: esBool, renueva: esTexto, esperaMin: esNumero, propiaFallo: esBool, tuParte: esBool, motivo: esTexto,
};

function camposBien(obj) {
  return Object.entries(CAMPOS_MENSAJE).every(([k, prueba]) => opcional(obj[k], prueba));
}

function versionBien(v, profundidad) {
  return esObjeto(v) && esTexto(v.texto) && camposBien(v)
    && (v.siguientes === undefined || (Array.isArray(v.siguientes) && v.siguientes.every((m) => mensajeBien(m, profundidad + 1))));
}

function mensajeBien(m, profundidad = 0) {
  if (profundidad > MAX_PROFUNDIDAD) return false;
  if (!esObjeto(m) || !esId(m.id) || !ROLES.has(m.rol) || !esTexto(m.texto) || !camposBien(m)) return false;
  if (m.versiones === undefined) return true;
  return Array.isArray(m.versiones) && m.versiones.every((v) => versionBien(v, profundidad))
    && opcional(m.version, Number.isInteger);
}

// Deja en error solo los campos que la app conoce y con su tipo, también en las otras versiones.
export function limpiarErrores(m) {
  if (esObjeto(m.error)) {
    m.error = Object.fromEntries(Object.entries(CAMPOS_ERROR).filter(([k, prueba]) => prueba(m.error[k])).map(([k]) => [k, m.error[k]]));
    m.error.tipo ??= 'proveedor';
  } else delete m.error;
  for (const v of Array.isArray(m.versiones) ? m.versiones : []) {
    if (!esObjeto(v)) continue;
    limpiarErrores(v);
    if (Array.isArray(v.siguientes)) v.siguientes.filter(esObjeto).forEach(limpiarErrores);
  }
}

const artefactoBien = (a) => esObjeto(a) && esId(a.id) && esTexto(a.nombre) && esTexto(a.codigo)
  && opcional(a.lenguaje, esTexto) && opcional(a.lineas, esNumero) && opcional(a.mensajeId, esTexto) && opcional(a.modelo, esTexto);

// Cada id de mensaje aparece una sola vez en todo el chat: en lo que se ve y en las otras ramas.
function idsUnicos(mensajes, vistos = new Set()) {
  for (const m of mensajes) {
    if (vistos.has(m.id)) return false;
    vistos.add(m.id);
    for (const v of m.versiones ?? []) if (v.siguientes && !idsUnicos(v.siguientes, vistos)) return false;
  }
  return true;
}

const textoHasta = (max) => (v) => esTexto(v) && v.length <= max;

const proyectoBien = (p) => esObjeto(p) && esId(p.id) && esTexto(p.nombre)
  && opcional(p.instrucciones, textoHasta(MAX_INSTRUCCIONES)) && opcional(p.creado, esNumero) && opcional(p.actualizado, esNumero);

const chatBien = (c) => esObjeto(c) && esId(c.id) && esTexto(c.titulo)
  && opcional(c.proyectoId, esId) && opcional(c.modelo, esTexto) && opcional(c.anclado, esTexto)
  && opcional(c.fijado, esBool) && opcional(c.noLeido, esBool) && opcional(c.archivado, esBool)
  && opcional(c.creado, esNumero) && opcional(c.actualizado, esNumero)
  && Array.isArray(c.mensajes) && c.mensajes.every((m) => mensajeBien(m)) && idsUnicos(c.mensajes)
  && opcional(c.artefactos, (lista) => Array.isArray(lista) && lista.every(artefactoBien));

// Un plugin de una copia pudo escribirlo cualquiera: se revisa entero y pasan solo los campos que se
// conocen (el repo arma un link a GitHub), sin caracteres escondidos. Llega siempre apagado: lo prende la
// persona. El id dice de dónde es: así ninguno se hace pasar por uno del paquete.
const ID_PLUGIN = /^[a-z0-9][a-z0-9-]{0,119}$/i;
const REPO_PLUGIN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,38}\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;
const PREFIJOS_PLUGIN = { propio: 'mio-', github: 'gh-' };
const TIPOS_PLUGIN = new Set(['skill', 'comando']);

function pluginBien(p) {
  if (!esObjeto(p) || typeof p.id !== 'string' || !ID_PLUGIN.test(p.id)) return false;
  if (!opcional(p.instalado, esBool) || !opcional(p.activo, esBool)) return false;
  if (p.origen === 'quantum') return true;
  return Object.hasOwn(PREFIJOS_PLUGIN, p.origen) && p.id.startsWith(PREFIJOS_PLUGIN[p.origen])
    && (p.origen !== 'github' || (esTexto(p.repo) && REPO_PLUGIN.test(p.repo)))
    && textoHasta(MAX_NOMBRE_PLUGIN)(p.nombre) && enUnaLinea(p.nombre, MAX_NOMBRE_PLUGIN) !== '' && opcional(p.descripcion, textoHasta(MAX_DESCRIPCION))
    && esTexto(p.instrucciones) && limpiarTexto(p.instrucciones) !== '' && opcional(p.ejemplos, esTexto)
    && textoCompleto(p).length <= MAX_INSTRUCCIONES_PLUGIN
    && opcional(p.ruta, textoHasta(1000)) && opcional(p.licencia, textoHasta(80)) && opcional(p.recortado, esBool)
    && opcional(p.creado, esNumero) && opcional(p.actualizado, esNumero);
}

function limpiarPlugin(p) {
  const base = { id: p.id, origen: p.origen, instalado: p.instalado !== false, activo: false };
  if (p.origen === 'quantum') return base;
  Object.assign(base, {
    nombre: enUnaLinea(p.nombre, MAX_NOMBRE_PLUGIN), descripcion: enUnaLinea(p.descripcion, MAX_DESCRIPCION),
    instrucciones: limpiarTexto(p.instrucciones), creado: p.creado ?? 0, actualizado: p.actualizado ?? 0,
  });
  const ejemplos = limpiarTexto(p.ejemplos);
  if (ejemplos) base.ejemplos = ejemplos;
  if (p.recortado) base.recortado = true;
  if (p.origen === 'github') {
    Object.assign(base, { repo: p.repo, ruta: p.ruta ?? '', licencia: p.licencia ?? null, tipo: TIPOS_PLUGIN.has(p.tipo) ? p.tipo : 'skill' });
  }
  return base;
}

// Si un id viene más de una vez en el archivo, entra el primero y los otros se cuentan aparte.
function sinDuplicados(lista) {
  const vistos = new Set();
  const unicos = lista.filter((o) => !vistos.has(o.id) && vistos.add(o.id));
  return [unicos, lista.length - unicos.length];
}

async function leerImportacion(archivo) {
  if (!archivo || typeof archivo.text !== 'function') fallar('noLeido');
  if (archivo.size > MAX_BYTES_IMPORTAR) fallar('grande', MAX_BYTES_IMPORTAR / 1024 / 1024);
  let texto;
  try {
    texto = await archivo.text();
  } catch {
    fallar('noLeido');
  }
  let datos;
  try {
    datos = JSON.parse(texto, (clave, valor) => (CLAVES_PELIGROSAS.has(clave) ? undefined : valor));
  } catch (error) {
    // Anidado más hondo de lo que se puede recorrer: es JSON, pero no una copia de Quantum.
    fallar(error instanceof RangeError ? 'formato' : 'noJson');
  }
  if (!esObjeto(datos) || datos.version !== 1) fallar('version');
  const proyectos = datos.proyectos ?? [];
  const chats = datos.chats ?? [];
  const plugins = datos.plugins ?? []; // las copias de antes de los plugins no los traen
  if (![proyectos, chats, plugins].every(Array.isArray)) fallar('formato');
  if (proyectos.length > MAX_PROYECTOS || chats.length > MAX_CHATS || plugins.length > MAX_PLUGINS_GUARDADOS) fallar('demasiados');
  if (!proyectos.every(proyectoBien) || !chats.every(chatBien) || !plugins.every(pluginBien)) fallar('formato');
  const [proyectosUnicos, proyectosDuplicados] = sinDuplicados(proyectos.map((p) => (
    p.nombre.length > MAX_NOMBRE ? { ...p, nombre: acortar(p.nombre) } : p)));
  for (const c of chats) c.mensajes.forEach(limpiarErrores);
  // El rev del archivo no sirve: esta copia es un guardado nuevo de ese chat.
  const rev = Date.now();
  const [chatsUnicos, chatsDuplicados] = sinDuplicados(chats.map((c) => ({ ...c, rev, titulo: acortar(c.titulo) })));
  const [pluginsUnicos, pluginsDuplicados] = sinDuplicados(plugins.map(limpiarPlugin));
  return {
    proyectos: proyectosUnicos, chats: chatsUnicos, plugins: pluginsUnicos,
    duplicados: { proyectos: proyectosDuplicados, chats: chatsDuplicados, plugins: pluginsDuplicados },
  };
}

function crearAlmacen(soporte, persistente) {
  // Solo si se guarda de verdad: lo que está en la memoria de una pestaña no lo ven las otras.
  const avisar = (mensaje) => { if (persistente) avisarPestanas(mensaje); };
  const conAviso = async (trabajo, mensaje) => {
    const r = await trabajo;
    avisar(mensaje);
    return r;
  };
  // Cambia campos de lo que hay ahora, sin pisar los demás. Devuelve cómo quedó, o null si ya no está
  // (otra pestaña lo borró) y no vino siFalta.
  const cambiarEn = async (tienda, id, cambios, siFalta = null) => {
    let quedo = null;
    await soporte.modificar(tienda, id, (hay) => {
      const antes = hay ?? siFalta;
      quedo = antes ? { ...antes, ...cambios } : null;
      return quedo ?? undefined;
    });
    if (quedo) avisar({ que: tienda });
    return quedo;
  };
  return {
    persistente,
    proyectos: {
      listar: async () => (await soporte.todos('proyectos')).sort((a, b) => (b.actualizado || 0) - (a.actualizado || 0)),
      guardar: (proyecto) => conAviso(soporte.poner('proyectos', proyecto), { que: 'proyectos' }),
      cambiar: (id, cambios) => cambiarEn('proyectos', id, cambios),
      borrar: (id) => conAviso(soporte.quitarProyecto(id), { que: 'proyectos' }),
    },
    chats: {
      // proyectoId: undefined todos, null sin proyecto, o ese proyecto. archivados: undefined
      // todos, false sin los archivados, true solo los archivados.
      async listar({ proyectoId, buscar, archivados } = {}) {
        let chats = await soporte.todos('chats');
        if (proyectoId !== undefined) chats = chats.filter((c) => (c.proyectoId ?? null) === proyectoId);
        if (archivados !== undefined) chats = chats.filter((c) => (c.archivado === true) === archivados);
        const consulta = normalizar(buscar).trim();
        if (consulta) chats = chats.filter((c) => coincide(c, consulta));
        return ordenar(chats.map(completarChat));
      },
      async obtener(id) {
        if (typeof id !== 'string' || !id) return null;
        const chat = await soporte.uno('chats', id);
        return chat ? completarChat(chat) : null;
      },
      // base: la copia de la que partió quien guarda (lo último que leyó o guardó); sin base es un chat
      // nuevo, o uno que se devuelve. Devuelve { chat, unido }: lo que quedó guardado y si hubo que unirlo
      // con lo de otra pestaña. chat: null si ya no está (lo borraron): no se lo vuelve a crear.
      // fijos: ver unirChats(). alUnir(chat): completa lo que sale de los mensajes, si cambiaron.
      async guardar(chat, { base = null, fijos = [], alUnir = null } = {}) {
        let guardado = null;
        let unido = false;
        await soporte.modificar('chats', chat.id, (hay) => {
          if (base && !hay) return undefined;
          let nuevo = chat;
          if (hay && !(base && revDe(base) === revDe(hay))) {
            nuevo = unirChats(base, completarChat(chat), completarChat(hay), { fijos });
            alUnir?.(nuevo);
            unido = true;
          }
          guardado = { ...nuevo, rev: revNuevo(hay, base) };
          return guardado;
        });
        if (guardado) avisar({ que: 'chats', id: chat.id });
        return { chat: guardado, unido };
      },
      // Devuelve lo que había, para poder deshacer: también lo último que guardó otra pestaña.
      async borrar(id) {
        let habia = null;
        await soporte.modificar('chats', id, (hay) => {
          habia = hay && completarChat(hay);
          return null;
        });
        if (habia) avisar({ que: 'chats', id });
        return habia;
      },
    },
    plugins: {
      listar: async () => (await soporte.todos('plugins')).sort((a, b) => (a.creado || 0) - (b.creado || 0)),
      guardar: (plugin) => conAviso(soporte.poner('plugins', plugin), { que: 'plugins' }),
      cambiar: (id, cambios, siFalta) => cambiarEn('plugins', id, cambios, siFalta),
      borrar: (id) => conAviso(soporte.modificar('plugins', id, () => null), { que: 'plugins' }),
    },
    // "Borrar todo" de Configuración: chats, proyectos y plugins, en una sola transacción.
    borrarTodo: () => conAviso(soporte.vaciar(), { que: 'todo' }),
    // enMemoria: [{ chat, base }] de los chats abiertos. Lo que no se pudo guardar también va en la copia.
    async exportar({ enMemoria = [] } = {}) {
      const [proyectos, chats, plugins] = await Promise.all(TIENDAS.map((x) => soporte.todos(x)));
      const todos = new Map(chats.map((c) => [c.id, c]));
      for (const { chat, base } of enMemoria) {
        const hay = todos.get(chat.id);
        if (base && !hay) continue; // lo borraron
        todos.set(chat.id, hay && !(base && revDe(base) === revDe(hay)) ? unirChats(base, completarChat(chat), completarChat(hay)) : chat);
      }
      // De a un chat por vez: un solo texto con todo puede pasar el largo máximo del navegador.
      const partes = [`{"version":1,"proyectos":${JSON.stringify(proyectos)},"plugins":${JSON.stringify(plugins)},"chats":[`];
      for (const c of todos.values()) partes.push(partes.length > 1 ? ',' : '', JSON.stringify(c));
      return new Blob([...partes, ']}'], { type: 'application/json' });
    },
    // Suma lo del archivo sin pisar nada. Devuelve { proyectos, chats, plugins, repetidos, duplicados }:
    // lo que se sumó, lo que ya estaba (un id que ya existe se deja como está) y lo que venía más
    // de una vez en el mismo archivo (entra la primera), estos dos como { proyectos, chats, plugins }.
    async importar(archivo) {
      const { duplicados, ...nuevo } = await leerImportacion(archivo);
      return { ...(await conAviso(soporte.sumar(nuevo), { que: 'todo' })), duplicados };
    },
  };
}

// El almacén que usa la app: uno solo para todos los módulos (sin IndexedDB, la memoria es una sola).
let deLaApp = null;
export function almacenDeLaApp() {
  if (!deLaApp) deLaApp = abrirAlmacen();
  return deLaApp;
}

export async function abrirAlmacen() {
  if (typeof indexedDB !== 'undefined' && indexedDB) {
    try {
      return crearAlmacen(soporteIndexedDB(await abrirIndexedDB()), true);
    } catch {
      // Cae a memoria: la persona puede chatear aunque no se guarde nada.
    }
  }
  return crearAlmacen(soporteMemoria(), false);
}
