// Los turnos de la conversación: la burbuja propia, la respuesta con su chip y su "por qué",
// "Cómo lo pensó", el texto que llega en vivo (de a pedacitos, con un leve desenfoque y el punto
// de luz del color de la IA), errores, versiones, comparar y herramientas por mensaje.
// Este módulo solo arma el DOM; cada botón lleva data-accion y chat.js decide qué hace.
import { t } from './textos.js';
import { icono, q } from './marca.js';
import { renderizarMarkdown, resaltarCodigo } from './markdown.js';
import { analizarBloques, crearTarjeta } from './artefactos.js';
import { movimientoReducido } from './luz.js';
import { tieneClaves } from './claves.js';
import { estado, colorDeEmpresa } from './app.js';

export const INTENCIONES = ['charla', 'razonar', 'codigo'];
const segundos = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// ---- modelos ----

export const nombreDeProveedor = (id) => estado.proveedores.find((p) => p.id === id)?.nombre ?? id ?? '';

// Nombre, color, proveedor y si es de la casa, para cualquier id ('groq:...' o '<proveedor-propio>:<modelo>').
export function fichaDeModelo(crudo = '') {
  const id = typeof crudo === 'string' ? crudo : ''; // de un archivo importado puede venir cualquier cosa
  const m = estado.modelos.find((x) => x.id === id);
  if (m) return { nombre: m.nombre, color: colorDeEmpresa(m.empresa), proveedor: nombreDeProveedor(m.proveedor), casa: true };
  // Una IA gratis que ya no está: la respuesta vieja sigue diciendo quién la hizo, con su color.
  const r = estado.retirados.find((x) => x.id === id);
  if (r) return { nombre: r.nombre, color: colorDeEmpresa(r.empresa), proveedor: r.proveedor, casa: true, retirada: true };
  const corte = id.indexOf(':');
  return {
    nombre: corte > 0 ? id.slice(corte + 1) : id,
    color: colorDeEmpresa(null),
    proveedor: corte > 0 ? nombreDeProveedor(id.slice(0, corte)) : '',
    casa: false,
  };
}

// ---- ayudas ----

function el(etiqueta, clase, texto) {
  const e = document.createElement(etiqueta);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  return e;
}

function boton(accion, clase, texto) {
  const b = el('button', clase, texto);
  b.type = 'button';
  b.dataset.accion = accion;
  return b;
}

// Los botones que abren un menú lo dicen desde que se crean (aria-haspopup), no recién al abrirlo.
function marcarMenu(b) {
  b.setAttribute('aria-haspopup', 'menu');
  b.setAttribute('aria-expanded', 'false');
  return b;
}

function botonIcono(accion, nombreIcono, etiqueta, { presionado, menu = false } = {}) {
  const b = boton(accion, 'icono');
  b.setAttribute('aria-label', etiqueta);
  b.title = etiqueta;
  if (menu) marcarMenu(b);
  if (presionado !== undefined) b.setAttribute('aria-pressed', String(Boolean(presionado)));
  b.insertAdjacentHTML('beforeend', icono(nombreIcono));
  return b;
}

const ponerColor = (nodo, color) => nodo.style.setProperty('--c', `var(${color})`);

// El texto que se ve de un Markdown, sin marcas: para leer en voz alta, anunciar o anclar.
export function textoPlano(texto) {
  const plantilla = document.createElement('template');
  plantilla.innerHTML = renderizarMarkdown(texto);
  return plantilla.content.textContent.replace(/\s+/g, ' ').trim();
}

// ---- texto en vivo ----

// Lo que ya se mostró de cada cuerpo, para que el desenfoque solo toque lo nuevo.
const mostrado = new WeakMap();

function nodosDeTexto(raiz) {
  const nodos = [];
  const recorrido = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('.tarjeta') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  while (recorrido.nextNode()) nodos.push(recorrido.currentNode);
  return nodos;
}

// Envuelve en .tok el texto que está después de "desde" (los pedacitos nuevos).
function envolverNuevo(nodos, desde) {
  let acumulado = 0;
  for (const nodo of nodos) {
    const largo = nodo.data.length;
    const fin = acumulado + largo;
    if (fin > desde && nodo.data.trim()) {
      const corte = Math.max(0, desde - acumulado);
      const nuevo = corte > 0 ? nodo.splitText(corte) : nodo;
      const tok = el('span', 'tok');
      nuevo.replaceWith(tok);
      tok.append(nuevo);
    }
    acumulado = fin;
  }
}

function agregarPunto(raiz, nodos) {
  const punto = el('span', 'punto-vivo');
  punto.setAttribute('aria-hidden', 'true');
  const ultimo = [...nodos].reverse().find((n) => n.data.trim());
  if (!ultimo) {
    raiz.append(punto);
    return;
  }
  const ref = ultimo.parentElement?.classList.contains('tok') ? ultimo.parentElement : ultimo;
  ref.after(punto);
}

// Pinta un texto en Markdown. Los bloques largos o con nombre de archivo pasan a ser tarjetas de
// artefacto (con tarjetas: false quedan en el texto). Con vivo: el punto de luz al final y, si se
// anima, el texto nuevo con desenfoque (nunca con reducir movimiento).
export function pintarCuerpo(cuerpo, { texto, id }, { vivo = false, animar = true, tarjetas = true } = {}) {
  const plantilla = document.createElement('template');
  plantilla.innerHTML = renderizarMarkdown(texto);
  const contenido = plantilla.content;
  if (tarjetas) {
    const codigos = contenido.querySelectorAll('pre > code');
    for (const b of analizarBloques(texto)) {
      if (!b.artefacto || !codigos[b.indice]) continue;
      codigos[b.indice].parentElement.replaceWith(crearTarjeta({ ...b, id: `${id}-${b.indice}` }));
    }
  }
  const nodos = nodosDeTexto(contenido);
  const total = nodos.reduce((s, n) => s + n.data.length, 0);
  if (vivo) {
    if (animar && !movimientoReducido()) envolverNuevo(nodos, mostrado.get(cuerpo) ?? 0);
    agregarPunto(contenido, nodos);
  }
  mostrado.set(cuerpo, total);
  cuerpo.replaceChildren(contenido);
  if (!vivo) resaltarCodigo(cuerpo);
}

// ---- piezas de una respuesta ----

function crearChip(m, ficha) {
  const chip = el('div', 'chip');
  const nombre = el('span', 'nombre');
  nombre.append(el('span', 'punto'), el('span', 'n-ia', ficha.nombre));
  chip.append(nombre);
  if (m.motivo) {
    const b = boton('porque', 'motivo', m.motivo);
    b.title = t('porque.etiqueta');
    b.setAttribute('aria-haspopup', 'dialog');
    b.setAttribute('aria-expanded', 'false');
    chip.append(b);
  }
  return chip;
}

function crearRazon(m) {
  const d = el('details', 'razon');
  d.open = estado.vista === 'detallada';
  d.append(el('summary', null, t('chat.comoPenso')), el('div', 'razon-texto', m.razonamiento));
  return d;
}

function crearPiensa(ficha) {
  const p = el('div', 'piensa');
  p.insertAdjacentHTML('beforeend', q({ clase: 'gira' }));
  p.append(el('span', 'brillo', ficha ? t('chat.piensa', ficha.nombre) : t('chat.pensando')));
  return p;
}

function crearMeta(m, ficha) {
  const d = el('div', 'meta');
  d.append(el('span', null, ficha.nombre));
  // m.donde: una IA de la casa que esta vez respondió desde su respaldo.
  const proveedor = m.donde ? nombreDeProveedor(m.donde) : ficha.proveedor;
  if (proveedor) d.append(el('span', null, ficha.casa ? proveedor : `${proveedor} · ${t('chat.tuClave')}`));
  if (Number.isFinite(m.ms)) d.append(el('span', null, t('chat.tiempo', segundos.format(Math.max(0.1, m.ms / 1000)))));
  return d;
}

// La hora de la persona en que se renueva algo, o '' si no se sabe.
function horaDe(iso) {
  const cuando = new Date(iso ?? NaN);
  return Number.isNaN(cuando.getTime()) ? '' : cuando.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

// Las IAs gratis sin lugar. Hay dos casos distintos: la capacidad de todas las personas juntas, o (tuParte)
// lo que le toca por día a cada una de las que funcionan en Cloudflare. La hora de la renovación va solo
// si el Worker la sabe, en la hora de la persona.
function describirCapacidad(error) {
  const { hoy, renueva, esperaMin, modelo, propiaFallo, tuParte } = error;
  const hora = horaDe(renueva);
  if (tuParte) {
    // Sin hoy, lo de Groq está lleno solo por el momento: todas con Auto, o la que se eligió a mano.
    const partes = [hoy ? t('capacidad.tuParteRenueva', hora) : t(modelo ? 'capacidad.tuParteEsa' : 'capacidad.tuParteOtras')];
    if (!hoy) partes.push(esperaMin ? t('capacidad.espera', esperaMin) : t('capacidad.enUnRato'));
    if (!propiaFallo) partes.push(t('capacidad.propia'));
    return [t(modelo ? 'capacidad.tuParteUna' : 'capacidad.tuParte', fichaDeModelo(modelo).nombre), partes.join(' ')];
  }
  const titulo = modelo
    ? t(hoy ? 'capacidad.unaHoy' : 'capacidad.unaAhora', fichaDeModelo(modelo).nombre)
    : t(hoy ? 'capacidad.autoHoy' : 'capacidad.autoAhora');
  const partes = [t(modelo ? 'capacidad.compartidaUna' : 'capacidad.compartida')];
  if (hora) partes.push(t('capacidad.renueva', hora));
  else if (!hoy) partes.push(esperaMin ? t('capacidad.espera', esperaMin) : t('capacidad.enUnRato'));
  if (!propiaFallo) partes.push(t('capacidad.propia'));
  return [titulo, partes.join(' ')];
}

// "Groq (tu clave)" → "Groq": estas frases ya empiezan con "Tu clave de".
const empresaDeClave = (id) => nombreDeProveedor(id).replace(/ \(tu clave\)$/, '');

// Lo que falló con una clave propia: qué pasó y un paso para seguir.
const MOTIVOS_PROPIA = ['sinCredito', 'limite', 'modeloNoDisponible'];

// [título, detalle, [[accion, texto, proveedor?], ...]] según el tipo de error. El detalle nunca manda a
// agregar una clave a quien ya tiene una.
export function describirError(error) {
  const reintentar = ['reintentar', t('chat.reintentar')];
  const otro = ['otro', t('chat.probarOtro')];
  const elegir = ['elegir', t('errores.elegirModelo')];
  const conClave = tieneClaves();
  const claves = ['claves', t(conClave ? 'errores.tusClaves' : 'errores.agregarClave')];
  const seguir = conClave ? elegir : claves; // para no depender de las IAs gratis
  const conPropia = t(conClave ? 'errores.siguesConClave' : 'errores.siguesSinClave');
  const hora = horaDe(error.renueva);
  switch (error.tipo) {
    case 'capacidad':
      // Por hoy no hay lugar: reintentar lo mismo no sirve.
      return [...describirCapacidad(error), [otro, ...(error.hoy ? [] : [reintentar]), claves]];
    case 'cupo': {
      const detalle = `${t('errores.cupoRenueva', hora)} ${error.propiaFallo ? t('errores.cupoPropiaFallo') : conPropia}`;
      return [t('errores.cupo'), detalle, [error.propiaFallo ? claves : seguir, reintentar]];
    }
    // Los intentos cuentan solo con las IAs gratis.
    case 'intentos': return [t('errores.intentos'), `${t('errores.intentosDetalle', hora)} ${conPropia}`, [seguir, reintentar]];
    case 'ritmo': return [t('errores.ritmo'), t('errores.ritmoDetalle'), [reintentar]];
    case 'apagadas': return [t('errores.apagadas'), conPropia, [seguir, reintentar]];
    case 'propia': {
      const nombre = empresaDeClave(error.proveedor);
      const motivo = MOTIVOS_PROPIA.includes(error.motivo) ? error.motivo : 'otro';
      const pasos = {
        sinCredito: [otro, reintentar], limite: [reintentar, otro], modeloNoDisponible: [elegir, otro], otro: [reintentar, otro],
      };
      return [t(`errores.propia.${motivo}`, nombre), t(`errores.propia.${motivo}Detalle`, nombre), pasos[motivo]];
    }
    case 'origen': return [t('errores.origen'), t('errores.origenDetalle'), [reintentar]];
    case 'tamano': return [t('errores.tamano'), t('errores.tamanoDetalle'), []];
    case 'retirada': return [t('retirada.titulo', fichaDeModelo(error.modelo).nombre), t('retirada.detalle'), [otro]];
    case 'clave': return [t('errores.clave', empresaDeClave(error.proveedor)), '', [['claves', t('errores.tusClaves'), error.proveedor]]];
    case 'entrada': return [t('errores.entrada'), error.mensaje, [otro]];
    case 'red': return [t('errores.red'), '', [reintentar, otro]];
    case 'vacia': return [t('errores.proveedor'), t('errores.vacia'), [reintentar, otro]];
    default: return [t('errores.proveedor'), error.mensaje, [reintentar, otro]];
  }
}

function crearError(error) {
  const caja = el('div', 'error-msg');
  caja.setAttribute('role', 'alert');
  const [titulo, detalle, acciones] = describirError(error);
  caja.append(el('p', 'error-tit', titulo));
  if (detalle && detalle !== titulo) caja.append(el('p', 'error-det', detalle));
  const fila = el('div', 'acc');
  acciones.forEach(([accion, texto, proveedor], k) => {
    const b = boton(accion, k === 0 ? 'boton chico' : 'boton borde chico', texto);
    if (proveedor) b.dataset.proveedor = proveedor;
    if (accion === 'otro') marcarMenu(b);
    fila.append(b);
  });
  if (acciones.length) caja.append(fila);
  return caja;
}

// Cortada por la red: Reintentar. Detenida por la persona: Reintentar solo si no llegó nada
// (con texto ya están las herramientas del mensaje).
function crearCortado(m) {
  const p = el('p', 'cortado', m.detenido ? t('chat.detenido') : t('chat.cortado'));
  if (!m.detenido || !m.texto) p.append(' ', boton('reintentar', 'enlace', t('chat.reintentar')));
  return p;
}

function crearRamas(m) {
  const n = Array.isArray(m.versiones) ? m.versiones.length : 0;
  if (n < 2) return null;
  const i = (Number.isInteger(m.version) ? m.version : n - 1) + 1;
  const g = el('span', 'ramas');
  g.setAttribute('role', 'group');
  g.setAttribute('aria-label', t('chat.version', i, n));
  const anterior = botonIcono('anterior', 'izq', t('mensaje.anterior'));
  anterior.disabled = i === 1;
  const numero = el('span', 'n', `${i}/${n}`);
  numero.setAttribute('aria-hidden', 'true');
  const siguiente = botonIcono('siguiente', 'der', t('mensaje.siguiente'));
  siguiente.disabled = i === n;
  g.append(anterior, numero, siguiente);
  return g;
}

function crearHerramientas(m, { completas, leyendo = false }) {
  const h = el('div', 'herr');
  if (completas) {
    h.append(
      botonIcono('copiar', 'copiar', t('mensaje.copiar')),
      botonIcono('voz', 'voz', t('mensaje.voz'), { presionado: leyendo }),
      botonIcono('bien', 'bien', t('mensaje.bien'), { presionado: m.valoracion === 'bien' }),
      botonIcono('mal', 'mal', t('mensaje.mal'), { presionado: m.valoracion === 'mal' }),
      botonIcono('reintentar-con', 'reintentar', t('mensaje.reintentarCon'), { menu: true }),
      botonIcono('comparar', 'columnas', t('mensaje.comparar')),
      botonIcono('mas', 'puntos', t('mensaje.mas'), { menu: true }),
    );
  }
  const ramas = crearRamas(m);
  if (ramas) h.append(ramas);
  return h.childElementCount ? h : null;
}

// ---- comparar ----

function crearColumna(col) {
  const ficha = fichaDeModelo(col.modelo);
  const c = el('div', 'col luz-borde');
  c.dataset.col = col.id;
  ponerColor(c, ficha.color);
  c.style.setProperty('--lb', `color-mix(in oklab,var(${ficha.color}) 70%,transparent)`);
  if (col.pendiente) c.setAttribute('aria-busy', 'true');
  const chip = el('div', 'chip');
  const nombre = el('span', 'nombre');
  nombre.append(el('span', 'punto'), el('span', 'n-ia', ficha.nombre));
  chip.append(nombre);
  c.append(chip);
  if (col.pendiente && !col.texto && !col.error) c.append(crearPiensa(ficha));
  if (col.texto) {
    const cuerpo = el('div', 'cuerpo');
    pintarCuerpo(cuerpo, col, { vivo: col.pendiente, animar: false, tarjetas: false });
    c.append(cuerpo);
  }
  if (col.error) c.append(el('p', 'error-col', describirError(col.error)[0]));
  else if (!col.pendiente && col.cortado) c.append(el('p', 'cortado', col.detenido ? t('chat.detenido') : t('chat.cortado')));
  if (!col.pendiente && !col.texto) c.append(boton('reintentar-columna', 'boton borde chico', t('chat.reintentar')));
  const quedarme = boton('quedarme', 'boton borde chico', t('comparar.quedarme'));
  quedarme.dataset.col = col.id;
  quedarme.hidden = Boolean(col.pendiente || col.error || !col.texto);
  c.append(quedarme);
  return c;
}

export function crearComparacion(comparacion) {
  const g = el('div', 'comparar');
  g.setAttribute('role', 'group');
  g.setAttribute('aria-label', t('comparar.etiqueta'));
  g.append(...comparacion.columnas.map(crearColumna));
  return g;
}

// Actualiza una columna que está llegando (o la rearma entera si terminó).
export function pintarColumna(turno, col) {
  const c = turno?.querySelector(`.col[data-col="${CSS.escape(col.id)}"]`);
  if (!c) return;
  if (!col.pendiente || !col.texto) {
    c.replaceWith(crearColumna(col));
    return;
  }
  c.querySelector('.piensa')?.remove();
  let cuerpo = c.querySelector('.cuerpo');
  if (!cuerpo) {
    cuerpo = el('div', 'cuerpo');
    c.querySelector('[data-accion="quedarme"]').before(cuerpo);
  }
  pintarCuerpo(cuerpo, col, { vivo: true, tarjetas: false });
}

// ---- turnos ----

export function crearPropio(m) {
  const d = el('article', 'msg yo');
  d.dataset.id = m.id;
  d.setAttribute('aria-label', t('chat.tuMensaje'));
  const h = el('div', 'herr');
  h.append(botonIcono('editar', 'editar', t('mensaje.editar')), botonIcono('copiar', 'copiar', t('mensaje.copiar')));
  const ramas = crearRamas(m);
  if (ramas) h.append(ramas);
  d.append(el('div', 'burbuja', m.texto), h);
  return d;
}

export function crearRespuesta(m, { comparacion = null, leyendo = false, enOtraPestana = false } = {}) {
  const a = el('article', 'msg ia-msg');
  a.dataset.id = m.id;
  const ficha = m.modelo ? fichaDeModelo(m.modelo) : null;
  if (ficha) ponerColor(a, ficha.color);
  a.setAttribute('aria-label', ficha ? t('chat.respuestaDe', ficha.nombre) : t('chat.respuesta'));
  if (m.pendiente) a.setAttribute('aria-busy', 'true');
  if (m.error) a.classList.add('con-error');
  if (ficha) a.append(crearChip(m, ficha));
  if (m.recortado && !m.error) a.append(el('p', 'recorte', t('chat.recortado')));
  if (m.razonamiento) a.append(crearRazon(m));
  if (m.pendiente && !m.texto) a.append(crearPiensa(ficha));
  if (m.texto && !m.error) {
    const cuerpo = el('div', 'cuerpo');
    pintarCuerpo(cuerpo, m, { vivo: Boolean(m.pendiente), animar: false });
    a.append(cuerpo);
  }
  if (m.error) a.append(crearError(m.error));
  else if (enOtraPestana && m.cortado) {
    // Está llegando en otra pestaña: cuando termine se ve acá. Ni cortada ni con Reintentar.
    a.append(el('p', 'cortado', t('chat.enOtraPestana')));
    return a;
  } else if (!m.pendiente && m.cortado) a.append(crearCortado(m));
  if (comparacion) a.append(crearComparacion(comparacion));
  if (ficha && !m.pendiente && !m.error) a.append(crearMeta(m, ficha));
  if (!m.pendiente) {
    const h = crearHerramientas(m, { completas: Boolean(m.texto) && !m.error, leyendo });
    if (h) a.append(h);
  }
  return a;
}

// Actualiza una respuesta que está llegando: lo que pensó y el texto nuevo.
export function pintarVivo(a, m) {
  if (m.razonamiento) {
    const d = a.querySelector(':scope > .razon');
    if (d) {
      d.querySelector('.razon-texto').textContent = m.razonamiento;
    } else {
      const piensa = a.querySelector(':scope > .piensa');
      if (piensa) piensa.before(crearRazon(m)); else a.append(crearRazon(m));
    }
  }
  if (!m.texto) return;
  a.querySelector(':scope > .piensa')?.remove();
  let cuerpo = a.querySelector(':scope > .cuerpo');
  if (!cuerpo) {
    cuerpo = el('div', 'cuerpo');
    a.append(cuerpo);
  }
  pintarCuerpo(cuerpo, m, { vivo: true });
}

// Un mensaje que no se pudo mostrar: el resto del chat se ve igual.
export function crearRoto(m) {
  const d = el('div', 'archivado');
  if (typeof m?.id === 'string') d.dataset.id = m.id;
  d.append(el('span', null, t('chat.roto')));
  return d;
}

export function crearArchivado(m) {
  const d = el('div', 'archivado');
  d.dataset.id = m.id;
  d.insertAdjacentHTML('beforeend', icono('archivar'));
  d.append(el('span', null, t('chat.archivado')), boton('mostrar', 'enlace', t('chat.mostrar')));
  return d;
}

export function crearEditor(texto) {
  const d = el('div', 'editar');
  const area = el('textarea');
  area.rows = 2;
  area.value = texto;
  area.setAttribute('aria-label', t('mensaje.editarEtiqueta'));
  const fila = el('div', 'acc');
  fila.append(boton('cancelar-edicion', 'boton borde chico', t('mensaje.cancelar')), boton('guardar-edicion', 'boton chico', t('mensaje.guardar')));
  d.append(area, fila);
  return d;
}

// ---- "por qué" ----

const crearPropiaFallo = (m) => el('p', null, t('porque.propiaFallo', nombreDeProveedor(m.propiaFallo)));

// El contenido del cartel que abre el motivo del chip.
export function contenidoPorque(m) {
  const ficha = fichaDeModelo(m.modelo);
  if (!m.intencion) {
    const [titulo, texto] = {
      reintento: [t('porque.reintentoTitulo'), t('porque.reintento', ficha.nombre)],
      comparar: [t('porque.compararTitulo'), t('porque.comparar', ficha.nombre)],
    }[m.origen] ?? [t('porque.manualTitulo'), t('porque.manual', ficha.nombre)];
    const pad = el('div', 'm-pad');
    pad.append(el('b', null, titulo), el('p', null, texto));
    if (m.propiaFallo) pad.append(crearPropiaFallo(m));
    return [pad];
  }
  const cabeza = el('div', 'm-pad');
  cabeza.append(el('b', null, t('porque.titulo', ficha.nombre)), el('p', null, t('porque.clasifico')));
  const tipos = el('ul', 'intenciones');
  tipos.setAttribute('aria-label', t('porque.tipos'));
  for (const i of INTENCIONES) {
    const li = el('li', null, t(`porque.intenciones.${i}`));
    if (i === m.intencion) {
      li.className = 'si';
      li.setAttribute('aria-current', 'true');
    }
    tipos.append(li);
  }
  const notas = [];
  if (m.propiaFallo) {
    const pad = el('div', 'm-pad pie');
    pad.append(crearPropiaFallo(m));
    notas.push(pad);
  }
  // La lista de Auto de hoy no es la que usó una IA que ya no está: se muestra solo el tipo de pedido.
  if (ficha.retirada) return [cabeza, tipos, ...notas];
  // Lo que Auto prueba, en orden. Un GPT-OSS está dos veces: en Groq y, de respaldo, en Cloudflare.
  const pasos = [...(estado.recorridos?.[m.intencion] ?? [])];
  if (!pasos.some((p) => p.id === m.modelo)) pasos.unshift({ id: m.modelo }); // respondió una clave propia, que va primero
  const elegida = Math.max(pasos.findIndex((p) => p.id === m.modelo && p.proveedor === m.donde), pasos.findIndex((p) => p.id === m.modelo));
  const cadena = el('ol', 'cadena');
  cadena.setAttribute('aria-label', t('porque.cadena', t(`porque.intenciones.${m.intencion}`)));
  pasos.forEach(({ id, proveedor }, k) => {
    const f = fichaDeModelo(id);
    const li = el('li', 'eslabon');
    ponerColor(li, f.color);
    if (k === elegida) li.classList.add('elegida');
    let detalle = k === elegida ? t('porque.respondio') : k < elegida ? t('porque.fallo') : t('porque.respaldo');
    if (!f.casa) detalle = `${detalle} · ${t('porque.conClave')}`;
    if (pasos.filter((p) => p.id === id).length > 1) detalle = `${detalle} · ${t('porque.en', nombreDeProveedor(proveedor).replace(' Workers AI', ''))}`;
    const textos = el('span', 't');
    textos.append(el('b', null, f.nombre), el('small', null, detalle));
    const num = el('span', 'num', String(k + 1));
    num.setAttribute('aria-hidden', 'true');
    li.append(num, el('span', 'punto'), textos);
    cadena.append(li);
  });
  const partes = [cabeza, tipos, ...notas, el('div', 'm-tit', t('porque.cadena', t(`porque.intenciones.${m.intencion}`))), cadena];
  // Auto prueba una clave propia solo en código, y solo de estos proveedores (GET /api/modelos).
  const conClave = (estado.propiosParaCodigo ?? []).map(nombreDeProveedor).filter(Boolean);
  if (m.intencion === 'codigo' && conClave.length) {
    const pie = el('div', 'm-pad pie');
    pie.append(el('p', null, t('porque.clave', conClave)));
    partes.push(pie);
  }
  return partes;
}
