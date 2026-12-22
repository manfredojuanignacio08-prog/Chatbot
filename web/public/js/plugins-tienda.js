// La página Plugins (#/plugins): buscador, categorías y tarjetas; y el diálogo que comparten el detalle
// de un plugin, "Agregar desde GitHub" y el editor (crear, editar e importar). También la sección Plugins
// de Configuración y sus opciones en la paleta.
//
// Todo lo que viene de un plugin (nombre, descripción, instrucciones, licencia, rutas) entra a la página
// con textContent o con renderizarMarkdown, nunca como HTML.
import { t } from './textos.js';
import { icono } from './marca.js';
import { aviso } from './flotantes.js';
import { api, leerError } from './api.js';
import { leerEventos } from './sse.js';
import { renderizarMarkdown } from './markdown.js';
import { describirError } from './mensajes.js';
import { irA } from './app.js';
import { cabecera, sumarPagina } from './paginas.js';
import { cerrarAjustes, sumarSeccion } from './dialogos.js';
import { sumarALaPaleta } from './paleta.js';
import {
  alternar, avisarJuntos, cambioAfuera, desinstalar, deTerceros, instalados, instalar, listaDePlugins, pluginPorId, sumarPlugins, textoDe,
  textoDelMotivo,
} from './plugins.js';
import {
  aComando, enUnaLinea, escribirSkill, leerBorrador, leerSkill, limpiarTexto, MAX_BYTES_SKILL, MAX_DESCRIPCION, MAX_INSTRUCCIONES_PLUGIN, MAX_NOMBRE_PLUGIN,
  recortarTexto, sinArgumentos, textoCompleto,
} from './skill.js';

const FILTROS = ['todos', 'instalados', 'estudio', 'comprension', 'codigo', 'diseno', 'escritura', 'datos', 'trabajo', 'github', 'mios'];
const LINEAS_VISTA = 5;
const MS_BLOB = 60000;
const MAX_IDEA = 1000;

const $ = (id) => document.getElementById(id);
const nuevoId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
const normalizar = (x) => String(x ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const porTeclado = (ev) => ev.detail === 0 || ev.currentTarget.matches(':focus-visible');

function el(etiqueta, clase, texto) {
  const e = document.createElement(etiqueta);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  return e;
}

function boton(clase, texto, nombreIcono, alTocar) {
  const b = el('button', clase);
  b.type = 'button';
  if (nombreIcono) b.insertAdjacentHTML('beforeend', icono(nombreIcono));
  if (texto != null) b.append(texto);
  if (alTocar) b.addEventListener('click', alTocar);
  return b;
}

function nota(texto) {
  const p = el('p', 'nota-datos');
  p.insertAdjacentHTML('beforeend', icono('privacidad'));
  p.append(el('span', null, texto));
  return p;
}

function descargar(nombre, texto) {
  const url = URL.createObjectURL(new Blob([texto], { type: 'text/markdown' }));
  const a = el('a');
  a.href = url;
  a.download = nombre;
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), MS_BLOB);
}

// El interruptor "Usar <plugin>", en las tarjetas y en Configuración. Se pone al día solo (marcarInterruptores).
function crearInterruptor(p, opciones) {
  const b = boton('sw-b');
  b.dataset.interruptor = p.id;
  b.setAttribute('role', 'switch');
  b.setAttribute('aria-checked', String(p.activo));
  b.setAttribute('aria-label', t('plugins.usar', p.nombre));
  b.append(el('span', 'sw'));
  b.addEventListener('click', () => alternar(p.id, undefined, opciones));
  return b;
}

function marcarInterruptores() {
  for (const b of document.querySelectorAll('[data-interruptor]')) {
    const p = pluginPorId(b.dataset.interruptor);
    if (!p) continue;
    b.setAttribute('aria-checked', String(p.activo));
    const texto = b.closest('.plug')?.querySelector('.plug-estado');
    if (texto) texto.textContent = t(p.activo ? 'plugins.activado' : 'plugins.apagado');
  }
}

// ---------- la página ----------

let pagina = null; // el contenedor mientras se ve la tienda
let filtro = 'todos';
let consulta = '';

const pasaFiltro = (p) => (filtro === 'todos' || (filtro === 'instalados' ? p.instalado : p.categoria === filtro))
  && normalizar(`${p.nombre} ${p.descripcion} ${t(`plugins.categorias.${p.categoria}`)}`).includes(normalizar(consulta));

const detalleChico = (p) => (p.origen === 'github' ? p.repo : p.origen === 'propio' ? t('plugins.creadoPorVos') : t(`plugins.categorias.${p.categoria}`));

function crearTarjeta(p) {
  const art = el('article', 'plug luz luz-borde inclina');
  art.dataset.id = p.id;
  const cab = el('div', 'plug-cab');
  const ic = el('span', 'plug-ic');
  ic.insertAdjacentHTML('beforeend', icono(p.icono));
  const h = el('h2');
  const nombre = boton('plug-n', p.nombre, null, () => abrirDetalle(p.id));
  nombre.setAttribute('aria-haspopup', 'dialog');
  h.append(nombre);
  const textos = el('div', 'plug-t');
  textos.append(h, el('small', null, detalleChico(p)));
  cab.append(ic, textos, el('span', 'fuente', t(`plugins.fuentes.${p.origen}`)));

  const pie = el('div', 'plug-pie');
  if (p.instalado) pie.append(crearInterruptor(p));
  pie.append(el('small', 'plug-estado', t(!p.instalado ? 'plugins.gratis' : p.activo ? 'plugins.activado' : 'plugins.apagado')));
  const propio = p.origen === 'propio';
  const b = boton(p.instalado && !propio ? 'instalar instalado' : 'instalar', t(propio ? 'plugins.borrar' : p.instalado ? 'plugins.instalado' : 'plugins.instalar'),
    p.instalado && !propio ? 'ok' : null, () => (p.instalado ? sacar(p) : poner(p)));
  b.dataset.accion = 'pl-instalar';
  b.setAttribute('aria-label', t(propio ? 'plugins.etiquetaBorrar' : p.instalado ? 'plugins.etiquetaInstalado' : 'plugins.etiquetaInstalar', p.nombre));
  pie.append(b);
  art.append(cab, el('p', null, p.descripcion), pie);
  return art;
}

// El botón "Usar ahora" de un aviso: prende los que se acaban de sumar y lleva a un chat nuevo, donde se
// ven las pastillas. Los que no entran se cuentan juntos, con el porqué.
const usarAhora = (ids) => ({
  accion: {
    texto: t('plugins.usarAhora'),
    hacer: async () => {
      const prendidos = [];
      const afuera = [];
      for (const id of ids) {
        const { nombre } = pluginPorId(id) ?? {};
        if (await alternar(id, true, { avisar: (_, motivo) => afuera.push([nombre, motivo]) })) prendidos.push(nombre);
      }
      if (prendidos.length) irA('#/');
      if (afuera.length) avisarJuntos('noSePrendio', afuera);
      else if (prendidos.length) aviso(t('plugins.prendido', prendidos.join(', ')));
    },
  },
});

async function poner(p) {
  await instalar(p.id);
  aviso(t('plugins.instalaste', p.nombre), usarAhora([p.id]));
}

async function sacar(p) {
  const deshacer = await desinstalar(p.id);
  aviso(t(p.origen === 'propio' ? 'plugins.borraste' : 'plugins.desinstalaste', p.nombre), { deshacer });
}

// Vuelve a armar las tarjetas; el foco sigue en el mismo control de la misma tarjeta, si todavía está.
function pintarTarjetas() {
  const cont = pagina?.querySelector('.plugs');
  if (!cont) return;
  const activo = cont.contains(document.activeElement) ? document.activeElement : null;
  const antes = activo && { id: activo.closest('.plug')?.dataset.id, clase: activo.classList[0], teclado: activo.matches(':focus-visible') };
  const lista = listaDePlugins().filter(pasaFiltro);
  cont.replaceChildren(...lista.map(crearTarjeta));
  const vacio = pagina.querySelector('.plugs-vacio');
  vacio.textContent = lista.length ? '' : t(consulta.trim() ? 'plugins.ninguno'
    : filtro === 'github' ? 'plugins.ningunoGitHub' : filtro === 'mios' ? 'plugins.ningunoMio' : 'plugins.ninguno');
  if (!antes) return;
  const tarjeta = antes.id && cont.querySelector(`[data-id="${CSS.escape(antes.id)}"]`);
  const destino = tarjeta?.querySelector(`.${antes.clase}`) ?? (antes.teclado ? pagina.querySelector('.filtros [aria-pressed="true"]') : null);
  destino?.focus({ preventScroll: true });
}

function ponerFiltro(nuevo) {
  filtro = nuevo;
  for (const b of pagina?.querySelectorAll('.filtros button') ?? []) b.setAttribute('aria-pressed', String(b.dataset.filtro === filtro));
  pintarTarjetas();
}

// Colecciones de terceros ya revisadas (indice.json): llevan a su repositorio, con la vista previa de siempre.
function seccionTerceros() {
  const lista = deTerceros();
  if (!lista.length) return null;
  const s = el('section', 'terceros');
  const h = el('h2', null, t('plugins.terceros'));
  const cont = el('ul', 'lista-terceros');
  cont.append(...lista.map((p) => {
    const li = el('li', 'tj');
    const textos = el('div');
    const link = el('a', 'enlace', p.url.split('/').slice(3, 5).join('/'));
    link.href = p.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    textos.append(el('b', null, p.nombre), el('p', 'tenue', p.descripcion ?? ''), link);
    const ver = boton('boton borde chico', t('plugins.verEInstalar'), null, () => abrirGitHub(p.url));
    ver.setAttribute('aria-label', `${t('plugins.verEInstalar')}: ${p.nombre}`);
    li.append(textos, ver);
    return li;
  }));
  s.append(h, el('p', 'tenue', t('plugins.tercerosAyuda')), cont);
  return s;
}

function pintarTerceros() {
  const vieja = pagina?.querySelector('.terceros');
  const nueva = seccionTerceros();
  if (!pagina || Boolean(vieja) === Boolean(nueva)) return;
  if (vieja) vieja.remove(); else pagina.querySelector('.in2').append(nueva);
}

function pintarTienda(contenedor) {
  pagina = contenedor;
  consulta = '';
  filtro = 'todos';
  const importar = boton('boton borde chico', t('plugins.importar'), 'subir', importarMd);
  const crear = boton('boton borde chico', t('plugins.editor.boton'), 'escribir', () => abrirEditor());
  const agregar = boton('boton', t('plugins.github.boton'), 'mas', () => abrirGitHub());
  const [volver, cab] = cabecera('plug', t('plugins.titulo'), t('plugins.descripcion'), importar, crear, agregar);
  const buscar = el('input', 'busca-p');
  buscar.type = 'search';
  buscar.autocomplete = 'off';
  buscar.placeholder = t('plugins.buscar');
  buscar.setAttribute('aria-label', t('plugins.buscar'));
  buscar.addEventListener('input', () => {
    consulta = buscar.value;
    pintarTarjetas();
  });
  const filtros = el('div', 'filtros');
  filtros.setAttribute('role', 'group');
  filtros.setAttribute('aria-label', t('plugins.filtros'));
  filtros.append(...FILTROS.map((f) => {
    const b = boton(null, t(`plugins.categorias.${f}`), null, () => ponerFiltro(f));
    b.dataset.filtro = f;
    b.setAttribute('aria-pressed', String(f === filtro));
    return b;
  }));
  const vacio = el('p', 'tenue plugs-vacio');
  vacio.setAttribute('role', 'status');
  const in2 = el('div', 'in2');
  in2.append(volver, cab, buscar, filtros, el('div', 'plugs'), vacio);
  contenedor.replaceChildren(in2);
  if (listaDePlugins().length) pintarTarjetas();
  pintarTerceros();
}

// ---------- el diálogo ----------

let dlg = null;
let abridor = null; // a dónde vuelve el foco: { el, buscar }
let alCerrar = null; // lo que hay que cortar o guardar al cerrar

function crearDialogo() {
  dlg = el('dialog', 'dlg-p');
  dlg.id = 'dlg-plugin';
  dlg.setAttribute('aria-labelledby', 'dlg-plugin-titulo');
  const cab = el('div', 'dlg-cab');
  const h = el('h2');
  h.id = 'dlg-plugin-titulo';
  h.tabIndex = -1;
  const cerrar = boton('icono', null, 'cerrar', () => dlg.close());
  cerrar.setAttribute('aria-label', t('plugins.cerrar'));
  cerrar.title = t('plugins.cerrar');
  cab.append(h, cerrar);
  dlg.append(cab, el('div', 'dlg-cuerpo-p'));
  $('app').append(dlg);
  // Como en Configuración: Escape y los atajos de la app no salen del diálogo.
  dlg.addEventListener('keydown', (ev) => {
    const deLaApp = (ev.ctrlKey || ev.metaKey) && ['b', 'k', 'o', ',', '/'].includes(ev.key.toLowerCase());
    if (ev.key === 'Escape' || deLaApp) ev.stopPropagation();
    if (deLaApp) ev.preventDefault();
  });
  // Tocar el fondo cierra, si el toque también empezó ahí (no al soltar una selección de texto).
  let enElFondo = false;
  dlg.addEventListener('pointerdown', (ev) => { enElFondo = ev.target === dlg; });
  dlg.addEventListener('click', (ev) => { if (ev.target === dlg && enElFondo) dlg.close(); });
  dlg.addEventListener('close', () => {
    alCerrar?.();
    alCerrar = null;
    const origen = abridor;
    abridor = null;
    dlg.querySelector('.dlg-cuerpo-p').replaceChildren();
    const destino = origen?.el?.isConnected ? origen.el : origen?.buscar?.();
    if (destino && !destino.closest('[inert]')) destino.focus({ preventScroll: true });
  });
}

// Muestra algo en el diálogo (lo abre si hace falta). buscar: encuentra el botón que lo abrió si la
// página se rearmó. limpiar corre al cerrar o al pasar a otra cosa.
function mostrarEnDialogo(titulo, nodos, { buscar = null, foco = null, limpiar = null } = {}) {
  alCerrar?.();
  alCerrar = limpiar;
  if (!dlg.open) {
    const activo = document.activeElement;
    abridor = { el: activo && activo !== document.body ? activo : null, buscar };
  }
  $('dlg-plugin-titulo').textContent = titulo;
  const cuerpo = dlg.querySelector('.dlg-cuerpo-p');
  cuerpo.replaceChildren(...nodos);
  if (!dlg.open) dlg.showModal();
  cuerpo.scrollTop = 0;
  (foco ?? $('dlg-plugin-titulo')).focus({ preventScroll: true });
}

function cerrarSinDevolverFoco() {
  abridor = null;
  dlg.close();
}

const filaDeBotones = (...botones) => {
  const f = el('div', 'acc');
  f.append(...botones);
  return f;
};

// ---------- el detalle de un plugin ----------

const nombreEnTarjeta = (id) => () => pagina?.querySelector(`.plug[data-id="${CSS.escape(id)}"] .plug-n`);

async function exportarMd(p) {
  try {
    const instrucciones = await textoDe(p);
    const { nombre, descripcion, categoria, icono: ic } = p;
    descargar(`${aComando(nombre)}.md`, escribirSkill({
      nombre, descripcion, instrucciones, ...(p.origen === 'quantum' ? { categoria, icono: ic } : {}),
    }));
    decir(t('plugins.exportado'));
  } catch {
    decir(t('plugins.noCargo', p.nombre));
  }
}

// Un mensaje corto dentro del diálogo (el aviso de la app queda atrás).
function decir(texto) {
  const donde = dlg.querySelector('.dlg-estado');
  if (donde) donde.textContent = texto;
}

const lineaDeEstado = () => {
  const p = el('p', 'tenue dlg-estado');
  p.setAttribute('role', 'status');
  return p;
};

export async function abrirDetalle(id) {
  const p = pluginPorId(id);
  if (!p) return;
  const datos = el('p', 'plug-datos');
  datos.append(el('span', 'fuente', t(`plugins.fuentes.${p.origen}`)));
  if (p.origen === 'quantum') datos.append(el('span', null, t(`plugins.categorias.${p.categoria}`)));
  if (p.origen === 'github') {
    datos.append(el('span', null, p.licencia ? t('plugins.licencia', p.licencia) : t('plugins.sinLicencia')));
    const link = el('a', 'enlace', t('plugins.verRepositorio', p.repo));
    link.href = `https://github.com/${p.repo}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    datos.append(link);
  }
  const acciones = [];
  if (p.origen === 'propio') acciones.push(boton('boton borde chico', t('plugins.editar'), 'escribir', () => abrirEditor({ plugin: p })));
  if (p.origen === 'quantum') {
    acciones.push(boton('boton borde chico', t('plugins.copiaMia'), 'copiar', async () => {
      const instrucciones = await textoDe(p).catch(() => '');
      if (instrucciones) abrirEditor({ campos: { nombre: enUnaLinea(t('plugins.nombreCopia', p.nombre), MAX_NOMBRE_PLUGIN), descripcion: p.descripcion, instrucciones } });
    }));
  }
  acciones.push(boton('boton borde chico', t('plugins.exportar'), 'descargar', () => exportarMd(p)));
  const texto = el('div', p.origen === 'github' ? 'texto-crudo' : 'cuerpo');
  const nodos = [
    datos, el('p', null, p.descripcion), filaDeBotones(...acciones), lineaDeEstado(),
  ];
  if (p.instalado) nodos.splice(2, 0, el('p', 'tenue', t('plugins.comando', p.comando)));
  if (p.origen === 'github') nodos.push(nota(t('plugins.github.aviso')));
  if (p.recortado) nodos.push(el('p', 'tenue', t('plugins.recortado', MAX_INSTRUCCIONES_PLUGIN)));
  nodos.push(el('h3', null, t('plugins.loQueDice')), texto);
  mostrarEnDialogo(p.nombre, nodos, { buscar: nombreEnTarjeta(id) });
  try {
    const dice = await textoDe(p);
    // Lo de GitHub se muestra tal cual lo lee la IA; lo de Quantum y lo propio, con formato.
    if (p.origen === 'github') texto.textContent = dice; else texto.innerHTML = renderizarMarkdown(dice);
  } catch {
    texto.textContent = t('plugins.noCargo', p.nombre);
  }
}

// ---------- agregar desde GitHub ----------

// "github.com/ana/skills" o "ana/skills" también sirven: el Worker recibe siempre la dirección completa.
function completarUrl(crudo) {
  const url = crudo.trim();
  if (/^[\w-]+\/[\w.-]+$/.test(url)) return `https://github.com/${url}`;
  return url.replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, 'https://github.com/');
}

function mensajeDeGitHub({ estado: http, tipo }) {
  if (http === 0) return t('plugins.github.errores.red');
  if (http === 400) return t('plugins.github.errores.link');
  if (tipo === 'rama' || tipo === 'grande') return t(`plugins.github.errores.${tipo}`);
  if (http === 404) return t('plugins.github.errores.noEsta');
  if (http === 422) return t('plugins.github.errores.sinPlugins');
  return t(http === 429 && tipo === 'cupo' ? 'plugins.github.errores.cupo' : 'plugins.github.errores.github');
}

export function abrirGitHub(url = '') {
  let control = null;
  const form = el('form', 'form-p');
  form.noValidate = true;
  const label = el('label', null, t('plugins.github.campo'));
  const campo = el('input');
  campo.id = `gh-${nuevoId()}`;
  campo.type = 'url';
  campo.inputMode = 'url';
  campo.autocomplete = 'off';
  campo.spellcheck = false;
  campo.setAttribute('autocapitalize', 'off');
  campo.maxLength = 1000;
  campo.placeholder = t('plugins.github.ejemplo');
  campo.value = url;
  label.htmlFor = campo.id;
  const ayuda = el('p', 'tenue ayuda', t('plugins.github.ayuda'));
  ayuda.id = `${campo.id}-a`;
  const error = el('p', 'error-campo');
  error.id = `${campo.id}-e`;
  error.setAttribute('role', 'alert');
  campo.setAttribute('aria-describedby', `${error.id} ${ayuda.id}`);
  const estadoTexto = lineaDeEstado();
  const revisar = el('button', 'boton', t('plugins.github.revisar'));
  revisar.type = 'submit';
  form.append(label, campo, error, ayuda, estadoTexto, filaDeBotones(boton('boton borde', t('plugins.github.cancelar'), null, () => dlg.close()), revisar));
  const fallo = (texto) => {
    error.textContent = texto;
    campo.setAttribute('aria-invalid', 'true');
    campo.focus();
  };
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (control) return;
    error.textContent = '';
    campo.removeAttribute('aria-invalid');
    const direccion = completarUrl(campo.value);
    if (!direccion.startsWith('https://github.com/')) {
      fallo(t('plugins.github.errores.link'));
      return;
    }
    const este = new AbortController();
    control = este;
    form.setAttribute('aria-busy', 'true');
    revisar.disabled = true;
    estadoTexto.textContent = t('plugins.github.revisando');
    const r = await api.pluginsDeGitHub(direccion, { signal: este.signal });
    if (este.signal.aborted) return;
    control = null;
    form.removeAttribute('aria-busy');
    revisar.disabled = false;
    estadoTexto.textContent = '';
    if (r.estado === 200) mostrarVistaPrevia(r.datos, campo.value);
    else fallo(mensajeDeGitHub(r));
  });
  mostrarEnDialogo(t('plugins.github.titulo'), [form], { foco: campo, limpiar: () => control?.abort() });
  if (url) form.requestSubmit();
}

// Un plugin de la respuesta del Worker, como se guarda.
function registroDeGitHub(p, repo, licencia) {
  const ahora = Date.now();
  const previo = pluginPorId(p.id);
  const instrucciones = recortarTexto(p.instrucciones, MAX_INSTRUCCIONES_PLUGIN);
  return {
    id: p.id, origen: 'github', nombre: enUnaLinea(p.nombre, MAX_NOMBRE_PLUGIN), descripcion: enUnaLinea(p.descripcion, MAX_DESCRIPCION), instrucciones,
    ...(instrucciones.length < p.instrucciones.length ? { recortado: true } : {}),
    repo, ruta: p.ruta, licencia: licencia ? enUnaLinea(licencia, 80) : null, tipo: p.tipo,
    // Si ya lo tenía y dice lo mismo, sigue como estaba; si cambió, lo vuelve a prender la persona.
    instalado: true, activo: previo?.activo === true && previo.instrucciones === instrucciones, creado: previo?.creado ?? ahora, actualizado: ahora,
  };
}

// Lo que un comando de Claude Code corre antes de leerse: !`git status`.
const PIDE_COMANDOS = /(?:^|[\s(:])!`[^`\n]+`/m;

function itemDeVistaPrevia(p, k) {
  const li = el('li', 'prev');
  const cab = el('div', 'prev-cab');
  const etiqueta = el('label', 'casilla');
  const casilla = el('input');
  casilla.type = 'checkbox';
  casilla.checked = true;
  casilla.value = String(k);
  etiqueta.append(casilla, el('span', null, p.nombre));
  cab.append(etiqueta, el('span', 'fuente', t(`plugins.github.tipos.${p.tipo}`)));
  li.append(cab);
  if (pluginPorId(p.id)) li.append(el('small', 'tenue', t('plugins.github.yaEsta')));
  li.append(el('p', p.descripcion ? null : 'tenue', p.descripcion || t('plugins.github.sinDescripcion')));
  if (p.recortado) li.append(el('small', 'tenue', t('plugins.recortado', MAX_INSTRUCCIONES_PLUGIN)));
  if (PIDE_COMANDOS.test(p.instrucciones)) li.append(el('small', 'prev-ojo', t('plugins.github.pideComandos')));
  const lineas = p.instrucciones.split('\n').filter((l) => l.trim());
  li.append(el('pre', 'prev-lineas', recortarTexto(lineas.slice(0, LINEAS_VISTA).join('\n'), 600)));
  const todo = el('details');
  todo.append(el('summary', null, t('plugins.github.verTodo')), el('pre', 'texto-crudo', p.instrucciones));
  li.append(todo);
  return li;
}

function listaDeIgnorados(ignorados, mas) {
  const d = el('details', 'ignorados');
  const ul = el('ul');
  ul.append(...ignorados.map(({ ruta, motivo }) => {
    const motivos = t('plugins.github.motivos');
    const li = el('li');
    if (ruta) li.append(el('span', 'ruta', ruta), ' · ');
    li.append(Object.hasOwn(motivos, motivo) ? motivos[motivo] : motivos.otro);
    return li;
  }));
  if (mas > 0) ul.append(el('li', null, t('plugins.github.masIgnorados', mas)));
  d.append(el('summary', null, t('plugins.github.ignorados', ignorados.length + Math.max(0, mas))), el('p', 'tenue', t('plugins.github.ignoradosAyuda')), ul);
  return d;
}

// Qué pasó con cada uno: nuevos (apagados), o los que ya estaban y se actualizaron. previos: cómo estaban antes.
function avisarInstalados(elegidos, previos) {
  const actualizados = previos.every(Boolean);
  const clave = actualizados ? 'actualizaste' : 'instalaste';
  const partes = [elegidos.length === 1 ? t(`plugins.${clave}`, elegidos[0].nombre) : t(`plugins.${clave}Varios`, elegidos.length)];
  const cambiaron = elegidos.filter((p, i) => previos[i]?.activo && !pluginPorId(p.id)?.activo);
  if (cambiaron.length) partes.push(t('plugins.cambioYSeApago', cambiaron.map((p) => p.nombre)));
  const apagados = elegidos.filter((p, i) => (actualizados ? cambiaron.includes(p) : !previos[i]) && !pluginPorId(p.id)?.activo);
  aviso(partes.join(' '), apagados.length ? usarAhora(apagados.map((p) => p.id)) : {});
}

function mostrarVistaPrevia(datos, url) {
  const encontrados = datos.plugins.map((p) => registroDeGitHub(p, datos.repo, datos.licencia));
  encontrados.forEach((p, k) => { p.tipo = datos.plugins[k].tipo === 'comando' ? 'comando' : 'skill'; });
  const lista = el('ul', 'prevs');
  lista.setAttribute('aria-label', t('plugins.github.lista'));
  lista.append(...encontrados.map(itemDeVistaPrevia));
  const casillas = [...lista.querySelectorAll('input[type="checkbox"]')];
  const instalarBoton = boton('boton');
  const todos = boton('enlace');
  const contar = () => {
    const n = casillas.filter((c) => c.checked).length;
    instalarBoton.textContent = t('plugins.github.instalar', n);
    instalarBoton.disabled = n === 0;
    todos.textContent = t(n === casillas.length ? 'plugins.github.ninguno' : 'plugins.github.todos');
  };
  lista.addEventListener('change', contar);
  todos.addEventListener('click', () => {
    const si = casillas.some((c) => !c.checked);
    for (const c of casillas) c.checked = si;
    contar();
  });
  todos.hidden = casillas.length < 2;
  contar();
  instalarBoton.addEventListener('click', async () => {
    const elegidos = encontrados.filter((_, k) => casillas[k].checked);
    if (!elegidos.length) return;
    const previos = elegidos.map((p) => pluginPorId(p.id));
    dlg.close();
    await sumarPlugins(elegidos);
    if (pagina) ponerFiltro('github');
    avisarInstalados(elegidos, previos);
  });
  const origen = el('p', 'plug-datos');
  origen.append(el('span', null, t('plugins.github.de', datos.repo, datos.rama)),
    el('span', null, datos.licencia ? t('plugins.licencia', datos.licencia) : t('plugins.sinLicencia')));
  const nodos = [origen, nota(t('plugins.github.aviso')), todos, lista];
  const mas = Number(datos.masIgnorados) || 0;
  if (datos.ignorados?.length) nodos.push(listaDeIgnorados(datos.ignorados, mas));
  const pie = filaDeBotones(boton('boton borde', t('plugins.github.volver'), null, () => {
    abrirGitHub();
    const campo = dlg.querySelector('input');
    campo.value = url;
    campo.select();
  }), instalarBoton);
  pie.classList.add('pie-fijo');
  nodos.push(pie);
  mostrarEnDialogo(t('plugins.github.titulo2'), nodos);
}

// ---------- crear, editar e importar ----------

let borrador = null; // lo que se estaba escribiendo de un plugin nuevo cuando se cerró sin guardar

function campoDeTexto(form, { nombre, etiqueta, ayuda, ejemplo, filas = 0, max }) {
  const id = `pl-${nombre}-${nuevoId()}`;
  const label = el('label', null, etiqueta);
  label.htmlFor = id;
  const campo = el(filas ? 'textarea' : 'input');
  campo.id = id;
  campo.name = nombre;
  if (filas) campo.rows = filas;
  if (max) campo.maxLength = max;
  campo.autocomplete = 'off';
  if (ejemplo) campo.placeholder = ejemplo;
  const error = el('p', 'error-campo');
  error.id = `${id}-e`;
  error.setAttribute('role', 'alert');
  const descritoPor = [error.id];
  form.append(label, campo, error);
  if (ayuda) {
    const p = el('p', 'tenue ayuda', ayuda);
    p.id = `${id}-a`;
    descritoPor.push(p.id);
    form.append(p);
  }
  campo.setAttribute('aria-describedby', descritoPor.join(' '));
  campo.addEventListener('input', () => {
    if (!error.textContent) return;
    error.textContent = '';
    campo.removeAttribute('aria-invalid');
  });
  return {
    campo,
    fallar: (texto) => {
      error.textContent = texto;
      campo.setAttribute('aria-invalid', 'true');
      campo.focus();
    },
  };
}

// "Ayudame a escribirlo": pide el borrador a Auto y completa los campos. Nunca guarda solo.
function armarAyuda({ poner: ponerCampos, leer }) {
  const caja = el('div', 'ayuda-ia');
  const { campo, fallar } = campoDeTexto(caja, {
    nombre: 'idea', etiqueta: t('plugins.editor.idea'), ejemplo: t('plugins.editor.ideaEjemplo'), filas: 2, max: MAX_IDEA,
  });
  const estadoTexto = lineaDeEstado();
  const pedirlo = boton('boton borde chico');
  const atras = boton('enlace', t('plugins.editor.volverAtras'));
  atras.hidden = true;
  const pie = el('div', 'acc');
  pie.append(el('small', 'tenue', t('plugins.editor.ideaNota')), atras, pedirlo);
  caja.append(estadoTexto, pie);
  let control = null;
  let previo = null; // lo que había en los campos antes del borrador
  atras.addEventListener('click', () => {
    ponerCampos(previo);
    atras.hidden = true;
    estadoTexto.textContent = '';
    pedirlo.focus();
  });
  const pintarBoton = () => {
    pedirlo.replaceChildren();
    pedirlo.insertAdjacentHTML('beforeend', icono(control ? 'parar' : 'novedades'));
    pedirlo.append(t(control ? 'plugins.editor.detener' : 'plugins.editor.ayudame'));
  };
  pintarBoton();
  const pedir = async (idea, signal) => {
    const r = await api.chat({ modelo: 'auto', mensajes: [{ rol: 'usuario', texto: t('plugins.editor.pedido', idea) }], signal });
    if (!r.ok) {
      const error = await leerError(r);
      const [titulo, detalle] = describirError(error);
      throw new Error(['proveedor', 'entrada'].includes(error.tipo) ? t('plugins.editor.sinBorrador') : [titulo, detalle].filter(Boolean).join(' '));
    }
    let texto = '';
    let cortado = false;
    for await (const ev of leerEventos(r.body)) {
      if (ev.tipo === 'texto') texto += ev.texto;
      else if (ev.cortado) cortado = true;
    }
    const leido = leerBorrador(texto);
    leido.cortado ||= cortado;
    if (!leido.instrucciones) throw new Error(t('plugins.editor.sinBorrador'));
    return leido;
  };
  pedirlo.addEventListener('click', async () => {
    if (control) {
      control.abort();
      return;
    }
    const idea = campo.value.trim();
    if (!idea) {
      fallar(t('plugins.editor.sinIdea'));
      return;
    }
    const este = new AbortController();
    control = este;
    pintarBoton();
    atras.hidden = true;
    estadoTexto.textContent = t('plugins.editor.escribiendo');
    try {
      const { nombre, descripcion, instrucciones, cortado } = await pedir(idea, este.signal);
      previo = leer();
      ponerCampos({ nombre, descripcion, instrucciones: recortarTexto(instrucciones, MAX_INSTRUCCIONES_PLUGIN), ejemplos: '' });
      estadoTexto.textContent = t(cortado ? 'plugins.editor.borradorCortado' : 'plugins.editor.borradorListo');
      atras.hidden = !previo.nombre && !previo.instrucciones;
    } catch (error) {
      estadoTexto.textContent = este.signal.aborted ? t('plugins.editor.detenido')
        : error instanceof TypeError ? t('errores.red') : error.message || t('plugins.editor.sinBorrador');
    } finally {
      control = null;
      pintarBoton();
      window.dispatchEvent(new CustomEvent('quantum:respuesta', { detail: {} })); // el cupo cambió
    }
  });
  return { caja, cortar: () => control?.abort() };
}

// plugin: el que se edita. campos: los de una copia o un archivo importado (con aviso, se muestra arriba).
export function abrirEditor({ plugin = null, campos = null, avisoArriba = '' } = {}) {
  const E = 'plugins.editor';
  const form = el('form', 'form-p');
  form.noValidate = true;
  const nombre = campoDeTexto(form, { nombre: 'nombre', etiqueta: t(`${E}.nombre`), ejemplo: t(`${E}.nombreEjemplo`), max: MAX_NOMBRE_PLUGIN });
  const cuando = campoDeTexto(form, {
    nombre: 'descripcion', etiqueta: t(`${E}.cuando`), ayuda: t(`${E}.cuandoAyuda`), ejemplo: t(`${E}.cuandoEjemplo`), filas: 2, max: MAX_DESCRIPCION,
  });
  const instr = campoDeTexto(form, {
    nombre: 'instrucciones', etiqueta: t(`${E}.instrucciones`), ayuda: t(`${E}.instruccionesAyuda`), ejemplo: t(`${E}.instruccionesEjemplo`), filas: 9,
    max: MAX_INSTRUCCIONES_PLUGIN,
  });
  const ejemplos = campoDeTexto(form, { nombre: 'ejemplos', etiqueta: t(`${E}.ejemplos`), ayuda: t(`${E}.ejemplosAyuda`), filas: 3, max: MAX_INSTRUCCIONES_PLUGIN });
  const leer = () => ({
    nombre: nombre.campo.value.trim(), descripcion: cuando.campo.value.trim(), instrucciones: instr.campo.value.trim(), ejemplos: ejemplos.campo.value.trim(),
  });
  const ponerCampos = (c) => {
    nombre.campo.value = c.nombre ?? '';
    cuando.campo.value = c.descripcion ?? '';
    instr.campo.value = c.instrucciones ?? '';
    ejemplos.campo.value = c.ejemplos ?? '';
    for (const campo of [nombre, cuando, instr, ejemplos]) campo.campo.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const nuevo = !plugin && !campos;
  ponerCampos(plugin ?? campos ?? borrador ?? {});

  // Revisa y guarda. Devuelve { id, motivo } (motivo: por qué quedó apagado, si estaba prendido y ya no
  // entra), o null si falta algo (el foco va a ese campo).
  const guardar = async () => {
    const c = leer();
    c.nombre = enUnaLinea(c.nombre, MAX_NOMBRE_PLUGIN);
    c.descripcion = enUnaLinea(c.descripcion, MAX_DESCRIPCION);
    c.instrucciones = limpiarTexto(c.instrucciones);
    c.ejemplos = limpiarTexto(c.ejemplos);
    if (!c.nombre) nombre.fallar(t(`${E}.sinNombre`));
    else if (!c.instrucciones) instr.fallar(t(`${E}.sinInstrucciones`));
    else if (textoCompleto(c).length > MAX_INSTRUCCIONES_PLUGIN) instr.fallar(t(`${E}.largas`, MAX_INSTRUCCIONES_PLUGIN));
    else {
      const ahora = Date.now();
      // Si otra pestaña lo editó o lo borró mientras tanto, lo de acá se guarda aparte: no pisa nada.
      const afuera = plugin ? await cambioAfuera(plugin) : null;
      if (afuera === 'cambio') c.nombre = enUnaLinea(t('plugins.nombreAparte', recortarTexto(c.nombre, MAX_NOMBRE_PLUGIN - 4)), MAX_NOMBRE_PLUGIN);
      const id = plugin && !afuera ? plugin.id : `mio-${nuevoId()}`;
      const { ejemplos: conEjemplos, ...resto } = c;
      guardado = true;
      if (nuevo) borrador = null;
      const apagados = await sumarPlugins([{
        id, origen: 'propio', ...resto, ...(conEjemplos ? { ejemplos: conEjemplos } : {}), activo: pluginPorId(id)?.activo === true,
        creado: plugin?.creado ?? ahora, actualizado: ahora,
      }]);
      return { id, motivo: apagados[id] ?? null, aparte: afuera === 'cambio' };
    }
    return null;
  };
  let guardado = false;
  const enviar = el('button', 'boton', t(`${E}.guardar`));
  enviar.type = 'submit';
  const probar = boton('boton borde', t(`${E}.probar`), null, async (ev) => {
    const teclado = porTeclado(ev);
    const r = await guardar();
    if (!r) return;
    await alternar(r.id, true); // si no entra, avisa por qué
    cerrarSinDevolverFoco();
    irA('#/');
    if (teclado) $('texto').focus();
  });
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const r = await guardar();
    if (!r) return;
    if (abridor) abridor.buscar = nombreEnTarjeta(r.id);
    dlg.close();
    const p = pluginPorId(r.id);
    if (r.aparte) aviso(t('plugins.guardasteAparte', p.nombre));
    else if (r.motivo) aviso(t('plugins.guardasteNoEntra', p.nombre, textoDelMotivo(r.motivo)));
    else if (p.activo) aviso(t('plugins.guardaste', p.nombre));
    else aviso(t('plugins.guardasteApagado', p.nombre), usarAhora([p.id]));
  });
  const pie = filaDeBotones(boton('boton borde', t(`${E}.cancelar`), null, () => dlg.close()), probar, enviar);
  pie.classList.add('pie-fijo');
  form.append(pie);
  const ayuda = armarAyuda({ poner: ponerCampos, leer });
  mostrarEnDialogo(t(plugin ? `${E}.editar` : `${E}.crear`), [...(avisoArriba ? [nota(avisoArriba)] : []), ayuda.caja, form], {
    foco: nombre.campo,
    limpiar: () => {
      ayuda.cortar();
      const c = leer();
      if (nuevo && !guardado) borrador = Object.values(c).some(Boolean) ? c : null;
    },
  });
}

// Un .md de la compu: se abre en el editor para revisarlo; se guarda recién con Guardar.
export function importarMd() {
  const entrada = el('input');
  entrada.type = 'file';
  entrada.accept = '.md,.markdown,text/markdown,text/plain';
  entrada.hidden = true;
  entrada.addEventListener('cancel', () => entrada.remove());
  entrada.addEventListener('change', async () => {
    const archivo = entrada.files?.[0];
    entrada.remove();
    if (!archivo) return;
    if (archivo.size > MAX_BYTES_SKILL) {
      aviso(t('plugins.importadoGrande', MAX_BYTES_SKILL / 1024));
      return;
    }
    let texto;
    try {
      texto = await archivo.text();
    } catch {
      aviso(t('plugins.importadoNoLeido'));
      return;
    }
    const { nombre, descripcion, instrucciones: crudas } = leerSkill(texto);
    const instrucciones = sinArgumentos(crudas); // puede ser un comando de Claude Code
    if (!instrucciones) {
      aviso(t('plugins.importadoVacio'));
      return;
    }
    const recortado = recortarTexto(instrucciones, MAX_INSTRUCCIONES_PLUGIN);
    abrirEditor({
      campos: { nombre: nombre || enUnaLinea(archivo.name.replace(/\.[^.]*$/, ''), MAX_NOMBRE_PLUGIN), descripcion, instrucciones: recortado },
      avisoArriba: [t('plugins.importadoRevisar'), ...(recortado.length < instrucciones.length ? [t('plugins.recortado', MAX_INSTRUCCIONES_PLUGIN)] : [])].join(' '),
    });
  });
  document.body.append(entrada);
  entrada.click();
}

// ---------- Configuración ----------

function pintarAjustes() {
  const problema = el('p', 'error-campo');
  problema.setAttribute('role', 'status');
  const avisar = (texto) => { problema.textContent = texto; };
  const tienda = boton('boton borde chico', t('plugins.ajustes.tienda'), 'plug', () => {
    cerrarAjustes();
    irA('#/plugins');
  });
  const filas = instalados().map((p) => {
    const f = el('div', 'ajuste aj-plugin');
    const textos = el('div', 'aj-t');
    textos.append(el('b', null, p.nombre), el('small', null, p.descripcion));
    const sw = crearInterruptor(p, { avisar });
    sw.addEventListener('click', () => { problema.textContent = ''; });
    f.append(textos, sw);
    return f;
  });
  const pie = el('div', 'aj-links');
  pie.append(tienda);
  return [el('p', 'tenue', t('plugins.ajustes.intro')), pie, problema, ...(filas.length ? filas : [el('p', 'tenue', t('plugins.ajustes.ninguno'))])];
}

// ---------- arranque ----------

export function iniciarTienda() {
  crearDialogo();
  sumarPagina('plugins', pintarTienda);
  sumarSeccion({ id: 'plugins', icono: 'plug', titulo: () => t('plugins.titulo'), pintar: pintarAjustes }, { despuesDe: 'modelos' });
  sumarALaPaleta((buscado) => {
    const items = [
      { icono: 'plug', texto: t('plugins.titulo'), hacer: () => irA('#/plugins') },
      { icono: 'mas', texto: t('plugins.github.boton'), hacer: () => abrirGitHub() },
      { icono: 'escribir', texto: t('plugins.editor.boton'), hacer: () => abrirEditor() },
      // Con la búsqueda vacía la lista queda corta: los plugins aparecen al escribir.
      ...(buscado ? instalados().map((p) => ({
        icono: p.icono, texto: t('plugins.usar', p.nombre), detalle: p.activo ? t('plugins.activado') : '',
        hacer: async () => {
          const estaba = p.activo;
          const quedo = await alternar(p.id);
          if (quedo !== estaba) aviso(t(quedo ? 'plugins.prendido' : 'plugins.seApago', p.nombre)); // si no entró, ya se avisó
        },
      })) : []),
    ];
    return [t('plugins.titulo'), items.filter((i) => !buscado || normalizar(i.texto).includes(buscado))];
  });
  window.addEventListener('quantum:borrado', () => { borrador = null; }); // "Borrar todo"
  window.addEventListener('quantum:ruta', ({ detail }) => { if (detail.pagina !== 'plugins') pagina = null; });
  window.addEventListener('quantum:plugins', ({ detail }) => {
    if (detail.soloActivos) {
      marcarInterruptores();
      return;
    }
    $('n-plugins').textContent = String(instalados().length);
    $('n-plugins').hidden = false;
    pintarTarjetas();
    pintarTerceros();
  });
}
