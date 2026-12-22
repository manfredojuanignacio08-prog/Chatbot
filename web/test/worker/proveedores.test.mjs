import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearEntorno } from '../ayudas/entorno.mjs';
import { ErrorProveedor, aMensajesOpenAI, pedir } from '../../src/proveedores.js';

const mensajes = [
  { rol: 'usuario', texto: 'hola' },
  { rol: 'asistente', texto: 'qué tal' },
  { rol: 'usuario', texto: 'bien' },
];

function fetchQueGuarda(respuesta) {
  const llamadas = [];
  const fetchImpl = async (url, init) => {
    llamadas.push({ url, init });
    return typeof respuesta === 'function' ? respuesta() : respuesta;
  };
  return { llamadas, fetchImpl };
}

const sse = () => new Response('data: {"x":1}\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } });

test('aMensajesOpenAI: sistema primero solo si hay, y roles traducidos', () => {
  assert.deepEqual(aMensajesOpenAI('', mensajes.slice(0, 2)), [
    { role: 'user', content: 'hola' },
    { role: 'assistant', content: 'qué tal' },
  ]);
  assert.deepEqual(aMensajesOpenAI('sé breve', mensajes.slice(0, 1)), [
    { role: 'system', content: 'sé breve' },
    { role: 'user', content: 'hola' },
  ]);
});

test('OpenAI compatible: URL, Bearer, stream true y max_tokens', async () => {
  const { llamadas, fetchImpl } = fetchQueGuarda(sse());
  const env = crearEntorno();
  await pedir({
    proveedor: 'groq', clave: 'gsk_x', modelo: 'llama-x', sistema: 'sé breve', mensajes, maxTokens: 512, env, fetchImpl,
  });
  assert.equal(llamadas.length, 1);
  const { url, init } = llamadas[0];
  assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.authorization ?? init.headers.Authorization, 'Bearer gsk_x');
  const cuerpo = JSON.parse(init.body);
  assert.equal(cuerpo.model, 'llama-x');
  assert.equal(cuerpo.stream, true);
  assert.equal(cuerpo.max_tokens, 512);
  assert.equal(cuerpo.messages[0].role, 'system');
  assert.equal(cuerpo.messages.length, 4);
});

test('los modelos que piensan en Groq piden el razonamiento aparte, nunca entre etiquetas en el texto; GPT-OSS y los demás no llevan nada extra', async () => {
  const cuerpoDe = async (proveedor, modelo) => {
    const { llamadas, fetchImpl } = fetchQueGuarda(sse());
    await pedir({ proveedor, clave: 'k', modelo, sistema: 's', mensajes, maxTokens: 2048, env: crearEntorno(), fetchImpl });
    return JSON.parse(llamadas[0].init.body);
  };
  for (const [proveedor, modelo] of [
    ['groq', 'qwen/qwen3.8-27b'], ['groq-propia', 'qwen/qwen3.8-27b'],
    ['groq-propia', 'minimaxai/minimax-m2.7'], ['groq-propia', 'meta-models/muse-spark-open'],
  ]) {
    const cuerpo = await cuerpoDe(proveedor, modelo);
    assert.equal(cuerpo.reasoning_format, 'parsed', `${proveedor} ${modelo}`);
    assert.equal(cuerpo.stream, true);
    assert.equal(cuerpo.max_tokens, 2048);
  }
  for (const [proveedor, modelo] of [['groq', 'openai/gpt-oss-20b'], ['groq-propia', 'openai/gpt-oss-120b'], ['groq-propia', 'openai/gpt-oss-safeguard-20b'], ['openrouter', 'qwen/qwen3.8-27b'], ['google', 'gemini-3.8-flash']]) {
    assert.deepEqual(Object.keys(await cuerpoDe(proveedor, modelo)).sort(), ['max_tokens', 'messages', 'model', 'stream'], modelo);
  }
});

test('Anthropic: x-api-key, anthropic-version y system aparte', async () => {
  const { llamadas, fetchImpl } = fetchQueGuarda(sse());
  const env = crearEntorno();
  await pedir({
    proveedor: 'anthropic', clave: 'sk-ant-x', modelo: 'claude-x', sistema: 'sé breve', mensajes, maxTokens: 256, env, fetchImpl,
  });
  const { url, init } = llamadas[0];
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.equal(init.headers['x-api-key'], 'sk-ant-x');
  assert.equal(init.headers['anthropic-version'], '2023-06-01');
  const cuerpo = JSON.parse(init.body);
  assert.equal(cuerpo.system, 'sé breve');
  assert.equal(cuerpo.stream, true);
  assert.equal(cuerpo.max_tokens, 256);
  assert.equal(cuerpo.model, 'claude-x');
  assert.ok(cuerpo.messages.every((m) => m.role !== 'system'));
  assert.equal(cuerpo.messages.length, 3);
});

test('Anthropic: sin sistema se omite el campo', async () => {
  const { llamadas, fetchImpl } = fetchQueGuarda(sse());
  await pedir({
    proveedor: 'anthropic', clave: 'k', modelo: 'm', sistema: '', mensajes, maxTokens: 10, env: crearEntorno(), fetchImpl,
  });
  assert.equal('system' in JSON.parse(llamadas[0].init.body), false);
});

test('Workers AI: llama a ai.run con el id @cf completo', async () => {
  const pedidos = [];
  const ai = {
    run: async (modelo, opciones) => {
      pedidos.push({ modelo, opciones });
      return new Response('data: {"x":1}\n\n').body;
    },
  };
  const env = crearEntorno({ ai });
  const r = await pedir({
    proveedor: 'cloudflare', clave: null, modelo: '@cf/meta/llama-3.1-8b-instruct', sistema: 's', mensajes, maxTokens: 100, env,
  });
  assert.equal(pedidos[0].modelo, '@cf/meta/llama-3.1-8b-instruct');
  assert.equal(pedidos[0].opciones.stream, true);
  assert.equal(pedidos[0].opciones.max_tokens, 100);
  assert.equal(pedidos[0].opciones.messages[0].role, 'system');
  assert.equal(r.headers.get('content-type'), 'text/event-stream');
  assert.equal(await r.text(), 'data: {"x":1}\n\n');
});

test('Workers AI: si run lanza, ErrorProveedor cloudflare con estado 0', async () => {
  const env = crearEntorno({ ai: { run: async () => { throw new Error('sin cupo'); } } });
  await assert.rejects(
    pedir({ proveedor: 'cloudflare', modelo: '@cf/x', sistema: '', mensajes, maxTokens: 1, env }),
    (e) => e instanceof ErrorProveedor && e.proveedor === 'cloudflare' && e.estado === 0 && e.detalle === 'sin cupo',
  );
});

test('un 429 se convierte en ErrorProveedor con estado 429', async () => {
  const { fetchImpl } = fetchQueGuarda(() => new Response('x'.repeat(1000), { status: 429, statusText: 'Too Many' }));
  await assert.rejects(
    pedir({ proveedor: 'groq', clave: 'gsk_secreta', modelo: 'm', sistema: '', mensajes, maxTokens: 1, env: crearEntorno(), fetchImpl }),
    (e) => {
      assert.ok(e instanceof ErrorProveedor);
      assert.equal(e.proveedor, 'groq');
      assert.equal(e.estado, 429);
      assert.equal(e.detalle.length, 300);
      assert.ok(!e.detalle.includes('gsk_secreta'));
      return true;
    },
  );
});

test('una caída de red se convierte en ErrorProveedor con estado 0', async () => {
  const fetchImpl = async () => { throw new TypeError('fallo de red'); };
  await assert.rejects(
    pedir({ proveedor: 'google', clave: 'k', modelo: 'm', sistema: '', mensajes, maxTokens: 1, env: crearEntorno(), fetchImpl }),
    (e) => e instanceof ErrorProveedor && e.estado === 0 && e.proveedor === 'google' && e.detalle === 'fallo de red',
  );
});

test('el cuerpo sale idéntico', async () => {
  const { fetchImpl } = fetchQueGuarda(sse());
  const r = await pedir({
    proveedor: 'groq', clave: 'k', modelo: 'm', sistema: '', mensajes, maxTokens: 1, env: crearEntorno(), fetchImpl,
  });
  assert.equal(await r.text(), 'data: {"x":1}\n\n');
});

test('proveedor desconocido es un Error común', async () => {
  await assert.rejects(
    pedir({ proveedor: 'nadie', clave: 'k', modelo: 'm', sistema: '', mensajes, maxTokens: 1, env: crearEntorno() }),
    (e) => e instanceof Error && !(e instanceof ErrorProveedor),
  );
});

test('Workers AI: un error con status 404 y code 5007 igual da estado 0', async () => {
  const error = Object.assign(new Error('modelo retirado'), { status: 404, code: 5007 });
  const env = crearEntorno({ ai: { run: async () => { throw error; } } });
  await assert.rejects(
    pedir({ proveedor: 'cloudflare', modelo: '@cf/x', sistema: '', mensajes, maxTokens: 1, env }),
    (e) => e instanceof ErrorProveedor && e.proveedor === 'cloudflare' && e.estado === 0,
  );
});

test('cada error dice si es por falta de lugar (por hoy o por el momento), si la IA ya no está gratis, si no cuenta o si es una falla', async () => {
  const limiteDe = async (proveedor, estado, texto) => {
    const env = crearEntorno({ ai: { run: async () => { throw new Error(texto); } } });
    const fetchImpl = async () => new Response(texto, { status: estado });
    const e = await pedir({ proveedor, clave: 'k', modelo: 'm', sistema: '', mensajes, maxTokens: 1, env, fetchImpl }).catch((x) => x);
    assert.ok(e instanceof ErrorProveedor);
    return e.limite;
  };
  // Groq: 429.
  assert.equal(await limiteDe('groq', 429, 'Rate limit reached for model `x` on requests per minute (RPM): Limit 10'), 'momento');
  // El cupo diario de Groq se va reponiendo de a poco, no a una hora: también es "por el momento".
  assert.equal(await limiteDe('groq', 429, 'Rate limit reached for model `x` on tokens per day (TPD): Limit 200000'), 'momento');
  assert.equal(await limiteDe('groq', 429, ''), 'momento');
  // Workers AI no trae estado: el código está en el texto. https://developers.cloudflare.com/workers-ai/platform/errors/
  assert.equal(await limiteDe('cloudflare', 0, '3036: You have used up your daily free allocation of 10,000 neurons.'), 'dia');
  assert.equal(await limiteDe('cloudflare', 0, 'AiError: 3040: Capacity temporarily exceeded, please try again.'), 'momento');
  // No es falta de lugar, pero tampoco una IA caída: no entra en la cuenta.
  assert.equal(await limiteDe('groq', 413, 'Request too large'), 'no-cuenta');
  assert.equal(await limiteDe('cloudflare', 0, '3006: Request is too large'), 'no-cuenta');
  // Ya no está gratis: la retiraron o la pasaron al plan pago.
  assert.equal(await limiteDe('cloudflare', 0, '5035: This model requires a Workers Paid plan.'), 'retirada');
  assert.equal(await limiteDe('cloudflare', 0, 'AiError: 5028: x was deprecated on 2026-11-20.'), 'retirada');
  assert.equal(await limiteDe('cloudflare', 0, '5007: No such model @cf/x or task'), 'retirada');
  assert.equal(await limiteDe('cloudflare', 0, '3042: The model name is invalid'), 'retirada');
  assert.equal(await limiteDe('groq', 404, 'The model `x` does not exist or you do not have access to it.'), 'retirada');
  assert.equal(await limiteDe('groq', 400, 'The model `x` has been decommissioned'), 'retirada');
  assert.equal(await limiteDe('groq', 400, 'otra cosa'), null);
  for (const [p, e, x] of [['groq', 500, 'x'], ['groq', 503, 'over capacity'], ['groq', 401, 'x'], ['cloudflare', 0, 'caído']]) {
    assert.equal(await limiteDe(p, e, x), null, `${p} ${e} ${x}`);
  }
});

test('GLM 4.7 Flash y Gemma 4 van sin pensar: no pueden mezclarlo con el texto ni gastar en eso el tope de la respuesta; los demás de Cloudflare no llevan nada extra', async () => {
  const opcionesDe = async (modelo) => {
    let opciones;
    const env = crearEntorno({ ai: { run: async (_, o) => { opciones = o; return sse().body; } } });
    await pedir({ proveedor: 'cloudflare', modelo, sistema: 's', mensajes, maxTokens: 2048, env });
    return opciones;
  };
  for (const modelo of ['@cf/zai-org/glm-4.7-flash', '@cf/google/gemma-4-26b-a4b-it']) {
    const opciones = await opcionesDe(modelo);
    assert.deepEqual(opciones.chat_template_kwargs, { enable_thinking: false }, modelo);
    assert.equal(opciones.max_tokens, 2048);
  }
  for (const modelo of ['@cf/openai/gpt-oss-20b', '@cf/openai/gpt-oss-120b', '@cf/mistralai/mistral-small-3.1-24b-instruct']) {
    assert.deepEqual(Object.keys(await opcionesDe(modelo)).sort(), ['max_tokens', 'messages', 'stream'], modelo);
  }
});

test('de retry-after sale una espera en segundos solo si es razonable', async () => {
  const esperaDe = async (valor) => {
    const fetchImpl = async () => new Response('x', { status: 429, headers: valor == null ? {} : { 'retry-after': valor } });
    const e = await pedir({ proveedor: 'groq', clave: 'k', modelo: 'm', sistema: '', mensajes, maxTokens: 1, env: crearEntorno(), fetchImpl }).catch((x) => x);
    return e.espera;
  };
  assert.equal(await esperaDe('864'), 864);
  assert.equal(await esperaDe('7.66'), 7.66);
  assert.equal(await esperaDe('86400'), 86400);
  for (const raro of [null, '', '0', '-5', '86401', 'Infinity', 'NaN', 'Wed, 21 Oct 2026 07:28:00 GMT', '<b>1</b>', '1e99']) assert.equal(await esperaDe(raro), null, String(raro));
});

test('Workers AI recibe la señal, y si se corta no se espera a que termine', async () => {
  const control = new AbortController();
  let senal;
  const env = crearEntorno({ ai: { run: (_, __, opciones) => { senal = opciones.signal; return new Promise(() => {}); } } });
  const p = pedir({ proveedor: 'cloudflare', modelo: '@cf/x', sistema: '', mensajes, maxTokens: 1, env, signal: control.signal });
  setTimeout(() => control.abort(), 20);
  await assert.rejects(p, (e) => e instanceof ErrorProveedor && e.limite === null);
  assert.equal(senal.aborted, true);
});
