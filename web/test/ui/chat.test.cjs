'use strict';
// Conversación: enviar con streaming, chip y "por qué", detener, errores, versiones, comparar,
// acciones por mensaje, artefactos y vistas. /api/chat se simula con page.route (respuesta SSE
// entera) o, para lo que llega de a poco, con el servidor de prueba (ponerApi).
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { iniciarServidor } = require('./servidor.cjs');
const { nuevoContexto } = require('./ayudas.cjs');

const GPT20 = 'groq:openai/gpt-oss-20b';
const GPT120 = 'groq:openai/gpt-oss-120b';
const QWEN = 'groq:qwen/qwen3.8-27b';
const GEMMA = 'cloudflare:@cf/google/gemma-4-26b-a4b-it';
const GLM = 'cloudflare:@cf/zai-org/glm-4.7-flash';
const CUPO = { mensaje: { usados: 3, limite: 40 } };

let servidor;
let navegador;
let CATALOGO; // el mismo que publica el Worker en GET /api/modelos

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

afterEach(() => servidor.ponerApi(null));

// ---- SSE ----
const trozo = (texto) => `data: ${JSON.stringify({ choices: [{ delta: { content: texto } }] })}\n\n`;
const pensado = (texto) => `data: ${JSON.stringify({ choices: [{ delta: { reasoning: texto } }] })}\n\n`;
const FIN = 'data: [DONE]\n\n';

function encabezados({ modelo = GPT20, motivo = 'para responder rápido', intencion = 'charla', recortado = false, casa = '1' } = {}) {
  const h = {
    'content-type': 'text/event-stream', 'x-quantum-modelo': modelo, 'x-quantum-motivo': encodeURIComponent(motivo),
    'x-quantum-casa': casa,
  };
  if (intencion) h['x-quantum-intencion'] = intencion;
  if (recortado) h['x-quantum-recortado'] = '1';
  return h;
}

// Respuesta entera para route.fulfill: textos en el formato de OpenAI, con [DONE] salvo sinFin.
function sse(textos, { razonamiento = [], sinFin = false, ...opciones } = {}) {
  const lista = Array.isArray(textos) ? textos : [textos];
  const body = razonamiento.map(pensado).join('') + lista.map(trozo).join('') + (sinFin ? '' : FIN);
  return { status: 200, headers: encabezados(opciones), body };
}

const error = (estado, cuerpo) => ({ status: estado, contentType: 'application/json', body: JSON.stringify(cuerpo) });

// ---- la app ----
async function abrirApp(fn, { ancho = 1280, alto = 860, reducido = false, contexto: opciones = {}, antes, cupo = CUPO, retrasoCupo = 0 } = {}) {
  const contexto = await nuevoContexto(navegador, {
    viewport: { width: ancho, height: alto }, reducedMotion: reducido ? 'reduce' : 'no-preference', ...opciones,
  });
  try {
    const pagina = await contexto.newPage();
    pagina.setDefaultTimeout(8000);
    const errores = [];
    pagina.on('console', (msj) => { if (msj.type() === 'error') errores.push(msj.text()); });
    pagina.on('pageerror', (err) => errores.push(err.message));
    await pagina.route('**/api/modelos', (ruta) => ruta.fulfill({ json: CATALOGO }));
    await pagina.route('**/api/cupo', async (ruta) => {
      if (retrasoCupo) await new Promise((r) => setTimeout(r, retrasoCupo));
      await ruta.fulfill({ json: cupo });
    });
    if (antes) await antes(pagina);
    await pagina.goto(servidor.url + '/');
    await pagina.waitForFunction(() => document.querySelectorAll('#ias .ia').length > 0);
    return await fn(pagina, errores);
  } finally {
    await contexto.close();
  }
}

// Simula /api/chat: respuestas es una lista (una por pedido; la última se repite) o una función
// (cuerpo, n) => opciones de fulfill. Devuelve los pedidos que llegaron.
async function simularChat(pagina, respuestas) {
  const pedidos = [];
  await pagina.route('**/api/chat', async (ruta) => {
    const cuerpo = JSON.parse(ruta.request().postData());
    pedidos.push(cuerpo);
    const n = pedidos.length - 1;
    const r = typeof respuestas === 'function' ? await respuestas(cuerpo, n) : respuestas[Math.min(n, respuestas.length - 1)];
    await ruta.fulfill(r);
  });
  return pedidos;
}

async function mandar(pagina, texto) {
  await pagina.locator('#texto').fill(texto);
  await pagina.locator('#texto').press('Enter');
}

// Espera a que no quede ninguna respuesta en curso en el chat que se ve.
async function esperarRespuesta(pagina, n = 1) {
  await pagina.waitForFunction((cuantas) => {
    const respuestas = document.querySelectorAll('#hilo .ia-msg');
    return respuestas.length >= cuantas && !document.querySelector('#hilo [aria-busy="true"]')
      && document.querySelector('#mandar').getAttribute('aria-label') === 'Mandar';
  }, n);
}

const textoDe = async (pagina, selector) => (await pagina.locator(selector).first().textContent()).trim();
const textosDe = async (pagina, selector) => (await pagina.locator(selector).allTextContents()).map((x) => x.trim());

async function guardados(pagina) {
  return pagina.evaluate(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    return (await abrirAlmacen()).chats.listar();
  });
}

// Vuelve a leer el almacén hasta que se cumpla la condición (la app guarda sin bloquear).
async function esperarGuardado(pagina, condicion, ms = 4000) {
  const limite = Date.now() + ms;
  let chats;
  while (Date.now() < limite) {
    chats = await guardados(pagina);
    if (condicion(chats)) return chats;
    await new Promise((r) => setTimeout(r, 60));
  }
  assert.fail(`el almacén no llegó al estado esperado: ${JSON.stringify(chats).slice(0, 600)}`);
}

const herramienta = (pagina, nombre, n = 0) => pagina.locator('#hilo .ia-msg').nth(n).getByRole('button', { name: nombre, exact: true });

async function menuDeMas(pagina, opcion, n = 0) {
  await herramienta(pagina, 'Más opciones', n).click();
  await pagina.locator('#flota').getByRole('menuitem', { name: opcion }).click();
}

// Un servidor de streaming que manda un primer trozo y espera a que la prueba lo suelte.
function streamingLento({ primero, resto = '', cabeceras = {}, sinTerminar = false } = {}) {
  const estado = { cerrado: false };
  let soltar;
  const espera = new Promise((r) => { soltar = r; });
  servidor.ponerApi(async (req, res) => {
    if (req.url !== '/api/chat') { res.writeHead(404); res.end(); return; }
    req.resume();
    res.on('close', () => { estado.cerrado = true; });
    res.writeHead(200, encabezados(cabeceras));
    res.flushHeaders();
    res.write(trozo(primero));
    if (sinTerminar) return;
    await espera;
    res.end(trozo(resto) + FIN);
  });
  return { estado, soltar };
}

// ---- pruebas ----

test('escribir y mandar muestra la respuesta en vivo y el chip con IA y motivo', async () => {
  const lento = streamingLento({ primero: 'Hola, soy **Quantum**.', resto: ' ¿En qué te ayudo?' });
  await abrirApp(async (pagina, errores) => {
    await mandar(pagina, 'hola');
    await pagina.waitForFunction(() => document.querySelector('#hilo .ia-msg .cuerpo')?.textContent.includes('soy Quantum'));
    // En vivo: el punto de luz al final, los pedacitos nuevos con desenfoque y Mandar pasa a Detener.
    assert.equal(await pagina.locator('#hilo .ia-msg .punto-vivo').count(), 1);
    assert.ok(await pagina.locator('#hilo .ia-msg .cuerpo .tok').count() > 0);
    assert.equal(await pagina.getAttribute('#mandar', 'aria-label'), 'Detener');
    assert.equal(await pagina.evaluate(() => document.querySelector('#caja').classList.contains('pensando')), true);
    assert.equal(await textoDe(pagina, '#hilo .yo .burbuja'), 'hola');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .chip .n-ia'), 'GPT-OSS 20B');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .chip .motivo'), 'para responder rápido');
    assert.match(await pagina.evaluate(() => location.hash), /^#\/chat\/.+/);
    assert.equal(await pagina.textContent('#titulo-texto'), 'hola');
    assert.equal(await pagina.isVisible('#b-titulo'), true);
    // Mientras escribe no se anuncia nada; al terminar, una sola vez.
    assert.equal(await pagina.textContent('#anuncio'), '');

    lento.soltar();
    await esperarRespuesta(pagina);
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Hola, soy Quantum. ¿En qué te ayudo?');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo strong'), 'Quantum');
    assert.equal(await pagina.locator('#hilo .punto-vivo').count(), 0);
    assert.equal(await pagina.evaluate(() => document.querySelector('#caja').classList.contains('pensando')), false);
    assert.match(await pagina.textContent('#anuncio'), /GPT-OSS 20B.*Hola, soy Quantum/);
    const [chat] = await esperarGuardado(pagina, (c) => c[0]?.mensajes.length === 2 && c[0].mensajes[1].texto.endsWith('ayudo?'));
    assert.equal(chat.titulo, 'hola');
    assert.equal(chat.modelo, 'auto');
    assert.equal(chat.mensajes[0].rol, 'usuario');
    assert.equal(chat.mensajes[1].rol, 'asistente');
    assert.equal(chat.mensajes[1].modelo, GPT20);
    assert.equal(chat.mensajes[1].intencion, 'charla');
    assert.equal(chat.mensajes[1].cortado, undefined);
    assert.deepEqual(errores, []);
  });
});

test('el momento Quantum: el átomo elige, colapsa en la IA que respondió y el rayo llega al chip', async () => {
  await abrirApp(async (pagina, errores) => {
    await simularChat(pagina, [sse('Listo.', { modelo: GEMMA })]);
    await pagina.evaluate(async () => {
      const { estado } = await import('/js/app.js');
      window.__llamadas = [];
      for (const metodo of ['modo', 'colapsar', 'reiniciar']) {
        const original = estado.atomo[metodo].bind(estado.atomo);
        estado.atomo[metodo] = (...args) => { window.__llamadas.push([metodo, ...args]); return original(...args); };
      }
      window.__rayos = 0;
      new MutationObserver((cambios) => {
        for (const c of cambios) for (const n of c.addedNodes) if (n.classList?.contains('rayo')) window.__rayos++;
      }).observe(document.body, { childList: true, subtree: true });
    });
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    const r = await pagina.evaluate(async () => {
      const { estado } = await import('/js/app.js');
      return {
        llamadas: window.__llamadas, rayos: window.__rayos, quedan: document.querySelectorAll('.rayo, .viaja').length,
        indice: estado.ias.findIndex((ia) => ia.id === 'cloudflare:@cf/google/gemma-4-26b-a4b-it'),
        amb: document.querySelector('#principal').style.getPropertyValue('--amb'),
      };
    });
    assert.deepEqual(r.llamadas.slice(0, 2), [['modo', 'eligiendo'], ['colapsar', r.indice]]);
    assert.equal(r.rayos, 1);
    assert.equal(r.quedan, 0);
    assert.equal(r.amb, 'var(--ia-google)');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .chip .n-ia'), 'Gemma 4');
    // La caja bajó a la conversación y el foco sigue en ella.
    assert.equal(await pagina.evaluate(() => document.querySelector('#caja').parentElement.id), 'abajo');
    assert.equal(await pagina.evaluate(() => document.activeElement.id), 'texto');
    assert.deepEqual(errores, []);
  });
});

test('con reducir movimiento no hay momento Quantum, ni rayo, ni desenfoque: el chip aparece directo', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse(['Uno ', 'dos ', 'tres.'])]);
    await pagina.evaluate(async () => {
      const { estado } = await import('/js/app.js');
      window.__llamadas = [];
      for (const metodo of ['modo', 'colapsar']) {
        const original = estado.atomo[metodo].bind(estado.atomo);
        estado.atomo[metodo] = (...args) => { window.__llamadas.push([metodo, ...args]); return original(...args); };
      }
      window.__vistos = { rayo: 0, tok: 0 };
      new MutationObserver((cambios) => {
        for (const c of cambios) {
          for (const n of c.addedNodes) {
            if (!(n instanceof Element)) continue;
            if (n.matches('.rayo, .viaja')) window.__vistos.rayo++;
            window.__vistos.tok += n.matches('.tok') ? 1 : n.querySelectorAll('.tok').length;
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    const r = await pagina.evaluate(() => ({ llamadas: window.__llamadas, vistos: window.__vistos }));
    assert.deepEqual(r.llamadas, []);
    assert.deepEqual(r.vistos, { rayo: 0, tok: 0 });
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .chip .n-ia'), 'GPT-OSS 20B');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Uno dos tres.');
  }, { reducido: true });
});

test('el motivo abre la cadena con la IA marcada', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('Fijate la línea 4.', {
      modelo: GPT120, motivo: 'porque es código · Qwen 3.8 no respondió', intencion: 'codigo',
    })]);
    await mandar(pagina, 'tengo un error en mi código');
    await esperarRespuesta(pagina);
    const motivo = pagina.locator('#hilo .ia-msg .chip .motivo');
    assert.equal(await motivo.textContent(), 'porque es código · Qwen 3.8 no respondió');
    await motivo.click();
    const flota = pagina.locator('#flota');
    await flota.waitFor();
    assert.equal(await flota.getAttribute('role'), 'dialog');
    assert.match(await flota.textContent(), /Por qué GPT-OSS 120B/);
    assert.equal(await flota.locator('.intenciones [aria-current="true"]').textContent(), 'Código');
    assert.deepEqual(await flota.locator('.intenciones li').allTextContents(), ['Charla', 'Razonar', 'Código']);
    const eslabones = flota.locator('.cadena li');
    assert.equal(await eslabones.count(), 4);
    assert.deepEqual(await flota.locator('.cadena li b').allTextContents(), ['Qwen 3.8', 'GPT-OSS 120B', 'GPT-OSS 120B', 'GLM 4.7 Flash']);
    assert.equal(await flota.locator('.cadena li.elegida b').textContent(), 'GPT-OSS 120B');
    assert.match(await flota.locator('.cadena li.elegida').textContent(), /respondió esta/);
    assert.match(await eslabones.nth(0).textContent(), /no respondió/);
    assert.match(await flota.textContent(), /En los pedidos de código, Auto prueba primero tu clave de .*OpenRouter, si tenés una\./);
    await pagina.keyboard.press('Escape');
    await pagina.waitForFunction(() => !document.querySelector('#flota').matches(':popover-open'));
    assert.equal(await pagina.evaluate(() => document.activeElement.classList.contains('motivo')), true);
  });
});

test('con un modelo elegido a mano, el "por qué" dice que lo elegiste vos', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('Hola.', { modelo: QWEN, motivo: 'elegido a mano', intencion: null })]);
    await pagina.locator('#ias .ia', { hasText: 'Qwen 3.8' }).click();
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    await pagina.locator('#hilo .ia-msg .chip .motivo').click();
    const flota = pagina.locator('#flota');
    await flota.waitFor();
    assert.match(await flota.textContent(), /La elegiste vos/);
    assert.equal(await flota.locator('.cadena').count(), 0);
  });
});

test('Detener corta y guarda lo recibido', async () => {
  const lento = streamingLento({ primero: 'Parte uno. ', sinTerminar: true });
  await abrirApp(async (pagina) => {
    await mandar(pagina, 'contame algo largo');
    await pagina.waitForFunction(() => document.querySelector('#hilo .ia-msg .cuerpo')?.textContent.includes('Parte uno'));
    await pagina.getByRole('button', { name: 'Detener' }).click();
    await esperarRespuesta(pagina);
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Parte uno.');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cortado'), 'Detuviste la respuesta.');
    // Se cortó el pedido de verdad (AbortController), no solo la lectura.
    const limite = Date.now() + 3000;
    while (!lento.estado.cerrado && Date.now() < limite) await new Promise((r) => setTimeout(r, 30));
    assert.equal(lento.estado.cerrado, true);
    const [chat] = await esperarGuardado(pagina, (c) => c[0]?.mensajes[1]?.cortado === true);
    assert.equal(chat.mensajes[1].texto, 'Parte uno. ');
    assert.equal(chat.mensajes[1].detenido, true);
  });
});

test('un 502 muestra Reintentar y Probar con otro, sin burbuja vacía', async () => {
  await abrirApp(async (pagina, errores) => {
    const pedidos = await simularChat(pagina, [
      error(502, { error: 'proveedor', mensaje: 'Ningún modelo respondió. Reintentá o probá con otro modelo.' }),
      sse('Ahora sí.', { modelo: GPT120, motivo: 'elegido a mano', intencion: null }),
      sse('Con otra.', { modelo: QWEN, motivo: 'elegido a mano', intencion: null }),
    ]);
    // Elegido a mano (Review Focus 1): error claro, nada que quede "escribiendo".
    await pagina.locator('#ias .ia', { hasText: 'GPT-OSS 120B' }).click();
    await mandar(pagina, 'hola');
    const caja = pagina.locator('#hilo .error-msg');
    await caja.waitFor();
    assert.match(await caja.textContent(), /No pude responder/);
    assert.equal(await caja.getAttribute('role'), 'alert');
    await esperarRespuesta(pagina);
    assert.equal(await pagina.locator('#hilo .piensa, #hilo .punto-vivo, #hilo [aria-busy="true"]').count(), 0);
    assert.equal(await pagina.locator('#hilo .ia-msg .cuerpo').count(), 0);
    assert.equal(await pagina.getAttribute('#mandar', 'aria-label'), 'Mandar');
    assert.equal(pedidos[0].modelo, GPT120);

    await caja.getByRole('button', { name: 'Reintentar' }).click();
    await esperarRespuesta(pagina);
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Ahora sí.');
    assert.equal(await pagina.locator('#hilo .error-msg').count(), 0);
    assert.equal(pedidos[1].modelo, GPT120);
    assert.deepEqual(pedidos[1].mensajes, [{ rol: 'usuario', texto: 'hola' }]);
    assert.deepEqual(errores.filter((e) => !/502/.test(e)), []);
  });
});

test('Probar con otro ofrece las demás IAs y responde con la elegida', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [
      error(502, { error: 'proveedor', mensaje: 'Ningún modelo respondió.' }),
      sse('Con otra.', { modelo: QWEN, motivo: 'elegido a mano', intencion: null }),
    ]);
    await mandar(pagina, 'hola');
    await pagina.locator('#hilo .error-msg').waitFor();
    await pagina.getByRole('button', { name: 'Probar con otro' }).click();
    const menu = pagina.locator('#flota');
    await menu.waitFor();
    assert.equal(await menu.getAttribute('role'), 'menu');
    assert.ok(await menu.getByRole('menuitemradio', { name: 'Auto' }).count() === 1
      || await menu.getByRole('menuitem', { name: 'Auto' }).count() === 1);
    await menu.getByRole('menuitem', { name: 'Qwen 3.8' }).click();
    await esperarRespuesta(pagina);
    assert.equal(pedidos[1].modelo, QWEN);
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Con otra.');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .chip .n-ia'), 'Qwen 3.8');
  });
});

test('si el pedido falla antes de responder, el átomo vuelve a reposo', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [error(502, { error: 'proveedor', mensaje: 'Ningún modelo respondió.' })]);
    await pagina.evaluate(async () => {
      const { estado } = await import('/js/app.js');
      window.__modos = [];
      const original = estado.atomo.modo.bind(estado.atomo);
      estado.atomo.modo = (m) => { window.__modos.push(m); return original(m); };
    });
    await mandar(pagina, 'hola');
    await pagina.locator('#hilo .error-msg').waitFor();
    assert.deepEqual(await pagina.evaluate(() => window.__modos), ['eligiendo', 'reposo']);
  });
});

test('un 429 de cupo muestra Agregá tu clave', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [error(429, {
      error: 'cupo', mensaje: 'Se terminó tu cupo gratis de hoy. Agregá tu clave para seguir.', limite: 40, usados: 40,
    })]);
    await mandar(pagina, 'hola');
    const caja = pagina.locator('#hilo .error-msg');
    await caja.waitFor();
    assert.match(await caja.textContent(), /Se terminó tu cupo gratis de hoy/);
    assert.equal(await caja.getByRole('button', { name: 'Probar con otro' }).count(), 0); // el cupo es de la persona, no de una IA
    await pagina.evaluate(() => window.addEventListener('quantum:abrir-claves', (ev) => { window.__claves = ev.detail; }));
    await caja.getByRole('button', { name: 'Agregá tu clave' }).click();
    assert.deepEqual(await pagina.evaluate(() => window.__claves), { proveedor: null });
  });
});

test('una clave propia que no anda dice de qué proveedor y ofrece Tus claves', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [error(401, { error: 'clave', mensaje: 'Tu clave de DeepSeek no funciona.', proveedor: 'deepseek' })]);
    await mandar(pagina, 'hola');
    const caja = pagina.locator('#hilo .error-msg');
    await caja.waitFor();
    assert.match(await caja.textContent(), /Tu clave de DeepSeek no funciona/);
    await pagina.evaluate(() => window.addEventListener('quantum:abrir-claves', (ev) => { window.__claves = ev.detail; }));
    await caja.getByRole('button', { name: 'Tus claves' }).click();
    assert.deepEqual(await pagina.evaluate(() => window.__claves), { proveedor: 'deepseek' });
  });
});

test('x-quantum-recortado muestra el aviso', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('Ok.', { recortado: true })]);
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .recorte'), 'No entró todo: la IA recibió solo el final. Pasa con chats o mensajes muy largos, o si los plugins activos ocupan mucho.');
  });
});

test('sin [DONE] se ve (respuesta cortada) y Reintentar crea otra versión', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('Empecé a', { sinFin: true }), sse('Completa.')]);
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Empecé a');
    const cortado = pagina.locator('#hilo .ia-msg .cortado');
    assert.match(await cortado.textContent(), /\(respuesta cortada\)/);
    await esperarGuardado(pagina, (c) => c[0]?.mensajes[1]?.cortado === true);
    await cortado.getByRole('button', { name: 'Reintentar' }).click();
    await esperarRespuesta(pagina);
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Completa.');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .ramas .n'), '2/2');
    assert.equal(pedidos.length, 2);
  });
});

test('editar crea la versión 2/2 y las flechas vuelven a la 1', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('Respuesta vieja.'), sse('Respuesta nueva.')]);
    await mandar(pagina, 'pregunta vieja');
    await esperarRespuesta(pagina);
    const yo = pagina.locator('#hilo .yo').first();
    await yo.getByRole('button', { name: 'Editar' }).click();
    const editor = yo.getByRole('textbox', { name: 'Editar mensaje' });
    assert.equal(await editor.inputValue(), 'pregunta vieja');
    assert.equal(await pagina.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Editar mensaje');
    await editor.fill('pregunta nueva');
    await yo.getByRole('button', { name: 'Guardar y responder' }).click();
    await esperarRespuesta(pagina);
    assert.deepEqual(pedidos[1].mensajes, [{ rol: 'usuario', texto: 'pregunta nueva' }]);
    assert.equal(await textoDe(pagina, '#hilo .yo .burbuja'), 'pregunta nueva');
    assert.equal(await textoDe(pagina, '#hilo .yo .ramas .n'), '2/2');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Respuesta nueva.');

    await pagina.getByRole('button', { name: 'Versión anterior' }).click();
    assert.equal(await textoDe(pagina, '#hilo .yo .burbuja'), 'pregunta vieja');
    assert.equal(await textoDe(pagina, '#hilo .yo .ramas .n'), '1/2');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Respuesta vieja.');
    assert.equal(await pagina.locator('#hilo .ia-msg').count(), 1);
    await pagina.getByRole('button', { name: 'Versión siguiente' }).click();
    assert.equal(await textoDe(pagina, '#hilo .yo .burbuja'), 'pregunta nueva');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Respuesta nueva.');

    const [chat] = await esperarGuardado(pagina, (c) => c[0]?.mensajes[0]?.version === 1 && c[0].mensajes[1]?.texto === 'Respuesta nueva.');
    assert.equal(chat.mensajes[0].versiones.length, 2);
    assert.equal(chat.mensajes[0].versiones[0].texto, 'pregunta vieja');
    assert.equal(chat.mensajes[0].versiones[0].siguientes[0].texto, 'Respuesta vieja.');
  });
});

test('editar se cancela con Escape sin crear una versión', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('Hola.')]);
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    await pagina.locator('#hilo .yo').getByRole('button', { name: 'Editar' }).click();
    await pagina.keyboard.type(' otra cosa');
    await pagina.keyboard.press('Escape');
    assert.equal(await textoDe(pagina, '#hilo .yo .burbuja'), 'hola');
    assert.equal(await pagina.locator('#hilo .ramas').count(), 0);
    assert.equal(pedidos.length, 1);
    assert.equal(await pagina.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Editar');
  });
});

test('reintentar con otra IA guarda otra versión', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [
      sse('Versión uno.'),
      sse('Versión dos.', { modelo: QWEN, motivo: 'elegido a mano', intencion: null }),
    ]);
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    await herramienta(pagina, 'Reintentar con otra IA').click();
    const menu = pagina.locator('#flota');
    await menu.waitFor();
    await menu.getByRole('menuitem', { name: 'Qwen 3.8' }).click();
    await esperarRespuesta(pagina);
    assert.equal(pedidos[1].modelo, QWEN);
    assert.deepEqual(pedidos[1].mensajes, [{ rol: 'usuario', texto: 'hola' }]);
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Versión dos.');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .chip .n-ia'), 'Qwen 3.8');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .ramas .n'), '2/2');
    await pagina.locator('#hilo .ia-msg').getByRole('button', { name: 'Versión anterior' }).click();
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Versión uno.');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .chip .n-ia'), 'GPT-OSS 20B');
    const [chat] = await esperarGuardado(pagina, (c) => c[0]?.mensajes[1]?.versiones?.length === 2);
    assert.deepEqual(chat.mensajes[1].versiones.map((v) => v.modelo), [GPT20, QWEN]);
  });
});

test('comparar muestra dos columnas y Quedarme con esta la guarda', async () => {
  await abrirApp(async (pagina, errores) => {
    const pedidos = await simularChat(pagina, (cuerpo) => {
      if (cuerpo.modelo === 'auto') return sse('La de Auto.', { modelo: GPT120, motivo: 'porque pide pensar más', intencion: 'razonar' });
      const nombre = { [QWEN]: 'Qwen', [GLM]: 'GLM' }[cuerpo.modelo] || cuerpo.modelo;
      return sse(`Respuesta de ${nombre}.`, { modelo: cuerpo.modelo, motivo: 'elegido a mano', intencion: null });
    });
    await mandar(pagina, 'armame un plan para estudiar');
    await esperarRespuesta(pagina);
    await herramienta(pagina, 'Comparar con otras IAs').click();
    const columnas = pagina.locator('#hilo .comparar .col');
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .comparar .col [data-accion="quedarme"]:not([hidden])').length === 2);
    assert.equal(await columnas.count(), 2);
    // Dos IAs más de la cadena de la intención, sin la que respondió; cada una es un pedido real.
    assert.deepEqual(pedidos.slice(1).map((p) => p.modelo).sort(), [GLM, QWEN].sort());
    for (const p of pedidos.slice(1)) assert.deepEqual(p.mensajes, [{ rol: 'usuario', texto: 'armame un plan para estudiar' }]);
    assert.deepEqual((await columnas.locator('.n-ia').allTextContents()).sort(), ['GLM 4.7 Flash', 'Qwen 3.8']);
    await columnas.filter({ hasText: 'GLM' }).getByRole('button', { name: 'Quedarme con esta' }).click();
    await pagina.waitForFunction(() => !document.querySelector('#hilo .comparar'));
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Respuesta de GLM.');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .chip .n-ia'), 'GLM 4.7 Flash');
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .ramas .n'), '2/2');
    const [chat] = await esperarGuardado(pagina, (c) => c[0]?.mensajes[1]?.versiones?.length === 2);
    assert.equal(chat.mensajes[1].modelo, GLM);
    assert.equal(chat.mensajes[1].versiones[0].texto, 'La de Auto.');
    assert.deepEqual(errores, []);
  });
});

test('comparar completa con las otras de la lista y lo que piensan queda aparte, nunca en el texto', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, (cuerpo) => (cuerpo.modelo === 'auto'
      ? sse('Hola.')
      : sse('Buenas.', { modelo: cuerpo.modelo, motivo: 'elegido a mano', intencion: null, razonamiento: ['Pienso un poco.'] })));
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    await herramienta(pagina, 'Comparar con otras IAs').click();
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .comparar .col [data-accion="quedarme"]:not([hidden])').length === 2);
    assert.deepEqual((await textosDe(pagina, '#hilo .comparar .n-ia')).sort(), ['GLM 4.7 Flash', 'Gemma 4']);
    for (const texto of await textosDe(pagina, '#hilo .comparar .cuerpo')) assert.equal(texto, 'Buenas.');
  });
});

test('el "por qué" muestra el recorrido de verdad: con el respaldo, qué se probó antes y dónde anduvo', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, (cuerpo, n) => {
      const r = sse('Hola.', { modelo: GPT120, motivo: 'porque pide pensar más', intencion: 'razonar' });
      r.headers['x-quantum-proveedor'] = n === 0 ? 'cloudflare' : 'groq';
      return r;
    });
    const pasos = async (n) => {
      await pagina.locator('#hilo .ia-msg').nth(n).locator('.chip .motivo').click();
      await pagina.locator('#flota .cadena').waitFor();
      const r = await pagina.locator('#flota .cadena li').evaluateAll((lis) => lis.map((li) => [
        li.querySelector('b').textContent, li.querySelector('small').textContent, li.classList.contains('elegida'),
      ]));
      await pagina.keyboard.press('Escape');
      return r;
    };
    await mandar(pagina, 'armame un plan');
    await esperarRespuesta(pagina);
    const respaldo = 'de respaldo si la anterior falla o se queda sin cupo';
    const fallo = 'no respondió o no tenía cupo';
    assert.deepEqual(await pasos(0), [
      ['GPT-OSS 120B', `${fallo} · en Groq`, false], ['Qwen 3.8', fallo, false],
      ['GPT-OSS 120B', 'respondió esta · en Cloudflare', true], ['GLM 4.7 Flash', respaldo, false],
    ]);
    await mandar(pagina, 'otro plan');
    await esperarRespuesta(pagina, 2);
    assert.deepEqual(await pasos(1), [
      ['GPT-OSS 120B', 'respondió esta · en Groq', true], ['Qwen 3.8', respaldo, false],
      ['GPT-OSS 120B', `${respaldo} · en Cloudflare`, false], ['GLM 4.7 Flash', respaldo, false],
    ]);
  });
});

test('un GPT-OSS que respondió desde Cloudflare lo dice donde se ve el proveedor, y queda guardado', async () => {
  const conDonde = (modelo, donde, extra = {}) => {
    const r = sse('Hola.', { modelo, ...extra });
    r.headers['x-quantum-proveedor'] = donde;
    return r;
  };
  await abrirApp(async (pagina) => {
    await simularChat(pagina, (cuerpo, n) => [
      conDonde(GPT20, 'cloudflare', { motivo: 'para responder rápido · desde Cloudflare, porque Groq no respondió' }),
      conDonde(GPT20, 'groq'),
    ][n] ?? conDonde(cuerpo.modelo, 'cloudflare', { motivo: 'elegido a mano', intencion: null }));
    await pagina.getByRole('tab', { name: 'Detallada' }).click();
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    const meta = (n) => pagina.locator('#hilo .ia-msg').nth(n).locator('.meta').textContent();
    // La misma IA, con el proveedor de verdad.
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .chip .n-ia'), 'GPT-OSS 20B');
    assert.match(await textoDe(pagina, '#hilo .ia-msg .chip .motivo'), /desde Cloudflare, porque Groq no respondió/);
    assert.match(await meta(0), /Cloudflare Workers AI/);
    assert.doesNotMatch(await meta(0), /Groq|tu clave/);
    await mandar(pagina, 'otra');
    await esperarRespuesta(pagina, 2);
    assert.match(await meta(1), /Groq/);
    const [chat] = await esperarGuardado(pagina, (c) => c[0]?.mensajes?.length === 4 && c[0].mensajes[3].texto);
    assert.equal(chat.mensajes[1].donde, 'cloudflare');
    assert.equal('donde' in chat.mensajes[3], false);
    // Al reintentar, cada versión conserva dónde anduvo; al comparar, también.
    await herramienta(pagina, 'Reintentar con otra IA', 1).click();
    await pagina.locator('#flota').getByRole('menuitem', { name: 'GPT-OSS 120B' }).click();
    await esperarRespuesta(pagina, 2);
    assert.match(await meta(1), /Cloudflare Workers AI/);
    await pagina.locator('#hilo .ia-msg').nth(1).getByRole('button', { name: 'Versión anterior' }).click();
    assert.match(await meta(1), /Groq/);
    await pagina.reload();
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .ia-msg .meta').length === 2 && document.querySelectorAll('#ias .ia').length > 0);
    assert.match(await meta(0), /Cloudflare Workers AI/);
  });
});

test('eliminar y Deshacer la devuelve', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('Primera.'), sse('Segunda.')]);
    await mandar(pagina, 'uno');
    await esperarRespuesta(pagina);
    await mandar(pagina, 'dos');
    await esperarRespuesta(pagina, 2);
    await menuDeMas(pagina, 'Eliminar', 0);
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .ia-msg').length === 1);
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Segunda.');
    await esperarGuardado(pagina, (c) => c[0]?.mensajes.length === 3);
    assert.match(await pagina.textContent('#aviso'), /Mensaje eliminado/);
    await pagina.locator('#aviso').getByRole('button', { name: 'Deshacer' }).click();
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .ia-msg').length === 2);
    assert.deepEqual(await textosDe(pagina, '#hilo .ia-msg .cuerpo'), ['Primera.', 'Segunda.']);
    const [chat] = await esperarGuardado(pagina, (c) => c[0]?.mensajes.length === 4);
    assert.deepEqual(chat.mensajes.map((m) => m.texto), ['uno', 'Primera.', 'dos', 'Segunda.']);
  });
});

test('archivar deja la línea "Mensaje archivado" y Mostrar la devuelve', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('Para archivar.')]);
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    await menuDeMas(pagina, 'Archivar');
    const linea = pagina.locator('#hilo .archivado');
    await linea.waitFor();
    assert.match(await linea.textContent(), /Mensaje archivado/);
    assert.equal(await pagina.locator('#hilo .ia-msg').count(), 0);
    await esperarGuardado(pagina, (c) => c[0]?.mensajes[1]?.archivado === true);
    await linea.getByRole('button', { name: 'Mostrar' }).click();
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Para archivar.');
    await esperarGuardado(pagina, (c) => c[0]?.mensajes[1]?.archivado !== true);
  });
});

test('anclar muestra el mensaje arriba del chat y se puede quitar', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('Esto es **importante** de verdad.')]);
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    await menuDeMas(pagina, 'Anclar arriba del chat');
    const anclado = pagina.locator('#anclado');
    await anclado.waitFor();
    assert.match(await anclado.textContent(), /Esto es importante de verdad\./);
    const [chat] = await esperarGuardado(pagina, (c) => c[0]?.anclado);
    assert.equal(chat.anclado, chat.mensajes[1].id);
    await anclado.getByRole('button', { name: 'Quitar el anclado' }).click();
    await pagina.waitForFunction(() => document.querySelector('#anclado').hidden);
    await esperarGuardado(pagina, (c) => c[0]?.anclado === null);
  });
});

test('ramificar crea un chat nuevo con la conversación hasta ese mensaje', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('Primera.'), sse('Segunda.')]);
    await mandar(pagina, 'uno');
    await esperarRespuesta(pagina);
    await mandar(pagina, 'dos');
    await esperarRespuesta(pagina, 2);
    const antes = await pagina.evaluate(() => location.hash);
    await menuDeMas(pagina, 'Ramificar en un chat nuevo', 0);
    await pagina.waitForFunction((h) => location.hash !== h && location.hash.startsWith('#/chat/'), antes);
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .msg').length === 2);
    assert.deepEqual(await textosDe(pagina, '#hilo .ia-msg .cuerpo'), ['Primera.']);
    const chats = await esperarGuardado(pagina, (c) => c.length === 2);
    const rama = chats.find((c) => `#/chat/${c.id}` !== antes);
    assert.match(rama.titulo, /^Rama: /);
    assert.deepEqual(rama.mensajes.map((m) => m.texto), ['uno', 'Primera.']);
  });
});

test('copiar, me gusta y leer en voz alta', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('Texto con **negrita**.')]);
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    await herramienta(pagina, 'Copiar').click();
    assert.equal(await pagina.evaluate(() => navigator.clipboard.readText()), 'Texto con **negrita**.');
    const bien = herramienta(pagina, 'Me gusta');
    await bien.click();
    assert.equal(await bien.getAttribute('aria-pressed'), 'true');
    await esperarGuardado(pagina, (c) => c[0]?.mensajes[1]?.valoracion === 'bien');
    await herramienta(pagina, 'No me gusta').click();
    assert.equal(await bien.getAttribute('aria-pressed'), 'false');
    await esperarGuardado(pagina, (c) => c[0]?.mensajes[1]?.valoracion === 'mal');
    const voz = herramienta(pagina, 'Leer en voz alta');
    await voz.click();
    assert.equal(await voz.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await pagina.evaluate(() => window.__dichos), [{ texto: 'Texto con negrita.', idioma: 'es-AR' }]);
    await voz.click();
    assert.equal(await voz.getAttribute('aria-pressed'), 'false');
    assert.equal(await pagina.evaluate(() => window.__cancelados), 1);
  }, {
    contexto: { permissions: ['clipboard-read', 'clipboard-write'] },
    antes: (pagina) => pagina.addInitScript(() => {
      window.__dichos = [];
      window.__cancelados = 0;
      window.speechSynthesis.speak = (u) => { window.__dichos.push({ texto: u.text, idioma: u.lang }); };
      window.speechSynthesis.cancel = () => { window.__cancelados++; };
    }),
  });
});

const VEINTE = Array.from({ length: 20 }, (_, i) => `print(${i + 1})`).join('\n');

test('un bloque de 20 líneas abre el panel de artefactos', async () => {
  await abrirApp(async (pagina, errores) => {
    await simularChat(pagina, [sse(`Te dejo el script:\n\n\`\`\`python\n${VEINTE}\n\`\`\`\n\nY uno corto:\n\n\`\`\`js\nconst a = 1;\n\`\`\`\n`)]);
    await mandar(pagina, 'escribime un script');
    await esperarRespuesta(pagina);
    // El bloque largo es una tarjeta; el corto queda en el texto con su botón Copiar.
    const tarjeta = pagina.locator('#hilo .tarjeta');
    assert.equal(await tarjeta.count(), 1);
    assert.match(await tarjeta.textContent(), /codigo\.py/);
    assert.match(await tarjeta.textContent(), /Código · Python · 20 líneas/);
    assert.equal(await pagina.locator('#hilo .cuerpo pre').count(), 1);
    assert.equal(await textoDe(pagina, '#hilo .cuerpo pre code'), 'const a = 1;');
    assert.equal(await pagina.locator('#hilo .bloque-codigo .boton-copiar').count(), 1);

    await tarjeta.click();
    const panel = pagina.locator('#panel');
    await panel.waitFor();
    assert.equal(await panel.locator('.art-nombre').textContent(), 'codigo.py');
    assert.equal(await panel.getByRole('tab', { name: 'Código' }).getAttribute('aria-selected'), 'true');
    assert.equal((await panel.locator('.codigo code').textContent()).trimEnd(), VEINTE);
    assert.equal(await panel.locator('.numeros').textContent(), Array.from({ length: 20 }, (_, i) => i + 1).join('\n'));
    assert.match(await panel.locator('footer').textContent(), /GPT-OSS 20B · Python · 20 líneas/);

    const [descarga] = await Promise.all([pagina.waitForEvent('download'), panel.getByRole('button', { name: 'Descargar' }).click()]);
    assert.equal(descarga.suggestedFilename(), 'codigo.py');
    const [nueva] = await Promise.all([pagina.context().waitForEvent('page'), panel.getByRole('button', { name: 'Abrir en otra ventana' }).click()]);
    assert.match(nueva.url(), /^blob:/);
    await nueva.close();

    await panel.getByRole('button', { name: 'Cerrar' }).focus();
    await pagina.keyboard.press('Escape');
    await pagina.waitForFunction(() => document.querySelector('#panel').hidden);
    assert.equal(await pagina.evaluate(() => document.activeElement.classList.contains('tarjeta')), true);
    assert.deepEqual(errores, []);
  }, { contexto: { acceptDownloads: true } });
});

test('un bloque corto con nombre de archivo también es artefacto', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('Así:\n\n```js app.js\nconsole.log(1);\n```\n')]);
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    assert.match(await pagina.locator('#hilo .tarjeta').textContent(), /app\.js.*Código · JavaScript · 1 línea/);
  });
});

test('al recargar, la conversación, sus versiones y su artefacto siguen ahí', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('Primera respuesta.'), sse(`El script:\n\n\`\`\`python ventas.py\n${VEINTE}\n\`\`\`\n`)]);
    await mandar(pagina, 'pregunta uno');
    await esperarRespuesta(pagina);
    await pagina.locator('#hilo .yo').getByRole('button', { name: 'Editar' }).click();
    await pagina.getByRole('textbox', { name: 'Editar mensaje' }).fill('pregunta dos');
    await pagina.getByRole('textbox', { name: 'Editar mensaje' }).press('Enter');
    await esperarRespuesta(pagina);
    const [chat] = await esperarGuardado(pagina, (c) => c[0]?.artefactos?.length === 1);
    assert.equal(chat.artefactos[0].nombre, 'ventas.py');
    assert.equal(chat.artefactos[0].lineas, 20);

    await pagina.reload();
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .msg').length === 2);
    assert.equal(await textoDe(pagina, '#hilo .yo .burbuja'), 'pregunta dos');
    assert.equal(await textoDe(pagina, '#hilo .yo .ramas .n'), '2/2');
    assert.equal(await pagina.textContent('#titulo-texto'), 'pregunta uno');
    await pagina.locator('#hilo .tarjeta').click();
    await pagina.locator('#panel .art-nombre').waitFor();
    assert.equal(await pagina.locator('#panel .art-nombre').textContent(), 'ventas.py');
    await pagina.getByRole('button', { name: 'Versión anterior' }).click();
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Primera respuesta.');
  });
});

test('Vista Detallada muestra Cómo lo pensó y el modelo; Enfoque saca las herramientas', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('La respuesta.', { razonamiento: ['Primero ', 'pensé en esto.'] })]);
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    const razon = pagina.locator('#hilo .ia-msg details.razon');
    assert.equal(await razon.locator('summary').textContent(), 'Cómo lo pensó');
    assert.equal(await razon.evaluate((d) => d.open), false);
    assert.equal(await pagina.isVisible('#hilo .ia-msg .meta'), false);

    await pagina.getByRole('tab', { name: 'Detallada' }).click();
    await pagina.waitForFunction(() => document.querySelector('#hilo details.razon').open);
    assert.equal(await razon.locator('.razon-texto').textContent(), 'Primero pensé en esto.');
    await pagina.waitForFunction(() => getComputedStyle(document.querySelector('#hilo .ia-msg .meta')).display !== 'none');
    const meta = await pagina.locator('#hilo .ia-msg .meta').textContent();
    assert.match(meta, /GPT-OSS 20B/);
    assert.match(meta, /Groq/);
    assert.match(meta, /\d+,\d s/);

    await pagina.getByRole('tab', { name: 'Enfoque' }).click();
    await pagina.waitForFunction(() => getComputedStyle(document.querySelector('#hilo .ia-msg .herr')).display === 'none');
    await pagina.getByRole('tab', { name: 'Normal' }).click();
    await pagina.waitForFunction(() => !document.querySelector('#hilo details.razon').open);
  });
});

test('con teclado: Enter manda, Shift+Enter hace salto de línea, el foco vuelve a la caja', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('Recibido.'), sse('Otra vez.')]);
    await pagina.locator('#texto').focus();
    await pagina.keyboard.type('línea uno');
    await pagina.keyboard.press('Shift+Enter');
    await pagina.keyboard.type('línea dos');
    assert.equal(await pagina.inputValue('#texto'), 'línea uno\nlínea dos');
    await pagina.keyboard.press('Enter');
    await esperarRespuesta(pagina);
    assert.equal(pedidos[0].mensajes[0].texto, 'línea uno\nlínea dos');
    assert.equal(await pagina.inputValue('#texto'), '');
    assert.equal(await pagina.evaluate(() => document.activeElement.id), 'texto');
    // Ya en la conversación, el segundo mensaje también deja el foco en la caja.
    await pagina.keyboard.type('otra');
    await pagina.keyboard.press('Enter');
    await esperarRespuesta(pagina, 2);
    assert.equal(await pagina.evaluate(() => document.activeElement.id), 'texto');
    assert.deepEqual(pedidos[1].mensajes.map((m) => m.rol), ['usuario', 'asistente', 'usuario']);
  });
});

test('el HTML de la respuesta se ve como texto y no se ejecuta', async () => {
  await abrirApp(async (pagina, errores) => {
    await simularChat(pagina, [sse('<img src=x onerror="window.pwned=1"><script>window.pwned=2</script> listo')]);
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    assert.equal(await pagina.evaluate(() => window.pwned), undefined);
    assert.equal(await pagina.locator('#hilo .cuerpo img, #hilo .cuerpo script').count(), 0);
    assert.match(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), /<script>/);
    assert.deepEqual(errores, []);
  });
});

test('las instrucciones del proyecto del chat viajan en el pedido', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('Okay.')]);
    await pagina.evaluate(async () => {
      const { abrirAlmacen } = await import('/js/almacen.js');
      const a = await abrirAlmacen();
      await a.proyectos.guardar({ id: 'p', nombre: 'Inglés', instrucciones: 'Respondé en inglés.', creado: 1, actualizado: 1 });
      await a.chats.guardar({ id: 'c1', proyectoId: 'p', titulo: 'En inglés', fijado: false, creado: 1, actualizado: 1,
        mensajes: [{ id: 'm1', rol: 'usuario', texto: 'hi', fecha: 1 }, { id: 'm2', rol: 'asistente', texto: 'Hello.', modelo: 'groq:openai/gpt-oss-20b', fecha: 2 }] });
    });
    await pagina.evaluate(() => { location.hash = '#/chat/c1'; });
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .msg').length === 2);
    await mandar(pagina, 'and now?');
    await esperarRespuesta(pagina, 2);
    assert.equal(pedidos[0].instrucciones, 'Respondé en inglés.');
    assert.deepEqual(pedidos[0].mensajes, [
      { rol: 'usuario', texto: 'hi' }, { rol: 'asistente', texto: 'Hello.' }, { rol: 'usuario', texto: 'and now?' },
    ]);
  });
});

test('un chat que no existe vuelve al inicio con un aviso', async () => {
  await abrirApp(async (pagina) => {
    await pagina.evaluate(() => { location.hash = '#/chat/no-existe'; });
    await pagina.waitForFunction(() => location.hash === '#/' && !document.querySelector('#inicio').hidden);
    assert.match(await pagina.textContent('#aviso'), /No encontré ese chat/);
  });
});

test('a 390 px no hay scroll horizontal, ni con código ancho, tablas, comparar o el panel', async () => {
  await abrirApp(async (pagina, errores) => {
    const largo = 'x'.repeat(300);
    await simularChat(pagina, (cuerpo) => (cuerpo.modelo === 'auto'
      ? sse(`Mirá: ${largo}\n\n| a | b | c | d | e | f |\n|---|---|---|---|---|---|\n| ${largo} | 2 | 3 | 4 | 5 | 6 |\n\n\`\`\`js\nconst ${largo} = 1;\n\`\`\`\n\n\`\`\`python\n${VEINTE}\n\`\`\`\n`,
        { modelo: GPT120, motivo: 'porque pide pensar más', intencion: 'razonar' })
      : sse(`Otra ${largo}`, { modelo: cuerpo.modelo, motivo: 'elegido a mano', intencion: null })));
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    await herramienta(pagina, 'Comparar con otras IAs').click();
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .comparar [data-accion="quedarme"]:not([hidden])').length === 2);
    const sinScroll = () => pagina.evaluate(() => {
      const anchos = [document.documentElement, document.querySelector('#charla'), document.querySelector('#hilo')];
      return anchos.every((el) => el.scrollWidth <= el.clientWidth + 1);
    });
    assert.equal(await sinScroll(), true);
    const cols = await pagina.locator('#hilo .comparar .col').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
    assert.equal(cols[0], cols[1], 'en el celular las columnas van una debajo de la otra');
    await pagina.locator('#hilo .tarjeta').click();
    await pagina.locator('#panel .art-nombre').waitFor();
    assert.equal(await sinScroll(), true);
    const panel = await pagina.locator('#panel').boundingBox();
    assert.ok(panel.x >= 0 && panel.x + panel.width <= 390);
    assert.deepEqual(errores, []);
  }, { ancho: 390, alto: 844 });
});

// ---- ronda de arreglos 1 ----

test('doble clic en Comparar manda solo dos pedidos y Detener corta los dos', async () => {
  const columnas = [];
  servidor.ponerApi(async (req, res) => {
    let cuerpo = '';
    for await (const c of req) cuerpo += c;
    const { modelo } = JSON.parse(cuerpo);
    if (modelo === 'auto') {
      res.writeHead(200, encabezados({ modelo: GPT120, motivo: 'porque pide pensar más', intencion: 'razonar' }));
      res.end(trozo('La de Auto.') + FIN);
      return;
    }
    const registro = { modelo, cerrado: false };
    columnas.push(registro);
    res.on('close', () => { registro.cerrado = true; });
    res.writeHead(200, encabezados({ modelo, motivo: 'elegido a mano', intencion: null }));
    res.flushHeaders();
    res.write(trozo(`Empieza ${modelo}. `));
  });
  await abrirApp(async (pagina) => {
    await mandar(pagina, 'armame un plan');
    await esperarRespuesta(pagina);
    await herramienta(pagina, 'Comparar con otras IAs').dblclick();
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .comparar .col .cuerpo').length === 2);
    await pagina.waitForTimeout(400);
    assert.deepEqual(columnas.map((c) => c.modelo).sort(), [GLM, QWEN].sort());
    assert.equal(await pagina.getAttribute('#mandar', 'aria-label'), 'Detener');
    await pagina.getByRole('button', { name: 'Detener' }).click();
    await esperarRespuesta(pagina);
    const limite = Date.now() + 3000;
    while (columnas.some((c) => !c.cerrado) && Date.now() < limite) await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(columnas.map((c) => c.cerrado), [true, true]);
    assert.deepEqual(await textosDe(pagina, '#hilo .comparar .col .cortado'), ['Detuviste la respuesta.', 'Detuviste la respuesta.']);
  }, { retrasoCupo: 150 });
});

test('mientras se prepara Comparar, Enter no manda otro mensaje', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, (cuerpo) => (cuerpo.modelo === 'auto'
      ? sse('La de Auto.', { modelo: GPT120, motivo: 'porque pide pensar más', intencion: 'razonar' })
      : sse('Otra.', { modelo: cuerpo.modelo, motivo: 'elegido a mano', intencion: null })));
    await mandar(pagina, 'armame un plan');
    await esperarRespuesta(pagina);
    await herramienta(pagina, 'Comparar con otras IAs').click();
    await mandar(pagina, 'otra cosa');
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .comparar [data-accion="quedarme"]:not([hidden])').length === 2);
    await esperarRespuesta(pagina);
    assert.deepEqual(pedidos.map((p) => p.modelo).filter((m) => m === 'auto'), ['auto']);
    assert.equal(pedidos.length, 3);
    assert.equal(await pagina.inputValue('#texto'), 'otra cosa');
  }, { retrasoCupo: 300 });
});

test('una respuesta que termina solo con lo que pensó muestra No pude responder y conserva Cómo lo pensó', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('', { razonamiento: ['Pensé mucho y no llegué.'] }), sse('Ahora sí.')]);
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    const caja = pagina.locator('#hilo .error-msg');
    assert.match(await caja.textContent(), /No pude responder/);
    assert.equal(await caja.getByRole('button', { name: 'Reintentar' }).count(), 1);
    assert.equal(await caja.getByRole('button', { name: 'Probar con otro' }).count(), 1);
    assert.equal(await pagina.locator('#hilo .ia-msg details.razon .razon-texto').textContent(), 'Pensé mucho y no llegué.');
    await esperarGuardado(pagina, (c) => c[0]?.mensajes[1]?.error?.tipo === 'vacia');
    await caja.getByRole('button', { name: 'Reintentar' }).click();
    await esperarRespuesta(pagina);
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Ahora sí.');
    assert.equal(await pagina.locator('#hilo .error-msg').count(), 0);
    assert.equal(pedidos.length, 2);
  });
});

test('una respuesta que termina sin nada muestra No pude responder', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('')]);
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    const caja = pagina.locator('#hilo .error-msg');
    assert.match(await caja.textContent(), /No pude responder/);
    assert.equal(await caja.getByRole('button', { name: 'Probar con otro' }).count(), 1);
    assert.equal(await pagina.locator('#hilo .ia-msg .cuerpo').count(), 0);
  });
});

test('Detener antes del primer pedacito deja Reintentar', async () => {
  let n = 0;
  servidor.ponerApi(async (req, res) => {
    for await (const c of req) void c;
    n++;
    res.writeHead(200, encabezados());
    res.flushHeaders();
    if (n > 1) res.end(trozo('Ahora sí.') + FIN);
  });
  await abrirApp(async (pagina) => {
    await mandar(pagina, 'hola');
    await pagina.locator('#hilo .ia-msg .chip .n-ia').waitFor();
    await pagina.getByRole('button', { name: 'Detener' }).click();
    await esperarRespuesta(pagina);
    const cortado = pagina.locator('#hilo .ia-msg .cortado');
    assert.match(await cortado.textContent(), /Detuviste la respuesta\./);
    await cortado.getByRole('button', { name: 'Reintentar' }).click();
    await esperarRespuesta(pagina);
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Ahora sí.');
  });
});

test('Deshacer después de irse y volver al chat devuelve el mensaje en su lugar', async () => {
  await abrirApp(async (pagina) => {
    let n = 0;
    await simularChat(pagina, () => { n++; return sse(`R${n}.`); });
    await mandar(pagina, 'uno');
    await esperarRespuesta(pagina);
    await mandar(pagina, 'dos');
    await esperarRespuesta(pagina, 2);
    const id = await pagina.evaluate(() => location.hash);
    await menuDeMas(pagina, 'Eliminar', 0);
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .ia-msg').length === 1);
    await pagina.hover('#aviso'); // el aviso no se va mientras el puntero está encima
    await pagina.evaluate(() => { location.hash = '#/'; });
    await pagina.waitForFunction(() => !document.querySelector('#inicio').hidden);
    await pagina.evaluate((h) => { location.hash = h; }, id);
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .msg').length === 3);
    await mandar(pagina, 'tres');
    await esperarRespuesta(pagina, 2);
    await pagina.locator('#aviso').getByRole('button', { name: 'Deshacer' }).click();
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .ia-msg').length === 3);
    assert.deepEqual(await textosDe(pagina, '#hilo .msg .burbuja, #hilo .msg .cuerpo'), ['uno', 'R1.', 'dos', 'R2.', 'tres', 'R3.']);
    await esperarGuardado(pagina, (c) => c[0]?.mensajes.map((m) => m.texto).join() === 'uno,R1.,dos,R2.,tres,R3.');
  });
});

test('tocando Quitar el anclado o Guardar y responder, el foco no va a la caja (no abre el teclado)', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('Importante.'), sse('Nueva.')]);
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    await herramienta(pagina, 'Más opciones').tap();
    await pagina.locator('#flota').getByRole('menuitem', { name: 'Anclar arriba del chat' }).tap();
    await pagina.locator('#anclado').waitFor();
    await pagina.getByRole('button', { name: 'Quitar el anclado' }).tap();
    await pagina.waitForFunction(() => document.querySelector('#anclado').hidden);
    assert.notEqual(await pagina.evaluate(() => document.activeElement.id), 'texto');

    await pagina.locator('#hilo .yo').getByRole('button', { name: 'Editar' }).tap();
    await pagina.getByRole('textbox', { name: 'Editar mensaje' }).fill('hola de nuevo');
    await pagina.getByRole('button', { name: 'Guardar y responder' }).tap();
    await esperarRespuesta(pagina);
    assert.equal(await textoDe(pagina, '#hilo .ia-msg .cuerpo'), 'Nueva.');
    assert.notEqual(await pagina.evaluate(() => document.activeElement.id), 'texto');
  }, { ancho: 390, alto: 844, contexto: { hasTouch: true } });
});

test('leer en voz alta sigue marcado al repintar y se calla al archivar ese mensaje', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('Para escuchar.')]);
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    await herramienta(pagina, 'Leer en voz alta').click();
    await pagina.evaluate(() => window.dispatchEvent(new CustomEvent('quantum:modelos'))); // repinta el hilo
    assert.equal(await herramienta(pagina, 'Leer en voz alta').getAttribute('aria-pressed'), 'true');
    await menuDeMas(pagina, 'Archivar');
    await pagina.locator('#hilo .archivado').waitFor();
    assert.equal(await pagina.evaluate(() => window.__cancelados), 1);
  }, {
    antes: (pagina) => pagina.addInitScript(() => {
      window.__cancelados = 0;
      window.speechSynthesis.speak = () => {};
      window.speechSynthesis.cancel = () => { window.__cancelados++; };
    }),
  });
});

// ---- Arreglos de la revisión de la Tarea 13 (hechos en la Tarea 14) ----

test('Deshacer no devuelve un mensaje a otra rama: si su lugar ya no se ve, avisa que no se pudo', async () => {
  await abrirApp(async (pagina) => {
    let n = 0;
    await simularChat(pagina, () => { n++; return sse(`R${n}.`); });
    const textos = () => textosDe(pagina, '#hilo .msg .burbuja, #hilo .msg .cuerpo');
    await mandar(pagina, 'u1');
    await esperarRespuesta(pagina);
    await pagina.locator('#hilo .yo').getByRole('button', { name: 'Editar' }).click();
    await pagina.getByRole('textbox', { name: 'Editar mensaje' }).fill('u1 bis');
    await pagina.getByRole('textbox', { name: 'Editar mensaje' }).press('Enter');
    await esperarRespuesta(pagina);
    await mandar(pagina, 'u2');
    await esperarRespuesta(pagina, 2);
    assert.deepEqual(await textos(), ['u1 bis', 'R2.', 'u2', 'R3.']);
    await menuDeMas(pagina, 'Eliminar', 1);
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .ia-msg').length === 1);
    await pagina.hover('#aviso');
    await pagina.evaluate(() => document.querySelector('#hilo .yo [data-accion="anterior"]').click());
    await pagina.waitForFunction(() => document.querySelector('#hilo .yo .burbuja').textContent === 'u1');
    await pagina.locator('#aviso').getByRole('button', { name: 'Deshacer' }).click();
    await pagina.locator('#aviso').getByText('No se pudo deshacer').waitFor();
    assert.deepEqual(await textos(), ['u1', 'R1.']);
    const [chat] = await esperarGuardado(pagina, (c) => c[0]?.mensajes.map((m) => m.texto).join() === 'u1,R1.');
    assert.equal(chat.mensajes.length, 2);
    // La otra rama sigue como estaba, sin el mensaje borrado.
    await pagina.locator('#hilo .yo').first().getByRole('button', { name: 'Versión siguiente' }).click();
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .msg').length === 3);
    assert.deepEqual(await textos(), ['u1 bis', 'R2.', 'u2']);
  });
});

test('si pintar la conversación falla al mandar, reintentar o editar, la caja no queda trabada', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('Bien.')]);
    await mandar(pagina, 'uno');
    await esperarRespuesta(pagina);
    // Cada vez, el próximo append o replaceChildren de #hilo falla una sola vez.
    const romper = (metodo) => pagina.evaluate((m) => {
      const hilo = document.getElementById('hilo');
      hilo[m] = function fallar() {
        delete hilo[m];
        throw new Error('falla de prueba');
      };
    }, metodo);
    const libre = () => pagina.waitForFunction(() => document.querySelector('#mandar').getAttribute('aria-label') === 'Mandar'
      && !document.querySelector('#caja').classList.contains('pensando'));

    // Mandar desde un chat abierto.
    await romper('append');
    await mandar(pagina, 'dos');
    await libre();
    // Reintentar con otra IA (pinta el hilo después de crear la versión).
    await romper('replaceChildren');
    await herramienta(pagina, 'Reintentar con otra IA', 0).click();
    await pagina.locator('#flota').getByRole('menuitem', { name: /Auto/ }).click();
    await libre();
    // Editar un mensaje propio.
    await romper('replaceChildren');
    await pagina.locator('#hilo .yo').first().getByRole('button', { name: 'Editar' }).click();
    await pagina.getByRole('textbox', { name: 'Editar mensaje' }).fill('uno editado');
    await pagina.getByRole('textbox', { name: 'Editar mensaje' }).press('Enter');
    await libre();
    // Después de todo eso, mandar sigue andando.
    const antes = pedidos.length;
    await mandar(pagina, 'tres');
    await pagina.waitForFunction(() => [...document.querySelectorAll('#hilo .yo .burbuja')].some((b) => b.textContent === 'tres'));
    await esperarRespuesta(pagina);
    assert.equal(pedidos.length, antes + 1);
    assert.equal(await pagina.locator('#hilo [aria-busy="true"]').count(), 0);
  });
});

test('leer en voz alta se calla si editar o cambiar de versión esconde la respuesta que se lee', async () => {
  await abrirApp(async (pagina) => {
    let n = 0;
    await simularChat(pagina, () => { n++; return sse(`R${n}.`); });
    await mandar(pagina, 'uno');
    await esperarRespuesta(pagina);
    await mandar(pagina, 'dos');
    await esperarRespuesta(pagina, 2);
    // Se lee la segunda respuesta y se edita el primer mensaje: esa respuesta deja de verse.
    await herramienta(pagina, 'Leer en voz alta', 1).click();
    await pagina.locator('#hilo .yo').first().getByRole('button', { name: 'Editar' }).click();
    await pagina.getByRole('textbox', { name: 'Editar mensaje' }).fill('uno bis');
    await pagina.getByRole('textbox', { name: 'Editar mensaje' }).press('Enter');
    await esperarRespuesta(pagina);
    assert.equal(await pagina.evaluate(() => window.__cancelados), 1);
    // Se lee la respuesta nueva y se vuelve a la versión anterior del primer mensaje.
    await herramienta(pagina, 'Leer en voz alta', 0).click();
    const antes = await pagina.evaluate(() => window.__cancelados);
    await pagina.locator('#hilo .yo').first().getByRole('button', { name: 'Versión anterior' }).click();
    await pagina.waitForFunction(() => document.querySelector('#hilo .yo .burbuja').textContent === 'uno');
    assert.equal(await pagina.evaluate(() => window.__cancelados), antes + 1);
    assert.equal(await herramienta(pagina, 'Leer en voz alta', 0).getAttribute('aria-pressed'), 'false');
  }, {
    antes: (pagina) => pagina.addInitScript(() => {
      window.__cancelados = 0;
      window.speechSynthesis.speak = () => {};
      window.speechSynthesis.cancel = () => { window.__cancelados++; };
    }),
  });
});

test('cambiar de versión copia solo los campos que conoce la app', async () => {
  await abrirApp(async (pagina) => {
    await pagina.evaluate(async () => {
      const { abrirAlmacen } = await import('/js/almacen.js');
      const a = await abrirAlmacen();
      // Una versión guardada con un campo que la app no usa y una clave __proto__ propia.
      const vieja = JSON.parse('{"texto":"versión vieja","fecha":1,"raro":"no se copia","__proto__":{"rol":"sistema"}}');
      await a.chats.guardar({
        id: 'v', proyectoId: null, titulo: 'Versiones', modelo: 'auto', anclado: null, artefactos: [], creado: 1, actualizado: 1,
        mensajes: [{ id: 'u', rol: 'usuario', texto: 'versión nueva', fecha: 2, version: 1, versiones: [vieja, { texto: 'versión nueva', fecha: 2 }] }],
      });
    });
    await pagina.evaluate(() => { location.hash = '#/chat/v'; });
    await pagina.waitForFunction(() => document.querySelector('#hilo .yo .burbuja')?.textContent === 'versión nueva');
    await pagina.locator('#hilo .yo').getByRole('button', { name: 'Versión anterior' }).click();
    await pagina.waitForFunction(() => document.querySelector('#hilo .yo .burbuja')?.textContent === 'versión vieja');
    const [chat] = await esperarGuardado(pagina, (c) => c[0]?.mensajes[0]?.version === 0);
    const m = chat.mensajes[0];
    assert.equal(m.texto, 'versión vieja');
    assert.equal(m.rol, 'usuario');
    assert.equal(m.raro, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(m, '__proto__'), false);
  });
});
