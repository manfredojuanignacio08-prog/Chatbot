// GET /api/cupo y GET /api/modelos-propios.
import { leerClaves } from './claves.js';
import { diaUTC, estadoCupo, quienEs } from './cupo.js';
import { PROVEEDORES } from './modelos.js';
import { motivoDe } from './proveedores.js';
import { errorJson, json } from './respuestas.js';

const MAX_MODELOS = 200;
const SIN_CACHE = { 'cache-control': 'no-store' };

export async function manejarCupo(request, env) {
  const dia = diaUTC();
  const quien = await quienEs(request, env.SAL, dia);
  return json(await estadoCupo(env.DB, { dia, quien }), 200, SIN_CACHE);
}

const errorProveedor = (nombre) => errorJson('proveedor', `${nombre} no respondió bien. Probá de nuevo en un rato.`, 502);

export async function manejarModelosPropios(request, env) {
  const id = new URL(request.url).searchParams.get('proveedor');
  if (!id || !Object.hasOwn(PROVEEDORES, id) || PROVEEDORES[id].casa !== false) {
    return errorJson('entrada', 'Ese proveedor no existe o no admite clave propia.', 400);
  }
  const proveedor = PROVEEDORES[id];
  const clave = leerClaves(request).get(id);
  if (!clave) return errorJson('entrada', `Falta tu clave de ${proveedor.nombre}.`, 400);

  const anthropic = proveedor.tipo === 'anthropic';
  const url = anthropic ? 'https://api.anthropic.com/v1/models' : `${proveedor.base}/models`;
  const encabezados = anthropic
    ? { 'x-api-key': clave, 'anthropic-version': '2023-06-01' }
    : { authorization: `Bearer ${clave}` };

  let respuesta;
  try {
    respuesta = await (env.fetchSimulado ?? fetch)(url, { method: 'GET', headers: encabezados });
  } catch {
    return errorProveedor(proveedor.nombre);
  }
  // Google avisa una clave mala con un 400.
  const claveMala = respuesta.status === 400 && motivoDe(400, (await respuesta.text().catch(() => '')).slice(0, 4000)) === 'clave';
  if (claveMala || respuesta.status === 401 || respuesta.status === 403) {
    return errorJson('clave', `${proveedor.nombre} no aceptó tu clave.`, 401, { proveedor: id });
  }
  if (!respuesta.ok) return errorProveedor(proveedor.nombre);

  let datos;
  try {
    datos = (await respuesta.json())?.data;
  } catch {
    return errorProveedor(proveedor.nombre);
  }
  if (!Array.isArray(datos)) return errorProveedor(proveedor.nombre);

  const modelos = datos
    .filter((m) => m && typeof m.id === 'string' && m.id)
    .map((m) => ({ id: m.id, nombre: [m.display_name, m.name].find((n) => typeof n === 'string' && n) ?? m.id }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, undefined, { sensitivity: 'base' }))
    .slice(0, MAX_MODELOS);
  return json({ modelos }, 200, SIN_CACHE);
}
