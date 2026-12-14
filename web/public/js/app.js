// Arranque de Quantum: textos e íconos, tema, vistas, barra lateral, rutas y el inicio con el átomo.
// La conversación (Tarea 13), la lista de chats (14), el selector y la configuración (15) y los
// plugins (16) se montan sobre este armazón.
import { t, TEXTOS, aplicarTextos } from './textos.js';
import { icono, ponerIconos } from './marca.js';
import { iniciarLuz, ambiente, alCambiarMovimiento } from './luz.js';
import { crearAtomo } from './atomo.js';
import { aviso, conTransicion } from './flotantes.js';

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
  ias: [], // [{ id, nombre, para, empresa, color }], en el mismo orden que los electrones
  elegida: -1, // índice en ias, -1 = Auto
  modelo: 'auto', // id del modelo elegido o 'auto'
  vista: 'normal',
  ruta: { nombre: 'inicio' },
  atomo: null,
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
  estado.vista = v;
  // Primero el estado de las pestañas y el indicador, en el momento: así nunca queda una vista atrás.
  for (const b of vistas.querySelectorAll('[role="tab"]')) {
    const si = b.dataset.vista === v;
    b.setAttribute('aria-selected', String(si));
    b.tabIndex = si ? 0 : -1;
  }
  moverIndicador({ animar });
  guardar(CLAVES.vista, v);
  if (app.dataset.vista === v) return;
  if (v === 'enfoque') cerrarCapa({ devolverFoco: false });
  const cambiar = () => {
    app.dataset.vista = v;
    actualizarBarra();
  };
  if (animar) conTransicion(cambiar); else cambiar();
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
  const abierta = capa && capaAbierta();
  const plegada = !capa && app.dataset.barra === 'plegada';
  barra.inert = capa && !abierta;
  principal.inert = abierta;
  bAbrir.setAttribute('aria-expanded', String(abierta));
  const etiqueta = capa ? 'barra.cerrar' : plegada ? 'barra.desplegar' : 'barra.plegar';
  bPlegar.setAttribute('aria-label', t(etiqueta));
  bPlegar.title = `${t(etiqueta)} (Ctrl+B)`;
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

function cerrarCapa({ devolverFoco = true } = {}) {
  if (!capaAbierta()) return;
  app.removeAttribute('data-barra-abierta');
  actualizarBarra();
  if (devolverFoco) bAbrir.focus();
}

// Botón de la barra y Ctrl+B: en el celular abre o cierra la capa; en la compu la pliega.
export function alternarBarra() {
  if (angosta.matches) {
    if (capaAbierta()) cerrarCapa(); else abrirCapa();
    return;
  }
  const plegar = app.dataset.barra !== 'plegada';
  guardar(CLAVES.barra, plegar ? 'plegada' : null);
  conTransicion(() => {
    if (plegar) app.dataset.barra = 'plegada'; else delete app.dataset.barra;
    actualizarBarra();
  });
}

function iniciarBarra() {
  if (leer(CLAVES.barra) === 'plegada') app.dataset.barra = 'plegada';
  bPlegar.addEventListener('click', alternarBarra);
  bAbrir.addEventListener('click', abrirCapa);
  $('velo').addEventListener('click', () => cerrarCapa());
  // Elegir algo en la capa la cierra (antes de que la acción mueva el foco a donde haga falta).
  barra.addEventListener('click', (ev) => {
    if (!capaAbierta() || ev.target.closest('#b-plegar')) return;
    if (ev.target.closest('a, button')) cerrarCapa();
  }, true);
  $('b-nuevo').addEventListener('click', nuevoChat);
  angosta.addEventListener('change', () => {
    if (!angosta.matches) app.removeAttribute('data-barra-abierta');
    actualizarBarra();
  });
  actualizarBarra();
}

function nuevoChat() {
  if (location.hash === '#/') mostrarRuta(); else location.hash = '#/';
  $('texto').focus();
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

// ---- rutas: #/ (inicio) y #/chat/<id> ----

function leerRuta() {
  const m = /^#\/chat\/([^/]+)$/.exec(location.hash);
  if (m) {
    try { return { nombre: 'chat', id: decodeURIComponent(m[1]) }; } catch { /* id mal formado: al inicio */ }
  }
  return { nombre: 'inicio' };
}

function mostrarRuta() {
  const ruta = leerRuta();
  estado.ruta = ruta;
  const enChat = ruta.nombre === 'chat';
  const caja = $('caja');
  const conFoco = caja.contains(document.activeElement) ? document.activeElement : null;
  $('inicio').hidden = enChat;
  $('hilo').hidden = !enChat;
  $('abajo').hidden = !enChat;
  // La caja baja a la conversación o vuelve al centro del inicio; mover un nodo le saca el foco.
  if (enChat) $('abajo').prepend(caja); else $('centro').append(caja);
  conFoco?.focus({ preventScroll: true });
  if (!enChat) estado.atomo?.reiniciar();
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

let globoDe = -1;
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
  }
  if (i < 0 || !punto) return;
  const ancho = $('lienzo').clientWidth;
  const w = globo.offsetWidth;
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
    const r = await fetch('/api/modelos');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const datos = await r.json();
    return Array.isArray(datos?.modelos) ? datos.modelos : [];
  } catch {
    return null;
  }
}

async function iniciarIAs() {
  const modelos = await traerModelos();
  if (!modelos) aviso(t('avisos.sinModelos'));
  estado.modelos = modelos || [];
  estado.ias = estado.modelos.map((m) => ({
    id: m.id, nombre: m.nombre, para: m.para, empresa: m.empresa, color: colorDeEmpresa(m.empresa),
  }));
  $('leyenda').textContent = t('inicio.leyenda', estado.ias.length);
  pintarIAs();
  estado.atomo = crearAtomo($('atomo'), {
    ias: estado.ias,
    alElegir: (i) => elegirIA(i === estado.elegida ? -1 : i),
    alResaltar,
  });
}

function crecer(texto) {
  texto.style.height = 'auto';
  texto.style.height = `${Math.min(texto.scrollHeight, 200)}px`;
}

function iniciarCaja() {
  const texto = $('texto');
  const mandar = $('mandar');
  const actualizar = () => {
    crecer(texto);
    mandar.disabled = !texto.value.trim();
  };
  texto.addEventListener('input', actualizar);
  // Mandar lo conecta la Tarea 13.
  $('caja').addEventListener('submit', (ev) => ev.preventDefault());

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
    actualizar();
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
  const tema = leer(CLAVES.tema);
  if (tema === 'claro' || tema === 'oscuro') document.documentElement.dataset.tema = tema;
  if (leer(CLAVES.movimiento) === 'reducido') document.documentElement.dataset.movimiento = 'reducido';

  iniciarLuz(app);
  iniciarBarra();
  iniciarVistas();
  iniciarTeclado();
  iniciarCaja();
  iniciarEtiquetas();
  window.addEventListener('hashchange', mostrarRuta);
  mostrarRuta();

  sistemaOscuro.addEventListener('change', () => estado.atomo?.redibujar());
  alCambiarMovimiento(() => estado.atomo?.redibujar());
  iniciarIAs();
}

arrancar();
