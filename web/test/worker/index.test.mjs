import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../../src/index.js';
import { crearEntorno } from '../ayudas/entorno.mjs';
import { crearD1Falsa } from '../ayudas/d1.mjs';

test('una ruta /api desconocida responde 404 en JSON', async () => {
  const r = await worker.fetch(new Request('https://q.test/api/nada'), crearEntorno());
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { error: 'no-encontrado', mensaje: 'No existe esa ruta.' });
});

test('lo que no es /api lo sirven los archivos estáticos', async () => {
  const r = await worker.fetch(new Request('https://q.test/'), crearEntorno());
  assert.equal(await r.text(), 'estatico');
});

const post = (ruta, cuerpo) => new Request(`https://q.test${ruta}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.7' }, body: JSON.stringify(cuerpo),
});
const PEDIDOS = {
  chat: () => post('/api/chat', { modelo: 'auto', mensajes: [{ rol: 'usuario', texto: 'hola '.repeat(80) }] }),
  comentario: () => post('/api/comentario', { tipo: 'general', texto: 'anda bien' }),
  cupo: () => new Request('https://q.test/api/cupo', { headers: { 'cf-connecting-ip': '203.0.113.7' } }),
};

test('sin el secreto SAL no se responde, no se guarda nada y el error no dice por qué', async (t) => {
  const anotado = [];
  for (const m of ['log', 'info', 'warn', 'error']) t.mock.method(console, m, (...x) => anotado.push(x));
  for (const SAL of [undefined, '', '  ']) {
    for (const [nombre, armar] of Object.entries(PEDIDOS)) {
      let pedidos = 0;
      const env = crearEntorno({ SAL, fetchSimulado: async () => { pedidos += 1; return new Response('data: [DONE]\n\n'); } });
      const r = await worker.fetch(armar(), env, {});
      assert.equal(r.status, 500, nombre);
      const texto = await r.text();
      assert.deepEqual(JSON.parse(texto), { error: 'interno', mensaje: 'Algo falló en Quantum. Probá de nuevo en un rato.' });
      assert.doesNotMatch(texto, /SAL|secreto/i);
      assert.equal(pedidos, 0, `${nombre}: no se le pide nada a ninguna IA`);
      for (const tabla of ['cupos', 'comentarios', 'presupuesto']) {
        assert.equal((await env.DB.prepare(`SELECT COUNT(*) AS c FROM ${tabla}`).first()).c, 0, `${nombre}: ${tabla}`);
      }
    }
  }
  assert.deepEqual(anotado, []);
});

test('todo /api responde con nosniff: JSON, errores y el streaming del chat', async () => {
  const env = () => crearEntorno({ fetchSimulado: async () => new Response('data: {"choices":[{"delta":{"content":"Hola"}}]}\n\ndata: [DONE]\n\n') });
  const casos = {
    modelos: [new Request('https://q.test/api/modelos'), 200],
    cupo: [PEDIDOS.cupo(), 200],
    comentario: [PEDIDOS.comentario(), 201],
    chat: [PEDIDOS.chat(), 200],
    'chat mal armado': [post('/api/chat', {}), 400],
    'sin clave': [new Request('https://q.test/api/modelos-propios?proveedor=openai'), 400],
    'ruta desconocida': [new Request('https://q.test/api/nada'), 404],
  };
  for (const [nombre, [pedido, estado]] of Object.entries(casos)) {
    const r = await worker.fetch(pedido, env(), {});
    assert.equal(r.status, estado, nombre);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff', nombre);
    if (nombre === 'chat') {
      assert.equal(r.headers.get('content-type'), 'text/event-stream');
      assert.match(await r.text(), /Hola/);
    }
  }
  const sinSal = await worker.fetch(PEDIDOS.cupo(), crearEntorno({ SAL: undefined }), {});
  assert.equal(sinSal.headers.get('x-content-type-options'), 'nosniff');
});

test('la D1 falsa imita la forma de D1', async () => {
  const db = crearD1Falsa();
  await db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, n TEXT)');
  const ins = await db.prepare('INSERT INTO t (n) VALUES (?)').bind('a').run();
  assert.deepEqual(ins, { success: true, meta: { changes: 1 } });
  await db.batch([db.prepare('INSERT INTO t (n) VALUES (?)').bind('b')]);
  assert.deepEqual((await db.prepare('SELECT n FROM t ORDER BY id').all()).results, [{ n: 'a' }, { n: 'b' }]);
  assert.equal(await db.prepare('SELECT n FROM t WHERE id = ?').bind(1).first('n'), 'a');
  assert.equal(await db.prepare('SELECT n FROM t WHERE id = ?').bind(99).first(), null);
  assert.equal((await db.prepare('SELECT COUNT(*) AS c FROM t').first()).c, 2);
});

test('la limpieza diaria borra los contadores de más de 7 días y nada más: los comentarios quedan', async () => {
  const env = crearEntorno();
  const hoy = Date.parse('2026-12-22T04:17:00Z');
  const dias = ['2026-12-22', '2026-12-21', '2026-12-15', '2026-12-14', '2026-12-01', '2025-12-31'];
  for (const dia of dias) {
    await env.DB.prepare("INSERT INTO cupos (dia, quien, tipo, usados) VALUES (?, 'a', 'mensaje', 3)").bind(dia).run();
    for (const quien of ['', 'a']) await env.DB.prepare('INSERT INTO presupuesto (dia, quien, neuronas) VALUES (?, ?, 5)').bind(dia, quien).run();
    await env.DB.prepare("INSERT INTO comentarios (fecha, tipo, texto) VALUES (?, 'general', 'x')").bind(dia).run();
  }
  const pendientes = [];
  await worker.scheduled({ scheduledTime: hoy, cron: '17 4 * * *' }, env, { waitUntil: (p) => pendientes.push(p) });
  await Promise.all(pendientes);
  const quedan = async (tabla, columna = 'dia') => (await env.DB.prepare(`SELECT DISTINCT ${columna} AS d FROM ${tabla} ORDER BY d DESC`).all()).results.map((f) => f.d);
  assert.deepEqual(await quedan('cupos'), dias.slice(0, 3));
  assert.deepEqual(await quedan('presupuesto'), dias.slice(0, 3));
  assert.deepEqual(await quedan('comentarios', 'fecha'), dias);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS c FROM presupuesto').first('c')), 6);
});

test('wrangler.jsonc pide la limpieza una vez por día y sigue siendo JSON sin comentarios', () => {
  const conf = JSON.parse(readFileSync(new URL('../../wrangler.jsonc', import.meta.url), 'utf8'));
  assert.equal(conf.triggers.crons.length, 1);
  assert.match(conf.triggers.crons[0], /^\d+ \d+ \* \* \*$/);
  assert.equal(conf.d1_databases[0].database_id, 'COMPLETAR');
});
