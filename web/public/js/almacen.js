// Almacén en el navegador: chats y proyectos de cada persona, en su propio IndexedDB.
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
import { t } from './textos.js';

const NOMBRE_BD = 'quantum';
const VERSION_BD = 1;

// Importar: tope de tamaño (se mira antes de leer el archivo) y de cantidad.
export const MAX_BYTES_IMPORTAR = 20 * 1024 * 1024;
const MAX_PROYECTOS = 1000;
const MAX_CHATS = 20000;
const MAX_PROFUNDIDAD = 64; // versiones dentro de versiones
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
// Cada soporte ofrece: todos(tienda), uno(tienda, id), poner(tienda, obj), quitar(tienda, id),
// vaciar() (todos los chats y proyectos), quitarProyecto(id) y sumar({ proyectos, chats }) ->
// conteos de lo añadido.

function soporteIndexedDB(bd) {
  return {
    todos: (tienda) => transaccion(bd, tienda, 'readonly', (tx) => pedir(tx.objectStore(tienda).getAll())),
    uno: (tienda, id) => transaccion(bd, tienda, 'readonly', (tx) => pedir(tx.objectStore(tienda).get(id))),
    poner: (tienda, obj) => transaccion(bd, tienda, 'readwrite', (tx) => pedir(tx.objectStore(tienda).put(obj))),
    quitar: (tienda, id) => transaccion(bd, tienda, 'readwrite', (tx) => pedir(tx.objectStore(tienda).delete(id))),
    vaciar: () => transaccion(bd, ['proyectos', 'chats'], 'readwrite', (tx) => Promise.all([
      pedir(tx.objectStore('proyectos').clear()), pedir(tx.objectStore('chats').clear()),
    ])),
    quitarProyecto: (id) => transaccion(bd, ['proyectos', 'chats'], 'readwrite', async (tx) => {
      tx.objectStore('proyectos').delete(id);
      const chats = await pedir(tx.objectStore('chats').index('proyectoId').getAll(id));
      for (const c of chats) tx.objectStore('chats').put({ ...c, proyectoId: null });
    }),
    // Todo en una transacción: o entra lo nuevo entero o no entra nada.
    sumar: ({ proyectos, chats }) => transaccion(bd, ['proyectos', 'chats'], 'readwrite', async (tx) => {
      const conteo = { proyectos: 0, chats: 0, repetidos: { proyectos: 0, chats: 0 } };
      const existentes = await pedir(tx.objectStore('proyectos').getAllKeys());
      const validos = new Set([...existentes, ...proyectos.map((p) => p.id)]);
      const intentos = [];
      for (const [tienda, lista] of [['proyectos', proyectos], ['chats', sinHuerfanos(chats, validos)]]) {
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
  const tiendas = { proyectos: new Map(), chats: new Map() };
  return {
    todos: async (tienda) => [...tiendas[tienda].values()].map((o) => structuredClone(o)),
    uno: async (tienda, id) => (tiendas[tienda].has(id) ? structuredClone(tiendas[tienda].get(id)) : undefined),
    poner: async (tienda, obj) => { tiendas[tienda].set(obj.id, structuredClone(obj)); },
    quitar: async (tienda, id) => { tiendas[tienda].delete(id); },
    vaciar: async () => {
      tiendas.proyectos.clear();
      tiendas.chats.clear();
    },
    quitarProyecto: async (id) => {
      tiendas.proyectos.delete(id);
      for (const c of tiendas.chats.values()) if (c.proyectoId === id) c.proyectoId = null;
    },
    sumar: async ({ proyectos, chats }) => {
      const conteo = { proyectos: 0, chats: 0, repetidos: { proyectos: 0, chats: 0 } };
      const validos = new Set([...tiendas.proyectos.keys(), ...proyectos.map((p) => p.id)]);
      for (const [tienda, lista] of [['proyectos', proyectos], ['chats', sinHuerfanos(chats, validos)]]) {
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
  donde: esTexto, casa: esBool, recortado: esBool, error: esObjeto,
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
  if (!Array.isArray(proyectos) || !Array.isArray(chats)) fallar('formato');
  if (proyectos.length > MAX_PROYECTOS || chats.length > MAX_CHATS) fallar('demasiados');
  if (!proyectos.every(proyectoBien) || !chats.every(chatBien)) fallar('formato');
  const [proyectosUnicos, proyectosDuplicados] = sinDuplicados(proyectos.map((p) => (
    p.nombre.length > MAX_NOMBRE ? { ...p, nombre: acortar(p.nombre) } : p)));
  const [chatsUnicos, chatsDuplicados] = sinDuplicados(chats.map((c) => (
    c.titulo.length > MAX_NOMBRE ? { ...c, titulo: acortar(c.titulo) } : c)));
  return { proyectos: proyectosUnicos, chats: chatsUnicos, duplicados: { proyectos: proyectosDuplicados, chats: chatsDuplicados } };
}

function crearAlmacen(soporte, persistente) {
  return {
    persistente,
    proyectos: {
      listar: async () => (await soporte.todos('proyectos')).sort((a, b) => (b.actualizado || 0) - (a.actualizado || 0)),
      guardar: (proyecto) => soporte.poner('proyectos', proyecto),
      borrar: (id) => soporte.quitarProyecto(id),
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
      guardar: (chat) => soporte.poner('chats', chat),
      borrar: (id) => soporte.quitar('chats', id),
    },
    // "Borrar todo" de Configuración: todos los chats y proyectos, en una sola transacción.
    borrarTodo: () => soporte.vaciar(),
    async exportar() {
      const [proyectos, chats] = await Promise.all([soporte.todos('proyectos'), soporte.todos('chats')]);
      return new Blob([JSON.stringify({ version: 1, proyectos, chats })], { type: 'application/json' });
    },
    // Suma lo del archivo sin pisar nada. Devuelve { proyectos, chats, repetidos, duplicados }:
    // lo que se sumó, lo que ya estaba (un id que ya existe se deja como está) y lo que venía más
    // de una vez en el mismo archivo (entra la primera), estos dos como { proyectos, chats }.
    async importar(archivo) {
      const { proyectos, chats, duplicados } = await leerImportacion(archivo);
      return { ...(await soporte.sumar({ proyectos, chats })), duplicados };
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
