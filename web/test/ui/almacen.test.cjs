'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { iniciarServidor } = require('./servidor.cjs');

let servidor;
let navegador;

before(async () => {
  servidor = await iniciarServidor();
  navegador = await chromium.launch();
});

after(async () => {
  await navegador?.close();
  await servidor?.cerrar();
});

// Cada prueba usa un contexto nuevo: IndexedDB empieza vacío.
async function enPagina(fn, { sinIndexedDB = false } = {}) {
  const contexto = await navegador.newContext();
  try {
    const pagina = await contexto.newPage();
    if (sinIndexedDB) await pagina.addInitScript(() => { delete window.indexedDB; });
    await pagina.goto(servidor.url + '/__prueba');
    return await pagina.evaluate(fn);
  } finally {
    await contexto.close();
  }
}

const chat = (id, extra = {}) => ({
  id, proyectoId: null, titulo: 'Sin título', fijado: false,
  mensajes: [], creado: 1, actualizado: 1, ...extra,
});

test('guarda y lista un chat', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    await a.chats.guardar({ id: 'c1', proyectoId: null, titulo: 'Hola', fijado: false, modelo: 'auto',
      mensajes: [{ id: 'm1', rol: 'user', texto: 'hola', fecha: 1 }], creado: 1, actualizado: 1 });
    return { persistente: a.persistente, lista: await a.chats.listar() };
  });
  assert.equal(r.persistente, true);
  assert.equal(r.lista.length, 1);
  assert.equal(r.lista[0].titulo, 'Hola');
  assert.equal(r.lista[0].modelo, 'auto');
  assert.equal(r.lista[0].mensajes[0].texto, 'hola');
});

test('buscar encuentra por título y por texto de mensajes, sin acentos ni mayúsculas', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const base = { proyectoId: null, fijado: false, creado: 1, actualizado: 1 };
    await a.chats.guardar({ ...base, id: 'a', titulo: 'Reunión de Planificación', mensajes: [] });
    await a.chats.guardar({ ...base, id: 'b', titulo: 'Otro', mensajes: [{ id: 'm', rol: 'user', texto: 'Quiero una canción', fecha: 1 }] });
    await a.chats.guardar({ ...base, id: 'c', titulo: 'Nada', mensajes: [] });
    const ids = async (buscar) => (await a.chats.listar({ buscar })).map((x) => x.id).sort();
    return { titulo: await ids('reunion'), texto: await ids('CANCION'), ninguno: await ids('zzz') };
  });
  assert.deepEqual(r.titulo, ['a']);
  assert.deepEqual(r.texto, ['b']);
  assert.deepEqual(r.ninguno, []);
});

test('listar filtra por proyecto: undefined todos, null sin proyecto, string ese proyecto', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const base = { fijado: false, titulo: 't', mensajes: [], creado: 1, actualizado: 1 };
    await a.chats.guardar({ ...base, id: 'x', proyectoId: null });
    await a.chats.guardar({ ...base, id: 'y', proyectoId: 'p1' });
    await a.chats.guardar({ ...base, id: 'z', proyectoId: 'p2' });
    const ids = async (o) => (await a.chats.listar(o)).map((c) => c.id).sort();
    return { todos: await ids({}), sin: await ids({ proyectoId: null }), p1: await ids({ proyectoId: 'p1' }) };
  });
  assert.deepEqual(r.todos, ['x', 'y', 'z']);
  assert.deepEqual(r.sin, ['x']);
  assert.deepEqual(r.p1, ['y']);
});

test('ordena fijados primero y luego por actualizado descendente', async () => {
  const ids = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const base = { proyectoId: null, titulo: 't', mensajes: [], creado: 1 };
    await a.chats.guardar({ ...base, id: 'viejo', fijado: false, actualizado: 1 });
    await a.chats.guardar({ ...base, id: 'nuevo', fijado: false, actualizado: 9 });
    await a.chats.guardar({ ...base, id: 'fijo', fijado: true, actualizado: 0 });
    return (await a.chats.listar()).map((c) => c.id);
  });
  assert.deepEqual(ids, ['fijo', 'nuevo', 'viejo']);
});

test('listar devuelve copias, no referencias vivas', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    await a.chats.guardar({ id: 'c', proyectoId: null, titulo: 'Original', fijado: false, mensajes: [], creado: 1, actualizado: 1 });
    (await a.chats.listar())[0].titulo = 'Mutado';
    return (await a.chats.listar())[0].titulo;
  });
  assert.equal(r, 'Original');
});

test('borrar un proyecto deja sus chats sin proyecto', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    await a.proyectos.guardar({ id: 'p', nombre: 'P', instrucciones: '', creado: 1, actualizado: 1 });
    await a.chats.guardar({ id: 'c', proyectoId: 'p', titulo: 't', fijado: false, mensajes: [], creado: 1, actualizado: 1 });
    await a.proyectos.borrar('p');
    return { proyectos: await a.proyectos.listar(), chats: await a.chats.listar() };
  });
  assert.equal(r.proyectos.length, 0);
  assert.equal(r.chats.length, 1);
  assert.equal(r.chats[0].proyectoId, null);
});

test('borrar un chat lo elimina', async () => {
  const n = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    await a.chats.guardar({ id: 'c', proyectoId: null, titulo: 't', fijado: false, mensajes: [], creado: 1, actualizado: 1 });
    await a.chats.borrar('c');
    return (await a.chats.listar()).length;
  });
  assert.equal(n, 0);
});

test('exportar e importar devuelve lo mismo', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    await a.proyectos.guardar({ id: 'p', nombre: 'P', instrucciones: 'sé breve', creado: 1, actualizado: 2 });
    await a.chats.guardar({ id: 'c', proyectoId: 'p', titulo: 'T', fijado: true, modelo: 'auto',
      mensajes: [{ id: 'm', rol: 'assistant', texto: 'ok', modelo: 'x', fecha: 3 }], creado: 1, actualizado: 2 });
    const blob = await a.exportar();
    const antes = { proyectos: await a.proyectos.listar(), chats: await a.chats.listar() };
    await a.chats.borrar('c');
    await a.proyectos.borrar('p');
    const contados = await a.importar(blob);
    const despues = { proyectos: await a.proyectos.listar(), chats: await a.chats.listar() };
    const json = JSON.parse(await blob.text());
    return { tipo: blob.type, version: json.version, contados, antes, despues };
  });
  assert.equal(r.tipo, 'application/json');
  assert.equal(r.version, 1);
  assert.deepEqual(r.contados, { proyectos: 1, chats: 1 });
  assert.deepEqual(r.despues, r.antes);
});

test('importar no pisa ids existentes', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const base = { proyectoId: null, fijado: false, mensajes: [], creado: 1, actualizado: 1 };
    await a.chats.guardar({ ...base, id: 'c', titulo: 'Local' });
    const archivo = new Blob([JSON.stringify({ version: 1, proyectos: [],
      chats: [{ ...base, id: 'c', titulo: 'Importado' }, { ...base, id: 'd', titulo: 'Nuevo' }] })]);
    const contados = await a.importar(archivo);
    const titulos = Object.fromEntries((await a.chats.listar()).map((c) => [c.id, c.titulo]));
    return { contados, titulos };
  });
  assert.deepEqual(r.contados, { proyectos: 0, chats: 1 });
  assert.deepEqual(r.titulos, { c: 'Local', d: 'Nuevo' });
});

test('importar rechaza JSON inválido y versiones distintas de 1', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const intentar = async (texto) => {
      try { await a.importar(new Blob([texto])); return null; } catch (e) { return { esError: e instanceof Error, mensaje: e.message }; }
    };
    return { roto: await intentar('{no es json'), version: await intentar(JSON.stringify({ version: 2, proyectos: [], chats: [] })) };
  });
  for (const k of ['roto', 'version']) {
    assert.ok(r[k], k);
    assert.equal(r[k].esError, true);
    assert.match(r[k].mensaje, /[a-záéíóúñ]/i);
  }
});

test('sin IndexedDB funciona en memoria y persistente es false', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    await a.proyectos.guardar({ id: 'p', nombre: 'P', instrucciones: '', creado: 1, actualizado: 1 });
    await a.chats.guardar({ id: 'c', proyectoId: 'p', titulo: 'Memoria', fijado: false, mensajes: [], creado: 1, actualizado: 1 });
    const lista = await a.chats.listar({ buscar: 'memoria' });
    await a.proyectos.borrar('p');
    const tras = await a.chats.listar({ proyectoId: null });
    const blob = await a.exportar();
    return { persistente: a.persistente, hayIdb: typeof indexedDB !== 'undefined', lista: lista.length, tras: tras.length, tipo: blob.type };
  }, { sinIndexedDB: true });
  assert.equal(r.hayIdb, false);
  assert.equal(r.persistente, false);
  assert.equal(r.lista, 1);
  assert.equal(r.tras, 1);
  assert.equal(r.tipo, 'application/json');
});
