// Lo que flota: menús (un solo popover para toda la app), avisos con deshacer y transiciones de vista.
import { t } from './textos.js';
import { icono, q } from './marca.js';
import { movimientoReducido } from './luz.js';

const MARGEN = 8;
const SEPARACION = 6;
const MS_AVISO = 2400;
const MS_AVISO_DESHACER = 6000;

let flota = null;
let abierto = null; // { boton, resolver, devolverA }

function obtenerFlota() {
  if (flota && flota.isConnected) return flota;
  flota = document.getElementById('flota');
  if (!flota) {
    flota = document.createElement('div');
    flota.id = 'flota';
    flota.className = 'flota';
    (document.getElementById('app') || document.body).append(flota);
  }
  flota.popover = 'auto';
  flota.addEventListener('toggle', (ev) => {
    if (ev.newState === 'closed') terminar(null, { devolverFoco: flota.contains(document.activeElement) });
  });
  flota.addEventListener('keydown', alTeclado);
  flota.addEventListener('click', (ev) => {
    const boton = ev.target.closest('[data-accion]');
    if (!boton || boton.disabled) return;
    terminar(boton.dataset.accion);
  });
  return flota;
}

const opciones = () => [...flota.querySelectorAll('[data-accion]:not(:disabled)')];

function alTeclado(ev) {
  if (ev.key === 'Escape' || ev.key === 'Tab') {
    // Escape cierra solo el menú: no llega a la app (que cerraría la barra, por ejemplo).
    ev.preventDefault();
    ev.stopPropagation();
    cerrarMenu();
    return;
  }
  if (flota.getAttribute('role') !== 'menu') return;
  const lista = opciones();
  const i = lista.indexOf(document.activeElement);
  const ir = (k) => { ev.preventDefault(); lista[(k + lista.length) % lista.length]?.focus(); };
  if (ev.key === 'ArrowDown') ir(i + 1);
  else if (ev.key === 'ArrowUp') ir(i < 0 ? -1 : i - 1);
  else if (ev.key === 'Home') ir(0);
  else if (ev.key === 'End') ir(-1);
}

// Saca el menú de la pantalla y resuelve la promesa pendiente.
// Si el botón que lo abrió ya no está en la página, el foco va a devolverA() (su reemplazo), si hay.
function terminar(accion, { devolverFoco = true } = {}) {
  if (!abierto) return;
  const { boton, resolver, devolverA } = abierto;
  abierto = null;
  boton.setAttribute('aria-expanded', 'false');
  if (flota.matches(':popover-open')) flota.hidePopover();
  if (devolverFoco) {
    const destino = boton.isConnected ? boton : devolverA?.();
    destino?.setAttribute('aria-expanded', 'false');
    destino?.focus({ preventScroll: true });
  }
  resolver(accion);
}

export function cerrarMenu() {
  terminar(null);
}

function crearOpcion(item) {
  if (item.separador) {
    const sep = document.createElement('div');
    sep.className = 'sep';
    sep.setAttribute('role', 'separator');
    return sep;
  }
  if (item.titulo) {
    const tit = document.createElement('div');
    tit.className = 'm-tit';
    tit.setAttribute('role', 'presentation');
    tit.textContent = item.titulo;
    return tit;
  }
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.accion = item.accion;
  b.tabIndex = -1;
  b.setAttribute('role', item.marcado === undefined ? 'menuitem' : 'menuitemradio');
  if (item.marcado !== undefined) b.setAttribute('aria-checked', String(!!item.marcado));
  if (item.peligro) b.classList.add('peligro');
  if (item.deshabilitado) b.disabled = true;
  if (item.color) {
    const punto = document.createElement('span');
    punto.className = 'punto';
    b.style.setProperty('--c', `var(${item.color})`);
    b.append(punto);
  } else if (item.q) {
    b.insertAdjacentHTML('beforeend', q());
  } else if (item.icono) {
    b.insertAdjacentHTML('beforeend', icono(item.icono));
  }
  const texto = document.createElement('span');
  texto.className = 't';
  const principal = document.createElement(item.detalle ? 'b' : 'span');
  principal.textContent = item.texto;
  texto.append(principal);
  if (item.detalle) {
    const detalle = document.createElement('small');
    detalle.textContent = item.detalle;
    texto.append(detalle);
  }
  b.append(texto);
  if (item.marcado) b.insertAdjacentHTML('beforeend', `<span class="ok-m">${icono('ok')}</span>`);
  return b;
}

function ubicar(boton, { arriba = false, derecha = false } = {}) {
  const r = boton.getBoundingClientRect();
  const w = flota.offsetWidth;
  const h = flota.offsetHeight;
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  let x = derecha ? r.right - w : r.left;
  x = Math.max(MARGEN, Math.min(x, vw - w - MARGEN));
  let y = arriba ? r.top - h - SEPARACION : r.bottom + SEPARACION;
  if (!arriba && y + h > vh - MARGEN) y = r.top - h - SEPARACION;
  if (arriba && y < MARGEN) y = r.bottom + SEPARACION;
  y = Math.max(MARGEN, Math.min(y, vh - h - MARGEN));
  flota.style.setProperty('--x', `${Math.round(x)}px`);
  flota.style.setProperty('--y', `${Math.round(y)}px`);
}

// items: [{ accion, texto, detalle?, icono?, color?, q?, marcado?, peligro?, deshabilitado? }
//         | { separador: true } | { titulo }]
// Devuelve la acción elegida, o null si se cerró sin elegir (Escape, clic afuera, Tab).
// Tocar otra vez el botón que lo abrió lo cierra. opciones.devolverA: función que da a dónde
// devolver el foco si el botón ya no está (por ejemplo, el mismo botón de una lista que se repintó).
export function abrirMenu(boton, items, opciones = {}) {
  return mostrar(boton, items.map(crearOpcion), 'menu', opciones);
}

// Un cartel con contenido propio (por ejemplo, el "por qué" de una respuesta) en el mismo popover,
// como diálogo: se cierra con Escape, Tab o clic afuera y devuelve el foco al botón.
export function abrirInfo(boton, nodos, opciones = {}) {
  return mostrar(boton, nodos, 'dialog', opciones);
}

function mostrar(boton, nodos, rol, { arriba = false, derecha = false, ancho = 0, etiqueta, devolverA = null } = {}) {
  obtenerFlota();
  if (abierto?.boton === boton) {
    cerrarMenu();
    return Promise.resolve(null);
  }
  if (abierto) terminar(null, { devolverFoco: false });
  flota.replaceChildren(...nodos);
  flota.setAttribute('role', rol);
  flota.setAttribute('aria-label', etiqueta || boton.getAttribute('aria-label') || t('flotantes.menu'));
  if (rol === 'menu') flota.removeAttribute('tabindex'); else flota.tabIndex = -1;
  if (ancho) flota.style.setProperty('--ancho', `${ancho}px`);
  else flota.style.removeProperty('--ancho');

  return new Promise((resolver) => {
    abierto = { boton, resolver, devolverA };
    boton.setAttribute('aria-haspopup', rol);
    boton.setAttribute('aria-expanded', 'true');
    // Con source, el botón queda como "invocador": tocarlo no cierra el menú por clic afuera.
    try {
      flota.showPopover({ source: boton });
    } catch {
      flota.showPopover();
    }
    ubicar(boton, { arriba, derecha });
    const primera = rol === 'menu'
      ? flota.querySelector('[aria-checked="true"]:not(:disabled)') || opciones()[0]
      : flota;
    primera?.focus({ preventScroll: true });
  });
}

// ---- avisos ----
const MS_FUNDIDO = 220; // lo que dura la salida (--d-2)
let tAviso = 0;
let tLimpiar = 0;
let msAviso = MS_AVISO;
let avisoConListeners = null;
const encima = { foco: false, puntero: false };

// Cuenta de nuevo el tiempo del aviso, salvo que el foco o el puntero estén encima.
function programarAviso(ms) {
  clearTimeout(tAviso);
  if (encima.foco || encima.puntero) return;
  tAviso = setTimeout(ocultarAviso, ms);
}

function obtenerAviso() {
  let el = document.getElementById('aviso');
  if (!el) {
    el = document.createElement('div');
    el.id = 'aviso';
    el.className = 'aviso';
    el.setAttribute('role', 'status');
    (document.getElementById('principal') || document.body).append(el);
  }
  if (avisoConListeners !== el) {
    avisoConListeners = el;
    // Mientras el foco o el puntero están encima, no se va.
    el.addEventListener('focusin', () => {
      encima.foco = true;
      clearTimeout(tAviso);
    });
    el.addEventListener('focusout', (ev) => {
      if (el.contains(ev.relatedTarget)) return;
      encima.foco = false;
      programarAviso(msAviso / 2);
    });
    el.addEventListener('pointerenter', () => {
      encima.puntero = true;
      clearTimeout(tAviso);
    });
    el.addEventListener('pointerleave', () => {
      encima.puntero = false;
      programarAviso(msAviso / 2);
    });
  }
  return el;
}

// Cuando el aviso se va o cambia con el foco adentro: si el foco llegó con el teclado vuelve a la
// caja; si llegó tocando o con el mouse se suelta (en el celular, la caja abriría el teclado).
function focoDelAviso(el) {
  const activo = document.activeElement;
  if (!activo || !el.contains(activo)) return null;
  return activo.matches(':focus-visible') ? 'teclado' : 'puntero';
}
function moverFocoTrasAviso(origen) {
  if (origen === 'teclado') document.getElementById('texto')?.focus({ preventScroll: true });
  else if (origen === 'puntero') document.activeElement?.blur();
}

// Saca el aviso y, después de la salida, lo vacía: así el botón "Deshacer" invisible
// no queda ni en el orden del Tab ni para el lector de pantalla.
function ocultarAviso() {
  clearTimeout(tAviso);
  clearTimeout(tLimpiar);
  const el = document.getElementById('aviso');
  if (!el) return;
  moverFocoTrasAviso(focoDelAviso(el));
  encima.foco = false;
  encima.puntero = false;
  el.classList.remove('ver');
  if (movimientoReducido()) el.replaceChildren();
  else tLimpiar = setTimeout(() => el.replaceChildren(), MS_FUNDIDO);
}

// Un aviso corto abajo; con deshacer, suma el botón "Deshacer" y dura más.
export function aviso(texto, { deshacer } = {}) {
  const el = obtenerAviso();
  clearTimeout(tLimpiar);
  const span = document.createElement('span');
  span.textContent = texto;
  const origen = focoDelAviso(el);
  el.replaceChildren(span);
  moverFocoTrasAviso(origen);
  encima.foco = false;
  msAviso = deshacer ? MS_AVISO_DESHACER : MS_AVISO;
  if (deshacer) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = t('avisos.deshacer');
    b.addEventListener('click', () => {
      ocultarAviso();
      deshacer();
    });
    el.append(b);
  }
  el.classList.add('ver');
  programarAviso(msAviso);
}

// Cambios de vista y de panel con View Transitions; sin soporte o con "reducir movimiento", directo.
export function conTransicion(fn) {
  if (document.startViewTransition && !movimientoReducido() && document.visibilityState === 'visible') {
    try {
      const vt = document.startViewTransition(fn);
      // Si empieza otra transición, esta se salta (el cambio igual se aplica): no es un error.
      vt.ready.catch(() => {});
      vt.finished.catch(() => {});
      // Un error del cambio mismo se informa como cualquier error, sin dejar la promesa rechazada.
      return vt.updateCallbackDone.catch((err) => reportError(err));
    } catch {
      // El navegador no pudo empezar la transición: se hace el cambio sin animar.
    }
  }
  fn();
  return Promise.resolve();
}
