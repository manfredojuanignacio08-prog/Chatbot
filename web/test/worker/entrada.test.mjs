// Lo que entra al Worker: de quién es el pedido (IPv4 e IPv6), desde dónde llega, cuánto pesa y con qué forma.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../src/index.js';
import { redDe } from '../../src/cupo.js';
import { unirRoles } from '../../src/chat.js';
import { crearEntorno } from '../ayudas/entorno.mjs';

const SSE = 'data: {"choices":[{"delta":{"content":"hola"}}]}\n\ndata: [DONE]\n\n';
const JSON_ = { 'content-type': 'application/json' };

function entorno() {
  const llamadas = [];
  const env = crearEntorno({ fetchSimulado: async (url, init) => { llamadas.push(JSON.parse(init.body)); return new Response(SSE); } });
  return { env, llamadas };
}
const post = (cuerpo, encabezados = JSON_, ruta = '/api/chat') => new Request(`https://q.test${ruta}`, {
  method: 'POST', headers: encabezados, body: typeof cuerpo === 'string' || cuerpo instanceof ReadableStream ? cuerpo : JSON.stringify(cuerpo), duplex: 'half',
});
const chat = (mensajes, extra = {}) => ({ modelo: 'groq:openai/gpt-oss-20b', mensajes, ...extra });
const de = (rol) => (texto) => ({ rol, texto });
const u = de('usuario');
const a = de('asistente');
const filasDeCupos = async (env) => (await env.DB.prepare('SELECT COUNT(*) AS c FROM cupos').first()).c;

// ---- de quién es ----

test('una IPv6 cuenta por su red /64; una IPv4, entera', () => {
  for (const [ip, red] of [
    ['203.0.113.7', '203.0.113.7'],
    [' 203.0.113.7 ', '203.0.113.7'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:DB8:0001:0002:ffff:ffff:ffff:ffff', '2001:db8:1:2::/64'],
    ['2001:db8:1:2::', '2001:db8:1:2::/64'],
    ['2001:db8:1:2::1', '2001:db8:1:2::/64'],
    ['2001:db8:1:3::1', '2001:db8:1:3::/64'],
    // Los "::" que caen adentro de la red se completan con ceros.
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['2001:db8::2:3:4:5:6', '2001:db8:0:2::/64'],
    ['2001::1:2:3:4:5:6', '2001:0:1:2::/64'],
    ['::1', '0:0:0:0::/64'],
    ['::', '0:0:0:0::/64'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64'],
    // Una IPv4 escrita como IPv6 es la misma persona que esa IPv4.
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['::FFFF:cb00:7107', '203.0.113.7'],
    ['0:0:0:0:0:ffff:203.0.113.7', '203.0.113.7'],
    ['64:ff9b:1:2::203.0.113.7', '64:ff9b:1:2::/64'],
  ]) assert.equal(redDe(ip), red, ip);
});

test('una IP rara o que falta va toda a la misma cuenta: nadie gana identidades con eso', () => {
  for (const ip of [null, undefined, '', '  ', 'hola', '1.2.3', '1.2.3.4.5', '256.1.1.1', '1.2.3.04', ':', ':::', '1::2::3', '1:2:3:4:5:6:7', '1:2:3:4:5:6:7:8:9',
    '1:2:3:4:5:6:7:8::', '12345::1', 'g::1', '::1.2.3', '1.2.3.4::', '::ffff:1.2.3.4:5', `${'1:'.repeat(5000)}1`]) {
    assert.equal(redDe(ip), 'sin-ip', String(ip).slice(0, 30));
  }
});

test('60 direcciones de la misma /64 comparten un solo cupo de 40; otra /64 tiene el suyo', async () => {
  const { env } = entorno();
  const estados = [];
  for (let i = 1; i <= 60; i++) {
    const r = await worker.fetch(post(chat([u('hola')]), { ...JSON_, 'cf-connecting-ip': `2001:db8:1:2::${i.toString(16)}` }), env, {});
    await r.text();
    estados.push(r.status);
  }
  assert.equal(estados.filter((e) => e === 200).length, 40);
  assert.equal(estados.filter((e) => e === 429).length, 20);
  const otra = await worker.fetch(post(chat([u('hola')]), { ...JSON_, 'cf-connecting-ip': '2001:db8:1:3::1' }), env, {});
  assert.equal(otra.status, 200);
  // Los otros contadores usan el mismo código: 10 comentarios por /64.
  const comentar = (i) => worker.fetch(post({ tipo: 'general', texto: 'x' }, { ...JSON_, 'cf-connecting-ip': `2001:db8:9:9:${i}::1` }, '/api/comentario'), env, {});
  for (let i = 1; i <= 10; i++) assert.equal((await comentar(i)).status, 201);
  assert.equal((await comentar(11)).status, 429);
});

// ---- desde dónde llega ----

const RUTAS_POST = [
  ['/api/chat', chat([u('hola')]), 200],
  ['/api/comentario', { tipo: 'general', texto: 'anda bien' }, 201],
  ['/api/plugins/github', { url: 'no es un link' }, 400],
];

test('un POST desde otro sitio responde 403 "origen" y no gasta ni guarda nada', async () => {
  for (const [ruta, cuerpo] of RUTAS_POST) {
    for (const encabezados of [
      { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { 'sec-fetch-site': 'none' }, { 'sec-fetch-site': '' },
      { origin: 'https://malo.example' }, { origin: 'http://q.test' }, { origin: 'https://q.test:8443' }, { origin: 'null' }, { origin: 'https://q.test.malo.example' },
      { origin: 'https://malo.example', 'sec-fetch-site': 'same-origin' }, { origin: 'https://q.test', 'sec-fetch-site': 'cross-site' },
      { origin: 'https://malo.example', 'content-type': 'text/plain' },
    ]) {
      const { env, llamadas } = entorno();
      const r = await worker.fetch(post(cuerpo, { ...JSON_, ...encabezados }, ruta), env, {});
      assert.equal(r.status, 403, `${ruta} ${JSON.stringify(encabezados)}`);
      assert.equal((await r.json()).error, 'origen');
      assert.equal(r.headers.get('access-control-allow-origin'), null);
      assert.equal(llamadas.length, 0);
      assert.equal(await filasDeCupos(env), 0);
    }
  }
});

test('un POST de la app (mismo origen) y uno sin esos encabezados pasan', async () => {
  for (const [ruta, cuerpo, estado] of RUTAS_POST) {
    for (const encabezados of [{ origin: 'https://q.test', 'sec-fetch-site': 'same-origin' }, { origin: 'https://q.test' }, {},
      // Con una política de referencia no-referrer, un navegador puede mandar Origin: null en un pedido de la propia página.
      { origin: 'null', 'sec-fetch-site': 'same-origin' }, { 'content-type': 'application/json; charset=utf-8' }, { 'content-type': 'Application/JSON' }]) {
      const r = await worker.fetch(post(cuerpo, { ...JSON_, ...encabezados }, ruta), entorno().env, {});
      assert.equal(r.status, estado, `${ruta} ${JSON.stringify(encabezados)}`);
    }
  }
});

test('un POST que no es application/json responde 415 sin gastar nada', async () => {
  for (const [ruta, cuerpo] of RUTAS_POST) {
    for (const tipo of ['text/plain', 'application/x-www-form-urlencoded', 'text/plain; x=application/json', 'application/jsonp', 'multipart/form-data; boundary=x']) {
      const { env, llamadas } = entorno();
      const r = await worker.fetch(post(cuerpo, { 'content-type': tipo }, ruta), env, {});
      assert.equal(r.status, 415, `${ruta} ${tipo}`);
      assert.equal((await r.json()).error, 'entrada');
      assert.equal(llamadas.length, 0);
      assert.equal(await filasDeCupos(env), 0);
    }
  }
});

// ---- cuánto pesa ----

// Un cuerpo que llega de a poco, sin content-length: cuenta cuánto se llegó a leer.
function goteo(trozo, veces) {
  let leidos = 0;
  let soltado = false;
  const cuerpo = new ReadableStream({
    pull(c) { if (leidos >= veces) c.close(); else { leidos += 1; c.enqueue(trozo); } },
    cancel() { soltado = true; },
  }, { highWaterMark: 0 });
  return { cuerpo, leidos: () => leidos, soltado: () => soltado };
}

test('más de 1 MB responde 413 "tamano" sin leer el resto, diga lo que diga content-length', async () => {
  const { env, llamadas } = entorno();
  const g = goteo(new Uint8Array(64 * 1024).fill(32), 1000);
  const r = await worker.fetch(post(g.cuerpo, { ...JSON_, 'content-length': '10' }), env, {});
  assert.equal(r.status, 413);
  assert.equal((await r.json()).error, 'tamano');
  assert.ok(g.leidos() <= 18, `leyó ${g.leidos()} trozos de 64 KB`);
  assert.equal(g.soltado(), true);
  // Si ya lo declara grande, ni se empieza a leer.
  const h = goteo(new Uint8Array(1024), 10);
  assert.equal((await worker.fetch(post(h.cuerpo, { ...JSON_, 'content-length': '5000000' }), env, {})).status, 413);
  assert.equal(h.leidos(), 0);
  // En bytes: 600.000 "é" son 1,2 MB.
  assert.equal((await worker.fetch(post(chat([u('é'.repeat(600_000))])), env, {})).status, 413);
  assert.equal(llamadas.length, 0);
  assert.equal(await filasDeCupos(env), 0);
  // Lo más grande que manda la app entra: 60.000 caracteres de chat, 24.000 de plugins y 4.000 de instrucciones.
  const maximo = chat([a('ok'), ...Array.from({ length: 6 }, () => u('你'.repeat(10_000)))], {
    instrucciones: '你'.repeat(4000), plugins: [{ nombre: 'a', instrucciones: '你'.repeat(12_000) }, { nombre: 'b', instrucciones: '你'.repeat(12_000) }],
  });
  assert.equal((await worker.fetch(post(maximo), env, {})).status, 200);
});

test('de un chat larguísimo se usan los últimos 200 mensajes, y se avisa', async () => {
  const { env, llamadas } = entorno();
  const mensajes = Array.from({ length: 20_001 }, (_, i) => (i % 2 ? a(`a${i}`) : u(`u${i}`)));
  const r = await worker.fetch(post(chat(mensajes)), env, {});
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-quantum-recortado'), '1');
  const van = llamadas[0].messages.slice(1);
  // De los 200 sale el primero, que es del asistente.
  assert.equal(van.length, 199);
  assert.deepEqual([van[0].content, van.at(-1).content], ['u19802', 'u20000']);
  // Con 200 justos no se avisa nada.
  const justos = await worker.fetch(post(chat(mensajes.slice(-201, -1).reverse())), env, {});
  assert.equal(justos.status, 200);
  assert.equal(justos.headers.get('x-quantum-recortado'), null);
  // Lo que queda afuera ni se mira.
  assert.equal((await worker.fetch(post(chat([null, 7, ...mensajes.slice(-200)])), env, {})).status, 200);
});

test('un último mensaje vacío o solo con espacios responde 400 y no gasta nada', async () => {
  for (const texto of ['', '   ', '\n\t \u00a0\u2003', `hola${' '.repeat(50_000)}`, '\u200b', ' \u200b\u200d\ufeff ', '\u2060\u00ad', '\u3164', '\u115f\u1160\uffa0', '\u2800', '\ufe0f', '\u0000\u0007', '\u{e0020}']) {
    const { env, llamadas } = entorno();
    const r = await worker.fetch(post(chat([u('antes'), a('sí'), u(texto)])), env, {});
    assert.equal(r.status, 400, JSON.stringify(texto.slice(0, 9)));
    assert.equal((await r.json()).error, 'entrada');
    assert.equal(llamadas.length, 0);
    assert.equal(await filasDeCupos(env), 0);
  }
});

test('un mensaje que no es solo invisible pasa: un emoji, un signo o una letra alcanzan', async () => {
  for (const texto of ['👍', '❤️', '👨‍👩‍👧', '?', '.', 'ñ', '\u200bhola', '好', 'ا']) {
    assert.equal((await worker.fetch(post(chat([u(texto)])), entorno().env, {})).status, 200, JSON.stringify(texto));
  }
});

test('la intención sale del texto ya recortado, no de lo que quedó afuera', async () => {
  const { env } = entorno();
  const r = await worker.fetch(post({ modelo: 'auto', mensajes: [u(`function rota() {} ${'bla '.repeat(12_500)}`)] }), env, {});
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-quantum-recortado'), '1');
  assert.equal(r.headers.get('x-quantum-intencion'), 'razonar');
});

test('un cuerpo hostil de hasta 1 MB se contesta sin quemar CPU', async () => {
  const relleno = (s) => s.repeat(Math.floor(950_000 / s.length));
  const casos = {
    'muchos mensajes rotos': `{"mensajes":[${relleno('{},')}{}]}`,
    'listas anidadas': `{"mensajes":${'['.repeat(400)}${']'.repeat(400)}}`,
    'modelo enorme': JSON.stringify({ modelo: relleno('a:'), mensajes: [u('hola')] }),
    'texto de signos': JSON.stringify({ modelo: 'auto', mensajes: [u(relleno('<¿?\n- ').slice(0, 500_000))] }),
    'texto de espacios': JSON.stringify({ modelo: 'auto', mensajes: [u(relleno(' \n').slice(0, 500_000))] }),
    'casi código': JSON.stringify({ modelo: 'auto', mensajes: [u(relleno('class a'))] }),
    'casi excel': JSON.stringify({ modelo: 'auto', mensajes: [u(relleno('excel '))] }),
    'casi una duda': JSON.stringify({ modelo: 'auto', mensajes: [u(relleno('compro o hacer '))] }),
    'casi una cuenta': JSON.stringify({ modelo: 'auto', mensajes: [u(relleno('1 cuant '))] }),
    'casi un pedido': JSON.stringify({ modelo: 'auto', mensajes: [u(relleno('hacer me un '))] }),
    'casi un arreglo': JSON.stringify({ modelo: 'auto', mensajes: [u(relleno('array('))] }),
    'una sola palabra': JSON.stringify({ modelo: 'auto', mensajes: [u(relleno('o'))] }),
    'plugins enormes': JSON.stringify({ mensajes: [u('hola')], plugins: [{ nombre: relleno(' '), instrucciones: 'x' }] }),
    'marcas sin fin': JSON.stringify({ modelo: 'auto', mensajes: [u('hola')], plugins: [{ nombre: 'x', instrucciones: '<p'.repeat(6000) }] }),
  };
  for (const [nombre, cuerpo] of Object.entries(casos)) {
    let mejor = Infinity;
    for (let i = 0; i < 5; i++) {
      const inicio = process.cpuUsage();
      const r = await worker.fetch(post(cuerpo), entorno().env, {});
      const { user } = process.cpuUsage(inicio);
      assert.ok([200, 400].includes(r.status), `${nombre}: ${r.status}`);
      mejor = Math.min(mejor, user / 1000);
    }
    assert.ok(mejor < 250, `${nombre}: ${mejor} ms`); // con holgura: lo que se cuida es que no crezca de más
  }
});

// ---- con qué forma llega a la IA ----

test('unirRoles junta los seguidos del mismo rol y saca lo vacío y el asistente del principio', () => {
  assert.deepEqual(unirRoles([u('a'), u('b')]), [u('a\n\nb')]);
  assert.deepEqual(unirRoles([a('x'), u('a'), a('b'), a('c'), u('d'), u('e'), u('f')]), [u('a'), a('b\n\nc'), u('d\n\ne\n\nf')]);
  assert.deepEqual(unirRoles([a('x'), a('y'), u('a')]), [u('a')]);
  // Una respuesta que terminó sin texto no viaja, y las dos preguntas quedan juntas.
  assert.deepEqual(unirRoles([u('a'), a(' \n'), u('b')]), [u('a\n\nb')]);
  const original = [u('a'), u('b')];
  unirRoles(original);
  assert.deepEqual(original, [u('a'), u('b')], 'no toca lo que recibe');
});

test('lo que recibe cualquier proveedor alterna usuario y asistente, y empieza por el usuario', async () => {
  const mensajes = [a('suelto'), u('uno'), u('dos'), a(''), u('tres'), a('sí'), a('y más'), u('cuatro'), u('cinco')];
  for (const [modelo, clave] of [['groq:openai/gpt-oss-20b'], ['mistral:m', 'mistral'], ['anthropic:c', 'anthropic']]) {
    const { env, llamadas } = entorno();
    const encabezados = clave ? { ...JSON_, 'x-quantum-claves': btoa(JSON.stringify({ [clave]: 'k' })) } : JSON_;
    assert.equal((await worker.fetch(post({ modelo, mensajes }, encabezados), env, {})).status, 200);
    assert.deepEqual(llamadas[0].messages.filter((m) => m.role !== 'system'), [
      { role: 'user', content: 'uno\n\ndos\n\ntres' }, { role: 'assistant', content: 'sí\n\ny más' }, { role: 'user', content: 'cuatro\n\ncinco' },
    ], modelo);
  }
});

test('el recorte no parte un emoji por la mitad', async () => {
  const { env, llamadas } = entorno();
  await worker.fetch(post({ modelo: 'mistral:m', mensajes: [u(`x${'😀'.repeat(24_100)}a`)] }, { ...JSON_, 'x-quantum-claves': btoa('{"mistral":"k"}') }), env, {});
  const texto = llamadas[0].messages.at(-1).content;
  assert.ok(texto.isWellFormed());
  assert.ok(texto.length <= 48_000 && texto.length > 47_990);
});
