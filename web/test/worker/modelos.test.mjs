import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import worker from '../../src/index.js';
import { crearEntorno } from '../ayudas/entorno.mjs';
import { CADENAS_AUTO, CATALOGO, catalogoPublico, neuronasPara, PROVEEDORES, RESPALDOS, RETIRADOS } from '../../src/modelos.js';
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

test('las neuronas salen del precio de cada modelo de Cloudflare y del largo del pedido, con 700 tokens de salida', () => {
  // Neuronas por millón de tokens [entrada, salida], leídas el 2026-12-22 en
  // https://developers.cloudflare.com/workers-ai/platform/pricing/
  const PRECIOS = {
    '@cf/google/gemma-4-26b-a4b-it': [9091, 27273],
    '@cf/mistralai/mistral-small-3.1-24b-instruct': [31876, 50488],
    '@cf/meta/llama-4-scout-17b-16e-instruct': [24545, 77273],
    '@cf/zai-org/glm-4.7-flash': [5500, 36400],
    '@cf/openai/gpt-oss-20b': [18182, 27273],
    '@cf/openai/gpt-oss-120b': [31818, 68182],
  };
  const deCloudflare = [
    ...CATALOGO.filter((m) => m.proveedor === 'cloudflare').map((m) => [m.modelo, m.precio]),
    ...Object.values(RESPALDOS).map((r) => [r.modelo, r.precio]),
  ];
  assert.deepEqual(deCloudflare.map(([id]) => id).sort(), Object.keys(PRECIOS).sort());
  for (const [id, precio] of deCloudflare) {
    assert.deepEqual(precio, PRECIOS[id], id);
    const [entrada, salida] = precio;
    // 6.000 caracteres son unos 1.500 tokens.
    assert.equal(neuronasPara(precio, 6000), Math.ceil((1500 * entrada + 700 * salida) / 1e6), id);
    assert.equal(neuronasPara(precio, 48000), Math.ceil((12000 * entrada + 700 * salida) / 1e6), id);
    assert.ok(neuronasPara(precio, 1) > 0);
  }
  assert.deepEqual(deCloudflare.map(([, precio]) => neuronasPara(precio, 6000)), [33, 84, 91, 34, 47, 96]);
  for (const m of CATALOGO) if (m.proveedor === 'groq') assert.equal(neuronasPara(m.precio, 48000), 0, m.id);
});

test('los dos GPT-OSS tienen respaldo en Cloudflare, sin ser modelos aparte', async () => {
  assert.deepEqual(Object.entries(RESPALDOS).map(([id, r]) => [id, r.proveedor, r.modelo]), [
    ['groq:openai/gpt-oss-20b', 'cloudflare', '@cf/openai/gpt-oss-20b'],
    ['groq:openai/gpt-oss-120b', 'cloudflare', '@cf/openai/gpt-oss-120b'],
  ]);
  for (const id of Object.keys(RESPALDOS)) assert.ok(CATALOGO.some((m) => m.id === id), id);
  assert.ok(!CATALOGO.some((m) => /^cloudflare:.*gpt-oss/.test(m.id)));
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
    const { cadena } = armarCadena({ intencion, clavesPropias: new Set() });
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
    const { cadena } = armarCadena({ intencion: 'codigo', clavesPropias: new Set([id]) });
    assert.equal(cadena[0].id, `${id}:${PROVEEDORES[id].recomendado}`, id);
    // En las otras intenciones, nunca.
    for (const intencion of ['charla', 'razonar']) {
      assert.ok(armarCadena({ intencion, clavesPropias: new Set([id]) }).cadena.every((p) => p.casa), intencion);
    }
  }
  // Las demás claves no entran en Auto.
  for (const [id, p] of Object.entries(PROVEEDORES)) {
    if (p.casa || propiosParaCodigo.includes(id)) continue;
    const { cadena } = armarCadena({ intencion: 'codigo', clavesPropias: new Set([id]) });
    assert.ok(cadena.every((paso) => paso.casa), id);
  }
});

test('las 7 IAs gratis andan en Groq y en Cloudflare: Google responde solo con la clave propia', () => {
  assert.deepEqual(CATALOGO.map((m) => m.nombre), [
    'GPT-OSS 20B', 'GPT-OSS 120B', 'Qwen 3.8', 'Gemma 4', 'Mistral Small 3.1', 'Llama 4 Scout', 'GLM 4.7 Flash',
  ]);
  // Los que Cloudflare retiró o cobra (2026-12-22). DeepSeek, Moonshot y Z.ai siguen con clave propia.
  for (const m of CATALOGO) assert.doesNotMatch(m.id, /kimi|deepseek|glm-5/);
  for (const id of ['deepseek', 'moonshot', 'zai']) assert.equal(PROVEEDORES[id].casa, false, id);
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

test('cada lista de Auto tiene 3 IAs distintas, empieza por un modelo distinto de Groq y termina en Cloudflare', () => {
  const primeros = Object.values(CADENAS_AUTO).map((ids) => ids[0]);
  assert.equal(new Set(primeros).size, 3);
  for (const id of primeros) assert.match(id, /^groq:/);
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
    ['cloudflare:@cf/deepseek-ai/deepseek-v4.1-flash-1017', 'DeepSeek V4.1 Flash', 'DeepSeek'],
    ['cloudflare:@cf/moonshotai/kimi-k2.7-code', 'Kimi K2.7 Code', 'Moonshot'],
    ['cloudflare:@cf/moonshotai/kimi-k2.6', 'Kimi K2.6', 'Moonshot'],
    ['cloudflare:@cf/zai-org/glm-5.3', 'GLM 5.3', 'Z.ai'],
  ]);
  for (const m of retirados) assert.ok(!modelos.some((x) => x.id === m.id), m.id);
});

test('GET /api/modelos publica el recorrido entero de Auto: cada respaldo va después de la última IA de Groq de su lista', async () => {
  const r = await worker.fetch(new Request('https://q.test/api/modelos'), crearEntorno());
  const { recorridos } = await r.json();
  const corto = (lista) => lista.map((p) => `${p.proveedor}/${p.id.split('/').pop()}`);
  assert.deepEqual(Object.fromEntries(Object.entries(recorridos).map(([k, v]) => [k, corto(v)])), {
    codigo: ['groq/qwen3.8-27b', 'groq/gpt-oss-120b', 'cloudflare/gpt-oss-120b', 'cloudflare/glm-4.7-flash'],
    razonar: ['groq/gpt-oss-120b', 'groq/qwen3.8-27b', 'cloudflare/gpt-oss-120b', 'cloudflare/glm-4.7-flash'],
    charla: ['groq/gpt-oss-20b', 'cloudflare/gpt-oss-20b', 'cloudflare/gemma-4-26b-a4b-it', 'cloudflare/glm-4.7-flash'],
  });
  for (const lista of Object.values(recorridos)) for (const p of lista) assert.deepEqual(Object.keys(p).sort(), ['id', 'proveedor']);
});

test('el catálogo público no cuenta lo que solo usa el Worker', () => {
  for (const p of catalogoPublico().proveedores) for (const campo of ['secreto', 'tope', 'maxRespuesta']) assert.equal(campo in p, false, `${p.id} ${campo}`);
});
