// La conversación: mandar y recibir en vivo, detener, reintentar, comparar, versiones (ramas),
// acciones por mensaje, el momento Quantum y las rutas #/ (chat nuevo) y #/chat/<id>.
// Todo se guarda en el almacén del navegador. Otros módulos cambian un chat con cambiarChat() y,
// antes de borrarlo o archivarlo, esperan a detener(id).
//
// Dos pestañas en el mismo chat: cada una recuerda la última copia guardada que conoce (bases). Al guardar,
// el almacén la compara con lo que hay y, si otra pestaña escribió en el medio, une las dos: acá se pone
// lo que faltaba. Lo mismo al enterarse de un cambio (quantum:pestana) y antes de mandar.
//
// Eventos que manda en window:
//   quantum:chats       { id }                        se guardó, creó o cambió un chat
//   quantum:respuesta   { chatId, mensajeId }         terminó una respuesta (aunque el chat no se vea;
//                                                     entonces el chat ya quedó con noLeido: true)
//   quantum:valoracion  { chatId, mensajeId, valor }  "me gusta" o "no me gusta" (cancelable: quien lo
//                                                     atiende, como la caja de comentarios, da las gracias)
//   quantum:abrir-claves { proveedor }                pidió "Tus claves" o "Agregá tu clave"
//   quantum:elegir-modelo                             pidió elegir otra IA en el selector
import { t } from './textos.js';
import { icono } from './marca.js';
import { estado, actualizarCaja, esRetirada, mostrarRuta } from './app.js';
import { avisarPestanas } from './pestanas.js';
import { iguales, unirChats } from './unir.js';
import { api, datosDeRespuesta, leerError } from './api.js';
import { leerEventos } from './sse.js';
import { acortar, almacenDeLaApp, limpiarErrores } from './almacen.js';
import { ambiente, movimientoReducido } from './luz.js';
import { abrirInfo, abrirMenu, aviso, conTransicion } from './flotantes.js';
import {
  contenidoPorque, crearArchivado, crearEditor, crearPropio, crearRespuesta, crearRoto, fichaDeModelo, pintarColumna,
  pintarVivo, textoPlano,
} from './mensajes.js';
import { abrirPanel, artefactosDe, cerrarPanel } from './artefactos.js';
import { mandarConEnter, vozParaLeer } from './ajustes.js';
import { pluginsParaPedir } from './plugins.js';
// dialogos.js y paginas.js también importan de este módulo: solo se usan adentro de funciones, después del arranque.
import { ponerModelo, ponerModeloDelChat } from './dialogos.js';
import { exportarTodo } from './paginas.js';

const MS_ENTRE_PINTADOS = 50; // el texto en vivo se repinta como mucho unas 20 veces por segundo
const CERCA_DEL_FINAL = 120; // px: si la persona está leyendo más arriba, no se la arrastra hacia abajo
const LARGO_ANUNCIO = 500;
const LARGO_TITULO = 60;
const PALABRAS_TITULO = 6;
const MS_QUIEN = 400; // lo que se espera a que otra pestaña diga que sigue respondiendo
// Lo que viaja de la conversación: lo último, hasta acá. El último mensaje va siempre entero.
const MAX_CARACTERES = 60000;
const MAX_MENSAJES = 200;

const $ = (id) => document.getElementById(id);

const nuevoId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

let almacen = null; // Promise<Almacen>
let actual = null; // el chat que se ve; null en el inicio
let naciente = null; // el chat que se está creando desde el inicio y todavía no se ve (momento Quantum)
const vivos = new Map(); // id -> chat en memoria: el que se ve y los que tienen una respuesta en curso
const enCurso = new Map(); // chatId -> envío en curso { control: AbortController } (uno por chat)
const comparaciones = new Map(); // mensajeId -> { columnas }
const comparando = new Set(); // chatIds con columnas que están llegando
let alineando = null; // id del mensaje cuya comparación se lleva al comienzo de la vista, hasta que la persona se mueva
let hablando = null; // { mensajeId, voz }
let avisoSinGuardar = false;
const bases = new WeakMap(); // chat en memoria -> la última copia guardada que se conoce (sin entrada: nunca se guardó)
const colas = new Map(); // chatId -> lo último que se está leyendo o guardando de ese chat
const sinGuardar = new Map(); // chatId -> chat que no se pudo guardar: sigue en memoria hasta que entre
const avisados = new Set(); // ids de los chats sin guardar que ya mostraron el cartel
const YO = nuevoId(); // esta pestaña
const enOtra = new Map(); // 'pestaña chat' -> Set con los mensajes que esa pestaña está respondiendo ahora
const ediciones = new Map(); // id de un mensaje propio -> { chatId, turno, area, original }: lo que se está editando

// ---- datos ----

// Las primeras 6 palabras del primer mensaje, con "…" si seguía.
export function tituloDe(texto) {
  const palabras = String(texto).replace(/[#*_`>~[\]]/g, ' ').trim().split(/\s+/).filter(Boolean);
  const titulo = palabras.slice(0, PALABRAS_TITULO).join(' ');
  const corto = acortar(titulo, LARGO_TITULO);
  return palabras.length > PALABRAS_TITULO && corto === titulo ? `${titulo.replace(/[\s.,;:…]+$/, '')}…` : corto;
}

// Un chat nuevo es del proyecto de "Nuevo chat en <proyecto>" (estado.proyectoNuevo), si lo hay.
function crearChat(primerTexto) {
  const ahora = Date.now();
  return {
    id: nuevoId(), proyectoId: estado.proyectoNuevo ?? null, titulo: tituloDe(primerTexto), fijado: false,
    noLeido: false, archivado: false, modelo: 'auto', anclado: null, artefactos: [], mensajes: [], creado: ahora,
    actualizado: ahora,
  };
}

// Los campos de un mensaje que son de una versión (los demás son del mensaje: id, rol, versiones...).
const FIJOS = new Set(['id', 'rol', 'versiones', 'version', 'archivado', 'pendiente']);
// Los que la app escribe en una versión. Al pasar a otra versión se copian solo estos: una versión
// puede venir de un archivo importado y no se le copia nada más (ni una clave __proto__).
const CAMPOS_DE_VERSION = [
  'texto', 'fecha', 'pedido', 'modelo', 'motivo', 'intencion', 'origen', 'razonamiento', 'donde', 'casa', 'recortado',
  'propiaFallo', 'cortado', 'detenido', 'error', 'ms', 'valoracion',
];
const versionDe = (m) => Object.fromEntries(Object.entries(m).filter(([k]) => !FIJOS.has(k)));
function ponerVersion(m, v) {
  for (const k of Object.keys(m)) if (!FIJOS.has(k)) delete m[k];
  for (const k of CAMPOS_DE_VERSION) {
    if (Object.prototype.hasOwnProperty.call(v, k) && v[k] !== undefined) m[k] = v[k];
  }
}

// Suma una versión al mensaje i: la que se veía guarda su continuación y la nueva empieza sin ella.
function nuevaVersion(chat, i, campos) {
  const m = chat.mensajes[i];
  if (!Array.isArray(m.versiones) || !m.versiones.length) {
    m.versiones = [versionDe(m)];
    m.version = 0;
  }
  m.versiones[m.version] = { ...versionDe(m), siguientes: chat.mensajes.slice(i + 1) };
  m.version = m.versiones.length;
  ponerVersion(m, campos);
  m.versiones.push(versionDe(m));
  chat.mensajes.length = i + 1;
}

// Muestra otra versión del mensaje i con lo que siguió a esa versión.
function cambiarVersion(chat, i, destino) {
  const m = chat.mensajes[i];
  if (!Array.isArray(m.versiones) || destino < 0 || destino >= m.versiones.length || destino === m.version) return false;
  m.versiones[m.version] = { ...versionDe(m), siguientes: chat.mensajes.slice(i + 1) };
  const v = m.versiones[destino];
  m.version = destino;
  ponerVersion(m, v);
  chat.mensajes.splice(i + 1, Infinity, ...(v.siguientes ?? []));
  m.versiones[destino] = versionDe(m);
  return true;
}

// Lo que se guarda de un mensaje. Uno que estaba llegando queda como cortado: si la pestaña se
// cierra a mitad de camino, al volver se ve "(respuesta cortada)" con Reintentar, nunca vacío.
function paraGuardar(m) {
  const copia = { ...m };
  if (copia.pendiente) {
    delete copia.pendiente;
    copia.cortado = true;
  }
  if (Array.isArray(copia.versiones) && Number.isInteger(copia.version)) {
    copia.versiones = copia.versiones.map((v, k) => (k === copia.version ? versionDe(copia) : v));
  }
  return copia;
}

// La copia de un chat que se guarda: aparte de lo que está en memoria, que puede seguir cambiando.
const copiaDe = (chat) => ({ ...chat, mensajes: structuredClone(chat.mensajes.map(paraGuardar)) });
const ponerArtefactos = (chat) => { chat.artefactos = chat.mensajes.flatMap(artefactosDe); };
const llegando = (chat) => chat.mensajes.filter((m) => m.pendiente).map((m) => m.id);

// Lo que se lee y se guarda de un chat va de a uno: cada guardado parte del anterior.
function enCola(chatId, tarea) {
  const turno = (colas.get(chatId) ?? Promise.resolve()).then(tarea);
  const fin = turno.catch(() => {}).then(() => { if (colas.get(chatId) === fin) colas.delete(chatId); });
  colas.set(chatId, fin);
  return turno;
}

// Deja de tener en memoria un chat que no se ve, no responde y ya está guardado.
function soltar(chat) {
  if (vivos.get(chat.id) !== chat || mostrando(chat) || naciente === chat || enCurso.has(chat.id) || sinGuardar.has(chat.id)) return;
  vivos.delete(chat.id);
}

// Guarda el chat, unido con lo que haya escrito otra pestaña. Devuelve false si ya no está (lo borraron).
function guardar(chat, { tocar = false } = {}) {
  if (tocar) chat.actualizado = Date.now();
  return enCola(chat.id, async () => {
    const copia = copiaDe(chat);
    ponerArtefactos(copia);
    chat.artefactos = copia.artefactos;
    let sigue = true;
    try {
      const a = await almacen;
      const { chat: guardado, unido } = await a.chats.guardar(copia, { base: bases.get(chat), fijos: llegando(chat), alUnir: ponerArtefactos });
      if (!guardado) {
        sigue = false;
        seBorro(chat);
      } else {
        yaEntro(chat);
        bases.set(chat, guardado);
        if (unido) ponerDeAfuera(chat, copia, guardado);
      }
      if (!a.persistente && !avisoSinGuardar) {
        avisoSinGuardar = true;
        aviso(t('chat.sinGuardar'));
      }
    } catch (error) {
      noEntro(chat, error);
    }
    window.dispatchEvent(new CustomEvent('quantum:chats', { detail: { id: chat.id } }));
    return sigue;
  });
}

// ---- lo que hacen las otras pestañas ----

// Pone en el chat de memoria lo que cambió otra pestaña. antes: la copia de la que se parte; guardado: lo
// que hay ahora. Lo que cambió acá en el medio (una respuesta que llega) se conserva, y el chat y sus
// mensajes siguen siendo los mismos objetos: hay funciones esperando que los tienen en la mano.
function ponerDeAfuera(chat, antes, guardado) {
  const ahora = copiaDe(chat);
  const unido = unirChats(antes, ahora, structuredClone(guardado), { fijos: llegando(chat) });
  const cambio = !iguales(unido.mensajes, ahora.mensajes) || ['titulo', 'anclado', 'modelo', 'noLeido', 'archivado']
    .some((k) => (unido[k] ?? null) !== (ahora[k] ?? null));
  const otroModelo = unido.modelo !== ahora.modelo;
  const deAca = new Map(chat.mensajes.map((m) => [m.id, m]));
  unido.mensajes = unido.mensajes.map((nuevo) => {
    const m = deAca.get(nuevo.id);
    if (!m) return nuevo;
    const { pendiente, cortado } = m;
    for (const k of Object.keys(m)) delete m[k];
    Object.assign(m, nuevo);
    if (pendiente) {
      m.pendiente = true;
      if (cortado) m.cortado = true; else delete m.cortado; // copiaDe() lo da por cortado mientras llega
    }
    return m;
  });
  for (const k of Object.keys(chat)) if (!(k in unido)) delete chat[k];
  Object.assign(chat, unido);
  if (!cambio || !mostrando(chat)) return;
  rescatarEdiciones(chat);
  callarSiSeFue(chat);
  if (otroModelo) ponerModeloDelChat(chat.modelo || 'auto', { avisar: false });
  const seguir = cercaDelFinal();
  pintarHilo(chat);
  ambiente(colorDelChat(chat));
  if (seguir && !comparando.has(chat.id)) irAlFinal();
  leido(chat);
}

// Vuelve a leer el chat por si otra pestaña lo cambió. Devuelve false si ya no está.
function ponerAlDia(chat) {
  if (!bases.has(chat)) return Promise.resolve(true); // nunca se guardó: es solo de esta pestaña
  return enCola(chat.id, async () => {
    let guardado;
    try {
      guardado = await (await almacen).chats.obtener(chat.id);
    } catch {
      return true; // no se pudo leer: al guardar se compara igual
    }
    if (!guardado) return false;
    const base = bases.get(chat);
    if ((guardado.rev ?? 0) !== (base.rev ?? 0)) {
      bases.set(chat, guardado);
      ponerDeAfuera(chat, base, guardado);
    }
    return true;
  });
}

// El chat se borró en otra pestaña (o desde la lista): se deja de responder y, si se estaba viendo, se va
// al inicio. No se lo vuelve a crear. conTexto: lo que se iba a mandar quedó en la caja.
function seBorro(chat, { conTexto = false } = {}) {
  enCurso.get(chat.id)?.control.abort();
  sinGuardar.delete(chat.id);
  if (vivos.get(chat.id) === chat) vivos.delete(chat.id);
  if (naciente === chat) naciente = null;
  if (!mostrando(chat)) return;
  rescatarEdiciones(chat, { todas: true });
  history.replaceState(null, '', '#/');
  mostrarRuta();
  aviso(t(conTexto ? 'chat.borradoConTexto' : 'chat.borradoAfuera'));
}

const respondeOtra = (id) => [...enOtra.values()].some((ids) => ids.has(id));

// Cuenta a las otras pestañas qué respuestas están llegando acá: allá no se ofrecen como cortadas.
const contarVivo = (chatId, mensajes) => avisarPestanas({ que: 'vivo', id: chatId, de: YO, mensajes });

function repintarLosQueCambian(antes, ahora) {
  for (const m of actual?.mensajes ?? []) if (antes.has(m.id) !== ahora.has(m.id)) repintar(actual, m);
}

async function alAvisarOtraPestana({ detail: { que, id, de, mensajes } }) {
  if (que === 'quien') {
    if (enCurso.has(id)) contarVivo(id, llegando(vivos.get(id)));
    return;
  }
  if (que === 'vivo') {
    const clave = `${de} ${id}`;
    const antes = enOtra.get(clave) ?? new Set();
    const ahora = new Set(Array.isArray(mensajes) ? mensajes : []);
    if (ahora.size) enOtra.set(clave, ahora); else enOtra.delete(clave);
    if (actual?.id === id) repintarLosQueCambian(antes, ahora);
    return;
  }
  if (que === 'plugins') return;
  if (que === 'todo' && enOtra.size) {
    // Una pestaña pudo cerrarse de golpe sin contar que dejó de responder: se vuelve a preguntar.
    const antes = new Set([...enOtra.values()].flatMap((ids) => [...ids]));
    enOtra.clear();
    if (actual) avisarPestanas({ que: 'quien', id: actual.id });
    setTimeout(() => repintarLosQueCambian(antes, new Set([...antes].filter(respondeOtra))), MS_QUIEN);
  }
  for (const chat of [...sinGuardar.values()]) guardar(chat);
  for (const chat of [...vivos.values()]) {
    if (que === 'chats' && id !== chat.id) continue;
    if (!(await ponerAlDia(chat))) seBorro(chat);
  }
}

// ---- cuando no entra en el navegador ----

function noEntro(chat, error) {
  sinGuardar.set(chat.id, chat);
  vivos.set(chat.id, chat);
  if (error?.name !== 'QuotaExceededError') reportError(error);
  if (avisados.has(chat.id)) return; // una vez por chat: no en cada intento
  avisados.add(chat.id);
  $('sin-guardar-texto').textContent = t(error?.name === 'QuotaExceededError' ? 'chat.sinLugar' : 'chat.noGuardado');
  $('sin-guardar').hidden = false;
}

function yaEntro(chat) {
  avisados.delete(chat.id);
  if (!sinGuardar.delete(chat.id) || sinGuardar.size) return;
  $('sin-guardar').hidden = true;
}

// Los chats abiertos, para que una copia lleve también lo que no se pudo guardar.
export const chatsEnMemoria = () => [...vivos.values()].map((chat) => {
  const copia = copiaDe(chat);
  ponerArtefactos(copia);
  return { chat: copia, base: bases.get(chat) ?? null };
});

// Firma de un mensaje: su id y la versión que se ve. Si las firmas de los mensajes de antes
// cambiaron, la conversación es otra rama.
const firmaDe = (m) => `${m.id}:${Number.isInteger(m.version) ? m.version : 0}`;

async function cargarChat(id) {
  if (vivos.has(id)) return vivos.get(id);
  return enCola(id, async () => {
    try {
      const guardado = await (await almacen).chats.obtener(id);
      if (!guardado) return null;
      const chat = structuredClone(guardado);
      bases.set(chat, guardado);
      reparar(chat);
      return chat;
    } catch {
      return null;
    }
  });
}

// Un mensaje guardado con algo que no va (de un archivo importado antes) no puede impedir abrir el chat.
function reparar(chat) {
  chat.mensajes = chat.mensajes.filter((m) => m && typeof m === 'object');
  for (const m of chat.mensajes) {
    if (typeof m.id !== 'string' || !m.id) m.id = nuevoId();
    if (typeof m.texto !== 'string') m.texto = m.texto == null ? '' : String(m.texto);
    limpiarErrores(m);
  }
}

// Para que otros módulos (barra, páginas) cambien un chat sin pisar lo que tiene en memoria:
// cambiarChat(id, (chat) => { chat.titulo = 'Nuevo' }). Si es el que se ve, se repinta el título.
// Devuelve null, y lo avisa, si ese chat ya no está.
export async function cambiarChat(id, cambio) {
  const chat = await cargarChat(id);
  if (chat) await cambio(chat);
  if (!chat || !(await guardar(chat))) {
    aviso(t('chat.borradoAfuera'));
    return null;
  }
  if (chat === actual) pintarTitulo(chat);
  return chat;
}

export const chatActual = () => actual;

// Si el chat que se está creando desde el inicio (el del momento Quantum, que todavía no se ve) es
// este, se deja de esperarlo: cuando su pedido termine no se lo muestra ni se navega a él. Lo usan
// eliminar y archivar antes de detener(id).
export function soltarNaciente(id) {
  if (naciente?.id !== id) return;
  naciente = null;
  actualizarEstadoCaja();
}

// Lee un chat (el que está en memoria, si lo está). Para mirar: los cambios van por cambiarChat().
export const obtenerChat = (id) => cargarChat(id);

// Si el chat tiene una respuesta (o una comparación) en curso: antes de borrarlo, await detener(id).
export const respondiendo = (id) => enCurso.has(id);

// Marca el chat como ocupado en el momento, antes de cualquier await: así un doble clic, un Enter
// o un reintento no arrancan un segundo pedido. Un solo AbortController corta todo el envío (la
// respuesta o las columnas de comparar). envio.fin se cumple cuando se liberó y se guardó lo último.
// Devuelve null si ya estaba ocupado.
function ocupar(chatId) {
  if (enCurso.has(chatId)) return null;
  let soltar;
  const envio = { control: new AbortController(), fin: new Promise((r) => { soltar = r; }) };
  envio.soltar = soltar;
  enCurso.set(chatId, envio);
  actualizarEstadoCaja();
  return envio;
}

// Solo lo libera el envío que lo ocupó. guardado: el guardar() de lo último que llegó, si lo hay.
function liberar(chatId, envio, guardado) {
  if (enCurso.get(chatId) === envio) enCurso.delete(chatId);
  actualizarEstadoCaja();
  Promise.resolve(guardado).then(envio.soltar, envio.soltar).then(() => contarVivo(chatId, []));
}

// Si algo falla entre ocupar() y responder() (pintar, armar la versión), el lugar se libera igual y
// la respuesta queda con error y Reintentar, nunca "escribiendo" para siempre.
function soltarPorError(chat, m, envio, error) {
  reportError(error);
  if (m) {
    delete m.pendiente;
    if (!m.texto) m.error = { tipo: 'proveedor', mensaje: '' };
  }
  liberar(chat.id, envio, guardar(chat));
  try {
    if (mostrando(chat)) pintarHilo(chat);
  } catch (otro) {
    reportError(otro);
  }
}

// Los mensajes que viajan para responder al mensaje i: los de antes que tienen texto, desde el más nuevo
// hasta los topes. El último va siempre entero. recortado: quedaron afuera los más viejos.
function mensajesParaPedir(chat, i) {
  const todos = chat.mensajes.slice(0, i)
    .filter((m) => !m.pendiente && !m.error && m.texto && (m.rol === 'usuario' || m.rol === 'asistente'));
  const ultimo = todos.length - 1;
  let desde = Math.max(0, ultimo);
  let total = todos[ultimo]?.texto.length ?? 0;
  while (desde > 0 && todos.length - desde < MAX_MENSAJES && total + todos[desde - 1].texto.length <= MAX_CARACTERES) {
    desde -= 1;
    total += todos[desde].texto.length;
  }
  const recortado = desde > 0;
  // Cortada, la conversación empieza por un mensaje de la persona, como la corta el Worker.
  while (recortado && desde < ultimo && todos[desde].rol !== 'usuario') desde += 1;
  return { mensajes: todos.slice(desde).map(({ rol, texto }) => ({ rol, texto })), recortado };
}

async function instruccionesDe(chat) {
  if (!chat.proyectoId) return undefined;
  try {
    const proyecto = (await (await almacen).proyectos.listar()).find((p) => p.id === chat.proyectoId);
    return proyecto?.instrucciones?.trim() || undefined;
  } catch {
    return undefined;
  }
}

// ---- lo que se ve ----

const mostrando = (chat) => chat === actual;
const turnoDe = (id) => $('hilo').querySelector(`[data-id="${CSS.escape(id)}"]`);
const chatDeLaCaja = () => actual ?? naciente;

function crearTurno(m) {
  try {
    if (m.archivado) return crearArchivado(m);
    if (m.rol === 'usuario') return ediciones.get(m.id)?.turno ?? crearPropio(m);
    return crearRespuesta(m, {
      comparacion: comparaciones.get(m.id), leyendo: hablando?.mensajeId === m.id, enOtraPestana: respondeOtra(m.id),
    });
  } catch (error) {
    reportError(error); // un mensaje roto no deja afuera al resto del chat
    return crearRoto(m);
  }
}

function marcarUltimo() {
  const respuestas = [...$('hilo').querySelectorAll('.ia-msg')];
  respuestas.forEach((a, k) => a.classList.toggle('ultimo', k === respuestas.length - 1));
}

function pintarTitulo(chat) {
  $('titulo-texto').textContent = chat?.titulo ?? '';
  // Mientras se le cambia el nombre ahí mismo, el campo está en su lugar.
  $('b-titulo').hidden = !chat || Boolean(document.querySelector('.renombrar-titulo'));
}

function pintarAnclado(chat) {
  const barra = $('anclado');
  const m = chat?.anclado ? chat.mensajes.find((x) => x.id === chat.anclado && !x.archivado) : null;
  barra.hidden = !m;
  $('anclado-texto').textContent = m ? textoPlano(m.texto) : '';
}

// El hilo se rearma entero: el foco y lo seleccionado vuelven a la misma edición o al mismo botón.
function pintarHilo(chat) {
  const hilo = $('hilo');
  const foco = hilo.contains(document.activeElement) ? document.activeElement : null;
  const id = foco?.closest('[data-id]')?.dataset.id;
  const seleccion = foco?.tagName === 'TEXTAREA' ? [foco.selectionStart, foco.selectionEnd] : null;
  hilo.replaceChildren(...chat.mensajes.map(crearTurno));
  marcarUltimo();
  pintarAnclado(chat);
  pintarTitulo(chat);
  if (!foco || !id) return;
  if (foco.isConnected) {
    foco.focus({ preventScroll: true });
    if (seleccion) foco.setSelectionRange(...seleccion);
  } else if (foco.dataset.accion) {
    turnoDe(id)?.querySelector(`[data-accion="${CSS.escape(foco.dataset.accion)}"]:not(:disabled)`)?.focus({ preventScroll: true });
  }
}

// Rearma un solo turno (al llegar el modelo, al terminar, al cambiar su estado).
function repintar(chat, m) {
  if (!mostrando(chat)) return;
  const viejo = turnoDe(m.id);
  if (!viejo) return;
  viejo.replaceWith(crearTurno(m));
  marcarUltimo();
}

const cercaDelFinal = () => {
  const charla = $('charla');
  return charla.scrollHeight - charla.scrollTop - charla.clientHeight < CERCA_DEL_FINAL;
};
function irAlFinal() {
  const charla = $('charla');
  charla.scrollTop = charla.scrollHeight;
}

// Dónde está el foco antes de rearmar algo, y si llegó con el teclado.
const focoActual = () => ({ el: document.activeElement, teclado: Boolean(document.activeElement?.matches(':focus-visible')) });

// Si el foco estaba en algo que se fue: con teclado pasa a la caja; tocando, se suelta (en el
// celular, la caja abriría el teclado).
function rescatarFoco({ el, teclado }) {
  if (!el || el.isConnected) return;
  if (teclado) $('texto').focus({ preventScroll: true });
}

function colorDelChat(chat) {
  const ultimo = [...chat.mensajes].reverse().find((m) => m.rol === 'asistente' && m.modelo && !m.archivado);
  return ultimo ? fichaDeModelo(ultimo.modelo).color : null;
}

// El texto en vivo se pinta como mucho una vez por cuadro (y cada MS_ENTRE_PINTADOS).
const porPintar = new Map();
let cuadro = 0;
let ultimoPintado = 0;
function programarPintado(clave, pintar) {
  porPintar.set(clave, pintar);
  if (!cuadro) cuadro = requestAnimationFrame(pintarPendientes);
}
function pintarPendientes(ahora) {
  if (ahora - ultimoPintado < MS_ENTRE_PINTADOS) {
    cuadro = requestAnimationFrame(pintarPendientes);
    return;
  }
  cuadro = 0;
  ultimoPintado = ahora;
  // Al comparar, la vista queda en el comienzo de las columnas: no se va atrás de lo que llega.
  const seguir = cercaDelFinal() && !comparando.has(actual?.id);
  const tareas = [...porPintar.values()];
  porPintar.clear();
  for (const pintar of tareas) pintar();
  if (seguir) irAlFinal();
  alinearComparacion();
}

function anunciar(texto) {
  $('anuncio').textContent = texto;
}

// ---- la caja ----

function actualizarEstadoCaja() {
  const chat = chatDeLaCaja();
  const enviando = Boolean(chat && enCurso.has(chat.id));
  const mandar = $('mandar');
  if (estado.enviando !== enviando || !mandar.firstElementChild) {
    mandar.replaceChildren();
    mandar.insertAdjacentHTML('beforeend', icono(enviando ? 'parar' : 'subir'));
  }
  estado.enviando = enviando;
  mandar.setAttribute('aria-label', t(enviando ? 'caja.detener' : 'caja.mandar'));
  $('caja').classList.toggle('pensando', enviando);
  $('modelo').querySelector('.q')?.classList.toggle('gira', enviando);
  actualizarCaja();
}

function vaciarCaja() {
  $('texto').value = '';
  actualizarCaja();
}

// Pone un texto en la caja sin borrar lo que se estaba escribiendo.
function sumarALaCaja(texto) {
  const caja = $('texto');
  caja.value = caja.value.trim() ? `${caja.value.trimEnd()}\n\n${texto}` : texto;
  actualizarCaja();
}

// ---- mandar y recibir ----

export async function enviar(texto) {
  const limpio = String(texto).trim();
  if (!limpio || (chatDeLaCaja() && enCurso.has(chatDeLaCaja().id))) return;
  const desdeInicio = !actual;
  const chat = actual ?? crearChat(limpio);
  // El chat nuevo es "naciente" hasta que se ve: la caja ya lo trata como suyo (Detener, sin otro Enter).
  if (desdeInicio) naciente = chat;
  const envio = ocupar(chat.id);
  if (!envio) return;
  let respuesta = null;
  let entregado = false; // ya está en manos de responder(), que lo libera
  try {
    vivos.set(chat.id, chat);
    vaciarCaja();
    // Otra pestaña pudo sumar mensajes, o borrar el chat: se manda con lo que hay ahora.
    if (!desdeInicio && !(await ponerAlDia(chat))) {
      sumarALaCaja(limpio);
      seBorro(chat, { conTexto: true });
      return;
    }
    const modelo = estado.modelo || 'auto';
    chat.modelo = modelo;
    const ahora = Date.now();
    respuesta = { id: nuevoId(), rol: 'asistente', texto: '', fecha: ahora, pedido: modelo, pendiente: true };
    chat.mensajes.push({ id: nuevoId(), rol: 'usuario', texto: limpio, fecha: ahora }, respuesta);
    guardar(chat, { tocar: true });

    // El momento Quantum: el primer mensaje desde el inicio, en Auto y con movimiento.
    const momento = desdeInicio && modelo === 'auto' && Boolean(estado.atomo) && !movimientoReducido();
    if (desdeInicio && !momento) {
      await mostrarChatNuevo(chat);
    } else if (mostrando(chat)) {
      const turnos = chat.mensajes.slice(-2).map(crearTurno);
      for (const turno of turnos) turno.classList.add('entra');
      $('hilo').append(...turnos);
      marcarUltimo();
      irAlFinal();
    }
    entregado = true;
    await responder(chat, respuesta, envio, {
      modelo, origen: modelo === 'auto' ? 'auto' : 'manual', momento,
      alMostrar: momento ? () => (naciente === chat ? mostrarChatNuevo(chat) : null) : null,
    });
  } catch (error) {
    if (entregado) reportError(error); else soltarPorError(chat, respuesta, envio, error);
  } finally {
    if (!entregado && enCurso.get(chat.id) === envio) liberar(chat.id, envio);
  }
}

// Pasa del inicio al chat nuevo: la caja baja con una View Transition y aparece la conversación.
async function mostrarChatNuevo(chat) {
  naciente = null;
  actual = chat;
  vivos.set(chat.id, chat);
  const conFoco = $('caja').contains(document.activeElement);
  history.pushState(null, '', `#/chat/${encodeURIComponent(chat.id)}`);
  await conTransicion(() => {
    mostrarRuta();
    pintarHilo(chat);
  });
  if (conFoco) $('texto').focus({ preventScroll: true });
  actualizarEstadoCaja();
}

// El rayo: del electrón que eligió Auto hasta el punto del chip.
async function lanzarRayo(origen, m, color) {
  const punto = turnoDe(m.id)?.querySelector('.chip .punto');
  if (!punto || movimientoReducido()) return;
  const d = punto.getBoundingClientRect();
  const dx = d.left + d.width / 2 - origen.x;
  const dy = d.top + d.height / 2 - origen.y;
  const giro = `rotate(${Math.atan2(dy, dx)}rad)`;
  const crear = (clase) => {
    const span = document.createElement('span');
    span.className = clase;
    span.setAttribute('aria-hidden', 'true');
    span.style.setProperty('--x', `${origen.x}px`);
    span.style.setProperty('--y', `${origen.y}px`);
    span.style.setProperty('--c', `var(${color})`);
    return span;
  };
  const rayo = crear('rayo');
  rayo.style.setProperty('--largo', `${Math.hypot(dx, dy)}px`);
  const viaja = crear('viaja');
  punto.classList.add('llegando');
  document.body.append(rayo, viaja);
  const curva = 'cubic-bezier(.16,1,.3,1)';
  await Promise.all([
    rayo.animate([
      { transform: `${giro} scaleX(0)`, opacity: 1 },
      { transform: `${giro} scaleX(1)`, opacity: 1, offset: 0.6 },
      { transform: `${giro} scaleX(1)`, opacity: 0 },
    ], { duration: 560, easing: curva }).finished,
    viaja.animate([
      { transform: 'translate(-50%,-50%) scale(1.4)' },
      { transform: `translate(calc(${dx}px - 50%),calc(${dy}px - 50%)) scale(1)` },
    ], { duration: 440, easing: curva }).finished,
  ]).catch(() => {});
  rayo.remove();
  viaja.remove();
  punto.classList.remove('llegando');
}

// Pide la respuesta del mensaje m (que ya está en el chat, pendiente) y la recibe en vivo.
// envio: el de ocupar(chat.id); terminar() lo libera.
async function responder(chat, m, envio, opciones) {
  let terminado = false;
  const fin = () => {
    if (terminado) return;
    terminado = true;
    terminar(chat, m, envio);
  };
  try {
    await recibir(chat, m, envio, opciones, fin);
  } catch (error) {
    // Algo falló a mitad de camino (pintar, el átomo): lo recibido queda y el lugar se libera.
    reportError(error);
    if (m.pendiente) {
      delete m.pendiente;
      if (m.texto) m.cortado = true; else m.error = { tipo: 'proveedor', mensaje: '' };
    }
  } finally {
    fin();
  }
}

async function recibir(chat, m, envio, { modelo, origen, momento = false, alMostrar = null }, fin) {
  const { control } = envio;
  anunciar('');
  contarVivo(chat.id, [m.id]);
  const inicio = performance.now();
  const { mensajes, recortado } = mensajesParaPedir(chat, chat.mensajes.indexOf(m));
  const pedido = {
    modelo, mensajes, instrucciones: await instruccionesDe(chat),
    plugins: await pluginsParaPedir({ signal: control.signal }), signal: control.signal,
  };
  if (momento) estado.atomo.modo('eligiendo');
  let r = null;
  try {
    r = await api.chat(pedido);
  } catch {
    r = null; // sin red o detenido antes de que llegue nada
  }

  if (!r?.ok) {
    if (momento) estado.atomo.modo('reposo');
    if (control.signal.aborted) Object.assign(m, { cortado: true, detenido: true });
    else m.error = r ? await leerError(r) : { tipo: 'red', mensaje: '' };
    delete m.pendiente;
    await alMostrar?.();
    fin();
    return;
  }

  const datos = datosDeRespuesta(r);
  m.modelo = datos.modelo || (modelo !== 'auto' ? modelo : '');
  m.motivo = origen === 'reintento' ? t('chat.motivoReintento') : datos.motivo;
  if (datos.intencion) m.intencion = datos.intencion;
  if (!datos.casa) m.casa = false;
  if (datos.donde) m.donde = datos.donde;
  if (datos.recortado || recortado) m.recortado = true;
  if (datos.propiaFallo) m.propiaFallo = datos.propiaFallo;
  m.origen = origen;
  const ficha = fichaDeModelo(m.modelo);

  // Momento Quantum: el átomo colapsa en la IA que eligió el Worker y de ahí sale el rayo. Si el
  // chat dejó de nacer (se fue del inicio, se borró), el átomo solo vuelve a reposo.
  let desde = null;
  if (momento) {
    const k = naciente === chat ? estado.ias.findIndex((ia) => ia.id === m.modelo) : -1;
    if (k >= 0) {
      await estado.atomo.colapsar(k);
      desde = estado.atomo.puntoEnPantalla(k);
    }
    estado.atomo.modo('reposo');
  }
  await alMostrar?.();
  repintar(chat, m);
  if (mostrando(chat)) {
    ambiente(ficha.color);
    if (desde) await lanzarRayo(desde, m, ficha.color);
  }

  try {
    for await (const ev of leerEventos(r.body)) {
      if (ev.tipo === 'texto') m.texto += ev.texto;
      else if (ev.tipo === 'razonamiento') m.razonamiento = (m.razonamiento || '') + ev.texto;
      else if (ev.cortado) m.cortado = true;
      if (ev.tipo !== 'fin') {
        programarPintado(m.id, () => {
          const turno = m.pendiente && mostrando(chat) ? turnoDe(m.id) : null;
          if (turno) pintarVivo(turno, m);
        });
      }
    }
  } catch {
    m.cortado = true; // se cortó la red o la persona tocó Detener
  }
  if (control.signal.aborted) Object.assign(m, { cortado: true, detenido: true });
  // Terminó bien pero sin texto (por ejemplo, gastó todo pensando o el proveedor lo bloqueó):
  // es un error con Reintentar y Probar con otro, nunca una burbuja vacía. Lo que pensó queda.
  else if (!m.texto) m.error = { tipo: m.cortado ? 'red' : 'vacia', mensaje: '' };
  m.ms = Math.round(performance.now() - inicio);
  delete m.pendiente;
  fin();
}

function terminar(chat, m, envio) {
  porPintar.delete(m.id);
  // Una respuesta que llega a un chat que no se está viendo lo deja con el punto de "no leído". Una
  // que la persona detuvo (también al archivar o borrar ese chat) no.
  if (!mostrando(chat) && !m.detenido) chat.noLeido = true;
  const guardado = guardar(chat, { tocar: true });
  liberar(chat.id, envio, guardado);
  if (mostrando(chat)) {
    const seguir = cercaDelFinal();
    repintar(chat, m);
    if (seguir) irAlFinal();
    if (m.texto && !m.error) {
      const texto = textoPlano(m.texto);
      anunciar(t('chat.anuncio', fichaDeModelo(m.modelo).nombre,
        texto.length > LARGO_ANUNCIO ? `${texto.slice(0, LARGO_ANUNCIO)}…` : texto));
    }
  } else {
    guardado.then(() => soltar(chat));
  }
  window.dispatchEvent(new CustomEvent('quantum:respuesta', { detail: { chatId: chat.id, mensajeId: m.id } }));
}

// Corta la respuesta (o la comparación) en curso del chat. La promesa se cumple cuando quedó
// liberado y guardado lo que llegó: recién ahí se lo puede borrar sin que vuelva.
export function detener(chatId = chatDeLaCaja()?.id) {
  const envio = enCurso.get(chatId);
  if (!envio) return Promise.resolve();
  envio.control.abort();
  return envio.fin;
}

// Corta todo lo que está respondiendo (en cualquier chat) y deja de esperar el chat que nace en el
// inicio. Se cumple cuando todo quedó guardado: recién ahí se puede borrar todo sin que vuelva nada.
export async function detenerTodo() {
  naciente = null;
  callarVoz();
  await Promise.all([...enCurso.keys()].map((id) => detener(id)));
  actualizarEstadoCaja();
}

// Vuelve a pedir la respuesta m: si no tenía texto (error, vacía) se reemplaza; si tenía, suma una versión.
async function regenerar(chat, m, { modelo, origen }) {
  if (!chat.mensajes.includes(m)) return;
  const envio = ocupar(chat.id);
  if (!envio) return;
  let entregado = false;
  try {
    if (!(await ponerAlDia(chat))) {
      seBorro(chat);
      return;
    }
    const i = chat.mensajes.indexOf(m);
    if (i < 0) { // otra pestaña lo borró o pasó a otra versión
      aviso(t('chat.yaCambio'));
      return;
    }
    if (hablando?.mensajeId === m.id) callarVoz();
    comparaciones.delete(m.id);
    const campos = { texto: '', fecha: Date.now(), pedido: modelo };
    if (m.texto) {
      nuevaVersion(chat, i, campos);
    } else {
      ponerVersion(m, campos);
      if (Array.isArray(m.versiones)) m.versiones[m.version] = versionDe(m);
    }
    callarSiSeFue(chat);
    m.pendiente = true;
    const antes = focoActual();
    pintarHilo(chat);
    rescatarFoco(antes);
    irAlFinal();
    entregado = true;
    await responder(chat, m, envio, { modelo, origen });
  } catch (error) {
    if (entregado) reportError(error); else soltarPorError(chat, m, envio, error);
  } finally {
    if (!entregado && enCurso.get(chat.id) === envio) liberar(chat.id, envio);
  }
}

// Reintentar vuelve a pedir la misma IA. Si es una gratis que ya no está, prueba con Auto y lo avisa.
function reintentar(chat, m) {
  const modelo = m.pedido || chat.modelo || 'auto';
  if (esRetirada(modelo)) {
    aviso(t('selector.yaNoEsta'));
    regenerar(chat, m, { modelo: 'auto', origen: 'auto' });
    return;
  }
  regenerar(chat, m, { modelo, origen: m.origen || 'auto' });
}

// ---- comparar ----

// Dos IAs más para comparar: de la cadena de Auto de esa intención, sin la que respondió; si faltan,
// de las otras cadenas. null: no queda cupo.
async function modelosParaComparar(m) {
  const cadenas = estado.cadenas ?? {};
  const intencion = m.intencion || Object.keys(cadenas).find((k) => cadenas[k].includes(m.modelo)) || 'charla';
  const orden = [...(cadenas[intencion] ?? []), ...Object.values(cadenas).flat(), ...estado.modelos.map((x) => x.id)];
  let cupo = null;
  try { cupo = await api.cupo(); } catch { /* sin datos del cupo: el Worker igual lo controla */ }
  const libres = cupo ? Math.max(0, cupo.mensaje.limite - cupo.mensaje.usados) : 2;
  if (libres === 0) return null;
  const elegidos = [];
  for (const id of orden) {
    if (elegidos.length >= Math.min(2, libres)) break;
    if (id === m.modelo || elegidos.includes(id) || !estado.modelos.some((x) => x.id === id)) continue;
    elegidos.push(id);
  }
  return elegidos;
}

async function pedirColumna(chat, m, col, { mensajes, instrucciones, plugins, signal }) {
  const inicio = performance.now();
  const pintar = () => {
    if (mostrando(chat)) pintarColumna(turnoDe(m.id), col);
  };
  try {
    const r = await api.chat({ modelo: col.modelo, mensajes, instrucciones, plugins, signal });
    if (!r.ok) {
      col.error = await leerError(r);
      return;
    }
    const datos = datosDeRespuesta(r);
    col.modelo = datos.modelo || col.modelo;
    if (!datos.casa) col.casa = false;
    if (datos.donde) col.donde = datos.donde;
    if (datos.propiaFallo) col.propiaFallo = datos.propiaFallo;
    for await (const ev of leerEventos(r.body)) {
      if (ev.tipo === 'texto') col.texto += ev.texto;
      else if (ev.tipo === 'razonamiento') col.razonamiento = (col.razonamiento || '') + ev.texto;
      else if (ev.cortado) col.cortado = true;
      if (ev.tipo !== 'fin') programarPintado(col.id, () => { if (col.pendiente) pintar(); });
    }
    if (!col.texto && !col.error) col.error = { tipo: col.cortado ? 'red' : 'vacia', mensaje: '' };
  } catch {
    col.cortado = true;
    if (signal.aborted) col.detenido = true;
    else if (!col.texto) col.error = { tipo: 'red', mensaje: '' };
  } finally {
    col.ms = Math.round(performance.now() - inicio);
    delete col.pendiente;
    porPintar.delete(col.id);
    pintar();
    alinearComparacion();
  }
}

const irAComparacion = (id) => turnoDe(id)?.querySelector('.comparar')?.scrollIntoView({ block: 'start' });

// Las columnas nacen vacías abajo de todo: a medida que crecen, su comienzo sube hasta quedar arriba.
function alinearComparacion() {
  if (alineando) irAComparacion(alineando);
}

// Compara la respuesta m con otras dos. Si ya se comparó, vuelve a pedir solo las columnas que quedaron
// sin texto (fallaron o se detuvieron); si están todas, lleva a ellas.
async function comparar(chat, m) {
  if (!m.texto) return;
  const previa = comparaciones.get(m.id);
  const vacias = previa?.columnas.filter((col) => !col.pendiente && !col.texto) ?? [];
  if (previa && !vacias.length) {
    irAComparacion(m.id);
    return;
  }
  const envio = ocupar(chat.id); // antes de esperar /api/cupo: un doble clic no compara dos veces
  if (!envio) return;
  const { signal } = envio.control;
  try {
    const modelos = await modelosParaComparar(m);
    if (signal.aborted) return;
    if (modelos === null) {
      aviso(t('comparar.sinCupo'));
      return;
    }
    if (!modelos.length) {
      aviso(t('comparar.sinOtras'));
      return;
    }
    const i = chat.mensajes.indexOf(m);
    const { mensajes } = mensajesParaPedir(chat, i);
    const instrucciones = await instruccionesDe(chat);
    const plugins = await pluginsParaPedir({ signal });
    if (signal.aborted) return;
    const nueva = (modelo) => ({ id: nuevoId(), modelo, texto: '', pendiente: true });
    const columnas = previa
      ? previa.columnas.map((col) => (vacias.includes(col) ? nueva(col.modelo) : col))
      : modelos.map(nueva);
    comparaciones.set(m.id, { columnas });
    comparando.add(chat.id);
    repintar(chat, m);
    if (mostrando(chat)) {
      alineando = m.id;
      alinearComparacion();
    }
    await Promise.all(columnas.filter((col) => col.pendiente)
      .map((col) => pedirColumna(chat, m, col, { mensajes, instrucciones, plugins, signal })));
  } finally {
    comparando.delete(chat.id);
    alineando = null;
    liberar(chat.id, envio);
    soltar(chat);
  }
}

// "Quedarme con esta": la columna pasa a ser una versión nueva de la respuesta.
function quedarme(chat, m, colId) {
  const col = comparaciones.get(m.id)?.columnas.find((c) => c.id === colId);
  if (!col || enCurso.has(chat.id)) return;
  const i = chat.mensajes.indexOf(m);
  comparaciones.delete(m.id);
  const campos = {
    texto: col.texto, modelo: col.modelo, motivo: t('chat.motivoComparar'), origen: 'comparar', pedido: col.modelo,
    fecha: Date.now(), ms: col.ms,
  };
  if (col.razonamiento) campos.razonamiento = col.razonamiento;
  if (col.casa === false) campos.casa = false;
  if (col.donde) campos.donde = col.donde;
  if (col.propiaFallo) campos.propiaFallo = col.propiaFallo;
  if (col.cortado) campos.cortado = true;
  nuevaVersion(chat, i, campos);
  callarSiSeFue(chat);
  guardar(chat, { tocar: true });
  const antes = focoActual();
  pintarHilo(chat);
  if (antes.teclado) turnoDe(m.id)?.querySelector('[data-accion="comparar"]')?.focus({ preventScroll: true });
  const ficha = fichaDeModelo(col.modelo);
  ambiente(ficha.color);
  aviso(t('chat.quedaste', ficha.nombre));
}

// ---- acciones por mensaje ----

async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    aviso(t('chat.copiado'));
  } catch {
    aviso(t('chat.noCopiado'));
  }
}

function marcarVoz(presionado) {
  const b = hablando && turnoDe(hablando.mensajeId)?.querySelector('[data-accion="voz"]');
  b?.setAttribute('aria-pressed', String(presionado));
}

function callarVoz() {
  if (!hablando) return;
  marcarVoz(false);
  hablando = null;
  try { window.speechSynthesis?.cancel(); } catch { /* sin voz */ }
}

// Si lo que se está leyendo dejó de verse (otra versión, una edición que cortó lo que seguía), se calla.
function callarSiSeFue(chat) {
  if (!hablando) return;
  const sigue = chat.mensajes.some((x) => x.id === hablando.mensajeId && !x.archivado);
  if (!sigue) callarVoz();
}

function leerEnVoz(m) {
  const voz = window.speechSynthesis;
  if (!voz || typeof SpeechSynthesisUtterance === 'undefined') {
    aviso(t('chat.sinVoz'));
    return;
  }
  const eraEste = hablando?.mensajeId === m.id;
  callarVoz();
  if (eraEste) return;
  const dicho = new SpeechSynthesisUtterance(textoPlano(m.texto));
  // La voz de Configuración, si sigue en este navegador; si no, la que elija el navegador en español.
  const elegida = vozParaLeer();
  if (elegida) {
    dicho.voice = elegida;
    dicho.lang = elegida.lang;
  } else {
    dicho.lang = 'es-AR';
  }
  dicho.onend = () => { if (hablando?.dicho === dicho) callarVoz(); };
  dicho.onerror = dicho.onend;
  hablando = { mensajeId: m.id, dicho };
  try {
    voz.speak(dicho);
    marcarVoz(true);
  } catch {
    hablando = null;
    aviso(t('chat.sinVoz'));
  }
}

function valorar(chat, m, valor) {
  const nuevo = m.valoracion === valor ? null : valor;
  if (nuevo) m.valoracion = nuevo; else delete m.valoracion;
  const turno = turnoDe(m.id);
  for (const v of ['bien', 'mal']) turno?.querySelector(`[data-accion="${v}"]`)?.setAttribute('aria-pressed', String(nuevo === v));
  guardar(chat);
  if (!nuevo) return;
  const ev = new CustomEvent('quantum:valoracion', { detail: { chatId: chat.id, mensajeId: m.id, valor: nuevo }, cancelable: true });
  // "No me gusta" abre la caja de comentarios (dialogos.js), que agradece al mandar.
  if (window.dispatchEvent(ev)) aviso(t('chat.gracias'));
}

async function menuReintentar(boton, chat, m) {
  const items = [
    { titulo: t('mensaje.reintentarTitulo') },
    { accion: 'auto', texto: t('caja.auto'), detalle: t('mensaje.autoDetalle'), q: true },
    ...estado.ias.map((ia) => ({ accion: ia.id, texto: ia.nombre, color: ia.color })),
  ];
  const elegido = await abrirMenu(boton, items, { ancho: 270, etiqueta: t('mensaje.reintentarCon') });
  if (elegido) regenerar(chat, m, { modelo: elegido, origen: elegido === 'auto' ? 'auto' : 'reintento' });
}

async function menuMas(boton, chat, m) {
  const anclado = chat.anclado === m.id;
  const elegido = await abrirMenu(boton, [
    { accion: anclado ? 'desanclar' : 'anclar', texto: t(anclado ? 'mensaje.desanclar' : 'mensaje.anclar'), icono: 'anclar' },
    { accion: 'ramificar', texto: t('mensaje.ramificar'), icono: 'rama' },
    { separador: true },
    { accion: 'archivar', texto: t('mensaje.archivar'), icono: 'archivar' },
    { accion: 'eliminar', texto: t('mensaje.eliminar'), icono: 'eliminar', peligro: true },
  ], { ancho: 260, etiqueta: t('mensaje.mas') });
  if (elegido === 'anclar' || elegido === 'desanclar') anclar(chat, elegido === 'anclar' ? m.id : null);
  else if (elegido === 'ramificar') ramificar(chat, m);
  else if (elegido === 'archivar') archivar(chat, m, true);
  else if (elegido === 'eliminar') eliminar(chat, m);
}

function anclar(chat, id) {
  const antes = focoActual();
  chat.anclado = id;
  guardar(chat);
  pintarAnclado(chat);
  // Si el foco estaba en la barra que se fue: con teclado, a la caja; tocando, se suelta.
  if (id || !$('anclado').contains(antes.el)) return;
  if (antes.teclado) $('texto').focus({ preventScroll: true });
  else antes.el.blur();
}

function archivar(chat, m, si) {
  const antes = focoActual();
  if (si && hablando?.mensajeId === m.id) callarVoz();
  if (si) m.archivado = true; else delete m.archivado;
  guardar(chat);
  pintarHilo(chat);
  if (!si) turnoDe(m.id)?.querySelector('[data-accion="copiar"]')?.focus({ preventScroll: true });
  else rescatarFoco(antes);
}

async function eliminar(chat, m) {
  const turno = turnoDe(m.id);
  const antes = focoActual();
  if (turno && !movimientoReducido()) {
    await turno.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px)' }],
      { duration: 220, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }).finished.catch(() => {});
  }
  const k = chat.mensajes.indexOf(m);
  if (k < 0) return;
  if (hablando?.mensajeId === m.id) callarVoz();
  // Lo que había antes, con la versión que se veía de cada mensaje: Deshacer lo devuelve solo a esa rama.
  const firma = chat.mensajes.slice(0, k).map(firmaDe);
  chat.mensajes.splice(k, 1);
  const eraAnclado = chat.anclado === m.id;
  if (eraAnclado) chat.anclado = null;
  comparaciones.delete(m.id);
  guardar(chat);
  if (mostrando(chat)) pintarHilo(chat);
  rescatarFoco(antes);
  aviso(t('chat.eliminado'), { deshacer: () => restaurar(chat.id, m, { firma, eraAnclado }) });
}

// Deshacer un borrado. El chat puede haberse vuelto a cargar desde que se borró (se fue y volvió):
// se busca el de ahora por su id y el mensaje vuelve después del que tenía antes, si lo que había
// antes sigue igual. Si se cambió de versión un mensaje de antes (otra rama) o ese lugar ya no
// está, no se lo mete en cualquier lado: se avisa que no se pudo.
async function restaurar(chatId, m, { firma, eraAnclado }) {
  let pudo = false;
  const chat = await cambiarChat(chatId, (vivo) => {
    if (vivo.mensajes.some((x) => x.id === m.id)) {
      pudo = true;
      return;
    }
    const lugar = firma.length;
    const antes = vivo.mensajes.slice(0, lugar).map(firmaDe);
    if (antes.length !== lugar || antes.some((f, i) => f !== firma[i])) return;
    vivo.mensajes.splice(lugar, 0, m);
    if (eraAnclado && !vivo.anclado) vivo.anclado = m.id;
    pudo = true;
  });
  if (!pudo || !chat) {
    aviso(t('chat.noDeshacer'));
    return;
  }
  if (mostrando(chat)) pintarHilo(chat);
}

function ramificar(chat, m) {
  const i = chat.mensajes.indexOf(m);
  const rama = {
    // "Rama: <título>": recortado al largo que guarda la app (una rama de una rama sigue sumando).
    ...crearChat(''), titulo: acortar(t('chat.tituloRama', chat.titulo)), proyectoId: chat.proyectoId ?? null, modelo: chat.modelo,
    mensajes: structuredClone(chat.mensajes.slice(0, i + 1).map(paraGuardar)).map((x) => ({ ...x, id: nuevoId() })),
  };
  vivos.set(rama.id, rama);
  guardar(rama, { tocar: true });
  location.hash = `#/chat/${encodeURIComponent(rama.id)}`;
  aviso(t('chat.ramificado'));
}

// El editor vive en ediciones mientras esté abierto: repintar el hilo, mandar otro mensaje o ir y volver
// del chat no lo cierran. Se cierra solo con Cancelar, Escape o "Guardar y responder".
function editar(chat, m, turno) {
  const burbuja = turno.querySelector('.burbuja');
  if (!burbuja) return;
  const editor = crearEditor(m.texto);
  const area = editor.querySelector('textarea');
  const { id } = m;
  ediciones.set(id, { chatId: chat.id, turno, area, original: m.texto });
  turno.classList.add('editando');
  burbuja.replaceWith(editor);
  const crecer = () => {
    area.style.height = 'auto';
    area.style.height = `${Math.min(area.scrollHeight, 240)}px`;
  };
  crecer();
  area.focus();
  area.setSelectionRange(area.value.length, area.value.length);
  area.addEventListener('input', crecer);
  area.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      cerrarEdicion(id);
    } else if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      guardarEdicion(id);
    }
  });
  editor.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-accion]');
    if (!b) return;
    ev.stopPropagation();
    if (b.dataset.accion === 'guardar-edicion') guardarEdicion(id); else cerrarEdicion(id);
  });
}

function cerrarEdicion(id) {
  const { turno } = ediciones.get(id) ?? {};
  ediciones.delete(id);
  const m = actual?.mensajes.find((x) => x.id === id);
  if (!m || !turno?.isConnected) return;
  turno.replaceWith(crearTurno(m));
  turnoDe(id)?.querySelector('[data-accion="editar"]')?.focus({ preventScroll: true });
}

async function guardarEdicion(id) {
  const chat = actual;
  const m = chat?.mensajes.find((x) => x.id === id);
  const edicion = ediciones.get(id);
  if (!m || !edicion) return;
  const limpio = edicion.area.value.trim();
  if (!limpio || limpio === m.texto) {
    cerrarEdicion(id);
    return;
  }
  const envio = ocupar(chat.id);
  if (!envio) { // hay una respuesta llegando: la edición espera, abierta
    aviso(t('mensaje.esperaParaGuardar'));
    return;
  }
  let respuesta = null;
  let entregado = false;
  try {
    if (!(await ponerAlDia(chat))) {
      seBorro(chat);
      return;
    }
    const i = chat.mensajes.indexOf(m);
    if (i < 0) return; // cambió en otra pestaña: rescatarEdiciones() ya puso el texto en la caja
    const antes = focoActual();
    ediciones.delete(id);
    nuevaVersion(chat, i, { texto: limpio, fecha: Date.now() });
    callarSiSeFue(chat);
    const modelo = estado.modelo || 'auto';
    respuesta = { id: nuevoId(), rol: 'asistente', texto: '', fecha: Date.now(), pedido: modelo, pendiente: true };
    chat.mensajes.push(respuesta);
    guardar(chat, { tocar: true });
    if (mostrando(chat)) {
      pintarHilo(chat);
      irAlFinal();
      rescatarFoco(antes); // con Enter en el editor, a la caja; tocando "Guardar y responder", se suelta
    }
    entregado = true;
    await responder(chat, respuesta, envio, { modelo, origen: modelo === 'auto' ? 'auto' : 'manual' });
  } catch (error) {
    if (entregado) reportError(error); else soltarPorError(chat, respuesta, envio, error);
  } finally {
    if (!entregado && enCurso.get(chat.id) === envio) liberar(chat.id, envio);
  }
}

// Si el mensaje que se estaba editando ya no se ve porque otra pestaña lo borró o cambió de rama, lo
// escrito pasa a la caja. todas: el chat entero se fue.
function rescatarEdiciones(chat, { todas = false } = {}) {
  let rescatadas = 0;
  for (const [id, { chatId, area, original }] of [...ediciones]) {
    if (chatId !== chat.id || (!todas && chat.mensajes.some((m) => m.id === id))) continue;
    ediciones.delete(id);
    if (!area.value.trim() || area.value === original) continue;
    sumarALaCaja(area.value);
    rescatadas += 1;
  }
  if (rescatadas && !todas) aviso(t('mensaje.edicionALaCaja'));
}

function irAVersion(chat, m, accion) {
  const i = chat.mensajes.indexOf(m);
  if (!cambiarVersion(chat, i, m.version + (accion === 'anterior' ? -1 : 1))) return;
  if (hablando?.mensajeId === m.id) callarVoz();
  callarSiSeFue(chat);
  comparaciones.delete(m.id);
  guardar(chat);
  pintarHilo(chat);
  ambiente(colorDelChat(chat));
  const turno = turnoDe(m.id);
  const destino = turno?.querySelector(`[data-accion="${accion}"]:not(:disabled)`)
    ?? turno?.querySelector('.ramas button:not(:disabled)');
  destino?.focus({ preventScroll: true });
}

function abrirClaves(proveedor) {
  window.dispatchEvent(new CustomEvent('quantum:abrir-claves', { detail: { proveedor } }));
}

function abrirArtefacto(m, tarjeta) {
  const artefacto = artefactosDe(m).find((a) => a.id === tarjeta.dataset.artefacto);
  if (artefacto) abrirPanel(artefacto, { origen: tarjeta, nombreIA: fichaDeModelo(m.modelo).nombre });
}

// Acciones que cambian la conversación: esperan a que no haya una respuesta en curso.
const NECESITAN_CALMA = new Set([
  'reintentar', 'otro', 'reintentar-con', 'comparar', 'mas', 'editar', 'anterior', 'siguiente', 'quedarme',
  'reintentar-columna',
]);

function alTocarHilo(ev) {
  const b = ev.target.closest('[data-accion]');
  const chat = actual;
  if (!b || !chat) return;
  const turno = b.closest('[data-id]');
  const m = chat.mensajes.find((x) => x.id === turno?.dataset.id);
  if (!m) return;
  const accion = b.dataset.accion;
  if (NECESITAN_CALMA.has(accion) && enCurso.has(chat.id)) return;
  switch (accion) {
    case 'porque': abrirInfo(b, contenidoPorque(m), { etiqueta: t('porque.etiqueta'), ancho: 330 }); break;
    case 'copiar': copiar(m.texto); break;
    case 'voz': leerEnVoz(m); break;
    case 'bien': case 'mal': valorar(chat, m, accion); break;
    case 'reintentar-con': case 'otro': menuReintentar(b, chat, m); break;
    case 'reintentar': reintentar(chat, m); break;
    case 'comparar': comparar(chat, m); break;
    case 'reintentar-columna': comparar(chat, m); break;
    case 'quedarme': quedarme(chat, m, b.dataset.col); break;
    case 'mas': menuMas(b, chat, m); break;
    case 'editar': editar(chat, m, turno); break;
    case 'anterior': case 'siguiente': irAVersion(chat, m, accion); break;
    case 'mostrar': archivar(chat, m, false); break;
    case 'claves': abrirClaves(b.dataset.proveedor || null); break;
    case 'elegir': window.dispatchEvent(new CustomEvent('quantum:elegir-modelo')); break;
    case 'artefacto': abrirArtefacto(m, b); break;
    default: break;
  }
}

// ---- rutas ----

// Verlo es leerlo.
function leido(chat) {
  if (!chat.noLeido || document.visibilityState !== 'visible') return;
  chat.noLeido = false;
  guardar(chat);
}

function mostrarChat(chat) {
  actual = chat;
  vivos.set(chat.id, chat);
  leido(chat);
  avisarPestanas({ que: 'quien', id: chat.id });
  // La IA elegida es de cada chat: el selector muestra la de este (o Auto, con un aviso, si ya no anda).
  ponerModeloDelChat(chat.modelo || 'auto');
  pintarHilo(chat);
  ambiente(colorDelChat(chat));
  actualizarEstadoCaja();
  irAlFinal();
}

function dejarChat() {
  const chat = actual;
  actual = null;
  if (chat) soltar(chat);
}

async function alCambiarRuta({ detail: ruta }) {
  if (ruta.nombre === 'chat' && actual?.id === ruta.id) return; // ya se ve (lo abrió esta misma pestaña)
  callarVoz();
  cerrarPanel({ devolverFoco: false });
  dejarChat();
  naciente = null;
  $('hilo').replaceChildren();
  pintarAnclado(null);
  pintarTitulo(null);
  actualizarEstadoCaja();
  // El inicio es un chat nuevo: empieza en Auto (lo que se elija ahí viaja con el chat que se cree).
  if (ruta.nombre === 'inicio') ponerModelo('auto', { avisar: false, animar: false });
  if (ruta.nombre !== 'chat') return;
  const chat = await cargarChat(ruta.id);
  if (estado.ruta !== ruta) return; // hubo otra navegación mientras se cargaba
  if (!chat) {
    history.replaceState(null, '', '#/');
    mostrarRuta();
    aviso(t('chat.noEncontrado'));
    return;
  }
  mostrarChat(chat);
}

// ---- arranque ----

export function iniciarConversacion() {
  almacen = almacenDeLaApp();
  const caja = $('caja');
  const texto = $('texto');
  caja.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const chat = chatDeLaCaja();
    if (chat && enCurso.has(chat.id)) {
      detener(chat.id);
      return;
    }
    enviar(texto.value);
  });
  texto.addEventListener('keydown', (ev) => {
    // Enter manda; Shift+Enter hace un salto de línea; mientras se compone (IME), nada. Con "Mandar
    // con Enter" apagado (Configuración), Enter hace un salto de línea; Ctrl o ⌘ + Enter manda siempre.
    if (ev.key !== 'Enter' || ev.isComposing || ev.keyCode === 229) return;
    const conModificador = ev.ctrlKey || ev.metaKey;
    if (!conModificador && (ev.shiftKey || !mandarConEnter())) return;
    ev.preventDefault();
    const chat = chatDeLaCaja();
    if (!(chat && enCurso.has(chat.id))) caja.requestSubmit();
  });
  $('hilo').addEventListener('click', alTocarHilo);
  for (const tipo of ['wheel', 'touchmove', 'pointerdown', 'keydown']) {
    $('charla').addEventListener(tipo, () => { alineando = null; }, { passive: true });
  }
  $('anclado-ir').addEventListener('click', () => {
    const turno = actual?.anclado && turnoDe(actual.anclado);
    turno?.scrollIntoView({ block: 'start', behavior: movimientoReducido() ? 'auto' : 'smooth' });
    turno?.querySelector('button')?.focus({ preventScroll: true });
  });
  $('b-desanclar').addEventListener('click', () => { if (actual) anclar(actual, null); });
  window.addEventListener('quantum:ruta', alCambiarRuta);
  window.addEventListener('quantum:pestana', alAvisarOtraPestana);
  // "Borrar todo" acá: tampoco vuelve lo que estaba solo en memoria.
  window.addEventListener('quantum:borrado', () => {
    ediciones.clear();
    for (const chat of [...sinGuardar.values()]) yaEntro(chat);
    for (const chat of [...vivos.values()]) soltar(chat);
  });
  // Se liberó lugar (se borró algo): lo que no había entrado se vuelve a intentar.
  window.addEventListener('quantum:lugar', () => { for (const chat of [...sinGuardar.values()]) guardar(chat); });
  window.addEventListener('pagehide', () => { for (const id of enCurso.keys()) contarVivo(id, []); });
  $('b-exportar-ya').addEventListener('click', () => exportarTodo());
  $('b-cerrar-sin-guardar').addEventListener('click', () => {
    $('sin-guardar').hidden = true;
    $('texto').focus({ preventScroll: true });
  });
  window.addEventListener('quantum:vista', () => {
    for (const d of $('hilo').querySelectorAll('details.razon')) d.open = estado.vista === 'detallada';
  });
  // Llegó la lista de modelos: los nombres y colores del chat que se ve ya se pueden poner.
  window.addEventListener('quantum:modelos', () => {
    if (!actual) return;
    // Recién ahora se sabe si la IA del chat sigue estando (de una retirada ya se avisó al abrirlo).
    ponerModeloDelChat(actual.modelo || 'auto', { avisar: !esRetirada(actual.modelo) });
    pintarHilo(actual);
    ambiente(colorDelChat(actual));
  });
  actualizarEstadoCaja();
}
