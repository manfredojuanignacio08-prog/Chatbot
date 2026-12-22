'use strict';
// Dos pestañas del mismo navegador: nada de lo que se escribe en una se pierde por lo que hace la otra.
// Con BroadcastChannel la otra pestaña se entera sola; sin él, al volver a ella o al mandar. También la
// unión de dos copias de un chat (public/js/unir.js), a mano y al azar.
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { iniciarServidor } = require('./servidor.cjs');
const { nuevoContexto } = require('./ayudas.cjs');

const GPT20 = 'groq:openai/gpt-oss-20b';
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

const trozo = (texto) => `data: ${JSON.stringify({ choices: [{ delta: { content: texto } }] })}\n\n`;

// /api/* de verdad (con streaming). Un mensaje que empieza con "lento" queda a mitad hasta soltar(texto).
function ponerApi() {
  const esperando = new Map();
  const pedidos = [];
  servidor.ponerApi(async (req, res) => {
    const json = (datos) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(datos)); };
    if (req.url.startsWith('/api/modelos-propios')) return json({ modelos: [{ id: 'gpt-x', nombre: 'GPT X' }] });
    if (req.url.startsWith('/api/modelos')) return json(CATALOGO);
    if (req.url.startsWith('/api/cupo')) return json({ mensaje: { usados: 1, limite: 40 } });
    const partes = [];
    for await (const p of req) partes.push(p);
    const cuerpo = JSON.parse(Buffer.concat(partes).toString());
    pedidos.push(cuerpo);
    const texto = cuerpo.mensajes.at(-1).texto;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'x-quantum-modelo': GPT20, 'x-quantum-motivo': 'x', 'x-quantum-intencion': 'charla' });
    res.write(trozo('Respuesta a '));
    if (texto.startsWith('lento')) await new Promise((r) => { esperando.set(texto, r); res.on('close', r); });
    if (!res.destroyed) res.end(`${trozo(texto)}data: [DONE]\n\n`);
    return undefined;
  });
  return { pedidos, soltar: (texto) => esperando.get(texto)() };
}

async function conPestanas(fn, { canal = true } = {}) {
  const api = ponerApi();
  const contexto = await nuevoContexto(navegador, { viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce' });
  if (!canal) await contexto.addInitScript(() => { delete window.BroadcastChannel; });
  const errores = [];
  const abrir = async (hash = '') => {
    const p = await contexto.newPage();
    p.setDefaultTimeout(8000);
    p.on('pageerror', (e) => errores.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
    await p.goto(`${servidor.url}/${hash}`);
    await p.waitForFunction(() => document.querySelectorAll('#ias .ia').length > 0);
    return p;
  };
  try {
    await fn({ abrir, api, contexto, errores });
    assert.deepEqual(errores, []);
  } finally {
    await contexto.close();
  }
}

const mandar = async (p, texto) => {
  await p.locator('#texto').fill(texto);
  await p.locator('#texto').press('Enter');
};
const listo = (p, texto) => p.waitForFunction((x) => document.querySelector('#mandar').getAttribute('aria-label') === 'Mandar'
  && !document.querySelector('#hilo [aria-busy="true"]') && [...document.querySelectorAll('#hilo .cuerpo')].some((c) => c.textContent.trim() === `Respuesta a ${x}`), texto);
const preguntar = async (p, texto) => { await mandar(p, texto); await listo(p, texto); };
const seVe = (p) => p.locator('#hilo .msg').evaluateAll((ms) => ms.map((m) => (m.querySelector('.burbuja, .cuerpo, .error-tit, .cortado')?.textContent ?? '').trim()));
const enElAlmacen = (p) => p.evaluate(async () => (await (await import('/js/almacen.js')).almacenDeLaApp()).chats.listar());
const textos = (chat) => chat.mensajes.map((m) => m.texto);
const conRespuestas = (...preguntas) => preguntas.flatMap((x) => [x, `Respuesta a ${x}`]);

async function hasta(fn, condicion, ms = 5000) {
  const limite = Date.now() + ms;
  let v;
  do {
    v = await fn();
    if (condicion(v)) return v;
    await new Promise((r) => setTimeout(r, 50));
  } while (Date.now() < limite);
  return assert.fail(`no llegó a: ${condicion} · quedó en ${JSON.stringify(v).slice(0, 900)}`);
}
const quedan = async (p, esperado) => {
  await hasta(() => enElAlmacen(p), (c) => c.length === 1 && JSON.stringify(textos(c[0])) === JSON.stringify(esperado));
};
const seVen = (p, esperado) => hasta(() => seVe(p), (v) => JSON.stringify(v) === JSON.stringify(esperado));
const idDe = (p) => decodeURIComponent(new URL(p.url()).hash.slice('#/chat/'.length));

// Un chat abierto en dos pestañas, con una pregunta respondida.
async function dosEnElMismo(abrir, primera = 'uno') {
  const a = await abrir();
  await preguntar(a, primera);
  const b = await abrir(`#/chat/${idDe(a)}`);
  await seVen(b, conRespuestas(primera));
  return [a, b];
}
const opcion = async (p, boton, nombre) => {
  await boton.click();
  await p.getByRole('menuitem', { name: nombre, exact: true }).click();
};
const menuDelChat = (p, nombre) => opcion(p, p.locator('#b-titulo'), nombre);

for (const canal of [true, false]) {
  const como = canal ? 'con canal' : 'sin BroadcastChannel';

  test(`${como}: se manda en una y después en la otra, y no se pierde nada`, () => conPestanas(async ({ abrir, api }) => {
    const [a, b] = await dosEnElMismo(abrir);
    await preguntar(a, 'dos desde A');
    if (canal) await seVen(b, conRespuestas('uno', 'dos desde A')); // sola, sin tocarla
    await preguntar(b, 'tres desde B');
    // Lo que viaja desde B lleva lo que se escribió en A.
    assert.deepEqual(api.pedidos.at(-1).mensajes.map((m) => m.texto), [...conRespuestas('uno', 'dos desde A'), 'tres desde B']);
    await quedan(a, conRespuestas('uno', 'dos desde A', 'tres desde B'));
    await seVen(b, conRespuestas('uno', 'dos desde A', 'tres desde B'));
    if (canal) await seVen(a, conRespuestas('uno', 'dos desde A', 'tres desde B'));
    await preguntar(a, 'cuatro desde A');
    await quedan(b, conRespuestas('uno', 'dos desde A', 'tres desde B', 'cuatro desde A'));
  }, { canal }));

  test(`${como}: las dos respondiendo a la vez guardan las dos preguntas y las dos respuestas enteras`, () => conPestanas(async ({ abrir, api }) => {
    const [a, b] = await dosEnElMismo(abrir);
    await mandar(a, 'lento A');
    await a.locator('#hilo .cuerpo').nth(1).waitFor();
    await mandar(b, 'lento B');
    await hasta(() => api.pedidos.length, (n) => n === 3);
    await hasta(() => seVe(b), (v) => v.includes('lento B') && v.includes('lento A'));
    await new Promise((r) => setTimeout(r, 200));
    api.soltar('lento A');
    await listo(a, 'lento A');
    api.soltar('lento B');
    await listo(b, 'lento B');
    await quedan(a, conRespuestas('uno', 'lento A', 'lento B'));
    await seVen(b, conRespuestas('uno', 'lento A', 'lento B'));
    const [chat] = await enElAlmacen(a);
    assert.ok(chat.mensajes.every((m) => !m.cortado && !m.error));
  }, { canal }));

  test(`${como}: borrar todo en una no deja que la otra traiga de vuelta el chat; lo escrito sigue en la caja`, () => conPestanas(async ({ abrir, api }) => {
    const [a, b] = await dosEnElMismo(abrir);
    if (canal) await b.locator('#texto').fill('a medio escribir');
    await a.keyboard.press('Control+,');
    await a.getByRole('tab', { name: 'Privacidad y datos' }).click();
    await a.getByRole('button', { name: 'Borrar todo…' }).click();
    await a.getByRole('button', { name: 'Sí, borrar todo' }).click();
    await hasta(() => enElAlmacen(a), (c) => c.length === 0);
    if (canal) {
      await b.waitForFunction(() => location.hash === '#/');
      assert.match(await b.locator('#aviso').textContent(), /se borró en otra pestaña/);
      assert.equal(await b.locator('#texto').inputValue(), 'a medio escribir');
      assert.equal(await b.locator('#lista .chat').count(), 0);
    } else {
      const antes = api.pedidos.length;
      await mandar(b, 'cuatro');
      await b.waitForFunction(() => location.hash === '#/');
      assert.equal(await b.locator('#texto').inputValue(), 'cuatro');
      assert.match(await b.locator('#aviso').textContent(), /Tu mensaje sigue en la caja/);
      assert.equal(api.pedidos.length, antes);
    }
    assert.deepEqual(await enElAlmacen(b), []);
  }, { canal }));

  test(`${como}: borrar el chat en una mientras la otra responde no lo revive, y Deshacer lo devuelve`, () => conPestanas(async ({ abrir, api }) => {
    const [a, b] = await dosEnElMismo(abrir);
    await mandar(b, 'lento B');
    await b.locator('#hilo .cuerpo').nth(1).waitFor();
    await hasta(() => enElAlmacen(b), (c) => c[0].mensajes.length === 4);
    await menuDelChat(a, 'Eliminar');
    if (!canal) api.soltar('lento B');
    await b.waitForFunction(() => location.hash === '#/');
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(await enElAlmacen(b), []);
    await a.getByRole('button', { name: 'Deshacer' }).click();
    const [chat] = await hasta(() => enElAlmacen(a), (c) => c.length === 1);
    assert.deepEqual(textos(chat).slice(0, 3), [...conRespuestas('uno'), 'lento B']); // la pregunta de B también vuelve
  }, { canal }));

  test(`${como}: renombrar, fijar, mover y archivar en una quedan aunque la otra guarde después`, () => conPestanas(async ({ abrir, api }) => {
    const [a, b] = await dosEnElMismo(abrir);
    await a.evaluate(async () => (await (await import('/js/almacen.js')).almacenDeLaApp()).proyectos.guardar({ id: 'p', nombre: 'Cocina', instrucciones: '', creado: 1, actualizado: 1 }));
    await mandar(b, 'lento B');
    await b.locator('#hilo .cuerpo').nth(1).waitFor();
    await hasta(() => enElAlmacen(b), (c) => c[0].mensajes.length === 4);
    await menuDelChat(a, 'Cambiar nombre');
    await a.locator('.renombrar-titulo').fill('Otro nombre');
    await a.locator('.renombrar-titulo').press('Enter');
    await hasta(() => enElAlmacen(a), (c) => c[0].titulo === 'Otro nombre');
    await menuDelChat(a, 'Fijar');
    await menuDelChat(a, 'Mover a proyecto');
    await a.getByRole('menuitemradio', { name: 'Cocina' }).click();
    await hasta(() => enElAlmacen(a), (c) => c[0].proyectoId === 'p');
    await menuDelChat(a, 'Archivar');
    await hasta(() => enElAlmacen(a), (c) => c[0].archivado);
    api.soltar('lento B');
    await listo(b, 'lento B');
    await hasta(() => enElAlmacen(b), (c) => textos(c[0]).at(-1) === 'Respuesta a lento B');
    const [chat] = await enElAlmacen(b);
    assert.deepEqual([chat.titulo, chat.fijado, chat.proyectoId, chat.archivado], ['Otro nombre', true, 'p', true]);
    assert.deepEqual(textos(chat), conRespuestas('uno', 'lento B'));
    assert.equal(await b.locator('#titulo-texto').textContent(), 'Otro nombre');
  }, { canal }));

  test(`${como}: borrar un mensaje en una y deshacerlo, con la otra respondiendo`, () => conPestanas(async ({ abrir, api }) => {
    const [a, b] = await dosEnElMismo(abrir);
    await mandar(b, 'lento B');
    await b.locator('#hilo .cuerpo').nth(1).waitFor();
    await hasta(() => enElAlmacen(b), (c) => c[0].mensajes.length === 4);
    await a.locator('#hilo .ia-msg').first().hover();
    await opcion(a, a.locator('#hilo .ia-msg').first().getByRole('button', { name: 'Más opciones' }), 'Eliminar');
    await hasta(() => enElAlmacen(a), (c) => !textos(c[0]).includes('Respuesta a uno'));
    api.soltar('lento B');
    await listo(b, 'lento B');
    await quedan(b, ['uno', ...conRespuestas('lento B')]);
    await a.getByRole('button', { name: 'Deshacer' }).click();
    await quedan(a, conRespuestas('uno', 'lento B'));
  }, { canal }));
}

test('una responde: la otra lo ve llegar sin ofrecer Reintentar, puede mandar, y al final están las dos', () => conPestanas(async ({ abrir, api }) => {
  const [a, b] = await dosEnElMismo(abrir);
  await mandar(a, 'lento A');
  await seVen(b, [...conRespuestas('uno'), 'lento A', 'Está llegando en otra pestaña…']);
  assert.equal(await b.locator('#hilo').getByRole('button', { name: 'Reintentar', exact: true }).count(), 0);
  // Una tercera, que se abre a mitad de la respuesta, también lo sabe.
  const c = await abrir(`#/chat/${idDe(a)}`);
  await seVen(c, [...conRespuestas('uno'), 'lento A', 'Está llegando en otra pestaña…']);
  await preguntar(b, 'dos desde B');
  api.soltar('lento A');
  await listo(a, 'lento A');
  for (const p of [a, b, c]) await seVen(p, conRespuestas('uno', 'lento A', 'dos desde B'));
  await quedan(a, conRespuestas('uno', 'lento A', 'dos desde B'));
}));

test('si la pestaña que respondía se cierra, la otra pasa a ofrecer Reintentar', () => conPestanas(async ({ abrir }) => {
  const [a, b] = await dosEnElMismo(abrir);
  await mandar(a, 'lento A');
  await b.getByText('Está llegando en otra pestaña…').waitFor();
  await a.close({ runBeforeUnload: false });
  await b.locator('#hilo').getByRole('button', { name: 'Reintentar', exact: true }).waitFor();
}));

test('editar el mismo mensaje en las dos deja las dos ediciones como versiones', () => conPestanas(async ({ abrir, api }) => {
  const [a, b] = await dosEnElMismo(abrir);
  const editar = async (p, texto) => {
    await p.locator('#hilo .yo').first().hover();
    await p.locator('#hilo .yo').first().getByRole('button', { name: 'Editar', exact: true }).click();
    await p.locator('.editar textarea').fill(texto);
  };
  await editar(b, 'lento uno de B');
  await b.locator('.editar textarea').press('Enter');
  await hasta(() => api.pedidos.length, (n) => n === 2);
  await hasta(() => enElAlmacen(b), (c) => c[0].mensajes[0].versiones?.length === 2);
  // En A la edición se había abierto antes de enterarse de la de B.
  await editar(a, 'lento uno de A');
  await a.locator('.editar textarea').press('Enter');
  await hasta(() => api.pedidos.length, (n) => n === 3);
  api.soltar('lento uno de B');
  api.soltar('lento uno de A');
  const [chat] = await hasta(() => enElAlmacen(a), (c) => c[0].mensajes[0].versiones?.length === 3
    && JSON.stringify(c[0]).split('Respuesta a lento').length >= 3 && !JSON.stringify(c[0]).includes('"cortado":true'));
  const m = chat.mensajes[0];
  assert.deepEqual(m.versiones.map((v) => v.texto).sort(), ['lento uno de A', 'lento uno de B', 'uno']);
  const ramas = m.versiones.map((v, k) => (k === m.version ? chat.mensajes.slice(1) : v.siguientes).map((x) => x.texto));
  assert.deepEqual(ramas.flat().sort(), ['Respuesta a lento uno de A', 'Respuesta a lento uno de B', 'Respuesta a uno']);
}, { canal: false }));

test('una edición abierta cuyo mensaje se borró en otra pestaña pasa a la caja', () => conPestanas(async ({ abrir }) => {
  const [a, b] = await dosEnElMismo(abrir);
  await b.locator('#hilo .yo').hover();
  await b.locator('#hilo .yo').getByRole('button', { name: 'Editar', exact: true }).click();
  await b.locator('.editar textarea').fill('mi edición larga');
  await preguntar(a, 'dos'); // un cambio cualquiera no la cierra ni le saca el foco
  await b.getByText('Respuesta a dos').waitFor();
  assert.equal(await b.locator('.editar textarea').inputValue(), 'mi edición larga');
  assert.equal(await b.evaluate(() => document.activeElement.closest('.editar') !== null), true);
  await a.evaluate(async () => {
    const x = await (await import('/js/almacen.js')).almacenDeLaApp();
    const [chat] = await x.chats.listar();
    await x.chats.guardar({ ...chat, mensajes: chat.mensajes.slice(1) }, { base: chat });
  });
  await b.waitForFunction(() => document.querySelector('#texto').value === 'mi edición larga');
}));

test('importar en una suma los chats en la lista de la otra', () => conPestanas(async ({ abrir }) => {
  const a = await abrir('#/chats');
  const b = await abrir();
  const [selector] = await Promise.all([a.waitForEvent('filechooser'), a.getByRole('button', { name: 'Importar' }).click()]);
  await selector.setFiles({
    name: 'c.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, chats: [{ id: 'imp', titulo: 'Importado', mensajes: [] }], proyectos: [{ id: 'p', nombre: 'Cocina' }] })),
  });
  await b.locator('#lista .chat-t', { hasText: 'Importado' }).waitFor();
  await b.locator('#lista .grupo-a', { hasText: 'Cocina' }).waitFor();
}));

test('borrar todo e importar una copia vieja del mismo chat no se pisa con lo que tenía abierto la otra', () => conPestanas(async ({ abrir }) => {
  const [a, b] = await dosEnElMismo(abrir);
  await preguntar(a, 'dos desde A');
  const [antes] = await enElAlmacen(a);
  await a.evaluate(async (chat) => {
    const x = await (await import('/js/almacen.js')).almacenDeLaApp();
    await x.borrarTodo();
    delete chat.rev; // como una copia hecha antes de este cambio
    await x.importar(new File([JSON.stringify({ version: 1, chats: [chat] })], 'c.json'));
  }, antes);
  await preguntar(b, 'tres desde B');
  await quedan(a, conRespuestas('uno', 'dos desde A', 'tres desde B'));
}, { canal: false }));

test('un chat guardado antes de rev, abierto en las dos, tampoco se pisa', () => conPestanas(async ({ abrir }) => {
  const a = await abrir();
  await a.evaluate(() => new Promise((ok, mal) => {
    const pedido = indexedDB.open('quantum');
    pedido.onsuccess = () => {
      const tx = pedido.result.transaction('chats', 'readwrite');
      tx.objectStore('chats').put({
        id: 'viejo', proyectoId: null, titulo: 'Viejo', creado: 1, actualizado: 1,
        mensajes: [{ id: 'm1', rol: 'usuario', texto: 'uno', fecha: 1 }, { id: 'm2', rol: 'asistente', texto: 'Respuesta a uno', fecha: 1 }],
      });
      tx.oncomplete = ok;
      tx.onerror = mal;
    };
  }));
  await a.goto(`${servidor.url}/#/chat/viejo`);
  const b = await abrir('#/chat/viejo');
  await seVen(a, conRespuestas('uno'));
  await seVen(b, conRespuestas('uno'));
  await preguntar(a, 'dos desde A');
  await preguntar(b, 'tres desde B');
  await quedan(a, conRespuestas('uno', 'dos desde A', 'tres desde B'));
}, { canal: false }));

test('plugins: prender en una se ve en la otra, y un interruptor no pisa lo que la otra editó', () => conPestanas(async ({ abrir }) => {
  const a = await abrir();
  await a.evaluate(async () => (await (await import('/js/almacen.js')).almacenDeLaApp()).plugins.guardar({
    id: 'mio-1', origen: 'propio', nombre: 'Recetas', descripcion: '', instrucciones: 'viejas', instalado: true, activo: false, creado: 1, actualizado: 1,
  }));
  await a.reload();
  const b = await abrir();
  const nombres = (p) => p.evaluate(async () => (await import('/js/plugins.js')).activos().map((x) => x.nombre));
  await b.evaluate(async () => { await (await import('/js/plugins.js')).alternar('mio-1', true); });
  await hasta(() => nombres(a), (n) => n.includes('Recetas'));
  await b.evaluate(async () => {
    await (await import('/js/plugins.js')).sumarPlugins([{ id: 'mio-1', origen: 'propio', nombre: 'Recetas', descripcion: '', instrucciones: 'nuevas', activo: true, creado: 1, actualizado: 2 }]);
  });
  await a.evaluate(async () => { await (await import('/js/plugins.js')).alternar('mio-1', false); });
  const guardado = await a.evaluate(async () => (await (await import('/js/almacen.js')).almacenDeLaApp()).plugins.listar());
  assert.deepEqual(guardado.map((p) => [p.instrucciones, p.activo]), [['nuevas', false]]);
}));

test('plugins sin canal: un interruptor no pisa lo editado ni revive uno borrado', () => conPestanas(async ({ abrir }) => {
  const a = await abrir();
  const poner = (p, instrucciones, actualizado) => p.evaluate(async ([i, cuando]) => (await (await import('/js/almacen.js')).almacenDeLaApp()).plugins.guardar({
    id: 'mio-1', origen: 'propio', nombre: 'Recetas', descripcion: '', instrucciones: i, instalado: true, activo: false, creado: 1, actualizado: cuando,
  }), [instrucciones, actualizado]);
  const listar = (p) => p.evaluate(async () => (await (await import('/js/almacen.js')).almacenDeLaApp()).plugins.listar());
  await poner(a, 'viejas', 1);
  const b = await abrir();
  await poner(a, 'nuevas', 2);
  await b.evaluate(async () => { await (await import('/js/plugins.js')).alternar('mio-1', true); });
  assert.deepEqual((await listar(b)).map((p) => [p.instrucciones, p.activo]), [['nuevas', true]]);
  await a.evaluate(async () => (await (await import('/js/almacen.js')).almacenDeLaApp()).plugins.borrar('mio-1'));
  await b.evaluate(async () => { await (await import('/js/plugins.js')).alternar('mio-1', false); });
  assert.deepEqual(await listar(b), []);
}, { canal: false }));

test('claves: guardarlas o borrarlas en una cambia la otra, y ninguna viaja por el canal', () => conPestanas(async ({ abrir }) => {
  const a = await abrir();
  const b = await abrir();
  await b.evaluate(() => { window.oido = []; new BroadcastChannel('quantum').onmessage = (ev) => window.oido.push(JSON.stringify(ev.data)); });
  await a.keyboard.press('Control+,');
  await a.getByRole('tab', { name: 'Modelos y claves' }).click();
  await a.locator('.prov[data-proveedor="openai"] [data-accion="abrir"]').click();
  await a.locator('.prov[data-proveedor="openai"] input').fill('sk-secreta-123');
  await a.keyboard.press('Enter');
  await a.getByText('Guardada · la clave es válida, con 1 modelo').waitFor();
  await a.keyboard.press('Escape');
  await b.locator('#modelo').click();
  await b.getByRole('menuitemradio', { name: /GPT X/ }).waitFor();
  await b.keyboard.press('Escape');
  await preguntar(a, 'algo privado');
  await b.locator('#lista .chat').first().waitFor();
  const oido = await b.evaluate(() => window.oido.join('\n'));
  assert.match(oido, /"que":"chats"/);
  assert.doesNotMatch(oido, /secreta|privado/);
}));

test('proyectos: dos cambios distintos quedan los dos, uno borrado no vuelve y dos instrucciones distintas se juntan', () => conPestanas(async ({ abrir }) => {
  const a = await abrir();
  const proyectos = (p) => p.evaluate(async () => (await (await import('/js/almacen.js')).almacenDeLaApp()).proyectos.listar());
  await a.evaluate(async () => (await (await import('/js/almacen.js')).almacenDeLaApp()).proyectos.guardar({ id: 'p', nombre: 'Cocina', instrucciones: 'base', creado: 1, actualizado: 1 }));
  await a.goto(`${servidor.url}/#/proyecto/p`);
  const b = await abrir('#/proyecto/p');
  await b.getByRole('button', { name: 'Editar instrucciones' }).click();
  await b.locator('.instr-edit').fill('las de B');
  await a.getByRole('button', { name: 'Editar instrucciones' }).click();
  await a.locator('.instr-edit').fill('las de A');
  await a.getByRole('button', { name: 'Guardar', exact: true }).click();
  await hasta(() => proyectos(a), (p) => p[0].instrucciones === 'las de A');
  await b.getByRole('button', { name: 'Guardar', exact: true }).click();
  await b.waitForFunction(() => document.querySelector('.instr-edit')?.value === 'las de A\n\nlas de B');
  assert.equal((await proyectos(b))[0].instrucciones, 'las de A');
  await b.getByRole('button', { name: 'Guardar', exact: true }).click();
  await hasta(() => proyectos(a), (p) => p[0].instrucciones === 'las de A\n\nlas de B' && p[0].nombre === 'Cocina');
  // Borrado en A mientras en B se le cambia el nombre.
  await opcion(b, b.getByRole('button', { name: 'Opciones del proyecto' }), 'Cambiar nombre');
  await b.locator('.renombrar-proyecto').fill('Nuevo');
  await a.evaluate(async () => (await (await import('/js/almacen.js')).almacenDeLaApp()).proyectos.borrar('p'));
  await b.locator('.renombrar-proyecto').press('Enter');
  await b.waitForFunction(() => location.hash === '#/proyectos');
  assert.deepEqual(await proyectos(b), []);
}));

// ---- unir.js ----

const unir = () => import(pathToFileURL(path.join(__dirname, '..', '..', 'public', 'js', 'unir.js')).href);
const msj = (id, texto = id) => ({ id, rol: id.startsWith('r') ? 'asistente' : 'usuario', texto });
const chatDe = (mensajes, mas = {}) => ({ id: 'c', titulo: 't', actualizado: 1, creado: 1, mensajes, ...mas });
const ids = (chat) => chat.mensajes.map((m) => m.id);
const todosLosIds = (lista) => lista.flatMap((m) => [m.id, ...(m.versiones ?? []).flatMap((v) => todosLosIds(v.siguientes ?? []))]);

test('unir: cada campo del chat lo decide quien lo cambió, y un mensaje borrado no vuelve', async () => {
  const { unirChats } = await unir();
  const base = chatDe([msj('u1'), msj('r1'), msj('u2')]);
  const mio = chatDe([msj('u1'), msj('r1'), msj('u2'), msj('u3')], { titulo: 'mío' });
  const suyo = chatDe([msj('u1'), msj('u2')], { fijado: true, actualizado: 5 });
  const r = unirChats(base, mio, suyo);
  assert.deepEqual(ids(r), ['u1', 'u2', 'u3']);
  assert.deepEqual([r.titulo, r.fijado, r.actualizado], ['mío', true, 5]);
  // Borrado en una pero cambiado en la otra: queda.
  const cambiado = chatDe([msj('u1'), { ...msj('r1'), texto: 'más largo' }, msj('u2')]);
  assert.deepEqual(ids(unirChats(base, cambiado, suyo)), ['u1', 'r1', 'u2']);
});

test('unir: la misma respuesta reintentada en las dos queda como dos versiones; si una es el comienzo de la otra, la larga', async () => {
  const { unirChats } = await unir();
  const base = chatDe([msj('u1'), { ...msj('r1'), texto: '', error: { tipo: 'red' } }]);
  const con = (texto) => chatDe([msj('u1'), msj('r1', texto)]);
  const r = unirChats(base, con('la mía'), con('la suya')).mensajes[1];
  assert.deepEqual(r.versiones.map((v) => v.texto), ['la suya', 'la mía']);
  assert.equal(r.texto, 'la mía'); // sigue a la vista lo que veía
  const larga = unirChats(base, con('hola'), con('hola, qué tal')).mensajes[1];
  assert.deepEqual([larga.texto, larga.versiones, larga.error], ['hola, qué tal', undefined, undefined]);
});

test('unir: un mensaje que está llegando sigue a la vista aunque la otra haya cambiado de rama', async () => {
  const { unirChats } = await unir();
  const base = chatDe([msj('u1'), msj('r1'), msj('u2'), { ...msj('r2'), texto: '', cortado: true }]);
  const suyo = chatDe([{ ...msj('u1', 'editado'), version: 1, versiones: [{ texto: 'u1', siguientes: [msj('r1'), msj('u2'), { ...msj('r2'), texto: '', cortado: true }] }, { texto: 'editado' }] }, msj('r9')]);
  const r = unirChats(base, structuredClone(base), suyo, { fijos: ['r2'] });
  assert.deepEqual(ids(r), ['u1', 'r1', 'u2', 'r2']);
  assert.deepEqual(r.mensajes[0].versiones[1].siguientes.map((m) => m.id), ['r9']);
  assert.deepEqual(ids(unirChats(base, structuredClone(base), suyo)), ['u1', 'r9']);
});

test('unir al azar: mil historias de dos pestañas y ningún mensaje escrito se pierde ni se repite', async () => {
  const { unirChats } = await unir();
  let semilla = 7;
  const azar = (n) => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla % n; };
  let n = 0;
  const versionDe = ({ id, rol, versiones, version, ...v }) => v;
  // Las mismas operaciones que hace chat.js sobre la lista de mensajes.
  const operar = (chat, borrados, escritos) => {
    const lista = chat.mensajes;
    const i = lista.length ? azar(lista.length) : 0;
    const m = lista[i];
    const que = lista.length ? azar(5) : 0;
    if (que <= 1) {
      for (const id of [`u${++n}`, `r${n}`]) { lista.push(msj(id)); escritos.add(id); }
    } else if (que === 2) {
      m.versiones ??= [versionDe(m)];
      m.version ??= 0;
      m.versiones[m.version] = { ...versionDe(m), siguientes: lista.slice(i + 1) };
      m.version = m.versiones.length;
      m.texto = `v${++n}`;
      escritos.add(m.texto);
      m.versiones.push(versionDe(m));
      lista.length = i + 1;
    } else if (que === 3 && m.versiones?.length > 1) {
      const destino = azar(m.versiones.length);
      if (destino === m.version) return;
      m.versiones[m.version] = { ...versionDe(m), siguientes: lista.slice(i + 1) };
      const { siguientes = [], ...v } = m.versiones[destino];
      Object.assign(m, v, { version: destino });
      lista.splice(i + 1, Infinity, ...siguientes);
      m.versiones[destino] = versionDe(m);
    } else if (que === 4) {
      for (const id of todosLosIds([m])) borrados.add(id);
      for (const v of m.versiones ?? [m]) borrados.add(v.texto);
      JSON.stringify(m, (k, v) => { if (k === 'texto') borrados.add(v); return v; });
      lista.splice(i, 1);
    }
  };
  for (let caso = 0; caso < 1000; caso++) {
    const borrados = new Set();
    const escritos = new Set();
    let guardado = chatDe([]);
    const copias = [{ base: guardado, mem: structuredClone(guardado) }, { base: guardado, mem: structuredClone(guardado) }];
    for (let paso = 0; paso < 14; paso++) {
      const p = copias[azar(2)];
      for (let k = azar(3); k >= 0; k--) operar(p.mem, borrados, escritos);
      if (azar(3) === 0) continue; // a veces se junta más de un cambio antes de guardar
      guardado = p.base === guardado ? structuredClone(p.mem) : unirChats(p.base, structuredClone(p.mem), guardado);
      Object.assign(p, { base: guardado, mem: structuredClone(guardado) });
    }
    for (const p of copias) {
      guardado = p.base === guardado ? structuredClone(p.mem) : unirChats(p.base, structuredClone(p.mem), guardado);
      p.base = guardado;
      p.mem = structuredClone(guardado);
    }
    const final = JSON.stringify(guardado);
    for (const x of escritos) if (!borrados.has(x)) assert.ok(final.includes(`"${x}"`), `caso ${caso}: se perdió ${x}`);
    const todos = todosLosIds(guardado.mensajes);
    assert.equal(new Set(todos).size, todos.length, `caso ${caso}: ids repetidos`);
  }
});
