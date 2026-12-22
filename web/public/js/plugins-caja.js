// Los plugins en la caja de escribir: el + con interruptores, las pastillas de los que están prendidos,
// los comandos con / y la sugerencia "¿Usar <plugin>?" cuando el pedido coincide con uno apagado.
import { t } from './textos.js';
import { icono } from './marca.js';
import { abrirMenu, aviso } from './flotantes.js';
import { actualizarCaja, estado, irA } from './app.js';
import { activos, alternar, instalados, pluginPorId } from './plugins.js';

const PLAN = 'plan'; // el Modo plan tiene su lugar propio en el +
const MS_SUGERIR = 350;
const MIN_SUGERIR = 12; // letras: con menos no se sabe qué quiere
const MAX_TEXTO = 2000; // para sugerir alcanza con el principio
const MARGEN = 8;

const $ = (id) => document.getElementById(id);
const normalizar = (x) => String(x ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function el(etiqueta, clase, texto) {
  const e = document.createElement(etiqueta);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  return e;
}

// ---- el + ----

const deInterruptor = (p) => ({ accion: p.id, texto: p.nombre, detalle: p.descripcion, icono: p.icono, interruptor: p.activo });

// boton: el + o, en el celular, la pastilla "N plugins".
async function abrirMas(boton) {
  const lista = instalados();
  const plan = lista.find((p) => p.id === PLAN);
  const otros = lista.filter((p) => p !== plan);
  const items = lista.length ? [{ nota: { titulo: t('plugins.caja.titulo'), texto: t('plugins.caja.quedan') } }] : [];
  if (plan) items.push({ titulo: t('plugins.caja.herramientas') }, deInterruptor(plan), { separador: true });
  if (otros.length) items.push({ titulo: t('plugins.caja.plugins') }, ...otros.map(deInterruptor));
  items.push({ accion: 'tienda:', texto: t('plugins.caja.verTodos'), detalle: t('plugins.caja.verTodosDetalle', lista.length), icono: 'plug', alPie: true });
  const elegido = await abrirMenu(boton, items, {
    arriba: estado.ruta?.nombre === 'chat', ancho: 320, etiqueta: lista.length ? `${t('caja.mas')}. ${t('plugins.caja.quedan')}` : t('caja.mas'),
    alAlternar: (id) => alternar(id), // el interruptor cambia con las pastillas (marcarEnElMenu)
  });
  if (elegido === 'tienda:') irA('#/plugins');
  else if (!boton.getClientRects().length) {
    // La pastilla se va si quedó uno solo o ninguno: el foco, que estaba en ella o en el menú, pasa al +.
    const activo = document.activeElement;
    if (!activo || activo === document.body || $('flota').contains(activo)) $('b-mas').focus({ preventScroll: true });
  }
}

// En el mismo momento que las pastillas: no espera a que se guarde.
function marcarEnElMenu() {
  for (const b of document.querySelectorAll('#flota [role="menuitemcheckbox"]')) {
    const p = pluginPorId(b.dataset.accion);
    if (p) b.setAttribute('aria-checked', String(p.activo));
  }
}

// ---- las pastillas ----

// Una por plugin y, para cuando no entran (en el celular, con más de uno), una sola que los junta y abre
// el +: cuál se ve lo decide el CSS según data-n y el ancho.

let juntas; // la pastilla "N plugins": siempre el mismo botón, así el menú que abre sigue atado a él

function pintarPastillas() {
  const cont = $('activos');
  const lista = activos();
  const quitares = () => [...cont.querySelectorAll('.pastilla button')];
  const foco = quitares().indexOf(document.activeElement);
  const teclado = foco >= 0 && document.activeElement.matches(':focus-visible');
  const antes = new Set([...cont.querySelectorAll('.pastilla')].map((x) => x.dataset.id));
  cont.dataset.n = lista.length > 1 ? 'varios' : String(lista.length);
  juntas.textContent = t('plugins.caja.cuantos', lista.length);
  juntas.setAttribute('aria-label', t('plugins.caja.cuantosDetalle', lista.map((p) => p.nombre)));
  for (const vieja of cont.querySelectorAll('.pastilla')) vieja.remove();
  juntas.before(...lista.map((p) => {
    const s = el('span', antes.has(p.id) ? 'pastilla' : 'pastilla entra');
    s.dataset.id = p.id;
    s.title = p.nombre;
    s.insertAdjacentHTML('beforeend', icono(p.icono));
    const quitar = el('button');
    quitar.type = 'button';
    quitar.setAttribute('aria-label', t('plugins.caja.quitar', p.nombre));
    quitar.insertAdjacentHTML('beforeend', icono('cerrar'));
    quitar.addEventListener('click', () => alternar(p.id, false));
    s.append(el('span', 'txt-p', p.nombre), quitar);
    return s;
  }));
  // Con el teclado, el foco pasa a la que quedó en ese lugar o al +; tocando, se suelta.
  if (teclado) (quitares()[Math.min(foco, lista.length - 1)] ?? $('b-mas')).focus({ preventScroll: true });
}

// ---- comandos con / ----
// Con la lista abierta la caja es un combobox: el foco sigue en el texto y las flechas mueven la opción
// activa (aria-activedescendant). Cerrada, vuelve a ser un campo de texto común.

let lista; // #comandos, un popover manual: no le saca el foco a la caja ni se corta contra el borde
let opciones = [];
let activa = 0;
let descartada = false; // la cerró con Escape: no vuelve hasta empezar otro comando

const listaAbierta = () => lista.matches(':popover-open');

function comandos(buscado) {
  const q = normalizar(buscado);
  const plan = pluginPorId(PLAN);
  const deLosPlugins = [...instalados()].sort((a, b) => Number(b === plan) - Number(a === plan)).map((p) => ({
    comando: p.comando, nombre: p.nombre, icono: p.icono, detalle: p.activo ? t('plugins.caja.apagar') : p.descripcion, id: p.id,
  }));
  const puntaje = (c) => (c.comando === q ? 0 : c.comando.startsWith(q) ? 1 : c.comando.includes(q) || normalizar(c.nombre).includes(q) ? 2 : 3);
  return [...deLosPlugins, { comando: 'plugins', nombre: t('plugins.titulo'), icono: 'plug', detalle: t('plugins.caja.abrirTienda'), tienda: true }]
    .map((c, i) => [puntaje(c), i, c]).filter(([p]) => p < 3).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , c]) => c);
}

function cerrarLista() {
  if (!listaAbierta()) return;
  lista.hidePopover();
  opciones = [];
  for (const a of ['role', 'aria-expanded', 'aria-controls', 'aria-activedescendant', 'aria-autocomplete']) $('texto').removeAttribute(a);
}

function marcar(k) {
  const ops = lista.querySelectorAll('[role="option"]');
  activa = (k + ops.length) % ops.length;
  ops.forEach((op, i) => op.setAttribute('aria-selected', String(i === activa)));
  $('texto').setAttribute('aria-activedescendant', ops[activa].id);
  ops[activa].scrollIntoView({ block: 'nearest' });
}

function ubicarLista() {
  const r = $('caja').getBoundingClientRect();
  const arriba = r.top - MARGEN * 2;
  const abajo = innerHeight - r.bottom - MARGEN * 2;
  const vaArriba = arriba >= 180 || arriba >= abajo;
  lista.style.setProperty('--alto', `${Math.round(Math.min(340, Math.max(120, vaArriba ? arriba : abajo)))}px`);
  lista.style.setProperty('--ancho', `${Math.round(Math.min(r.width, 460))}px`);
  lista.style.setProperty('--x', `${Math.round(r.left)}px`);
  lista.style.setProperty('--y', `${Math.round(vaArriba ? r.top - lista.offsetHeight - MARGEN : r.bottom + MARGEN)}px`);
}

function abrirLista(buscado) {
  opciones = comandos(buscado);
  if (!opciones.length) {
    cerrarLista();
    return;
  }
  lista.replaceChildren(...opciones.map((c, i) => {
    const op = el('div', 'p-op');
    op.id = `cmd-${i}`;
    op.dataset.k = String(i);
    op.setAttribute('role', 'option');
    op.insertAdjacentHTML('beforeend', icono(c.icono));
    const textos = el('span', 'cmd-t');
    const arriba = el('span');
    arriba.append(el('span', 'mono', `/${c.comando}`), ` · ${c.nombre}`);
    textos.append(arriba, el('small', null, c.detalle));
    op.append(textos);
    return op;
  }));
  if (!listaAbierta()) lista.showPopover();
  const texto = $('texto');
  texto.setAttribute('role', 'combobox');
  texto.setAttribute('aria-expanded', 'true');
  texto.setAttribute('aria-controls', lista.id);
  texto.setAttribute('aria-autocomplete', 'list');
  ubicarLista();
  marcar(0);
}

async function usar(comando, resto = '') {
  const texto = $('texto');
  cerrarLista();
  texto.value = resto;
  actualizarCaja();
  if (comando.tienda) {
    irA('#/plugins');
    return;
  }
  const estaba = pluginPorId(comando.id)?.activo === true;
  const quedo = await alternar(comando.id, resto ? true : undefined);
  if (quedo !== estaba) aviso(t(quedo ? 'plugins.prendido' : 'plugins.seApago', comando.nombre));
}

function alEscribir() {
  const v = $('texto').value;
  const solo = /^\/([^\s/]*)$/.exec(v);
  if (!solo) descartada = false;
  // "/tutor " o "/tutor explicame…": el comando entero también lo prende y el resto queda en la caja.
  const conResto = /^\/([a-z0-9-]+)\s([\s\S]*)$/i.exec(v);
  const exacto = conResto && comandos(conResto[1]).find((c) => c.comando === conResto[1].toLowerCase());
  if (exacto && !(exacto.id && pluginPorId(exacto.id).activo && !conResto[2])) usar(exacto, conResto[2]);
  else if (solo && !descartada) abrirLista(solo[1]);
  else cerrarLista();
  programarSugerencia();
}

function alTeclear(ev) {
  if (!listaAbierta() || ev.target !== $('texto') || ev.isComposing || ev.keyCode === 229) return;
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') marcar(activa + (ev.key === 'ArrowDown' ? 1 : -1));
  else if ((ev.key === 'Enter' && !ev.shiftKey) || (ev.key === 'Tab' && !ev.shiftKey)) usar(opciones[activa]);
  else if (ev.key === 'Escape') {
    descartada = true;
    cerrarLista();
  } else return;
  // No llega al texto (Enter mandaría el mensaje) ni a la app (Escape cerraría la barra).
  ev.preventDefault();
  ev.stopPropagation();
}

function iniciarLista() {
  lista = el('div', 'flota comandos');
  lista.id = 'comandos';
  lista.popover = 'manual';
  lista.setAttribute('role', 'listbox');
  lista.setAttribute('aria-label', t('plugins.caja.comandos'));
  $('app').append(lista);
  // Tocar una opción no le saca el foco a la caja.
  lista.addEventListener('pointerdown', (ev) => ev.preventDefault());
  lista.addEventListener('mousedown', (ev) => ev.preventDefault());
  lista.addEventListener('click', (ev) => {
    const op = ev.target.closest('[role="option"]');
    if (op) usar(opciones[Number(op.dataset.k)]);
  });
  lista.addEventListener('pointermove', (ev) => {
    const op = ev.target.closest('[role="option"]');
    if (op && Number(op.dataset.k) !== activa) marcar(Number(op.dataset.k));
  });
  // En captura y en la caja: antes que el Enter de chat.js, que está en el texto.
  $('caja').addEventListener('keydown', alTeclear, true);
  $('texto').addEventListener('blur', cerrarLista);
  window.addEventListener('resize', () => { if (listaAbierta()) ubicarLista(); });
  window.addEventListener('quantum:ruta', cerrarLista);
}

// ---- la sugerencia ----

let sug; // #sug-plugin
let sugerido = null; // id
let tSugerir = 0;
const rechazados = new Set(); // "No, gracias": no vuelven en esta visita

const COMUNES = new Set(('para como cuando donde desde hasta sobre entre este esta estos estas esto todo toda todos todas algo cada otro otra '
  + 'usar usalo usala usarlo hacer hace haces tiene tener puede pueden poder quiere quieras necesita pide pedis pidas user when this that with from '
  + 'your have will should skill whenever using used asks want wants need needs their them they about into also more than').split(' '));
const palabras = (texto) => normalizar(texto).split(/[^a-z0-9]+/).filter(Boolean);
const raiz = (p) => p.slice(0, 6);

// Los del paquete traen "claves" (alcanza con una) y "palabras" (hacen falta dos). De los demás salen
// de su nombre y su descripción, y también hacen falta dos.
function puntaje(p, texto, raices) {
  if (p.origen === 'quantum') {
    const hay = (x) => texto.includes(` ${x}`);
    return (p.claves.some(hay) ? 10 : 0) + p.palabras.filter(hay).length;
  }
  const propias = new Set(palabras(`${p.nombre} ${p.descripcion}`).filter((x) => x.length >= 4 && !COMUNES.has(x)).map(raiz));
  return [...propias].filter((x) => raices.has(x)).length;
}

function mejorPlugin(crudo) {
  const lista2 = palabras(crudo.slice(0, MAX_TEXTO));
  const texto = ` ${lista2.join(' ')} `;
  const raices = new Set(lista2.map(raiz));
  let mejor = null;
  let puntos = 1;
  for (const p of instalados()) {
    if (rechazados.has(p.id)) continue;
    const suma = puntaje(p, texto, raices);
    if (suma > puntos) [mejor, puntos] = [p, suma];
  }
  // Si el que mejor va ya está prendido, no hay nada que sugerir.
  return mejor?.activo ? null : mejor;
}

function pintarSugerencia(p) {
  if ((p?.id ?? null) === sugerido) return;
  sugerido = p?.id ?? null;
  const conFoco = sug.contains(document.activeElement);
  const teclado = conFoco && document.activeElement.matches(':focus-visible');
  sug.hidden = !p;
  if (p) {
    sug.querySelector('.sug-t').textContent = t('plugins.caja.sugerencia', p.nombre);
    sug.querySelector('[data-sug="si"]').setAttribute('aria-label', t('plugins.usar', p.nombre));
    sug.querySelector('[data-sug="no"]').setAttribute('aria-label', t('plugins.caja.noUsar', p.nombre));
    $('anuncio').textContent = t('plugins.caja.anuncio', p.nombre);
  } else if (teclado) $('texto').focus({ preventScroll: true });
}

function sugerir() {
  const v = $('texto').value.trim();
  pintarSugerencia(v.length >= MIN_SUGERIR && !v.startsWith('/') ? mejorPlugin(v) : null);
}

function programarSugerencia() {
  clearTimeout(tSugerir);
  if (!$('texto').value.trim()) sugerir(); else tSugerir = setTimeout(sugerir, MS_SUGERIR);
}

function iniciarSugerencia() {
  sug = el('div', 'sug-plugin');
  sug.id = 'sug-plugin';
  sug.hidden = true;
  sug.insertAdjacentHTML('beforeend', icono('plug'));
  const si = el('button', 'boton chico', t('plugins.caja.usar'));
  si.type = 'button';
  si.dataset.sug = 'si';
  const no = el('button', 'icono');
  no.type = 'button';
  no.dataset.sug = 'no';
  no.insertAdjacentHTML('beforeend', icono('cerrar'));
  sug.append(el('span', 'sug-t'), si, no);
  si.addEventListener('click', async () => {
    const p = pluginPorId(sugerido);
    pintarSugerencia(null);
    if (p && await alternar(p.id, true)) aviso(t('plugins.prendido', p.nombre));
  });
  no.addEventListener('click', () => {
    rechazados.add(sugerido);
    pintarSugerencia(null);
  });
  $('caja').prepend(sug);
  // Al mandar, la caja se vacía sin avisar con un evento: se mira después.
  $('caja').addEventListener('submit', () => queueMicrotask(programarSugerencia));
  $('sugerencias').addEventListener('click', () => queueMicrotask(programarSugerencia));
}

// ---- arranque ----

export function iniciarPluginsEnLaCaja() {
  $('b-mas').setAttribute('aria-haspopup', 'menu');
  $('b-mas').addEventListener('click', () => abrirMas($('b-mas')));
  juntas = el('button', 'pastilla-n');
  juntas.type = 'button';
  juntas.setAttribute('aria-haspopup', 'menu');
  juntas.setAttribute('aria-expanded', 'false');
  juntas.addEventListener('click', () => abrirMas(juntas));
  $('activos').append(juntas);
  $('activos').setAttribute('role', 'group');
  $('activos').setAttribute('aria-label', t('plugins.caja.activos'));
  iniciarLista();
  iniciarSugerencia();
  $('texto').addEventListener('input', alEscribir);
  window.addEventListener('quantum:plugins', () => {
    pintarPastillas();
    marcarEnElMenu();
    if (listaAbierta()) alEscribir(); else programarSugerencia();
  });
}
