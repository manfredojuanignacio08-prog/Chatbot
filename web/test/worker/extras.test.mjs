import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../src/index.js';
import { crearEntorno } from '../ayudas/entorno.mjs';

const claves = (obj) => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64');
const pedirA = (env, ruta, encabezados = {}) => worker.fetch(new Request(`https://q.test${ruta}`, { headers: encabezados }), env, {});
const jsonDe = (data) => () => new Response(JSON.stringify(data), { status: 200 });

function simular(responder) {
  const llamadas = [];
  const fetchSimulado = async (url, init) => {
    llamadas.push({ url, encabezados: init.headers, metodo: init.method });
    return responder(url);
  };
  return { llamadas, fetchSimulado };
}

test('cupo de alguien nuevo: 0 de 40, y nada más', async () => {
  const r = await pedirA(crearEntorno(), '/api/cupo');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const c = await r.json();
  assert.deepEqual(c, { mensaje: { usados: 0, limite: 40 } });
});

test('modelos-propios lista y ordena los modelos del proveedor', async () => {
  const { llamadas, fetchSimulado } = simular(jsonDe({ data: [{ id: 'zeta' }, { id: 'b-id', name: 'beta' }, { id: 'a-id', display_name: 'Alfa' }, { nombre: 'sin id' }] }));
  const r = await pedirA(crearEntorno({ fetchSimulado }), '/api/modelos-propios?proveedor=openai', { 'x-quantum-claves': claves({ openai: 'sk-abc' }) });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await r.json()).modelos, [{ id: 'a-id', nombre: 'Alfa' }, { id: 'b-id', nombre: 'beta' }, { id: 'zeta', nombre: 'zeta' }]);
  assert.equal(llamadas[0].url, 'https://api.openai.com/v1/models');
  assert.equal(llamadas[0].encabezados.authorization, 'Bearer sk-abc');
});

test('modelos-propios corta en 200', async () => {
  const data = Array.from({ length: 300 }, (_, i) => ({ id: `m${String(i).padStart(3, '0')}` }));
  const r = await pedirA(crearEntorno({ fetchSimulado: jsonDe({ data }) }), '/api/modelos-propios?proveedor=openai', { 'x-quantum-claves': claves({ openai: 'sk-abc' }) });
  assert.equal((await r.json()).modelos.length, 200);
});

test('modelos-propios de Anthropic usa x-api-key y su versión', async () => {
  const { llamadas, fetchSimulado } = simular(jsonDe({ data: [{ id: 'claude-x', display_name: 'Claude X' }] }));
  const r = await pedirA(crearEntorno({ fetchSimulado }), '/api/modelos-propios?proveedor=anthropic', { 'x-quantum-claves': claves({ anthropic: 'sk-ant' }) });
  assert.deepEqual((await r.json()).modelos, [{ id: 'claude-x', nombre: 'Claude X' }]);
  assert.equal(llamadas[0].url, 'https://api.anthropic.com/v1/models');
  assert.equal(llamadas[0].encabezados['x-api-key'], 'sk-ant');
  assert.equal(llamadas[0].encabezados['anthropic-version'], '2023-06-01');
});

test('proveedor de la casa o inexistente da 400', async () => {
  const env = crearEntorno();
  const h = { 'x-quantum-claves': claves({ groq: 'x', openai: 'sk-abc' }) };
  for (const ruta of ['?proveedor=groq', '?proveedor=nada', '?proveedor=__proto__', '']) {
    const r = await pedirA(env, `/api/modelos-propios${ruta}`, h);
    assert.equal(r.status, 400, ruta);
    assert.equal((await r.json()).error, 'entrada');
  }
});

test('sin clave para ese proveedor da 400 entrada', async () => {
  const r = await pedirA(crearEntorno(), '/api/modelos-propios?proveedor=openai');
  assert.equal(r.status, 400);
  const c = await r.json();
  assert.equal(c.error, 'entrada');
  assert.equal(c.mensaje, 'Falta tu clave de OpenAI.');
});

test('clave rechazada da 401 tipo clave', async () => {
  const env = crearEntorno({ fetchSimulado: () => new Response('no', { status: 401 }) });
  const r = await pedirA(env, '/api/modelos-propios?proveedor=openai', { 'x-quantum-claves': claves({ openai: 'sk-mala' }) });
  assert.equal(r.status, 401);
  const c = await r.json();
  assert.equal(c.error, 'clave');
  assert.equal(c.proveedor, 'openai');
});

test('fallas del proveedor dan 502 proveedor y nunca devuelven la clave', async () => {
  const h = { 'x-quantum-claves': claves({ openai: 'sk-secreta-123' }) };
  const casos = [
    () => new Response('error con sk-secreta-123 adentro', { status: 500 }),
    () => { throw new Error('red caída sk-secreta-123'); },
    () => new Response('no es json sk-secreta-123', { status: 200 }),
    jsonDe({ data: 'raro' }),
    jsonDe({ otra: [] }),
  ];
  for (const fetchSimulado of casos) {
    const r = await pedirA(crearEntorno({ fetchSimulado }), '/api/modelos-propios?proveedor=openai', h);
    assert.equal(r.status, 502);
    const texto = await r.text();
    assert.equal(JSON.parse(texto).error, 'proveedor');
    assert.ok(!texto.includes('sk-secreta-123'));
  }
  const r401 = await pedirA(crearEntorno({ fetchSimulado: () => new Response('clave sk-secreta-123 inválida', { status: 403 }) }), '/api/modelos-propios?proveedor=openai', h);
  assert.equal(r401.status, 401);
  assert.ok(!(await r401.text()).includes('sk-secreta-123'));
});

test('modelos-propios: Google avisa una clave mala con un 400, y también es "clave"; otro 400 es del proveedor', async () => {
  const con = (texto) => pedirA(crearEntorno({ fetchSimulado: async () => new Response(texto, { status: 400 }) }), '/api/modelos-propios?proveedor=google', {
    'x-quantum-claves': btoa(JSON.stringify({ google: 'x' })),
  });
  const mala = await con('{"error":{"code":400,"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT"}}');
  assert.equal(mala.status, 401);
  assert.equal((await mala.json()).error, 'clave');
  const otro = await con('{"error":{"message":"interno"}}');
  assert.equal(otro.status, 502);
  assert.doesNotMatch(await otro.text(), /interno/);
});
