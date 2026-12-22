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
const MS_ESPERA = 3000;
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
// se rechaza, y la próxima vez se vuelve a pedir.
export function textoDe(p) {
  if (p.origen !== 'quantum') return Promise.resolve(textoCompleto(p));
  if (!textos.has(p.id)) {
    const pedido = fetch(`${RUTA_PAQUETE}${encodeURIComponent(p.id)}/SKILL.md`).then(async (r) => {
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
// de los topes del Worker. Si uno no se puede leer, el mensaje sale igual sin él y se avisa.
export async function pluginsParaPedir() {
  await Promise.race([listos, new Promise((r) => setTimeout(r, MS_ESPERA))]); // un mensaje nunca queda esperando
  const lista = [];
  const sinUsar = [];
  let total = 0;
  for (const p of activos()) {
    const instrucciones = await textoDe(p).catch(() => '');
    if (!instrucciones || lista.length >= MAX_PLUGINS || total + instrucciones.length > MAX_INSTRUCCIONES_TOTAL) {
      sinUsar.push(p.nombre);
      continue;
    }
    total += instrucciones.length;
    lista.push({ nombre: p.nombre, instrucciones });
  }
  if (sinUsar.length) aviso(t('plugins.sinUsar', sinUsar.join(', ')));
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

// Lo que se guarda de un plugin de la lista: de los del paquete, solo su estado.
function registroDe(p, cambios) {
  const base = p.origen === 'quantum' ? { id: p.id, origen: 'quantum', instalado: p.instalado, activo: p.activo } : guardados.get(p.id);
  return { ...base, ...cambios };
}

// Si p entra junto con los demás prendidos: null, o por qué no.
async function porQueNoEntra(p) {
  const otros = activos().filter((x) => x.id !== p.id);
  if (otros.length >= MAX_PLUGINS) return t('plugins.muchos', MAX_PLUGINS);
  let largo;
  try {
    largo = (await textoDe(p)).length;
  } catch {
    return t('plugins.noCargo', p.nombre);
  }
  for (const x of otros) largo += (await textoDe(x).catch(() => '')).length;
  return largo > MAX_INSTRUCCIONES_TOTAL ? t('plugins.largos') : null;
}

// Prende o apaga un plugin (sin decir cuál, lo contrario de como está). Devuelve cómo quedó. avisar:
// dónde se cuenta por qué no se pudo prender.
export function alternar(id, prender, { avisar = aviso } = {}) {
  return enCola(async () => {
    const p = pluginPorId(id);
    if (!p?.instalado) return false;
    const si = prender ?? !p.activo;
    if (si === p.activo) return si;
    const motivo = si ? await porQueNoEntra(p) : null;
    if (motivo) {
      avisar(motivo);
      cambio({ soloActivos: true });
      return false;
    }
    p.activo = si;
    const guardado = guardar(registroDe(p, { activo: si }));
    cambio({ soloActivos: true });
    await guardado;
    return si;
  });
}

// Suma plugins (o reemplaza los que ya estaban con ese id). Quedan instalados.
export function sumarPlugins(registros) {
  return enCola(async () => {
    const todos = Promise.all(registros.map((r) => guardar({ ...r, instalado: true })));
    armar();
    cambio();
    await todos;
  });
}

export function instalar(id) {
  return enCola(async () => {
    const p = pluginPorId(id);
    if (!p) return;
    const guardado = guardar(registroDe(p, { instalado: true, activo: false }));
    armar();
    cambio();
    await guardado;
  });
}

// Desinstala: uno del paquete queda en la tienda; uno de GitHub o propio se borra. Devuelve una
// función que lo deja como estaba.
export async function desinstalar(id) {
  let antes = null;
  await enCola(async () => {
    const p = pluginPorId(id);
    if (!p) return;
    antes = registroDe(p, {});
    if (p.origen === 'quantum') {
      const guardado = guardar(registroDe(p, { instalado: false, activo: false }));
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
    const guardado = guardar(antes);
    armar();
    cambio();
    await guardado;
  });
}

// ---- arranque ----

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
  for (const p of activos()) textoDe(p).catch(() => {}); // así el primer mensaje no los espera
}

let listos = Promise.resolve();

export function iniciarPlugins() {
  listos = enCola(cargar);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') recargarPlugins(); });
}
