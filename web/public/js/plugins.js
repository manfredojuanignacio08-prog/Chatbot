// Los plugins de la persona: el paquete de Quantum (plugins/indice.json y un SKILL.md por plugin), los
// que instaló desde GitHub y los que creó. Acá está qué hay, qué está instalado y qué está prendido;
// la tienda y sus diálogos están en plugins-tienda.js, y el +, los comandos con / y la sugerencia en
// plugins-caja.js. chat.js pide pluginsParaPedir() al armar cada pedido.
//
// Un plugin: { id, origen: 'quantum' | 'github' | 'propio', nombre, descripcion, categoria, icono,
// comando, instalado, activo, ... } (los campos que se guardan están en almacen.js).
// Evento en window: quantum:plugins { soloActivos } cuando cambia algo (con soloActivos, solo cambió
// cuáles están prendidos).
import { t } from './textos.js';
import { ICONOS } from './marca.js';
import { aviso } from './flotantes.js';
import { almacenDeLaApp } from './almacen.js';
import { aComando, leerSkill, MAX_INSTRUCCIONES_TOTAL, MAX_PLUGINS, textoCompleto } from './skill.js';

const RUTA_PAQUETE = '/plugins/';
const MS_ESPERA = 4000; // lo que se espera un SKILL.md (o el arranque) antes de seguir sin él
const COMANDOS_DE_LA_APP = ['plugins']; // /plugins abre la tienda: ningún plugin se queda con ese nombre

let paquete = []; // lo de indice.json
let recomendados = []; // los de terceros ya revisados, para instalar desde su repositorio
let guardados = new Map(); // id -> lo que hay en el almacén
let plugins = []; // la lista completa, armada con las dos cosas
const textos = new Map(); // id de un plugin del paquete -> promesa con sus instrucciones

export const listaDePlugins = () => plugins;
export const instalados = () => plugins.filter((p) => p.instalado);
export const activos = () => plugins.filter((p) => p.instalado && p.activo);
export const pluginPorId = (id) => plugins.find((p) => p.id === id) ?? null;
export const deTerceros = () => recomendados;

const cambio = (detalle = {}) => window.dispatchEvent(new CustomEvent('quantum:plugins', { detail: detalle }));

function armar() {
  const usados = new Set(COMANDOS_DE_LA_APP);
  const comandoLibre = (base) => {
    let comando = base;
    for (let n = 2; usados.has(comando); n++) comando = `${base}-${n}`;
    usados.add(comando);
    return comando;
  };
  plugins = [
    ...paquete.map((p) => {
      const g = guardados.get(p.id);
      return { ...p, origen: 'quantum', comando: comandoLibre(p.id), instalado: g?.instalado !== false, activo: g?.activo === true };
    }),
    ...[...guardados.values()].filter((g) => g.origen !== 'quantum').map((g) => ({
      ...g, categoria: g.origen === 'github' ? 'github' : 'mios', icono: g.origen === 'github' ? 'plug' : 'escribir', comando: comandoLibre(aComando(g.nombre)),
    })),
  ];
}

// ---- lo que dice cada uno ----

// El texto que viaja a la IA. El de los del paquete se pide una sola vez, cuando hace falta; si falla
// o tarda demasiado se rechaza, y la próxima vez se vuelve a pedir.
export function textoDe(p) {
  if (p.origen !== 'quantum') return Promise.resolve(textoCompleto(p));
  if (!textos.has(p.id)) {
    const pedido = fetch(`${RUTA_PAQUETE}${encodeURIComponent(p.id)}/SKILL.md`, { signal: AbortSignal.timeout(MS_ESPERA) }).then(async (r) => {
      const { instrucciones } = r.ok ? leerSkill(await r.text()) : {};
      if (!instrucciones) throw new Error(`Sin instrucciones: ${p.id}`);
      return instrucciones;
    });
    pedido.catch(() => textos.delete(p.id));
    textos.set(p.id, pedido);
  }
  return textos.get(p.id);
}

// Lo que se suma a un pedido de /api/chat: [{ nombre, instrucciones }] de los prendidos, siempre dentro
// de los topes del Worker. Si uno no se puede leer o no entra, el mensaje sale igual sin él y se avisa.
// signal: el del envío. Si la persona toca Detener, no se espera nada más.
export async function pluginsParaPedir({ signal } = {}) {
  const cortado = new Promise((r) => {
    if (signal?.aborted) r(null);
    signal?.addEventListener('abort', () => r(null), { once: true });
  });
  await Promise.race([listos, cortado, new Promise((r) => setTimeout(r, MS_ESPERA))]);
  const elegidos = activos();
  const leidos = await Promise.race([cortado, Promise.all(elegidos.map((p) => textoDe(p).catch(() => '')))]);
  if (!leidos || signal?.aborted) return [];
  const lista = [];
  const sinCargar = [];
  const sinLugar = [];
  let total = 0;
  elegidos.forEach((p, i) => {
    const instrucciones = leidos[i];
    if (!instrucciones) sinCargar.push(p.nombre);
    else if (lista.length >= MAX_PLUGINS || total + instrucciones.length > MAX_INSTRUCCIONES_TOTAL) sinLugar.push(p.nombre);
    else {
      total += instrucciones.length;
      lista.push({ nombre: p.nombre, instrucciones });
    }
  });
  const faltan = [sinCargar.length && t('plugins.sinCargar', sinCargar), sinLugar.length && t('plugins.sinLugar', sinLugar)].filter(Boolean);
  if (faltan.length) aviso(faltan.join(' '));
  return lista;
}

// ---- cambios ----
// Van de a uno: dos toques seguidos no se pisan ni se pasan de los topes.

let cola = Promise.resolve();
function enCola(tarea) {
  const turno = cola.then(tarea);
  cola = turno.catch(() => {});
  return turno;
}

async function guardar(registro) {
  guardados.set(registro.id, registro);
  try {
    await (await almacenDeLaApp()).plugins.guardar(registro);
  } catch (error) {
    reportError(error);
    aviso(t('plugins.noGuardado'));
  }
}

// Cambia si está instalado o prendido, sin pisar lo que dice: otra pestaña pudo editarlo. Si lo borró, no
// vuelve (los del paquete no tienen registro hasta que se los toca).
async function guardarEstado(p, cambios) {
  guardados.set(p.id, registroDe(p, cambios));
  try {
    const quedo = await (await almacenDeLaApp()).plugins.cambiar(p.id, cambios, p.origen === 'quantum' ? registroDe(p, {}) : null);
    if (quedo) {
      const conOtroTexto = quedo.actualizado !== guardados.get(p.id)?.actualizado;
      guardados.set(p.id, quedo);
      if (conOtroTexto) armar();
      return;
    }
    guardados.delete(p.id);
    armar();
    cambio();
    aviso(t('plugins.borradoAfuera', p.nombre));
  } catch (error) {
    reportError(error);
    aviso(t('plugins.noGuardado'));
  }
}

// Lo que se guarda de un plugin de la lista: de los del paquete, solo su estado.
function registroDe(p, cambios) {
  const base = p.origen === 'quantum' ? { id: p.id, origen: 'quantum', instalado: p.instalado, activo: p.activo } : guardados.get(p.id);
  return { ...base, ...cambios };
}

// Si p entra junto con los demás prendidos: null, o por qué no ('muchos', 'largos' o 'noCargo': los
// textos están en plugins.motivos). Se mira siempre que uno queda prendido: así las pastillas muestran
// lo que de verdad viaja.
async function porQueNoEntra(p) {
  const otros = activos().filter((x) => x.id !== p.id);
  if (otros.length >= MAX_PLUGINS) return 'muchos';
  let largo;
  try {
    largo = (await textoDe(p)).length;
  } catch {
    return 'noCargo';
  }
  for (const x of otros) largo += (await textoDe(x).catch(() => '')).length;
  return largo > MAX_INSTRUCCIONES_TOTAL ? 'largos' : null;
}

export const textoDelMotivo = (motivo, n = 1) => t(`plugins.motivos.${motivo}`, MAX_PLUGINS, n);

// Un solo aviso para todos: un aviso nuevo reemplaza al anterior y se perderían los nombres. clave: el
// texto de plugins.* que los cuenta ('noSePrendio' o 'quedoApagado'). lista: [[nombre, motivo]].
export function avisarJuntos(clave, lista) {
  const porMotivo = new Map();
  for (const [nombre, motivo] of lista) porMotivo.set(motivo, [...(porMotivo.get(motivo) ?? []), nombre]);
  if (porMotivo.size) aviso([...porMotivo].map(([motivo, nombres]) => t(`plugins.${clave}`, nombres, textoDelMotivo(motivo, nombres.length))).join(' '));
}

// Si otra pestaña tocó un plugin propio desde que se abrió para editar: 'cambio', 'borrado' o null.
export async function cambioAfuera(p) {
  let hay;
  try {
    hay = (await (await almacenDeLaApp()).plugins.listar()).find((x) => x.id === p.id);
  } catch {
    return null; // no se pudo leer: guardar lo va a decir
  }
  if (!hay) return 'borrado';
  return ['nombre', 'descripcion', 'instrucciones', 'ejemplos'].some((k) => (hay[k] ?? '') !== (p[k] ?? '')) ? 'cambio' : null;
}

// Prende o apaga un plugin (sin decir cuál, lo contrario de como está). Devuelve cómo quedó.
// avisar(texto, motivo): dónde se cuenta por qué no se pudo prender.
export function alternar(id, prender, { avisar = (texto) => aviso(texto) } = {}) {
  return enCola(async () => {
    const p = pluginPorId(id);
    if (!p?.instalado) return false;
    const si = prender ?? !p.activo;
    if (si === p.activo) return si;
    const motivo = si ? await porQueNoEntra(p) : null;
    if (motivo) {
      avisar(t('plugins.noSePrendio', [p.nombre], textoDelMotivo(motivo)), motivo);
      cambio({ soloActivos: true });
      return false;
    }
    p.activo = si;
    const guardado = guardarEstado(p, { activo: si });
    cambio({ soloActivos: true });
    await guardado;
    return si;
  });
}

// Suma plugins (o reemplaza los que ya estaban con ese id). Quedan instalados. Uno que viene prendido y
// ya no entra queda apagado: devuelve por qué, { [id]: motivo }.
export function sumarPlugins(registros) {
  return enCola(async () => {
    const apagados = {};
    const guardando = [];
    for (const r of registros) {
      const motivo = r.activo ? await porQueNoEntra(r) : null;
      if (motivo) apagados[r.id] = motivo;
      guardando.push(guardar({ ...r, instalado: true, activo: r.activo === true && !motivo }));
      armar();
    }
    cambio();
    await Promise.all(guardando);
    return apagados;
  });
}

export function instalar(id) {
  return enCola(async () => {
    const p = pluginPorId(id);
    if (!p) return;
    const guardado = guardarEstado(p, { instalado: true, activo: false });
    armar();
    cambio();
    await guardado;
  });
}

// Desinstala: uno del paquete queda en la tienda; uno de GitHub o propio se borra. Devuelve una
// función que lo deja como estaba.
export async function desinstalar(id) {
  let antes = null;
  let nombre = '';
  await enCola(async () => {
    const p = pluginPorId(id);
    if (!p) return;
    nombre = p.nombre;
    antes = registroDe(p, {});
    if (p.origen === 'quantum') {
      const guardado = guardarEstado(p, { instalado: false, activo: false });
      armar();
      cambio();
      await guardado;
      return;
    }
    guardados.delete(id);
    armar();
    cambio();
    try {
      await (await almacenDeLaApp()).plugins.borrar(id);
    } catch (error) {
      reportError(error);
    }
  });
  return () => enCola(async () => {
    if (!antes) return;
    const motivo = antes.activo ? await porQueNoEntra({ ...pluginPorId(id), ...antes }) : null;
    const guardado = guardar({ ...antes, activo: antes.activo && !motivo });
    armar();
    cambio();
    if (motivo) aviso(t('plugins.volvioApagado', nombre, textoDelMotivo(motivo)));
    await guardado;
  });
}

// ---- arranque ----

// Si lo guardado trae más prendidos de los que entran (dos pestañas, por ejemplo), los de más se apagan.
// Uno que no se pudo leer ahora sigue prendido: puede andar en el próximo mensaje.
function apagarSobrantes() {
  return enCola(async () => {
    const vistos = activos();
    const largos = await Promise.all(vistos.map((p) => textoDe(p).then((texto) => texto.length, () => 0)));
    const apagados = [];
    let cuantos = 0;
    let total = 0;
    for (const [i, p] of vistos.entries()) {
      const motivo = cuantos >= MAX_PLUGINS ? 'muchos' : total + largos[i] > MAX_INSTRUCCIONES_TOTAL ? 'largos' : null;
      if (!motivo) {
        cuantos += 1;
        total += largos[i];
        continue;
      }
      p.activo = false;
      cambio({ soloActivos: true });
      apagados.push([p.nombre, motivo]);
      await guardarEstado(p, { activo: false });
    }
    avisarJuntos('quedoApagado', apagados);
  });
}

// Vuelve a leer el almacén: después de importar, de borrar todo o de volver de otra pestaña.
export function recargarPlugins() {
  return enCola(async () => {
    let lista = [];
    try {
      lista = await (await almacenDeLaApp()).plugins.listar();
    } catch (error) {
      reportError(error);
      return;
    }
    const nuevos = new Map(lista.map((p) => [p.id, p]));
    const igual = nuevos.size === guardados.size && lista.every((p) => JSON.stringify(p) === JSON.stringify(guardados.get(p.id)));
    if (igual) return;
    guardados = nuevos;
    armar();
    cambio();
    apagarSobrantes();
  });
}

const esTexto = (v) => typeof v === 'string' && v !== '';
const textosDe = (v) => (Array.isArray(v) ? v.filter(esTexto) : []);

async function leerPaquete() {
  const r = await fetch(`${RUTA_PAQUETE}indice.json`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const datos = await r.json();
  paquete = datos.plugins.filter((p) => esTexto(p.id) && esTexto(p.nombre)).map((p) => ({
    id: p.id, nombre: p.nombre, descripcion: p.descripcion ?? '', categoria: p.categoria, icono: ICONOS.includes(p.icono) ? p.icono : 'plug',
    claves: textosDe(p.claves), palabras: textosDe(p.palabras),
  }));
  recomendados = (Array.isArray(datos.terceros) ? datos.terceros : [])
    .filter((p) => esTexto(p?.nombre) && esTexto(p.url) && p.url.startsWith('https://github.com/'));
}

async function cargar() {
  const [, lista] = await Promise.all([
    leerPaquete().catch(() => aviso(t('plugins.sinPaquete'))),
    almacenDeLaApp().then((a) => a.plugins.listar()).catch((error) => {
      reportError(error);
      return [];
    }),
  ]);
  guardados = new Map(lista.map((p) => [p.id, p]));
  armar();
  cambio();
  apagarSobrantes(); // de paso lee los prendidos: el primer mensaje no los espera
}

let listos = Promise.resolve();

export function iniciarPlugins() {
  listos = enCola(cargar);
  // Otra pestaña cambió los plugins o borró todo (también llega al volver a esta).
  window.addEventListener('quantum:pestana', ({ detail: { que } }) => { if (que === 'plugins' || que === 'todo') recargarPlugins(); });
}
