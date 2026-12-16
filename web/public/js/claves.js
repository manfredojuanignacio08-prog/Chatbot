// Las claves propias de la persona: { [proveedor]: clave }. Viven solo en este navegador
// (localStorage['quantum.claves']) y salen únicamente en el encabezado x-quantum-claves de los
// pedidos a /api de Quantum (api.js lo pide con encabezado()). Nunca se escriben en la página ni en
// la consola. Si el navegador no deja guardar, quedan en memoria mientras la pestaña esté abierta.

const CLAVE = 'quantum.claves';
// Lo mismo que acepta el Worker (src/claves.js): ASCII visible, sin espacios.
const ASCII_VISIBLE = /^[\x21-\x7e]+$/;
export const MAX_CLAVE = 400;

// Lo último que no se pudo guardar en localStorage (no está o falló): manda sobre lo guardado.
let enMemoria = null;

function leerCrudo() {
  if (enMemoria !== null) return enMemoria;
  try {
    return localStorage.getItem(CLAVE);
  } catch {
    return null;
  }
}

// Devuelve true si quedó guardado en el navegador, false si quedó solo en memoria.
function escribir(claves) {
  const vacio = Object.keys(claves).length === 0;
  const crudo = vacio ? null : JSON.stringify(claves);
  try {
    if (vacio) localStorage.removeItem(CLAVE); else localStorage.setItem(CLAVE, crudo);
    enMemoria = null;
    return true;
  } catch {
    enMemoria = crudo ?? '{}';
    return false;
  }
}

export function leerClaves() {
  let datos = null;
  try {
    datos = JSON.parse(leerCrudo() ?? 'null');
  } catch { /* guardado roto: como si no hubiera claves */ }
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) return {};
  const claves = {};
  for (const [proveedor, clave] of Object.entries(datos)) {
    if (typeof clave === 'string' && claveValida(clave)) claves[proveedor] = clave;
  }
  return claves;
}

// La clave limpia (sin los espacios de los bordes que deja copiar y pegar) o null si no sirve.
export function limpiarClave(texto) {
  const limpia = String(texto ?? '').trim();
  return claveValida(limpia) ? limpia : null;
}

function claveValida(clave) {
  return clave.length > 0 && clave.length <= MAX_CLAVE && ASCII_VISIBLE.test(clave);
}

export function guardarClave(proveedor, clave) {
  const limpia = limpiarClave(clave);
  if (!limpia || !proveedor) return false;
  return escribir({ ...leerClaves(), [proveedor]: limpia });
}

export function borrarClave(proveedor) {
  const claves = leerClaves();
  delete claves[proveedor];
  return escribir(claves);
}

export function borrarTodas() {
  return escribir({});
}

// Vuelve a poner un juego entero (Deshacer de "Borrar todas").
export function ponerClaves(claves) {
  return escribir(Object.fromEntries(Object.entries(claves ?? {}).filter(([, c]) => typeof c === 'string' && claveValida(c))));
}

export const tieneClaves = () => Object.keys(leerClaves()).length > 0;

// El valor de x-quantum-claves: base64 de JSON UTF-8, o null sin claves (entonces no se manda).
export function encabezado(claves = leerClaves()) {
  if (!Object.keys(claves).length) return null;
  const bytes = new TextEncoder().encode(JSON.stringify(claves));
  let binario = '';
  for (const b of bytes) binario += String.fromCharCode(b);
  return btoa(binario);
}
