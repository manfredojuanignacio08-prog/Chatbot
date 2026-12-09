import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectarIntencion, clasificarConIA, armarCadena } from '../../src/auto.js';
import { CATALOGO } from '../../src/modelos.js';
import { crearEntorno } from '../ayudas/entorno.mjs';

const ids = (r) => r.cadena.map((c) => c.id);
const sinClaves = new Set();

test('detecta código por palabras, acentuadas o no', () => {
  for (const t of ['tengo un error', 'Un BUG raro', 'escribí una función', 'escribi una funcion', 'mi código', 'mi codigo',
    'algo en Python', 'html y css', 'una consulta sql', '```x```', 'def hola():', 'const a = 1', 'SELECT * from t', '<div>']) {
    assert.equal(detectarIntencion(t), 'codigo', t);
  }
});

test('detecta razonar, acentuadas o no', () => {
  for (const t of ['analizá esto', 'analiza esto', 'compará A y B', 'compara A y B', 'paso a paso', 'armame un plan',
    'una estrategia', 'por qué pasa', 'POR QUE pasa']) {
    assert.equal(detectarIntencion(t), 'razonar', t);
  }
});

test('código gana sobre razonar', () => {
  assert.equal(detectarIntencion('analizá este error'), 'codigo');
});

test('texto largo (>1200) es razonar; corto es charla; medio sin palabras es null', () => {
  assert.equal(detectarIntencion('a'.repeat(1300)), 'razonar');
  assert.equal(detectarIntencion('hola, qué tal'), 'charla');
  assert.equal(detectarIntencion('hola '.repeat(50)), null);
  assert.equal(detectarIntencion('hola '.repeat(50) + 'lindo día'.repeat(5)), null);
});

test('cadena de charla', () => {
  const r = armarCadena({ intencion: 'charla', clavesPropias: sinClaves, pesadosDisponibles: true });
  assert.deepEqual(ids(r), ['groq:openai/gpt-oss-20b', 'gemini:gemini-3.5-flash-lite', 'cloudflare:@cf/google/gemma-4-26b-a4b-it']);
  assert.equal(r.motivo, 'para responder rápido');
  assert.deepEqual(r.cadena[0], { id: 'groq:openai/gpt-oss-20b', proveedor: 'groq', modelo: 'openai/gpt-oss-20b', casa: true });
});

test('cadena de razonar', () => {
  const r = armarCadena({ intencion: 'razonar', clavesPropias: sinClaves, pesadosDisponibles: true });
  assert.deepEqual(ids(r), ['groq:openai/gpt-oss-120b', 'gemini:gemini-3.8-flash', 'cloudflare:@cf/deepseek-ai/deepseek-v4.1-flash-1017']);
  assert.equal(r.motivo, 'porque pide pensar más');
});

test('cadena de código sin claves propias', () => {
  const r = armarCadena({ intencion: 'codigo', clavesPropias: sinClaves, pesadosDisponibles: true });
  assert.deepEqual(ids(r), ['cloudflare:@cf/moonshotai/kimi-k2.7-code', 'groq:openai/gpt-oss-120b', 'cloudflare:@cf/deepseek-ai/deepseek-v4.1-flash-1017']);
  assert.equal(r.motivo, 'porque es código');
});

test('con clave propia de deepseek, código empieza por deepseek', () => {
  const r = armarCadena({ intencion: 'codigo', clavesPropias: new Set(['deepseek']), pesadosDisponibles: true });
  assert.deepEqual(r.cadena[0], { id: 'deepseek:deepseek-flash', proveedor: 'deepseek', modelo: 'deepseek-flash', casa: false });
  assert.equal(r.cadena.length, 4);
});

test('respeta el orden de prioridad de proveedores propios', () => {
  const r = armarCadena({ intencion: 'codigo', clavesPropias: new Set(['nvidia', 'openai']), pesadosDisponibles: true });
  assert.equal(r.cadena[0].proveedor, 'openai');
});

test('sin pesados disponibles, Kimi no aparece', () => {
  const r = armarCadena({ intencion: 'codigo', clavesPropias: sinClaves, pesadosDisponibles: false });
  assert.ok(!ids(r).some((i) => i.includes('kimi')));
  assert.equal(r.cadena.length, 2);
});

test('nunca se cuela un pesado de la casa sin pesadosDisponibles ni un id fuera del catálogo', () => {
  const casa = new Map(CATALOGO.map((m) => [m.id, m]));
  for (const intencion of ['codigo', 'razonar', 'charla']) {
    for (const pesados of [true, false]) {
      const r = armarCadena({ intencion, clavesPropias: sinClaves, pesadosDisponibles: pesados });
      for (const c of r.cadena) {
        assert.ok(casa.has(c.id), c.id);
        if (!pesados) assert.equal(casa.get(c.id).pesado, false, c.id);
      }
    }
  }
});

const env = () => crearEntorno();
const respuesta = (palabra, ok = true) => async () => ({
  ok, status: ok ? 200 : 500, json: async () => ({ choices: [{ message: { content: palabra } }] }),
});

test('clasificarConIA devuelve codigo si Groq contesta "codigo"', async () => {
  let pedido;
  const f = async (url, init) => { pedido = { url, init }; return respuesta('codigo')(); };
  assert.equal(await clasificarConIA('hola', env(), f), 'codigo');
  assert.equal(pedido.url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(pedido.init.headers.Authorization, 'Bearer gsk_prueba');
  const cuerpo = JSON.parse(pedido.init.body);
  assert.equal(cuerpo.stream, false);
  assert.equal(cuerpo.model, 'openai/gpt-oss-20b');
  assert.equal(cuerpo.max_tokens, 64);
  assert.equal(cuerpo.reasoning_effort, 'low');
});

test('clasificarConIA normaliza acentos, mayúsculas y puntuación', async () => {
  assert.equal(await clasificarConIA('x', env(), respuesta(' Código. ')), 'codigo');
  assert.equal(await clasificarConIA('x', env(), respuesta('RAZONAR\n')), 'razonar');
});

test('clasificarConIA da charla ante respuesta rara, error HTTP o excepción', async () => {
  assert.equal(await clasificarConIA('x', env(), respuesta('quizás')), 'charla');
  assert.equal(await clasificarConIA('x', env(), respuesta('codigo', false)), 'charla');
  assert.equal(await clasificarConIA('x', env(), async () => { throw new Error('red'); }), 'charla');
});

test('clasificarConIA devuelve charla si Groq tarda más de 1,5 s', async () => {
  let senal;
  const f = (url, init) => { senal = init.signal; return new Promise(() => {}); };
  const t0 = Date.now();
  assert.equal(await clasificarConIA('x', env(), f), 'charla');
  assert.ok(Date.now() - t0 < 2500);
  assert.equal(senal.aborted, true);
});

test('los patrones de código respetan límites de palabra', () => {
  assert.notEqual(detectarIntencion('first class seats'), 'codigo');
  assert.notEqual(detectarIntencion('please select one'), 'codigo');
  assert.equal(detectarIntencion('hola, ¿cómo andás?'), 'charla');
  assert.equal(detectarIntencion('def hola():'), 'codigo');
});
