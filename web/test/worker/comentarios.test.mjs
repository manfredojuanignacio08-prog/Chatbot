import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../src/index.js';
import { crearEntorno } from '../ayudas/entorno.mjs';

const IP = '203.0.113.7';

function pedido(cuerpo, { ip = IP, metodo = 'POST', encabezados = {} } = {}) {
  return new Request('https://q.test/api/comentario', {
    method: metodo,
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...encabezados },
    body: metodo === 'POST' ? (typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo)) : undefined,
  });
}

const enviar = (env, cuerpo, opciones) => worker.fetch(pedido(cuerpo, opciones), env);
const filas = async (env, tabla) => (await env.DB.prepare(`SELECT * FROM ${tabla}`).all()).results;

test('un comentario válido se guarda sin IP ni nada que identifique', async () => {
  const env = crearEntorno();
  const r = await enviar(env, { tipo: 'mensaje', motivo: 'incorrecto', texto: '  La respuesta tenía un error.  ', extra: 'no se guarda' });
  assert.equal(r.status, 201);
  const cuerpo = await r.text();
  assert.deepEqual(JSON.parse(cuerpo), { ok: true });
  assert.ok(!cuerpo.includes('La respuesta'), 'la respuesta no repite el comentario');

  const guardados = await filas(env, 'comentarios');
  assert.equal(guardados.length, 1);
  const [c] = guardados;
  assert.deepEqual(Object.keys(c).sort(), ['fecha', 'id', 'motivo', 'texto', 'tipo']);
  assert.equal(c.tipo, 'mensaje');
  assert.equal(c.motivo, 'incorrecto');
  assert.equal(c.texto, 'La respuesta tenía un error.');
  assert.match(c.fecha, /^\d{4}-\d{2}-\d{2}$/, 'solo el día, sin la hora');

  // En ninguna tabla queda la IP: el contador usa el mismo código anónimo del cupo.
  const todo = JSON.stringify(await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all());
  for (const { name } of JSON.parse(todo).results) {
    assert.ok(!JSON.stringify(await filas(env, name)).includes(IP), `la tabla ${name} no guarda la IP`);
  }
});

test('el motivo es opcional y los tres tipos se aceptan', async () => {
  const env = crearEntorno();
  for (const tipo of ['chat', 'mensaje', 'general']) {
    assert.equal((await enviar(env, { tipo, texto: `de ${tipo}` })).status, 201, tipo);
  }
  assert.equal((await enviar(env, { tipo: 'general', motivo: null, texto: 'sin motivo' })).status, 201);
  const guardados = await filas(env, 'comentarios');
  assert.deepEqual(guardados.map((c) => [c.tipo, c.motivo]), [['chat', null], ['mensaje', null], ['general', null], ['general', null]]);
});

test('el 11.º comentario del día responde 429 y no se guarda', async () => {
  const env = crearEntorno();
  for (let i = 0; i < 10; i++) assert.equal((await enviar(env, { tipo: 'general', texto: `n.º ${i + 1}` })).status, 201);
  const r = await enviar(env, { tipo: 'general', texto: 'once' });
  assert.equal(r.status, 429);
  assert.equal((await r.json()).error, 'cupo');
  assert.equal((await filas(env, 'comentarios')).length, 10);
  // Otra persona (otra IP) todavía puede.
  assert.equal((await enviar(env, { tipo: 'general', texto: 'otra persona' }, { ip: '198.51.100.9' })).status, 201);
  // Los comentarios no gastan el cupo de mensajes.
  const cupo = await (await worker.fetch(new Request('https://q.test/api/cupo', { headers: { 'cf-connecting-ip': IP } }), env)).json();
  assert.equal(cupo.mensaje.usados, 0);
});

test('texto vacío o largo, tipo o motivo raros y JSON inválido responden 400 sin gastar comentarios', async () => {
  const env = crearEntorno();
  const malos = [
    { tipo: 'general', texto: '' },
    { tipo: 'general', texto: '   \n ' },
    { tipo: 'general', texto: 'x'.repeat(1001) },
    { tipo: 'general', texto: 42 },
    { tipo: 'general' },
    { tipo: 'otro', texto: 'hola' },
    { texto: 'hola' },
    { tipo: 'general', texto: 'hola', motivo: 'x'.repeat(41) },
    { tipo: 'general', texto: 'hola', motivo: 'Con Espacios Y MAYÚSCULAS' },
    { tipo: 'general', texto: 'hola', motivo: 7 },
    [],
    null,
  ];
  for (const cuerpo of malos) {
    const r = await enviar(env, cuerpo);
    assert.equal(r.status, 400, JSON.stringify(cuerpo));
    assert.equal((await r.json()).error, 'entrada');
  }
  const roto = await enviar(env, '{"tipo":');
  assert.equal(roto.status, 400);
  const enorme = await enviar(env, JSON.stringify({ tipo: 'general', texto: 'hola', relleno: 'x'.repeat(20000) }));
  assert.equal(enorme.status, 400);
  assert.equal((await filas(env, 'comentarios')).length, 0);
  // Los 400 no cuentan: siguen entrando 10.
  for (let i = 0; i < 10; i++) assert.equal((await enviar(env, { tipo: 'general', texto: `ok ${i}` })).status, 201);
});

test('mil caracteres justos entran, contados como letras y no como unidades de UTF-16', async () => {
  const env = crearEntorno();
  assert.equal((await enviar(env, { tipo: 'general', texto: 'á'.repeat(1000) })).status, 201);
  assert.equal((await enviar(env, { tipo: 'general', texto: '😀'.repeat(1000) })).status, 201);
  assert.equal((await enviar(env, { tipo: 'general', texto: '😀'.repeat(1001) })).status, 400);
});

test('solo se acepta POST', async () => {
  const r = await worker.fetch(pedido(null, { metodo: 'GET' }), crearEntorno());
  assert.equal(r.status, 404);
});

test('el tope del cuerpo se mide en bytes aunque no venga content-length', async () => {
  const env = crearEntorno();
  // 9.000 letras con tilde: 18.000 bytes, pero 9.000 unidades de UTF-16.
  const r = await enviar(env, { tipo: 'general', texto: 'hola', relleno: 'á'.repeat(9000) });
  assert.equal(r.status, 400);
  assert.equal((await filas(env, 'comentarios')).length, 0);
});
