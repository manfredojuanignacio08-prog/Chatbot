import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearEntorno } from '../ayudas/entorno.mjs';
import {
  LIMITES, NEURONAS_POR_PERSONA, PRESUPUESTO_NEURONAS, diaUTC, quienEs, consumir, devolver,
  reservarNeuronas, devolverNeuronas, estadoCupo,
} from '../../src/cupo.js';

const dia = '2026-12-09';
const quien = 'persona1';

test('el mensaje 40 entra y el 41 no', async () => {
  const { DB } = crearEntorno();
  for (let i = 0; i < 40; i++) assert.equal(await consumir(DB, { dia, quien, tipo: 'mensaje' }), true);
  assert.equal(await consumir(DB, { dia, quien, tipo: 'mensaje' }), false);
});

test('el intento 60 entra y el 61 no, aparte de los mensajes', async () => {
  const { DB } = crearEntorno();
  assert.equal(LIMITES.intento, 60);
  for (let i = 0; i < 60; i++) assert.equal(await consumir(DB, { dia, quien, tipo: 'intento' }), true);
  assert.equal(await consumir(DB, { dia, quien, tipo: 'intento' }), false);
  assert.equal(await consumir(DB, { dia, quien, tipo: 'mensaje' }), true);
});

test('los comentarios tienen su propio límite, y no hay otro cupo aparte del de mensajes', async () => {
  const { DB } = crearEntorno();
  for (let i = 0; i < LIMITES.comentario; i++) assert.equal(await consumir(DB, { dia, quien, tipo: 'comentario' }), true);
  assert.equal(await consumir(DB, { dia, quien, tipo: 'comentario' }), false);
  assert.equal(await consumir(DB, { dia, quien, tipo: 'mensaje' }), true);
  await assert.rejects(consumir(DB, { dia, quien, tipo: 'pesado' }));
});

test('al cambiar el día se reinicia', async () => {
  const { DB } = crearEntorno();
  for (let i = 0; i < LIMITES.comentario; i++) await consumir(DB, { dia, quien, tipo: 'comentario' });
  assert.equal(await consumir(DB, { dia, quien, tipo: 'comentario' }), false);
  assert.equal(await consumir(DB, { dia: '2026-12-10', quien, tipo: 'comentario' }), true);
});

test('devolver no baja de cero', async () => {
  const { DB } = crearEntorno();
  await devolver(DB, { dia, quien, tipo: 'mensaje' });
  await consumir(DB, { dia, quien, tipo: 'mensaje' });
  await devolver(DB, { dia, quien, tipo: 'mensaje' });
  await devolver(DB, { dia, quien, tipo: 'mensaje' });
  const e = await estadoCupo(DB, { dia, quien });
  assert.equal(e.mensaje.usados, 0);
  assert.equal(e.mensaje.limite, 40);
});

const total = async (DB) => (await DB.prepare("SELECT neuronas FROM presupuesto WHERE dia = ? AND quien = ''").bind(dia).first('neuronas')) ?? 0;
const deLaPersona = async (DB, q) => (await DB.prepare('SELECT neuronas FROM presupuesto WHERE dia = ? AND quien = ?').bind(dia, q).first('neuronas')) ?? 0;

test('las neuronas tienen dos topes: 1.500 por persona y 9.000 entre todas', async () => {
  const { DB } = crearEntorno();
  assert.deepEqual([NEURONAS_POR_PERSONA, PRESUPUESTO_NEURONAS], [1500, 9000]);
  const reservar = (q, neuronas) => reservarNeuronas(DB, { dia, quien: q, neuronas });
  assert.equal(await reservar('a', 1501), 'persona');
  assert.equal(await reservar('a', 1400), 'ok');
  assert.equal(await reservar('a', 101), 'persona');
  assert.equal(await reservar('a', 100), 'ok');
  assert.equal(await reservar('a', 1), 'persona');
  for (const q of ['b', 'c', 'd', 'e']) assert.equal(await reservar(q, 1500), 'ok');
  assert.equal(await reservar('f', 1400), 'ok');
  assert.equal(await reservar('g', 101), 'todas');
  assert.equal(await reservar('g', 100), 'ok');
  assert.equal(await reservar('a', 1), 'persona', 'si no le queda a ella, es su parte aunque tampoco haya para nadie');
  assert.equal(await total(DB), 9000);
  assert.equal(await deLaPersona(DB, 'g'), 100, 'lo que no entró no se anotó en ningún lado');
  assert.equal(await reservarNeuronas(DB, { dia: '2026-12-10', quien: 'a', neuronas: 1500 }), 'ok', 'otro día');
});

test('devolver neuronas las devuelve a la persona y al total, y no baja de cero', async () => {
  const { DB } = crearEntorno();
  await reservarNeuronas(DB, { dia, quien: 'a', neuronas: 1500 });
  await reservarNeuronas(DB, { dia, quien: 'b', neuronas: 200 });
  await devolverNeuronas(DB, { dia, quien: 'a', neuronas: 100 });
  assert.deepEqual([await deLaPersona(DB, 'a'), await deLaPersona(DB, 'b'), await total(DB)], [1400, 200, 1600]);
  assert.equal(await reservarNeuronas(DB, { dia, quien: 'a', neuronas: 100 }), 'ok');
  await devolverNeuronas(DB, { dia, quien: 'a', neuronas: 99999 });
  assert.deepEqual([await deLaPersona(DB, 'a'), await total(DB)], [0, 0]);
});

test('la persona y el total se anotan en una sola sentencia: no puede quedar una sin la otra', async () => {
  const env = crearEntorno();
  const sentencias = [];
  const DB = { prepare: (sql) => { sentencias.push(sql); return env.DB.prepare(sql); } };
  await reservarNeuronas(DB, { dia, quien: 'a', neuronas: 10 });
  await devolverNeuronas(DB, { dia, quien: 'a', neuronas: 10 });
  assert.equal(sentencias.length, 2);
  // Muchas a la vez: nunca se pasa de ningún tope.
  const r = await Promise.all(Array.from({ length: 100 }, (_, i) => reservarNeuronas(env.DB, { dia, quien: `p${i % 10}`, neuronas: 400 })));
  assert.equal(r.filter((x) => x === 'ok').length, 22);
  assert.equal(await total(env.DB), 8800);
});

test('diaUTC da AAAA-MM-DD en UTC', () => {
  assert.equal(diaUTC(new Date('2026-12-09T23:59:59Z')), '2026-12-09');
});

test('quienEs no contiene la IP y cambia con la sal', async () => {
  const req = new Request('https://x.test/', { headers: { 'cf-connecting-ip': '203.0.113.7' } });
  const a = await quienEs(req, 's', 'd');
  assert.ok(!a.includes('203.0.113.7'));
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, await quienEs(req, 's2', 'd'));
  assert.equal(a, await quienEs(req, 's', 'd'));
  assert.ok(await quienEs(new Request('https://x.test/'), 's', 'd'));
});
