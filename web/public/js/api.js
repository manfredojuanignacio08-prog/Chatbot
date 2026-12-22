// Llamadas a /api del Worker. Las claves propias se suman con usarClaves(): una función que devuelve
// el valor de x-quantum-claves (base64 de JSON, ver claves.js) o null. Viajan solo a los pedidos que
// las usan (chat y modelos-propios), nunca en la dirección, y no van si no hay ninguna.

let obtenerClaves = () => null;

export function usarClaves(fn) {
  obtenerClaves = typeof fn === 'function' ? fn : () => null;
}

function conClaves(extra = {}, claves = undefined) {
  const h = { ...extra };
  let valor = claves;
  if (valor === undefined) {
    try { valor = obtenerClaves(); } catch { valor = null; }
  }
  if (valor) h['x-quantum-claves'] = valor;
  return h;
}

async function leerJson(ruta) {
  const r = await fetch(ruta);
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
      headers: conClaves({ 'content-type': 'application/json' }),
      body: JSON.stringify(cuerpo),
      signal,
    });
  },
  modelos: () => leerJson('/api/modelos'),
  cupo: () => leerJson('/api/cupo'),
  // Los modelos de un proveedor con clave propia. claves: el valor de x-quantum-claves con solo la
  // clave de ese proveedor. Devuelve { estado, modelos } (estado 0 si no hubo respuesta).
  async modelosPropios(proveedor, claves, { signal } = {}) {
    let r;
    try {
      r = await fetch(`/api/modelos-propios?proveedor=${encodeURIComponent(proveedor)}`, { headers: conClaves({}, claves), signal });
    } catch {
      return { estado: 0, modelos: [] };
    }
    if (!r.ok) return { estado: r.status, modelos: [] };
    try {
      const datos = await r.json();
      const modelos = Array.isArray(datos?.modelos) ? datos.modelos.filter((m) => m && typeof m.id === 'string' && m.id) : [];
      return { estado: r.status, modelos: modelos.map((m) => ({ id: m.id, nombre: typeof m.nombre === 'string' && m.nombre ? m.nombre : m.id })) };
    } catch {
      return { estado: 0, modelos: [] };
    }
  },
  // Los plugins de un repositorio de GitHub, sin claves (no las necesita). Devuelve { estado, tipo, datos }:
  // estado 0 sin red; con 200, datos es la respuesta del Worker (ver src/plugins.js).
  async pluginsDeGitHub(url, { signal } = {}) {
    try {
      const r = await fetch('/api/plugins/github', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }), signal,
      });
      const datos = await r.json().catch(() => null);
      return { estado: r.ok && !datos ? 0 : r.status, tipo: typeof datos?.error === 'string' ? datos.error : '', datos };
    } catch {
      return { estado: 0, tipo: 'red', datos: null };
    }
  },
  // "Enviar comentarios" y "No me gusta": sin claves (no las necesita). Devuelve el estado HTTP (0 sin red).
  async comentario({ tipo, motivo, texto }) {
    const cuerpo = { tipo, texto };
    if (motivo) cuerpo.motivo = motivo;
    try {
      const r = await fetch('/api/comentario', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo),
      });
      return r.status;
    } catch {
      return 0;
    }
  },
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
