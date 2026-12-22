// La paleta (Ctrl+K o "Buscar"): acciones, vistas, proyectos, chats y ayuda, filtrados mientras se
// escribe. Es un <dialog> con un combobox y su listbox: el foco se queda en el campo, las flechas
// mueven la opción activa (aria-activedescendant), Enter la elige y Escape cierra devolviendo el foco.
// Los plugins (plugins-tienda.js) suman sus opciones con sumarALaPaleta().
import { t } from './textos.js';
import { icono } from './marca.js';
import { cerrarMenu } from './flotantes.js';
import { almacenDeLaApp } from './almacen.js';
import { alternarBarra, nuevoChat, ponerTema, ponerVista } from './app.js';
import { exportarTodo, importarTodo, nuevoProyecto } from './paginas.js';
import { porNombre, rutaDeChat, rutaDeProyecto } from './barra.js';

const CHATS_SIN_TEXTO = 6;
const MAX_CHATS = 20;

const $ = (id) => document.getElementById(id);

let dialogo;
let campo;
let lista;
let vacia;
let opciones = []; // los items que se ven, en orden
let activa = 0;
let turno = 0;
let busqueda = Promise.resolve(); // la última búsqueda pedida: Enter la espera para no elegir de una lista vieja
const fuentes = []; // (consulta) => Promise<[titulo, items]> | [titulo, items]

// Para la Tarea 16: fn(consulta) devuelve [titulo de la sección, items].
export function sumarALaPaleta(fn) {
  fuentes.push(fn);
}

function normalizar(texto) {
  return String(texto ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

const coincide = (item, consulta) => !consulta || normalizar(item.texto).includes(consulta);

function el(etiqueta, clase, texto) {
  const e = document.createElement(etiqueta);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  return e;
}

// Va a una ruta y, cuando ya se ve, corre despues (por ejemplo, poner el foco en la caja).
function ir(destino, despues) {
  if (location.hash === destino) {
    despues?.();
    return;
  }
  if (despues) {
    const una = () => {
      window.removeEventListener('quantum:ruta', una);
      despues();
    };
    window.addEventListener('quantum:ruta', una);
  }
  location.hash = destino;
}

const temaOscuro = () => {
  const tema = document.documentElement.dataset.tema;
  return tema ? tema === 'oscuro' : matchMedia('(prefers-color-scheme: dark)').matches;
};

function fijas() {
  const oscuro = temaOscuro();
  return {
    acciones: [
      { icono: 'mas', texto: t('paleta.nuevoChat'), atajo: t('atajos.nuevo'), hacer: ({ teclado }) => nuevoChat({ teclado }) },
      { icono: 'panelIzq', texto: t('paleta.barra'), atajo: t('atajos.barra'), hacer: () => alternarBarra() },
      { icono: 'chats', texto: t('paleta.verChats'), hacer: () => ir('#/chats') },
      { icono: 'carpeta', texto: t('paleta.verProyectos'), hacer: () => ir('#/proyectos') },
      { icono: 'proyecto', texto: t('paleta.nuevoProyecto'), hacer: () => nuevoProyecto() },
      { icono: 'cubos', texto: t('paleta.verArtefactos'), hacer: () => ir('#/artefactos') },
      { icono: 'descargar', texto: t('paleta.exportar'), hacer: () => exportarTodo() },
      { icono: 'subir', texto: t('paleta.importar'), hacer: () => importarTodo() },
    ],
    vista: [
      { icono: 'chats', texto: t('paleta.vistaNormal'), hacer: () => ponerVista('normal') },
      { icono: 'plan', texto: t('paleta.vistaDetallada'), hacer: () => ponerVista('detallada') },
      { icono: 'leido', texto: t('paleta.vistaEnfoque'), hacer: () => ponerVista('enfoque') },
      { icono: 'ajustes', texto: t(oscuro ? 'paleta.temaClaro' : 'paleta.temaOscuro'), hacer: () => ponerTema(oscuro ? 'claro' : 'oscuro') },
    ],
    ayuda: [
      { icono: 'ayuda', texto: t('paleta.comoFunciona'), hacer: () => { location.href = '/como-funciona/'; } },
      { icono: 'archivo', texto: t('paleta.terminos'), hacer: () => { location.href = '/terminos/'; } },
      { icono: 'privacidad', texto: t('paleta.privacidad'), hacer: () => { location.href = '/privacidad/'; } },
    ],
  };
}

// Proyectos y chats salen del almacén: los chats se buscan por título y por el texto de los mensajes.
async function delAlmacen(consulta, crudo) {
  try {
    const a = await almacenDeLaApp();
    const [proyectos, chats] = await Promise.all([
      a.proyectos.listar(),
      crudo ? a.chats.listar({ buscar: crudo }) : a.chats.listar({ archivados: false }),
    ]);
    return {
      proyectos: proyectos.sort(porNombre).filter((p) => !consulta || normalizar(p.nombre).includes(consulta)).map((p) => ({
        icono: 'carpeta', texto: p.nombre, hacer: () => ir(rutaDeProyecto(p.id)),
      })),
      chats: chats.slice(0, crudo ? MAX_CHATS : CHATS_SIN_TEXTO).map((c) => ({
        icono: 'chats', texto: c.titulo || t('barra.sinTitulo'), detalle: c.archivado ? t('paleta.archivado') : '',
        hacer: ({ teclado }) => ir(rutaDeChat(c.id), teclado ? () => $('texto').focus({ preventScroll: true }) : null),
      })),
    };
  } catch (error) {
    reportError(error);
    return { proyectos: [], chats: [] };
  }
}

function buscar(crudo) {
  busqueda = buscarYa(crudo);
  return busqueda;
}

async function buscarYa(crudo) {
  const este = ++turno;
  const consulta = normalizar(crudo);
  const f = fijas();
  const [datos, extras] = await Promise.all([
    delAlmacen(consulta, crudo.trim()),
    Promise.all(fuentes.map(async (fn) => {
      try { return await fn(consulta); } catch (error) { reportError(error); return null; }
    })),
  ]);
  if (este !== turno || !dialogo.open) return;
  const secciones = [
    [t('paleta.acciones'), f.acciones.filter((i) => coincide(i, consulta))],
    [t('paleta.vista'), f.vista.filter((i) => coincide(i, consulta))],
    [t('paleta.proyectos'), datos.proyectos],
    [t('paleta.chats'), datos.chats],
    ...extras.filter(Boolean),
    [t('paleta.ayuda'), f.ayuda.filter((i) => coincide(i, consulta))],
  ];
  pintar(secciones);
}

function pintar(secciones) {
  opciones = [];
  const grupos = [];
  secciones.forEach(([titulo, items], s) => {
    if (!items?.length) return;
    const grupo = el('div', 'p-grupo');
    grupo.setAttribute('role', 'group');
    const cabeza = el('div', 'seccion', titulo);
    cabeza.id = `p-s-${s}`;
    cabeza.setAttribute('aria-hidden', 'true');
    grupo.setAttribute('aria-labelledby', cabeza.id);
    grupo.append(cabeza);
    for (const item of items) {
      const k = opciones.length;
      const op = el('div', 'p-op');
      op.id = `p-o-${k}`;
      op.dataset.k = String(k);
      op.setAttribute('role', 'option');
      op.setAttribute('aria-selected', 'false');
      op.insertAdjacentHTML('beforeend', icono(item.icono));
      op.append(el('span', 't', item.texto));
      if (item.detalle) op.append(el('small', null, item.detalle));
      if (item.atajo) op.append(el('kbd', null, item.atajo));
      grupo.append(op);
      opciones.push(item);
    }
    grupos.push(grupo);
  });
  lista.replaceChildren(...grupos);
  vacia.textContent = opciones.length ? '' : t('paleta.sinResultados');
  marcar(0);
}

function marcar(k, { mostrar = true } = {}) {
  const ops = lista.querySelectorAll('[role="option"]');
  if (!ops.length) {
    activa = 0;
    campo.removeAttribute('aria-activedescendant');
    return;
  }
  activa = (k + ops.length) % ops.length;
  ops.forEach((op, i) => {
    const si = i === activa;
    op.setAttribute('aria-selected', String(si));
    op.classList.toggle('sel', si);
  });
  campo.setAttribute('aria-activedescendant', ops[activa].id);
  if (mostrar) ops[activa].scrollIntoView({ block: 'nearest' });
}

function elegir(k, teclado) {
  const item = opciones[k];
  if (!item) return;
  cerrar();
  item.hacer({ teclado });
}

export function abrirPaleta() {
  if (dialogo.open) {
    campo.focus();
    campo.select();
    return;
  }
  cerrarMenu();
  campo.value = '';
  opciones = [];
  lista.replaceChildren();
  vacia.textContent = '';
  dialogo.showModal();
  campo.focus();
  buscar('');
}

// Cerrar con Escape (o tocando afuera) devuelve el foco a donde estaba: lo hace el <dialog> solo.
export function cerrar() {
  if (dialogo.open) dialogo.close();
}

export function iniciarPaleta() {
  dialogo = $('paleta');
  campo = $('p-busca');
  lista = $('p-lista');
  vacia = $('p-vacia');
  $('b-buscar').addEventListener('click', abrirPaleta);
  campo.addEventListener('input', () => buscar(campo.value));
  campo.addEventListener('keydown', (ev) => {
    if (ev.isComposing) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      marcar(activa + (ev.key === 'ArrowDown' ? 1 : -1));
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const pedida = busqueda;
      pedida.then(() => { if (pedida === busqueda && dialogo.open) elegir(activa, true); });
    } else if (ev.key === 'Escape') {
      // Solo cierra la paleta: no llega a la app (que cerraría la capa de la barra).
      ev.preventDefault();
      ev.stopPropagation();
      cerrar();
    }
  });
  lista.addEventListener('click', (ev) => {
    const op = ev.target.closest('[role="option"]');
    if (op) elegir(Number(op.dataset.k), false);
  });
  lista.addEventListener('pointermove', (ev) => {
    const op = ev.target.closest('[role="option"]');
    if (op && Number(op.dataset.k) !== activa) marcar(Number(op.dataset.k), { mostrar: false });
  });
  // Tocar el fondo (fuera de la caja de la paleta) la cierra.
  dialogo.addEventListener('click', (ev) => { if (ev.target === dialogo) cerrar(); });
  document.addEventListener('keydown', (ev) => {
    const mod = ev.ctrlKey || ev.metaKey;
    if (!mod || ev.shiftKey || ev.altKey || ev.key.toLowerCase() !== 'k') return;
    ev.preventDefault();
    if (dialogo.open) cerrar(); else abrirPaleta();
  });
}
