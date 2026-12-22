'use strict';
// Selector de IA, Tus claves, cupo, Configuración, comentarios y borrar todo. /api se simula con
// page.route o, para lo que llega de a poco, con el servidor de prueba (ponerApi). Las claves de las
// pruebas son falsas a propósito (prueba-123): nunca una clave real.
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { iniciarServidor } = require('./servidor.cjs');
const { nuevoContexto } = require('./ayudas.cjs');

const GPT20 = 'groq:openai/gpt-oss-20b';
const GPT120 = 'groq:openai/gpt-oss-120b';
const CUPO = { mensaje: { usados: 3, limite: 40 } };
const CLAVE = 'prueba-123';

let servidor;
let navegador;
let CATALOGO;
let TEXTOS;

before(async () => {
  const { catalogoPublico } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'src', 'modelos.js')).href);
  CATALOGO = catalogoPublico();
  ({ TEXTOS } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'public', 'js', 'textos.js')).href));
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
const FIN = 'data: [DONE]\n\n';
const encabezados = (modelo = GPT20) => ({
  'content-type': 'text/event-stream', 'x-quantum-modelo': modelo, 'x-quantum-motivo': encodeURIComponent('para responder rápido'),
  'x-quantum-casa': '1', 'x-quantum-intencion': 'charla',
});
const sse = (texto, modelo) => ({ status: 200, headers: encabezados(modelo), body: trozo(texto) + FIN });
const error = (estado, cuerpo) => ({ status: estado, contentType: 'application/json', body: JSON.stringify(cuerpo) });

// ---- datos de partida ----
const chat = (id, titulo, extra = {}) => ({
  id, proyectoId: null, titulo, fijado: false, modelo: 'auto', anclado: null, artefactos: [],
  mensajes: [
    { id: `${id}-u`, rol: 'usuario', texto: `pregunta de ${titulo}`, fecha: 1 },
    { id: `${id}-a`, rol: 'asistente', texto: `respuesta de ${titulo}`, modelo: GPT20, fecha: 2 },
  ],
  creado: 1, actualizado: 1, ...extra,
});
const proyecto = (id, nombre) => ({ id, nombre, instrucciones: '', creado: 1, actualizado: 1 });

// ---- la app ----
// cupo: un objeto o una función (n.º de pedido) => objeto. claves: lo que hay en localStorage al abrir.
// propios: { [proveedor]: respuesta de /api/modelos-propios } (un número es un estado de error).
async function abrirApp(fn, {
  ancho = 1280, alto = 860, reducido = true, contexto: opciones = {}, antes, datos, tema, cupo = CUPO, claves,
  ajustes, propios = {}, listo: esperar = listo,
} = {}) {
  const contexto = await nuevoContexto(navegador, {
    viewport: { width: ancho, height: alto }, deviceScaleFactor: 1, reducedMotion: reducido ? 'reduce' : 'no-preference',
    ...(tema ? { colorScheme: tema } : {}), ...opciones,
  });
  try {
    const pagina = await contexto.newPage();
    pagina.setDefaultTimeout(8000);
    const errores = [];
    const urls = [];
    pagina.on('console', (msj) => { if (msj.type() === 'error') errores.push(msj.text()); });
    pagina.on('pageerror', (err) => errores.push(err.message));
    pagina.on('request', (r) => urls.push(r.url()));
    pagina.__urls = urls;
    await pagina.route('**/api/modelos', (ruta) => ruta.fulfill({ json: CATALOGO }));
    let pedidosCupo = 0;
    await pagina.route('**/api/cupo', (ruta) => ruta.fulfill({ json: typeof cupo === 'function' ? cupo(pedidosCupo++) : cupo }));
    pagina.__propios = [];
    await pagina.route('**/api/modelos-propios**', async (ruta) => {
      const url = new URL(ruta.request().url());
      const proveedor = url.searchParams.get('proveedor');
      pagina.__propios.push({ proveedor, claves: ruta.request().headers()['x-quantum-claves'] ?? null });
      const r = typeof propios[proveedor] === 'function' ? await propios[proveedor]() : propios[proveedor];
      if (typeof r === 'number') return ruta.fulfill(error(r, { error: r === 401 ? 'clave' : 'proveedor', mensaje: 'no', proveedor }));
      return ruta.fulfill({ json: r ?? { modelos: [] } });
    });
    if (claves || ajustes) {
      await pagina.addInitScript(({ c, a }) => {
        if (sessionStorage.getItem('__sembrado')) return;
        sessionStorage.setItem('__sembrado', '1');
        if (c) localStorage.setItem('quantum.claves', JSON.stringify(c));
        for (const [k, v] of Object.entries(a || {})) localStorage.setItem(k, v);
      }, { c: claves, a: ajustes });
    }
    if (antes) await antes(pagina);
    await pagina.goto(servidor.url + '/');
    await esperar(pagina);
    if (datos) {
      await sembrar(pagina, datos);
      await pagina.reload();
      await esperar(pagina);
      await pagina.waitForFunction((n) => document.querySelectorAll('#lista .chat').length === n,
        datos.chats.filter((c) => !c.archivado).length);
    }
    return await fn(pagina, errores);
  } finally {
    await contexto.close();
  }
}

const listo = (pagina) => pagina.waitForFunction(() => document.querySelectorAll('#ias .ia').length > 0
  && /^\d+ de \d+ hoy$/.test(document.querySelector('#cupo-texto')?.textContent ?? ''));

async function sembrar(pagina, { proyectos = [], chats = [] }) {
  await pagina.evaluate(async (d) => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    for (const p of d.proyectos) await a.proyectos.guardar(p);
    for (const c of d.chats) await a.chats.guardar(c);
  }, { proyectos, chats });
}

// Simula /api/chat. Devuelve los pedidos que llegaron, con el encabezado de las claves ya leído.
async function simularChat(pagina, respuestas) {
  const pedidos = [];
  await pagina.route('**/api/chat', async (ruta) => {
    const cuerpo = JSON.parse(ruta.request().postData());
    const crudo = ruta.request().headers()['x-quantum-claves'];
    cuerpo.__claves = crudo ? JSON.parse(Buffer.from(crudo, 'base64').toString('utf8')) : null;
    pedidos.push(cuerpo);
    const n = pedidos.length - 1;
    const r = typeof respuestas === 'function' ? await respuestas(cuerpo, n) : respuestas[Math.min(n, respuestas.length - 1)];
    await ruta.fulfill(r);
  });
  return pedidos;
}

// Simula /api/comentario: guarda los cuerpos y responde con estado.
async function simularComentarios(pagina, estado = 201) {
  const recibidos = [];
  await pagina.route('**/api/comentario', async (ruta) => {
    recibidos.push(JSON.parse(ruta.request().postData()));
    await ruta.fulfill(estado === 201 ? { status: 201, json: { ok: true } }
      : error(estado, { error: estado === 429 ? 'cupo' : 'proveedor', mensaje: 'no' }));
  });
  return recibidos;
}

// Un streaming que manda un primer trozo y no termina nunca (hasta que se corta).
function streamingSinFin(primero) {
  const estado = { cerrado: false };
  servidor.ponerApi(async (req, res) => {
    if (req.url !== '/api/chat') { res.writeHead(404); res.end(); return; }
    req.resume();
    res.on('close', () => { estado.cerrado = true; });
    res.writeHead(200, encabezados());
    res.flushHeaders();
    res.write(trozo(primero));
  });
  return estado;
}

async function mandar(pagina, texto) {
  await pagina.locator('#texto').fill(texto);
  await pagina.locator('#texto').press('Enter');
}

async function esperarRespuesta(pagina, n = 1) {
  await pagina.waitForFunction((cuantas) => {
    const respuestas = document.querySelectorAll('#hilo .ia-msg');
    return respuestas.length >= cuantas && !document.querySelector('#hilo [aria-busy="true"]')
      && document.querySelector('#mandar').getAttribute('aria-label') === 'Mandar';
  }, n);
}

async function leerAlmacen(pagina) {
  return pagina.evaluate(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    return { chats: await a.chats.listar(), proyectos: await a.proyectos.listar() };
  });
}

async function esperarAlmacen(pagina, condicion, ms = 4000) {
  const limite = Date.now() + ms;
  let datos;
  while (Date.now() < limite) {
    datos = await leerAlmacen(pagina);
    if (condicion(datos)) return datos;
    await new Promise((r) => setTimeout(r, 60));
  }
  assert.fail(`el almacén no llegó al estado esperado: ${JSON.stringify(datos).slice(0, 800)}`);
}

const enfocado = (pagina) => pagina.evaluate(() => {
  const el = document.activeElement;
  return { id: el?.id || '', etiqueta: el?.getAttribute('aria-label') || '', texto: el?.textContent?.trim() || '', tag: el?.tagName || '' };
});
// Cerrar un <dialog> devuelve el foco en el evento close, que llega después: se espera a que llegue.
async function esperarFoco(pagina, campo, valor) {
  await pagina.waitForFunction(([c, v]) => {
    const el = document.activeElement;
    const datos = { id: el?.id || '', etiqueta: el?.getAttribute('aria-label') || '', texto: el?.textContent?.trim() || '' };
    return datos[c] === v;
  }, [campo, valor], { timeout: 3000 }).catch(() => {});
  assert.equal((await enfocado(pagina))[campo], valor);
}
const clavesGuardadas = (pagina) => pagina.evaluate(() => JSON.parse(localStorage.getItem('quantum.claves') || 'null'));
const menu = (pagina) => pagina.locator('#flota');
const ajustes = (pagina) => pagina.locator('#ajustes');
const fila = (pagina, proveedor) => pagina.locator(`#ajustes .prov[data-proveedor="${proveedor}"]`);
const herramienta = (pagina, nombre) => pagina.locator('#hilo .ia-msg').last().getByRole('button', { name: nombre, exact: true });
const nombreDe = (id) => CATALOGO.modelos.find((m) => m.id === id).nombre;

async function abrirSelector(pagina) {
  await pagina.locator('#modelo').click();
  await pagina.waitForFunction(() => document.querySelector('#flota').matches(':popover-open')
    && document.querySelector('#flota').getAttribute('role') === 'menu');
}

async function abrirAjustes(pagina, seccion) {
  await pagina.locator('#b-usuario').click();
  await menu(pagina).getByRole('menuitem', { name: 'Configuración', exact: true }).click();
  await pagina.waitForFunction(() => document.querySelector('#ajustes').open);
  if (seccion) await ajustes(pagina).getByRole('tab', { name: seccion, exact: true }).click();
}

// ---- selector de IA ----

test('el selector muestra Auto, los modelos gratis y los que necesitan clave', async () => {
  await abrirApp(async (pagina, errores) => {
    const boton = pagina.locator('#modelo');
    assert.equal(await boton.getAttribute('aria-haspopup'), 'menu');
    assert.equal(await boton.getAttribute('aria-expanded'), 'false');
    await abrirSelector(pagina);
    assert.equal(await boton.getAttribute('aria-expanded'), 'true');
    const items = await menu(pagina).locator('[role^="menuitem"], .m-tit').evaluateAll((els) => els.map((e) => ({
      rol: e.getAttribute('role'), texto: e.querySelector('.t > :first-child')?.textContent ?? e.textContent,
      marcado: e.getAttribute('aria-checked'), deshabilitado: e.disabled === true,
      detalle: e.querySelector('small')?.textContent ?? '',
    })));
    assert.deepEqual(items[0], { rol: 'menuitemradio', texto: 'Auto', marcado: 'true', deshabilitado: false, detalle: TEXTOS.selector.autoDetalle });
    assert.equal(items[1].texto, 'Gratis, sin clave');
    const gratis = items.slice(2, 2 + CATALOGO.modelos.length);
    assert.deepEqual(gratis.map((i) => i.texto), CATALOGO.modelos.map((m) => m.nombre));
    assert.ok(gratis.every((i) => i.rol === 'menuitemradio' && i.marcado === 'false'));
    for (const [i, m] of CATALOGO.modelos.entries()) {
      assert.equal(gratis[i].deshabilitado, false, m.nombre);
      assert.equal(gratis[i].detalle, m.para, m.nombre);
    }
    assert.equal(gratis.length, 7);
    const resto = items.slice(2 + CATALOGO.modelos.length);
    assert.deepEqual(resto.map((i) => i.texto), ['Con tu clave', 'Agregá tu clave']);
    assert.equal(resto[1].rol, 'menuitem');
    // Escape lo cierra y el foco vuelve al botón.
    await pagina.keyboard.press('Escape');
    assert.equal((await enfocado(pagina)).id, 'modelo');
    assert.equal(await boton.getAttribute('aria-expanded'), 'false');
    // "Agregá tu clave" abre Configuración en Modelos y claves.
    await abrirSelector(pagina);
    await menu(pagina).getByRole('menuitem', { name: /Agregá tu clave/ }).click();
    await pagina.waitForFunction(() => document.querySelector('#ajustes').open);
    assert.equal(await ajustes(pagina).getByRole('tab', { selected: true }).textContent(), 'Modelos y claves');
    assert.deepEqual(errores, []);
  });
});

test('el selector se maneja con el teclado: flechas, Enter y Escape', async () => {
  await abrirApp(async (pagina) => {
    await pagina.locator('#modelo').focus();
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelector('#flota').matches(':popover-open'));
    // El foco empieza en la opción elegida (Auto) y las flechas recorren las demás.
    assert.match((await enfocado(pagina)).texto, /^Auto/);
    await pagina.keyboard.press('ArrowDown');
    assert.match((await enfocado(pagina)).texto, new RegExp(`^${nombreDe(GPT20)}`));
    await pagina.keyboard.press('ArrowDown');
    await pagina.keyboard.press('Enter');
    assert.equal(await pagina.textContent('#modelo-texto'), nombreDe(GPT120));
    assert.equal((await enfocado(pagina)).id, 'modelo');
  });
});

test('elegir una IA cambia la Q y se recuerda en el chat', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('Hola.', GPT120)]);
    await pagina.evaluate(() => { location.hash = '#/chat/a'; });
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .msg').length === 2);
    await abrirSelector(pagina);
    await menu(pagina).getByRole('menuitemradio', { name: new RegExp(`^${nombreDe(GPT120)}`) }).click();
    assert.equal(await pagina.textContent('#modelo-texto'), nombreDe(GPT120));
    assert.equal(await pagina.evaluate(() => document.querySelector('#modelo').style.getPropertyValue('--c')), 'var(--ia-openai)');
    // El electrón de la Q toma el color de la empresa.
    const color = await pagina.evaluate(() => getComputedStyle(document.querySelector('#modelo .q-e')).fill);
    const openai = await pagina.evaluate(() => {
      const sonda = document.createElement('span');
      sonda.style.setProperty('color', 'var(--ia-openai)');
      document.querySelector('#app').append(sonda);
      const c = getComputedStyle(sonda).color;
      sonda.remove();
      return c;
    });
    assert.equal(color, openai);
    await esperarAlmacen(pagina, (d) => d.chats.find((c) => c.id === 'a')?.modelo === GPT120);
    // Otro chat tiene su propia elección; al volver, el selector muestra la de este.
    await pagina.evaluate(() => { location.hash = '#/chat/b'; });
    await pagina.waitForFunction(() => document.querySelector('#titulo-texto').textContent === 'Chat B');
    assert.equal(await pagina.textContent('#modelo-texto'), 'Auto');
    assert.equal(await pagina.evaluate(() => document.querySelector('#modelo').style.getPropertyValue('--c')), '');
    await pagina.evaluate(() => { location.hash = '#/chat/a'; });
    await pagina.waitForFunction(() => document.querySelector('#titulo-texto').textContent === 'Chat A');
    assert.equal(await pagina.textContent('#modelo-texto'), nombreDe(GPT120));
    await mandar(pagina, 'otra pregunta');
    await esperarRespuesta(pagina, 2);
    assert.equal(pedidos[0].modelo, GPT120);
    // Al recargar sigue: es del chat, no de la pestaña.
    await pagina.reload();
    await listo(pagina);
    await pagina.waitForFunction(() => document.querySelector('#titulo-texto').textContent === 'Chat A');
    assert.equal(await pagina.textContent('#modelo-texto'), nombreDe(GPT120));
    // Un chat nuevo empieza en Auto.
    await pagina.keyboard.press('Control+Shift+O');
    await pagina.waitForFunction(() => !document.querySelector('#inicio').hidden);
    assert.equal(await pagina.textContent('#modelo-texto'), 'Auto');
  }, { datos: { chats: [chat('a', 'Chat A', { actualizado: 2 }), chat('b', 'Chat B')] } });
});

// ---- Tus claves ----

test('guardar una clave la manda en x-quantum-claves y borrarla deja de mandarla', async () => {
  await abrirApp(async (pagina, errores) => {
    const pedidos = await simularChat(pagina, [sse('Hola.')]);
    await abrirAjustes(pagina, 'Modelos y claves');
    const panel = ajustes(pagina).getByRole('tabpanel');
    assert.match(await panel.textContent(), /Tus claves se guardan solo en este navegador\. Cada una viaja cifrada a Quantum cuando elegís uno de sus modelos y para pedir la lista de esos modelos\. La que usa Auto va con cada mensaje que mandás con Auto\. No se guardan en ningún otro lado\./);
    // Una fila por proveedor con clave propia, con su link oficial y lo que desbloquea.
    const propios = CATALOGO.proveedores.filter((p) => !p.casa);
    assert.equal(await ajustes(pagina).locator('.prov').count(), propios.length);
    const deepseek = propios.find((p) => p.id === 'deepseek');
    const f = fila(pagina, 'deepseek');
    assert.match(await f.textContent(), new RegExp(deepseek.desbloquea));
    const link = f.getByRole('link', { name: /Sacá tu clave/ });
    assert.equal(await link.getAttribute('href'), deepseek.linkClave);
    assert.equal(await link.getAttribute('target'), '_blank');
    assert.match(await link.getAttribute('rel'), /noopener/);

    const agregar = f.getByRole('button', { name: 'Agregar clave' });
    assert.equal(await agregar.getAttribute('aria-expanded'), 'false');
    await agregar.click();
    const campo = f.getByLabel('Clave de DeepSeek');
    assert.equal((await enfocado(pagina)).etiqueta, 'Clave de DeepSeek');
    assert.equal(await campo.getAttribute('type'), 'password');
    assert.equal(await campo.getAttribute('autocomplete'), 'off');
    assert.equal(await campo.getAttribute('spellcheck'), 'false');
    // Que los gestores de contraseñas no ofrezcan guardarla.
    for (const atributo of ['data-1p-ignore', 'data-lpignore', 'data-bwignore']) assert.notEqual(await campo.getAttribute(atributo), null, atributo);
    await campo.fill(CLAVE);
    const ver = f.getByRole('button', { name: 'Mostrar la clave' });
    await ver.click();
    assert.equal(await campo.getAttribute('type'), 'text');
    assert.equal(await ver.getAttribute('aria-pressed'), 'true');
    await ver.click();
    assert.equal(await campo.getAttribute('type'), 'password');
    await f.getByRole('button', { name: 'Guardar', exact: true }).click();
    await f.getByText('Guardada', { exact: false }).waitFor();
    assert.deepEqual(await clavesGuardadas(pagina), { deepseek: CLAVE });
    // La clave no queda en ningún lado de la página (ni en un campo).
    assert.equal(await pagina.evaluate((c) => document.documentElement.outerHTML.includes(c)
      || [...document.querySelectorAll('input, textarea')].some((i) => i.value.includes(c)), CLAVE), false);
    // Solo vive en quantum.claves.
    assert.deepEqual(await pagina.evaluate((c) => Object.keys(localStorage).filter((k) => localStorage.getItem(k).includes(c)), CLAVE), ['quantum.claves']);
    await pagina.keyboard.press('Escape');

    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    assert.deepEqual(pedidos[0].__claves, { deepseek: CLAVE });
    // Sus modelos se piden con la clave en el encabezado, nunca en la dirección.
    assert.ok(pagina.__propios.some((p) => p.proveedor === 'deepseek' && p.claves));
    assert.ok(pagina.__urls.every((u) => !u.includes(CLAVE)));

    await abrirAjustes(pagina, 'Modelos y claves');
    await fila(pagina, 'deepseek').getByRole('button', { name: 'Borrar', exact: true }).click();
    assert.equal(await clavesGuardadas(pagina), null);
    await pagina.keyboard.press('Escape');
    await mandar(pagina, 'otra');
    await esperarRespuesta(pagina, 2);
    assert.equal(pedidos[1].__claves, null);
    assert.deepEqual(errores, []);
  });
});

test('una clave con espacios o letras raras no se guarda y dice por qué', async () => {
  await abrirApp(async (pagina) => {
    await abrirAjustes(pagina, 'Modelos y claves');
    const f = fila(pagina, 'openai');
    await f.getByRole('button', { name: 'Agregar clave' }).click();
    const campo = f.getByLabel('Clave de OpenAI');
    await campo.fill('sk prueba ñ');
    await f.getByRole('button', { name: 'Guardar', exact: true }).click();
    assert.match(await f.locator('[role="alert"]').textContent(), /espacios o letras/);
    assert.equal(await campo.getAttribute('aria-invalid'), 'true');
    assert.equal((await enfocado(pagina)).tag, 'INPUT');
    assert.equal(await clavesGuardadas(pagina), null);
    // Los espacios de los bordes (al copiar y pegar) sí se aceptan y se sacan.
    await campo.fill(`  ${CLAVE}\n`);
    await f.getByRole('button', { name: 'Guardar', exact: true }).click();
    assert.deepEqual(await clavesGuardadas(pagina), { openai: CLAVE });
    // "Borrar todas" pide confirmar ahí mismo; Cancelar no borra nada.
    await ajustes(pagina).getByRole('button', { name: 'Borrar todas las claves' }).click();
    const confirmar = ajustes(pagina).locator('.confirmar');
    await confirmar.getByRole('button', { name: 'Cancelar' }).click();
    assert.deepEqual(await clavesGuardadas(pagina), { openai: CLAVE });
    assert.equal((await enfocado(pagina)).texto, 'Borrar todas las claves');
    await ajustes(pagina).getByRole('button', { name: 'Borrar todas las claves' }).click();
    await confirmar.getByRole('button', { name: 'Sí, borrar todas' }).click();
    assert.equal(await clavesGuardadas(pagina), null);
    // Lo que pasó se anuncia dentro del diálogo (lo de atrás no se oye mientras está abierto).
    await ajustes(pagina).locator('[role="status"].dlg-anuncio', { hasText: 'Borraste todas tus claves' }).waitFor({ state: 'attached' });
    assert.equal(await ajustes(pagina).getByRole('button', { name: 'Borrar todas las claves' }).isVisible(), false);
  });
});

test('con clave de deepseek aparecen sus modelos en el selector', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('Hola.', 'deepseek:deepseek-reasoner')]);
    await abrirSelector(pagina);
    await menu(pagina).getByRole('menuitemradio', { name: /^deepseek-reasoner/ }).waitFor();
    await menu(pagina).getByRole('menuitem', { name: /Revisar tu clave de OpenAI/ }).waitFor();
    const textos = await menu(pagina).locator('[role^="menuitem"], .m-tit').evaluateAll((els) => els.map((e) => e.textContent.trim()));
    const desde = textos.indexOf('Con tu clave');
    assert.ok(desde > 0);
    const conClave = textos.slice(desde + 1);
    assert.match(conClave[0], /^deepseek-chat/);
    assert.match(conClave[0], /DeepSeek/);
    assert.match(conClave[1], /^deepseek-reasoner/);
    // Una clave que el proveedor no acepta ofrece revisarla.
    assert.ok(conClave.some((x) => /Revisar tu clave de OpenAI/.test(x)));
    assert.match(conClave.at(-1), /^Agregá tu clave/);
    await menu(pagina).getByRole('menuitemradio', { name: /^deepseek-reasoner/ }).click();
    assert.equal(await pagina.textContent('#modelo-texto'), 'deepseek-reasoner');
    assert.equal(await pagina.evaluate(() => document.querySelector('#modelo').style.getPropertyValue('--c')), 'var(--ia-propia)');
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    assert.equal(pedidos[0].modelo, 'deepseek:deepseek-reasoner');
    // Viaja solo la clave del modelo elegido, no las demás.
    assert.deepEqual(pedidos[0].__claves, { deepseek: CLAVE });
    // Revisar la clave que falló abre Configuración en ese proveedor.
    await abrirSelector(pagina);
    await menu(pagina).getByRole('menuitem', { name: /Revisar tu clave de OpenAI/ }).click();
    await pagina.waitForFunction(() => document.querySelector('#ajustes').open);
    assert.equal((await enfocado(pagina)).etiqueta, 'Clave de OpenAI');
  }, {
    claves: { deepseek: CLAVE, openai: 'prueba-456' },
    propios: { deepseek: { modelos: [{ id: 'deepseek-chat', nombre: 'deepseek-chat' }, { id: 'deepseek-reasoner', nombre: 'deepseek-reasoner' }] }, openai: 401 },
  });
});

test('una respuesta 401 tipo clave ofrece abrir Tus claves en ese proveedor', async () => {
  await abrirApp(async (pagina, errores) => {
    await simularChat(pagina, [error(401, { error: 'clave', mensaje: 'Tu clave de DeepSeek no funciona.', proveedor: 'deepseek' })]);
    await mandar(pagina, 'hola');
    const caja = pagina.locator('#hilo .error-msg');
    await caja.waitFor();
    assert.match(await caja.textContent(), /Tu clave de DeepSeek no funciona/);
    const boton = caja.getByRole('button', { name: 'Tus claves' });
    await boton.focus();
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelector('#ajustes').open);
    assert.equal(await ajustes(pagina).getByRole('tab', { selected: true }).textContent(), 'Modelos y claves');
    // La fila de DeepSeek queda abierta con el foco en su campo.
    assert.equal((await enfocado(pagina)).etiqueta, 'Clave de DeepSeek');
    assert.ok(await fila(pagina, 'deepseek').locator('input').isVisible());
    // Configuración lo atendió: no aparece el aviso de que no se pueden cargar claves.
    assert.doesNotMatch(await pagina.locator('#aviso').textContent(), /Todavía no se pueden cargar claves/);
    await pagina.keyboard.press('Escape');
    assert.equal(await ajustes(pagina).evaluate((d) => d.open), false);
    await esperarFoco(pagina, 'texto', 'Tus claves');
    assert.deepEqual(errores.filter((e) => !/Failed to load resource/.test(e)), []);
  });
});

// ---- cupo ----

test('el anillo del cupo cambia después de un mensaje', async () => {
  let usados = 3;
  await abrirApp(async (pagina) => {
    await simularChat(pagina, () => { usados += 1; return sse('Hola.'); });
    const boton = pagina.locator('#b-usuario');
    assert.equal(await pagina.textContent('#cupo-texto'), '37 de 40 hoy');
    assert.match(await boton.getAttribute('aria-label'), /Te quedan 37 de 40 mensajes hoy/);
    assert.equal(await boton.getAttribute('aria-haspopup'), 'menu');
    // El anillo es lo que queda: 37 de 40.
    assert.equal(await pagina.evaluate(() => document.querySelector('#b-usuario .anillo').style.getPropertyValue('--p')), '92.5%');
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    await pagina.waitForFunction(() => document.querySelector('#cupo-texto').textContent === '36 de 40 hoy');
    assert.match(await boton.getAttribute('aria-label'), /Te quedan 36 de 40 mensajes hoy/);
    // El menú del usuario dice lo mismo y cuándo se renueva.
    await boton.click();
    assert.match(await menu(pagina).textContent(), /Te quedan 36 de 40 mensajes gratis hoy\. Se renuevan a las \d{1,2}:\d{2}/);
    const items = await menu(pagina).getByRole('menuitem').allTextContents();
    for (const nombre of ['Configuración', 'Idioma', 'Atajos de teclado', 'Novedades', 'Enviar comentarios', 'Ayuda', 'Términos y condiciones', 'Política de privacidad']) {
      assert.ok(items.some((x) => x.startsWith(nombre)), nombre);
    }
  }, { cupo: () => ({ ...CUPO, mensaje: { usados, limite: 40 } }) });
});

test('al llegar a 35 de 40 el anillo se resalta y sin cupo aparece Agregá tu clave en la caja', async () => {
  let usados = 34;
  await abrirApp(async (pagina) => {
    await simularChat(pagina, (cuerpo, n) => {
      usados += 1;
      return n < 5 ? sse('Hola.') : error(429, { error: 'cupo', mensaje: 'Se terminó tu cupo gratis de hoy.', limite: 40, usados: 40 });
    });
    const boton = pagina.locator('#b-usuario');
    assert.equal(await boton.getAttribute('data-cupo'), null);
    assert.equal(await pagina.locator('#b-clave').isVisible(), false);
    await mandar(pagina, 'uno');
    await esperarRespuesta(pagina);
    await pagina.waitForFunction(() => document.querySelector('#cupo-texto').textContent === '5 de 40 hoy');
    assert.equal(await boton.getAttribute('data-cupo'), 'poco');
    // El color del anillo cambia al resaltarse.
    for (let i = 0; i < 5; i++) {
      await mandar(pagina, `más ${i}`);
      await esperarRespuesta(pagina, i + 2);
    }
    await pagina.waitForFunction(() => document.querySelector('#cupo-texto').textContent === '0 de 40 hoy');
    assert.equal(await boton.getAttribute('data-cupo'), 'agotado');
    const clave = pagina.locator('#b-clave');
    await clave.waitFor({ state: 'visible' });
    assert.equal(await clave.textContent(), 'Agregá tu clave');
    await clave.click();
    await pagina.waitForFunction(() => document.querySelector('#ajustes').open);
    assert.equal(await ajustes(pagina).getByRole('tab', { selected: true }).textContent(), 'Modelos y claves');
  }, { cupo: () => ({ ...CUPO, mensaje: { usados: Math.min(usados, 40), limite: 40 } }) });
});

// ---- Configuración ----

test('Configuración cambia el tema y la vista al abrir, en el momento y al recargar', async () => {
  await abrirApp(async (pagina) => {
    await pagina.keyboard.press('Control+,');
    await pagina.waitForFunction(() => document.querySelector('#ajustes').open);
    assert.equal(await ajustes(pagina).getByRole('tab', { selected: true }).textContent(), 'General');
    const tabs = await ajustes(pagina).getByRole('tab').allTextContents();
    assert.deepEqual(tabs, ['General', 'Modelos y claves', 'Plugins', 'Atajos', 'Privacidad y datos', 'Novedades']);
    const panel = ajustes(pagina).getByRole('tabpanel');
    // Idioma: solo español por ahora.
    assert.match(await panel.textContent(), /Más idiomas pronto/);
    // Tema: Claro, Oscuro o Sistema.
    const fondo = () => pagina.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await panel.getByRole('button', { name: 'Oscuro', exact: true }).click();
    assert.equal(await pagina.evaluate(() => document.documentElement.dataset.tema), 'oscuro');
    assert.equal(await fondo(), 'rgb(13, 15, 30)');
    assert.equal(await panel.getByRole('button', { name: 'Oscuro', exact: true }).getAttribute('aria-pressed'), 'true');
    await panel.getByRole('button', { name: 'Sistema', exact: true }).click();
    assert.equal(await pagina.evaluate(() => document.documentElement.dataset.tema ?? null), null);
    assert.equal(await fondo(), 'rgb(255, 255, 255)');
    await panel.getByRole('button', { name: 'Oscuro', exact: true }).click();
    // Vista al abrir: se aplica ya y gana al recargar, aunque después se cambie de vista.
    await panel.getByLabel('Vista al abrir').selectOption('detallada');
    assert.equal(await pagina.getAttribute('#app', 'data-vista'), 'detallada');
    await pagina.keyboard.press('Escape');
    await pagina.getByRole('tab', { name: 'Normal', exact: true }).click();
    await pagina.reload();
    await listo(pagina);
    assert.equal(await pagina.getAttribute('#app', 'data-vista'), 'detallada');
    assert.equal(await pagina.evaluate(() => document.documentElement.dataset.tema), 'oscuro');
    await pagina.keyboard.press('Control+,');
    await pagina.waitForFunction(() => document.querySelector('#ajustes').open);
    assert.equal(await ajustes(pagina).getByLabel('Vista al abrir').inputValue(), 'detallada');
    assert.equal(await ajustes(pagina).getByRole('button', { name: 'Oscuro', exact: true }).getAttribute('aria-pressed'), 'true');
  });
});

test('las secciones de Configuración se recorren con las flechas', async () => {
  await abrirApp(async (pagina) => {
    await abrirAjustes(pagina);
    await ajustes(pagina).getByRole('tab', { name: 'General' }).focus();
    await pagina.keyboard.press('ArrowDown');
    assert.equal((await enfocado(pagina)).texto, 'Modelos y claves');
    assert.equal(await ajustes(pagina).getByRole('tab', { selected: true }).textContent(), 'Modelos y claves');
    await pagina.keyboard.press('End');
    assert.equal((await enfocado(pagina)).texto, 'Novedades');
    await pagina.keyboard.press('ArrowDown');
    assert.equal((await enfocado(pagina)).texto, 'General');
    await pagina.keyboard.press('ArrowUp');
    assert.equal((await enfocado(pagina)).texto, 'Novedades');
    // Novedades: el registro de cambios real de textos.js.
    const panel = ajustes(pagina).getByRole('tabpanel');
    for (const n of TEXTOS.novedades) assert.match(await panel.textContent(), new RegExp(n.titulo));
    assert.doesNotMatch(await panel.textContent(), /Ejemplo/);
    // Atajos: la tabla, con Ctrl o ⌘.
    await ajustes(pagina).getByRole('tab', { name: 'Atajos' }).click();
    const filas = await ajustes(pagina).locator('table tr').evaluateAll((trs) => trs.map((tr) => [...tr.cells].map((c) => c.textContent.trim())));
    assert.ok(filas.some(([q, a]) => q === 'Configuración' && a === 'Ctrl ,'));
    assert.ok(filas.some(([q, a]) => q === 'Atajos de teclado' && a === 'Ctrl /'));
    assert.ok(filas.some(([q, a]) => q === 'Buscar y comandos' && a === 'Ctrl K'));
  });
});

test('los diálogos se cierran con Escape y devuelven el foco', async () => {
  await abrirApp(async (pagina, errores) => {
    // Desde el menú del usuario, con el teclado.
    await pagina.locator('#b-usuario').focus();
    await pagina.keyboard.press('Enter');
    await menu(pagina).getByRole('menuitem', { name: 'Configuración', exact: true }).waitFor();
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelector('#ajustes').open);
    await pagina.keyboard.press('Escape');
    assert.equal(await ajustes(pagina).evaluate((d) => d.open), false);
    await esperarFoco(pagina, 'id', 'b-usuario');
    // Ctrl+/ abre Atajos desde la caja y Escape vuelve a la caja.
    await pagina.locator('#texto').focus();
    await pagina.keyboard.press('Control+/');
    await pagina.waitForFunction(() => document.querySelector('#ajustes').open);
    assert.equal(await ajustes(pagina).getByRole('tab', { selected: true }).textContent(), 'Atajos');
    await pagina.keyboard.press('Escape');
    await esperarFoco(pagina, 'id', 'texto');
    // Cerrar con el mouse devuelve el foco al que lo abrió, no a la caja.
    await abrirAjustes(pagina);
    await ajustes(pagina).getByRole('button', { name: 'Cerrar', exact: true }).click();
    assert.equal(await ajustes(pagina).evaluate((d) => d.open), false);
    await esperarFoco(pagina, 'id', 'b-usuario');
    // Escape en el diálogo no cierra la capa de la barra ni otra cosa.
    assert.deepEqual(errores, []);
  });
});

test('mandar con Enter se puede apagar: Enter hace salto de línea y Ctrl+Enter manda', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('Hola.')]);
    await abrirAjustes(pagina);
    const sw = ajustes(pagina).getByRole('switch', { name: 'Mandar con Enter' });
    assert.equal(await sw.getAttribute('aria-checked'), 'true');
    await sw.click();
    assert.equal(await sw.getAttribute('aria-checked'), 'false');
    await pagina.keyboard.press('Escape');
    await pagina.locator('#texto').fill('primera línea');
    await pagina.locator('#texto').press('Enter');
    await pagina.keyboard.type('segunda');
    assert.equal(await pagina.inputValue('#texto'), 'primera línea\nsegunda');
    assert.equal(pedidos.length, 0);
    await pagina.keyboard.press('Control+Enter');
    await esperarRespuesta(pagina);
    assert.equal(pedidos[0].mensajes.at(-1).texto, 'primera línea\nsegunda');
    // Se recuerda al recargar.
    await pagina.reload();
    await listo(pagina);
    await pagina.locator('#texto').fill('x');
    await pagina.locator('#texto').press('Enter');
    assert.equal(await pagina.inputValue('#texto'), 'x\n');
  });
});

test('la voz elegida se usa al leer en voz alta', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('Texto para leer.')]);
    await abrirAjustes(pagina);
    const voz = ajustes(pagina).getByLabel('Voz para leer en voz alta');
    const opciones = await voz.locator('option').allTextContents();
    // Primero la automática y después las voces en español del navegador.
    assert.deepEqual(opciones, ['Automática en español', 'Voz A (es-AR)', 'Voz B (es-ES)']);
    await voz.selectOption({ label: 'Voz B (es-ES)' });
    await pagina.keyboard.press('Escape');
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    await herramienta(pagina, 'Leer en voz alta').click();
    assert.deepEqual(await pagina.evaluate(() => window.__dichos), [{ texto: 'Texto para leer.', voz: 'Voz B', idioma: 'es-ES' }]);
  }, {
    antes: (pagina) => pagina.addInitScript(() => {
      window.__dichos = [];
      const voces = [
        { name: 'English', lang: 'en-US', voiceURI: 'en' }, { name: 'Voz A', lang: 'es-AR', voiceURI: 'a' },
        { name: 'Voz B', lang: 'es-ES', voiceURI: 'b' },
      ];
      window.SpeechSynthesisUtterance = class { constructor(texto) { this.text = texto; } };
      window.speechSynthesis.getVoices = () => voces;
      window.speechSynthesis.speak = (u) => { window.__dichos.push({ texto: u.text, voz: u.voice?.name ?? null, idioma: u.lang }); };
      window.speechSynthesis.cancel = () => {};
    }),
  });
});

// ---- comentarios ----

test('No me gusta abre la caja de comentarios y manda tipo mensaje', async () => {
  await abrirApp(async (pagina, errores) => {
    await simularChat(pagina, [sse('Hola.')]);
    const recibidos = await simularComentarios(pagina);
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    const mal = herramienta(pagina, 'No me gusta');
    await mal.click();
    const caja = menu(pagina);
    await caja.getByText('¿Qué falló?').waitFor();
    assert.equal(await caja.getAttribute('role'), 'dialog');
    // Todavía no se dio las gracias: recién al mandar.
    assert.doesNotMatch(await pagina.locator('#aviso').textContent(), /Gracias/);
    const enviar = caja.getByRole('button', { name: 'Enviar', exact: true });
    assert.equal(await enviar.isDisabled(), true);
    // Tab recorre la caja sin salirse.
    const vistos = new Set();
    for (let i = 0; i < 9; i++) {
      await pagina.keyboard.press('Tab');
      vistos.add(await pagina.evaluate(() => document.querySelector('#flota').contains(document.activeElement)));
    }
    assert.deepEqual([...vistos], [true]);
    await caja.getByRole('button', { name: 'Muy largo' }).click();
    assert.equal(await caja.getByRole('button', { name: 'Muy largo' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await enviar.isDisabled(), false);
    await caja.getByLabel('Comentario').fill('Me contestó con tres párrafos.');
    await enviar.click();
    await pagina.waitForFunction(() => document.querySelector('#aviso').textContent.includes('Gracias'));
    assert.deepEqual(recibidos, [{ tipo: 'mensaje', motivo: 'largo', texto: 'Me contestó con tres párrafos.' }]);
    assert.equal((await enfocado(pagina)).etiqueta, 'No me gusta');
    assert.equal(await mal.getAttribute('aria-pressed'), 'true');
    // Solo con un motivo: el texto es el motivo. Escape cierra sin mandar.
    await mal.click(); // la saca
    await mal.click(); // la vuelve a poner: abre la caja otra vez
    await caja.getByText('¿Qué falló?').waitFor();
    await pagina.keyboard.press('Escape');
    assert.equal((await enfocado(pagina)).etiqueta, 'No me gusta');
    assert.equal(recibidos.length, 1);
    await mal.click();
    await mal.click();
    await caja.getByRole('button', { name: 'No era correcto' }).click();
    await caja.getByRole('button', { name: 'Enviar', exact: true }).click();
    for (let i = 0; i < 80 && recibidos.length < 2; i++) await new Promise((r) => setTimeout(r, 25));
    assert.deepEqual(recibidos[1], { tipo: 'mensaje', motivo: 'incorrecto', texto: 'No era correcto' });
    assert.deepEqual(errores, []);
  });
});

test('Enviar comentarios desde el menú del chat (tipo chat) y del usuario (tipo general); el 11.º avisa', async () => {
  await abrirApp(async (pagina) => {
    const recibidos = await simularComentarios(pagina);
    await pagina.getByRole('button', { name: 'Opciones de Chat A', exact: true }).click();
    await menu(pagina).getByRole('menuitem', { name: 'Enviar comentarios', exact: true }).click();
    const caja = menu(pagina);
    await caja.getByLabel('Comentario').waitFor();
    assert.equal(await caja.getByRole('button', { name: 'Enviar', exact: true }).isDisabled(), true);
    await caja.getByLabel('Comentario').fill('Anduvo muy bien.');
    await caja.getByRole('button', { name: 'Enviar', exact: true }).click();
    await pagina.waitForFunction(() => document.querySelector('#aviso').textContent.includes('Gracias'));
    assert.deepEqual(recibidos[0], { tipo: 'chat', texto: 'Anduvo muy bien.' });
    // El foco vuelve al ⋯ del chat.
    assert.equal((await enfocado(pagina)).etiqueta, 'Opciones de Chat A');

    await pagina.locator('#b-usuario').click();
    await menu(pagina).getByRole('menuitem', { name: 'Enviar comentarios', exact: true }).click();
    await caja.getByRole('button', { name: 'Una idea' }).click();
    await caja.getByLabel('Comentario').fill('Un modo para estudiar.');
    await caja.getByRole('button', { name: 'Enviar', exact: true }).click();
    await pagina.waitForFunction(() => document.querySelector('#aviso').textContent.includes('Gracias'));
    assert.deepEqual(recibidos[1], { tipo: 'general', motivo: 'idea', texto: 'Un modo para estudiar.' });
    assert.equal((await enfocado(pagina)).id, 'b-usuario');

    // Si el Worker dice que ya son muchos, se avisa y el texto queda para la próxima.
    await pagina.unroute('**/api/comentario');
    await simularComentarios(pagina, 429);
    await pagina.locator('#b-usuario').click();
    await menu(pagina).getByRole('menuitem', { name: 'Enviar comentarios', exact: true }).click();
    await caja.getByLabel('Comentario').fill('Uno más.');
    await caja.getByRole('button', { name: 'Enviar', exact: true }).click();
    await pagina.waitForFunction(() => document.querySelector('#aviso').textContent.includes('muchos comentarios'));
    await pagina.locator('#b-usuario').click();
    await menu(pagina).getByRole('menuitem', { name: 'Enviar comentarios', exact: true }).click();
    assert.equal(await caja.getByLabel('Comentario').inputValue(), 'Uno más.');
  }, { datos: { chats: [chat('a', 'Chat A')] } });
});

// ---- Privacidad y datos ----

test('borrar todo pide confirmación, detiene la respuesta en curso y borra chats, proyectos y claves', async () => {
  const lento = streamingSinFin('Llegando a medias');
  await abrirApp(async (pagina, errores) => {
    await mandar(pagina, 'algo largo');
    await pagina.waitForFunction(() => document.querySelector('#hilo .ia-msg .cuerpo')?.textContent.includes('a medias'));
    await abrirAjustes(pagina, 'Privacidad y datos');
    const panel = ajustes(pagina).getByRole('tabpanel');
    assert.match(await panel.textContent(), /Chats archivados/);
    await panel.getByText('1 chat', { exact: true }).waitFor();
    await panel.getByRole('button', { name: 'Borrar todo…' }).click();
    const confirmar = panel.locator('.confirmar');
    await confirmar.waitFor();
    const casilla = confirmar.getByLabel('También borrar tus claves');
    assert.equal(await casilla.isChecked(), true);
    // Cancelar no borra nada.
    await confirmar.getByRole('button', { name: 'Cancelar' }).click();
    assert.equal(await panel.locator('.confirmar').count(), 0);
    assert.equal((await enfocado(pagina)).texto, 'Borrar todo…');
    assert.equal((await leerAlmacen(pagina)).chats.length, 3);

    await panel.getByRole('button', { name: 'Borrar todo…' }).click();
    await panel.locator('.confirmar').getByRole('button', { name: 'Sí, borrar todo' }).click();
    await pagina.waitForFunction(() => !document.querySelector('#ajustes').open);
    for (let i = 0; i < 40 && !lento.cerrado; i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(lento.cerrado, true, 'la respuesta en curso se cortó');
    await pagina.waitForFunction(() => !document.querySelector('#inicio').hidden);
    await pagina.waitForTimeout(300); // si la respuesta cortada se guardara después, volvería
    const d = await leerAlmacen(pagina);
    assert.deepEqual([d.chats.length, d.proyectos.length], [0, 0]);
    assert.equal(await clavesGuardadas(pagina), null);
    assert.equal(await pagina.locator('#lista .chat').count(), 0);
    assert.match(await pagina.locator('#aviso').textContent(), /Borraste todo/);
    assert.equal(await pagina.getAttribute('#mandar', 'aria-label'), 'Mandar');
    assert.deepEqual(errores, []);
  }, {
    claves: { deepseek: CLAVE },
    datos: { proyectos: [proyecto('p', 'Trabajo')], chats: [chat('a', 'Chat A', { proyectoId: 'p' }), chat('b', 'Chat B', { archivado: true })] },
  });
});

test('borrar todo sin la casilla deja las claves; Ver archivados lleva a Chats filtrado', async () => {
  await abrirApp(async (pagina) => {
    await abrirAjustes(pagina, 'Privacidad y datos');
    const panel = ajustes(pagina).getByRole('tabpanel');
    await panel.getByRole('button', { name: 'Ver', exact: true }).click();
    await pagina.waitForFunction(() => document.querySelector('#pagina h1')?.textContent === 'Chats');
    assert.equal(await ajustes(pagina).evaluate((d) => d.open), false);
    assert.equal(await pagina.locator('#pagina').getByRole('button', { name: 'Archivados' }).getAttribute('aria-pressed'), 'true');
    await pagina.waitForFunction(() => document.querySelectorAll('#pagina .lista-p a').length === 1);
    assert.equal(await pagina.textContent('#pagina .lista-p a .t'), 'Chat B');

    await abrirAjustes(pagina, 'Privacidad y datos');
    await panel.getByRole('button', { name: 'Borrar todo…' }).click();
    await panel.locator('.confirmar').getByLabel('También borrar tus claves').uncheck();
    await panel.locator('.confirmar').getByRole('button', { name: 'Sí, borrar todo' }).click();
    await esperarAlmacen(pagina, (d) => d.chats.length === 0);
    assert.deepEqual(await clavesGuardadas(pagina), { deepseek: CLAVE });
  }, { claves: { deepseek: CLAVE }, datos: { chats: [chat('a', 'Chat A'), chat('b', 'Chat B', { archivado: true })] } });
});

// ---- notas de las tareas anteriores ----

test('Ctrl+Shift+O, Ctrl+K y Escape cuentan como teclado: la caja muestra el contorno de 2 px', async () => {
  await abrirApp(async (pagina) => {
    const entrada = () => pagina.evaluate(() => document.documentElement.dataset.entrada ?? null);
    const borde = () => pagina.evaluate(() => getComputedStyle(document.querySelector('#caja'), '::before').paddingTop);
    // Ctrl+Shift+O como primera acción, desde una página.
    await pagina.evaluate(() => { location.hash = '#/chats'; });
    await pagina.waitForFunction(() => document.querySelector('#pagina h1')?.textContent === 'Chats');
    await pagina.keyboard.press('Control+Shift+O');
    await pagina.waitForFunction(() => document.activeElement?.id === 'texto');
    assert.equal(await entrada(), 'teclado');
    assert.equal(await borde(), '2px');
    // Después de un clic, Ctrl+Shift+O vuelve a ser teclado.
    await pagina.mouse.click(700, 150);
    assert.equal(await entrada(), 'puntero');
    await pagina.keyboard.press('Control+Shift+O');
    await pagina.waitForFunction(() => document.activeElement?.id === 'texto');
    assert.equal(await entrada(), 'teclado');
    // Clic en la caja, Ctrl+K, escribir y Escape: vuelve a la caja con el contorno del teclado.
    await pagina.locator('#texto').click();
    assert.equal(await borde(), '1px');
    await pagina.keyboard.press('Control+k');
    await pagina.keyboard.type('chat');
    await pagina.keyboard.press('Escape');
    await pagina.waitForFunction(() => document.activeElement?.id === 'texto');
    assert.equal(await borde(), '2px');
    // Pegar con Ctrl+V, borrar palabras con Ctrl+Retroceso o Ctrl+Suprimir y mandar con Ctrl+Enter
    // en la caja (con el mouse) no cambian la forma de entrar.
    await pagina.locator('#texto').click();
    for (const tecla of ['Control+v', 'Control+Backspace', 'Control+Delete', 'Control+Enter']) {
      await pagina.keyboard.press(tecla);
      assert.equal(await entrada(), 'puntero', tecla);
    }
  }, { contexto: { permissions: ['clipboard-read', 'clipboard-write'] } });
});

test('sin scroll horizontal a 390 y 1280 px, claro y oscuro, con Configuración en cada sección y los menús abiertos', async () => {
  const medir = async (pagina, donde) => {
    const r = await pagina.evaluate(() => ({
      doc: document.documentElement.scrollWidth, vista: innerWidth,
      afuera: [...document.querySelectorAll('#ajustes[open] *, #flota:popover-open *, #flota:popover-open, #b-usuario *')]
        // La barra cerrada del celular está afuera a propósito: se mide cuando se abre.
        .filter((e) => !e.closest('#barra') || innerWidth > 720 || document.querySelector('#app').hasAttribute('data-barra-abierta'))
        .filter((e) => e.getClientRects().length && (e.getBoundingClientRect().right > innerWidth + 0.5 || e.getBoundingClientRect().left < -0.5))
        .map((e) => e.className?.baseVal ?? e.className ?? e.tagName).slice(0, 3),
      panel: (() => { const p = document.querySelector('#ajustes[open] [role="tabpanel"]:not([hidden])'); return p ? p.scrollWidth - p.clientWidth : 0; })(),
    }));
    assert.ok(r.doc <= r.vista, `${donde}: documento ${r.doc} > ${r.vista}`);
    assert.deepEqual(r.afuera, [], `${donde}: se sale de la pantalla`);
    assert.ok(r.panel <= 0, `${donde}: la sección se desborda ${r.panel} px`);
  };
  for (const [ancho, alto] of [[390, 844], [1280, 860]]) {
    for (const tema of ['light', 'dark']) {
      await abrirApp(async (pagina) => {
        await abrirSelector(pagina);
        await medir(pagina, `${ancho} ${tema} selector`);
        await pagina.keyboard.press('Escape');
        if (ancho < 721) {
          await pagina.getByRole('button', { name: 'Abrir la barra' }).click();
          await pagina.waitForFunction(() => document.querySelector('#barra').getBoundingClientRect().left >= 0);
        }
        await pagina.locator('#b-usuario').click();
        await medir(pagina, `${ancho} ${tema} menú del usuario`);
        await menu(pagina).getByRole('menuitem', { name: 'Configuración', exact: true }).click();
        await pagina.waitForFunction(() => document.querySelector('#ajustes').open);
        for (const seccion of ['General', 'Modelos y claves', 'Plugins', 'Atajos', 'Privacidad y datos', 'Novedades']) {
          await ajustes(pagina).getByRole('tab', { name: seccion, exact: true }).click();
          if (seccion === 'Modelos y claves') await fila(pagina, 'huggingface').getByRole('button', { name: 'Agregar clave' }).click();
          if (seccion === 'Privacidad y datos') await ajustes(pagina).getByRole('button', { name: 'Borrar todo…' }).click();
          await medir(pagina, `${ancho} ${tema} ${seccion}`);
        }
      }, { ancho, alto, tema, claves: { deepseek: CLAVE }, propios: { deepseek: { modelos: [{ id: 'un-modelo-con-un-nombre-larguisimo-que-no-entra-en-el-menu-de-ninguna-manera', nombre: 'un-modelo-con-un-nombre-larguisimo-que-no-entra-en-el-menu-de-ninguna-manera' }] } } });
    }
  }
});

test('Tareas y Compartir siguen ocultos hasta su etapa', async () => {
  await abrirApp(async (pagina) => {
    assert.equal(await pagina.locator('#barra [data-pagina="plugins"]').isVisible(), true);
    assert.equal(await pagina.locator('#barra [data-pagina="tareas"]').isVisible(), false);
    assert.equal(await pagina.locator('#b-compartir').isVisible(), false);
  });
});

// ---- lo que se promete de Auto con una clave propia ----

const ORDEN = () => CATALOGO.propiosParaCodigo;
const marcadas = (pagina) => ajustes(pagina).locator('.prov:has(.prov-auto)').evaluateAll((lis) => lis.map((li) => li.dataset.proveedor));
const introDeClaves = (pagina) => ajustes(pagina).getByRole('tabpanel').locator('p.tenue').first().textContent();

test('el selector marca "el que usa Auto" solo en la clave que Auto usaría: la primera según su orden', async () => {
  assert.ok(ORDEN().indexOf('openai') < ORDEN().indexOf('deepseek'));
  assert.ok(!ORDEN().includes('mistral'));
  await abrirApp(async (pagina) => {
    await abrirSelector(pagina);
    await menu(pagina).getByRole('menuitemradio', { name: /^mistral-medium-latest/ }).waitFor();
    const detalle = (nombre) => menu(pagina).getByRole('menuitemradio', { name: new RegExp(`^${nombre}`) }).locator('small').textContent();
    assert.equal(await detalle('gpt-6\\.2-astra'), 'OpenAI · tu clave · el que usa Auto en código');
    assert.equal(await detalle('deepseek-flash'), 'DeepSeek · tu clave');
    assert.equal(await detalle('mistral-medium-latest'), 'Mistral · tu clave');
  }, {
    claves: { deepseek: CLAVE, mistral: 'prueba-789', openai: 'prueba-456' },
    propios: { deepseek: { modelos: [{ id: 'deepseek-flash', nombre: 'deepseek-flash' }] }, mistral: 500, openai: 500 },
  });
});

test('Modelos y claves marca solo la clave que Auto usaría, y la marca se mueve al guardar y borrar', async () => {
  await abrirApp(async (pagina) => {
    await abrirAjustes(pagina, 'Modelos y claves');
    const guardarClave = async (proveedor, nombre) => {
      await fila(pagina, proveedor).getByRole('button', { name: 'Agregar clave' }).click();
      await fila(pagina, proveedor).getByLabel(`Clave de ${nombre}`).fill(CLAVE);
      await fila(pagina, proveedor).getByRole('button', { name: 'Guardar', exact: true }).click();
      await fila(pagina, proveedor).getByRole('button', { name: 'Borrar', exact: true }).waitFor();
    };
    const sinMarca = /Auto usa una clave propia solo en los pedidos de código, y solo si es de Anthropic, OpenAI, DeepSeek, Moonshot, Z\.ai, NVIDIA u OpenRouter\./;
    const conMarca = /En los pedidos de código, Auto prueba primero tu clave marcada «Auto la usa en código»\./;
    // Sin claves: ninguna marca, y la introducción dice con cuáles podría.
    assert.deepEqual(await marcadas(pagina), []);
    assert.match(await introDeClaves(pagina), sinMarca);
    assert.doesNotMatch(await introDeClaves(pagina), conMarca);
    // Mistral no la usa Auto.
    await guardarClave('mistral', 'Mistral');
    assert.deepEqual(await marcadas(pagina), []);
    assert.match(await introDeClaves(pagina), sinMarca);
    await guardarClave('deepseek', 'DeepSeek');
    assert.deepEqual(await marcadas(pagina), ['deepseek']);
    assert.equal(await fila(pagina, 'deepseek').locator('.prov-auto').textContent(), 'Auto la usa en código');
    assert.match(await introDeClaves(pagina), conMarca);
    assert.doesNotMatch(await introDeClaves(pagina), sinMarca);
    // OpenAI va antes en el orden: la marca pasa a OpenAI, y vuelve al borrarla.
    await guardarClave('openai', 'OpenAI');
    assert.deepEqual(await marcadas(pagina), ['openai']);
    await fila(pagina, 'openai').getByRole('button', { name: 'Borrar', exact: true }).click();
    assert.deepEqual(await marcadas(pagina), ['deepseek']);
    await fila(pagina, 'deepseek').getByRole('button', { name: 'Borrar', exact: true }).click();
    assert.deepEqual(await marcadas(pagina), []);
    assert.match(await introDeClaves(pagina), sinMarca);
  });
});

test('la marca está en la misma clave que elige el Worker, con cualquier combinación', async () => {
  const { armarCadena } = await import(pathToFileURL(path.join(__dirname, '..', '..', 'src', 'auto.js')).href);
  await abrirApp(async (pagina) => {
    for (const ids of [['openrouter', 'zai'], ['google', 'nvidia'], ['google', 'mistral'], [...ORDEN()].reverse()]) {
      await pagina.evaluate((c) => localStorage.setItem('quantum.claves', JSON.stringify(c)), Object.fromEntries(ids.map((id) => [id, CLAVE])));
      const primera = armarCadena({ intencion: 'codigo', clavesPropias: new Set(ids) }).cadena[0];
      await abrirAjustes(pagina, 'Modelos y claves');
      assert.deepEqual(await marcadas(pagina), primera.casa ? [] : [primera.proveedor], ids.join());
      await pagina.keyboard.press('Escape');
    }
  });
});

// ---- qué claves viajan ----

test('con cada mensaje viajan solo las claves que ese pedido puede usar: Auto, a mano, propia, Comparar y Reintentar', async () => {
  const TODAS = { openrouter: 'prueba-1', deepseek: 'prueba-2', google: 'prueba-3', mistral: 'prueba-4', 'groq-propia': 'prueba-5' };
  await abrirApp(async (pagina, errores) => {
    const pedidos = await simularChat(pagina, (cuerpo) => sse('Hola.', cuerpo.modelo === 'auto' ? GPT20 : cuerpo.modelo));
    const ultimas = () => pedidos.at(-1).__claves;
    // Auto: una sola, la que probaría en código.
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    assert.equal(pedidos[0].modelo, 'auto');
    assert.deepEqual(ultimas(), { deepseek: 'prueba-2' });
    // Comparar: IAs de la casa, ninguna clave.
    await herramienta(pagina, 'Comparar con otras IAs').click();
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .comparar .col [data-accion="quedarme"]:not([hidden])').length === 2);
    assert.equal(pedidos.length, 3);
    for (const p of pedidos.slice(1)) assert.equal(p.__claves, null, p.modelo);
    // Reintentar con una de la casa elegida a mano: ninguna. "groq" no es "groq-propia".
    await herramienta(pagina, 'Reintentar con otra IA').click();
    await menu(pagina).getByRole('menuitem', { name: nombreDe(GPT120) }).click();
    await esperarRespuesta(pagina);
    assert.equal(pedidos.at(-1).modelo, GPT120);
    assert.equal(ultimas(), null);
    // Una de la casa elegida en el selector: ninguna.
    const elegir = async (nombre) => {
      await abrirSelector(pagina);
      await menu(pagina).getByRole('menuitemradio', { name: nombre }).click();
    };
    await elegir(/^GPT-OSS 20B/);
    await mandar(pagina, 'otra');
    await esperarRespuesta(pagina, 2);
    assert.equal(pedidos.at(-1).modelo, GPT20);
    assert.equal(ultimas(), null);
    // Una propia: solo la suya, también de un proveedor que Auto no usa.
    await elegir(/^gemini-3\.8-flash/);
    await mandar(pagina, 'y otra');
    await esperarRespuesta(pagina, 3);
    assert.equal(pedidos.at(-1).modelo, 'google:gemini-3.8-flash');
    assert.deepEqual(ultimas(), { google: 'prueba-3' });
    // Para pedir la lista de modelos, cada una viaja sola.
    for (const { proveedor, claves } of pagina.__propios) {
      assert.deepEqual(JSON.parse(Buffer.from(claves, 'base64').toString('utf8')), { [proveedor]: TODAS[proveedor] });
    }
    assert.deepEqual(errores, []);
  }, { claves: TODAS });
});

test('Auto sin ninguna clave que pueda usar no manda ninguna', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('Hola.')]);
    await mandar(pagina, 'arreglá este código');
    await esperarRespuesta(pagina);
    assert.equal(pedidos[0].modelo, 'auto');
    assert.equal(pedidos[0].__claves, null);
  }, { claves: { google: CLAVE, mistral: 'prueba-789' } });
});

test('el "por qué" habla de claves propias solo en las respuestas de código', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, (cuerpo, n) => ({
      status: 200,
      headers: { ...encabezados(GPT20), 'x-quantum-intencion': n === 0 ? 'charla' : 'codigo' },
      body: trozo('Listo.') + FIN,
    }));
    const porque = async (n) => {
      await pagina.locator('#hilo .ia-msg').nth(n).locator('.chip .motivo').click();
      await menu(pagina).waitFor();
      const texto = await menu(pagina).textContent();
      await pagina.keyboard.press('Escape');
      return texto;
    };
    await mandar(pagina, 'hola');
    await esperarRespuesta(pagina);
    assert.doesNotMatch(await porque(0), /clave/);
    await mandar(pagina, 'arreglá este código');
    await esperarRespuesta(pagina, 2);
    assert.match(await porque(1), /En los pedidos de código, Auto prueba primero tu clave de Anthropic \(Claude\), OpenAI, DeepSeek, .* u OpenRouter, si tenés una\./);
  });
});

// ---- arreglos de la revisión ----

test('abrir Configuración con un menú o la caja de comentarios abiertos devuelve el foco a su botón', async () => {
  await abrirApp(async (pagina) => {
    await pagina.locator('#modelo').focus();
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelector('#flota').matches(':popover-open'));
    await pagina.keyboard.press('Control+,');
    await pagina.waitForFunction(() => document.querySelector('#ajustes').open);
    await pagina.keyboard.press('Escape');
    await esperarFoco(pagina, 'id', 'modelo');
    // La caja de comentarios (desde el menú de la persona): vuelve a su botón y guarda lo escrito.
    await pagina.locator('#b-usuario').click();
    await menu(pagina).getByRole('menuitem', { name: 'Enviar comentarios', exact: true }).click();
    await menu(pagina).getByLabel('Comentario').fill('a medias');
    await pagina.keyboard.press('Control+,');
    await pagina.waitForFunction(() => document.querySelector('#ajustes').open);
    await pagina.keyboard.press('Escape');
    await esperarFoco(pagina, 'id', 'b-usuario');
  });
});

test('un chat con una IA que ya no se puede usar abre en Auto con un aviso, sin perderla: vuelve con la clave', async () => {
  await abrirApp(async (pagina) => {
    await pagina.evaluate(() => { location.hash = '#/chat/a'; });
    await pagina.waitForFunction(() => document.querySelector('#titulo-texto').textContent === 'Chat A');
    assert.equal(await pagina.textContent('#modelo-texto'), 'Auto');
    await pagina.waitForFunction(() => /Mistral/.test(document.querySelector('#aviso').textContent));
    // Lo guardado no cambia hasta que la persona mande o elija.
    await pagina.waitForTimeout(200);
    assert.equal((await leerAlmacen(pagina)).chats.find((c) => c.id === 'a').modelo, 'mistral:mistral-medium-latest');
    // Un modelo de la casa que ya no está en el catálogo.
    await pagina.evaluate(() => { location.hash = '#/chat/b'; });
    await pagina.waitForFunction(() => document.querySelector('#titulo-texto').textContent === 'Chat B');
    assert.equal(await pagina.textContent('#modelo-texto'), 'Auto');
    await pagina.waitForFunction(() => /ya no está/.test(document.querySelector('#aviso').textContent));
    // Con la clave de Mistral, el chat A vuelve a su IA.
    await abrirAjustes(pagina, 'Modelos y claves');
    await fila(pagina, 'mistral').getByRole('button', { name: 'Agregar clave' }).click();
    await fila(pagina, 'mistral').getByLabel('Clave de Mistral').fill('prueba-789');
    await fila(pagina, 'mistral').getByRole('button', { name: 'Guardar', exact: true }).click();
    await pagina.keyboard.press('Escape');
    await pagina.evaluate(() => { location.hash = '#/chat/a'; });
    await pagina.waitForFunction(() => document.querySelector('#titulo-texto').textContent === 'Chat A');
    assert.equal(await pagina.textContent('#modelo-texto'), 'mistral-medium-latest');
  }, {
    datos: {
      chats: [
        chat('a', 'Chat A', { modelo: 'mistral:mistral-medium-latest', actualizado: 2 }),
        chat('b', 'Chat B', { modelo: 'groq:un-modelo-que-ya-no-esta' }),
      ],
    },
  });
});

test('el selector se abre al instante, muestra los modelos de la clave cargando y reintenta si fallaron', async () => {
  let pedidos = 0;
  let soltar;
  const espera = new Promise((r) => { soltar = r; });
  await abrirApp(async (pagina) => {
    // Pedido 1, al arrancar: falla. Pedido 2, al abrir el selector: se demora y también falla.
    for (let i = 0; i < 80 && pedidos < 1; i++) await new Promise((r) => setTimeout(r, 25));
    const inicio = Date.now();
    await abrirSelector(pagina);
    assert.ok(Date.now() - inicio < 1500, 'se abre sin esperar a la clave');
    await menu(pagina).getByText('Cargando tus modelos…').waitFor();
    assert.equal(await menu(pagina).getByRole('menuitemradio', { name: /^GPT-OSS 20B/ }).count(), 1);
    soltar();
    // Sin la lista, el recomendado, sin cerrar el menú.
    await menu(pagina).getByRole('menuitemradio', { name: /^deepseek-flash/ }).waitFor();
    assert.equal(await menu(pagina).getByText('Cargando tus modelos…').count(), 0);
    await pagina.keyboard.press('Escape');
    // La próxima vez que se abre, lo vuelve a pedir: ahora llega la lista.
    await abrirSelector(pagina);
    await menu(pagina).getByRole('menuitemradio', { name: /^deepseek-reasoner/ }).waitFor();
    assert.equal(pedidos, 3);
  }, {
    claves: { deepseek: CLAVE },
    propios: {
      deepseek: async () => {
        pedidos += 1;
        if (pedidos === 1) return 502;
        if (pedidos === 2) {
          await espera;
          return 502;
        }
        return { modelos: [{ id: 'deepseek-reasoner', nombre: 'deepseek-reasoner' }] };
      },
    },
  });
});

test('el comentario se corta en 1.000 letras, como cuenta el servidor (un emoji es una letra)', async () => {
  await abrirApp(async (pagina) => {
    await pagina.locator('#b-usuario').click();
    await menu(pagina).getByRole('menuitem', { name: 'Enviar comentarios', exact: true }).click();
    const campo = menu(pagina).getByLabel('Comentario');
    await campo.fill('😀'.repeat(1001));
    assert.equal(await campo.evaluate((a) => [...a.value].length), 1000);
    await campo.fill('a'.repeat(1200));
    assert.equal(await campo.evaluate((a) => [...a.value].length), 1000);
  });
});

test('mientras se compone con un teclado de composición (IME), el tope de 1.000 letras espera a que termine', async () => {
  await abrirApp(async (pagina) => {
    await pagina.locator('#b-usuario').click();
    await menu(pagina).getByRole('menuitem', { name: 'Enviar comentarios', exact: true }).click();
    const campo = menu(pagina).getByLabel('Comentario');
    await campo.fill('a'.repeat(998));
    await campo.press('End');
    const largo = () => campo.evaluate((a) => [...a.value].length);
    const cdp = await pagina.context().newCDPSession(pagina);
    // Escribiendo "にほんご" sin confirmar: pasa el tope, pero no se corta en el medio.
    await cdp.send('Input.imeSetComposition', { text: 'にほんご', selectionStart: 4, selectionEnd: 4 });
    assert.equal(await largo(), 1002);
    await cdp.send('Input.imeSetComposition', { text: '日本語', selectionStart: 3, selectionEnd: 3 });
    assert.equal(await campo.evaluate((a) => a.value.slice(998)), '日本語');
    // Al confirmar, se corta en 1.000.
    await cdp.send('Input.insertText', { text: '日本語' });
    assert.equal(await campo.evaluate((a) => a.value.slice(998)), '日本');
    assert.equal(await largo(), 1000);
  });
});

test('el foco del selector sigue en el mismo modelo propio aunque la lista llegue con otros antes', async () => {
  let soltar;
  const espera = new Promise((r) => { soltar = r; });
  let listas = 0;
  await abrirApp(async (pagina) => {
    await abrirSelector(pagina);
    await menu(pagina).getByText('Cargando tus modelos…').waitFor();
    const reasoner = menu(pagina).getByRole('menuitemradio', { name: /^deepseek-reasoner/ });
    await reasoner.focus();
    // Con el menú abierto, la clave de DeepSeek cambia (por ejemplo, en otra pestaña) y su lista es otra.
    await pagina.evaluate(() => {
      localStorage.setItem('quantum.claves', JSON.stringify({ deepseek: 'prueba-nueva', mistral: 'prueba-789' }));
      window.dispatchEvent(new CustomEvent('quantum:modelos'));
    });
    for (let i = 0; i < 80 && listas < 2; i++) await new Promise((r) => setTimeout(r, 25));
    assert.equal(listas, 2);
    soltar(); // llega Mistral: el menú se rearma
    await menu(pagina).getByRole('menuitemradio', { name: /^deepseek-agregado/ }).waitFor();
    assert.match((await enfocado(pagina)).texto, /^deepseek-reasoner/);
    await pagina.keyboard.press('Enter');
    assert.equal(await pagina.textContent('#modelo-texto'), 'deepseek-reasoner');
  }, {
    claves: { deepseek: CLAVE, mistral: 'prueba-789' },
    propios: {
      deepseek: () => {
        listas += 1;
        const nombres = listas === 1 ? ['deepseek-chat', 'deepseek-reasoner'] : ['deepseek-agregado', 'deepseek-chat', 'deepseek-reasoner'];
        return { modelos: nombres.map((id) => ({ id, nombre: id })) };
      },
      mistral: async () => { await espera; return { modelos: [{ id: 'mistral-medium-latest', nombre: 'Mistral Medium' }] }; },
    },
  });
});

// ---- las IAs gratis que se retiraron ----

test('un chat viejo con un Gemini gratis se abre en Auto con aviso, y su respuesta conserva nombre y color', async () => {
  const VIEJA = 'gemini:gemini-3.8-flash';
  const LITE = 'gemini:gemini-3.5-flash-lite';
  const mensajes = [
    { id: 'v-u', rol: 'usuario', texto: 'hola', fecha: 1 },
    { id: 'v-a', rol: 'asistente', texto: 'Respuesta vieja.', modelo: VIEJA, pedido: VIEJA, origen: 'manual', motivo: 'elegido a mano', fecha: 2 },
    { id: 'v-u2', rol: 'usuario', texto: 'gracias', fecha: 3 },
    { id: 'v-a2', rol: 'asistente', texto: 'De nada.', modelo: LITE, pedido: 'auto', origen: 'auto', intencion: 'charla', motivo: 'para responder rápido', fecha: 4 },
  ];
  await abrirApp(async (pagina, errores) => {
    const pedidos = await simularChat(pagina, (cuerpo) => sse('Nueva.', cuerpo.modelo === 'auto' ? GPT20 : cuerpo.modelo));
    await pagina.evaluate(() => { location.hash = '#/chat/v'; });
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .msg').length === 4);
    assert.equal(await pagina.textContent('#modelo-texto'), 'Auto');
    await pagina.waitForFunction((x) => document.querySelector('#aviso').textContent.includes(x), TEXTOS.selector.yaNoEsta);
    assert.deepEqual(await pagina.locator('#hilo .ia-msg .chip .n-ia').allTextContents(), ['Gemini 3.8 Flash', 'Gemini 3.5 Flash-Lite']);
    const respuestas = pagina.locator('#hilo .ia-msg');
    for (const n of [0, 1]) {
      assert.equal(await respuestas.nth(n).evaluate((a) => a.style.getPropertyValue('--c')), 'var(--ia-google)');
      // Era gratis: no dice que fue con una clave propia.
      assert.doesNotMatch(await respuestas.nth(n).locator('.meta').textContent(), /tu clave/);
      assert.match(await respuestas.nth(n).locator('.meta').textContent(), /Google/);
    }
    // El "por qué" no la mezcla con la lista de Auto de hoy.
    await respuestas.nth(1).locator('.chip .motivo').click();
    assert.match(await menu(pagina).textContent(), /Por qué Gemini 3\.5 Flash-Lite/);
    assert.equal(await menu(pagina).locator('.cadena').count(), 0);
    assert.doesNotMatch(await menu(pagina).textContent(), /clave/);
    await pagina.keyboard.press('Escape');
    // No está para elegir en ningún lado.
    await abrirSelector(pagina);
    assert.doesNotMatch(await menu(pagina).textContent(), /Gemini/);
    await pagina.keyboard.press('Escape');
    // El chat sigue andando con Auto.
    await mandar(pagina, 'seguimos');
    await esperarRespuesta(pagina, 3);
    assert.equal(pedidos[0].modelo, 'auto');
    assert.equal(pedidos[0].mensajes.length, 5);
    await esperarAlmacen(pagina, (d) => d.chats[0].modelo === 'auto' && d.chats[0].mensajes[1].modelo === VIEJA);
    assert.deepEqual(errores, []);
  }, { datos: { chats: [chat('v', 'Viejo', { modelo: VIEJA, mensajes })] }, ajustes: { 'quantum.vista': 'detallada' } });
});

test('Reintentar una respuesta que falló con una IA retirada prueba con Auto y lo avisa', async () => {
  const VIEJA = 'gemini:gemini-3.8-flash';
  const mensajes = [
    { id: 'v-u', rol: 'usuario', texto: 'hola', fecha: 1 },
    { id: 'v-a', rol: 'asistente', texto: '', pedido: VIEJA, origen: 'manual', error: { tipo: 'proveedor', mensaje: '' }, fecha: 2 },
  ];
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('Ahora sí.')]);
    await pagina.evaluate(() => { location.hash = '#/chat/v'; });
    await pagina.locator('#hilo .error-msg').getByRole('button', { name: 'Reintentar' }).click();
    await esperarRespuesta(pagina);
    assert.equal(pedidos[0].modelo, 'auto');
    assert.equal((await pagina.locator('#hilo .ia-msg .cuerpo').textContent()).trim(), 'Ahora sí.');
    await pagina.waitForFunction((x) => document.querySelector('#aviso').textContent.includes(x), TEXTOS.selector.yaNoEsta);
  }, { datos: { chats: [chat('v', 'Viejo', { mensajes })] } });
});

// ---- arreglos de la segunda revisión ----

test('si la lista del proveedor no nombra el modelo que usa Auto, el selector lo suma con la marca', async () => {
  await abrirApp(async (pagina) => {
    await abrirSelector(pagina);
    const marcado = menu(pagina).getByRole('menuitemradio', { name: /^gpt-6\.2-astra/ });
    await marcado.waitFor();
    assert.equal(await marcado.locator('small').textContent(), 'OpenAI · tu clave · el que usa Auto en código');
    assert.equal(await menu(pagina).getByRole('menuitemradio', { name: /^gpt-otro/ }).count(), 1);
    // Mistral tampoco nombra el suyo, pero Auto no lo usa: no se inventa.
    assert.equal(await menu(pagina).getByRole('menuitemradio', { name: /^mistral-medium-latest/ }).count(), 0);
    await marcado.click();
    assert.equal(await pagina.textContent('#modelo-texto'), 'gpt-6.2-astra');
  }, {
    claves: { openai: CLAVE, mistral: 'prueba-789' },
    propios: { openai: { modelos: [{ id: 'gpt-otro', nombre: 'gpt-otro' }] }, mistral: { modelos: [{ id: 'mistral-x', nombre: 'mistral-x' }] } },
  });
});

test('una clave que se agrega o se borra en otra pestaña cambia las marcas, las filas y el selector de esta', async () => {
  await abrirApp(async (pagina) => {
    const otra = await pagina.context().newPage();
    await otra.goto(`${servidor.url}/__prueba`);
    const poner = (claves) => otra.evaluate((c) => (c ? localStorage.setItem('quantum.claves', JSON.stringify(c)) : localStorage.clear()), claves);
    await abrirAjustes(pagina, 'Modelos y claves');
    assert.deepEqual(await marcadas(pagina), ['deepseek']);
    // Lo que se está pegando en otra fila no se pierde.
    await fila(pagina, 'xai').getByRole('button', { name: 'Agregar clave' }).click();
    await fila(pagina, 'xai').getByLabel('Clave de xAI').fill('a-medias');
    await poner({ deepseek: CLAVE, openai: 'prueba-456' });
    await fila(pagina, 'openai').getByText('Guardada · la clave es válida, con 1 modelo').waitFor();
    assert.deepEqual(await marcadas(pagina), ['openai']);
    assert.equal(await fila(pagina, 'xai').getByLabel('Clave de xAI').inputValue(), 'a-medias');
    await pagina.keyboard.press('Escape');
    // Con el selector abierto, también; y la IA de la caja vuelve a Auto si se va su clave.
    await abrirSelector(pagina);
    await menu(pagina).getByRole('menuitemradio', { name: /^gpt-6\.2-astra/ }).click();
    await abrirSelector(pagina);
    await poner(null);
    await pagina.waitForFunction(() => !/tu clave ·|· tu clave/.test(document.querySelector('#flota').textContent));
    await pagina.keyboard.press('Escape');
    assert.equal(await pagina.textContent('#modelo-texto'), 'Auto');
    await abrirAjustes(pagina, 'Modelos y claves');
    assert.deepEqual(await marcadas(pagina), []);
  }, {
    claves: { deepseek: CLAVE },
    propios: { openai: { modelos: [{ id: 'gpt-6.2-astra', nombre: 'gpt-6.2-astra' }] }, deepseek: { modelos: [{ id: 'deepseek-flash', nombre: 'deepseek-flash' }] } },
  });
});

// La app con /api/modelos demorado o caído: no hay IAs que esperar.
const sinLista = (pagina) => pagina.waitForFunction(() => /^\d+ de \d+ hoy$/.test(document.querySelector('#cupo-texto')?.textContent ?? ''));
const listaDemorada = () => {
  let soltar;
  const espera = new Promise((r) => { soltar = r; });
  return { soltar, antes: (pagina) => pagina.route('**/api/modelos', async (ruta) => { await espera; await ruta.fulfill({ json: CATALOGO }).catch(() => {}); }) };
};
const listaCaida = (pagina) => pagina.route('**/api/modelos', (ruta) => ruta.fulfill(error(500, {})));

test('con claves y sin la lista todavía, Auto la espera un poco: si llega, viaja la clave que usa Auto', async () => {
  const lista = listaDemorada();
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('Hola.')]);
    await mandar(pagina, 'arreglá este código');
    await pagina.waitForTimeout(300);
    assert.equal(pedidos.length, 0);
    lista.soltar();
    await esperarRespuesta(pagina);
    assert.deepEqual(pedidos.map((p) => p.__claves), [{ deepseek: CLAVE }]);
  }, { claves: { deepseek: CLAVE, mistral: 'prueba-789' }, antes: lista.antes, listo: sinLista });
});

test('si la lista no llega, el mensaje sale igual en unos 1,5 s y sin claves; sin claves guardadas no espera', async () => {
  for (const claves of [{ deepseek: CLAVE }, undefined]) {
    const lista = listaDemorada();
    await abrirApp(async (pagina) => {
      const pedidos = await simularChat(pagina, [sse('Hola.')]);
      const inicio = Date.now();
      await mandar(pagina, 'hola');
      while (!pedidos.length && Date.now() - inicio < 5000) await new Promise((r) => setTimeout(r, 20));
      const tardo = Date.now() - inicio;
      assert.equal(pedidos[0].__claves, null);
      if (claves) assert.ok(tardo >= 1300 && tardo < 3500, `${tardo} ms`); else assert.ok(tardo < 1200, `${tardo} ms`);
      lista.soltar();
    }, { claves, antes: lista.antes, listo: sinLista });
  }
});

test('Detener anda mientras se espera la lista: el mensaje no sale', async () => {
  const lista = listaDemorada();
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('Hola.')]);
    await mandar(pagina, 'hola');
    await pagina.getByRole('button', { name: 'Detener' }).click();
    await esperarRespuesta(pagina);
    assert.match(await pagina.locator('#hilo .ia-msg').textContent(), /Detuviste la respuesta\./);
    await pagina.waitForTimeout(1700);
    assert.equal(pedidos.length, 0);
    lista.soltar();
  }, { claves: { deepseek: CLAVE }, antes: lista.antes, listo: sinLista });
});

test('si /api/modelos falló no viaja ninguna clave con Auto, y no se espera', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('Hola.')]);
    await mandar(pagina, 'arreglá este código');
    await esperarRespuesta(pagina);
    assert.equal(pedidos[0].modelo, 'auto');
    assert.equal(pedidos[0].__claves, null);
    assert.ok(pagina.__propios.length === 0);
  }, { claves: { deepseek: CLAVE, openai: 'prueba-456', google: 'prueba-3' }, antes: listaCaida, listo: sinLista });
});

test('una IA retirada va a Auto aunque /api/modelos falle, al abrir el chat y al reintentar', async () => {
  const VIEJA = 'gemini:gemini-3.8-flash';
  const mensajes = [
    { id: 'v-u', rol: 'usuario', texto: 'hola', fecha: 1 },
    { id: 'v-a', rol: 'asistente', texto: '', pedido: VIEJA, origen: 'manual', error: { tipo: 'proveedor', mensaje: '' }, fecha: 2 },
  ];
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [sse('Ahora sí.')]);
    await pagina.evaluate(() => { location.hash = '#/chat/v'; });
    await pagina.locator('#hilo .error-msg').waitFor();
    assert.equal(await pagina.textContent('#modelo-texto'), 'Auto');
    await pagina.waitForFunction((x) => document.querySelector('#aviso').textContent.includes(x), TEXTOS.selector.yaNoEsta);
    await pagina.locator('#hilo .error-msg').getByRole('button', { name: 'Reintentar' }).click();
    await esperarRespuesta(pagina);
    await mandar(pagina, 'seguimos');
    await esperarRespuesta(pagina, 2);
    assert.deepEqual(pedidos.map((p) => p.modelo), ['auto', 'auto']);
  }, { datos: { chats: [chat('v', 'Viejo', { modelo: VIEJA, mensajes })] }, antes: listaCaida, listo: sinLista });
});

// ---- cuando se llena la capacidad gratis ----

const capacidad = (extra) => error(503, { error: 'capacidad', mensaje: 'x', ...extra });
const NO_ES_TUYO = /Su capacidad es una sola para todas las personas que usan Quantum\. No es por algo que hiciste, y este mensaje no se descontó de tu cupo\./;

test('sin lugar por hoy en Auto: lo dice claro, con la hora de la persona y qué puede hacer', async () => {
  await abrirApp(async (pagina, errores) => {
    await simularChat(pagina, [capacidad({ hoy: true, renueva: '2026-12-23T00:00:00.000Z' })]);
    await mandar(pagina, 'hola');
    const caja = pagina.locator('#hilo .error-msg');
    await caja.waitFor();
    assert.equal(await caja.locator('.error-tit').textContent(), 'Por hoy se llenaron las IAs gratis que usa Auto.');
    const detalle = await caja.locator('.error-det').textContent();
    assert.match(detalle, NO_ES_TUYO);
    assert.match(detalle, /Vuelve a haber lugar a las 21:00, o antes\. Con tu propia clave podés seguir ahora\.$/);
    assert.doesNotMatch(await caja.textContent(), /No pude responder|en un rato/);
    assert.deepEqual(await caja.getByRole('button').allTextContents(), ['Probar con otro', 'Agregá tu clave']);
    assert.deepEqual(errores.filter((e) => !/503/.test(e)), []);
    // Al recargar sigue igual: quedó guardado con el chat.
    await pagina.reload();
    await listo(pagina);
    assert.match(await caja.locator('.error-det').textContent(), /a las 21:00/);
    await caja.getByRole('button', { name: 'Agregá tu clave' }).click();
    await pagina.waitForFunction(() => document.querySelector('#ajustes').open);
  }, { contexto: { timezoneId: 'America/Argentina/Buenos_Aires' } });
});

test('sin lugar en este momento: no dice que se terminó por hoy, no promete una hora y deja reintentar', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [capacidad({ hoy: false }), capacidad({ hoy: false, propiaFallo: true, esperaMin: 15 }), sse('Ahora sí.')]);
    await mandar(pagina, 'hola');
    const caja = pagina.locator('#hilo .error-msg');
    await caja.waitFor();
    assert.equal(await caja.locator('.error-tit').textContent(), 'Las IAs gratis que usa Auto están llenas en este momento.');
    assert.match(await caja.locator('.error-det').textContent(), NO_ES_TUYO);
    assert.match(await caja.locator('.error-det').textContent(), /Probá de nuevo en un rato\. Con tu propia clave podés seguir ahora\.$/);
    assert.doesNotMatch(await caja.textContent(), /[Pp]or hoy|a las \d/);
    assert.deepEqual(await caja.getByRole('button').allTextContents(), ['Probar con otro', 'Reintentar', 'Tus claves']);
    // Si la clave propia que probó Auto también falló, no la ofrece como salida segura.
    await caja.getByRole('button', { name: 'Reintentar' }).click();
    await caja.locator('.error-det', { hasText: 'Probá de nuevo en unos 15 minutos.' }).waitFor();
    assert.doesNotMatch(await caja.textContent(), /Con tu propia clave|a las \d|en un rato|[Pp]or hoy/);
    await caja.getByRole('button', { name: 'Reintentar' }).click();
    await esperarRespuesta(pagina);
    assert.equal((await pagina.locator('#hilo .ia-msg .cuerpo').textContent()).trim(), 'Ahora sí.');
  }, { claves: { deepseek: CLAVE } });
});

test('una IA gratis elegida a mano y sin lugar dice cuál es y ofrece Probar con otro, que anda', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularChat(pagina, [capacidad({ hoy: false, modelo: GPT120 }), sse('Con otra.', GPT20)]);
    await pagina.locator('#ias .ia', { hasText: nombreDe(GPT120) }).click();
    await mandar(pagina, 'hola');
    const caja = pagina.locator('#hilo .error-msg');
    await caja.waitFor();
    assert.equal(await caja.locator('.error-tit').textContent(), 'GPT-OSS 120B está sin lugar gratis en este momento.');
    assert.match(await caja.locator('.error-det').textContent(), /Podés probar con otra IA\./);
    const primero = caja.getByRole('button').first();
    assert.equal(await primero.textContent(), 'Probar con otro');
    await primero.click();
    await menu(pagina).getByRole('menuitem', { name: nombreDe(GPT20) }).click();
    await esperarRespuesta(pagina);
    assert.deepEqual(pedidos.map((p) => p.modelo), [GPT120, GPT20]);
    assert.equal((await pagina.locator('#hilo .ia-msg .cuerpo').textContent()).trim(), 'Con otra.');
  });
});

// ---- las IAs de la casa que se retiraron ----

test('las respuestas viejas de Kimi, DeepSeek y GLM 5.3 conservan nombre, color y proveedor, y el chat sigue en Auto', async () => {
  const COLORES = { Google: '--ia-google', DeepSeek: '--ia-deepseek', Moonshot: '--ia-moonshot', 'Z.ai': '--ia-zai' };
  const viejas = CATALOGO.retirados;
  assert.equal(viejas.length, 6);
  const mensajes = viejas.flatMap((m, i) => [
    { id: `u${i}`, rol: 'usuario', texto: 'hola', fecha: 1 },
    { id: `a${i}`, rol: 'asistente', texto: 'vieja', modelo: m.id, pedido: m.id, origen: 'manual', motivo: 'elegido a mano', fecha: 2 },
  ]);
  await abrirApp(async (pagina) => {
    await pagina.evaluate(() => { location.hash = '#/chat/v'; });
    await pagina.waitForFunction((n) => document.querySelectorAll('#hilo .ia-msg').length === n, viejas.length);
    const vistas = await pagina.locator('#hilo .ia-msg').evaluateAll((els) => els.map((a) => ({
      nombre: a.querySelector('.n-ia').textContent, color: a.style.getPropertyValue('--c'), meta: a.querySelector('.meta').textContent,
    })));
    for (const [i, m] of viejas.entries()) {
      assert.equal(vistas[i].nombre, m.nombre);
      assert.equal(vistas[i].color, `var(${COLORES[m.empresa]})`, m.nombre);
      assert.ok(vistas[i].meta.includes(m.proveedor), vistas[i].meta);
      assert.doesNotMatch(vistas[i].meta, /tu clave/);
    }
    assert.equal(await pagina.textContent('#modelo-texto'), 'Auto');
    // Las reconoce sin la lista, y no confunde con ellas a ninguna que esté.
    const malas = await pagina.evaluate(async ({ si, no }) => {
      const { YA_RETIRADAS } = await import('/js/app.js');
      return [...si.filter((id) => !YA_RETIRADAS.has(id)), ...no.filter((id) => YA_RETIRADAS.has(id)), ...[...YA_RETIRADAS].filter((id) => !si.includes(id))];
    }, {
      si: viejas.map((m) => m.id),
      // Ids exactos: otro modelo parecido, en el futuro, no se toma por retirado.
      no: ['cloudflare:@cf/zai-org/glm-5.4', 'cloudflare:@cf/moonshotai/kimi-k2.9', 'gemini:otro', ...CATALOGO.modelos.map((m) => m.id), ...CATALOGO.proveedores.filter((p) => !p.casa).map((p) => `${p.id}:${p.recomendado}`)],
    });
    assert.deepEqual(malas, []);
  }, { datos: { chats: [chat('v', 'Viejo', { modelo: viejas.at(-1).id, mensajes })] }, ajustes: { 'quantum.vista': 'detallada' } });
});

test('una IA gratis que dejó de estar disponible lo dice y ofrece Probar con otro', async () => {
  const GLM = 'cloudflare:@cf/zai-org/glm-4.7-flash';
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [error(410, { error: 'retirada', mensaje: 'x', modelo: GLM })]);
    await pagina.locator('#ias .ia', { hasText: nombreDe(GLM) }).click();
    await mandar(pagina, 'hola');
    const caja = pagina.locator('#hilo .error-msg');
    await caja.waitFor();
    assert.equal(await caja.locator('.error-tit').textContent(), 'GLM 4.7 Flash ya no está disponible gratis.');
    assert.equal(await caja.locator('.error-det').textContent(), 'La retiraron o la pasaron a un plan pago. No es por algo que hiciste, y este mensaje no se descontó de tu cupo. Podés probar con otra IA.');
    assert.deepEqual(await caja.getByRole('button').allTextContents(), ['Probar con otro']);
  });
});

test('la espera se dice en palabras, y un dato raro no se muestra', async () => {
  await abrirApp(async (pagina) => {
    const casos = [[1, 'en un minuto'], [2, 'en unos 2 minutos'], [45, 'en unos 45 minutos'], [60, 'en una hora'], [180, 'en unas 3 horas'],
      [1440, 'en unas 24 horas'], [-3, 'en un rato'], ['<b>9</b>', 'en un rato'], [99999, 'en un rato'], [2.5, 'en un rato']];
    await simularChat(pagina, (_, n) => capacidad({ hoy: false, modelo: GPT120, esperaMin: casos[n][0] }));
    for (const [i, [valor, texto]] of casos.entries()) {
      await mandar(pagina, 'hola');
      const detalle = pagina.locator('#hilo .error-msg .error-det').nth(i);
      await detalle.waitFor();
      assert.ok((await detalle.textContent()).includes(`Probá de nuevo ${texto}.`), String(valor));
      await pagina.waitForFunction(() => document.querySelector('#mandar').getAttribute('aria-label') === 'Mandar');
    }
  });
});
