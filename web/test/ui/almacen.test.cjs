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
async function enPagina(fn, { sinIndexedDB = false, arg } = {}) {
  const contexto = await navegador.newContext();
  try {
    const pagina = await contexto.newPage();
    if (sinIndexedDB) await pagina.addInitScript(() => { delete window.indexedDB; });
    await pagina.goto(servidor.url + '/__prueba');
    return await pagina.evaluate(fn, arg);
  } finally {
    await contexto.close();
  }
}

const chat = (id, extra = {}) => ({
  id, proyectoId: null, titulo: 'Sin título', fijado: false,
  mensajes: [], creado: 1, actualizado: 1, ...extra,
});

// Los conteos de importar sin los de plugins (que tienen sus propias pruebas, al final).
const sinPlugins = ({ plugins, repetidos: { plugins: r, ...repetidos }, duplicados: { plugins: d, ...duplicados }, ...resto }) => {
  assert.deepEqual([plugins, r, d], [0, 0, 0]);
  return { ...resto, repetidos, duplicados };
};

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
      mensajes: [{ id: 'm', rol: 'asistente', texto: 'ok', modelo: 'x', fecha: 3 }], creado: 1, actualizado: 2 });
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
  assert.deepEqual(sinPlugins(r.contados), { proyectos: 1, chats: 1, repetidos: { proyectos: 0, chats: 0 }, duplicados: { proyectos: 0, chats: 0 } });
  // Lo importado es un guardado nuevo: cambia su rev y nada más.
  assert.notEqual(r.despues.chats[0].rev, r.antes.chats[0].rev);
  for (const x of [r.antes, r.despues]) delete x.chats[0].rev;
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
  assert.deepEqual(sinPlugins(r.contados), { proyectos: 0, chats: 1, repetidos: { proyectos: 0, chats: 1 }, duplicados: { proyectos: 0, chats: 0 } });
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

// ---- Versiones por mensaje, archivado y anclado (Tarea 13) ----

// Un chat con ramas: el mensaje del usuario tiene dos versiones; la primera guarda su continuación.
const conRamas = () => ({
  id: 'r', proyectoId: null, titulo: 'Con ramas', fijado: false, modelo: 'groq:openai/gpt-oss-20b',
  anclado: 'a2', creado: 1, actualizado: 2,
  artefactos: [{ id: 'a2-0', mensajeId: 'a2', nombre: 'app.py', lenguaje: 'python', codigo: 'print(1)', lineas: 1 }],
  mensajes: [
    {
      id: 'u1', rol: 'usuario', texto: 'pregunta nueva', fecha: 3, version: 1,
      versiones: [
        { texto: 'pregunta vieja', fecha: 1, siguientes: [{ id: 'a1', rol: 'asistente', texto: 'respuesta con zanahoria', fecha: 2 }] },
        { texto: 'pregunta nueva', fecha: 3 },
      ],
    },
    { id: 'a2', rol: 'asistente', texto: 'otra respuesta', modelo: 'x', motivo: 'm', intencion: 'charla', fecha: 4, archivado: true },
  ],
});

test('guarda versiones por mensaje, archivado y anclado tal cual, y obtener los devuelve', async () => {
  const r = await enPagina(async (chat) => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    await a.chats.guardar(chat);
    return { obtenido: await a.chats.obtener('r'), listado: (await a.chats.listar())[0], falta: await a.chats.obtener('no-existe') };
  }, { arg: conRamas() });
  // Al leer se completan los campos de la barra (Tarea 14) que este chat no tenía.
  const esperado = { ...conRamas(), noLeido: false, archivado: false, rev: r.obtenido.rev };
  assert.ok(Number.isSafeInteger(r.obtenido.rev));
  assert.deepEqual(r.obtenido, esperado);
  assert.deepEqual(r.listado, esperado);
  assert.equal(r.falta, null);
});

test('un chat guardado sin los campos nuevos se lee con modelo auto, sin anclado y sin artefactos', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const viejo = { id: 'v', proyectoId: null, titulo: 'Viejo', fijado: false, creado: 1, actualizado: 1,
      mensajes: [{ id: 'm', rol: 'usuario', texto: 'hola', fecha: 1 }] };
    await a.chats.guardar(viejo);
    return { obtenido: await a.chats.obtener('v'), listado: (await a.chats.listar())[0] };
  });
  for (const c of [r.obtenido, r.listado]) {
    assert.equal(c.modelo, 'auto');
    assert.equal(c.anclado, null);
    assert.deepEqual(c.artefactos, []);
    assert.deepEqual(c.mensajes, [{ id: 'm', rol: 'usuario', texto: 'hola', fecha: 1 }]);
  }
});

test('buscar encuentra el texto de una versión anterior y de su continuación', async () => {
  const r = await enPagina(async (chat) => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    await a.chats.guardar(chat);
    const ids = async (buscar) => (await a.chats.listar({ buscar })).map((c) => c.id);
    return { vieja: await ids('pregunta vieja'), siguiente: await ids('ZANAHORIA'), nada: await ids('berenjena') };
  }, { arg: conRamas() });
  assert.deepEqual(r.vieja, ['r']);
  assert.deepEqual(r.siguiente, ['r']);
  assert.deepEqual(r.nada, []);
});

test('sin IndexedDB, obtener y las versiones también andan en memoria', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    await a.chats.guardar({ id: 'r', titulo: 't', mensajes: [{ id: 'u', rol: 'usuario', texto: 'b', version: 1,
      versiones: [{ texto: 'a' }, { texto: 'b' }] }], creado: 1, actualizado: 1 });
    const c = await a.chats.obtener('r');
    c.mensajes[0].texto = 'mutado';
    return { persistente: a.persistente, c: await a.chats.obtener('r'), buscar: (await a.chats.listar({ buscar: 'a' })).length };
  }, { sinIndexedDB: true });
  assert.equal(r.persistente, false);
  assert.equal(r.c.mensajes[0].texto, 'b');
  assert.equal(r.c.mensajes[0].versiones.length, 2);
  assert.equal(r.c.modelo, 'auto');
  assert.equal(r.buscar, 1);
});

// ---- Barra lateral: no leído, fijado y archivado por chat; importar con validación (Tarea 14) ----

test('un chat se lee con noLeido, fijado y archivado en false si no los tenía', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    await a.chats.guardar({ id: 'v', proyectoId: null, titulo: 'Viejo', mensajes: [], creado: 1, actualizado: 1 });
    await a.chats.guardar({ id: 'n', proyectoId: null, titulo: 'Nuevo', fijado: true, noLeido: true, archivado: true,
      mensajes: [], creado: 1, actualizado: 1 });
    return { viejo: await a.chats.obtener('v'), nuevo: (await a.chats.listar()).find((c) => c.id === 'n') };
  });
  assert.equal(r.viejo.noLeido, false);
  assert.equal(r.viejo.fijado, false);
  assert.equal(r.viejo.archivado, false);
  assert.equal(r.nuevo.noLeido, true);
  assert.equal(r.nuevo.fijado, true);
  assert.equal(r.nuevo.archivado, true);
});

test('listar con archivados false los deja afuera y con true trae solo esos', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const base = { proyectoId: null, titulo: 't', mensajes: [], creado: 1, actualizado: 1 };
    await a.chats.guardar({ ...base, id: 'vivo' });
    await a.chats.guardar({ ...base, id: 'guardado', archivado: true });
    const ids = async (o) => (await a.chats.listar(o)).map((c) => c.id).sort();
    return { todos: await ids({}), sin: await ids({ archivados: false }), solo: await ids({ archivados: true }) };
  });
  assert.deepEqual(r.todos, ['guardado', 'vivo']);
  assert.deepEqual(r.sin, ['vivo']);
  assert.deepEqual(r.solo, ['guardado']);
});

test('importar rechaza un archivo demasiado grande sin leerlo', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen, MAX_BYTES_IMPORTAR } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    try {
      await a.importar(new Blob([new Uint8Array(MAX_BYTES_IMPORTAR + 1)]));
      return null;
    } catch (e) {
      return { mensaje: e.message, chats: (await a.chats.listar()).length };
    }
  });
  assert.ok(r, 'tenía que fallar');
  assert.match(r.mensaje, /grande/);
  assert.equal(r.chats, 0);
});

test('importar rechaza proyectos, chats o mensajes con un formato inesperado y no guarda nada', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const chat = { id: 'c', proyectoId: null, titulo: 'T', mensajes: [{ id: 'm', rol: 'usuario', texto: 'hola' }], creado: 1, actualizado: 1 };
    const malos = {
      idNumero: { chats: [{ ...chat, id: 5 }] },
      tituloObjeto: { chats: [{ ...chat, titulo: { a: 1 } }] },
      mensajesNoLista: { chats: [{ ...chat, mensajes: 'hola' }] },
      mensajeSinTexto: { chats: [{ ...chat, mensajes: [{ id: 'm', rol: 'usuario' }] }] },
      modeloNumero: { chats: [{ ...chat, mensajes: [{ id: 'm', rol: 'asistente', texto: 'x', modelo: 3 }] }] },
      versionRota: { chats: [{ ...chat, mensajes: [{ id: 'm', rol: 'usuario', texto: 'x', versiones: [{ texto: 1 }] }] }] },
      fijadoTexto: { chats: [{ ...chat, fijado: 'sí' }] },
      artefactoRoto: { chats: [{ ...chat, artefactos: [{ id: 'a', nombre: 'x.py', codigo: 7 }] }] },
      proyectoSinNombre: { proyectos: [{ id: 'p', instrucciones: '' }] },
      listaNoLista: { chats: { c: chat } },
      bueno: { chats: [chat] }, // el control: este sí entra
    };
    const salida = {};
    for (const [k, datos] of Object.entries(malos)) {
      if (k === 'bueno') continue;
      try {
        await a.importar(new Blob([JSON.stringify({ version: 1, proyectos: [], chats: [], ...datos })]));
        salida[k] = 'entró';
      } catch (e) {
        salida[k] = e.message;
      }
    }
    const antes = (await a.chats.listar()).length;
    const bueno = await a.importar(new Blob([JSON.stringify({ version: 1, proyectos: [], ...malos.bueno })]));
    return { salida, antes, bueno };
  });
  for (const [k, v] of Object.entries(r.salida)) assert.match(v, /formato/, k);
  assert.equal(r.antes, 0);
  assert.equal(r.bueno.chats, 1);
});

test('importar cuenta los repetidos sin pisarlos y un chat de un proyecto que no existe queda sin proyecto', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const base = { fijado: false, mensajes: [], creado: 1, actualizado: 1 };
    await a.proyectos.guardar({ id: 'p', nombre: 'Local', instrucciones: 'mías', creado: 1, actualizado: 1 });
    await a.chats.guardar({ ...base, id: 'c', proyectoId: 'p', titulo: 'Local' });
    const archivo = new Blob([JSON.stringify({
      version: 1,
      proyectos: [{ id: 'p', nombre: 'Importado', instrucciones: 'otras', creado: 1, actualizado: 9 }],
      chats: [
        { ...base, id: 'c', proyectoId: null, titulo: 'Importado' },
        { ...base, id: 'd', proyectoId: 'fantasma', titulo: 'Huérfano' },
        { ...base, id: 'e', proyectoId: 'p', titulo: 'Del proyecto' },
      ],
    })]);
    const contados = await a.importar(archivo);
    const chats = Object.fromEntries((await a.chats.listar()).map((c) => [c.id, c]));
    return { contados, proyecto: (await a.proyectos.listar())[0], chats };
  });
  assert.deepEqual(sinPlugins(r.contados), { proyectos: 0, chats: 2, repetidos: { proyectos: 1, chats: 1 }, duplicados: { proyectos: 0, chats: 0 } });
  assert.equal(r.proyecto.nombre, 'Local');
  assert.equal(r.proyecto.instrucciones, 'mías');
  assert.equal(r.chats.c.titulo, 'Local');
  assert.equal(r.chats.c.proyectoId, 'p');
  assert.equal(r.chats.d.proyectoId, null);
  assert.equal(r.chats.e.proyectoId, 'p');
});

// ---- Revisión de la Tarea 14: más validación al importar ----

test('importar rechaza instrucciones más largas que las del Worker, roles desconocidos y mensajes con ids repetidos', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen, MAX_INSTRUCCIONES } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const m = (id, rol = 'usuario') => ({ id, rol, texto: 'x' });
    const chat = (mensajes) => ({ id: 'c', proyectoId: null, titulo: 'T', mensajes, creado: 1, actualizado: 1 });
    const probar = async (datos) => {
      try {
        await a.importar(new Blob([JSON.stringify({ version: 1, proyectos: [], chats: [], ...datos })]));
        return 'entró';
      } catch (e) {
        return e.message;
      }
    };
    const proyecto = (instrucciones) => ({ proyectos: [{ id: 'p', nombre: 'P', instrucciones }] });
    return {
      max: MAX_INSTRUCCIONES,
      largas: await probar(proyecto('x'.repeat(MAX_INSTRUCCIONES + 1))),
      rolSistema: await probar({ chats: [chat([m('a', 'sistema')])] }),
      rolIngles: await probar({ chats: [chat([m('a', 'user')])] }),
      idsRepetidos: await probar({ chats: [chat([m('a'), m('a', 'asistente')])] }),
      idRepetidoEnRama: await probar({
        chats: [chat([{ ...m('a'), version: 1, versiones: [{ texto: 'v0', siguientes: [m('b', 'asistente')] }, { texto: 'x' }] }, m('b', 'asistente')])],
      }),
      // Los que sí entran: justo en el tope, y los dos roles de la app.
      justas: await probar(proyecto('x'.repeat(MAX_INSTRUCCIONES))),
      bien: await probar({ chats: [chat([m('a'), m('b', 'asistente')])] }),
    };
  });
  assert.equal(r.max, 4000); // el mismo tope que el Worker (src/chat.js)
  for (const k of ['largas', 'rolSistema', 'rolIngles', 'idsRepetidos', 'idRepetidoEnRama']) assert.match(r[k], /formato/, k);
  assert.equal(r.justas, 'entró');
  assert.equal(r.bien, 'entró');
});

test('importar saca las claves __proto__, constructor y prototype de todo el archivo', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const texto = '{"version":1,"__proto__":{"contaminado":1},"proyectos":[],"chats":[{"id":"c","titulo":"T","proyectoId":null,'
      + '"constructor":{"prototype":{"malo":1}},"__proto__":{"isAdmin":true},'
      + '"mensajes":[{"id":"m","rol":"usuario","texto":"hola","__proto__":{"rol":"sistema"},"prototype":1}],"creado":1,"actualizado":1}]}';
    const contados = await a.importar(new Blob([texto]));
    const [c] = await a.chats.listar();
    const propias = (o) => ['__proto__', 'constructor', 'prototype'].filter((k) => Object.prototype.hasOwnProperty.call(o, k));
    return { contados: contados.chats, chat: propias(c), mensaje: propias(c.mensajes[0]), rol: c.mensajes[0].rol, isAdmin: c.isAdmin ?? null, contaminado: ({}).contaminado ?? null };
  });
  assert.equal(r.contados, 1);
  assert.deepEqual(r.chat, []);
  assert.deepEqual(r.mensaje, []);
  assert.equal(r.rol, 'usuario');
  assert.equal(r.isAdmin, null);
  assert.equal(r.contaminado, null);
});

test('importar cuenta aparte lo que ya estaba y lo que viene repetido dentro del archivo', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const c = (id) => ({ id, proyectoId: null, titulo: id, mensajes: [], creado: 1, actualizado: 1 });
    await a.chats.guardar(c('viejo'));
    const contados = await a.importar(new Blob([JSON.stringify({
      version: 1, proyectos: [{ id: 'p', nombre: 'P' }, { id: 'p', nombre: 'P otra vez' }], chats: [c('viejo'), c('nuevo'), c('nuevo')],
    })]));
    return { contados, proyecto: (await a.proyectos.listar()).map((p) => p.nombre) };
  });
  assert.deepEqual(sinPlugins(r.contados), { proyectos: 1, chats: 1, repetidos: { proyectos: 0, chats: 1 }, duplicados: { proyectos: 1, chats: 1 } });
  assert.deepEqual(r.proyecto, ['P']);
});

// ---- Segunda revisión de la Tarea 14 ----

test('importar recorta a 200 los títulos y nombres más largos en lugar de rechazar el archivo, pero no los tipos raros', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const contados = await a.importar(new Blob([JSON.stringify({
      version: 1,
      proyectos: [{ id: 'p', nombre: 'n'.repeat(300) }],
      chats: [{ id: 'c', proyectoId: 'p', titulo: 't'.repeat(300), mensajes: [], creado: 1, actualizado: 1 }],
    })]));
    const [c] = await a.chats.listar();
    const [p] = await a.proyectos.listar();
    let tipo;
    try {
      await a.importar(new Blob([JSON.stringify({ version: 1, chats: [{ id: 'd', titulo: 300, mensajes: [] }] })]));
      tipo = 'entró';
    } catch (e) {
      tipo = e.message;
    }
    return { contados: [contados.chats, contados.proyectos], titulo: c.titulo, nombre: p.nombre, tipo };
  });
  assert.deepEqual(r.contados, [1, 1]);
  assert.equal(r.titulo.length, 200);
  assert.ok(r.titulo.startsWith('ttt'));
  assert.equal(r.nombre.length, 200);
  assert.match(r.tipo, /formato/);
});

test('un archivo anidado más hondo de lo que se puede leer dice que tiene un formato inesperado', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const hondo = '['.repeat(200000) + ']'.repeat(200000);
    try {
      await a.importar(new Blob([`{"version":1,"proyectos":[],"chats":${hondo}}`]));
      return 'entró';
    } catch (e) {
      return e.message;
    }
  });
  assert.match(r, /formato/);
});

test('acortar no parte un emoji a la mitad: corta antes del par y queda dentro del largo', async () => {
  const r = await enPagina(async () => {
    const { acortar } = await import('/js/almacen.js');
    const solo = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    // 😀 ocupa las posiciones 198 y 199: el corte a 199 caería en el medio.
    const conEmoji = acortar(`${'a'.repeat(198)}😀${'b'.repeat(60)}`);
    const justo = acortar(`${'a'.repeat(197)}😀${'b'.repeat(60)}`); // el emoji entra entero
    const corto = acortar('hola 😀');
    return {
      conEmoji: [conEmoji.length, solo.test(conEmoji), conEmoji.slice(-2)],
      justo: [justo.length, solo.test(justo), justo.slice(-3)],
      corto,
    };
  });
  assert.deepEqual(r.conEmoji, [199, false, 'a…']);
  assert.deepEqual(r.justo, [200, false, '😀…']);
  assert.equal(r.corto, 'hola 😀');
});

test('importar un título con un emoji en el corte lo recorta sin dejar medio emoji', async () => {
  const r = await enPagina(async () => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    await a.importar(new Blob([JSON.stringify({
      version: 1, chats: [{ id: 'e', titulo: `${'a'.repeat(198)}😀${'b'.repeat(60)}`, mensajes: [] }],
    })]));
    const [c] = await a.chats.listar();
    return /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(c.titulo);
  });
  assert.equal(r, false);
});

// ---- plugins (Tarea 16) ----

const plugin = (id, extra = {}) => ({
  id, origen: 'propio', nombre: 'Mío', descripcion: 'Cuando quiero', instrucciones: 'Hacé esto.', instalado: true, activo: false,
  creado: 1, actualizado: 1, ...extra,
});

test('pasar de la versión 1 a la 2 de la base conserva los chats y proyectos y suma los plugins', async () => {
  const r = await enPagina(async ({ p }) => {
    // La base como la dejó la app antes de los plugins.
    await new Promise((ok, mal) => {
      const pet = indexedDB.open('quantum', 1);
      pet.onupgradeneeded = () => {
        pet.result.createObjectStore('proyectos', { keyPath: 'id' });
        pet.result.createObjectStore('chats', { keyPath: 'id' }).createIndex('proyectoId', 'proyectoId');
      };
      pet.onerror = () => mal(pet.error);
      pet.onsuccess = () => {
        const tx = pet.result.transaction(['proyectos', 'chats'], 'readwrite');
        tx.objectStore('proyectos').put({ id: 'p', nombre: 'Viejo', instrucciones: 'corto', creado: 1, actualizado: 1 });
        tx.objectStore('chats').put({ id: 'c', proyectoId: 'p', titulo: 'Guardado antes', mensajes: [{ id: 'm', rol: 'usuario', texto: 'hola' }], creado: 1, actualizado: 1 });
        tx.oncomplete = () => { pet.result.close(); ok(); };
      };
    });
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const antes = { persistente: a.persistente, chats: await a.chats.listar({ proyectoId: 'p' }), proyectos: await a.proyectos.listar(), plugins: await a.plugins.listar() };
    await a.plugins.guardar(p);
    const otro = await abrirAlmacen(); // volver a abrirla no pierde nada
    return { ...antes, despues: await otro.plugins.listar(), chatsDespues: (await otro.chats.listar()).length };
  }, { arg: { p: plugin('mio-1') } });
  assert.equal(r.persistente, true);
  assert.deepEqual(r.chats.map((c) => [c.titulo, c.mensajes[0].texto]), [['Guardado antes', 'hola']]);
  assert.deepEqual(r.proyectos.map((p) => [p.nombre, p.instrucciones]), [['Viejo', 'corto']]);
  assert.deepEqual(r.plugins, []);
  assert.deepEqual(r.despues, [plugin('mio-1')]);
  assert.equal(r.chatsDespues, 1);
});

test('los plugins se guardan, se exportan, se importan apagados y borrar todo los saca; también en memoria', async () => {
  for (const sinIndexedDB of [false, true]) {
    const r = await enPagina(async ({ lista }) => {
      const { abrirAlmacen } = await import('/js/almacen.js');
      const a = await abrirAlmacen();
      for (const p of lista) await a.plugins.guardar(p);
      const copia = await a.exportar();
      await a.borrarTodo();
      const vacio = await a.plugins.listar();
      const contados = await a.importar(copia);
      const otraVez = await a.importar(copia);
      await a.plugins.borrar('mio-1');
      return { version: JSON.parse(await copia.text()).version, vacio, contados, otraVez, quedan: await a.plugins.listar() };
    }, { sinIndexedDB, arg: { lista: [
      plugin('mio-1'), plugin('gh-a-1', { origen: 'github', repo: 'ana/skills', ruta: 'a/SKILL.md', licencia: 'MIT', tipo: 'skill', activo: true }),
      { id: 'tutor', origen: 'quantum', instalado: false, activo: false },
    ] } });
    assert.equal(r.version, 1);
    assert.deepEqual(r.vacio, []);
    assert.equal(r.contados.plugins, 3);
    assert.equal(r.otraVez.plugins, 0);
    assert.equal(r.otraVez.repetidos.plugins, 3);
    const gh = r.quedan.find((p) => p.id === 'gh-a-1');
    assert.equal(gh.repo, 'ana/skills');
    assert.equal(gh.activo, false, 'un plugin importado nunca llega prendido');
    assert.deepEqual(r.quedan.find((p) => p.id === 'tutor'), { id: 'tutor', origen: 'quantum', instalado: false, activo: false });
  }
});

test('importar rechaza plugins con un formato inesperado y saca los campos que no conoce', async () => {
  const malos = [
    'x', [7], [plugin('')], [plugin('mio-a', { nombre: 7 })], [plugin('mio-a', { nombre: '  ' })], [plugin('mio-a', { nombre: 'n'.repeat(61) })],
    [plugin('mio-a', { instrucciones: 'x'.repeat(12001) })], [plugin('mio-a', { instrucciones: '' })], [plugin('mio-a', { origen: 'malo' })],
    [plugin('mio-a', { descripcion: 'x'.repeat(501) })], [plugin('mio-a', { instalado: 'si' })], [plugin('mio-a', { origen: 'github' })],
    [plugin('gh-a', { origen: 'github', repo: 'ana/skills/../../x' })], [plugin('gh-a', { origen: 'github', repo: 'javascript:alert(1)//x' })],
    [plugin('a b')], [plugin('mio-a', { ejemplos: 'x'.repeat(12001) })],
    // Un id que no es de Quantum no puede pasar por uno del paquete, ni uno propio por uno de GitHub.
    [plugin('tutor')], [plugin('gh-a')], [plugin('mio-a', { origen: 'github', repo: 'ana/skills' })],
    [plugin('mio-a', { nombre: '\u200b\u3164' })], [plugin('mio-a', { instrucciones: '\u200b\u{e0041}' })], Array.from({ length: 5001 }, (_, i) => plugin(`mio-${i}`)),
  ];
  const r = await enPagina(async ({ lista, bueno }) => {
    const { abrirAlmacen, ErrorDeImportacion } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    const salidas = [];
    for (const plugins of lista) {
      try {
        await a.importar(new Blob([JSON.stringify({ version: 1, proyectos: [{ id: 'p', nombre: 'P' }], chats: [], plugins })]));
        salidas.push('entró');
      } catch (e) { salidas.push(e instanceof ErrorDeImportacion ? 'rechazado' : String(e)); }
    }
    const nada = [await a.proyectos.listar(), await a.plugins.listar()];
    await a.importar(new Blob([JSON.stringify({ version: 1, plugins: [bueno] })]));
    return { salidas, nada, quedo: (await a.plugins.listar())[0] };
  }, { arg: { lista: malos, bueno: plugin('mio-b', { html: '<img>', tipo: 'raro', url: 'https://malo.com' }) } });
  assert.deepEqual(r.salidas, malos.map(() => 'rechazado'));
  assert.deepEqual(r.nada, [[], []]);
  assert.deepEqual(r.quedo, plugin('mio-b'));
});

test('lo invisible de un plugin importado se saca igual que al instalarlo', async () => {
  const oculto = '\u200b\u202e\u3164\u{e0041}\u{e0101}';
  const r = await enPagina(async ({ p }) => {
    const { abrirAlmacen } = await import('/js/almacen.js');
    const a = await abrirAlmacen();
    await a.importar(new Blob([JSON.stringify({ version: 1, plugins: [p] })]));
    return (await a.plugins.listar())[0];
  }, { arg: { p: plugin('mio-x', { nombre: `Uno${oculto}\ndos`, descripcion: `d${oculto}e`, instrucciones: `vis${oculto}ible`, ejemplos: `ej${oculto}emplo` }) } });
  assert.deepEqual([r.nombre, r.descripcion, r.instrucciones, r.ejemplos], ['Uno dos', 'd e', 'visible', 'ejemplo']);
});
