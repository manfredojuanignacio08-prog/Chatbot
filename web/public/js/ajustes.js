// Preferencias de Configuración que leen varias partes de la app: mandar con Enter, la voz para leer
// en voz alta y la vista al abrir. Se guardan en localStorage (con try/catch: sin él valen mientras
// la pestaña esté abierta) y se aplican en el momento. El tema vive en app.js (ponerTema).

const CLAVES = { enter: 'quantum.enter', voz: 'quantum.voz', vistaAlAbrir: 'quantum.vistaAlAbrir' };
export const VISTAS_AL_ABRIR = ['ultima', 'normal', 'detallada', 'enfoque'];

const enMemoria = new Map();

function leer(clave) {
  if (enMemoria.has(clave)) return enMemoria.get(clave);
  try { return localStorage.getItem(clave); } catch { return null; }
}

function guardar(clave, valor) {
  try {
    if (valor == null) localStorage.removeItem(clave); else localStorage.setItem(clave, valor);
    enMemoria.delete(clave);
  } catch {
    enMemoria.set(clave, valor ?? null);
  }
}

// Enter manda (Shift+Enter hace un salto de línea). Apagado: Enter hace un salto de línea y se
// manda con Ctrl o ⌘ + Enter.
export const mandarConEnter = () => leer(CLAVES.enter) !== 'no';
export const ponerMandarConEnter = (si) => guardar(CLAVES.enter, si ? null : 'no');

// La voz elegida (su voiceURI) o null: automática en español.
export const vozElegida = () => leer(CLAVES.voz) || null;
export const ponerVoz = (uri) => guardar(CLAVES.voz, uri || null);

// Las voces en español del navegador (getVoices puede llegar vacío hasta voiceschanged).
export function vocesEnEspanol() {
  try {
    return (window.speechSynthesis?.getVoices?.() ?? []).filter((v) => /^es(\b|[-_])/i.test(v?.lang ?? ''));
  } catch {
    return [];
  }
}

// La voz para leer, si la elegida sigue estando en este navegador.
export function vozParaLeer() {
  const uri = vozElegida();
  return uri ? vocesEnEspanol().find((v) => v.voiceURI === uri) ?? null : null;
}

// 'ultima' (la que se usó por última vez) o una vista fija.
export function vistaAlAbrir() {
  const v = leer(CLAVES.vistaAlAbrir);
  return VISTAS_AL_ABRIR.includes(v) ? v : 'ultima';
}
export const ponerVistaAlAbrir = (v) => guardar(CLAVES.vistaAlAbrir, v === 'ultima' ? null : v);
