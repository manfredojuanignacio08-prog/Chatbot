'use strict';
// Barra lateral, proyectos, páginas (Chats, Proyectos, Proyecto, Artefactos), paleta (Ctrl+K) y
// exportar e importar. /api/chat se simula con page.route o, para lo que llega de a poco, con el
// servidor de prueba (ponerApi). Los datos de partida se siembran en el almacén y se recarga.
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { iniciarServidor } = require('./servidor.cjs');

const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; "
  + "font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

const GPT20 = 'groq:openai/gpt-oss-20b';
const CUPO = { mensaje: { usados: 3, limite: 40 }, pesado: { usados: 0, limite: 5 }, pesadosDisponibles: true };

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

afterEach(() => servidor.ponerApi(null));

// ---- SSE ----
const trozo = (texto) => `data: ${JSON.stringify({ choices: [{ delta: { content: texto } }] })}\n\n`;
const FIN = 'data: [DONE]\n\n';
const encabezados = () => ({
  'content-type': 'text/event-stream', 'x-quantum-modelo': GPT20, 'x-quantum-motivo': encodeURIComponent('para responder rápido'),
  'x-quantum-casa': '1', 'x-quantum-intencion': 'charla',
});
const sse = (texto) => ({ status: 200, headers: encabezados(), body: trozo(texto) + FIN });

// ---- datos de partida ----
const chat = (id, titulo, extra = {}) => ({
  id, proyectoId: null, titulo, fijado: false, modelo: 'auto', anclado: null, artefactos: [],
  mensajes: [
    { id: `${id}-u`, rol: 'usuario', texto: `pregunta de ${titulo}`, fecha: 1 },
    { id: `${id}-a`, rol: 'asistente', texto: `respuesta de ${titulo}`, modelo: GPT20, fecha: 2 },
  ],
  creado: 1, actualizado: 1, ...extra,
});
const proyecto = (id, nombre, extra = {}) => ({ id, nombre, instrucciones: '', creado: 1, actualizado: 1, ...extra });

// ---- la app ----
async function abrirApp(fn, {
  ancho = 1280, alto = 860, reducido = true, contexto: opciones = {}, antes, datos, tema,
} = {}) {
  const contexto = await navegador.newContext({
    viewport: { width: ancho, height: alto }, deviceScaleFactor: 1, reducedMotion: reducido ? 'reduce' : 'no-preference',
    ...(tema ? { colorScheme: tema } : {}), ...opciones,
  });
  try {
    const pagina = await contexto.newPage();
    pagina.setDefaultTimeout(8000);
    const errores = [];
    pagina.on('console', (msj) => { if (msj.type() === 'error') errores.push(msj.text()); });
    pagina.on('pageerror', (err) => errores.push(err.message));
    await pagina.route('**/api/modelos', (ruta) => ruta.fulfill({ json: CATALOGO }));
    await pagina.route('**/api/cupo', (ruta) => ruta.fulfill({ json: CUPO }));
    await pagina.route((url) => url.pathname === '/', async (ruta) => {
      const respuesta = await ruta.fetch();
      await ruta.fulfill({ response: respuesta, headers: { ...respuesta.headers(), 'content-security-policy': CSP } });
    });
    if (antes) await antes(pagina);
    await pagina.goto(servidor.url + '/');
    await listo(pagina);
    if (datos) {
      await sembrar(pagina, datos);
      await pagina.reload();
      await listo(pagina);
      await pagina.waitForFunction((n) => document.querySelectorAll('#lista .chat').length === n,
        datos.chats.filter((c) => !c.archivado).length);
    }
    return await fn(pagina, errores);
  } finally {
    await contexto.close();
  }
}

const listo = (pagina) => pagina.waitForFunction(() => document.querySelectorAll('#ias .ia').length > 0);

async function sembrar(pagina, { proyectos = [], chats = [] }) {
  await pagina.evaluate(async (d) => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    for (const p of d.proyectos) await a.proyectos.guardar(p);
    for (const c of d.chats) await a.chats.guardar(c);
  }, { proyectos, chats });
}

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

// Un streaming que manda un primer trozo y espera a que la prueba lo suelte (o no termina nunca).
function streamingLento({ primero, resto = '', sinTerminar = false } = {}) {
  const estado = { cerrado: false };
  let soltar;
  const espera = new Promise((r) => { soltar = r; });
  servidor.ponerApi(async (req, res) => {
    if (req.url !== '/api/chat') { res.writeHead(404); res.end(); return; }
    req.resume();
    res.on('close', () => { estado.cerrado = true; });
    res.writeHead(200, encabezados());
    res.flushHeaders();
    res.write(trozo(primero));
    if (sinTerminar) return;
    await espera;
    res.end(trozo(resto) + FIN);
  });
  return { estado, soltar };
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

// Espera a que una página esté pintada (la ruta cambia antes de que llegue el hashchange).
const enPagina = (pagina, titulo) => pagina.waitForFunction((tit) => !document.querySelector('#pagina').hidden
  && document.querySelector('#pagina h1')?.textContent === tit, titulo);

const fila = (pagina, id) => pagina.locator(`#lista .chat[data-id="${id}"]`);
const idsDe = (pagina, selector) => pagina.locator(selector).evaluateAll((els) => els.map((e) => e.dataset.id));
const textoDe = async (pagina, selector) => (await pagina.locator(selector).first().textContent()).trim();

async function opcion(pagina, titulo, item) {
  await pagina.getByRole('button', { name: `Opciones de ${titulo}`, exact: true }).click();
  await pagina.locator('#flota').getByRole('menuitem', { name: item, exact: true }).click();
}

const enfocado = (pagina) => pagina.evaluate(() => {
  const el = document.activeElement;
  return { id: el?.id || '', etiqueta: el?.getAttribute('aria-label') || '', texto: el?.textContent?.trim() || '', tag: el?.tagName || '' };
});

// ---- pruebas ----

test('crear proyecto con instrucciones y que viajen en el pedido', async () => {
  await abrirApp(async (pagina, errores) => {
    const pedidos = await simularChat(pagina, [sse('Listo.')]);
    await pagina.locator('#barra').getByRole('button', { name: 'Proyectos', exact: true }).click();
    await pagina.waitForFunction(() => location.hash === '#/proyectos');
    await enPagina(pagina, 'Proyectos');
    assert.equal(await pagina.isVisible('#pagina'), true);
    assert.equal(await pagina.isVisible('#charla'), false);
    await pagina.locator('#pagina').getByRole('button', { name: 'Nuevo proyecto' }).click();
    await pagina.getByRole('textbox', { name: 'Nombre' }).fill('Trabajo');
    await pagina.getByRole('textbox', { name: 'Instrucciones' }).fill('Respondé con precios en pesos.');
    await pagina.getByRole('button', { name: 'Crear proyecto' }).click();
    await pagina.waitForFunction(() => location.hash.startsWith('#/proyecto/'));
    await enPagina(pagina, 'Trabajo');
    assert.match(await pagina.textContent('#pagina'), /Respondé con precios en pesos\./);
    const { proyectos } = await esperarAlmacen(pagina, (d) => d.proyectos.length === 1);
    assert.equal(proyectos[0].instrucciones, 'Respondé con precios en pesos.');
    // La barra muestra el grupo del proyecto; su nombre abre la página del proyecto.
    await pagina.locator('#lista').getByRole('link', { name: 'Trabajo', exact: true }).waitFor();

    await pagina.getByRole('button', { name: 'Nuevo chat en Trabajo' }).click();
    await pagina.waitForFunction(() => location.hash === '#/' && !document.querySelector('#charla').hidden);
    assert.match(await pagina.textContent('#en-proyecto'), /Trabajo/);
    await mandar(pagina, 'cuánto sale el plan');
    await esperarRespuesta(pagina);
    assert.equal(pedidos[0].instrucciones, 'Respondé con precios en pesos.');
    const { chats } = await esperarAlmacen(pagina, (d) => d.chats.length === 1);
    assert.equal(chats[0].proyectoId, proyectos[0].id);
    // El chat aparece en el grupo del proyecto, no en Recientes.
    await pagina.locator(`#lista section[data-proyecto="${proyectos[0].id}"] .chat[data-id="${chats[0].id}"]`).waitFor();
    assert.equal(await pagina.locator('#lista [data-grupo="recientes"] .chat').count(), 0);

    // Editar las instrucciones en la página del proyecto: el próximo pedido lleva las nuevas.
    await pagina.locator('#lista').getByRole('link', { name: 'Trabajo', exact: true }).click();
    await pagina.waitForFunction(() => location.hash.startsWith('#/proyecto/'));
    await enPagina(pagina, 'Trabajo');
    await pagina.locator('#pagina').getByRole('button', { name: 'Editar instrucciones' }).click();
    await pagina.getByRole('textbox', { name: 'Instrucciones' }).fill('Sé breve.');
    await pagina.locator('#pagina').getByRole('button', { name: 'Guardar', exact: true }).click();
    await esperarAlmacen(pagina, (d) => d.proyectos[0]?.instrucciones === 'Sé breve.');
    await pagina.locator('#pagina').getByRole('link', { name: /cuánto sale el plan/ }).click();
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .ia-msg').length === 1);
    await mandar(pagina, 'y en dólares');
    await esperarRespuesta(pagina, 2);
    assert.equal(pedidos[1].instrucciones, 'Sé breve.');
    assert.deepEqual(errores, []);
  });
});

test('fijar sube el chat a Fijados y desfijar lo devuelve', async () => {
  await abrirApp(async (pagina) => {
    assert.deepEqual(await idsDe(pagina, '#lista [data-grupo="recientes"] .chat'), ['a', 'b']);
    assert.equal(await pagina.isVisible('#lista [data-grupo="fijados"]'), false);
    await opcion(pagina, 'Segundo chat', 'Fijar');
    await pagina.waitForFunction(() => document.querySelector('#lista [data-grupo="fijados"] .chat[data-id="b"]'));
    assert.equal(await pagina.isVisible('#lista [data-grupo="fijados"]'), true);
    assert.deepEqual(await idsDe(pagina, '#lista [data-grupo="recientes"] .chat'), ['a']);
    await esperarAlmacen(pagina, (d) => d.chats.find((c) => c.id === 'b')?.fijado === true);
    await opcion(pagina, 'Segundo chat', 'Desfijar');
    await pagina.waitForFunction(() => !document.querySelector('#lista [data-grupo="fijados"] .chat'));
    assert.deepEqual(await idsDe(pagina, '#lista [data-grupo="recientes"] .chat'), ['a', 'b']);
    await esperarAlmacen(pagina, (d) => d.chats.find((c) => c.id === 'b')?.fijado === false);
  }, { datos: { chats: [chat('a', 'Primer chat', { actualizado: 2 }), chat('b', 'Segundo chat')] } });
});

test('marcar como no leído muestra el punto, y también una respuesta que llega a un chat que no está abierto', async () => {
  await abrirApp(async (pagina) => {
    await opcion(pagina, 'Para leer', 'Marcar como no leído');
    await pagina.waitForFunction(() => document.querySelector('#lista .chat[data-id="a"]')?.classList.contains('nolei'));
    assert.equal(await fila(pagina, 'a').getByRole('link', { name: /sin leer/ }).count(), 1);
    await esperarAlmacen(pagina, (d) => d.chats[0].noLeido === true);
    await opcion(pagina, 'Para leer', 'Marcar como leído');
    await pagina.waitForFunction(() => !document.querySelector('#lista .chat[data-id="a"]').classList.contains('nolei'));
    await esperarAlmacen(pagina, (d) => d.chats[0].noLeido === false);

    // Una respuesta que termina mientras la persona está en otro lado deja el punto.
    const lento = streamingLento({ primero: 'Empiezo', resto: ' y termino.' });
    await mandar(pagina, 'una pregunta larga');
    await pagina.waitForFunction(() => document.querySelector('#hilo .ia-msg .cuerpo')?.textContent.includes('Empiezo'));
    const id = await pagina.evaluate(() => decodeURIComponent(location.hash.slice('#/chat/'.length)));
    await pagina.getByRole('button', { name: 'Nuevo chat' }).click();
    await pagina.waitForFunction(() => !document.querySelector('#inicio').hidden);
    assert.equal(await fila(pagina, id).evaluate((e) => e.classList.contains('nolei')), false);
    lento.soltar();
    await pagina.waitForFunction((i) => document.querySelector(`#lista .chat[data-id="${i}"]`)?.classList.contains('nolei'), id);
    await esperarAlmacen(pagina, (d) => d.chats.find((c) => c.id === id)?.noLeido === true);
    // Abrirlo lo marca como leído.
    await fila(pagina, id).getByRole('link').click();
    await pagina.waitForFunction((i) => !document.querySelector(`#lista .chat[data-id="${i}"]`).classList.contains('nolei'), id);
    assert.equal(await fila(pagina, id).getByRole('link').getAttribute('aria-current'), 'page');
    await esperarAlmacen(pagina, (d) => d.chats.find((c) => c.id === id)?.noLeido === false);
  }, { datos: { chats: [chat('a', 'Para leer')] } });
});

test('cambiar nombre en el lugar: Enter guarda, Escape cancela, y también desde el título de arriba', async () => {
  await abrirApp(async (pagina) => {
    await opcion(pagina, 'Viejo nombre', 'Cambiar nombre');
    const campo = fila(pagina, 'a').getByRole('textbox', { name: 'Nuevo nombre' });
    await campo.waitFor();
    assert.equal(await campo.inputValue(), 'Viejo nombre');
    assert.equal((await enfocado(pagina)).tag, 'INPUT');
    await campo.fill('Nombre nuevo');
    await campo.press('Enter');
    await pagina.waitForFunction(() => document.querySelector('#lista .chat[data-id="a"] .chat-t')?.textContent === 'Nombre nuevo');
    await esperarAlmacen(pagina, (d) => d.chats[0].titulo === 'Nombre nuevo');
    // Con el teclado, el foco vuelve a la fila.
    assert.equal(await pagina.evaluate(() => document.querySelector('#lista .chat[data-id="a"]').contains(document.activeElement)), true);

    await opcion(pagina, 'Nombre nuevo', 'Cambiar nombre');
    await campo.fill('No va');
    await campo.press('Escape');
    await pagina.waitForFunction(() => document.querySelector('#lista .chat[data-id="a"] .chat-t')?.textContent === 'Nombre nuevo');
    assert.equal(await fila(pagina, 'a').getByRole('textbox').count(), 0);

    // Desde el título de arriba, con el chat abierto.
    await fila(pagina, 'a').getByRole('link').click();
    await pagina.waitForFunction(() => document.querySelector('#titulo-texto').textContent === 'Nombre nuevo');
    assert.equal(await pagina.getAttribute('#b-titulo', 'aria-haspopup'), 'menu');
    await pagina.locator('#b-titulo').click();
    await pagina.locator('#flota').getByRole('menuitem', { name: 'Cambiar nombre', exact: true }).click();
    const arriba = pagina.locator('.arriba').getByRole('textbox', { name: 'Nuevo nombre' });
    await arriba.fill('Desde arriba');
    await arriba.press('Enter');
    await pagina.waitForFunction(() => document.querySelector('#titulo-texto').textContent === 'Desde arriba');
    assert.equal(await pagina.isVisible('#b-titulo'), true);
    await pagina.waitForFunction(() => document.querySelector('#lista .chat[data-id="a"] .chat-t')?.textContent === 'Desde arriba');
    await esperarAlmacen(pagina, (d) => d.chats[0].titulo === 'Desde arriba');
  }, { datos: { chats: [chat('a', 'Viejo nombre')] } });
});

test('mover a proyecto y continuar como proyecto nuevo', async () => {
  await abrirApp(async (pagina) => {
    await opcion(pagina, 'Resumen de estadística', 'Mover a proyecto');
    await pagina.locator('#flota').getByRole('menuitemradio', { name: 'Facultad' }).click();
    await pagina.locator('#lista section[data-proyecto="p"] .chat[data-id="a"]').waitFor();
    await esperarAlmacen(pagina, (d) => d.chats.find((c) => c.id === 'a')?.proyectoId === 'p');
    // El submenú marca dónde está y deja sacarlo.
    await opcion(pagina, 'Resumen de estadística', 'Mover a proyecto');
    assert.equal(await pagina.locator('#flota').getByRole('menuitemradio', { name: 'Facultad' }).getAttribute('aria-checked'), 'true');
    await pagina.locator('#flota').getByRole('menuitem', { name: 'Sacar del proyecto' }).click();
    await pagina.locator('#lista [data-grupo="recientes"] .chat[data-id="a"]').waitFor();
    await esperarAlmacen(pagina, (d) => d.chats.find((c) => c.id === 'a')?.proyectoId === null);

    await opcion(pagina, 'Ideas para la presentación', 'Continuar como proyecto nuevo');
    const { proyectos, chats } = await esperarAlmacen(pagina, (d) => d.proyectos.length === 2
      && d.chats.find((c) => c.id === 'b')?.proyectoId !== null);
    const nuevo = proyectos.find((p) => p.id !== 'p');
    assert.equal(nuevo.nombre, 'Ideas para la presentación');
    assert.equal(chats.find((c) => c.id === 'b').proyectoId, nuevo.id);
    await pagina.locator(`#lista section[data-proyecto="${nuevo.id}"] .chat[data-id="b"]`).waitFor();
    assert.match(await pagina.textContent('#aviso'), /Proyecto nuevo: Ideas para la presentación/);
  }, {
    datos: {
      proyectos: [proyecto('p', 'Facultad')],
      chats: [chat('a', 'Resumen de estadística', { actualizado: 2 }), chat('b', 'Ideas para la presentación')],
    },
  });
});

test('borrar un proyecto deja sus chats sin proyecto y Deshacer lo devuelve', async () => {
  await abrirApp(async (pagina) => {
    await pagina.locator('#lista').getByRole('link', { name: 'Facultad', exact: true }).click();
    await pagina.waitForFunction(() => location.hash === '#/proyecto/p');
    await enPagina(pagina, 'Facultad');
    assert.match(await pagina.textContent('#pagina'), /Resumen de estadística/);
    await pagina.locator('#pagina').getByRole('button', { name: 'Opciones del proyecto' }).click();
    await pagina.locator('#flota').getByRole('menuitem', { name: 'Borrar proyecto' }).click();
    await pagina.waitForFunction(() => location.hash === '#/proyectos');
    await pagina.locator('#lista [data-grupo="recientes"] .chat[data-id="a"]').waitFor();
    await esperarAlmacen(pagina, (d) => d.proyectos.length === 0 && d.chats[0].proyectoId === null);
    await pagina.locator('#aviso').getByRole('button', { name: 'Deshacer' }).click();
    await pagina.locator('#lista section[data-proyecto="p"] .chat[data-id="a"]').waitFor();
    await esperarAlmacen(pagina, (d) => d.proyectos.length === 1 && d.chats[0].proyectoId === 'p');
  }, { datos: { proyectos: [proyecto('p', 'Facultad')], chats: [chat('a', 'Resumen de estadística', { proyectoId: 'p' })] } });
});

test('copiar la conversación como texto y abrirla en otra ventana', async () => {
  await abrirApp(async (pagina) => {
    await opcion(pagina, 'Para copiar', 'Copiar conversación');
    await pagina.locator('#aviso').getByText('Conversación copiada').waitFor();
    const copiado = await pagina.evaluate(() => navigator.clipboard.readText());
    assert.equal(copiado, 'Para copiar\n\nVos:\npregunta de Para copiar\n\nGPT-OSS 20B:\nrespuesta de Para copiar');
    const [nueva] = await Promise.all([
      pagina.context().waitForEvent('page'),
      opcion(pagina, 'Para copiar', 'Abrir en otra ventana'),
    ]);
    await nueva.waitForLoadState('domcontentloaded');
    assert.match(nueva.url(), /#\/chat\/a$/);
  }, {
    datos: { chats: [chat('a', 'Para copiar')] },
    contexto: { permissions: ['clipboard-read', 'clipboard-write'] },
  });
});

test('archivar y eliminar con deshacer', async () => {
  await abrirApp(async (pagina) => {
    await opcion(pagina, 'Para archivar', 'Archivar');
    await pagina.waitForFunction(() => !document.querySelector('#lista .chat[data-id="a"]'));
    await esperarAlmacen(pagina, (d) => d.chats.find((c) => c.id === 'a')?.archivado === true);
    assert.match(await pagina.textContent('#aviso'), /Chat archivado/);
    await pagina.locator('#aviso').getByRole('button', { name: 'Deshacer' }).click();
    await fila(pagina, 'a').waitFor();
    await esperarAlmacen(pagina, (d) => d.chats.find((c) => c.id === 'a')?.archivado === false);

    await opcion(pagina, 'Para eliminar', 'Eliminar');
    await pagina.waitForFunction(() => !document.querySelector('#lista .chat[data-id="b"]'));
    await esperarAlmacen(pagina, (d) => !d.chats.some((c) => c.id === 'b'));
    assert.match(await pagina.textContent('#aviso'), /Chat eliminado/);
    await pagina.locator('#aviso').getByRole('button', { name: 'Deshacer' }).click();
    await fila(pagina, 'b').waitFor();
    const { chats } = await esperarAlmacen(pagina, (d) => d.chats.some((c) => c.id === 'b'));
    assert.equal(chats.find((c) => c.id === 'b').mensajes.length, 2);
  }, { datos: { chats: [chat('a', 'Para archivar', { actualizado: 2 }), chat('b', 'Para eliminar')] } });
});

test('eliminar un chat que está respondiendo lo detiene primero y no vuelve solo; Deshacer lo devuelve', async () => {
  const lento = streamingLento({ primero: 'Recibido a medias', sinTerminar: true });
  await abrirApp(async (pagina) => {
    await mandar(pagina, 'algo largo de contestar');
    await pagina.waitForFunction(() => document.querySelector('#hilo .ia-msg .cuerpo')?.textContent.includes('a medias'));
    const id = await pagina.evaluate(() => decodeURIComponent(location.hash.slice('#/chat/'.length)));
    await pagina.locator('#b-titulo').click();
    await pagina.locator('#flota').getByRole('menuitem', { name: 'Eliminar', exact: true }).click();
    await pagina.waitForFunction(() => !document.querySelector('#inicio').hidden);
    await pagina.waitForFunction((i) => !document.querySelector(`#lista .chat[data-id="${i}"]`), id);
    for (let i = 0; i < 40 && !lento.estado.cerrado; i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(lento.estado.cerrado, true, 'el pedido se cortó');
    assert.equal(await pagina.getAttribute('#mandar', 'aria-label'), 'Mandar');
    await pagina.waitForTimeout(400); // si la respuesta guardara después del borrado, volvería
    assert.equal((await leerAlmacen(pagina)).chats.length, 0);
    await pagina.locator('#aviso').getByRole('button', { name: 'Deshacer' }).click();
    const { chats } = await esperarAlmacen(pagina, (d) => d.chats.length === 1);
    assert.equal(chats[0].mensajes[1].texto, 'Recibido a medias');
    assert.equal(chats[0].mensajes[1].cortado, true);
    // Estaba abierto y la persona sigue en el inicio: vuelve a ese chat.
    await pagina.waitForFunction((i) => location.hash === `#/chat/${encodeURIComponent(i)}`, id);
    await fila(pagina, id).waitFor();
  });
});

test('la paleta encuentra un chat y lo abre con Enter; flechas y Escape', async () => {
  await abrirApp(async (pagina) => {
    await pagina.locator('#texto').focus();
    await pagina.keyboard.press('Control+k');
    const paleta = pagina.locator('#paleta');
    await pagina.waitForFunction(() => document.querySelector('#paleta').open);
    const campo = paleta.getByRole('combobox');
    assert.equal(await campo.evaluate((e) => e === document.activeElement), true);
    // Sin texto: acciones, vistas y los chats recientes.
    assert.ok(await paleta.getByRole('option', { name: /Nuevo chat/ }).count() >= 1);
    assert.ok(await paleta.getByRole('option', { name: 'Vista detallada' }).count() === 1);
    // Flechas: mueven la opción activa.
    const activa = () => campo.evaluate((e) => document.getElementById(e.getAttribute('aria-activedescendant'))?.textContent.trim());
    const primera = await activa();
    await pagina.keyboard.press('ArrowDown');
    assert.notEqual(await activa(), primera);
    await pagina.keyboard.press('ArrowUp');
    assert.equal(await activa(), primera);
    // Escape cierra y devuelve el foco a la caja.
    await pagina.keyboard.press('Escape');
    await pagina.waitForFunction(() => !document.querySelector('#paleta').open);
    assert.equal((await enfocado(pagina)).id, 'texto');
    assert.equal(await pagina.evaluate(() => document.querySelector('#app').hasAttribute('data-barra-abierta')), false);

    // Busca por título y por el texto de los mensajes.
    await pagina.keyboard.press('Control+k');
    await campo.fill('masa casera');
    await paleta.getByRole('option', { name: /Receta de empanadas/ }).waitFor();
    assert.equal(await paleta.getByRole('option', { name: /Plan de estudio/ }).count(), 0);
    await campo.fill('empanadas');
    await paleta.getByRole('option', { name: /Receta de empanadas/ }).waitFor();
    assert.match(await activa(), /Receta de empanadas/);
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => location.hash === '#/chat/e');
    await pagina.waitForFunction(() => !document.querySelector('#paleta').open);
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .msg').length === 2);
    assert.equal((await enfocado(pagina)).id, 'texto');

    // Sin resultados lo dice.
    await pagina.keyboard.press('Control+k');
    await campo.fill('zzzz nada');
    await paleta.getByText('Sin resultados').waitFor();
    await pagina.keyboard.press('Escape');

    // Una vista desde la paleta.
    await pagina.keyboard.press('Control+k');
    await campo.fill('detallada');
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelector('#app').dataset.vista === 'detallada');
  }, {
    datos: {
      chats: [
        chat('e', 'Receta de empanadas', { actualizado: 2, mensajes: [{ id: 'e-u', rol: 'usuario', texto: 'quiero hacer masa casera', fecha: 1 }, { id: 'e-a', rol: 'asistente', texto: 'Dale.', modelo: GPT20, fecha: 2 }] }),
        chat('p', 'Plan de estudio'),
      ],
    },
  });
});

test('Buscar abre la paleta y el mouse elige una página', async () => {
  await abrirApp(async (pagina) => {
    assert.equal(await pagina.getAttribute('#b-buscar', 'aria-haspopup'), 'dialog');
    await pagina.locator('#b-buscar').click();
    await pagina.waitForFunction(() => document.querySelector('#paleta').open);
    await pagina.locator('#paleta').getByRole('option', { name: 'Ver artefactos' }).click();
    await pagina.waitForFunction(() => location.hash === '#/artefactos');
    await pagina.waitForFunction(() => !document.querySelector('#paleta').open);
    assert.notEqual((await enfocado(pagina)).id, 'texto');
  });
});

test('la página Chats filtra por título y por texto, y Volver vuelve', async () => {
  await abrirApp(async (pagina) => {
    await pagina.locator('#barra').getByRole('button', { name: 'Chats', exact: true }).click();
    await pagina.waitForFunction(() => location.hash === '#/chats');
    await enPagina(pagina, 'Chats');
    assert.equal(await pagina.locator('#barra [data-pagina="chats"]').getAttribute('aria-current'), 'page');
    const lista = pagina.locator('#pagina .lista-p');
    await pagina.waitForFunction(() => document.querySelectorAll('#pagina .lista-p a').length === 3);
    assert.match(await pagina.textContent('#pagina'), /3 conversaciones guardadas en este navegador/);
    assert.match(await pagina.textContent('#pagina'), /Tus chats se guardan en este navegador\. Si borrás los datos del navegador, se pierden: exportalos para tener una copia\./);
    const buscar = pagina.locator('#pagina').getByRole('searchbox', { name: 'Buscá en tus chats' });
    const soloEste = (titulo) => pagina.waitForFunction((tit) => {
      const enlaces = document.querySelectorAll('#pagina .lista-p a');
      return enlaces.length === 1 && enlaces[0].textContent.includes(tit);
    }, titulo);
    await buscar.fill('ESTADÍSTICA');
    await soloEste('Resumen de estadística');
    assert.match(await lista.textContent(), /Facultad/); // el proyecto de cada chat
    await buscar.fill('respuesta de ideas');
    await soloEste('Ideas para la presentación');
    assert.match(await lista.textContent(), /Sin proyecto/);
    await buscar.fill('berenjena');
    await pagina.locator('#pagina').getByText('No hay chats con ese texto.').waitFor();
    await buscar.fill('');
    await pagina.waitForFunction(() => document.querySelectorAll('#pagina .lista-p a').length === 3);
    // Los archivados se ven aparte.
    await pagina.locator('#pagina').getByRole('button', { name: 'Archivados' }).click();
    await soloEste('Viejo archivado');
    await pagina.locator('#pagina').getByRole('button', { name: 'Volver' }).click();
    await pagina.waitForFunction(() => !document.querySelector('#inicio').hidden && document.querySelector('#pagina').hidden);
  }, {
    datos: {
      proyectos: [proyecto('p', 'Facultad')],
      chats: [
        chat('a', 'Resumen de estadística', { proyectoId: 'p' }), chat('b', 'Ideas para la presentación'),
        chat('c', 'Paleta para un logo'), chat('d', 'Viejo archivado', { archivado: true }),
      ],
    },
  });
});

test('exportar descarga un JSON que se puede importar; un archivo roto no cambia nada', async () => {
  const archivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'quantum-')), 'copia.json');
  await abrirApp(async (pagina) => {
    await pagina.locator('#barra').getByRole('button', { name: 'Chats', exact: true }).click();
    const [descarga] = await Promise.all([
      pagina.waitForEvent('download'),
      pagina.locator('#pagina').getByRole('button', { name: 'Exportar' }).click(),
    ]);
    assert.match(descarga.suggestedFilename(), /^quantum-\d{4}-\d{2}-\d{2}\.json$/);
    await descarga.saveAs(archivo); // el archivo de la descarga se borra al cerrar el contexto
    const json = JSON.parse(fs.readFileSync(archivo, 'utf8'));
    assert.equal(json.version, 1);
    assert.deepEqual(json.chats.map((c) => c.id), ['a']);
    assert.deepEqual(json.proyectos.map((p) => p.id), ['p']);
  }, { datos: { proyectos: [proyecto('p', 'Trabajo')], chats: [chat('a', 'Mail al cliente', { proyectoId: 'p' })] } });

  await abrirApp(async (pagina) => {
    await pagina.locator('#barra').getByRole('button', { name: 'Chats', exact: true }).click();
    const importar = async (archivos) => {
      const [elegir] = await Promise.all([
        pagina.waitForEvent('filechooser'),
        pagina.locator('#pagina').getByRole('button', { name: 'Importar' }).click(),
      ]);
      await elegir.setFiles(archivos);
    };
    // Roto: avisa y no cambia nada.
    await importar({ name: 'roto.json', mimeType: 'application/json', buffer: Buffer.from('{"version":1,"chats":[{"id":5}]}') });
    await pagina.locator('#aviso').getByText(/formato/).waitFor();
    assert.equal((await leerAlmacen(pagina)).chats.length, 0);
    await importar({ name: 'nada.json', mimeType: 'application/json', buffer: Buffer.from('no es json') });
    await pagina.locator('#aviso').getByText(/no es un JSON válido/).waitFor();

    await importar(archivo);
    await pagina.locator('#aviso').getByText('Se sumaron 1 chat y 1 proyecto').waitFor();
    await pagina.locator('#lista section[data-proyecto="p"] .chat[data-id="a"]').waitFor();
    await pagina.waitForFunction(() => document.querySelectorAll('#pagina .lista-p a').length === 1);
    // Otra vez el mismo: no pisa ni duplica, y lo dice.
    await importar(archivo);
    await pagina.locator('#aviso').getByText('Ya tenías todo lo de ese archivo').waitFor();
    const datos = await leerAlmacen(pagina);
    assert.equal(datos.chats.length, 1);
    assert.equal(datos.proyectos.length, 1);
  });
});

test('en 390 px la barra se abre y se cierra con teclado y Escape', async () => {
  await abrirApp(async (pagina) => {
    await pagina.keyboard.press('Tab');
    assert.equal((await enfocado(pagina)).etiqueta, 'Abrir la barra');
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelector('#barra').getBoundingClientRect().left >= 0);
    assert.equal(await pagina.evaluate(() => document.querySelector('#barra').contains(document.activeElement)), true);
    // Con Tab se llega al chat y a su menú; Escape en el menú no cierra la barra.
    for (let i = 0; i < 20 && (await enfocado(pagina)).etiqueta !== 'Opciones de Mi chat'; i++) await pagina.keyboard.press('Tab');
    assert.equal((await enfocado(pagina)).etiqueta, 'Opciones de Mi chat');
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelector('#flota').matches(':popover-open'));
    assert.equal(await pagina.evaluate(() => document.activeElement.getAttribute('role')), 'menuitem');
    await pagina.keyboard.press('ArrowDown');
    await pagina.keyboard.press('Escape');
    await pagina.waitForFunction(() => !document.querySelector('#flota').matches(':popover-open'));
    assert.equal((await enfocado(pagina)).etiqueta, 'Opciones de Mi chat');
    assert.equal(await pagina.evaluate(() => document.querySelector('#app').hasAttribute('data-barra-abierta')), true);
    await pagina.keyboard.press('Escape');
    await pagina.waitForFunction(() => document.querySelector('#barra').getBoundingClientRect().right <= 0);
    assert.equal((await enfocado(pagina)).etiqueta, 'Abrir la barra');
    // Enter en un chat lo abre y cierra la capa.
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelector('#barra').getBoundingClientRect().left >= 0);
    await fila(pagina, 'a').getByRole('link').focus();
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => location.hash === '#/chat/a' && !document.querySelector('#app').hasAttribute('data-barra-abierta'));
  }, { ancho: 390, alto: 844, datos: { chats: [chat('a', 'Mi chat')] } });
});

test('los menús de la barra y del título tienen aria-haspopup desde el principio', async () => {
  await abrirApp(async (pagina) => {
    const mas = fila(pagina, 'a').locator('.mas');
    assert.equal(await mas.getAttribute('aria-haspopup'), 'menu');
    assert.equal(await mas.getAttribute('aria-expanded'), 'false');
    const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');
    assert.match(html, /id="b-titulo"[^>]*aria-haspopup="menu"/);
    assert.match(html, /id="b-buscar"[^>]*aria-haspopup="dialog"/);
    // Los de cada respuesta, también.
    await fila(pagina, 'a').getByRole('link').click();
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .ia-msg').length === 1);
    for (const nombre of ['Más opciones', 'Reintentar con otra IA']) {
      assert.equal(await pagina.locator('#hilo .ia-msg').getByRole('button', { name: nombre, exact: true }).getAttribute('aria-haspopup'), 'menu');
    }
  }, { datos: { chats: [chat('a', 'Con menú')] } });
});

test('un chat nuevo se titula con las primeras 6 palabras y queda marcado con la barra de luz', async () => {
  await abrirApp(async (pagina) => {
    await simularChat(pagina, [sse('Hola.')]);
    await mandar(pagina, 'uno dos tres cuatro cinco seis siete ocho');
    await esperarRespuesta(pagina);
    const id = await pagina.evaluate(() => decodeURIComponent(location.hash.slice('#/chat/'.length)));
    await pagina.waitForFunction((i) => document.querySelector(`#lista .chat[data-id="${i}"]`), id);
    assert.equal(await textoDe(pagina, `#lista .chat[data-id="${id}"] .chat-t`), 'uno dos tres cuatro cinco seis');
    assert.equal(await fila(pagina, id).evaluate((e) => e.classList.contains('act')), true);
    assert.equal(await fila(pagina, id).getByRole('link').getAttribute('aria-current'), 'page');
    const barraDeLuz = await fila(pagina, id).evaluate((e) => getComputedStyle(e, '::after').backgroundImage);
    assert.match(barraDeLuz, /gradient/);
    // En el inicio, ningún chat queda marcado.
    await pagina.getByRole('button', { name: 'Nuevo chat' }).click();
    await pagina.waitForFunction(() => !document.querySelector('#lista .chat.act'));
  });
});

test('Artefactos lista los de la rama que se ve, con clave por chat, y los abre en el panel', async () => {
  const bloque = (nombre, n) => `\`\`\`python ${nombre}\n${Array.from({ length: n }, (_, i) => `print(${i})`).join('\n')}\n\`\`\``;
  await abrirApp(async (pagina) => {
    let n = 0;
    await simularChat(pagina, () => {
      n += 1;
      return sse(n === 1 ? `Va.\n\n${bloque('viejo.py', 3)}` : `Otro.\n\n${bloque('nuevo.py', 4)}`);
    });
    await mandar(pagina, 'armame un script');
    await esperarRespuesta(pagina);
    await pagina.locator('#hilo .yo').getByRole('button', { name: 'Editar' }).click();
    await pagina.getByRole('textbox', { name: 'Editar mensaje' }).fill('mejor otro script');
    await pagina.getByRole('textbox', { name: 'Editar mensaje' }).press('Enter');
    await esperarRespuesta(pagina);
    await pagina.waitForFunction(() => document.querySelector('#hilo .tarjeta b')?.textContent === 'nuevo.py');
    const id = await pagina.evaluate(() => decodeURIComponent(location.hash.slice('#/chat/'.length)));
    await esperarAlmacen(pagina, (d) => d.chats.find((c) => c.id === id)?.artefactos.map((a) => a.nombre).join() === 'nuevo.py');

    await pagina.locator('#barra').getByRole('button', { name: 'Artefactos', exact: true }).click();
    await pagina.waitForFunction(() => location.hash === '#/artefactos');
    await pagina.waitForFunction(() => document.querySelectorAll('#pagina .obra').length === 3);
    const nombres = await pagina.locator('#pagina .obra b').allTextContents();
    assert.deepEqual(nombres.sort(), ['nuevo.py', 'otro.py', 'otro.py']);
    // Las claves son chat + artefacto: el mismo id de artefacto en dos chats no se pisa.
    const claves = await pagina.locator('#pagina .obra').evaluateAll((els) => els.map((e) => e.dataset.clave));
    assert.equal(new Set(claves).size, 3);
    assert.ok(claves.includes('x:m1-0') && claves.includes('y:m1-0'));
    await pagina.locator('#pagina .obra[data-clave="y:m1-0"]').click();
    await pagina.waitForFunction(() => !document.querySelector('#panel').hidden);
    assert.match(await pagina.textContent('#panel .codigo'), /del chat y/);
    assert.equal(await pagina.isVisible('#pagina'), true);
    await pagina.locator('#panel').getByRole('button', { name: 'Cerrar' }).click();
    await pagina.waitForFunction(() => document.querySelector('#panel').hidden);
    assert.equal(await pagina.evaluate(() => document.activeElement.dataset.clave), 'y:m1-0');
  }, {
    datos: {
      chats: ['x', 'y'].map((c) => chat(c, `Chat ${c}`, {
        artefactos: [{ id: 'm1-0', mensajeId: 'm1', nombre: 'otro.py', lenguaje: 'python', codigo: `# del chat ${c}\nprint(1)`, lineas: 2, modelo: GPT20 }],
      })),
    },
  });
});

test('sin scroll horizontal a 390 y a 1280 px, claro y oscuro, con la barra llena y en las páginas', async () => {
  const largo = 'Un título larguísimo que no entra de ninguna manera en la barra lateral ni en la página';
  const datos = {
    proyectos: [proyecto('p', 'Un proyecto con un nombre larguísimo que no entra en ningún lado', { instrucciones: 'x'.repeat(400) })],
    chats: [
      chat('a', largo, { proyectoId: 'p', fijado: true }), chat('b', largo, { proyectoId: 'p', noLeido: true }), chat('c', largo),
      chat('d', 'Con artefacto', { artefactos: [{ id: 'd-0', mensajeId: 'd-a', nombre: 'nombre_de_archivo_larguisimo_que_no_entra.py', lenguaje: 'python', codigo: 'x = 1 # ' + 'y'.repeat(300), lineas: 1 }] }),
    ],
  };
  for (const [ancho, alto] of [[390, 844], [1280, 860]]) {
    for (const tema of ['light', 'dark']) {
      await abrirApp(async (pagina) => {
        if (ancho < 721) {
          await pagina.getByRole('button', { name: 'Abrir la barra' }).click();
          await pagina.waitForFunction(() => document.querySelector('#barra').getBoundingClientRect().left >= 0);
        }
        for (const hash of ['#/', '#/chats', '#/proyectos', '#/proyecto/p', '#/artefactos']) {
          await pagina.evaluate((h) => { location.hash = h; }, hash);
          await pagina.waitForTimeout(150);
          const r = await pagina.evaluate(() => ({
            doc: document.documentElement.scrollWidth, vista: innerWidth,
            pagina: document.querySelector('#pagina').scrollWidth - document.querySelector('#pagina').clientWidth,
            lista: document.querySelector('#lista').scrollWidth - document.querySelector('#lista').clientWidth,
          }));
          assert.ok(r.doc <= r.vista, `${ancho} ${tema} ${hash}: documento ${r.doc} > ${r.vista}`);
          assert.ok(r.pagina <= 0, `${ancho} ${tema} ${hash}: la página se desborda ${r.pagina} px`);
          assert.ok(r.lista <= 0, `${ancho} ${tema} ${hash}: la barra se desborda ${r.lista} px`);
        }
      }, { ancho, alto, tema, datos });
    }
  }
});

test('con reducir movimiento la paleta aparece sin transición', async () => {
  await abrirApp(async (pagina) => {
    await pagina.keyboard.press('Control+k');
    await pagina.waitForFunction(() => document.querySelector('#paleta').open);
    const duracion = await pagina.evaluate(() => getComputedStyle(document.querySelector('#paleta')).transitionDuration);
    assert.match(duracion, /^0s(, 0s)*$/);
  }, { reducido: true });
});
