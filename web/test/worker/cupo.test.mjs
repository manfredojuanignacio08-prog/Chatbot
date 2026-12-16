import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearEntorno } from '../ayudas/entorno.mjs';
import {
  LIMITES, PRESUPUESTO_NEURONAS, diaUTC, quienEs, consumir, devolver,
  reservarNeuronas, devolverNeuronas, estadoCupo,
} from '../../src/cupo.js';

const dia = '2026-12-09';
const quien = 'persona1';

test('el mensaje 40 entra y el 41 no', async () => {
  const { DB } = crearEntorno();
  for (let i = 0; i < 40; i++) assert.equal(await consumir(DB, { dia, quien, tipo: 'mensaje' }), true);
  assert.equal(await consumir(DB, { dia, quien, tipo: 'mensaje' }), false);
});

test('pesado tiene su propio límite de 5', async () => {
  const { DB } = crearEntorno();
  for (let i = 0; i < LIMITES.pesado; i++) assert.equal(await consumir(DB, { dia, quien, tipo: 'pesado' }), true);
  assert.equal(await consumir(DB, { dia, quien, tipo: 'pesado' }), false);
  assert.equal(await consumir(DB, { dia, quien, tipo: 'mensaje' }), true);
});

test('al cambiar el día se reinicia', async () => {
  const { DB } = crearEntorno();
  for (let i = 0; i < 5; i++) await consumir(DB, { dia, quien, tipo: 'pesado' });
  assert.equal(await consumir(DB, { dia, quien, tipo: 'pesado' }), false);
  assert.equal(await consumir(DB, { dia: '2026-12-10', quien, tipo: 'pesado' }), true);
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

test('reservarNeuronas rechaza cuando pasaría de 9000', async () => {
  const { DB } = crearEntorno();
  assert.equal(await reservarNeuronas(DB, { dia, neuronas: 9001 }), false);
  assert.equal(await reservarNeuronas(DB, { dia, neuronas: 8500 }), true);
  assert.equal(await reservarNeuronas(DB, { dia, neuronas: 501 }), false);
  assert.equal(await reservarNeuronas(DB, { dia, neuronas: 500 }), true);
  await devolverNeuronas(DB, { dia, neuronas: 100 });
  assert.equal(await reservarNeuronas(DB, { dia, neuronas: 100 }), true);
  await devolverNeuronas(DB, { dia, neuronas: 99999 });
  assert.equal(await reservarNeuronas(DB, { dia, neuronas: PRESUPUESTO_NEURONAS }), true);
});

test('pesadosDisponibles es false con menos de 470 neuronas', async () => {
  const { DB } = crearEntorno();
  assert.equal((await estadoCupo(DB, { dia, quien })).pesadosDisponibles, true);
  await reservarNeuronas(DB, { dia, neuronas: 8530 });
  assert.equal((await estadoCupo(DB, { dia, quien })).pesadosDisponibles, true);
  await reservarNeuronas(DB, { dia, neuronas: 1 });
  assert.equal((await estadoCupo(DB, { dia, quien })).pesadosDisponibles, false);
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
