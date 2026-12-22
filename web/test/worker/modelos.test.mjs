import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import worker from '../../src/index.js';
import { crearEntorno } from '../ayudas/entorno.mjs';
import { CADENAS_AUTO, CATALOGO, PROVEEDORES, RETIRADOS } from '../../src/modelos.js';
import { armarCadena } from '../../src/auto.js';

test('los ids son únicos y tienen la forma proveedor:modelo', () => {
  const ids = CATALOGO.map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const m of CATALOGO) {
    assert.equal(m.id, `${m.proveedor}:${m.modelo}`);
    assert.ok(m.modelo.length > 0);
  }
});

test('todo modelo apunta a un proveedor de la casa', () => {
  for (const m of CATALOGO) {
    assert.ok(PROVEEDORES[m.proveedor], `falta el proveedor ${m.proveedor}`);
    assert.equal(PROVEEDORES[m.proveedor].casa, true);
  }
});

test('pesado es true solo con neuronas >= 250', () => {
  for (const m of CATALOGO) assert.equal(m.pesado, m.neuronas >= 250, m.id);
});

test('todo proveedor con clave propia tiene base https, linkClave https, desbloquea y recomendado', () => {
  const propios = Object.entries(PROVEEDORES).filter(([, p]) => !p.casa);
  assert.ok(propios.length > 0);
  for (const [id, p] of propios) {
    assert.ok(p.base?.startsWith('https://'), `${id} base`);
    assert.ok(p.linkClave?.startsWith('https://'), `${id} linkClave`);
    assert.ok(p.desbloquea, `${id} desbloquea`);
    assert.ok(p.recomendado, `${id} recomendado`);
  }
});

test('GET /api/modelos no devuelve ningún campo "secreto"', async () => {
  const r = await worker.fetch(new Request('https://q.test/api/modelos'), crearEntorno());
  assert.equal(r.status, 200);
  const cuerpo = await r.json();
  assert.ok(!JSON.stringify(cuerpo).includes('secreto'));
  assert.equal(cuerpo.modelos.length, CATALOGO.length);
  assert.ok(cuerpo.proveedores.find((p) => p.id === 'groq'));
});

test('GET /api/modelos trae cadenas: la lista de Auto para cada intención, igual a la que arma el Worker', async () => {
  const r = await worker.fetch(new Request('https://q.test/api/modelos'), crearEntorno());
  const { cadenas } = await r.json();
  assert.deepEqual(Object.keys(cadenas).sort(), ['charla', 'codigo', 'razonar']);
  const ids = new Set(CATALOGO.map((m) => m.id));
  for (const [intencion, lista] of Object.entries(cadenas)) {
    assert.ok(Array.isArray(lista) && lista.length > 0, intencion);
    for (const id of lista) assert.ok(ids.has(id), `${intencion}: ${id}`);
    const { cadena } = armarCadena({ intencion, clavesPropias: new Set(), pesadosDisponibles: true });
    assert.deepEqual(lista, cadena.map((p) => p.id), intencion);
  }
});

test('GET /api/modelos dice con qué claves propias prueba Auto los pedidos de código, y es la misma lista que usa', async () => {
  const r = await worker.fetch(new Request('https://q.test/api/modelos'), crearEntorno());
  const { propiosParaCodigo } = await r.json();
  assert.ok(Array.isArray(propiosParaCodigo) && propiosParaCodigo.length > 0);
  for (const id of propiosParaCodigo) {
    assert.equal(PROVEEDORES[id]?.casa, false, id);
    // Con solo esa clave, la cadena de código empieza por su modelo recomendado.
    const { cadena } = armarCadena({ intencion: 'codigo', clavesPropias: new Set([id]), pesadosDisponibles: true });
    assert.equal(cadena[0].id, `${id}:${PROVEEDORES[id].recomendado}`, id);
    // En las otras intenciones, nunca.
    for (const intencion of ['charla', 'razonar']) {
      assert.ok(armarCadena({ intencion, clavesPropias: new Set([id]), pesadosDisponibles: true }).cadena.every((p) => p.casa), intencion);
    }
  }
  // Las demás claves no entran en Auto.
  for (const [id, p] of Object.entries(PROVEEDORES)) {
    if (p.casa || propiosParaCodigo.includes(id)) continue;
    const { cadena } = armarCadena({ intencion: 'codigo', clavesPropias: new Set([id]), pesadosDisponibles: true });
    assert.ok(cadena.every((paso) => paso.casa), id);
  }
});

test('las 10 IAs gratis andan en Groq y en Cloudflare: Google responde solo con la clave propia', () => {
  assert.equal(CATALOGO.length, 10);
  assert.deepEqual([...new Set(CATALOGO.map((m) => m.proveedor))].sort(), ['cloudflare', 'groq']);
  const casa = Object.entries(PROVEEDORES).filter(([, p]) => p.casa).map(([id]) => id);
  assert.deepEqual(casa.sort(), ['cloudflare', 'groq']);
  assert.equal(PROVEEDORES.google.casa, false);
  // Ningún secreto de Google en el Worker ni en su configuración.
  const src = new URL('../../src/', import.meta.url);
  const archivos = readdirSync(src).map((f) => new URL(f, src));
  for (const archivo of [...archivos, new URL('../../wrangler.jsonc', import.meta.url)]) {
    assert.doesNotMatch(readFileSync(archivo, 'utf8'), /GEMINI_API_KEY|GOOGLE_API_KEY/, archivo.pathname);
  }
  assert.deepEqual(Object.values(PROVEEDORES).map((p) => p.secreto).filter(Boolean), ['GROQ_API_KEY']);
});

test('cada lista de Auto tiene 3 IAs distintas y termina en Cloudflare, por si falla Groq', () => {
  for (const [intencion, ids] of Object.entries(CADENAS_AUTO)) {
    assert.equal(new Set(ids).size, 3, intencion);
    assert.match(ids.at(-1), /^cloudflare:/, intencion);
  }
});

test('GET /api/modelos cuenta qué IAs se retiraron, para que las respuestas viejas conserven nombre y color', async () => {
  const r = await worker.fetch(new Request('https://q.test/api/modelos'), crearEntorno());
  const { retirados, modelos } = await r.json();
  assert.deepEqual(retirados, RETIRADOS);
  assert.deepEqual(retirados.map((m) => [m.id, m.nombre, m.empresa]), [
    ['gemini:gemini-3.8-flash', 'Gemini 3.8 Flash', 'Google'],
    ['gemini:gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite', 'Google'],
  ]);
  for (const m of retirados) assert.ok(!modelos.some((x) => x.id === m.id), m.id);
});
