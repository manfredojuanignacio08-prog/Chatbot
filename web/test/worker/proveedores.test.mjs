import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearEntorno } from '../ayudas/entorno.mjs';
import { PROVEEDORES } from '../../src/modelos.js';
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

test('OpenAI compatible: URL, Bearer, stream true y el tope de la respuesta', async () => {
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
  assert.equal(cuerpo.max_completion_tokens, 512);
  assert.equal('max_tokens' in cuerpo, false);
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
    assert.equal(cuerpo.max_completion_tokens, 2048);
  }
  for (const [proveedor, modelo] of [['groq', 'openai/gpt-oss-20b'], ['groq-propia', 'openai/gpt-oss-120b'], ['groq-propia', 'openai/gpt-oss-safeguard-20b'], ['openrouter', 'qwen/qwen3.8-27b'], ['google', 'gemini-3.8-flash']]) {
    assert.deepEqual(Object.keys(await cuerpoDe(proveedor, modelo)).sort(), [PROVEEDORES[proveedor].tope, 'messages', 'model', 'stream'], modelo);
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

test('cada proveedor recibe el tope de la respuesta en el parámetro que documenta, y nunca los dos', async () => {
  // Revisado en la documentación oficial de cada uno el 2026-12-22 (las direcciones están en modelos.js).
  const nuevos = ['alibaba', 'cerebras', 'groq', 'groq-propia', 'minimax', 'moonshot', 'openai', 'perplexity', 'xai'];
  for (const [id, p] of Object.entries(PROVEEDORES).filter(([, x]) => x.tipo !== 'workers-ai')) {
    const { llamadas, fetchImpl } = fetchQueGuarda(sse());
    await pedir({ proveedor: id, clave: 'k', modelo: 'm', sistema: 's', mensajes, maxTokens: 777, env: crearEntorno(), fetchImpl });
    const cuerpo = JSON.parse(llamadas[0].init.body);
    const [va, no] = nuevos.includes(id) ? ['max_completion_tokens', 'max_tokens'] : ['max_tokens', 'max_completion_tokens'];
    assert.equal(p.tope, va, id);
    assert.equal(cuerpo[va], 777, id);
    assert.equal(no in cuerpo, false, id);
  }
});

test('el motivo de una falla de clave propia sale de lo que contesta cada proveedor', async () => {
  const motivoDe = async (estado, cuerpo) => {
    const fetchImpl = async () => new Response(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo), { status: estado });
    return (await pedir({ proveedor: 'openai', clave: 'k', modelo: 'm', sistema: '', mensajes, maxTokens: 1, env: crearEntorno(), fetchImpl }).catch((e) => e)).motivo;
  };
  const err = (message, extra = {}) => ({ error: { message, ...extra } });
  const largo = 'x'.repeat(400);
  for (const [motivo, casos] of Object.entries({
    clave: [
      [401, err('Incorrect API key provided')], [401, ''], [403, ''], [403, err('Forbidden')],
      [400, err('API key not valid. Please pass a valid API key.', { status: 'INVALID_ARGUMENT' })], // Google
      [400, err('Incorrect API key provided: xa***. You can obtain an API key from https://console.x.ai.')], // xAI
    ],
    sinCredito: [
      [402, ''], [402, err('Insufficient Balance')], // DeepSeek, OpenRouter, Hugging Face, Together, Perplexity
      [429, err('You exceeded your current quota, please check your plan and billing details.', { code: 'insufficient_quota' })], // OpenAI
      [429, err(largo, { type: 'insufficient_quota', code: 'credit_balance_exhausted' })],
      [400, err('Your credit balance is too low to access the Anthropic API.')], // Anthropic
      [429, err('Your account is suspended', { type: 'exceeded_current_quota_error' })], // Moonshot
      [429, err('Insufficient balance or no resource package. Please recharge.', { code: '1113' })], // Z.ai
      [403, err('Your newly created team doesn\'t have any credits yet.')], // xAI
      [403, err('The free quota has been exhausted.', { code: 'AllocationQuota.FreeTierOnly' })], // Alibaba
      [429, err('Your prepayment credits are depleted.')], // Google
    ],
    limite: [
      [429, ''], [429, err('Rate limit reached for requests')],
      [429, err('You exceeded your current quota, please check your plan and billing details.', { status: 'RESOURCE_EXHAUSTED' })], // Google gratis
      [413, err('Request too large for model on tokens per minute (TPM): Limit 8000, Requested 9000')], // Groq
    ],
    modeloNoDisponible: [
      [404, ''], [410, ''], [404, err('The model `x` does not exist or you do not have access to it.')],
      [403, err('Project `p` does not have access to model `x`', { code: 'model_not_found' })],
      [400, err('Unknown Model, please check the model code.', { code: '1211' })], [400, err('x is not a valid model ID')],
      [400, err('The model `x` has been decommissioned')], [400, err('The requested model is not supported by any provider', { code: 'model_not_supported' })],
    ],
    otro: [
      [500, ''], [503, err('overloaded')], [529, ''], [400, err('messages: roles must alternate')], [413, ''], [422, 'x'],
      [403, err('Country, region, or territory not supported', { code: 'unsupported_country_region_territory' })],
      [403, err('Your chosen model requires moderation and your input was flagged')],
    ],
  })) for (const [estado, cuerpo] of casos) assert.equal(await motivoDe(estado, cuerpo), motivo, `${estado} ${JSON.stringify(cuerpo).slice(0, 90)}`);
});
