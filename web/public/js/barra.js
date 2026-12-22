// La barra lateral: la lista de chats (Fijados, uno por proyecto y Recientes), el punto de "no
// leído", la barra de luz del chat abierto, el menú de cada chat (también en el título de arriba) y
// los botones que llevan a las páginas. La lista se arma desde el almacén y se vuelve a pintar
// cuando algo cambia (quantum:chats, quantum:proyectos); los cambios a un chat pasan por
// cambiarChat() de chat.js, para no pisar el que está en memoria.
//
// Manda en window: quantum:proyectos (se creó, cambió o borró un proyecto) y quantum:chats { id }
// (se borró o se devolvió un chat).
import { t } from './textos.js';
import { icono } from './marca.js';
import { abrirMenu, aviso } from './flotantes.js';
import { acortar, almacenDeLaApp, MAX_NOMBRE } from './almacen.js';
import { cambiarChat, chatActual, detener, obtenerChat, soltarNaciente } from './chat.js';
import { estado, irA } from './app.js';
import { fichaDeModelo } from './mensajes.js';
// dialogos.js también importa de este módulo: solo se usa adentro de funciones, después del arranque.
import { abrirComentario } from './dialogos.js';

const LARGO_NOMBRE = MAX_NOMBRE; // cambiar el nombre de un chat: lo mismo que acepta importar
const LARGO_PROYECTO = 60;

const $ = (id) => document.getElementById(id);
const nuevoId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
export const rutaDeChat = (id) => `#/chat/${encodeURIComponent(id)}`;
export const rutaDeProyecto = (id) => `#/proyecto/${encodeURIComponent(id)}`;
export const porNombre = (a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' });

export const avisarProyectos = () => window.dispatchEvent(new CustomEvent('quantum:proyectos'));
const avisarChats = (id) => window.dispatchEvent(new CustomEvent('quantum:chats', { detail: { id } }));

// Lo último que se pintó de cada chat: el menú se arma con esto en el momento del clic.
const resumenes = new Map();

let turno = 0; // el pintado más nuevo pedido: uno viejo que llega tarde no pisa al nuevo
let programado = false;
let renombrando = false; // mientras se cambia un nombre en la lista no se repinta (se perdería el campo)
// Mientras un menú de la lista (o su submenú) está abierto tampoco: se perdería el botón que lo abrió
// y, con él, su aria-expanded y a dónde vuelve el foco. Lo que llegó en el medio se pinta al cerrarlo.
let conMenu = false;
let atrasado = false;
// Cada menú abierto lleva su número: al pasar de un menú a otro, el primero se cierra después de que
// se abrió el segundo, y solo el último puede soltar la espera.
let menuVivo = 0;
let enfocarLuego = null; // { id, tipo: 'enlace' | 'mas' }: a dónde va el foco cuando termine el próximo pintado

// ---- la lista ----

function el(etiqueta, clase, texto) {
  const e = document.createElement(etiqueta);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  return e;
}

const chatAbierto = () => (estado.ruta?.nombre === 'chat' ? estado.ruta.id : null);
const filaDe = (id) => document.querySelector(`#lista .chat[data-id="${CSS.escape(id)}"]`);

function crearFila(chat) {
  const titulo = chat.titulo || t('barra.sinTitulo');
  const li = el('li', 'chat');
  li.dataset.id = chat.id;
  li.classList.toggle('nolei', chat.noLeido);
  const enlace = el('a', 'chat-a');
  enlace.href = rutaDeChat(chat.id);
  enlace.append(el('span', 'chat-t', titulo));
  if (chat.noLeido) enlace.append(el('span', 'solo-lector', t('barra.sinLeer')));
  const mas = el('button', 'icono mas');
  mas.type = 'button';
  mas.setAttribute('aria-haspopup', 'menu');
  mas.setAttribute('aria-expanded', 'false');
  mas.setAttribute('aria-label', t('barra.opcionesDe', titulo));
  mas.title = t('barra.opcionesDe', titulo);
  mas.insertAdjacentHTML('beforeend', icono('puntos'));
  li.append(enlace, mas);
  return li;
}

function crearGrupoDeProyecto(proyecto, chats) {
  const seccion = el('section', 'grupo-chats');
  seccion.dataset.proyecto = proyecto.id;
  const h = el('h2', 'grupo');
  const enlace = el('a', 'grupo-a');
  enlace.href = rutaDeProyecto(proyecto.id);
  enlace.insertAdjacentHTML('beforeend', icono('carpeta'));
  enlace.append(el('span', null, proyecto.nombre));
  h.append(enlace);
  const ul = el('ul', 'chats');
  ul.append(...chats.map(crearFila));
  seccion.append(h, ul);
  return seccion;
}

// El chat abierto lleva la barra de luz y aria-current; los demás no.
function marcarActivo() {
  const abierto = chatAbierto();
  for (const li of document.querySelectorAll('#lista .chat')) {
    const si = li.dataset.id === abierto;
    li.classList.toggle('act', si);
    const enlace = li.querySelector('.chat-a');
    if (si) enlace?.setAttribute('aria-current', 'page'); else enlace?.removeAttribute('aria-current');
  }
}

// Dónde estaba el foco dentro de la lista, para ponerlo en el mismo lugar después de pintar.
function focoEnLista() {
  const activo = document.activeElement;
  const li = activo?.closest?.('#lista .chat');
  if (!li) return null;
  const filas = [...document.querySelectorAll('#lista .chat')];
  return {
    id: li.dataset.id, tipo: activo.classList.contains('mas') ? 'mas' : 'enlace', indice: filas.indexOf(li),
    teclado: activo.matches(':focus-visible'),
  };
}

function enfocarFila({ id, tipo, indice, teclado }) {
  let li = filaDe(id);
  if (!li) {
    // La fila se fue (se archivó, se borró, se movió): con el teclado, el foco pasa a la que quedó en
    // su lugar; tocando, se suelta.
    if (!teclado) return;
    const filas = [...document.querySelectorAll('#lista .chat')];
    li = filas[Math.min(indice, filas.length - 1)];
    if (!li) {
      $('b-nuevo').focus({ preventScroll: true });
      return;
    }
  }
  li.querySelector(tipo === 'mas' ? '.mas' : '.chat-a')?.focus({ preventScroll: true });
}

async function pintarLista() {
  if (renombrando || conMenu) {
    atrasado = true;
    return;
  }
  atrasado = false;
  const este = ++turno;
  let chats;
  let proyectos;
  try {
    const a = await almacenDeLaApp();
    [chats, proyectos] = await Promise.all([a.chats.listar({ archivados: false }), a.proyectos.listar()]);
  } catch (error) {
    reportError(error);
    return;
  }
  if (este !== turno) return;
  if (renombrando || conMenu) {
    atrasado = true;
    return;
  }

  proyectos.sort(porNombre);
  const ids = new Set(proyectos.map((p) => p.id));
  resumenes.clear();
  for (const c of chats) resumenes.set(c.id, { titulo: c.titulo, fijado: c.fijado, noLeido: c.noLeido, archivado: c.archivado, proyectoId: c.proyectoId ?? null });

  const foco = enfocarLuego ?? focoEnLista();
  enfocarLuego = null;

  const lista = $('lista');
  const fijados = chats.filter((c) => c.fijado);
  const recientes = chats.filter((c) => !c.fijado && !ids.has(c.proyectoId));
  const seccionFijados = lista.querySelector('[data-grupo="fijados"]');
  seccionFijados.querySelector('.chats').replaceChildren(...fijados.map(crearFila));
  seccionFijados.hidden = !fijados.length;
  lista.querySelector('[data-grupo="proyectos"]').replaceChildren(
    ...proyectos.map((p) => crearGrupoDeProyecto(p, chats.filter((c) => !c.fijado && c.proyectoId === p.id))),
  );
  const seccionRecientes = lista.querySelector('[data-grupo="recientes"]');
  seccionRecientes.querySelector('.chats').replaceChildren(...recientes.map(crearFila));
  // "Tus chats van a aparecer acá" solo cuando no hay ningún chat; si están en otros grupos, Recientes no se ve.
  seccionRecientes.hidden = !recientes.length && chats.length > 0;
  marcarActivo();
  if (foco) enfocarFila(foco);
}

export function programarLista() {
  if (programado) return;
  programado = true;
  queueMicrotask(() => {
    programado = false;
    pintarLista();
  });
}

// ---- el menú de cada chat ----

const irAlInicio = () => irA('#/');

// Deshacer de algo que se hizo con el chat abierto: si la persona sigue en el inicio, vuelve a él.
function volverSiSigueAhi(id, estabaAbierto) {
  if (estabaAbierto && estado.ruta?.nombre === 'inicio') location.hash = rutaDeChat(id);
}

async function copiarConversacion(id) {
  const chat = await obtenerChat(id);
  if (!chat) return;
  const partes = [chat.titulo];
  for (const m of chat.mensajes) {
    if (m.archivado || !m.texto) continue;
    const quien = m.rol === 'usuario' ? t('barra.copiaVos') : (fichaDeModelo(m.modelo || '').nombre || t('barra.copiaIA'));
    partes.push(`${quien}:\n${m.texto}`);
  }
  try {
    await navigator.clipboard.writeText(partes.join('\n\n'));
    aviso(t('barra.copiado'));
  } catch {
    aviso(t('chat.noCopiado'));
  }
}

async function moverAProyecto(boton, id, proyectoId) {
  let proyectos = [];
  try {
    proyectos = (await (await almacenDeLaApp()).proyectos.listar()).sort(porNombre);
  } catch (error) {
    reportError(error);
  }
  const items = [{ titulo: t(proyectos.length ? 'barra.moverA' : 'barra.sinProyectos') }];
  for (const p of proyectos) items.push({ accion: `p:${p.id}`, texto: p.nombre, icono: 'carpeta', marcado: p.id === proyectoId });
  if (!proyectos.length) items.push({ accion: 'continuar', texto: t('barra.continuar'), icono: 'proyecto' });
  if (proyectoId) items.push({ separador: true }, { accion: 'sacar', texto: t('barra.sacar'), icono: 'chats' });
  const elegido = await abrirMenu(boton, items, { ancho: 260, etiqueta: t('barra.mover'), devolverA: masDe(id) });
  if (!elegido) return;
  if (elegido === 'continuar') {
    continuarComoProyecto(id);
    return;
  }
  const destino = elegido === 'sacar' ? null : elegido.slice(2);
  const proyecto = proyectos.find((p) => p.id === destino);
  if (destino && !proyecto) return;
  // Con el menú abierto, otra pestaña pudo borrarlo.
  if (destino && !(await (await almacenDeLaApp()).proyectos.listar()).some((p) => p.id === destino)) {
    aviso(t('proyectos.borradoAfuera'));
    return;
  }
  if (!(await cambiarChat(id, (c) => { c.proyectoId = destino; }))) return;
  aviso(proyecto ? t('barra.movido', proyecto.nombre) : t('barra.sacado'));
}

async function continuarComoProyecto(id) {
  const chat = await obtenerChat(id);
  if (!chat) return;
  const base = (chat.titulo || t('barra.sinTitulo')).trim();
  const nombre = acortar(base, LARGO_PROYECTO);
  const ahora = Date.now();
  const proyecto = { id: nuevoId(), nombre, instrucciones: '', creado: ahora, actualizado: ahora };
  try {
    await (await almacenDeLaApp()).proyectos.guardar(proyecto);
  } catch (error) {
    reportError(error);
    return;
  }
  avisarProyectos();
  // Se desfija para que se vea dentro de su proyecto nuevo.
  const movido = await cambiarChat(id, (c) => {
    c.proyectoId = proyecto.id;
    c.fijado = false;
  });
  if (!movido) return;
  aviso(t('barra.proyectoNuevo', nombre));
}

function abrirEnVentana(id) {
  window.open(`${location.pathname}${location.search}${rutaDeChat(id)}`, '_blank', 'noopener');
}

// Archivar y eliminar: si el chat está respondiendo, primero se detiene y se espera a que guarde lo
// que llegó (si no, ese guardado lo devolvería después del borrado).
async function archivar(id, si) {
  const abierto = chatActual()?.id === id;
  if (si) {
    soltarNaciente(id); // si está naciendo en el inicio, que no se abra al cortarse
    await detener(id);
  }
  const chat = await cambiarChat(id, (c) => { c.archivado = si; });
  if (!chat) return;
  if (!si) {
    aviso(t('barra.desarchivado'));
    return;
  }
  if (abierto) irAlInicio();
  aviso(t('barra.archivado'), {
    deshacer: async () => {
      await cambiarChat(id, (c) => { c.archivado = false; });
      volverSiSigueAhi(id, abierto);
    },
  });
}

async function eliminar(id) {
  const abierto = chatActual()?.id === id;
  soltarNaciente(id); // si está naciendo en el inicio, que no se abra al cortarse
  await detener(id);
  let a;
  let copia;
  if (abierto) irAlInicio();
  try {
    a = await almacenDeLaApp();
    copia = await a.chats.borrar(id); // lo que había en ese momento, también lo que sumó otra pestaña
  } catch (error) {
    reportError(error);
    return;
  }
  avisarChats(id);
  window.dispatchEvent(new CustomEvent('quantum:lugar')); // quizás ahora entra lo que no se pudo guardar
  if (!copia) return;
  aviso(t('barra.eliminado'), {
    deshacer: async () => {
      try {
        await a.chats.guardar(copia);
      } catch (error) {
        reportError(error);
        return;
      }
      avisarChats(id);
      volverSiSigueAhi(id, abierto);
    },
  });
}

// ---- cambiar el nombre en el lugar ----

// Cambia nodo por un campo con el nombre; Enter guarda, Escape cancela, salir del campo guarda.
// alTerminar({ teclado }) vuelve a poner lo que había.
export function campoDeNombre(nodo, valor, { clase, alGuardar, alTerminar }) {
  const campo = document.createElement('input');
  campo.type = 'text';
  campo.className = clase;
  campo.value = valor;
  campo.maxLength = LARGO_NOMBRE;
  campo.setAttribute('aria-label', t('barra.nuevoNombre'));
  campo.autocomplete = 'off';
  nodo.replaceWith(campo);
  campo.focus();
  campo.select();
  let hecho = false;
  const terminar = async (guardarlo, teclado) => {
    if (hecho) return;
    hecho = true;
    const nuevo = campo.value.trim().slice(0, LARGO_NOMBRE);
    if (guardarlo && nuevo && nuevo !== valor) await alGuardar(nuevo);
    alTerminar({ teclado, campo });
  };
  campo.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !ev.isComposing) {
      ev.preventDefault();
      terminar(true, true);
    } else if (ev.key === 'Escape') {
      // Solo cancela: no llega a la app (que cerraría la capa de la barra).
      ev.preventDefault();
      ev.stopPropagation();
      terminar(false, true);
    }
  });
  campo.addEventListener('blur', () => terminar(true, false));
  return { cancelar: () => terminar(false, false) };
}

function renombrarEnFila(id) {
  const enlace = filaDe(id)?.querySelector('.chat-a');
  if (!enlace) return;
  renombrando = true;
  campoDeNombre(enlace, resumenes.get(id)?.titulo ?? '', {
    clase: 'renombrar',
    alGuardar: (nuevo) => cambiarChat(id, (c) => { c.titulo = nuevo; }),
    alTerminar: ({ teclado }) => {
      renombrando = false;
      // Con el teclado, el foco vuelve a la fila; si se salió tocando otra cosa, queda donde está.
      if (teclado) enfocarLuego = { id, tipo: 'enlace', indice: 0, teclado: true };
      programarLista();
    },
  });
}

let editandoTitulo = null;

function renombrarArriba(id) {
  const boton = $('b-titulo');
  const chat = chatActual();
  if (!chat || chat.id !== id || editandoTitulo) return;
  const lugar = document.createElement('span');
  boton.after(lugar);
  boton.hidden = true;
  editandoTitulo = campoDeNombre(lugar, chat.titulo, {
    clase: 'renombrar-titulo',
    alGuardar: (nuevo) => cambiarChat(id, (c) => { c.titulo = nuevo; }),
    alTerminar: ({ teclado, campo }) => {
      editandoTitulo = null;
      campo.remove();
      boton.hidden = chatActual()?.id !== id;
      if (teclado && !boton.hidden) boton.focus({ preventScroll: true });
    },
  });
}

// Si el botón que abrió un menú ya no está (se repintó la lista), el foco vuelve al ⋯ de esa fila.
const masDe = (id) => () => filaDe(id)?.querySelector('.mas') ?? null;

// El menú de un chat, desde su ⋯ en la barra o desde el título de arriba. Mientras está abierto (con
// su submenú "Mover a proyecto") la lista no se repinta; al cerrarse se pone al día.
export async function menuDeChat(boton, id, { desdeTitulo = false } = {}) {
  const vivo = chatActual();
  const chat = vivo?.id === id ? vivo : resumenes.get(id);
  if (!chat) return;
  const yo = ++menuVivo;
  conMenu = true;
  try {
    await accionDeMenu(boton, id, chat, desdeTitulo);
  } finally {
    if (yo === menuVivo) {
      conMenu = false;
      if (atrasado) programarLista();
    }
  }
}

async function accionDeMenu(boton, id, chat, desdeTitulo) {
  const titulo = chat.titulo || t('barra.sinTitulo');
  const fijado = Boolean(chat.fijado);
  const noLeido = Boolean(chat.noLeido);
  const archivado = Boolean(chat.archivado);
  const accion = await abrirMenu(boton, [
    { accion: 'fijar', texto: t(fijado ? 'barra.desfijar' : 'barra.fijar'), icono: 'fijar' },
    { accion: 'leido', texto: t(noLeido ? 'barra.marcarLeido' : 'barra.marcarNoLeido'), icono: 'leido' },
    { accion: 'renombrar', texto: t('barra.renombrar'), icono: 'renombrar' },
    // Compartir llega en la etapa 4.
    { accion: 'copiar', texto: t('barra.copiar'), icono: 'copiar' },
    { accion: 'mover', texto: t('barra.mover'), icono: 'mover' },
    { accion: 'continuar', texto: t('barra.continuar'), icono: 'proyecto' },
    { accion: 'ventana', texto: t('barra.ventana'), icono: 'ventana' },
    { accion: 'comentarios', texto: t('barra.comentarios'), icono: 'comentario' },
    { separador: true },
    { accion: 'archivar', texto: t(archivado ? 'barra.desarchivar' : 'barra.archivar'), icono: 'archivar' },
    { accion: 'eliminar', texto: t('barra.eliminar'), icono: 'eliminar', peligro: true },
  ], { ancho: 270, etiqueta: t('barra.opcionesDe', titulo), devolverA: desdeTitulo ? null : masDe(id) });
  switch (accion) {
    case 'fijar': cambiarChat(id, (c) => { c.fijado = !fijado; }); break;
    case 'leido': cambiarChat(id, (c) => { c.noLeido = !noLeido; }); break;
    case 'renombrar': if (desdeTitulo) renombrarArriba(id); else renombrarEnFila(id); break;
    case 'copiar': copiarConversacion(id); break;
    case 'mover': await moverAProyecto(boton, id, chat.proyectoId ?? null); break;
    case 'continuar': continuarComoProyecto(id); break;
    case 'ventana': abrirEnVentana(id); break;
    // Mientras la caja de comentarios está abierta la lista no se repinta: sigue atada a este ⋯.
    case 'comentarios': await abrirComentario(boton, { tipo: 'chat', devolverA: desdeTitulo ? null : masDe(id) }); break;
    case 'archivar': archivar(id, !archivado); break;
    case 'eliminar': eliminar(id); break;
    default: break;
  }
}

// ---- páginas en la barra ----

function marcarPagina() {
  const ruta = estado.ruta;
  const actual = ruta?.nombre === 'pagina' ? (ruta.pagina === 'proyecto' ? 'proyectos' : ruta.pagina) : null;
  for (const b of document.querySelectorAll('#barra [data-pagina]')) {
    if (b.dataset.pagina === actual) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
}

export function iniciarListaDeChats() {
  $('lista').addEventListener('click', (ev) => {
    const mas = ev.target.closest('.mas');
    const li = mas?.closest('.chat');
    if (li) menuDeChat(mas, li.dataset.id);
  });
  $('b-titulo').addEventListener('click', () => {
    const chat = chatActual();
    if (chat) menuDeChat($('b-titulo'), chat.id, { desdeTitulo: true });
  });
  for (const b of document.querySelectorAll('#barra [data-pagina]')) {
    b.addEventListener('click', () => { location.hash = `#/${b.dataset.pagina}`; });
  }
  window.addEventListener('quantum:chats', programarLista);
  window.addEventListener('quantum:proyectos', programarLista);
  window.addEventListener('quantum:ruta', () => {
    editandoTitulo?.cancelar();
    marcarActivo();
    marcarPagina();
  });
  programarLista();
}
