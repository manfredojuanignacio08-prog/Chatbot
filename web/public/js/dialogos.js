// El selector de IA de la caja, Configuración (General, Modelos y claves, Atajos, Privacidad y datos
// y Novedades, en un <dialog>), las claves propias, el cupo del día (el anillo y el menú de la
// persona, abajo en la barra), "Agregá tu clave" en la caja y la caja de comentarios ("No me gusta"
// y "Enviar comentarios").
//
// Atiende en window: quantum:abrir-claves { proveedor } (lo cancela y abre Modelos y claves en ese
// proveedor), quantum:valoracion (con "mal" lo cancela y abre la caja de comentarios),
// quantum:respuesta (vuelve a leer el cupo) y quantum:modelos (pide los modelos de las claves).
// Las claves nunca se escriben en la página: solo viven en el campo de contraseña mientras se pegan.
import { t, TEXTOS } from './textos.js';
import { icono } from './marca.js';
import { abrirFormulario, abrirMenu, aviso, cambiarOpciones, soltarPopover } from './flotantes.js';
import { api, usarClaves } from './api.js';
import {
  borrarClave, borrarTodas, CLAVE, encabezado, guardarClave, leerClaves, MAX_CLAVE, tieneClaves,
} from './claves.js';
import {
  mandarConEnter, ponerMandarConEnter, ponerVistaAlAbrir, ponerVoz, vistaAlAbrir, VISTAS_AL_ABRIR, vocesEnEspanol, vozElegida,
} from './ajustes.js';
import { almacenDeLaApp } from './almacen.js';
// app.js, chat.js y paginas.js también importan de este módulo: lo de ellos se usa solo adentro de
// funciones, después del arranque.
import { colorDeEmpresa, elegirModelo, esRetirada, estado, irA, ponerProyectoNuevo, ponerTema, ponerVista } from './app.js';
import { cambiarChat, chatActual, detenerTodo } from './chat.js';
import { exportarTodo, importarTodo, verArchivados } from './paginas.js';
import { sumarALaPaleta } from './paleta.js';

const POCOS = 5; // con 5 mensajes o menos (35 de 40 usados) el anillo se resalta
const MAX_COMENTARIO = 1000; // letras, como src/comentarios.js
const ESPERA_LISTA = 1500; // ms que un mensaje en Auto espera /api/modelos, solo si hay claves guardadas
const DETALLE_PROVEEDORES = 4; // "OpenAI, Anthropic, Google, xAI y 15 más"

const $ = (id) => document.getElementById(id);

function el(etiqueta, clase, texto) {
  const e = document.createElement(etiqueta);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  return e;
}

function boton(clase, texto, nombreIcono) {
  const b = el('button', clase);
  b.type = 'button';
  if (nombreIcono) b.insertAdjacentHTML('beforeend', icono(nombreIcono));
  if (texto != null) b.append(texto);
  return b;
}

let nUnico = 0;
const idUnico = (prefijo) => `${prefijo}-${++nUnico}`;

const proveedoresPropios = () => estado.proveedores.filter((p) => p && p.casa === false && typeof p.id === 'string');
const proveedor = (id) => estado.proveedores.find((p) => p.id === id);
const nombreDeProveedor = (id) => proveedor(id)?.nombre ?? id;
const nombreCorto = (nombre) => String(nombre).replace(/\s*\(.*\)\s*$/, '');

// La única clave propia que usa Auto: la primera que haya según el orden del Worker, y solo en los
// pedidos de código (armarCadena, src/auto.js). null: no hay ninguna que pueda usar.
function claveDeAuto(claves = leerClaves()) {
  return estado.propiosParaCodigo.find((id) => claves[id]) ?? null;
}

// Espera a que llegue (o falle) /api/modelos, pero poco: si tarda o tocan Detener, se sigue sin ella.
function esperarLista(signal) {
  if (estado.listaLista || signal?.aborted) return Promise.resolve();
  return new Promise((seguir) => {
    const escuchas = new AbortController();
    const listo = () => { escuchas.abort(); clearTimeout(reloj); seguir(); };
    const reloj = setTimeout(listo, ESPERA_LISTA);
    window.addEventListener('quantum:modelos', listo, { signal: escuchas.signal });
    signal?.addEventListener('abort', listo, { signal: escuchas.signal });
  });
}

// El encabezado con las claves que un pedido puede usar: con Auto, la de Auto (hace falta la lista para
// saber cuál es: si no llega, ninguna); con un modelo de una clave propia, la suya; con una IA de la
// casa, ninguna.
async function encabezadoPara(modelo, signal) {
  if (modelo === 'auto' && tieneClaves()) await esperarLista(signal);
  const claves = leerClaves();
  const id = modelo === 'auto' ? claveDeAuto(claves) : String(modelo).slice(0, Math.max(0, String(modelo).indexOf(':')));
  return id && Object.hasOwn(claves, id) ? encabezado({ [id]: claves[id] }) : null;
}

// ---- modelos de las claves propias ----

// proveedor -> { estado: 'cargando' | 'listo' | 'clave' | 'error', modelos: [{ id, nombre }], promesa, clave }
// (clave: con cuál se pidió, solo en memoria, para saber si cambió).
const propios = new Map();

// Pide los modelos de un proveedor, con solo su clave en el encabezado: una vez por clave. Si falló
// por la red o el proveedor, se vuelve a pedir la próxima vez; si no aceptó la clave, hasta que cambie.
function cargarPropios(id) {
  const clave = leerClaves()[id];
  if (!clave) {
    propios.delete(id);
    return Promise.resolve(null);
  }
  const previa = propios.get(id);
  if (previa && previa.clave === clave && previa.estado !== 'error') return previa.promesa;
  const entrada = { estado: 'cargando', modelos: [], clave };
  entrada.promesa = api.modelosPropios(id, encabezado({ [id]: clave })).then(({ estado: http, modelos }) => {
    if (propios.get(id) === entrada) {
      entrada.estado = http === 200 ? 'listo' : http === 401 || http === 403 ? 'clave' : 'error';
      entrada.modelos = modelos;
    }
    return entrada;
  });
  propios.set(id, entrada);
  return entrada.promesa;
}

function cargarTodosLosPropios() {
  const ids = Object.keys(leerClaves()).filter((id) => proveedor(id)?.casa === false);
  return Promise.all(ids.map((id) => cargarPropios(id)));
}

function nombreDePropio(id) {
  const corte = typeof id === 'string' ? id.indexOf(':') : -1;
  if (corte <= 0) return '';
  const modelo = id.slice(corte + 1);
  return propios.get(id.slice(0, corte))?.modelos.find((m) => m.id === modelo)?.nombre ?? '';
}

// Pone la IA en la caja (con el nombre de un modelo propio si ya se sabe). chat.js la usa al abrir un chat.
export function ponerModelo(id, opciones = {}) {
  elegirModelo(id, { ...opciones, nombre: opciones.nombre || nombreDePropio(id) });
}

// Si la IA guardada en un chat todavía se puede usar. null: no se sabe (la lista de /api/modelos
// todavía no llegó). Una de la casa tiene que estar en el catálogo; una propia, tener su clave.
function modeloUsable(id) {
  if (!id || id === 'auto') return true;
  if (esRetirada(id)) return false;
  if (!estado.proveedores.length) return null;
  if (estado.modelos.some((m) => m.id === id)) return true;
  const corte = id.indexOf(':');
  const p = corte > 0 ? proveedor(id.slice(0, corte)) : null;
  return Boolean(p && p.casa === false && leerClaves()[p.id]);
}

// Pone en la caja la IA de un chat que se abre. Si ya no se puede usar, la caja queda en Auto y se
// avisa; el chat la conserva hasta que la persona mande o elija otra (si vuelve la clave, vuelve).
export function ponerModeloDelChat(id, { avisar = true } = {}) {
  const usable = modeloUsable(id);
  if (usable !== false) {
    ponerModelo(id || 'auto', { avisar: false, animar: false });
    return;
  }
  ponerModelo('auto', { avisar: false, animar: false });
  if (!avisar) return;
  const corte = id.indexOf(':');
  const p = proveedor(id.slice(0, corte));
  aviso(p && p.casa === false ? t('selector.sinSuClave', p.nombre) : t('selector.yaNoEsta'));
}

// La elegida en el selector: se ve en la caja y queda guardada en el chat que se ve.
function elegir(id, { nombre = '' } = {}) {
  ponerModelo(id, { nombre });
  const chat = chatActual();
  if (chat && chat.modelo !== id) cambiarChat(chat.id, (c) => { c.modelo = id; });
}

// ---- selector de IA ----

const sinPesados = () => Boolean(cupo) && (cupo.pesadosDisponibles === false
  || (Number.isFinite(cupo.pesado?.usados) && cupo.pesado.usados >= cupo.pesado.limite));

function itemsDelSelector() {
  // Cada opción lleva una acción estable, con el id del modelo y no su lugar en la lista: si la lista
  // se rearma con el menú abierto (llegaron los modelos de una clave), el foco sigue en la misma IA.
  const acciones = new Map();
  const sumar = (accion, item, que) => {
    acciones.set(accion, que);
    return { ...item, accion };
  };
  const items = [sumar('auto', {
    texto: t('caja.auto'), detalle: t('selector.autoDetalle'), q: true, marcado: estado.modelo === 'auto',
  }, { id: 'auto' })];
  items.push({ titulo: t('selector.gratis') });
  const pesadosNo = sinPesados();
  for (const m of estado.modelos) {
    const sinCupo = Boolean(m.pesado) && pesadosNo;
    items.push(sumar(`casa:${m.id}`, {
      texto: m.nombre, detalle: sinCupo ? t('selector.sinCupo') : m.para, color: colorDeEmpresa(m.empresa),
      marcado: estado.modelo === m.id, deshabilitado: sinCupo,
    }, { id: m.id }));
  }
  items.push({ titulo: t('selector.conClave') });
  const claves = leerClaves();
  const conClave = proveedoresPropios().filter((p) => claves[p.id]);
  const deAuto = claveDeAuto(claves);
  const rechazadas = conClave.filter((p) => propios.get(p.id)?.estado === 'clave');
  for (const p of conClave) {
    if (rechazadas.includes(p)) continue;
    const cargados = propios.get(p.id);
    if (!cargados || cargados.estado === 'cargando') {
      items.push({ accion: `cargando:${p.id}`, texto: p.nombre, detalle: t('selector.cargando'), icono: 'llave', deshabilitado: true });
      continue;
    }
    // Sin la lista (todavía o porque falló), el modelo que Auto usa con esa clave.
    const modelos = cargados?.estado === 'listo' && cargados.modelos.length
      ? [...cargados.modelos]
      : [{ id: p.recomendado, nombre: p.recomendado }].filter((m) => typeof m.id === 'string' && m.id);
    // El que usa Auto está siempre, aunque el proveedor no lo nombre en su lista: ahí va la marca.
    if (p.id === deAuto && p.recomendado && !modelos.some((m) => m.id === p.recomendado)) {
      modelos.unshift({ id: p.recomendado, nombre: p.recomendado });
    }
    for (const m of modelos) {
      const id = `${p.id}:${m.id}`;
      const usaAuto = m.id === p.recomendado && p.id === deAuto;
      const detalle = usaAuto ? t('selector.recomendado', p.nombre) : t('selector.deProveedor', p.nombre);
      items.push(sumar(`propio:${id}`, {
        texto: m.nombre, detalle, color: colorDeEmpresa(null), marcado: estado.modelo === id,
      }, { id, nombre: m.nombre }));
    }
  }
  // Las claves que el proveedor no aceptó van después de las que andan: llevan a revisarlas.
  for (const p of rechazadas) {
    items.push(sumar(`revisar:${p.id}`, { texto: t('selector.revisar', p.nombre), detalle: t('selector.noAcepto'), icono: 'llave' }, { revisar: p.id }));
  }
  const todos = proveedoresPropios().map((p) => nombreCorto(p.nombre));
  items.push(sumar('agregar', {
    texto: t('selector.agregar'), icono: 'llave',
    detalle: t('selector.agregarDetalle', todos.slice(0, DETALLE_PROVEEDORES), Math.max(0, todos.length - DETALLE_PROVEEDORES)),
  }, { agregar: true }));
  return { items, acciones };
}

// Se abre en el momento con lo que ya se sabe; los modelos de las claves que se están cargando
// aparecen como "Cargando tus modelos…" y se suman cuando llegan, con el menú abierto.
let refrescarSelector = null; // mientras el selector está abierto, lo rearma con lo último

async function abrirSelector() {
  const b = $('modelo');
  const cargas = cargarTodosLosPropios();
  let { items, acciones } = itemsDelSelector();
  const menuAbierto = abrirMenu(b, items, {
    arriba: estado.ruta?.nombre === 'chat', derecha: true, ancho: 340, etiqueta: t('selector.etiqueta'),
  });
  const refrescar = () => {
    const nuevo = itemsDelSelector();
    if (cambiarOpciones(b, nuevo.items)) ({ items, acciones } = nuevo);
  };
  refrescarSelector = refrescar;
  cargas.then(refrescar);
  const elegido = await menuAbierto;
  if (refrescarSelector === refrescar) refrescarSelector = null;
  const que = acciones.get(elegido);
  if (!que) return;
  if (que.agregar) abrirAjustes('modelos');
  else if (que.revisar) abrirAjustes('modelos', { proveedor: que.revisar });
  else elegir(que.id, { nombre: que.nombre });
  actualizarCupo(); // para la próxima: "Sin cupo hoy" al día
}

// ---- cupo: el anillo, el menú de la persona y "Agregá tu clave" en la caja ----

let cupo = null; // lo último de /api/cupo
let turnoCupo = 0; // si se piden dos seguidos, una respuesta vieja que llega tarde no pisa a la nueva

async function actualizarCupo() {
  const este = ++turnoCupo;
  let datos = null;
  try {
    datos = await api.cupo();
  } catch { /* sin red: el anillo dice "Cupo de hoy" */ }
  if (este !== turnoCupo) return;
  cupo = datos && typeof datos === 'object' ? datos : null;
  pintarCupo();
}

function restoDelCupo() {
  const m = cupo?.mensaje;
  if (!m || !Number.isFinite(m.usados) || !Number.isFinite(m.limite) || m.limite <= 0) return null;
  return { resto: Math.max(0, m.limite - m.usados), limite: m.limite };
}

function pintarCupo() {
  const b = $('b-usuario');
  const anillo = b.querySelector('.anillo');
  const datos = restoDelCupo();
  if (!datos) {
    $('cupo-texto').textContent = t('usuario.sinCupo');
    b.setAttribute('aria-label', t('usuario.etiqueta', null));
    anillo.style.setProperty('--p', '100%');
    b.removeAttribute('data-cupo');
    pintarPastillaClave(false);
    return;
  }
  const { resto, limite } = datos;
  $('cupo-texto').textContent = t('usuario.cupo', resto, limite);
  b.setAttribute('aria-label', t('usuario.etiqueta', resto, limite));
  anillo.style.setProperty('--p', `${Number(((resto / limite) * 100).toFixed(2))}%`);
  if (resto === 0) b.dataset.cupo = 'agotado';
  else if (resto <= POCOS) b.dataset.cupo = 'poco';
  else b.removeAttribute('data-cupo');
  pintarPastillaClave(resto === 0);
}

// Sin cupo: en la caja, "Agregá tu clave" (o "Usá tu clave", que abre el selector, si ya hay una).
function pintarPastillaClave(agotado) {
  const b = $('b-clave');
  b.hidden = !agotado;
  $('b-clave-texto').textContent = t(tieneClaves() ? 'caja.usaClave' : 'caja.agregaClave');
}

// La hora (de la persona) en que se renueva el cupo: la medianoche UTC.
function horaDeRenovacion() {
  const ahora = new Date();
  const manana = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate() + 1));
  return manana.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

async function menuDeLaPersona() {
  const b = $('b-usuario');
  const datos = restoDelCupo();
  const detalle = datos ? t('usuario.detalle', datos.resto, datos.limite, horaDeRenovacion()) : t('usuario.detalleSinDatos');
  const accion = await abrirMenu(b, [
    { nota: { titulo: t('usuario.nombre'), texto: detalle } },
    { separador: true },
    { accion: 'configuracion', texto: t('usuario.configuracion'), icono: 'ajustes', atajo: t('atajos.configuracion') },
    { accion: 'idioma', texto: t('usuario.idioma'), detalle: t('usuario.espanol'), icono: 'idioma' },
    { accion: 'atajos', texto: t('usuario.atajos'), icono: 'teclado', atajo: t('atajos.verAtajos') },
    { accion: 'novedades', texto: t('usuario.novedades'), icono: 'novedades' },
    { accion: 'comentarios', texto: t('usuario.comentarios'), icono: 'comentario' },
    { separador: true },
    { accion: 'ayuda', texto: t('usuario.ayuda'), icono: 'ayuda' },
    { accion: 'terminos', texto: t('usuario.terminos'), icono: 'archivo' },
    { accion: 'privacidad', texto: t('usuario.privacidad'), icono: 'privacidad' },
  ], { arriba: true, ancho: 290, etiqueta: t('usuario.menu') });
  switch (accion) {
    case 'configuracion': case 'idioma': abrirAjustes('general'); break;
    case 'atajos': abrirAjustes('atajos'); break;
    case 'novedades': abrirAjustes('novedades'); break;
    case 'comentarios': abrirComentario(b, { tipo: 'general', arriba: true }); break;
    case 'ayuda': location.href = '/como-funciona/'; break;
    case 'terminos': location.href = '/terminos/'; break;
    case 'privacidad': location.href = '/privacidad/'; break;
    default: break;
  }
}

// ---- comentarios ----

const borradores = new Map(); // tipo -> { motivo, texto }: lo que quedó sin mandar

// La caja de comentarios, en el popover junto al botón que la abrió. tipo: 'mensaje' | 'chat' | 'general'.
// Se manda el texto; si solo se eligió un motivo, el texto es el motivo.
export async function abrirComentario(origen, { tipo, arriba = false, derecha = false, devolverA = null } = {}) {
  const C = TEXTOS.comentarios;
  const motivos = tipo === 'general' ? C.motivosGeneral : C.motivosRespuesta;
  const sufijo = { mensaje: 'Mensaje', chat: 'Chat', general: 'General' }[tipo];
  if (!sufijo) return;
  const borrador = borradores.get(tipo) ?? { motivo: null, texto: '' };
  let motivo = motivos.some(([c]) => c === borrador.motivo) ? borrador.motivo : null;

  const pad = el('div', 'm-pad comentario');
  const titulo = t(`comentarios.titulo${sufijo}`);
  pad.append(el('b', null, titulo), el('p', null, t(`comentarios.ayuda${sufijo}`)));
  const opciones = el('div', 'opciones-m');
  opciones.setAttribute('role', 'group');
  opciones.setAttribute('aria-label', t('comentarios.motivo'));
  for (const [codigo, texto] of motivos) {
    const b = boton(null, texto);
    b.dataset.motivo = codigo;
    b.setAttribute('aria-pressed', String(codigo === motivo));
    opciones.append(b);
  }
  const area = el('textarea');
  area.rows = 3;
  area.value = borrador.texto;
  area.setAttribute('aria-label', t('comentarios.campo'));
  const privado = el('p', 'privado', t('comentarios.privado'));
  privado.id = idUnico('com-priv');
  area.setAttribute('aria-describedby', privado.id);
  const enviar = boton('boton', t('comentarios.enviar'));
  enviar.dataset.accion = 'enviar';
  const actualizar = () => {
    area.placeholder = t(motivo ? 'comentarios.placeholder' : 'comentarios.placeholderSolo');
    enviar.disabled = !motivo && !area.value.trim();
  };
  opciones.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-motivo]');
    if (!b) return;
    motivo = motivo === b.dataset.motivo ? null : b.dataset.motivo;
    for (const x of opciones.querySelectorAll('[data-motivo]')) x.setAttribute('aria-pressed', String(x.dataset.motivo === motivo));
    actualizar();
  });
  // El tope es de 1.000 letras, contadas como el servidor (un emoji es una), no en unidades de UTF-16.
  // Mientras se compone con un IME no se toca: cortar ahí rompe lo que se está escribiendo.
  const alEscribir = (ev) => {
    const letras = [...area.value];
    if (!ev.isComposing && letras.length > MAX_COMENTARIO) area.value = letras.slice(0, MAX_COMENTARIO).join('');
    actualizar();
  };
  area.addEventListener('input', alEscribir);
  area.addEventListener('compositionend', alEscribir); // este evento no trae isComposing: corta
  actualizar();
  pad.append(opciones, area, privado, enviar);

  const accion = await abrirFormulario(origen, [pad], { arriba, derecha, ancho: 330, etiqueta: titulo, devolverA });
  const texto = area.value.trim();
  if (accion !== 'enviar' || (!texto && !motivo)) {
    if (texto || motivo) borradores.set(tipo, { motivo, texto: area.value }); else borradores.delete(tipo);
    return;
  }
  const estadoHttp = await api.comentario({
    tipo, motivo, texto: texto || motivos.find(([c]) => c === motivo)?.[1] || '',
  });
  if (estadoHttp === 201 || estadoHttp === 200) {
    borradores.delete(tipo);
    aviso(t('comentarios.gracias'));
  } else {
    borradores.set(tipo, { motivo, texto: area.value });
    aviso(t(estadoHttp === 429 ? 'comentarios.muchos' : 'comentarios.error'));
  }
}

// "No me gusta": la caja de comentarios del mensaje, junto a su botón.
function alValorar(ev) {
  if (ev.detail?.valor !== 'mal') return;
  const buscar = () => document.querySelector(`#hilo [data-id="${CSS.escape(ev.detail.mensajeId)}"] [data-accion="mal"]`);
  const b = buscar();
  if (!b) return;
  ev.preventDefault();
  abrirComentario(b, { tipo: 'mensaje', devolverA: buscar });
}

// ---- Configuración ----

let dialogo;
let nav;
let panel;
let seccionActual = 'general';
let abridor = null; // a dónde vuelve el foco al cerrar

// Las secciones, en orden. La Tarea 16 suma Plugins con sumarSeccion().
const secciones = [
  { id: 'general', icono: 'ajustes', titulo: () => t('ajustes.general'), pintar: pintarGeneral },
  { id: 'modelos', icono: 'llave', titulo: () => t('ajustes.modelos'), pintar: pintarModelos },
  { id: 'atajos', icono: 'teclado', titulo: () => t('ajustes.atajos'), pintar: pintarAtajos },
  { id: 'privacidad', icono: 'privacidad', titulo: () => t('ajustes.privacidad'), pintar: pintarPrivacidad },
  { id: 'novedades', icono: 'novedades', titulo: () => t('ajustes.novedades'), pintar: pintarNovedades },
];

// seccion: { id, icono, titulo: () => string, pintar(opciones) => Node[] }; los nodos traen sus propios
// manejadores. despuesDe: el id de la sección que queda antes (sin él, va al final).
export function sumarSeccion(seccion, { despuesDe } = {}) {
  const i = secciones.findIndex((s) => s.id === despuesDe);
  secciones.splice(i >= 0 ? i + 1 : secciones.length, 0, seccion);
  if (nav) pintarNav();
}

function pintarNav() {
  nav.replaceChildren(...secciones.map((s) => {
    const b = boton(null, s.titulo(), s.icono);
    b.id = `ajustes-tab-${s.id}`;
    b.dataset.seccion = s.id;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', 'ajustes-panel');
    return b;
  }));
}

function mostrarSeccion(id, opciones = {}) {
  const seccion = secciones.find((s) => s.id === id) ?? secciones[0];
  seccionActual = seccion.id;
  for (const b of nav.querySelectorAll('[role="tab"]')) {
    const si = b.dataset.seccion === seccion.id;
    b.setAttribute('aria-selected', String(si));
    b.tabIndex = si ? 0 : -1;
  }
  panel.setAttribute('aria-labelledby', `ajustes-tab-${seccion.id}`);
  panel.replaceChildren(...seccion.pintar(opciones));
  panel.scrollTop = 0;
}

// Abre Configuración en una sección. proveedor: en Modelos y claves, abre su clave y le da el foco.
export function abrirAjustes(seccion = 'general', { proveedor: idProveedor = null } = {}) {
  if (!dialogo.open) {
    // Desde la paleta o un menú abierto: se cierran primero, y el foco vuelve a quien los abrió.
    const paleta = document.getElementById('paleta');
    if (paleta?.open) paleta.close();
    soltarPopover();
    abridor = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    dialogo.showModal();
  }
  mostrarSeccion(seccion, { proveedor: idProveedor });
  const campo = idProveedor ? panel.querySelector(`.prov[data-proveedor="${CSS.escape(idProveedor)}"] input`) : null;
  (campo ?? nav.querySelector('[aria-selected="true"]'))?.focus();
}

export function cerrarAjustes() {
  if (dialogo.open) dialogo.close();
}

// Lo que pasó adentro de Configuración se anuncia adentro: mientras el diálogo está abierto, el
// resto de la página (y su aviso) queda inerte. Cerrado, va al aviso de siempre.
function avisar(texto) {
  if (!dialogo?.open) {
    aviso(texto);
    return;
  }
  const anuncio = $('ajustes-anuncio');
  anuncio.textContent = '';
  requestAnimationFrame(() => { anuncio.textContent = texto; });
}

function alCerrarAjustes() {
  // Un close que llega tarde (el diálogo ya se volvió a abrir) no toca el que está abierto.
  if (dialogo.open) return;
  $('ajustes-anuncio').textContent = '';
  const destino = abridor;
  abridor = null;
  // Una clave a medio pegar no queda en la página.
  for (const li of panel.querySelectorAll('.prov')) ponerAbierta(li, false);
  if (destino?.isConnected && !destino.closest('[inert]')) destino.focus({ preventScroll: true });
}

function alTecladoEnNav(ev) {
  const tabs = [...nav.querySelectorAll('[role="tab"]')];
  const i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  const destino = {
    ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1,
  }[ev.key];
  if (destino === undefined) return;
  ev.preventDefault();
  const b = tabs[(destino + tabs.length) % tabs.length];
  mostrarSeccion(b.dataset.seccion);
  b.focus();
}

// ---- piezas de las secciones ----

// Una fila de ajuste: título (label o texto), detalle y el control a la derecha.
function fila({ titulo, detalle, control, para, peligro = false }) {
  const f = el('div', 'ajuste');
  const textos = el('div', 'aj-t');
  const t1 = el(para ? 'label' : 'b', peligro ? 'peligro-t' : null, titulo);
  if (para) t1.htmlFor = para;
  textos.append(t1);
  if (detalle != null) {
    const small = el('small', null, detalle);
    small.id = idUnico('aj-d');
    textos.append(small);
    control?.setAttribute?.('aria-describedby', small.id);
  }
  f.append(textos);
  if (control) f.append(control);
  return f;
}

function selector(opciones, valor, alCambiar) {
  const s = el('select');
  s.id = idUnico('aj-s');
  for (const [v, texto] of opciones) {
    const o = el('option', null, texto);
    o.value = v;
    s.append(o);
  }
  s.value = valor;
  s.addEventListener('change', () => alCambiar(s.value));
  return s;
}

function temaActual() {
  const tema = document.documentElement.dataset.tema;
  return tema === 'claro' || tema === 'oscuro' ? tema : 'sistema';
}

function opcionesDeVoz() {
  return [['', t('ajustes.vozAuto')], ...vocesEnEspanol().map((v) => [v.voiceURI, t('ajustes.vozDe', v.name, v.lang)])];
}

function pintarGeneral() {
  const idioma = selector([['es', t('ajustes.espanol')]], 'es', () => {});
  const tema = el('div', 'seg');
  tema.setAttribute('role', 'group');
  tema.setAttribute('aria-label', t('ajustes.temas'));
  const marcarTema = () => {
    for (const b of tema.children) b.setAttribute('aria-pressed', String(b.dataset.tema === temaActual()));
  };
  for (const v of ['claro', 'oscuro', 'sistema']) {
    const b = boton(null, t(`ajustes.${v}`));
    b.dataset.tema = v;
    tema.append(b);
  }
  tema.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-tema]');
    if (!b) return;
    ponerTema(b.dataset.tema);
    marcarTema();
  });
  marcarTema();

  const vista = selector(VISTAS_AL_ABRIR.map((v) => [v, t(`ajustes.vistas.${v}`)]), vistaAlAbrir(), (v) => {
    ponerVistaAlAbrir(v);
    if (v !== 'ultima') ponerVista(v);
  });

  const voz = selector(opcionesDeVoz(), '', (v) => ponerVoz(v));
  const elegida = vozElegida();
  if (elegida && opcionesDeVoz().some(([v]) => v === elegida)) voz.value = elegida;
  voz.dataset.voces = 'si';

  const enter = boton('sw-b');
  enter.setAttribute('role', 'switch');
  enter.setAttribute('aria-label', t('ajustes.enter'));
  enter.append(el('span', 'sw'));
  const detalleEnter = () => (mandarConEnter() ? t('ajustes.enterSi') : t('ajustes.enterNo', t('atajos.mandarConMod')));
  const filaEnter = fila({ titulo: t('ajustes.enter'), detalle: detalleEnter(), control: enter });
  const marcarEnter = () => {
    enter.setAttribute('aria-checked', String(mandarConEnter()));
    filaEnter.querySelector('small').textContent = detalleEnter();
  };
  enter.addEventListener('click', () => {
    ponerMandarConEnter(!mandarConEnter());
    marcarEnter();
  });
  marcarEnter();

  const filaTema = fila({ titulo: t('ajustes.tema'), detalle: t('ajustes.temaDetalle'), control: tema });
  return [
    fila({ titulo: t('ajustes.idioma'), detalle: t('ajustes.idiomaDetalle'), control: idioma, para: idioma.id }),
    filaTema,
    fila({ titulo: t('ajustes.vista'), detalle: t('ajustes.vistaDetalle'), control: vista, para: vista.id }),
    fila({ titulo: t('ajustes.voz'), detalle: t('ajustes.vozDetalle'), control: voz, para: voz.id }),
    filaEnter,
  ];
}

// Las voces del navegador pueden llegar después: si General está abierto, se suman al selector.
function alCambiarVoces() {
  const s = panel?.querySelector('select[data-voces]');
  if (!s) return;
  const valor = s.value || vozElegida() || '';
  s.replaceChildren(...opcionesDeVoz().map(([v, texto]) => {
    const o = el('option', null, texto);
    o.value = v;
    return o;
  }));
  s.value = opcionesDeVoz().some(([v]) => v === valor) ? valor : '';
}

// ---- Modelos y claves ----

function estadoDeClave(id) {
  const entrada = propios.get(id);
  if (!entrada) return t('claves.guardada');
  if (entrada.estado === 'cargando') return t('claves.probando');
  if (entrada.estado === 'clave') return t('claves.noFunciona');
  if (entrada.estado === 'error') return t('claves.sinProbar');
  return t('claves.funciona', entrada.modelos.length);
}

function crearFilaDeClave(p, { abierta = false } = {}) {
  const guardada = Boolean(leerClaves()[p.id]);
  const li = el('li', 'prov');
  li.dataset.proveedor = p.id;
  const cab = el('div', 'prov-cab');
  const textos = el('div', 'prov-t');
  textos.append(el('b', null, p.nombre));
  const detalle = el('small');
  detalle.append(p.desbloquea);
  if (typeof p.linkClave === 'string' && p.linkClave.startsWith('https://')) {
    const link = el('a', 'prov-link');
    link.href = p.linkClave;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.append(t('claves.sacar', nombreCorto(p.nombre)));
    link.insertAdjacentHTML('beforeend', icono('externo'));
    detalle.append(' · ', link);
  }
  textos.append(detalle);
  const estadoTexto = el('small', 'prov-estado', guardada ? estadoDeClave(p.id) : '');
  estadoTexto.setAttribute('role', 'status');
  textos.append(estadoTexto);
  const acc = el('div', 'prov-acc');
  if (guardada) {
    const borrar = boton('boton borde chico', t('claves.borrar'));
    borrar.dataset.accion = 'borrar';
    acc.append(borrar);
  }
  const abrir = boton('boton borde chico', t(guardada ? 'claves.cambiar' : 'claves.agregar'));
  abrir.dataset.accion = 'abrir';
  acc.append(abrir);
  cab.append(textos, acc);

  const form = el('form', 'prov-form');
  form.id = idUnico('clave');
  form.noValidate = true;
  form.autocomplete = 'off';
  abrir.setAttribute('aria-controls', form.id);
  const campo = el('div', 'campo-clave');
  const entrada = el('input');
  entrada.type = 'password';
  entrada.name = `clave-${p.id}`;
  entrada.autocomplete = 'off';
  entrada.spellcheck = false;
  entrada.setAttribute('spellcheck', 'false');
  entrada.setAttribute('autocapitalize', 'off');
  entrada.setAttribute('autocorrect', 'off');
  // Que los gestores de contraseñas no ofrezcan guardarla ni completarla.
  entrada.setAttribute('data-1p-ignore', '');
  entrada.setAttribute('data-lpignore', 'true');
  entrada.setAttribute('data-bwignore', '');
  entrada.setAttribute('aria-label', t('claves.campo', p.nombre));
  entrada.maxLength = MAX_CLAVE + 64; // se avisa si es más larga, en vez de cortarla en silencio
  entrada.placeholder = t('claves.placeholder');
  const ver = boton('icono', null, 'ojo');
  ver.dataset.accion = 'ver';
  ver.setAttribute('aria-pressed', 'false');
  ver.setAttribute('aria-label', t('claves.mostrar'));
  ver.title = t('claves.mostrar');
  campo.append(entrada, ver);
  const error = el('p', 'error-campo');
  error.id = idUnico('clave-error');
  error.setAttribute('role', 'alert');
  const fin = el('div', 'acc');
  const cancelar = boton('boton borde chico', t('claves.cancelar'));
  cancelar.dataset.accion = 'cancelar';
  const guardar = el('button', 'boton chico', t('claves.guardar'));
  guardar.type = 'submit';
  fin.append(cancelar, guardar);
  form.append(campo, error, fin);
  li.append(cab, form);
  ponerAbierta(li, abierta);
  return li;
}

function ponerAbierta(li, abierta) {
  const form = li.querySelector('.prov-form');
  form.hidden = !abierta;
  li.querySelector('[data-accion="abrir"]').setAttribute('aria-expanded', String(abierta));
  if (!abierta) {
    // Lo que se había escrito se va: la clave no queda en la página.
    const entrada = form.querySelector('input');
    entrada.value = '';
    entrada.type = 'password';
    entrada.removeAttribute('aria-invalid');
    entrada.removeAttribute('aria-describedby');
    form.querySelector('[data-accion="ver"]').setAttribute('aria-pressed', 'false');
    form.querySelector('.error-campo').textContent = '';
  }
}

function filaDeClave(id) {
  return panel.querySelector(`.prov[data-proveedor="${CSS.escape(id)}"]`);
}

// Vuelve a armar la fila de un proveedor (después de guardar o borrar) y pone el foco donde sigue.
function repintarFila(id, { foco = null } = {}) {
  const vieja = filaDeClave(id);
  const p = proveedor(id);
  if (!vieja || !p) return;
  const nueva = crearFilaDeClave(p);
  vieja.replaceWith(nueva);
  if (foco) nueva.querySelector(`[data-accion="${foco}"]`)?.focus({ preventScroll: true });
  pintarBorrarTodas();
  pintarUsoDeAuto();
}

// La marca "Auto la usa en código", solo en la clave que Auto usaría, y lo que dice la introducción.
// Se rehace al guardar o borrar: la marca puede pasar a otra fila.
function pintarUsoDeAuto(raiz = panel) {
  const deAuto = claveDeAuto();
  for (const li of raiz.querySelectorAll('.prov')) {
    const marca = li.dataset.proveedor === deAuto ? [' ', el('span', 'prov-auto', t('claves.autoCodigo'))] : [];
    li.querySelector('.prov-t b').replaceChildren(nombreDeProveedor(li.dataset.proveedor), ...marca);
  }
  const intro = [t('claves.intro', estado.modelos.length)];
  const nombres = estado.propiosParaCodigo.map((id) => nombreCorto(nombreDeProveedor(id)));
  if (deAuto) intro.push(t('claves.introConMarca')); else if (nombres.length) intro.push(t('claves.introSinMarca', nombres));
  raiz.querySelector('.intro-claves').textContent = intro.join(' ');
}

function pintarBorrarTodas() {
  const b = panel.querySelector('[data-accion="borrar-todas"]');
  if (b) b.hidden = !tieneClaves();
}

function errorDeClave(form, texto) {
  const entrada = form.querySelector('input');
  const error = form.querySelector('.error-campo');
  error.textContent = texto;
  entrada.setAttribute('aria-invalid', 'true');
  entrada.setAttribute('aria-describedby', error.id);
  entrada.focus();
}

async function guardarDeFila(li) {
  const id = li.dataset.proveedor;
  const form = li.querySelector('.prov-form');
  const crudo = form.querySelector('input').value.trim();
  if (!crudo) return errorDeClave(form, t('claves.vacia'));
  if (crudo.length > MAX_CLAVE) return errorDeClave(form, t('claves.larga'));
  if (!/^[\x21-\x7e]+$/.test(crudo)) return errorDeClave(form, t('claves.invalida'));
  const enNavegador = guardarClave(id, crudo);
  form.querySelector('input').value = '';
  propios.delete(id);
  const nombre = nombreDeProveedor(id);
  avisar(enNavegador ? t('claves.guardadaAviso', nombre) : t('claves.soloPestana'));
  const probando = cargarPropios(id);
  repintarFila(id, { foco: 'abrir' });
  await probando;
  const fila2 = filaDeClave(id);
  const estadoTexto = fila2?.querySelector('.prov-estado');
  if (estadoTexto && leerClaves()[id]) estadoTexto.textContent = estadoDeClave(id);
  pintarPastillaClave(restoDelCupo()?.resto === 0);
  return undefined;
}

function borrarDeFila(li) {
  const id = li.dataset.proveedor;
  borrarClave(id);
  propios.delete(id);
  soltarModeloDe(id);
  avisar(t('claves.borradaAviso', nombreDeProveedor(id)));
  repintarFila(id, { foco: 'abrir' });
  pintarPastillaClave(restoDelCupo()?.resto === 0);
}

// Una clave que se guardó o se borró en otra pestaña: acá cambian las marcas, las filas, el selector y la
// caja. Una fila con el campo abierto no se rearma, para no perder lo que se está pegando.
async function alCambiarClavesAfuera(ev) {
  if (ev.key !== CLAVE && ev.key !== null) return; // null: borraron todo lo del sitio
  const actualizar = () => {
    refrescarSelector?.();
    if (!dialogo.open || seccionActual !== 'modelos') return;
    for (const li of panel.querySelectorAll('.prov')) {
      if (!li.querySelector('.prov-form').hidden) continue;
      const conFoco = li.contains(document.activeElement);
      repintarFila(li.dataset.proveedor, { foco: conFoco ? 'abrir' : null });
    }
    pintarUsoDeAuto();
    pintarBorrarTodas();
  };
  const claves = leerClaves();
  for (const id of [...propios.keys()].filter((x) => !claves[x])) {
    propios.delete(id);
    soltarModeloDe(id);
  }
  const cargas = cargarTodosLosPropios();
  pintarPastillaClave(restoDelCupo()?.resto === 0);
  actualizar();
  await cargas;
  actualizar();
}

// Si la IA de la caja era de una clave que ya no está, la caja vuelve a Auto (sin la clave no anda).
// El chat no se toca: si la clave vuelve, al abrirlo vuelve su IA.
function soltarModeloDe(id) {
  const sinClave = (modelo) => typeof modelo === 'string' && modelo.startsWith(`${id}:`) && !leerClaves()[id];
  if (sinClave(estado.modelo)) ponerModelo('auto', { avisar: false, animar: false });
}

function alTocarModelos(ev) {
  const b = ev.target.closest('[data-accion]');
  const li = b?.closest('.prov');
  if (b?.dataset.accion === 'borrar-todas') {
    confirmarBorrarTodas();
    return;
  }
  if (b?.dataset.accion === 'cancelar-todas') {
    b.closest('.confirmar').remove();
    panel.querySelector('[data-accion="borrar-todas"]')?.focus();
    return;
  }
  if (b?.dataset.accion === 'si-todas') {
    borrarTodasLasClaves();
    return;
  }
  if (!li) return;
  const accion = b.dataset.accion;
  if (accion === 'abrir') {
    const abrir = b.getAttribute('aria-expanded') !== 'true';
    ponerAbierta(li, abrir);
    if (abrir) li.querySelector('input').focus();
  } else if (accion === 'cancelar') {
    ponerAbierta(li, false);
    li.querySelector('[data-accion="abrir"]').focus();
  } else if (accion === 'ver') {
    const entrada = li.querySelector('input');
    const ver = entrada.type === 'password';
    entrada.type = ver ? 'text' : 'password';
    b.setAttribute('aria-pressed', String(ver));
  } else if (accion === 'borrar') {
    borrarDeFila(li);
  }
}

// "Borrar todas las claves" pide confirmar ahí mismo (un Deshacer en el aviso no se podría tocar:
// queda atrás del diálogo).
function confirmarBorrarTodas() {
  const pie = panel.querySelector('.pie-claves');
  if (!pie) return;
  if (pie.querySelector('.confirmar')) {
    pie.querySelector('[data-accion="cancelar-todas"]').focus();
    return;
  }
  const caja = el('div', 'confirmar');
  caja.setAttribute('role', 'group');
  const titulo = el('p', null, t('claves.confirmarTodas'));
  titulo.id = idUnico('confirmar-claves');
  caja.setAttribute('aria-labelledby', titulo.id);
  const acc = el('div', 'acc');
  const cancelar = boton('boton borde chico', t('claves.cancelar'));
  cancelar.dataset.accion = 'cancelar-todas';
  const si = boton('boton chico peligro', t('claves.confirmarTodasSi'));
  si.dataset.accion = 'si-todas';
  acc.append(cancelar, si);
  caja.append(titulo, acc);
  pie.append(caja);
  cancelar.focus();
}

function borrarTodasLasClaves() {
  const antes = Object.keys(leerClaves());
  borrarTodas();
  propios.clear();
  for (const id of antes) soltarModeloDe(id);
  if (dialogo.open && seccionActual === 'modelos') {
    mostrarSeccion('modelos');
    panel.querySelector('.provs [data-accion="abrir"]')?.focus({ preventScroll: true });
  }
  pintarPastillaClave(restoDelCupo()?.resto === 0);
  avisar(t('claves.borradasAviso'));
}

function pintarModelos({ proveedor: abierto = null } = {}) {
  const intro = el('p', 'tenue intro-claves');
  const nota = el('p', 'nota-datos');
  nota.insertAdjacentHTML('beforeend', icono('privacidad'));
  nota.append(el('span', null, t('claves.aviso')));
  const lista = el('ul', 'provs');
  lista.setAttribute('aria-label', t('claves.lista'));
  lista.append(...proveedoresPropios().map((p) => crearFilaDeClave(p, { abierta: p.id === abierto })));
  if (!lista.childElementCount) lista.append(el('li', 'tenue', t('claves.sinLista')));
  const todas = boton('boton borde chico peligro-t', t('claves.borrarTodas'));
  todas.dataset.accion = 'borrar-todas';
  todas.hidden = !tieneClaves();
  const pie = el('div', 'pie-claves');
  pie.append(todas);
  const partes = [intro, nota, lista, pie];
  const raiz = document.createDocumentFragment();
  raiz.append(...partes);
  pintarUsoDeAuto(raiz);
  return partes;
}

// ---- Atajos ----

function pintarAtajos() {
  const tabla = el('table', 'tabla-at');
  const titulo = el('caption', 'solo-lector', t('usuario.atajos'));
  const cuerpo = el('tbody');
  for (const [que, atajo] of TEXTOS.tablaAtajos) {
    const tr = el('tr');
    const td = el('td');
    td.append(el('kbd', null, t(atajo === 'mandar' && !mandarConEnter() ? 'atajos.mandarConMod' : `atajos.${atajo}`)));
    tr.append(el('td', null, que), td);
    cuerpo.append(tr);
  }
  tabla.append(titulo, cuerpo);
  return [tabla];
}

// ---- Privacidad y datos ----

function pintarPrivacidad() {
  const ver = boton('boton borde chico', t('privacidad.ver'));
  ver.dataset.accion = 'archivados';
  const archivados = fila({ titulo: t('privacidad.archivados'), detalle: '…', control: ver });
  almacenDeLaApp().then((a) => a.chats.listar({ archivados: true })).then((chats) => {
    archivados.querySelector('small').textContent = t('privacidad.cuantosArchivados', chats.length);
  }, () => {});

  const exportar = boton('boton borde chico', t('datos.exportar'), 'descargar');
  exportar.dataset.accion = 'exportar';
  const importar = boton('boton borde chico', t('datos.importar'), 'subir');
  importar.dataset.accion = 'importar';
  const borrar = boton('boton borde chico peligro-t', t('privacidad.borrarBoton'));
  borrar.dataset.accion = 'borrar-todo';
  const filaBorrar = fila({ titulo: t('privacidad.borrar'), detalle: t('privacidad.borrarDetalle'), control: borrar, peligro: true });
  filaBorrar.classList.add('fila-borrar');

  const legal = el('div', 'aj-links');
  for (const [href, texto] of [['/terminos/', t('privacidad.terminos')], ['/privacidad/', t('privacidad.politica')]]) {
    const a = el('a', 'boton borde chico', texto);
    a.href = href;
    legal.append(a);
  }
  const nota = el('p', 'nota-datos');
  nota.insertAdjacentHTML('beforeend', icono('privacidad'));
  nota.append(el('span', null, t('datos.nota')));
  return [
    nota,
    archivados,
    fila({ titulo: t('privacidad.exportar'), detalle: t('privacidad.exportarDetalle'), control: exportar }),
    fila({ titulo: t('privacidad.importar'), detalle: t('privacidad.importarDetalle'), control: importar }),
    filaBorrar,
    fila({ titulo: t('privacidad.legal'), detalle: t('privacidad.legalDetalle'), control: legal }),
  ];
}

function abrirConfirmacion() {
  if (panel.querySelector('.confirmar')) {
    panel.querySelector('.confirmar [data-accion="cancelar-borrar"]')?.focus();
    return;
  }
  const caja = el('div', 'confirmar');
  caja.setAttribute('role', 'group');
  const titulo = el('h3', null, t('privacidad.confirmarTitulo'));
  titulo.id = idUnico('confirmar');
  caja.setAttribute('aria-labelledby', titulo.id);
  const texto = el('p', null, t('privacidad.confirmarTexto'));
  texto.id = idUnico('confirmar-t');
  caja.setAttribute('aria-describedby', texto.id);
  const etiqueta = el('label', 'casilla');
  const casilla = el('input');
  casilla.type = 'checkbox';
  casilla.checked = true;
  casilla.name = 'tambien-claves';
  etiqueta.append(casilla, el('span', null, t('privacidad.tambienClaves')));
  const acc = el('div', 'acc');
  const cancelar = boton('boton borde chico', t('privacidad.cancelar'));
  cancelar.dataset.accion = 'cancelar-borrar';
  const si = boton('boton chico peligro', t('privacidad.confirmar'));
  si.dataset.accion = 'confirmar-borrar';
  acc.append(cancelar, si);
  caja.append(titulo, texto, etiqueta, acc);
  panel.querySelector('.fila-borrar').after(caja);
  cancelar.focus();
}

async function borrarTodo(boton) {
  const caja = boton.closest('.confirmar');
  const conClaves = caja.querySelector('input[type="checkbox"]').checked;
  for (const b of caja.querySelectorAll('button')) b.disabled = true;
  try {
    await detenerTodo(); // primero se corta lo que está respondiendo (y se guarda), después se borra
    await (await almacenDeLaApp()).borrarTodo();
  } catch (error) {
    reportError(error);
    for (const b of caja.querySelectorAll('button')) b.disabled = false;
    aviso(t('privacidad.noBorrado'));
    return;
  }
  // Primero al inicio (deja de haber un chat abierto, y la IA vuelve a Auto); después las claves.
  cerrarAjustes();
  ponerProyectoNuevo(null);
  irA('#/');
  if (conClaves) {
    borrarTodas();
    propios.clear();
  }
  window.dispatchEvent(new CustomEvent('quantum:chats', { detail: {} }));
  window.dispatchEvent(new CustomEvent('quantum:proyectos'));
  pintarPastillaClave(restoDelCupo()?.resto === 0);
  aviso(t('privacidad.borrado'));
}

function alTocarPrivacidad(ev) {
  const b = ev.target.closest('[data-accion]');
  if (!b) return;
  switch (b.dataset.accion) {
    // Exportar e importar avisan al terminar: se cierra Configuración para que el aviso se vea.
    case 'archivados': cerrarAjustes(); verArchivados(); break;
    case 'exportar': cerrarAjustes(); exportarTodo(); break;
    case 'importar': cerrarAjustes(); importarTodo(); break;
    case 'borrar-todo': abrirConfirmacion(); break;
    case 'cancelar-borrar':
      b.closest('.confirmar').remove();
      panel.querySelector('[data-accion="borrar-todo"]')?.focus();
      break;
    case 'confirmar-borrar': borrarTodo(b); break;
    default: break;
  }
}

// ---- Novedades ----

function pintarNovedades() {
  return TEXTOS.novedades.map((n) => {
    const d = el('section', 'novedad');
    const h = el('h3', null, n.titulo);
    const lista = el('ul');
    lista.append(...n.puntos.map((p) => el('li', null, p)));
    d.append(el('small', null, n.cuando), h, lista);
    return d;
  });
}

// ---- arranque ----

function alTeclado(ev) {
  const mod = ev.ctrlKey || ev.metaKey;
  if (!mod || ev.altKey) return;
  // Ctrl+, abre Configuración y Ctrl+/ los atajos (en algunos teclados "/" lleva Shift).
  if (ev.key === ',' && !ev.shiftKey) {
    ev.preventDefault();
    abrirAjustes('general');
  } else if (ev.key === '/') {
    ev.preventDefault();
    abrirAjustes('atajos');
  }
}

export function iniciarDialogos() {
  usarClaves(encabezadoPara);
  dialogo = $('ajustes');
  nav = $('ajustes-nav');
  panel = $('ajustes-panel');
  panel.tabIndex = 0;
  pintarNav();
  nav.addEventListener('click', (ev) => {
    const b = ev.target.closest('[role="tab"]');
    if (b) mostrarSeccion(b.dataset.seccion);
  });
  nav.addEventListener('keydown', alTecladoEnNav);
  panel.addEventListener('click', (ev) => {
    if (seccionActual === 'modelos') alTocarModelos(ev);
    else if (seccionActual === 'privacidad') alTocarPrivacidad(ev);
  });
  panel.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const li = ev.target.closest('.prov');
    if (li) guardarDeFila(li);
  });
  $('ajustes-cerrar').addEventListener('click', cerrarAjustes);
  dialogo.addEventListener('close', alCerrarAjustes);
  // Escape cierra solo el diálogo: no llega a la app (que cerraría la capa de la barra). Los atajos
  // de la app (barra, nuevo chat, buscar) tampoco: actuarían atrás del diálogo, donde no se ve.
  dialogo.addEventListener('keydown', (ev) => {
    const deLaApp = (ev.ctrlKey || ev.metaKey) && ['b', 'k', 'o'].includes(ev.key.toLowerCase());
    if (ev.key === 'Escape' || deLaApp) ev.stopPropagation();
    if (deLaApp) ev.preventDefault();
  });
  // Tocar el fondo (fuera de la caja) cierra.
  dialogo.addEventListener('click', (ev) => { if (ev.target === dialogo) cerrarAjustes(); });
  const orientar = () => nav.setAttribute('aria-orientation', matchMedia('(max-width: 640px)').matches ? 'horizontal' : 'vertical');
  matchMedia('(max-width: 640px)').addEventListener('change', orientar);
  orientar();

  $('modelo').addEventListener('click', abrirSelector);
  $('b-usuario').addEventListener('click', menuDeLaPersona);
  $('b-clave').addEventListener('click', () => {
    if (tieneClaves()) abrirSelector(); else abrirAjustes('modelos');
  });
  document.addEventListener('keydown', alTeclado);
  window.speechSynthesis?.addEventListener?.('voiceschanged', alCambiarVoces);

  window.addEventListener('quantum:abrir-claves', (ev) => {
    ev.preventDefault(); // atendido: chat.js no muestra su aviso de respaldo
    abrirAjustes('modelos', { proveedor: ev.detail?.proveedor ?? null });
  });
  window.addEventListener('storage', alCambiarClavesAfuera);
  window.addEventListener('quantum:valoracion', alValorar);
  window.addEventListener('quantum:respuesta', actualizarCupo);
  window.addEventListener('quantum:modelos', () => { cargarTodosLosPropios(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') actualizarCupo(); });

  sumarALaPaleta((consulta) => {
    const items = [
      { icono: 'ajustes', texto: t('usuario.configuracion'), atajo: t('atajos.configuracion'), hacer: () => abrirAjustes('general') },
      { icono: 'llave', texto: t('ajustes.modelos'), hacer: () => abrirAjustes('modelos') },
      { icono: 'teclado', texto: t('usuario.atajos'), atajo: t('atajos.verAtajos'), hacer: () => abrirAjustes('atajos') },
      { icono: 'novedades', texto: t('usuario.novedades'), hacer: () => abrirAjustes('novedades') },
    ];
    const normal = (x) => String(x).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    return [t('ajustes.titulo'), items.filter((i) => !consulta || normal(i.texto).includes(consulta))];
  });

  pintarCupo();
  actualizarCupo();
}
