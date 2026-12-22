// Las otras pestañas de Quantum en el mismo navegador. El almacén avisa qué cambió después de cada
// guardado y las demás lo vuelven a leer de ahí: por el canal viaja solo qué se movió (un tipo y, a lo
// sumo, ids), nunca un texto ni una clave. Sin BroadcastChannel se vuelve a leer al volver a la pestaña;
// igual nada se pisa, porque cada guardado se compara con lo que hay (almacen.js).
//
// Mensajes: { que: 'chats', id } | { que: 'proyectos' } | { que: 'plugins' } | { que: 'todo' } (borrar todo,
// importar) | { que: 'vivo', id, mensajes: [ids] } (los que otra pestaña está respondiendo ahora en ese
// chat; vacío, ninguno) | { que: 'quien', id } (¿alguien lo está respondiendo?).
// Manda en window: quantum:pestana con el mensaje y, según el caso, quantum:chats y quantum:proyectos.

const CANAL = 'quantum';
const TIPOS = new Set(['chats', 'proyectos', 'plugins', 'todo', 'vivo', 'quien']);
let canal; // undefined: todavía no se abrió; null: este navegador no tiene

function abrir() {
  if (canal !== undefined) return canal;
  try {
    canal = new BroadcastChannel(CANAL);
  } catch {
    canal = null;
  }
  return canal;
}

export function avisarPestanas(mensaje) {
  try {
    abrir()?.postMessage(mensaje);
  } catch { /* el canal se cerró: las demás se enteran al volver a ellas */ }
}

function recibir(mensaje) {
  if (!mensaje || !TIPOS.has(mensaje.que)) return;
  window.dispatchEvent(new CustomEvent('quantum:pestana', { detail: mensaje }));
  const todo = mensaje.que === 'todo';
  if (todo || mensaje.que === 'chats') window.dispatchEvent(new CustomEvent('quantum:chats', { detail: { id: mensaje.id } }));
  if (todo || mensaje.que === 'proyectos') window.dispatchEvent(new CustomEvent('quantum:proyectos'));
}

export function iniciarPestanas() {
  const abierto = abrir();
  if (abierto) abierto.onmessage = (ev) => recibir(ev.data);
  // Al volver a la pestaña se mira todo: pudo estar congelada, o no haber canal.
  const alVolver = () => { if (document.visibilityState === 'visible') recibir({ que: 'todo' }); };
  document.addEventListener('visibilitychange', alVolver);
  if (!abierto) window.addEventListener('focus', alVolver); // dos ventanas a la vista
}
