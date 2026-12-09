// Lee las claves propias del encabezado x-quantum-claves (lo comparten el chat y los extras).
import { PROVEEDORES } from './modelos.js';

// Claves de modelos propios: ASCII visible, para que nunca rompan un encabezado.
const ASCII_VISIBLE = /^[\x21-\x7e]+$/;
const esPropio = (proveedor) => Object.hasOwn(PROVEEDORES, proveedor) && PROVEEDORES[proveedor].casa === false;

// x-quantum-claves: base64 de JSON UTF-8 { [proveedor]: clave }. Si está mal formado, es como no tener claves.
export function leerClaves(request) {
  const claves = new Map();
  const crudo = request.headers.get('x-quantum-claves');
  if (!crudo) return claves;
  let datos;
  try {
    const bytes = Uint8Array.from(atob(crudo), (c) => c.charCodeAt(0));
    datos = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return claves;
  }
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) return claves;
  for (const [proveedor, clave] of Object.entries(datos)) {
    const limpia = typeof clave === 'string' ? clave.trim() : '';
    if (esPropio(proveedor) && ASCII_VISIBLE.test(limpia)) claves.set(proveedor, limpia);
  }
  return claves;
}
