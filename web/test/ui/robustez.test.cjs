'use strict';
// Lo que pasa cuando algo sale mal o es muy grande: los errores del Worker en palabras, sin lugar en el
// navegador, conversaciones y copias enormes, mensajes rotos, comparaciones que fallan, una edición abierta
// mientras llega otra respuesta, y los datos para compartir el link.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { iniciarServidor } = require('./servidor.cjs');
const { nuevoContexto } = require('./ayudas.cjs');

const GPT20 = 'groq:openai/gpt-oss-20b';
const GEMMA = 'cloudflare:@cf/google/gemma-4-26b-a4b-it';
const RENUEVA = '2026-12-23T00:00:00.000Z'; // las 21:00 en Buenos Aires
let servidor;
let navegador;
let CATALOGO;

before(async () => {
  const { catalogoPublico } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'src', 'modelos.js')).href);
  CATALOGO = catalogoPublico();
  servidor = await iniciarServidor();
  navegador = await chromium.launch();
});
after(async () => {
  await navegador?.close();
  await servidor?.cerrar();
});

const sse = (texto, mas = {}) => ({
  status: 200,
  headers: { 'content-type': 'text/event-stream', 'x-quantum-modelo': GPT20, 'x-quantum-motivo': 'para%20responder', 'x-quantum-intencion': 'charla', ...mas },
  body: `data: ${JSON.stringify({ choices: [{ delta: { content: texto } }] })}\n\ndata: [DONE]\n\n`,
});
const error = (estado, cuerpo) => ({ status: estado, contentType: 'application/json', body: JSON.stringify(cuerpo) });

// respuestas: (cuerpo, n) => lo que contesta /api/chat.
async function abrirApp(fn, { ancho = 1280, claves = null, respuestas = () => sse('Listo.'), hash = '', antes = null } = {}) {
  const contexto = await nuevoContexto(navegador, {
    viewport: { width: ancho, height: 800 }, reducedMotion: 'reduce', timezoneId: 'America/Argentina/Buenos_Aires', acceptDownloads: true,
  });
  try {
    if (claves) await contexto.addInitScript((c) => { try { localStorage.setItem('quantum.claves', c); } catch { /* */ } }, JSON.stringify(claves));
    const p = await contexto.newPage();
    p.setDefaultTimeout(8000);
    const errores = [];
    p.on('pageerror', (e) => errores.push(e.message));
    const pedidos = [];
    await p.route('**/api/modelos', (r) => r.fulfill({ json: CATALOGO }));
    await p.route('**/api/modelos-propios*', (r) => r.fulfill({ json: { modelos: [{ id: 'gpt-x', nombre: 'GPT X' }] } }));
    await p.route('**/api/cupo', (r) => r.fulfill({ json: { mensaje: { usados: 1, limite: 40 } } }));
    await p.route('**/api/chat', async (r) => {
      const cuerpo = JSON.parse(r.request().postData());
      pedidos.push(cuerpo);
      await r.fulfill(await respuestas(cuerpo, pedidos.length - 1));
    });
    if (antes) await antes(p);
    await p.goto(`${servidor.url}/${hash}`);
    await p.waitForFunction(() => document.querySelectorAll('#ias .ia').length > 0);
    await fn(p, { pedidos, errores });
  } finally {
    await contexto.close();
  }
}
const mandar = async (p, texto) => {
  await p.locator('#texto').fill(texto);
  await p.locator('#texto').press('Enter');
};
const libre = (p, n = 1) => p.waitForFunction((k) => document.querySelectorAll('#hilo .ia-msg').length >= k
  && document.querySelector('#mandar').getAttribute('aria-label') === 'Mandar' && !document.querySelector('#hilo [aria-busy="true"]'), n);
const sembrar = (p, chat) => p.evaluate(async (c) => { await (await (await import('/js/almacen.js')).almacenDeLaApp()).chats.guardar(c); }, chat);
const guardados = (p) => p.evaluate(async () => (await (await import('/js/almacen.js')).almacenDeLaApp()).chats.listar());
const irAlChat = async (p, id) => {
  await p.evaluate((x) => { location.hash = `#/chat/${x}`; }, id);
  await p.waitForFunction(() => document.querySelectorAll('#hilo > *').length > 0);
};

// ---- los errores del Worker ----

const CASOS = [
  ['cupo sin clave', 429, { error: 'cupo', renueva: RENUEVA }, null, /^Se terminó tu cupo gratis de hoy\.Se renueva a las 21:00\. Con tu propia clave podés seguir ahora\.$/, ['Agregá tu clave', 'Reintentar']],
  ['cupo con clave', 429, { error: 'cupo', renueva: RENUEVA }, { openai: 'sk-1' }, /Para seguir ahora, elegí un modelo de tu clave\.$/, ['Elegir modelo', 'Reintentar']],
  ['cupo y la clave falló', 429, { error: 'cupo', renueva: RENUEVA, propiaFallo: true }, { openai: 'sk-1' }, /Tu clave también falló: revisala para seguir ahora\.$/, ['Tus claves', 'Reintentar']],
  ['intentos', 429, { error: 'intentos', renueva: RENUEVA }, null, /^Llegaste al máximo de intentos de hoy con las IAs gratis\.También cuentan los que detuviste\. Podés seguir a las 21:00\. Con tu propia clave/, ['Agregá tu clave', 'Reintentar']],
  ['intentos con clave', 429, { error: 'intentos', renueva: RENUEVA }, { openai: 'sk-1' }, /Podés seguir a las 21:00\. Para seguir ahora, elegí un modelo de tu clave\.$/, ['Elegir modelo', 'Reintentar']],
  ['ritmo', 429, { error: 'ritmo' }, null, /^Vas muy rápido\.Esperá un minuto y reintentá\.$/, ['Reintentar']],
  ['tu parte', 503, { error: 'capacidad', hoy: true, renueva: RENUEVA, tuParte: true }, null, /^Ya usaste tu parte de hoy de las IAs que funcionan en Cloudflare\.A cada persona le toca una parte .*se renueva a las 21:00/, ['Probar con otro', 'Agregá tu clave']],
  ['tu parte, elegida a mano', 503, { error: 'capacidad', hoy: true, modelo: GEMMA, tuParte: true }, { openai: 'sk-1' }, /^Ya usaste tu parte de hoy de Gemma/, ['Probar con otro', 'Tus claves']],
  ['tu parte, con las demás llenas por el momento', 503, { error: 'capacidad', hoy: false, esperaMin: 5, tuParte: true }, null, /Las demás IAs gratis están llenas en este momento, .* Probá de nuevo en unos 5 minutos\./, ['Probar con otro', 'Reintentar', 'Agregá tu clave']],
  ['tu parte, una de Groq elegida a mano y llena', 503, { error: 'capacidad', hoy: false, esperaMin: 5, modelo: GPT20, tuParte: true }, null, /En Groq, esta IA está llena en este momento\. .*Podés probar con otra IA\. Probá de nuevo en unos 5 minutos\./, ['Probar con otro', 'Reintentar', 'Agregá tu clave']],
  ['la capacidad de todas', 503, { error: 'capacidad', hoy: true, renueva: RENUEVA }, null, /una sola para todas las personas/, ['Probar con otro', 'Agregá tu clave']],
  ['apagadas sin clave', 503, { error: 'apagadas' }, null, /^Las IAs gratis están apagadas por ahora\.Con tu propia clave podés seguir ahora\.$/, ['Agregá tu clave', 'Reintentar']],
  ['apagadas con clave', 503, { error: 'apagadas' }, { openai: 'sk-1' }, /Para seguir ahora, elegí un modelo de tu clave\.$/, ['Elegir modelo', 'Reintentar']],
  ['propia sin crédito', 502, { error: 'propia', proveedor: 'openai', motivo: 'sinCredito' }, { openai: 'sk-1' }, /^Tu cuenta de OpenAI no tiene crédito\.Cargá saldo en OpenAI/, ['Probar con otro', 'Reintentar']],
  ['propia al límite', 502, { error: 'propia', proveedor: 'openai', motivo: 'limite' }, { openai: 'sk-1' }, /^Tu clave de OpenAI llegó a su límite\.Esperá un rato/, ['Reintentar', 'Probar con otro']],
  ['propia sin ese modelo', 502, { error: 'propia', proveedor: 'openai', motivo: 'modeloNoDisponible' }, { openai: 'sk-1' }, /^Tu clave de OpenAI no puede usar ese modelo\.Elegí otro modelo de OpenAI\.$/, ['Elegir modelo', 'Probar con otro']],
  ['propia, otra cosa', 502, { error: 'propia', proveedor: 'openai', motivo: 'algo nuevo' }, { openai: 'sk-1' }, /^OpenAI no pudo responder con tu clave\./, ['Reintentar', 'Probar con otro']],
  ['clave propia de Groq al límite', 502, { error: 'propia', proveedor: 'groq-propia', motivo: 'limite' }, { 'groq-propia': 'gsk-1' }, /^Tu clave de Groq llegó a su límite\.Esperá un rato/, ['Reintentar', 'Probar con otro']],
  ['origen', 403, { error: 'origen' }, null, /^Este pedido no salió de la página de Quantum\.Recargá la página/, ['Reintentar']],
  ['tamaño', 413, { error: 'tamano' }, null, /^Ese mensaje es demasiado largo\.Acortalo con Editar o partilo en varios\.$/, []],
];

test('cada error del Worker dice qué pasó y ofrece un paso que sirve, también a 320 px', async () => {
  for (const [nombre, estado, cuerpo, claves, texto, botones] of CASOS) {
    await abrirApp(async (p, { errores }) => {
      await mandar(p, 'hola');
      const caja = p.locator('#hilo .error-msg');
      await caja.waitFor();
      const dicho = await caja.locator('p').allTextContents();
      assert.match(dicho.join(''), texto, nombre);
      assert.deepEqual(await caja.getByRole('button').allTextContents(), botones, nombre);
      if (claves) assert.doesNotMatch(await caja.textContent(), /Agregá tu clave/, nombre);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), nombre);
      assert.deepEqual(errores, []);
    }, { ancho: 320, claves, respuestas: () => error(estado, cuerpo) });
  }
});

test('"Elegir modelo" abre el selector con los modelos de la clave', async () => {
  await abrirApp(async (p) => {
    await mandar(p, 'hola');
    await p.locator('#hilo').getByRole('button', { name: 'Elegir modelo' }).click();
    await p.getByRole('menuitemradio', { name: /GPT X/ }).waitFor();
  }, { claves: { openai: 'sk-1' }, respuestas: () => error(429, { error: 'cupo', renueva: RENUEVA }) });
});

test('si falló la clave propia y respondió una IA gratis, el por qué lo dice y queda guardado', async () => {
  await abrirApp(async (p) => {
    await mandar(p, 'hola');
    await libre(p);
    await p.waitForFunction(async () => (await (await (await import('/js/almacen.js')).almacenDeLaApp()).chats.listar())[0]?.mensajes[1]?.propiaFallo);
    await p.reload();
    await p.locator('#hilo .motivo').click();
    assert.match(await p.locator('#flota').textContent(), /Primero probé tu clave de OpenAI, pero falló: respondió una IA gratis\./);
    assert.doesNotMatch(await p.locator('#flota').textContent(), /clasific/);
  }, { claves: { openai: 'sk-1' }, respuestas: () => sse('Listo.', { 'x-quantum-propia-fallo': 'openai' }) });
});

// ---- lo que viaja ----

test('viajan los últimos 60.000 caracteres y 200 mensajes, empezando por uno de la persona, y se avisa', async () => {
  await abrirApp(async (p, { pedidos }) => {
    const largo = (n, tam) => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, rol: i % 2 ? 'asistente' : 'usuario', texto: `${i} `.padEnd(tam, 'x') }));
    await sembrar(p, { id: 'muchos', titulo: 'Muchos', mensajes: largo(300, 10) });
    await sembrar(p, { id: 'largos', titulo: 'Largos', mensajes: largo(20, 7000) });
    await sembrar(p, { id: 'corto', titulo: 'Corto', mensajes: largo(4, 10) });
    const pedir = async (id, texto) => {
      await irAlChat(p, id);
      const antes = pedidos.length;
      await mandar(p, texto);
      while (pedidos.length === antes) await p.waitForTimeout(20);
      await libre(p);
      return [pedidos.at(-1).mensajes, await p.locator('#hilo .ia-msg').last().locator('.recorte').count()];
    };
    const [muchos, aviso1] = await pedir('muchos', 'final');
    assert.ok(muchos.length <= 200 && muchos.length >= 198, String(muchos.length));
    assert.deepEqual([muchos[0].rol, muchos.at(-1).texto, aviso1], ['usuario', 'final', 1]);
    const [largos, aviso2] = await pedir('largos', 'final');
    const total = largos.reduce((n, m) => n + m.texto.length, 0);
    assert.ok(total <= 60000 && total > 45000, String(total));
    assert.deepEqual([largos[0].rol, aviso2], ['usuario', 1]);
    // El último va entero aunque solo él pase el tope.
    const [enorme] = await pedir('corto', 'y'.repeat(70000));
    assert.deepEqual([enorme.length, enorme[0].texto.length], [1, 70000]);
    const [corto, aviso3] = await pedir('corto', 'final'); // el enorme queda afuera
    assert.equal(corto.at(-1).texto, 'final');
    assert.equal(aviso3, 1);
    assert.equal((await guardados(p)).find((c) => c.id === 'muchos').mensajes.length, 302); // lo guardado no se corta
  });
});

// ---- sin lugar en el navegador ----

test('sin lugar para guardar: un solo cartel con Exportar, la copia lleva lo no guardado y se va al entrar', async () => {
  await abrirApp(async (p, { errores }) => {
    await p.evaluate(() => {
      window.poner = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = () => { throw new DOMException('lleno', 'QuotaExceededError'); };
      window.veces = 0;
      new MutationObserver(() => { if (!document.querySelector('#sin-guardar').hidden) window.veces += 1; })
        .observe(document.querySelector('#sin-guardar'), { attributes: true, attributeFilter: ['hidden'] });
    });
    await mandar(p, 'algo importante');
    await libre(p);
    const cartel = p.locator('#sin-guardar');
    await cartel.waitFor();
    assert.match(await cartel.textContent(), /No queda lugar en este navegador: este chat no se guardó/);
    assert.equal(await cartel.getAttribute('role'), 'alert');
    await mandar(p, 'otra cosa');
    await libre(p, 2);
    assert.equal(await p.evaluate(() => window.veces), 1);
    const [bajada] = await Promise.all([p.waitForEvent('download'), cartel.getByRole('button', { name: 'Exportar' }).click()]);
    const copia = JSON.parse(fs.readFileSync(await bajada.path(), 'utf8'));
    assert.deepEqual(copia.chats[0].mensajes.map((m) => m.texto), ['algo importante', 'Listo.', 'otra cosa', 'Listo.']);
    // Irse y volver no lo pierde mientras la pestaña siga abierta.
    const hash = await p.evaluate(() => location.hash);
    await p.evaluate(() => { location.hash = '#/chats'; });
    await p.waitForFunction(() => !document.querySelector('#pagina').hidden);
    await p.evaluate((h) => { location.hash = h; }, hash);
    await p.waitForFunction(() => document.querySelectorAll('#hilo .msg').length === 4);
    // Cerrado, no vuelve a aparecer hasta que algo entre y otra cosa falle.
    await cartel.getByRole('button', { name: 'Cerrar el aviso' }).click();
    assert.equal(await p.evaluate(() => document.activeElement.id), 'texto');
    await mandar(p, 'tercera');
    await libre(p, 3);
    assert.equal(await cartel.isVisible(), false);
    // Pero otro chat que tampoco se guarda vuelve a avisar.
    await p.evaluate(() => { location.hash = '#/'; });
    await p.waitForFunction(() => document.querySelectorAll('#hilo .msg').length === 0);
    await mandar(p, 'en otro chat');
    await cartel.waitFor();
    await libre(p);
    // Se liberó lugar: entra solo.
    await p.evaluate(() => {
      IDBObjectStore.prototype.put = window.poner;
      window.dispatchEvent(new CustomEvent('quantum:lugar'));
    });
    await p.waitForFunction(async () => (await (await (await import('/js/almacen.js')).almacenDeLaApp()).chats.listar()).some((c) => c.mensajes.length === 6));
    await p.waitForFunction(() => document.querySelector('#sin-guardar').hidden);
    assert.equal((await guardados(p)).length, 2);
    assert.deepEqual(errores, []);
  });
});

test('borrar todo no deja que vuelva un chat que no se había podido guardar', async () => {
  await abrirApp(async (p) => {
    await p.evaluate(() => {
      window.poner = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = () => { throw new DOMException('lleno', 'QuotaExceededError'); };
    });
    await mandar(p, 'algo');
    await libre(p);
    await p.locator('#sin-guardar').waitFor();
    await p.evaluate(() => { IDBObjectStore.prototype.put = window.poner; });
    await p.keyboard.press('Control+,');
    await p.getByRole('tab', { name: 'Privacidad y datos' }).click();
    await p.getByRole('button', { name: 'Borrar todo…' }).click();
    await p.getByRole('button', { name: 'Sí, borrar todo' }).click();
    await p.waitForFunction(() => location.hash === '#/' && /Borraste todo/.test(document.querySelector('#aviso').textContent));
    await p.waitForTimeout(300);
    assert.deepEqual(await guardados(p), []);
  });
});

test('el cartel de sin lugar entra a 320 y 390 px', async () => {
  for (const ancho of [320, 390]) {
    await abrirApp(async (p) => {
      await p.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('lleno', 'QuotaExceededError'); }; });
      await mandar(p, 'hola');
      await p.locator('#sin-guardar').waitFor();
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const { x, width } = await p.locator('#sin-guardar').boundingBox();
      assert.ok(x >= 0 && x + width <= ancho);
    }, { ancho });
  }
});

// ---- copias grandes ----

test('una copia de más de 100 MB se exporta, se borra todo y al importarla vuelve entera', { timeout: 240000 }, async () => {
  await abrirApp(async (p) => {
    p.setDefaultTimeout(200000);
    const r = await p.evaluate(async () => {
      const { almacenDeLaApp } = await import('/js/almacen.js');
      const a = await almacenDeLaApp();
      const N = 110;
      const cuerpo = 'áé "texto" con\nsaltos '.repeat(1000);
      for (let i = 0; i < N; i++) {
        await a.chats.guardar({ id: `c${i}`, titulo: `Chat ${i}`, mensajes: Array.from({ length: 40 }, (_, k) => ({ id: `m${i}-${k}`, rol: k % 2 ? 'asistente' : 'usuario', texto: `${i}/${k} ${cuerpo}` })) });
      }
      const huella = async () => {
        const chats = await a.chats.listar();
        return [chats.length, chats.reduce((n, c) => n + c.mensajes.reduce((x, m) => x + m.texto.length, 0), 0)];
      };
      const antes = await huella();
      const blob = await a.exportar();
      await a.borrarTodo();
      const vacio = await huella();
      const conteo = await a.importar(blob);
      return { mb: blob.size / 1024 / 1024, antes, vacio, conteo: conteo.chats, despues: await huella() };
    });
    assert.ok(r.mb > 100 && r.mb < 200, String(r.mb));
    assert.deepEqual(r.vacio, [0, 0]);
    assert.equal(r.conteo, 110);
    assert.deepEqual(r.despues, r.antes);
  });
});

test('una copia que no va a entrar lo dice al exportar', async () => {
  await abrirApp(async (p) => {
    await p.evaluate(async () => {
      const a = await (await import('/js/almacen.js')).almacenDeLaApp();
      a.exportar = async () => { const b = new Blob(['{}']); Object.defineProperty(b, 'size', { value: 250 * 1024 * 1024 }); return b; };
      (await import('/js/paginas.js')).exportarTodo();
    });
    await p.waitForFunction(() => /pesa 250 MB y se pueden importar hasta 200 MB\. No borres tus chats/.test(document.querySelector('#aviso').textContent));
  });
});

// ---- mensajes rotos ----

test('un mensaje con datos raros no impide abrir el chat, venga de una copia o ya esté guardado', async () => {
  await abrirApp(async (p, { errores }) => {
    const m = (id, mas) => ({ id, rol: 'asistente', texto: '', ...mas });
    const raros = [
      m('a', { error: { tipo: {}, mensaje: { a: 1 } } }), m('b', { error: { tipo: 'clave', proveedor: {} } }),
      m('c', { error: { tipo: 'capacidad', modelo: 5, renueva: 'zzz', esperaMin: 'x' } }), m('d', { error: { tipo: 'retirada' } }),
      m('e', { versiones: [{ texto: 'x', error: { tipo: 'capacidad', modelo: {} } }, { texto: 'y' }], version: 1, texto: 'y' }),
    ];
    const normal = { id: 'z', rol: 'usuario', texto: 'sigo acá' };
    const conteo = await p.evaluate(async (chat) => {
      const a = await (await import('/js/almacen.js')).almacenDeLaApp();
      return (await a.importar(new File([JSON.stringify({ version: 1, chats: [chat] })], 'a.json'))).chats;
    }, { id: 'importado', titulo: 'I', mensajes: [...raros, normal] });
    assert.equal(conteo, 1);
    const importado = (await guardados(p)).find((c) => c.id === 'importado');
    assert.deepEqual(importado.mensajes[2].error, { tipo: 'capacidad', renueva: 'zzz' });
    // Lo que ya estaba guardado así, y peor.
    await sembrar(p, {
      id: 'guardado', titulo: 'G',
      mensajes: [...raros, { id: 'f', rol: 'asistente', texto: 'con modelo raro', modelo: { a: 1 }, motivo: {} }, null, { id: 'g', rol: 'asistente', texto: 7 }, normal],
    });
    for (const id of ['importado', 'guardado']) {
      await irAlChat(p, id);
      await p.getByText('sigo acá').waitFor();
      assert.ok(await p.locator('#hilo > *').count() >= 6);
      await mandar(p, 'y ahora');
      await p.waitForFunction(() => document.querySelector('#hilo .ia-msg:last-child .cuerpo')?.textContent.includes('Listo.'));
    }
    assert.deepEqual(errores, []);
  });
});

test('si un turno no se puede pintar, el resto del chat se ve igual', async () => {
  await abrirApp(async (p) => {
    await sembrar(p, { id: 'x', titulo: 'X', mensajes: [
      { id: 'roto', rol: 'asistente', texto: 'x', versiones: { length: 3 }, get razonamiento() { return ''; } },
      { id: 'u', rol: 'usuario', texto: 'sigo acá' },
    ] });
    await p.evaluate(() => {
      const crear = document.createElement.bind(document);
      window.addEventListener('error', (ev) => ev.preventDefault());
      document.createElement = (que, ...r) => { if (que === 'article' && !window.fallo) { window.fallo = true; throw new Error('a propósito'); } return crear(que, ...r); };
    });
    await irAlChat(p, 'x');
    assert.deepEqual(await p.locator('#hilo > *').evaluateAll((x) => x.map((e) => e.querySelector('.burbuja')?.textContent ?? e.textContent)),
      ['No pude mostrar este mensaje.', 'sigo acá']);
  });
});

// ---- editar y comparar ----

test('una edición abierta sobrevive a otro mensaje y a la respuesta que llega, y se guarda después', async () => {
  let soltar;
  const espera = new Promise((r) => { soltar = r; });
  await abrirApp(async (p, { pedidos }) => {
    await mandar(p, 'primero');
    await libre(p);
    await p.locator('#hilo .yo').hover();
    await p.locator('#hilo .yo').getByRole('button', { name: 'Editar', exact: true }).click();
    const area = p.locator('.editar textarea');
    await area.fill('texto largo editado');
    await mandar(p, 'segundo');
    await p.waitForFunction(() => document.querySelector('#mandar').getAttribute('aria-label') === 'Detener');
    await p.getByRole('button', { name: 'Guardar y responder' }).click();
    assert.match(await p.locator('#aviso').textContent(), /Esperá a que termine la respuesta\. Tu edición sigue abierta\./);
    assert.equal(await area.inputValue(), 'texto largo editado');
    await p.waitForTimeout(100);
    soltar();
    await libre(p, 2);
    // Tampoco la cierran otra acción que repinta el hilo ni irse y volver.
    await p.locator('#hilo .ia-msg').last().getByRole('button', { name: 'Más opciones' }).click();
    await p.getByRole('menuitem', { name: 'Archivar' }).click();
    assert.equal(await area.inputValue(), 'texto largo editado');
    await p.evaluate(() => { location.hash = '#/chats'; });
    await p.waitForFunction(() => !document.querySelector('#pagina').hidden);
    await p.goBack();
    assert.equal(await area.inputValue(), 'texto largo editado');
    await p.getByRole('button', { name: 'Guardar y responder' }).click();
    await p.waitForFunction(() => document.querySelector('#hilo .ramas .n')?.textContent === '2/2');
    await libre(p);
    assert.deepEqual(pedidos.at(-1).mensajes, [{ rol: 'usuario', texto: 'texto largo editado' }]);
    assert.equal(await area.count(), 0);
  }, { respuestas: async (_, n) => { if (n === 1) await espera; return sse('Listo.'); } });
});

test('una comparación que falló se vuelve a pedir, entera o solo la columna sin texto', async () => {
  let falla = () => true;
  await abrirApp(async (p, { pedidos }) => {
    await mandar(p, 'hola');
    await libre(p);
    const comparar = p.getByRole('button', { name: 'Comparar con otras IAs' });
    await comparar.click();
    await p.waitForFunction(() => document.querySelectorAll('.error-col').length === 2);
    await libre(p);
    assert.equal(pedidos.length, 3);
    falla = (n) => n === 3;
    await comparar.click();
    await p.waitForFunction(() => document.querySelectorAll('.col .cuerpo').length === 1 && document.querySelectorAll('.error-col').length === 1);
    await libre(p);
    assert.equal(pedidos.length, 5);
    falla = () => false;
    await p.locator('.col').getByRole('button', { name: 'Reintentar', exact: true }).click();
    await p.waitForFunction(() => document.querySelectorAll('.col .cuerpo').length === 2);
    assert.equal(pedidos.length, 6); // solo la que faltaba
    await comparar.click();
    assert.equal(pedidos.length, 6); // con las dos, lleva a ellas
  }, { respuestas: (_, n) => (n > 0 && falla(n) ? error(502, { error: 'proveedor' }) : sse('Listo.')) });
});

test('al comparar, la vista va al comienzo de las columnas y se queda ahí mientras llegan', async () => {
  await abrirApp(async (p) => {
    await mandar(p, 'hola');
    await libre(p);
    await p.getByRole('button', { name: 'Comparar con otras IAs' }).click();
    await p.waitForFunction(() => document.querySelectorAll('.col .cuerpo p').length > 60);
    await libre(p);
    await p.waitForTimeout(150);
    const { arriba, alto, desde } = await p.evaluate(() => {
      const c = document.querySelector('#charla').getBoundingClientRect();
      const r = document.querySelector('.comparar').getBoundingClientRect();
      return { arriba: r.top - c.top, alto: r.height, desde: c.height };
    });
    assert.ok(alto > desde, 'las columnas no entran en la pantalla');
    assert.ok(arriba >= 0 && arriba < 120, String(arriba));
  }, { ancho: 390, respuestas: () => sse('Un párrafo.\n\n'.repeat(60)) });
});

// ---- textos y datos para compartir ----

test('Artefactos y Novedades dicen lo que es', async () => {
  await abrirApp(async (p) => {
    await p.locator('.pag-desc').waitFor();
    assert.match(await p.locator('.pag-desc').textContent(), /de la versión que se ve de cada mensaje/);
    await p.keyboard.press('Control+,');
    await p.getByRole('tab', { name: 'Novedades' }).click();
    const texto = await p.locator('#ajustes-panel').textContent();
    assert.match(texto, /Publicada en diciembre de 2026/);
    assert.doesNotMatch(texto, /preparación/);
  }, { hash: '#/artefactos' });
});

test('"Instalado" se lee bien en los dos modos (4,5:1 o más)', async () => {
  for (const tema of ['claro', 'oscuro']) {
    await abrirApp(async (p) => {
      await p.evaluate((x) => { document.documentElement.dataset.tema = x; }, tema);
      await p.locator('.instalar.instalado').first().waitFor();
      const razon = await p.locator('.instalar.instalado').first().evaluate((b) => {
        const lienzo = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const luz = (color) => {
          lienzo.fillStyle = color;
          lienzo.fillRect(0, 0, 1, 1);
          const [r, g, a] = [...lienzo.getImageData(0, 0, 1, 1).data].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * a;
        };
        const [x, y] = [luz(getComputedStyle(b).color), luz(getComputedStyle(b.closest('.plug')).backgroundColor)];
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      });
      assert.ok(razon >= 4.5, `${tema}: ${razon}`);
    }, { hash: '#/plugins' });
  }
});

test('la página trae descripción y datos para compartir, con una imagen propia de 1200 × 630', async () => {
  await abrirApp(async (p) => {
    const meta = (n) => p.locator(`meta[name="${n}"], meta[property="${n}"]`).getAttribute('content');
    assert.ok((await meta('description')).length > 60 && (await meta('description')).length <= 160);
    for (const n of ['og:title', 'og:description', 'og:image:alt', 'og:type']) assert.ok(await meta(n), n);
    // Entera y con https: varias redes no aceptan una ruta sola. Acá se mide el mismo archivo.
    const publica = new URL(await meta('og:image'));
    assert.equal(publica.protocol, 'https:');
    assert.equal(publica.origin, new URL(await meta('og:url')).origin);
    const imagen = publica.pathname;
    const medida = await p.evaluate(async (src) => { const i = new Image(); i.src = src; await i.decode(); return [i.naturalWidth, i.naturalHeight]; }, imagen);
    assert.deepEqual(medida, [Number(await meta('og:image:width')), Number(await meta('og:image:height'))]);
  });
});
