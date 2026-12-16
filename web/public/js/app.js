// Arranque de Quantum: textos e íconos, tema, vistas, barra lateral, rutas y el inicio con el átomo.
// La conversación (Tarea 13, chat.js), la lista de chats, las páginas y la paleta (14, barra.js,
// paginas.js y paleta.js), el selector y la configuración (15) y los plugins (16) se montan sobre
// este armazón.
//
// Rutas: #/ (inicio), #/chat/<id>, y las páginas #/chats, #/proyectos, #/proyecto/<id> y #/artefactos.
// Eventos que manda en window: quantum:ruta { nombre: 'inicio' } | { nombre: 'chat', id } |
// { nombre: 'pagina', pagina, id? }, quantum:vista { vista } (ya aplicada en <div class="app"
// data-vista>) y quantum:modelos (llegó /api/modelos: estado.modelos, estado.ias,
// estado.proveedores y estado.cadenas ya están).
import { t, TEXTOS, ES_MAC, aplicarTextos } from './textos.js';
import { icono, ponerIconos } from './marca.js';
import { iniciarLuz, ambiente, alCambiarMovimiento } from './luz.js';
import { crearAtomo } from './atomo.js';
import { aviso, conTransicion } from './flotantes.js';
import { api } from './api.js';
// chat.js también importa de este módulo: solo usa lo de acá adentro de funciones, después del arranque.
import { iniciarConversacion } from './chat.js';
import { iniciarListaDeChats } from './barra.js';
import { iniciarPaginas } from './paginas.js';
import { iniciarPaleta } from './paleta.js';

const CLAVES = { tema: 'quantum.tema', vista: 'quantum.vista', barra: 'quantum.barra', movimiento: 'quantum.movimiento' };
const VISTAS = ['normal', 'detallada', 'enfoque'];
const COLOR_EMPRESA = {
  OpenAI: '--ia-openai', Google: '--ia-google', Alibaba: '--ia-alibaba', 'Z.ai': '--ia-zai', DeepSeek: '--ia-deepseek',
  Mistral: '--ia-mistral', Meta: '--ia-meta', Moonshot: '--ia-moonshot',
};

export const colorDeEmpresa = (empresa) => COLOR_EMPRESA[empresa] || '--ia-propia';

// Estado compartido con las demás partes de la app.
export const estado = {
  modelos: [], // tal como llegan de /api/modelos
  proveedores: [], // de /api/modelos: [{ id, nombre, casa, ... }]
  cadenas: {}, // de /api/modelos: las listas de Auto por intención { codigo: [ids], razonar: [...], charla: [...] }
  ias: [], // [{ id, nombre, para, empresa, color }], en el mismo orden que los electrones
  elegida: -1, // índice en ias, -1 = Auto
  modelo: 'auto', // id del modelo elegido o 'auto'
  vista: 'normal',
  barraPlegada: false, // en la compu
  ruta: { nombre: 'inicio' },
  atomo: null,
  enviando: false, // la caja está esperando una respuesta (Mandar es Detener)
  proyectoNuevo: null, // id del proyecto de "Nuevo chat en <proyecto>": el chat que se cree es suyo
};

const $ = (id) => document.getElementById(id);
const angosta = matchMedia('(max-width: 720px)');
const sistemaOscuro = matchMedia('(prefers-color-scheme: dark)');

function leer(clave) {
  try { return localStorage.getItem(clave); } catch { return null; }
}
function guardar(clave, valor) {
  try {
    if (valor == null) localStorage.removeItem(clave); else localStorage.setItem(clave, valor);
  } catch { /* sin localStorage: se usa solo en esta pestaña */ }
}

let app;
let barra;
let principal;
let bAbrir;
let bPlegar;
let vistas;
let indicador;
let ambienteBase = null;

// ---- tema y movimiento ----

// tema: 'claro' | 'oscuro' | 'sistema'
export function ponerTema(tema) {
  const raiz = document.documentElement;
  if (tema === 'claro' || tema === 'oscuro') {
    raiz.dataset.tema = tema;
    guardar(CLAVES.tema, tema);
  } else {
    delete raiz.dataset.tema;
    guardar(CLAVES.tema, null);
  }
  estado.atomo?.redibujar();
}

// Reducir movimiento propio de la app (además del que pide el sistema).
export function ponerMovimiento(reducido) {
  const raiz = document.documentElement;
  if (reducido) raiz.dataset.movimiento = 'reducido'; else delete raiz.dataset.movimiento;
  guardar(CLAVES.movimiento, reducido ? 'reducido' : null);
  estado.atomo?.redibujar();
}

// ---- vistas ----

function moverIndicador({ animar = true } = {}) {
  const elegido = vistas.querySelector('[aria-selected="true"]');
  if (!elegido) return;
  if (!animar) indicador.classList.add('quieto');
  indicador.style.setProperty('--x', `${elegido.offsetLeft}px`);
  indicador.style.setProperty('--w', `${elegido.offsetWidth}px`);
  if (!animar) {
    void indicador.offsetWidth; // aplica la posición sin transición antes de volver a activarla
    indicador.classList.remove('quieto');
  }
}

export function ponerVista(vista, { animar = true } = {}) {
  const v = VISTAS.includes(vista) ? vista : 'normal';
  const antes = estado.vista;
  estado.vista = v;
  // Primero el estado de las pestañas y el indicador, en el momento: así nunca queda una vista atrás.
  for (const b of vistas.querySelectorAll('[role="tab"]')) {
    const si = b.dataset.vista === v;
    b.setAttribute('aria-selected', String(si));
    b.tabIndex = si ? 0 : -1;
  }
  moverIndicador({ animar });
  guardar(CLAVES.vista, v);
  // Se compara con el estado, no con data-vista: la transición lo escribe un cuadro después.
  if (antes === v && app.dataset.vista === v) return;
  if (v === 'enfoque') cerrarCapa({ devolverFoco: false });
  if (animar) conTransicion(aplicarVista); else aplicarVista();
}

// Aplica el último estado pedido: si llegan dos cambios seguidos, gana el último.
function aplicarVista() {
  if (app.dataset.vista === estado.vista) return;
  app.dataset.vista = estado.vista;
  actualizarBarra();
  window.dispatchEvent(new CustomEvent('quantum:vista', { detail: { vista: estado.vista } }));
}

function iniciarVistas() {
  vistas = document.querySelector('.vistas');
  indicador = vistas.querySelector('.indicador');
  const pestanas = [...vistas.querySelectorAll('[role="tab"]')];
  vistas.addEventListener('click', (ev) => {
    const b = ev.target.closest('[role="tab"]');
    if (b) ponerVista(b.dataset.vista);
  });
  vistas.addEventListener('keydown', (ev) => {
    const i = pestanas.indexOf(document.activeElement);
    if (i < 0) return;
    const destino = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: pestanas.length - 1 }[ev.key];
    if (destino === undefined) return;
    ev.preventDefault();
    const b = pestanas[(destino + pestanas.length) % pestanas.length];
    ponerVista(b.dataset.vista);
    b.focus();
  });
  new ResizeObserver(() => moverIndicador({ animar: false })).observe(vistas);
  document.fonts?.ready.then(() => moverIndicador({ animar: false }));
  ponerVista(leer(CLAVES.vista), { animar: false });
}

// ---- barra lateral ----

const capaAbierta = () => app.hasAttribute('data-barra-abierta');

function actualizarBarra() {
  const capa = angosta.matches;
  // En Enfoque la barra no se ve: nunca deja la columna principal inerte.
  const abierta = capa && capaAbierta() && app.dataset.vista !== 'enfoque';
  const plegada = !capa && app.dataset.barra === 'plegada';
  barra.inert = capa && !abierta;
  principal.inert = abierta;
  bAbrir.setAttribute('aria-expanded', String(abierta));
  const etiqueta = capa ? 'barra.cerrar' : plegada ? 'barra.desplegar' : 'barra.plegar';
  bPlegar.setAttribute('aria-label', t(etiqueta));
  bPlegar.title = t('atajos.conAtajo', t(etiqueta), t('atajos.barra'));
  bPlegar.setAttribute('aria-expanded', String(capa ? abierta : !plegada));
  // Plegada, cada botón muestra su nombre al pasar el puntero.
  for (const b of barra.querySelectorAll('.nav-b')) {
    if (plegada) b.title = b.querySelector('.txt')?.textContent || ''; else b.removeAttribute('title');
  }
}

function abrirCapa() {
  app.setAttribute('data-barra-abierta', '');
  actualizarBarra();
  bPlegar.focus();
}

// Exportada para quien navega sin pasar por la barra (la paleta, por ejemplo).
export function cerrarCapa({ devolverFoco = true } = {}) {
  if (!capaAbierta()) return;
  app.removeAttribute('data-barra-abierta');
  actualizarBarra();
  if (devolverFoco) bAbrir.focus();
}

function ponerPlegada(plegada, { animar = true } = {}) {
  estado.barraPlegada = plegada;
  guardar(CLAVES.barra, plegada ? 'plegada' : null);
  if (animar) conTransicion(aplicarPlegada); else aplicarPlegada();
}

// Aplica el último estado pedido (dos Ctrl+B seguidos dejan la barra como estaba).
function aplicarPlegada() {
  if (estado.barraPlegada) app.dataset.barra = 'plegada'; else delete app.dataset.barra;
  actualizarBarra();
}

// Botón de la barra y Ctrl+B: en el celular abre o cierra la capa; en la compu la pliega.
// En Enfoque la barra no se ve: quien aprieta Ctrl+B quiere verla, así que vuelve a Normal y la muestra.
export function alternarBarra() {
  if (estado.vista === 'enfoque') {
    if (angosta.matches) {
      ponerVista('normal', { animar: false });
      abrirCapa();
    } else {
      if (estado.barraPlegada) ponerPlegada(false, { animar: false });
      ponerVista('normal');
    }
    return;
  }
  if (angosta.matches) {
    if (capaAbierta()) cerrarCapa(); else abrirCapa();
    return;
  }
  ponerPlegada(!estado.barraPlegada);
}

function iniciarBarra() {
  estado.barraPlegada = leer(CLAVES.barra) === 'plegada';
  aplicarPlegada();
  bPlegar.addEventListener('click', alternarBarra);
  bAbrir.addEventListener('click', abrirCapa);
  $('velo').addEventListener('click', () => cerrarCapa());
  // Elegir algo en la capa la cierra (antes de que la acción mueva el foco a donde haga falta).
  barra.addEventListener('click', (ev) => {
    if (!capaAbierta() || ev.target.closest('#b-plegar')) return;
    const elegido = ev.target.closest('a, button');
    // Un botón que abre un menú (el ⋯ de cada chat) deja la capa abierta.
    if (elegido && !elegido.hasAttribute('aria-haspopup')) cerrarCapa();
  }, true);
  // Con el teclado, el foco va a la caja; tocando o con el mouse no (en el celular abriría el teclado).
  $('b-nuevo').addEventListener('click', (ev) => nuevoChat({ teclado: ev.detail === 0 || ev.currentTarget.matches(':focus-visible') }));
  angosta.addEventListener('change', () => {
    if (!angosta.matches) app.removeAttribute('data-barra-abierta');
    actualizarBarra();
  });
  actualizarBarra();
}

export function nuevoChat({ teclado = true } = {}) {
  ponerProyectoNuevo(null);
  irA('#/');
  if (teclado) $('texto').focus();
}

// "Nuevo chat en <proyecto>": el inicio lo muestra arriba de la caja y el chat que se cree es suyo.
// proyecto: { id, nombre } o null.
export function ponerProyectoNuevo(proyecto) {
  estado.proyectoNuevo = proyecto?.id ?? null;
  $('en-proyecto-texto').textContent = proyecto ? t('proyectos.nuevoChatEn', proyecto.nombre) : '';
  $('en-proyecto').hidden = !proyecto;
}

// Cómo se está moviendo la persona: con el teclado (Tab, Shift+Tab, flechas) o con el mouse o el
// dedo. Queda en <html data-entrada="teclado|puntero">: la caja de escribir muestra el contorno de
// foco fuerte solo con teclado; tocando o con el mouse, el borde suave de la muestra aprobada.
const TECLAS_DE_MOVERSE = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
function iniciarEntrada() {
  const raiz = document.documentElement;
  document.addEventListener('keydown', (ev) => {
    if (TECLAS_DE_MOVERSE.has(ev.key)) raiz.dataset.entrada = 'teclado';
  }, true);
  document.addEventListener('pointerdown', () => { raiz.dataset.entrada = 'puntero'; }, true);
}

function iniciarTeclado() {
  document.addEventListener('keydown', (ev) => {
    const mod = ev.ctrlKey || ev.metaKey;
    const tecla = ev.key.toLowerCase();
    if (mod && !ev.shiftKey && !ev.altKey && tecla === 'b') {
      ev.preventDefault();
      alternarBarra();
    } else if (mod && ev.shiftKey && !ev.altKey && tecla === 'o') {
      ev.preventDefault();
      nuevoChat();
    } else if (ev.key === 'Escape' && capaAbierta()) {
      ev.preventDefault();
      cerrarCapa();
    }
  });
}

// ---- rutas: #/ (inicio), #/chat/<id> y las páginas ----

const PAGINAS = ['chats', 'proyectos', 'artefactos'];

function leerRuta() {
  const hash = location.hash;
  const m = /^#\/(chat|proyecto)\/([^/]+)$/.exec(hash);
  if (m) {
    try {
      const id = decodeURIComponent(m[2]);
      return m[1] === 'chat' ? { nombre: 'chat', id } : { nombre: 'pagina', pagina: 'proyecto', id };
    } catch { /* id mal formado: al inicio */ }
  }
  const pagina = /^#\/([a-z]+)$/.exec(hash)?.[1];
  if (PAGINAS.includes(pagina)) return { nombre: 'pagina', pagina };
  return { nombre: 'inicio' };
}

// Va a una ruta y la muestra en el momento (sin esperar el hashchange): así lo que sigue, como poner
// el foco en la caja, ya encuentra la pantalla nueva. Si ya se estaba ahí, la vuelve a mostrar.
export function irA(hash) {
  if (location.hash !== hash) history.pushState(null, '', hash);
  mostrarRuta();
}

// Lee la ruta de la dirección y la muestra. Quien cambia la dirección con history.pushState (sin
// hashchange) la llama a mano, por ejemplo dentro de una View Transition.
export function mostrarRuta() {
  const ruta = leerRuta();
  estado.ruta = ruta;
  const enChat = ruta.nombre === 'chat';
  const enPagina = ruta.nombre === 'pagina';
  const caja = $('caja');
  const conFoco = caja.contains(document.activeElement) ? document.activeElement : null;
  app.dataset.ruta = ruta.nombre;
  // Ir a otro lado cierra la capa de la barra del celular (lo que se eligió ya está en pantalla).
  cerrarCapa({ devolverFoco: false });
  // "Nuevo chat en <proyecto>" vale solo mientras se está en el inicio.
  if (ruta.nombre !== 'inicio') ponerProyectoNuevo(null);
  $('charla').hidden = enPagina;
  $('pagina').hidden = !enPagina;
  $('inicio').hidden = enChat;
  $('hilo').hidden = !enChat;
  $('abajo').hidden = !enChat;
  // La caja baja a la conversación o vuelve al centro del inicio; mover un nodo le saca el foco.
  if (enChat) $('abajo').prepend(caja); else $('centro').append(caja);
  conFoco?.focus({ preventScroll: true });
  if (!enChat) {
    estado.atomo?.reiniciar();
    ambiente(ambienteBase);
  }
  window.dispatchEvent(new CustomEvent('quantum:ruta', { detail: ruta }));
}

// ---- inicio: IAs, átomo, sugerencias y caja ----

// i: índice en estado.ias, -1 = Auto.
function elegirIA(i, { avisar = true } = {}) {
  const ia = estado.ias[i];
  const indice = ia ? i : -1;
  estado.elegida = indice;
  estado.modelo = ia ? ia.id : 'auto';
  for (const b of $('ias').querySelectorAll('.ia')) b.setAttribute('aria-pressed', String(Number(b.dataset.i) === indice));
  $('modelo-texto').textContent = ia ? ia.nombre : t('caja.auto');
  if (ia) $('modelo').style.setProperty('--c', `var(${ia.color})`); else $('modelo').style.removeProperty('--c');
  ambienteBase = ia ? ia.color : null;
  ambiente(ambienteBase);
  estado.atomo?.marcar(indice);
  if (ia) estado.atomo?.onda(indice);
  if (avisar) aviso(ia ? t('avisos.elegiste', ia.nombre) : t('avisos.auto'));
}

// Elige un modelo por id ('auto' o el id de /api/modelos).
export function elegirModelo(id, opciones) {
  elegirIA(estado.ias.findIndex((ia) => ia.id === id), opciones);
}

// El globo se mueve en cada cuadro: las medidas se guardan (la del globo al cambiar su texto,
// la del lienzo cuando cambia de tamaño) para no forzar el cálculo de la página en cada cuadro.
let globoDe = -1;
let anchoGlobo = 0;
let anchoLienzo = 0;
let medirGlobo = false;
function alResaltar(i, punto) {
  const globo = $('globo');
  if (i !== globoDe) {
    globoDe = i;
    ambiente(i >= 0 ? estado.ias[i].color : ambienteBase);
    if (i < 0) {
      globo.classList.remove('ver');
      return;
    }
    const nombre = document.createElement('b');
    nombre.textContent = estado.ias[i].nombre;
    globo.replaceChildren(nombre, document.createTextNode(` · ${estado.ias[i].para}`));
    globo.classList.add('ver');
    medirGlobo = true;
  }
  if (i < 0 || !punto) return;
  if (medirGlobo) {
    anchoGlobo = globo.offsetWidth;
    medirGlobo = false;
  }
  const ancho = anchoLienzo;
  const w = anchoGlobo;
  const x = w >= ancho ? ancho / 2 : Math.min(Math.max(punto.x, w / 2), ancho - w / 2);
  globo.style.setProperty('--x', `${Math.round(x)}px`);
  globo.style.setProperty('--y', `${Math.round(punto.y)}px`);
}

function pintarIAs() {
  const cont = $('ias');
  const botones = estado.ias.map((ia, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ia';
    b.dataset.i = String(i);
    b.title = ia.para;
    b.setAttribute('aria-pressed', 'false');
    b.style.setProperty('--c', `var(${ia.color})`);
    const punto = document.createElement('span');
    punto.className = 'punto';
    b.append(punto, document.createTextNode(ia.nombre));
    return b;
  });
  cont.replaceChildren(...botones);
}

// Las etiquetas: tocar una la elige (otra vez, vuelve a Auto); pasar por encima ilumina su electrón.
function iniciarEtiquetas() {
  const cont = $('ias');
  const resaltar = (ev) => {
    const b = ev.target.closest?.('.ia');
    const i = b ? Number(b.dataset.i) : -1;
    ambiente(i >= 0 ? estado.ias[i].color : ambienteBase);
    estado.atomo?.resaltar(i);
  };
  const apagar = () => {
    ambiente(ambienteBase);
    estado.atomo?.resaltar(-1);
  };
  cont.addEventListener('click', (ev) => {
    const b = ev.target.closest('.ia');
    if (!b) return;
    const i = Number(b.dataset.i);
    elegirIA(i === estado.elegida ? -1 : i);
  });
  cont.addEventListener('pointerover', resaltar);
  cont.addEventListener('focusin', resaltar);
  cont.addEventListener('pointerleave', apagar);
  cont.addEventListener('focusout', (ev) => { if (!cont.contains(ev.relatedTarget)) apagar(); });
}

async function traerModelos() {
  try {
    const datos = await api.modelos();
    return datos && typeof datos === 'object' ? datos : {};
  } catch {
    return null;
  }
}

async function iniciarIAs() {
  const datos = await traerModelos();
  if (!datos) aviso(t('avisos.sinModelos'));
  estado.modelos = Array.isArray(datos?.modelos) ? datos.modelos : [];
  estado.proveedores = Array.isArray(datos?.proveedores) ? datos.proveedores : [];
  estado.cadenas = datos?.cadenas && typeof datos.cadenas === 'object' ? datos.cadenas : {};
  estado.ias = estado.modelos.map((m) => ({
    id: m.id, nombre: m.nombre, para: m.para, empresa: m.empresa, color: colorDeEmpresa(m.empresa),
  }));
  $('leyenda').textContent = t('inicio.leyenda', estado.ias.length);
  pintarIAs();
  new ResizeObserver(([e]) => {
    anchoLienzo = e.contentRect.width;
    medirGlobo = true; // su ancho máximo depende de la pantalla
  }).observe($('lienzo'));
  estado.atomo = crearAtomo($('atomo'), {
    ias: estado.ias,
    alElegir: (i) => elegirIA(i === estado.elegida ? -1 : i),
    alResaltar,
  });
  window.dispatchEvent(new CustomEvent('quantum:modelos'));
}

function crecer(texto) {
  texto.style.height = 'auto';
  texto.style.height = `${Math.min(texto.scrollHeight, 200)}px`;
}

// Ajusta el alto de la caja y el botón Mandar (que mientras responde es Detener y sigue activo).
export function actualizarCaja() {
  const texto = $('texto');
  crecer(texto);
  $('mandar').disabled = !texto.value.trim() && !estado.enviando;
}

function iniciarCaja() {
  const texto = $('texto');
  texto.addEventListener('input', actualizarCaja);

  const sugerencias = $('sugerencias');
  sugerencias.replaceChildren(...TEXTOS.sugerencias.map(([ic, etiqueta], k) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'luz';
    b.dataset.k = String(k);
    b.insertAdjacentHTML('beforeend', icono(ic));
    b.append(etiqueta);
    return b;
  }));
  sugerencias.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    texto.value = TEXTOS.sugerencias[Number(b.dataset.k)][2];
    actualizarCaja();
    texto.focus();
    texto.setSelectionRange(texto.value.length, texto.value.length);
  });
}

// ---- arranque ----

function arrancar() {
  app = $('app');
  barra = $('barra');
  principal = $('principal');
  bAbrir = $('b-abrir');
  bPlegar = $('b-plegar');

  aplicarTextos();
  ponerIconos();
  if (ES_MAC) {
    for (const el of document.querySelectorAll('[aria-keyshortcuts]')) {
      el.setAttribute('aria-keyshortcuts', el.getAttribute('aria-keyshortcuts').replaceAll('Control', 'Meta'));
    }
  }
  const tema = leer(CLAVES.tema);
  if (tema === 'claro' || tema === 'oscuro') document.documentElement.dataset.tema = tema;
  if (leer(CLAVES.movimiento) === 'reducido') document.documentElement.dataset.movimiento = 'reducido';

  iniciarLuz(app);
  iniciarBarra();
  iniciarVistas();
  iniciarTeclado();
  iniciarEntrada();
  iniciarCaja();
  iniciarEtiquetas();
  iniciarConversacion();
  iniciarListaDeChats();
  iniciarPaginas();
  iniciarPaleta();
  $('b-sin-proyecto').addEventListener('click', (ev) => {
    ponerProyectoNuevo(null);
    if (ev.detail === 0 || ev.currentTarget.matches(':focus-visible')) $('texto').focus();
  });
  window.addEventListener('hashchange', mostrarRuta);
  mostrarRuta();

  sistemaOscuro.addEventListener('change', () => estado.atomo?.redibujar());
  alCambiarMovimiento(() => estado.atomo?.redibujar());
  iniciarIAs();
}

arrancar();
