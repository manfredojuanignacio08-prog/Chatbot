// Las páginas de la columna principal: Chats (con búsqueda y archivados), Proyectos, cada
// Proyecto (nombre, instrucciones que viajan en cada pedido de sus chats, sus chats y "Nuevo chat
// en <proyecto>") y Artefactos (los de todos los chats, que abren el panel). Todas con "Volver".
// También exportar e importar todo en un JSON. Rutas: #/chats, #/proyectos, #/proyecto/<id> y
// #/artefactos (app.js las lee; acá se pintan). Otro módulo suma la suya con sumarPagina() (Plugins).
import { t } from './textos.js';
import { icono } from './marca.js';
import { abrirMenu, aviso } from './flotantes.js';
import { almacenDeLaApp, ErrorDeImportacion, MAX_BYTES_IMPORTAR, MAX_INSTRUCCIONES } from './almacen.js';
import { cambiarChat, chatsEnMemoria } from './chat.js';
import { recargarPlugins } from './plugins.js';
import { estado, irA, mostrarRuta, ponerProyectoNuevo } from './app.js';
import { fichaDeModelo } from './mensajes.js';
import { abrirPanel, nombreDeLenguaje } from './artefactos.js';
import { avisarProyectos, campoDeNombre, porNombre, rutaDeChat, rutaDeProyecto } from './barra.js';

const LARGO_NOMBRE = 60;
const LINEAS_VISTA = 8; // las primeras líneas del código en la tarjeta de un artefacto
const MS_BUSCAR = 120;
const MS_BLOB = 60000;

const $ = (id) => document.getElementById(id);
const nuevoId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
const fecha = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short' });

let pagina; // #pagina
let vuelta = '#/'; // a dónde lleva "Volver": la última ruta que no era una página
let anterior = null; // la página de antes (desde Proyectos, "Volver" de un proyecto vuelve a Proyectos)
let desdeProyectos = false;
let pintada = null; // { pagina, id } de lo que se ve, para refrescar sus listas cuando cambian los datos
let filtroChats = 'todos';
let filtroAlAbrir = null; // "Ver" archivados de Configuración: la página Chats abre con ese filtro
let conMenu = false; // con el menú del proyecto abierto la página no se rearma (perdería su botón)
let atrasada = false;
let menuVivo = 0; // solo el último menú abierto suelta la espera (como en la barra)
let tBuscar = 0;

// ---- ayudas ----

function el(etiqueta, clase, texto) {
  const e = document.createElement(etiqueta);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  return e;
}

function boton(accion, clase, texto, nombreIcono) {
  const b = el('button', clase);
  b.type = 'button';
  b.dataset.accion = accion;
  if (nombreIcono) b.insertAdjacentHTML('beforeend', icono(nombreIcono));
  if (texto != null) b.append(texto);
  return b;
}

const almacen = () => almacenDeLaApp();

// Encabezado de una página: Volver, ícono, título (con foco programable), descripción y acciones.
export function cabecera(nombreIcono, titulo, descripcion, ...acciones) {
  const volver = boton('volver', 'volver', t('paginas.volver'), 'izq');
  const cab = el('div', 'pag-cab');
  const ic = el('span', 'ic-proy');
  ic.insertAdjacentHTML('beforeend', icono(nombreIcono));
  const textos = el('div', 'pag-tit');
  const h1 = el('h1', null, titulo);
  h1.tabIndex = -1;
  textos.append(h1);
  if (descripcion != null) textos.append(el('p', 'tenue pag-desc', descripcion));
  cab.append(ic, textos);
  if (acciones.length) {
    const acc = el('div', 'pag-acc');
    acc.append(...acciones);
    cab.append(acc);
  }
  return [volver, cab];
}

function filaDeChat(chat, detalle) {
  const li = el('li');
  const a = el('a');
  a.href = rutaDeChat(chat.id);
  a.insertAdjacentHTML('beforeend', icono('chats'));
  a.append(el('span', 't', chat.titulo || t('barra.sinTitulo')));
  if (detalle) a.append(el('small', null, detalle));
  li.append(a);
  return li;
}

function vacio(texto) {
  const li = el('li', 'vacia');
  li.append(el('span', 'tenue', texto));
  return li;
}

// ---- Chats ----

async function listaDeChats() {
  const ul = pagina.querySelector('.lista-p');
  const buscar = pagina.querySelector('.busca-p')?.value ?? '';
  if (!ul) return;
  const archivados = filtroChats === 'archivados';
  const a = await almacen();
  const [chats, proyectos, total] = await Promise.all([
    a.chats.listar({ buscar, archivados }), a.proyectos.listar(), a.chats.listar({ archivados: false }),
  ]);
  if (pintada?.pagina !== 'chats') return;
  const nombres = new Map(proyectos.map((p) => [p.id, p.nombre]));
  pagina.querySelector('.pag-desc').textContent = t('paginas.cuantos', total.length);
  ul.replaceChildren(...(chats.length
    ? chats.map((c) => filaDeChat(c, nombres.get(c.proyectoId) ?? t('paginas.sinProyecto')))
    : [vacio(buscar.trim() ? t('paginas.sinResultados') : t(archivados ? 'paginas.sinArchivados' : 'paginas.vacio'))]));
}

function pintarChats() {
  filtroChats = filtroAlAbrir ?? 'todos';
  filtroAlAbrir = null;
  const [volver, cab] = cabecera('chats', t('paginas.chats'), '',
    boton('exportar', 'boton borde chico', t('datos.exportar'), 'descargar'),
    boton('importar', 'boton borde chico', t('datos.importar'), 'subir'));
  const nota = el('p', 'nota-datos');
  nota.insertAdjacentHTML('beforeend', icono('privacidad'));
  nota.append(el('span', null, t('datos.nota')));
  const buscar = el('input', 'busca-p');
  buscar.type = 'search';
  buscar.autocomplete = 'off';
  buscar.placeholder = t('paginas.buscar');
  buscar.setAttribute('aria-label', t('paginas.buscar'));
  buscar.addEventListener('input', () => {
    clearTimeout(tBuscar);
    tBuscar = setTimeout(listaDeChats, MS_BUSCAR);
  });
  const filtros = el('div', 'filtros');
  filtros.setAttribute('role', 'group');
  filtros.setAttribute('aria-label', t('paginas.filtros'));
  for (const [valor, texto] of [['todos', t('paginas.todos')], ['archivados', t('paginas.archivados')]]) {
    const b = boton('filtro', null, texto);
    b.dataset.filtro = valor;
    b.setAttribute('aria-pressed', String(valor === filtroChats));
    filtros.append(b);
  }
  const tj = el('section', 'tj luz-borde');
  tj.append(el('ul', 'lista-p'));
  const in2 = el('div', 'in2');
  in2.append(volver, cab, nota, buscar, filtros, tj);
  pagina.replaceChildren(in2);
  return listaDeChats();
}

// ---- Proyectos ----

function formularioDeProyecto() {
  const form = el('form', 'tj form-p');
  form.hidden = true;
  form.noValidate = true;
  const id = nuevoId();
  const lNombre = el('label', null, t('proyectos.nombre'));
  lNombre.htmlFor = `pn-${id}`;
  const nombre = el('input');
  nombre.id = `pn-${id}`;
  nombre.name = 'nombre';
  nombre.maxLength = LARGO_NOMBRE;
  nombre.autocomplete = 'off';
  nombre.placeholder = t('proyectos.nombreEjemplo');
  const lInstr = el('label', null, t('proyectos.instrucciones'));
  lInstr.htmlFor = `pi-${id}`;
  const instr = el('textarea');
  instr.id = `pi-${id}`;
  instr.name = 'instrucciones';
  instr.rows = 4;
  instr.maxLength = MAX_INSTRUCCIONES;
  instr.placeholder = t('proyectos.instruccionesEjemplo');
  const ayuda = el('p', 'tenue ayuda', t('proyectos.instruccionesAyuda'));
  ayuda.id = `pa-${id}`;
  instr.setAttribute('aria-describedby', ayuda.id);
  const error = el('p', 'error-campo');
  error.id = `pe-${id}`;
  error.setAttribute('role', 'alert');
  const acc = el('div', 'acc');
  const crear = el('button', 'boton chico', t('proyectos.crear'));
  crear.type = 'submit';
  acc.append(boton('cancelar-proyecto', 'boton borde chico', t('proyectos.cancelar')), crear);
  form.append(lNombre, nombre, error, lInstr, instr, ayuda, acc);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const limpio = nombre.value.trim().slice(0, LARGO_NOMBRE);
    if (!limpio) {
      error.textContent = t('proyectos.sinNombre');
      nombre.setAttribute('aria-invalid', 'true');
      nombre.setAttribute('aria-describedby', error.id);
      nombre.focus();
      return;
    }
    const ahora = Date.now();
    const proyecto = { id: nuevoId(), nombre: limpio, instrucciones: instr.value.trim(), creado: ahora, actualizado: ahora };
    try {
      await (await almacen()).proyectos.guardar(proyecto);
    } catch (e) {
      reportError(e);
      return;
    }
    avisarProyectos();
    location.hash = rutaDeProyecto(proyecto.id);
  });
  return form;
}

async function listaDeProyectos() {
  const cont = pagina.querySelector('.tarjetas');
  if (!cont) return;
  const a = await almacen();
  const [proyectos, chats] = await Promise.all([a.proyectos.listar(), a.chats.listar({ archivados: false })]);
  if (pintada?.pagina !== 'proyectos') return;
  proyectos.sort(porNombre);
  cont.replaceChildren(...proyectos.map((p) => {
    const tarjeta = el('a', 'tj luz-borde proy-tj');
    tarjeta.href = rutaDeProyecto(p.id);
    const cabeza = el('span', 'proy-cab');
    cabeza.insertAdjacentHTML('beforeend', icono('carpeta'));
    cabeza.append(el('b', null, p.nombre), el('small', null, t('proyectos.cuantosChats', chats.filter((c) => c.proyectoId === p.id).length)));
    const texto = p.instrucciones?.trim();
    tarjeta.append(cabeza, el('span', texto ? 'proy-instr' : 'proy-instr tenue', texto || t('proyectos.sinInstrucciones')));
    return tarjeta;
  }));
  pagina.querySelector('.proy-vacio').hidden = proyectos.length > 0;
}

function pintarProyectos() {
  const [volver, cab] = cabecera('carpeta', t('proyectos.titulo'), t('proyectos.descripcion'),
    boton('nuevo-proyecto', 'boton', t('proyectos.nuevo'), 'mas'));
  const in2 = el('div', 'in2');
  const vacioP = el('p', 'tenue proy-vacio', t('proyectos.vacio'));
  vacioP.hidden = true;
  in2.append(volver, cab, formularioDeProyecto(), vacioP, el('div', 'tarjetas'));
  pagina.replaceChildren(in2);
  return listaDeProyectos();
}

// El foco va al nombre también tocando: la persona pidió el formulario para escribir en él.
function abrirFormularioDeProyecto() {
  const form = pagina.querySelector('.form-p');
  if (!form) return;
  form.hidden = false;
  form.querySelector('input')?.focus();
}

// ---- un proyecto ----

async function pintarProyecto(id) {
  const a = await almacen();
  const [proyecto, chats] = await Promise.all([
    a.proyectos.listar().then((ps) => ps.find((p) => p.id === id)), a.chats.listar({ proyectoId: id, archivados: false }),
  ]);
  if (pintada?.pagina !== 'proyecto' || pintada.id !== id) return false;
  if (!proyecto) {
    history.replaceState(null, '', '#/proyectos');
    mostrarRuta();
    aviso(t('proyectos.noEncontrado'));
    return false;
  }
  const mas = boton('menu-proyecto', 'icono', null, 'puntos');
  mas.setAttribute('aria-label', t('proyectos.opciones'));
  mas.title = t('proyectos.opciones');
  mas.setAttribute('aria-haspopup', 'menu');
  mas.setAttribute('aria-expanded', 'false');
  const [volver, cab] = cabecera('carpeta', proyecto.nombre, t('proyectos.cuantosChats', chats.length),
    boton('nuevo-chat-proyecto', 'boton', t('proyectos.nuevoChatEn', proyecto.nombre), 'mas'), mas);

  const instr = el('section', 'tj luz-borde tj-instr');
  const cabInstr = el('header');
  const editar = boton('editar-instrucciones', null, t('proyectos.editar'));
  editar.setAttribute('aria-label', t('proyectos.editarInstrucciones'));
  cabInstr.append(el('b', null, t('proyectos.instrucciones')), editar);
  const texto = proyecto.instrucciones?.trim();
  instr.append(cabInstr, el('p', texto ? 'instr-texto' : 'instr-texto tenue', texto || t('proyectos.sinInstrucciones')));

  const archivos = el('section', 'tj luz-borde');
  const cabArch = el('header');
  cabArch.append(el('b', null, t('proyectos.archivos')));
  archivos.append(cabArch, el('p', 'tenue', t('proyectos.archivosPronto')));

  const lista = el('section', 'tj ancha luz-borde');
  const cabLista = el('header');
  cabLista.append(el('b', null, t('proyectos.chats')), el('span', 'tenue', String(chats.length)));
  const ul = el('ul', 'lista-p');
  ul.append(...(chats.length
    ? chats.map((c) => filaDeChat(c, fecha.format(new Date(c.actualizado || c.creado || Date.now()))))
    : [vacio(t('proyectos.sinChats'))]));
  lista.append(cabLista, ul);

  const tarjetas = el('div', 'tarjetas');
  tarjetas.append(instr, archivos, lista);
  const in2 = el('div', 'in2');
  in2.dataset.proyecto = proyecto.id;
  in2.append(volver, cab, tarjetas);
  pagina.replaceChildren(in2);
  return true;
}

async function proyectoQueSeVe() {
  const id = pintada?.pagina === 'proyecto' ? pintada.id : null;
  if (!id) return null;
  return (await (await almacen()).proyectos.listar()).find((p) => p.id === id) ?? null;
}

// Cambia solo esos campos de lo que hay guardado: otra pestaña pudo cambiar los demás. Si lo borró, no lo
// vuelve a crear.
async function guardarProyecto(id, cambios) {
  let quedo;
  try {
    quedo = await (await almacen()).proyectos.cambiar(id, { ...cambios, actualizado: Date.now() });
  } catch (e) {
    reportError(e);
    return false;
  }
  if (!quedo) aviso(t('proyectos.borradoAfuera'));
  avisarProyectos();
  return Boolean(quedo);
}

let instruccionesAlAbrir = ''; // las que había cuando se abrió el editor: si cambiaron, no se pisan

async function editarInstrucciones(botonEditar) {
  const proyecto = await proyectoQueSeVe();
  const seccion = botonEditar.closest('.tj-instr');
  if (!proyecto || !seccion || seccion.querySelector('textarea')) return;
  const parrafo = seccion.querySelector('.instr-texto');
  const id = nuevoId();
  const etiqueta = el('label', 'solo-lector', t('proyectos.instrucciones'));
  etiqueta.htmlFor = `ei-${id}`;
  const area = el('textarea', 'instr-edit');
  area.id = `ei-${id}`;
  area.rows = 6;
  area.maxLength = MAX_INSTRUCCIONES;
  area.value = proyecto.instrucciones ?? '';
  instruccionesAlAbrir = area.value;
  area.placeholder = t('proyectos.instruccionesEjemplo');
  const ayuda = el('p', 'tenue ayuda', t('proyectos.instruccionesAyuda'));
  ayuda.id = `ea-${id}`;
  area.setAttribute('aria-describedby', ayuda.id);
  const acc = el('div', 'acc');
  acc.append(boton('cancelar-instrucciones', 'boton borde chico', t('proyectos.cancelar')),
    boton('guardar-instrucciones', 'boton chico', t('proyectos.guardar')));
  const editor = el('div', 'editor-instr');
  editor.append(etiqueta, area, ayuda, acc);
  parrafo.replaceWith(editor);
  botonEditar.hidden = true;
  area.focus();
  area.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      refrescar({ foco: 'editar-instrucciones' });
    }
  });
}

async function guardarInstrucciones(teclado) {
  const area = pagina.querySelector('.instr-edit');
  if (!area) return;
  const proyecto = await proyectoQueSeVe();
  if (!proyecto) {
    aviso(t('proyectos.borradoAfuera')); // lo escrito queda a la vista, para copiarlo
    return;
  }
  const guardadas = proyecto.instrucciones ?? '';
  if (guardadas !== instruccionesAlAbrir && guardadas.trim() !== area.value.trim()) {
    instruccionesAlAbrir = guardadas;
    area.value = [guardadas.trim(), area.value.trim()].filter(Boolean).join('\n\n');
    aviso(t('proyectos.juntadas'));
    area.focus();
    return;
  }
  if (area.value.trim().length > MAX_INSTRUCCIONES) {
    aviso(t('proyectos.largas', MAX_INSTRUCCIONES));
    area.focus();
    return;
  }
  if (!(await guardarProyecto(proyecto.id, { instrucciones: area.value.trim() }))) return;
  aviso(t('proyectos.guardado'));
  await refrescar({ foco: teclado ? 'editar-instrucciones' : null });
}

async function menuDelProyecto(b) {
  const proyecto = await proyectoQueSeVe();
  if (!proyecto) return;
  const yo = ++menuVivo;
  conMenu = true;
  let accion;
  try {
    accion = await abrirMenu(b, [
      { accion: 'renombrar', texto: t('proyectos.renombrar'), icono: 'renombrar' },
      { separador: true },
      { accion: 'borrar', texto: t('proyectos.borrar'), icono: 'eliminar', peligro: true },
    ], {
      derecha: true, ancho: 230, etiqueta: t('proyectos.opciones'),
      devolverA: () => pagina.querySelector('[data-accion="menu-proyecto"]'),
    });
  } finally {
    if (yo === menuVivo) conMenu = false;
  }
  if (yo === menuVivo && atrasada && accion !== 'renombrar') programarRefresco();
  if (accion === 'renombrar') renombrarProyecto(proyecto);
  else if (accion === 'borrar') borrarProyecto(proyecto);
}

function renombrarProyecto(proyecto) {
  const h1 = pagina.querySelector('.pag-tit h1');
  if (!h1) return;
  campoDeNombre(h1, proyecto.nombre, {
    clase: 'renombrar-proyecto',
    alGuardar: (nuevo) => guardarProyecto(proyecto.id, { nombre: nuevo.slice(0, LARGO_NOMBRE) }),
    alTerminar: ({ teclado }) => refrescar({ foco: teclado ? 'menu-proyecto' : null }),
  });
}

// Borrar un proyecto deja sus chats sin proyecto (pasan por cambiarChat: el que está abierto o
// respondiendo también se entera). Deshacer devuelve el proyecto y lo vuelve a poner en esos chats.
async function borrarProyecto(proyecto) {
  const a = await almacen();
  const chats = await a.chats.listar({ proyectoId: proyecto.id });
  for (const c of chats) await cambiarChat(c.id, (x) => { x.proyectoId = null; });
  try {
    await a.proyectos.borrar(proyecto.id);
  } catch (e) {
    reportError(e);
    return;
  }
  avisarProyectos();
  location.hash = '#/proyectos';
  aviso(t('proyectos.borrado', proyecto.nombre), {
    deshacer: async () => {
      try {
        await a.proyectos.guardar(proyecto);
      } catch (e) {
        reportError(e);
        return;
      }
      for (const c of chats) await cambiarChat(c.id, (x) => { if (x.proyectoId == null) x.proyectoId = proyecto.id; });
      avisarProyectos();
    },
  });
}

async function nuevoChatEnProyecto(teclado) {
  const proyecto = await proyectoQueSeVe();
  if (!proyecto) return;
  ponerProyectoNuevo(proyecto);
  irA('#/'); // en el momento: el foco va a una caja que ya se ve
  if (teclado) $('texto').focus();
}

// ---- Artefactos ----

async function pintarArtefactos() {
  const [volver, cab] = cabecera('cubos', t('paginas.artefactos'), t('paginas.artefactosDescripcion'));
  const galeria = el('div', 'galeria');
  const vacioA = el('p', 'tenue', t('paginas.artefactosVacio'));
  const in2 = el('div', 'in2');
  in2.append(volver, cab, galeria, vacioA);
  pagina.replaceChildren(in2);
  return galeriaDeArtefactos();
}

// Los artefactos que se guardan con cada chat son los de la rama que se ve (chat.artefactos). Un
// mismo id de artefacto puede repetirse entre chats: cada tarjeta se identifica por chat y artefacto.
const artefactosAbiertos = new Map(); // clave -> { artefacto, nombreIA }

async function galeriaDeArtefactos() {
  const galeria = pagina.querySelector('.galeria');
  if (!galeria) return;
  const chats = await (await almacen()).chats.listar({ archivados: false });
  if (pintada?.pagina !== 'artefactos') return;
  const foco = document.activeElement?.closest?.('.obra')?.dataset.clave;
  artefactosAbiertos.clear();
  const tarjetas = [];
  for (const chat of chats) {
    for (const art of chat.artefactos ?? []) {
      const clave = `${chat.id}:${art.id}`;
      if (artefactosAbiertos.has(clave)) continue;
      const nombreIA = fichaDeModelo(art.modelo || '').nombre || t('app.nombre');
      artefactosAbiertos.set(clave, { artefacto: art, nombreIA });
      const b = el('button', 'obra luz luz-borde inclina');
      b.type = 'button';
      b.dataset.accion = 'artefacto';
      b.dataset.clave = clave;
      const vista = el('pre', 'obra-codigo', String(art.codigo ?? '').split('\n').slice(0, LINEAS_VISTA).join('\n'));
      vista.setAttribute('aria-hidden', 'true');
      const pie = el('span', 'pie-o');
      pie.append(el('b', null, art.nombre), el('small', null, t('paginas.artefactoDe', nombreDeLenguaje(art.lenguaje || ''), chat.titulo || t('barra.sinTitulo'))));
      b.append(vista, pie);
      tarjetas.push(b);
    }
  }
  galeria.replaceChildren(...tarjetas);
  galeria.nextElementSibling.hidden = tarjetas.length > 0;
  if (foco) galeria.querySelector(`[data-clave="${CSS.escape(foco)}"]`)?.focus({ preventScroll: true });
}

function abrirArtefacto(b) {
  const datos = artefactosAbiertos.get(b.dataset.clave);
  if (datos) abrirPanel(datos.artefacto, { origen: b, nombreIA: datos.nombreIA });
}

// ---- exportar e importar ----

function fechaDeHoy() {
  const d = new Date();
  const dos = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}

export async function exportarTodo() {
  let blob;
  try {
    blob = await (await almacen()).exportar({ enMemoria: chatsEnMemoria() });
  } catch (e) {
    reportError(e);
    aviso(t('datos.noExportado'));
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = t('datos.archivo', fechaDeHoy());
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), MS_BLOB);
  const enMB = (bytes) => Math.ceil(bytes / 1024 / 1024);
  aviso(blob.size > MAX_BYTES_IMPORTAR ? t('datos.exportadoGrande', enMB(blob.size), enMB(MAX_BYTES_IMPORTAR)) : t('datos.exportado'));
}

// Lo importado se suma sin pisar nada; si el archivo está roto o es enorme, se avisa y no entra nada.
async function importar(archivo) {
  let r;
  try {
    r = await (await almacen()).importar(archivo);
  } catch (e) {
    if (!(e instanceof ErrorDeImportacion)) reportError(e);
    aviso(e instanceof ErrorDeImportacion ? e.message : t('datos.noGuardado'));
    return;
  }
  const suma = (c) => c.chats + c.proyectos + c.plugins;
  aviso(t('datos.importados', r.chats, r.proyectos, suma(r.repetidos), suma(r.duplicados), r.plugins));
  if (r.plugins) recargarPlugins();
  if (r.proyectos) avisarProyectos();
  if (r.chats) window.dispatchEvent(new CustomEvent('quantum:chats', { detail: {} }));
}

export function importarTodo() {
  const entrada = document.createElement('input');
  entrada.type = 'file';
  entrada.accept = 'application/json,.json';
  entrada.hidden = true;
  const quitar = () => entrada.remove();
  entrada.addEventListener('change', () => {
    const archivo = entrada.files?.[0];
    quitar();
    if (archivo) importar(archivo);
  });
  entrada.addEventListener('cancel', quitar);
  document.body.append(entrada);
  entrada.click();
}

// ---- rutas ----

// pintarla(contenedor) arma la página (con cabecera(), que trae Volver y el título) cuando se va a #/<nombre>.
const sumadas = new Map();
export function sumarPagina(nombre, pintarla) {
  sumadas.set(nombre, pintarla);
}

async function pintar(ruta) {
  pintada = { pagina: ruta.pagina, id: ruta.id };
  pagina.scrollTop = 0;
  if (ruta.pagina === 'chats') await pintarChats();
  else if (ruta.pagina === 'proyectos') await pintarProyectos();
  else if (ruta.pagina === 'artefactos') await pintarArtefactos();
  else if (sumadas.has(ruta.pagina)) await sumadas.get(ruta.pagina)(pagina);
  else if (ruta.pagina === 'proyecto' && !(await pintarProyecto(ruta.id))) return;
  if (pintada?.pagina === ruta.pagina && pintada.id === ruta.id) pagina.querySelector('h1')?.focus({ preventScroll: true });
}

// Vuelve a leer los datos de la página que se ve. foco: data-accion del botón que toma el foco.
async function refrescar({ foco = null } = {}) {
  if (!pintada) return;
  if (conMenu) {
    atrasada = true;
    return;
  }
  atrasada = false;
  if (pintada.pagina === 'chats') await listaDeChats();
  else if (pintada.pagina === 'proyectos') await listaDeProyectos();
  else if (pintada.pagina === 'artefactos') await galeriaDeArtefactos();
  else if (pintada.pagina === 'proyecto') {
    // Si se está editando algo de la página, no se lo pisa.
    if (!foco && pagina.querySelector('.instr-edit, .renombrar-proyecto')) return;
    // La página se arma de nuevo: el foco vuelve al mismo botón o enlace si estaba adentro.
    const antes = pagina.contains(document.activeElement) ? document.activeElement : null;
    const donde = antes?.dataset.accion ? `[data-accion="${CSS.escape(antes.dataset.accion)}"]`
      : antes?.getAttribute('href') ? `a[href="${CSS.escape(antes.getAttribute('href'))}"]` : null;
    await pintarProyecto(pintada.id);
    if (!foco && donde) pagina.querySelector(donde)?.focus({ preventScroll: true });
  }
  if (foco) pagina.querySelector(`[data-accion="${foco}"]`)?.focus({ preventScroll: true });
}

let refrescoProgramado = false;
function programarRefresco() {
  if (refrescoProgramado || !pintada) return;
  refrescoProgramado = true;
  queueMicrotask(() => {
    refrescoProgramado = false;
    refrescar();
  });
}

function alCambiarRuta({ detail: ruta }) {
  if (ruta.nombre !== 'pagina') {
    vuelta = location.hash || '#/';
    anterior = null;
    pintada = null;
    pagina.replaceChildren();
    return;
  }
  if (ruta.pagina === 'proyecto') desdeProyectos = anterior === 'proyectos' || (anterior === 'proyecto' && desdeProyectos);
  anterior = ruta.pagina;
  pintar(ruta);
}

const porTeclado = (ev, b) => ev.detail === 0 || b.matches(':focus-visible');

function alTocar(ev) {
  const b = ev.target.closest('[data-accion]');
  if (!b || !pagina.contains(b)) return;
  switch (b.dataset.accion) {
    case 'volver':
      location.hash = pintada?.pagina === 'proyecto' && desdeProyectos ? '#/proyectos' : vuelta;
      break;
    case 'exportar': exportarTodo(); break;
    case 'importar': importarTodo(); break;
    case 'filtro':
      filtroChats = b.dataset.filtro;
      for (const f of pagina.querySelectorAll('[data-accion="filtro"]')) f.setAttribute('aria-pressed', String(f === b));
      listaDeChats();
      break;
    case 'nuevo-proyecto': abrirFormularioDeProyecto(); break;
    case 'cancelar-proyecto': {
      const form = b.closest('form');
      form.reset();
      form.hidden = true;
      pagina.querySelector('[data-accion="nuevo-proyecto"]')?.focus({ preventScroll: true });
      break;
    }
    case 'nuevo-chat-proyecto': nuevoChatEnProyecto(porTeclado(ev, b)); break;
    case 'menu-proyecto': menuDelProyecto(b); break;
    case 'editar-instrucciones': editarInstrucciones(b); break;
    case 'cancelar-instrucciones': refrescar({ foco: porTeclado(ev, b) ? 'editar-instrucciones' : null }); break;
    case 'guardar-instrucciones': guardarInstrucciones(porTeclado(ev, b)); break;
    case 'artefacto': abrirArtefacto(b); break;
    default: break;
  }
}

// "Nuevo chat en <proyecto>" de un proyecto que se borró en otra pestaña: queda un chat sin proyecto.
async function soltarProyectoBorrado() {
  const id = estado.proyectoNuevo;
  if (!id) return;
  const proyectos = await (await almacen()).proyectos.listar();
  if (estado.proyectoNuevo === id && !proyectos.some((p) => p.id === id)) ponerProyectoNuevo(null);
}

export function iniciarPaginas() {
  pagina = $('pagina');
  pagina.addEventListener('click', alTocar);
  window.addEventListener('quantum:ruta', alCambiarRuta);
  window.addEventListener('quantum:chats', programarRefresco);
  window.addEventListener('quantum:proyectos', programarRefresco);
  window.addEventListener('quantum:proyectos', soltarProyectoBorrado);
}

// Para Configuración > Privacidad y datos: abre Chats con los archivados.
export function verArchivados() {
  filtroAlAbrir = 'archivados';
  if (location.hash === '#/chats' && pintada?.pagina === 'chats') {
    pintar({ nombre: 'pagina', pagina: 'chats' });
    return;
  }
  location.hash = '#/chats';
}

// Para la paleta: abre Proyectos con el formulario de un proyecto nuevo.
export function nuevoProyecto() {
  if (location.hash === '#/proyectos' && pintada?.pagina === 'proyectos') abrirFormularioDeProyecto();
  else {
    const abrir = () => {
      window.removeEventListener('quantum:ruta', abrir);
      queueMicrotask(() => abrirFormularioDeProyecto());
    };
    window.addEventListener('quantum:ruta', abrir);
    location.hash = '#/proyectos';
  }
}
