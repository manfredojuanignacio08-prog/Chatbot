// Llamadas a /api del Worker. Las claves propias se suman con usarClaves(): una función que, para el
// modelo de un mensaje ('auto' o un id) y su señal de corte, devuelve (o promete) el valor de x-quantum-claves (base64 de JSON, ver
// claves.js) con las que ese pedido puede usar, o null. Viajan solo a los pedidos que las usan (chat y
// modelos-propios), nunca en la dirección.

let obtenerClaves = () => null;

export function usarClaves(fn) {
  obtenerClaves = typeof fn === 'function' ? fn : () => null;
}

async function clavesPara(modelo, signal) {
  try { return await obtenerClaves(modelo, signal); } catch { return null; }
}

const conClaves = (claves, extra = {}) => (claves ? { ...extra, 'x-quantum-claves': claves } : extra);

async function leerJson(ruta) {
  const r = await fetch(ruta);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export const api = {
  // Devuelve la Response tal cual: con r.ok, el cuerpo es el streaming del proveedor.
  async chat({ modelo = 'auto', mensajes, instrucciones, plugins, signal } = {}) {
    const cuerpo = { modelo, mensajes };
    if (instrucciones) cuerpo.instrucciones = instrucciones;
    if (Array.isArray(plugins) && plugins.length) cuerpo.plugins = plugins;
    const claves = await clavesPara(modelo, signal);
    // Si mientras tanto tocaron Detener, fetch corta solo: el pedido no sale.
    return fetch('/api/chat', {
      method: 'POST',
      headers: conClaves(claves, { 'content-type': 'application/json' }),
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
      r = await fetch(`/api/modelos-propios?proveedor=${encodeURIComponent(proveedor)}`, { headers: conClaves(claves), signal });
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
  const modelo = r.headers.get('x-quantum-modelo') || '';
  // Dónde anduvo una IA de la casa, solo si no fue donde siempre (los GPT-OSS tienen respaldo en Cloudflare).
  const donde = r.headers.get('x-quantum-proveedor') || '';
  return {
    modelo,
    donde: donde === modelo.slice(0, modelo.indexOf(':')) ? '' : donde,
    motivo,
    intencion: ['charla', 'razonar', 'codigo'].includes(intencion) ? intencion : null,
    // El proveedor cuya clave propia falló antes de que respondiera otra IA.
    propiaFallo: r.headers.get('x-quantum-propia-fallo') || '',
    casa: r.headers.get('x-quantum-casa') !== '0',
    recortado: r.headers.get('x-quantum-recortado') === '1',
  };
}

// El error de una respuesta que no salió bien: { tipo, mensaje, estado } y, según el tipo, los campos de
// CAMPOS_DE_ERROR que hayan venido con el tipo que corresponde.
//   cupo (sin mensajes por hoy: renueva, propiaFallo), intentos (demasiados pedidos hoy: renueva), ritmo
//   (muy seguido), capacidad (las IAs gratis sin lugar: hoy, renueva, esperaMin, modelo, propiaFallo y
//   tuParte, si lo que se terminó es la parte de esta persona), apagadas, retirada (esa IA ya no está
//   gratis: modelo), clave (no la aceptaron: proveedor), propia (falló con una clave propia: proveedor y
//   motivo), entrada, origen, tamano y proveedor (cualquier otro). 'red' y 'vacia' los pone chat.js.
const TIPOS_DE_ERROR = new Set([
  'cupo', 'intentos', 'ritmo', 'capacidad', 'apagadas', 'retirada', 'clave', 'propia', 'entrada', 'origen', 'tamano', 'proveedor',
]);
const texto = (v) => typeof v === 'string' && v !== '';
const CAMPOS_DE_ERROR = {
  proveedor: texto, modelo: texto, motivo: texto, limite: Number.isFinite, usados: Number.isFinite,
  renueva: (v) => texto(v) && !Number.isNaN(Date.parse(v)),
  esperaMin: (v) => Number.isInteger(v) && v > 0 && v <= 24 * 60,
  hoy: (v) => v === true, propiaFallo: (v) => v === true, tuParte: (v) => v === true,
};

export async function leerError(r) {
  let datos = null;
  try { datos = await r.json(); } catch { /* el cuerpo no es JSON */ }
  const error = {
    tipo: TIPOS_DE_ERROR.has(datos?.error) ? datos.error : 'proveedor',
    mensaje: typeof datos?.mensaje === 'string' ? datos.mensaje : '',
    estado: r.status,
  };
  for (const [campo, prueba] of Object.entries(CAMPOS_DE_ERROR)) if (prueba(datos?.[campo])) error[campo] = datos[campo];
  return error;
}
