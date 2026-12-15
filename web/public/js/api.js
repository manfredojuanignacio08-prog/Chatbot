// Llamadas a /api del Worker. Las claves propias (Tarea 15) se suman con usarClaves(): una función
// que devuelve el valor de x-quantum-claves (base64 de JSON) o null.

let obtenerClaves = () => null;

export function usarClaves(fn) {
  obtenerClaves = typeof fn === 'function' ? fn : () => null;
}

function encabezados(extra = {}) {
  const h = { ...extra };
  let claves = null;
  try { claves = obtenerClaves(); } catch { /* sin claves */ }
  if (claves) h['x-quantum-claves'] = claves;
  return h;
}

async function leerJson(ruta) {
  const r = await fetch(ruta, { headers: encabezados() });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export const api = {
  // Devuelve la Response tal cual: con r.ok, el cuerpo es el streaming del proveedor.
  chat({ modelo = 'auto', mensajes, instrucciones, plugins, signal } = {}) {
    const cuerpo = { modelo, mensajes };
    if (instrucciones) cuerpo.instrucciones = instrucciones;
    if (Array.isArray(plugins) && plugins.length) cuerpo.plugins = plugins;
    return fetch('/api/chat', {
      method: 'POST',
      headers: encabezados({ 'content-type': 'application/json' }),
      body: JSON.stringify(cuerpo),
      signal,
    });
  },
  modelos: () => leerJson('/api/modelos'),
  cupo: () => leerJson('/api/cupo'),
};

// Lo que el Worker cuenta en los encabezados de una respuesta de /api/chat.
export function datosDeRespuesta(r) {
  let motivo = '';
  try {
    motivo = decodeURIComponent(r.headers.get('x-quantum-motivo') || '');
  } catch {
    motivo = ''; // mal codificado: mejor sin motivo que con basura
  }
  const intencion = r.headers.get('x-quantum-intencion');
  return {
    modelo: r.headers.get('x-quantum-modelo') || '',
    motivo,
    intencion: ['charla', 'razonar', 'codigo'].includes(intencion) ? intencion : null,
    casa: r.headers.get('x-quantum-casa') !== '0',
    recortado: r.headers.get('x-quantum-recortado') === '1',
  };
}

// El error de una respuesta que no salió bien: { tipo, mensaje, proveedor?, limite?, usados?, estado }.
// tipo: 'cupo' | 'clave' | 'proveedor' | 'entrada' | 'red' (lo demás cuenta como 'proveedor').
export async function leerError(r) {
  let datos = {};
  try { datos = await r.json(); } catch { /* el cuerpo no es JSON */ }
  const tipos = ['cupo', 'clave', 'proveedor', 'entrada'];
  const error = {
    tipo: tipos.includes(datos?.error) ? datos.error : 'proveedor',
    mensaje: typeof datos?.mensaje === 'string' ? datos.mensaje : '',
    estado: r.status,
  };
  if (typeof datos?.proveedor === 'string') error.proveedor = datos.proveedor;
  if (Number.isFinite(datos?.limite)) error.limite = datos.limite;
  if (Number.isFinite(datos?.usados)) error.usados = datos.usados;
  return error;
}
