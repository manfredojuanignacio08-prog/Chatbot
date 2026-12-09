import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../src/index.js';
import { crearEntorno } from '../ayudas/entorno.mjs';
import { crearD1Falsa } from '../ayudas/d1.mjs';

test('una ruta /api desconocida responde 404 en JSON', async () => {
  const r = await worker.fetch(new Request('https://q.test/api/nada'), await crearEntorno());
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { error: 'no-encontrado', mensaje: 'No existe esa ruta.' });
});

test('lo que no es /api lo sirven los archivos estáticos', async () => {
  const r = await worker.fetch(new Request('https://q.test/'), await crearEntorno());
  assert.equal(await r.text(), 'estatico');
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
