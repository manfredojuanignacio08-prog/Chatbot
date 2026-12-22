'use strict';
// Plugins: la tienda, el + con interruptores, los comandos con /, las pastillas, la sugerencia,
// agregar desde GitHub, crear, exportar e importar. /api se simula con page.route: nunca sale a internet.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { iniciarServidor } = require('./servidor.cjs'); // con la CSP de public/_headers
const { nuevoContexto } = require('./ayudas.cjs');

const GPT120 = 'groq:openai/gpt-oss-120b';
const CUPO = { mensaje: { usados: 3, limite: 40 } };
const REPO = 'https://github.com/ana/skills';

let servidor;
let navegador;
let CATALOGO;
let leerSkill;

before(async () => {
  const importar = (...p) => import(pathToFileURL(path.join(__dirname, '..', '..', ...p)).href);
  CATALOGO = (await importar('src', 'modelos.js')).catalogoPublico();
  ({ leerSkill } = await importar('public', 'js', 'skill.js'));
  servidor = await iniciarServidor();
  navegador = await chromium.launch();
});

after(async () => {
  await navegador?.close();
  await servidor?.cerrar();
});

const skillDe = (id) => leerSkill(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'plugins', id, 'SKILL.md'), 'utf8'));

const sse = (texto) => ({
  status: 200,
  headers: {
    'content-type': 'text/event-stream', 'x-quantum-modelo': GPT120, 'x-quantum-motivo': encodeURIComponent('porque usás un plugin'),
    'x-quantum-casa': '1', 'x-quantum-intencion': 'razonar',
  },
  body: `data: ${JSON.stringify({ choices: [{ delta: { content: texto } }] })}\n\ndata: [DONE]\n\n`,
});

const clavesDe = (h) => (h['x-quantum-claves'] ? Object.keys(JSON.parse(Buffer.from(h['x-quantum-claves'], 'base64').toString('utf8'))) : []);

// Los errores de consola tienen que ser cero, salvo los de la red que la prueba simula (permitidos).
async function abrirApp(fn, {
  ancho = 1280, alto = 860, tema, hash = '', antes, claves, reducido = true, respuesta = 'Dale.', permitidos = null, contexto: opciones = {}, aceptado = true,
} = {}) {
  const contexto = await nuevoContexto(navegador, {
    viewport: { width: ancho, height: alto }, deviceScaleFactor: 1, reducedMotion: reducido ? 'reduce' : 'no-preference',
    acceptDownloads: true, ...(tema ? { colorScheme: tema } : {}), ...opciones,
  }, { aceptado });
  try {
    const pagina = await contexto.newPage();
    pagina.setDefaultTimeout(8000);
    const errores = [];
    pagina.on('console', (m) => { if (m.type() === 'error' && !(permitidos && permitidos.test(m.text()))) errores.push(m.text()); });
    pagina.on('pageerror', (e) => errores.push(e.message));
    await pagina.route('**/api/modelos', (r) => r.fulfill({ json: CATALOGO }));
    await pagina.route('**/api/cupo', (r) => r.fulfill({ json: CUPO }));
    await pagina.route('**/api/modelos-propios**', (r) => r.fulfill({ json: { modelos: [] } }));
    pagina.pedidos = [];
    pagina.claves = []; // de quién eran las claves propias que llevó cada pedido
    await pagina.route('**/api/chat', async (r) => {
      pagina.pedidos.push(JSON.parse(r.request().postData()));
      pagina.claves.push(clavesDe(r.request().headers()));
      await r.fulfill(typeof respuesta === 'function' ? respuesta(pagina.pedidos.length - 1) : sse(respuesta));
    });
    if (claves) await pagina.addInitScript((c) => localStorage.setItem('quantum.claves', JSON.stringify(c)), claves);
    if (antes) await antes(pagina);
    await pagina.goto(`${servidor.url}/${hash}`);
    await listo(pagina);
    const salida = await fn(pagina, errores);
    assert.deepEqual(errores, [], 'sin errores en la consola (ni de CSP)');
    return salida;
  } finally {
    await contexto.close();
  }
}

const listo = (pagina) => pagina.waitForFunction(() => document.querySelectorAll('#ias .ia').length > 0
  && document.querySelector('#n-plugins')?.textContent);
const tarjeta = (pagina, nombre) => pagina.locator('.plug').filter({ has: pagina.getByRole('button', { name: nombre, exact: true }) });
const dialogo = (pagina) => pagina.locator('#dlg-plugin');
const aviso = (pagina, texto) => pagina.locator('#aviso').getByText(texto).waitFor();
const foco = (pagina) => pagina.evaluate(() => {
  const e = document.activeElement;
  return e.id || e.getAttribute('aria-label') || e.textContent.trim();
});
const activos = (pagina) => pagina.locator('#activos .pastilla .txt-p').allTextContents();
const sembrar = (pagina, plugins) => pagina.evaluate(async (lista) => {
  const { almacenDeLaApp } = await import('/js/almacen.js');
  for (const p of lista) await (await almacenDeLaApp()).plugins.guardar(p);
}, plugins);
const delPaquete = (...ids) => ids.map((id) => ({ id, origen: 'quantum', instalado: true, activo: true }));
const propio = (id, nombre, largo, extra = {}) => ({
  id, origen: 'propio', nombre, descripcion: '', instrucciones: id.at(-1).repeat(largo), instalado: true, activo: false, creado: 1, actualizado: 1, ...extra,
});
async function conPlugins(pagina, plugins) {
  await sembrar(pagina, plugins);
  await pagina.reload();
  await listo(pagina);
}
const abrirMas = async (pagina) => {
  await pagina.locator('#b-mas').click();
  await pagina.locator('#flota:popover-open').waitFor();
};
const interruptor = (pagina, nombre) => pagina.locator('#flota').getByRole('menuitemcheckbox', { name: new RegExp(`^${nombre}`) });

async function mandar(pagina, texto) {
  const n = pagina.pedidos.length;
  await pagina.locator('#texto').fill(texto);
  await pagina.locator('#texto').press('Enter');
  await pagina.waitForFunction(() => document.querySelector('#hilo .ia-msg') && !document.querySelector('#hilo [aria-busy="true"]')
    && document.querySelector('#mandar').getAttribute('aria-label') === 'Mandar');
  return pagina.pedidos[n];
}

const PLUGIN_GH = (extra = {}) => ({
  id: 'gh-poeta-abc', nombre: 'Poeta', descripcion: 'Escribe versos con rima cuando pedís un poema', instrucciones: '# Poeta\n\nEscribí en endecasílabos.',
  ruta: 'poeta/SKILL.md', tipo: 'skill', ...extra,
});
async function simularGitHub(pagina, respuesta) {
  const pedidos = [];
  await pagina.route('**/api/plugins/github', async (r) => {
    pedidos.push({ cuerpo: JSON.parse(r.request().postData()), encabezados: r.request().headers() });
    if (typeof respuesta === 'number') return r.fulfill({ status: respuesta, json: { error: respuesta === 429 ? 'cupo' : 'proveedor', mensaje: 'x' } });
    return r.fulfill({ json: respuesta });
  });
  return pedidos;
}
const VISTA = {
  repo: 'ana/skills', rama: 'main', licencia: 'MIT', masIgnorados: 0,
  plugins: [PLUGIN_GH(), PLUGIN_GH({ id: 'gh-otro-def', nombre: 'Otro', descripcion: 'Otra cosa', ruta: 'commands/otro.md', tipo: 'comando' })],
  ignorados: [{ ruta: 'poeta/correr.sh', motivo: 'script' }, { ruta: 'hooks/hooks.json', motivo: 'hook' }],
};

// ---- la tienda ----

test('el paquete aparece instalado y filtra por categoría', async () => {
  await abrirApp(async (pagina) => {
    assert.equal(await pagina.locator('#n-plugins').textContent(), '17');
    await pagina.locator('#barra [data-pagina="plugins"]').click();
    await pagina.locator('.plug').first().waitFor();
    assert.equal(await pagina.evaluate(() => location.hash), '#/plugins');
    assert.equal(await pagina.locator('#pagina h1').textContent(), 'Plugins');
    assert.equal(await pagina.locator('#barra [data-pagina="plugins"]').getAttribute('aria-current'), 'page');
    assert.equal(await pagina.locator('.plug').count(), 17);
    assert.equal(await pagina.locator('.plug .instalado').count(), 17);
    const filtros = pagina.locator('#pagina .filtros');
    assert.deepEqual(await filtros.getByRole('button').allTextContents(), [
      'Todos', 'Instalados', 'Estudio', 'Comprensión', 'Código', 'Diseño', 'Escritura', 'Datos', 'Trabajo', 'De GitHub', 'Míos']);
    for (const [nombre, n] of [['Estudio', 3], ['Código', 4], ['Datos', 1], ['Trabajo', 2], ['De GitHub', 0], ['Míos', 0], ['Instalados', 17]]) {
      await filtros.getByRole('button', { name: nombre, exact: true }).click();
      assert.equal(await pagina.locator('.plug').count(), n, nombre);
      assert.equal(await filtros.locator('[aria-pressed="true"]').textContent(), nombre);
    }
    // El buscador no distingue acentos y mira nombre y descripción.
    await pagina.getByLabel('Buscar plugins').fill('presentacion');
    await pagina.waitForFunction(() => document.querySelectorAll('.plug').length === 1);
    assert.equal(await tarjeta(pagina, 'Presentaciones').count(), 1);
    await pagina.getByLabel('Buscar plugins').fill('zzz');
    await pagina.getByText('No hay plugins con ese nombre.').waitFor();
    // Las cinco colecciones de terceros revisadas, aparte de los instalados.
    const terceros = pagina.locator('#pagina .terceros');
    assert.equal(await terceros.locator('li').count(), 5);
    for (const link of await terceros.getByRole('link').all()) assert.match(await link.getAttribute('href'), /^https:\/\/github\.com\/[\w-]+\/[\w-]+\/tree\/main\//);
  });
});

test('desinstalar con deshacer: sale del + y de los comandos, y al recargar sigue igual', async () => {
  await abrirApp(async (pagina) => {
    await tarjeta(pagina, 'Depurador').getByRole('switch', { name: 'Usar Depurador' }).click();
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
    assert.deepEqual(await activos(pagina), ['Depurador']);
    const boton = () => tarjeta(pagina, 'Depurador').locator('[data-accion="pl-instalar"]');
    await boton().click();
    await aviso(pagina, 'Desinstalaste Depurador');
    assert.equal(await pagina.locator('#n-plugins').textContent(), '16');
    assert.deepEqual(await activos(pagina), [], 'también se apaga');
    assert.equal((await boton().textContent()).trim(), 'Instalar');
    assert.equal(await tarjeta(pagina, 'Depurador').getByRole('switch').count(), 0);
    await pagina.locator('#aviso').getByRole('button', { name: 'Deshacer' }).click();
    await pagina.waitForFunction(() => document.querySelector('#n-plugins').textContent === '17');
    assert.deepEqual(await activos(pagina), ['Depurador'], 'deshacer lo deja como estaba');
    await boton().click();
    await pagina.waitForFunction(() => document.querySelector('#n-plugins').textContent === '16');
    await pagina.reload();
    await listo(pagina);
    assert.equal(await pagina.locator('#n-plugins').textContent(), '16');
    await boton().click();
    await pagina.waitForFunction(() => document.querySelector('#n-plugins').textContent === '17');
  }, { hash: '#/plugins' });
});

test('el detalle muestra lo que dice el plugin y devuelve el foco al cerrar con Escape', async () => {
  await abrirApp(async (pagina) => {
    const nombre = tarjeta(pagina, 'Modo plan').getByRole('button', { name: 'Modo plan', exact: true });
    await nombre.focus();
    await pagina.keyboard.press('Enter');
    await dialogo(pagina).getByRole('heading', { name: 'Modo plan' }).first().waitFor();
    await dialogo(pagina).getByText(/Antes de hacer una tarea, mostrás qué vas a hacer/).waitFor();
    await pagina.keyboard.press('Escape');
    await pagina.waitForFunction(() => !document.querySelector('#dlg-plugin').open);
    assert.equal(await foco(pagina), 'Modo plan');
  }, { hash: '#/plugins' });
});

test('los de terceros revisados salen de indice.json: llevan a su repositorio y se instalan con la vista previa', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularGitHub(pagina, VISTA);
    const seccion = pagina.locator('#pagina .terceros');
    await seccion.waitFor();
    assert.equal(await seccion.locator('li').count(), 1, 'uno que no es de GitHub no se muestra');
    assert.equal(await seccion.getByRole('link').getAttribute('href'), REPO);
    await seccion.getByRole('button', { name: 'Ver e instalar: Poeta' }).click();
    await dialogo(pagina).getByRole('button', { name: 'Instalar 2 plugins' }).waitFor();
    assert.deepEqual(pedidos.map((p) => p.cuerpo), [{ url: REPO }]);
    assert.equal(await pagina.locator('#n-plugins').textContent(), '17');
  }, {
    hash: '#/plugins',
    antes: (p) => p.route('**/plugins/indice.json', async (r) => {
      const datos = await (await r.fetch()).json();
      await r.fulfill({ json: { ...datos, terceros: [{ nombre: 'Poeta', descripcion: 'Versos', url: REPO }, { nombre: 'Malo', url: 'javascript:alert(1)' }] } });
    }),
  });
});

// ---- usarlos ----

test('activar un plugin desde el + lo manda en el pedido y las pastillas lo muestran', async () => {
  await abrirApp(async (pagina) => {
    await abrirMas(pagina);
    assert.equal(await foco(pagina).then((f) => f.startsWith('Modo plan')), true, 'Modo plan va primero');
    await interruptor(pagina, 'Tutor paso a paso').click();
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
    assert.equal(await interruptor(pagina, 'Tutor paso a paso').getAttribute('aria-checked'), 'true');
    assert.ok(await pagina.locator('#flota:popover-open').count(), 'el menú queda abierto');
    await interruptor(pagina, 'Modo plan').click();
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 2);
    await pagina.keyboard.press('Escape');
    assert.equal(await foco(pagina), 'b-mas');
    const pedido = await mandar(pagina, 'hola');
    assert.deepEqual(pedido.plugins, ['tutor', 'plan'].map((id) => ({ nombre: skillDe(id).nombre, instrucciones: skillDe(id).instrucciones })));
    // Siguen activos en el próximo mensaje, al reintentar y al recargar; quitar la pastilla los apaga.
    await pagina.reload();
    await listo(pagina);
    assert.deepEqual(await activos(pagina), ['Tutor paso a paso', 'Modo plan']);
    await pagina.locator('#activos').getByRole('button', { name: 'Quitar Tutor paso a paso' }).click();
    assert.deepEqual((await mandar(pagina, 'otra')).plugins.map((p) => p.nombre), ['Modo plan']);
    await pagina.locator('#activos').getByRole('button', { name: 'Quitar Modo plan' }).click();
    assert.equal('plugins' in (await mandar(pagina, 'y otra')), false);
  });
});

test('el pedido no cambia si se apaga un plugin mientras se manda, y no viaja nada de más', async () => {
  await abrirApp(async (pagina) => {
    await tarjeta(pagina, 'Corrector de estilo').getByRole('switch').click();
    await pagina.locator('#b-nuevo').click();
    const pedido = await mandar(pagina, 'corregí esto');
    assert.deepEqual(Object.keys(pedido.plugins[0]).sort(), ['instrucciones', 'nombre']);
    assert.ok(!JSON.stringify(pedido).includes('sk-prueba'));
  }, { hash: '#/plugins', claves: { deepseek: 'sk-prueba' } });
});

test('hasta 8 activos: el noveno no entra y se avisa', async () => {
  await abrirApp(async (pagina) => {
    const todos = await pagina.locator('.plug .sw-b').all();
    for (const b of todos.slice(0, 8)) await b.click();
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 8);
    await todos[8].click();
    await aviso(pagina, /^No prendí .*: podés usar hasta 8 plugins a la vez\.$/);
    assert.equal(await todos[8].getAttribute('aria-checked'), 'false');
    await pagina.locator('#b-nuevo').click();
    const pedido = await mandar(pagina, 'hola');
    assert.equal(pedido.plugins.length, 8);
    assert.ok(pedido.plugins.reduce((n, p) => n + p.instrucciones.length, 0) <= 24000);
  }, { hash: '#/plugins' });
});

test('si no se puede leer un plugin activo, el mensaje sale igual y se avisa', async () => {
  await abrirApp(async (pagina) => {
    await pagina.locator('#texto').fill('/tutor');
    await pagina.keyboard.press('Enter');
    await aviso(pagina, 'No prendí Tutor paso a paso: no lo pude cargar, probá de nuevo.');
    assert.deepEqual(await activos(pagina), []);
    assert.equal('plugins' in (await mandar(pagina, 'hola')), false);
  }, { antes: (p) => p.route('**/plugins/tutor/SKILL.md', (r) => r.abort()), permitidos: /Failed to load resource/ });
});

// ---- comandos con / ----

test('/plan muestra el comando y Enter lo activa', async () => {
  await abrirApp(async (pagina) => {
    const texto = pagina.locator('#texto');
    await texto.focus();
    await pagina.keyboard.type('/');
    const lista = pagina.getByRole('listbox', { name: 'Comandos' });
    await lista.waitFor();
    assert.equal(await texto.getAttribute('role'), 'combobox');
    assert.equal(await texto.getAttribute('aria-expanded'), 'true');
    assert.equal(await texto.getAttribute('aria-controls'), await lista.getAttribute('id'));
    assert.match(await lista.getByRole('option').first().textContent(), /\/plan/);
    await pagina.keyboard.type('plan');
    await pagina.waitForFunction(() => /^\/plan(?!i)/.test(document.querySelector('#comandos [aria-selected="true"]')?.textContent ?? ''));
    assert.equal(await texto.getAttribute('aria-activedescendant'), await lista.locator('[aria-selected="true"]').getAttribute('id'));
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
    assert.deepEqual(await activos(pagina), ['Modo plan']);
    assert.equal(await texto.inputValue(), '');
    assert.equal(await foco(pagina), 'texto');
    assert.equal(pagina.pedidos.length, 0, 'Enter eligió, no mandó');
    for (const a of ['role', 'aria-expanded', 'aria-controls', 'aria-activedescendant', 'aria-autocomplete']) assert.equal(await texto.getAttribute(a), null, a);
    assert.equal((await mandar(pagina, 'organizame la semana')).plugins[0].nombre, 'Modo plan');
  });
});

test('la lista de / se maneja con flechas, Escape la cierra sin borrar, y lo que no es un comando se manda', async () => {
  await abrirApp(async (pagina) => {
    const texto = pagina.locator('#texto');
    const lista = pagina.locator('#comandos');
    const elegida = () => lista.locator('[aria-selected="true"]').textContent();
    await texto.focus();
    await pagina.keyboard.type('/');
    await lista.locator('[role="option"]').first().waitFor();
    assert.equal(await lista.locator('[role="option"]').count(), 18, 'los 17 y /plugins');
    const primera = await elegida();
    await pagina.keyboard.press('ArrowDown');
    assert.notEqual(await elegida(), primera);
    await pagina.keyboard.press('ArrowUp');
    assert.equal(await elegida(), primera);
    await pagina.keyboard.press('ArrowUp'); // da la vuelta
    assert.match(await elegida(), /\/plugins/);
    await pagina.keyboard.press('Escape');
    assert.equal(await lista.isVisible(), false);
    assert.equal(await texto.inputValue(), '/');
    await pagina.keyboard.type('fic');
    assert.equal(await lista.isVisible(), false, 'cerrada con Escape no vuelve sola');
    await texto.fill('');
    await pagina.keyboard.type('/fichas ');
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
    assert.equal(await texto.inputValue(), '', 'el comando entero y un espacio también lo activa');
    await texto.fill('/noexiste');
    assert.equal(await lista.isVisible(), false);
    const pedido = await mandar(pagina, '/noexiste');
    assert.equal(pedido.mensajes[0].texto, '/noexiste');
    // Con el mouse también, y /plugins abre la tienda.
    await texto.fill('/plugins');
    await lista.locator('[role="option"]').click();
    await pagina.locator('.plug').first().waitFor();
  });
});

// ---- la sugerencia ----

test('la sugerencia aparece con un pedido que coincide y no activa nada sola', async () => {
  await abrirApp(async (pagina) => {
    const sug = pagina.locator('#sug-plugin');
    await pagina.locator('#texto').fill('Me tira error este código de Python, ¿qué está mal?');
    await sug.getByText('¿Usar Depurador?').waitFor();
    assert.deepEqual(await activos(pagina), []);
    const pedido = await mandar(pagina, 'Me tira error este código de Python, ¿qué está mal?');
    assert.equal('plugins' in pedido, false, 'mandar sin tocarla no lo usa');
    assert.equal(await sug.isVisible(), false);

    await pagina.locator('#texto').fill('Necesito escribir un mail para un cliente que no pagó');
    await sug.getByText('¿Usar Mails y mensajes?').waitFor();
    await sug.getByRole('button', { name: 'Usar Mails y mensajes', exact: true }).click();
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
    assert.equal(await sug.isVisible(), false);
    assert.equal(await pagina.locator('#texto').inputValue(), 'Necesito escribir un mail para un cliente que no pagó');

    // "No, gracias": no vuelve a aparecer en esta visita.
    await pagina.locator('#texto').fill('Haceme una presentación sobre el agua');
    await sug.getByText('¿Usar Presentaciones?').waitFor();
    await sug.getByRole('button', { name: 'No usar Presentaciones' }).click();
    await pagina.locator('#texto').fill('Haceme una presentación sobre el fuego');
    await pagina.waitForTimeout(600);
    assert.equal(await sug.isVisible(), false);
    await pagina.locator('#texto').fill('hola, ¿cómo estás hoy?');
    await pagina.waitForTimeout(600);
    assert.equal(await sug.isVisible(), false);
  });
});

// ---- GitHub ----

test('agregar desde GitHub muestra la vista previa e instala', async () => {
  await abrirApp(async (pagina) => {
    const pedidos = await simularGitHub(pagina, VISTA);
    await pagina.getByRole('button', { name: 'Agregar desde GitHub' }).click();
    await dialogo(pagina).getByLabel('Link del repositorio').fill('github.com/ana/skills');
    await pagina.keyboard.press('Enter');
    await dialogo(pagina).getByText('Poeta', { exact: true }).waitFor();
    assert.deepEqual(pedidos[0].cuerpo, { url: REPO });
    assert.equal(pedidos[0].encabezados['x-quantum-claves'], undefined, 'las claves no viajan');
    const texto = await dialogo(pagina).textContent();
    for (const parte of ['ana/skills', 'MIT', 'Escribe versos con rima', 'Escribí en endecasílabos.', 'poeta/correr.sh', 'hooks/hooks.json',
      'Lo que dice el plugin se suma a lo que lee la IA. Instalalo solo si confiás en quien lo hizo.']) assert.ok(texto.includes(parte), parte);
    assert.equal(await pagina.locator('#n-plugins').textContent(), '17', 'todavía no instaló nada');
    // Elegir: solo el primero.
    await dialogo(pagina).getByRole('checkbox', { name: 'Otro', exact: true }).uncheck();
    await dialogo(pagina).getByRole('button', { name: 'Instalar 1 plugin' }).click();
    await aviso(pagina, 'Instalaste Poeta. Está apagado.');
    assert.equal(await pagina.locator('#n-plugins').textContent(), '18');
    await pagina.locator('#pagina .filtros').getByRole('button', { name: 'De GitHub' }).click();
    assert.equal(await pagina.locator('.plug').count(), 1);
    assert.deepEqual(await activos(pagina), [], 'instalar no lo prende');
    await tarjeta(pagina, 'Poeta').getByRole('switch').click();
    await pagina.waitForFunction(async () => { // recién cuando quedó guardado
      const { almacenDeLaApp } = await import('/js/almacen.js');
      return (await (await almacenDeLaApp()).plugins.listar()).some((p) => p.activo);
    });
    await pagina.reload();
    await listo(pagina);
    await pagina.locator('#b-nuevo').click();
    assert.deepEqual((await mandar(pagina, 'un poema')).plugins, [{ nombre: 'Poeta', instrucciones: '# Poeta\n\nEscribí en endecasílabos.' }]);
  }, { hash: '#/plugins', claves: { deepseek: 'sk-prueba' } });
});

test('volver a instalar uno que cambió lo actualiza y lo apaga; comparar y reintentar también llevan los activos', async () => {
  await abrirApp(async (pagina) => {
    let cual = VISTA;
    await pagina.route('**/api/plugins/github', (r) => r.fulfill({ json: cual }));
    const instalar = async (dice) => {
      await pagina.getByRole('button', { name: 'Agregar desde GitHub' }).click();
      await dialogo(pagina).getByLabel('Link del repositorio').fill('ana/skills');
      await pagina.keyboard.press('Enter');
      await dialogo(pagina).getByRole('button', { name: 'Instalar 2 plugins' }).click();
      await aviso(pagina, dice);
    };
    await instalar('Instalaste 2 plugins. Están apagados.');
    await tarjeta(pagina, 'Poeta').getByRole('switch').click();
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
    await pagina.locator('#aviso').evaluate((e) => e.replaceChildren());
    await instalar('Actualizaste 2 plugins.'); // lo mismo: sigue prendido
    assert.deepEqual(await activos(pagina), ['Poeta']);
    await pagina.locator('#b-nuevo').click();
    await mandar(pagina, 'un poema');
    await pagina.locator('#hilo [data-accion="comparar"]').click();
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .col').length === 2 && !document.querySelector('#hilo [aria-busy="true"]'));
    assert.equal(pagina.pedidos.length, 3);
    for (const p of pagina.pedidos) assert.deepEqual(p.plugins.map((x) => x.nombre), ['Poeta']);
    await pagina.locator('#barra [data-pagina="plugins"]').click();
    await pagina.locator('#aviso').evaluate((e) => e.replaceChildren());
    cual = { ...VISTA, plugins: [PLUGIN_GH({ instrucciones: 'Ahora dice otra cosa.' }), VISTA.plugins[1]] };
    await instalar('Actualizaste 2 plugins. Poeta cambió lo que dice y quedó apagado.');
    assert.equal(await pagina.locator('#aviso').getByRole('button', { name: 'Usar ahora' }).count(), 1);
    assert.deepEqual(await activos(pagina), [], 'si cambió lo que dice, lo vuelve a prender la persona');
    assert.equal(await pagina.locator('#n-plugins').textContent(), '19');
  }, { hash: '#/plugins' });
});

test('el texto de GitHub nunca se ejecuta ni arma HTML, y uno largo se recorta avisando', async () => {
  const malo = '<img src=x onerror="window.__roto=1"><script>window.__roto=1</script>';
  await abrirApp(async (pagina) => {
    await simularGitHub(pagina, {
      ...VISTA, licencia: malo, rama: malo, ignorados: [{ ruta: malo, motivo: malo }],
      plugins: [PLUGIN_GH({ nombre: malo.slice(0, 60), descripcion: malo, instrucciones: `${malo}\n[link](javascript:window.__roto=1)\n${'largo '.repeat(3000)}`, ruta: malo })],
    });
    await pagina.getByRole('button', { name: 'Agregar desde GitHub' }).click();
    await dialogo(pagina).getByLabel('Link del repositorio').fill(REPO);
    await pagina.keyboard.press('Enter');
    await dialogo(pagina).getByRole('button', { name: 'Instalar 1 plugin' }).waitFor();
    assert.match(await dialogo(pagina).textContent(), /Quantum usa los primeros 12\.000/);
    assert.equal(await dialogo(pagina).locator('img, script').count(), 0);
    await dialogo(pagina).getByRole('button', { name: 'Instalar 1 plugin' }).click();
    await pagina.locator('#pagina .filtros').getByRole('button', { name: 'De GitHub' }).click();
    await pagina.locator('.plug .plug-n').click();
    await pagina.waitForFunction(() => document.querySelector('#dlg-plugin').open);
    assert.equal(await dialogo(pagina).locator('img, script, a[href^="javascript"]').count(), 0);
    await pagina.keyboard.press('Escape');
    await pagina.locator('.plug .sw-b').click();
    await pagina.locator('#b-nuevo').click();
    await abrirMas(pagina);
    await pagina.keyboard.press('Escape');
    const pedido = await mandar(pagina, 'hola');
    assert.ok(pedido.plugins[0].instrucciones.length <= 12000);
    assert.equal(await pagina.evaluate(() => window.__roto), undefined);
    assert.equal(await pagina.locator('#app img').count(), 0);
  }, { hash: '#/plugins' });
});

test('los errores de GitHub se explican, el link se puede corregir y Escape devuelve el foco', async () => {
  for (const [estado, texto] of [[400, /Pegá el link de un repositorio/], [404, /No encontré ese repositorio/], [422, /no tiene plugins que Quantum pueda usar/],
    [502, /GitHub no respondió, probá en un rato/], [429, /Ya revisaste muchos repositorios hoy/]]) {
    await abrirApp(async (pagina) => {
      await simularGitHub(pagina, estado);
      await pagina.getByRole('button', { name: 'Agregar desde GitHub' }).click();
      const campo = dialogo(pagina).getByLabel('Link del repositorio');
      await campo.fill(REPO);
      await dialogo(pagina).getByRole('button', { name: 'Revisar' }).click();
      await dialogo(pagina).getByRole('alert').filter({ hasText: texto }).waitFor();
      assert.equal(await campo.getAttribute('aria-invalid'), 'true');
      assert.equal(await campo.inputValue(), REPO);
      await pagina.keyboard.press('Escape');
      await pagina.waitForFunction(() => !document.querySelector('#dlg-plugin').open);
      assert.equal(await foco(pagina), 'Agregar desde GitHub');
    }, { hash: '#/plugins', permitidos: /Failed to load resource/ });
  }
});

// ---- crear, exportar e importar ----

test('crear un plugin, guardarlo y usarlo', async () => {
  await abrirApp(async (pagina) => {
    await pagina.getByRole('button', { name: 'Crear plugin' }).click();
    const d = dialogo(pagina);
    // Sin nombre ni instrucciones no se guarda, y el foco va a lo que falta.
    await d.getByRole('button', { name: 'Guardar', exact: true }).click();
    assert.equal(await foco(pagina), await d.getByLabel('Nombre').getAttribute('id'));
    await d.getByLabel('Nombre').fill('Recetas de la abuela');
    await d.getByLabel('Cuándo usarlo').fill('Cuando pido una receta de cocina');
    await d.getByLabel('Instrucciones').fill('Contá la receta como una abuela.');
    await d.getByLabel('Ejemplos (opcional)').fill('Nena, primero la cebolla.');
    await d.getByRole('button', { name: 'Guardar', exact: true }).click();
    await aviso(pagina, 'Guardaste Recetas de la abuela. Está apagado.');
    await pagina.locator('#pagina .filtros').getByRole('button', { name: 'Míos' }).click();
    assert.equal(await pagina.locator('.plug').count(), 1);
    await pagina.locator('#b-nuevo').click();
    await pagina.locator('#texto').fill('/recetas-de-la-abuela');
    await pagina.locator('#comandos [role="option"]').waitFor();
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
    assert.deepEqual((await mandar(pagina, 'guiso')).plugins, [{
      nombre: 'Recetas de la abuela', instrucciones: 'Contá la receta como una abuela.\n\n## Ejemplos\n\nNena, primero la cebolla.',
    }]);
    // Editarlo cambia lo que viaja; borrarlo con deshacer lo devuelve.
    await pagina.locator('#barra [data-pagina="plugins"]').click();
    await tarjeta(pagina, 'Recetas de la abuela').getByRole('button', { name: 'Recetas de la abuela', exact: true }).click();
    await d.getByRole('button', { name: 'Editar' }).click();
    await d.getByLabel('Instrucciones').fill('Solo guisos.');
    await d.getByRole('button', { name: 'Guardar', exact: true }).click();
    await pagina.waitForFunction(() => !document.querySelector('#dlg-plugin').open);
    await tarjeta(pagina, 'Recetas de la abuela').getByRole('button', { name: 'Borrar Recetas de la abuela' }).click();
    assert.equal(await tarjeta(pagina, 'Recetas de la abuela').count(), 0);
    await pagina.locator('#aviso').getByRole('button', { name: 'Deshacer' }).click();
    await tarjeta(pagina, 'Recetas de la abuela').waitFor();
    await pagina.locator('#b-nuevo').click();
    assert.match((await mandar(pagina, 'otro')).plugins[0].instrucciones, /^Solo guisos\./);
  }, { hash: '#/plugins' });
});

test('"Probar en un chat nuevo" lo guarda, lo prende y deja la caja lista', async () => {
  await abrirApp(async (pagina) => {
    await pagina.getByRole('button', { name: 'Crear plugin' }).click();
    const d = dialogo(pagina);
    await d.getByLabel('Nombre').fill('Pirata');
    await d.getByLabel('Instrucciones').fill('Hablá como pirata.');
    await d.getByRole('button', { name: 'Probar en un chat nuevo' }).focus();
    await pagina.keyboard.press('Enter');
    await pagina.locator('#inicio').waitFor();
    assert.deepEqual(await activos(pagina), ['Pirata']);
    assert.equal(await foco(pagina), 'texto');
    assert.equal((await mandar(pagina, 'hola')).plugins[0].instrucciones, 'Hablá como pirata.');
  }, { hash: '#/plugins' });
});

test('"Ayudame a escribirlo" pide un borrador a Auto y completa los campos sin guardar', async () => {
  const borrador = '```markdown\n---\nname: Capitán\ndescription: Cuando planeás un viaje\n---\n\n# Capitán\n\n1. Preguntá el destino.\n```';
  await abrirApp(async (pagina) => {
    await pagina.getByRole('button', { name: 'Crear plugin' }).click();
    const d = dialogo(pagina);
    await d.getByLabel('Contame qué querés que haga').fill('que me ayude a planear viajes');
    await d.getByRole('button', { name: 'Ayudame a escribirlo' }).click();
    await pagina.waitForFunction(() => document.querySelector('#dlg-plugin [name="nombre"]').value === 'Capitán');
    assert.equal(await d.getByLabel('Cuándo usarlo').inputValue(), 'Cuando planeás un viaje');
    assert.equal(await d.getByLabel('Instrucciones').inputValue(), '# Capitán\n\n1. Preguntá el destino.');
    assert.equal(pagina.pedidos[0].modelo, 'auto');
    assert.match(pagina.pedidos[0].mensajes[0].texto, /planear viajes/);
    assert.equal('plugins' in pagina.pedidos[0], false);
    assert.equal(await pagina.locator('#n-plugins').textContent(), '17', 'no se guardó solo');
  }, { hash: '#/plugins', respuesta: borrador });
  // Si falla, lo que estaba escrito queda.
  await abrirApp(async (pagina) => {
    await pagina.getByRole('button', { name: 'Crear plugin' }).click();
    const d = dialogo(pagina);
    await d.getByLabel('Nombre').fill('Mío');
    await d.getByLabel('Contame qué querés que haga').fill('algo');
    await d.getByRole('button', { name: 'Ayudame a escribirlo' }).click();
    await d.getByText('Se terminó tu cupo gratis de hoy.').waitFor();
    assert.equal(await d.getByLabel('Nombre').inputValue(), 'Mío');
  }, { hash: '#/plugins', permitidos: /Failed to load resource/, respuesta: () => ({ status: 429, json: { error: 'cupo', mensaje: 'x' } }) });
});

test('"Ayudame a escribirlo" sigue la regla de las claves: viaja solo la que Auto puede usar, y ninguna a GitHub', async () => {
  const pedir = async (pagina) => {
    await pagina.getByRole('button', { name: 'Crear plugin' }).click();
    await dialogo(pagina).getByLabel('Contame qué querés que haga').fill('recetas');
    await dialogo(pagina).getByRole('button', { name: 'Ayudame a escribirlo' }).click();
    await dialogo(pagina).getByText('Listo. Revisalo').waitFor();
  };
  const respuesta = '---\nname: Recetas\ndescription: cuando cocino\n---\n\n# Recetas';
  // Google y xAI no están entre las que usa Auto; de las otras dos va la primera de su lista.
  const casos = [[{ google: 'AIza-prueba', xai: 'xai-prueba', openrouter: 'sk-or-prueba', deepseek: 'sk-prueba' }, ['deepseek']], [{ google: 'AIza-prueba' }, []]];
  for (const [claves, van] of casos) {
    await abrirApp(async (pagina) => {
      const github = await simularGitHub(pagina, VISTA);
      await pedir(pagina);
      assert.deepEqual(pagina.claves, [van]);
      await pagina.keyboard.press('Escape');
      await pagina.getByRole('button', { name: 'Agregar desde GitHub' }).click();
      await dialogo(pagina).getByLabel('Link del repositorio').fill('github.com/ana/skills');
      await pagina.keyboard.press('Enter');
      await dialogo(pagina).getByText('Poeta', { exact: true }).waitFor();
      assert.equal(github[0].encabezados['x-quantum-claves'], undefined);
      // Un mensaje con plugins y Auto sigue la misma regla.
      await pagina.keyboard.press('Escape');
      await tarjeta(pagina, 'Tutor paso a paso').getByRole('switch').click();
      await pagina.locator('#b-nuevo').click();
      assert.equal((await mandar(pagina, 'hola')).plugins.length, 1);
      assert.deepEqual(pagina.claves, [van, van]);
    }, { hash: '#/plugins', claves, respuesta });
  }
});

test('"Ayudame a escribirlo" explica cuando las IAs gratis no tienen lugar', async () => {
  await abrirApp(async (pagina) => {
    await pagina.getByRole('button', { name: 'Crear plugin' }).click();
    const d = dialogo(pagina);
    await d.getByLabel('Contame qué querés que haga').fill('recetas');
    await d.getByRole('button', { name: 'Ayudame a escribirlo' }).click();
    await d.getByText('Por hoy se llenaron las IAs gratis que usa Auto. Su capacidad es una sola para todas las personas que usan Quantum.').waitFor();
    assert.match(await d.locator('.ayuda-ia .dlg-estado').textContent(), /Vuelve a haber lugar a las \d\d:\d\d, o antes\./);
  }, {
    hash: '#/plugins', permitidos: /Failed to load resource/,
    respuesta: () => ({ status: 503, json: { error: 'capacidad', mensaje: 'x', hoy: true, renueva: '2026-12-23T00:00:00.000Z' } }),
  });
});

// ---- con la Bienvenida, las IAs retiradas y Borrar todo ----

test('la primera vez, con un link a la tienda: después de aceptar andan "Usar ahora", la / y "Probar en un chat nuevo"', async () => {
  await abrirApp(async (pagina) => {
    const abierta = () => pagina.evaluate(() => document.getElementById('bienvenida').open);
    assert.equal(await abierta(), true);
    await pagina.keyboard.press('/');
    assert.equal(await pagina.locator('#comandos:popover-open').count(), 0, 'atrás del diálogo no pasa nada');
    await pagina.locator('#acepto').check();
    await pagina.locator('#b-empezar').click();
    assert.equal(await abierta(), false);
    await tarjeta(pagina, 'Tutor paso a paso').getByRole('button', { name: /Desinstalar$/ }).click();
    await tarjeta(pagina, 'Tutor paso a paso').getByRole('button', { name: 'Instalar Tutor paso a paso' }).click();
    await pagina.locator('#aviso').getByRole('button', { name: 'Usar ahora' }).click();
    await pagina.locator('#inicio').waitFor();
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
    await pagina.locator('#texto').fill('/plan');
    await pagina.locator('#comandos [role="option"]').first().waitFor();
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 2);
    await pagina.locator('#barra [data-pagina="plugins"]').click();
    await pagina.getByRole('button', { name: 'Crear plugin' }).click();
    await dialogo(pagina).getByLabel('Nombre').fill('Pirata');
    await dialogo(pagina).getByLabel('Instrucciones').fill('Hablá como pirata.');
    await dialogo(pagina).getByRole('button', { name: 'Probar en un chat nuevo' }).click();
    await pagina.locator('#inicio').waitFor();
    assert.equal((await mandar(pagina, 'hola')).plugins.length, 3);
    assert.equal(await abierta(), false);
  }, { hash: '#/plugins', aceptado: false });
});

test('en un chat con una IA que ya no está, los plugins viajan con Auto y "Probar en un chat nuevo" no la arrastra', async () => {
  const retirada = CATALOGO.retirados[0].id;
  await abrirApp(async (pagina) => {
    await pagina.evaluate(async (modelo) => {
      const { almacenDeLaApp } = await import('/js/almacen.js');
      await (await almacenDeLaApp()).chats.guardar({
        id: 'viejo', titulo: 'Viejo', creado: 1, actualizado: 1, proyectoId: null, anclado: false, archivado: false, modelo,
        mensajes: [{ id: 'u', rol: 'usuario', texto: 'hola', fecha: 1 }, { id: 'a', rol: 'asistente', texto: 'Hola.', fecha: 2, modelo, origen: 'manual', pedido: modelo }],
      });
    }, retirada);
    await conPlugins(pagina, delPaquete('tutor'));
    await pagina.evaluate(() => { location.hash = '#/chat/viejo'; });
    await aviso(pagina, 'La IA de este chat ya no está disponible: responde Auto');
    // La / anda igual en ese chat y no cambia la IA.
    await pagina.locator('#texto').fill('/plan');
    await pagina.locator('#comandos [role="option"]').first().waitFor();
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 2);
    const pedido = await mandar(pagina, 'seguí');
    assert.equal(pedido.modelo, 'auto');
    assert.equal(pedido.plugins.length, 2);
    await pagina.locator('#barra [data-pagina="plugins"]').click();
    await pagina.getByRole('button', { name: 'Crear plugin' }).click();
    await dialogo(pagina).getByLabel('Nombre').fill('Pirata');
    await dialogo(pagina).getByLabel('Instrucciones').fill('Hablá como pirata.');
    await dialogo(pagina).getByRole('button', { name: 'Probar en un chat nuevo' }).click();
    await pagina.locator('#inicio').waitFor();
    const nuevo = await mandar(pagina, 'hola');
    assert.deepEqual([nuevo.modelo, nuevo.plugins.length, nuevo.mensajes.length], ['auto', 3, 1]);
  });
});

test('exportar e importar un .md', async () => {
  await abrirApp(async (pagina) => {
    await tarjeta(pagina, 'Tutor paso a paso').getByRole('button', { name: 'Tutor paso a paso', exact: true }).click();
    const bajada = pagina.waitForEvent('download');
    await dialogo(pagina).getByRole('button', { name: 'Exportar .md' }).click();
    const archivo = await bajada;
    assert.equal(archivo.suggestedFilename(), 'tutor-paso-a-paso.md');
    const texto = fs.readFileSync(await archivo.path(), 'utf8');
    assert.deepEqual(leerSkill(texto), skillDe('tutor'));
    await dialogo(pagina).getByRole('status').getByText('Plugin descargado').waitFor();
    await pagina.keyboard.press('Escape');

    const importar = async (nombre, contenido) => {
      const elector = pagina.waitForEvent('filechooser');
      await pagina.getByRole('button', { name: 'Importar .md' }).click();
      await (await elector).setFiles({ name: nombre, mimeType: 'text/markdown', buffer: Buffer.from(contenido) });
    };
    // Lo importado se ve antes de guardarlo.
    await importar('mio.md', '---\nname: "<b>Importado</b>"\ndescription: Cuando importo\n---\n\n<img src=x onerror=alert(1)>Hacé esto.');
    const d = dialogo(pagina);
    assert.equal(await d.getByLabel('Nombre').inputValue(), '<b>Importado</b>');
    assert.equal(await pagina.locator('#n-plugins').textContent(), '17');
    await d.getByRole('button', { name: 'Guardar', exact: true }).click();
    await pagina.waitForFunction(() => document.querySelector('#n-plugins').textContent === '18');
    await pagina.locator('#pagina .filtros').getByRole('button', { name: 'Míos' }).click();
    assert.equal(await pagina.locator('.plug .plug-n').textContent(), '<b>Importado</b>');
    for (const [contenido, dice] of [['', 'Ese archivo no tiene instrucciones.'], ['x'.repeat(70 * 1024), 'Ese archivo es muy grande (máximo 64 KB).']]) {
      await importar('malo.md', contenido);
      await aviso(pagina, dice);
    }
  }, { hash: '#/plugins' });
});

// ---- Configuración, copia y borrar todo ----

test('Configuración > Plugins muestra los instalados, los prende y abre la tienda', async () => {
  await abrirApp(async (pagina) => {
    await pagina.keyboard.press('Control+,');
    await pagina.locator('#ajustes').getByRole('tab', { name: 'Plugins' }).click();
    const panel = pagina.locator('#ajustes-panel');
    assert.equal(await panel.getByRole('switch').count(), 17);
    await panel.getByRole('switch', { name: 'Usar Modo plan' }).click();
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
    assert.equal(await panel.getByRole('switch', { name: 'Usar Modo plan' }).getAttribute('aria-checked'), 'true');
    await panel.getByRole('button', { name: 'Abrir la tienda' }).click();
    await pagina.locator('.plug').first().waitFor();
    assert.equal(await pagina.locator('#ajustes[open]').count(), 0);
  });
});

test('borrar todo saca los plugins creados y apaga los del paquete', async () => {
  await abrirApp(async (pagina) => {
    await pagina.getByRole('button', { name: 'Crear plugin' }).click();
    await dialogo(pagina).getByLabel('Nombre').fill('Mío');
    await dialogo(pagina).getByLabel('Instrucciones').fill('x');
    await dialogo(pagina).getByRole('button', { name: 'Probar en un chat nuevo' }).click();
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
    // Uno a medio escribir, sin guardar, también se va.
    await pagina.locator('#barra [data-pagina="plugins"]').click();
    await pagina.getByRole('button', { name: 'Crear plugin' }).click();
    await dialogo(pagina).getByLabel('Instrucciones').fill('algo mío');
    await pagina.keyboard.press('Escape');
    await pagina.keyboard.press('Control+,');
    await pagina.locator('#ajustes').getByRole('tab', { name: 'Privacidad y datos' }).click();
    await pagina.locator('#ajustes').getByRole('button', { name: 'Borrar todo…' }).click();
    await pagina.locator('#ajustes').getByRole('button', { name: 'Sí, borrar todo' }).click();
    await pagina.waitForFunction(() => document.querySelector('#n-plugins').textContent === '17');
    assert.deepEqual(await activos(pagina), []);
    await pagina.locator('#barra [data-pagina="plugins"]').click();
    await pagina.getByRole('button', { name: 'Crear plugin' }).click();
    assert.equal(await dialogo(pagina).getByLabel('Instrucciones').inputValue(), '');
    await pagina.keyboard.press('Escape');
    await pagina.locator('#b-nuevo').click();
    await pagina.locator('#texto').fill('/mio');
    assert.equal(await pagina.locator('#comandos:popover-open').count(), 0, 'el comando del borrado ya no está');
    await pagina.reload();
    await listo(pagina);
    assert.equal(await pagina.locator('#n-plugins').textContent(), '17');
  }, { hash: '#/plugins' });
});

test('los plugins están en la paleta', async () => {
  await abrirApp(async (pagina) => {
    await pagina.keyboard.press('Control+k');
    await pagina.locator('#p-busca').fill('depurador');
    await pagina.locator('#p-lista [role="option"]').filter({ hasText: 'Depurador' }).waitFor();
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
  });
});

// ---- teclado, tacto y pantalla ----

test('tocar o usar el mouse no lleva el foco a la caja', async () => {
  await abrirApp(async (pagina) => {
    await pagina.locator('#b-mas').tap();
    await interruptor(pagina, 'Modo plan').tap();
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
    await pagina.touchscreen.tap(195, 20);
    assert.notEqual(await foco(pagina), 'texto');
    await pagina.locator('#activos').getByRole('button', { name: 'Quitar Modo plan' }).tap();
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 0);
    assert.notEqual(await foco(pagina), 'texto');
  }, { ancho: 390, alto: 844, contexto: { hasTouch: true, isMobile: true } });
});

test('con el teclado: quitar una pastilla deja el foco en la siguiente o en el +, y el interruptor de la tienda no lo pierde', async () => {
  await abrirApp(async (pagina) => {
    await tarjeta(pagina, 'Depurador').getByRole('switch').focus();
    await pagina.keyboard.press('Space');
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
    assert.equal(await foco(pagina), 'Usar Depurador');
    await tarjeta(pagina, 'Modo plan').getByRole('switch').focus();
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 2);
    await pagina.keyboard.press('Control+Shift+O');
    await pagina.locator('#activos .pastilla button').first().focus();
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
    assert.match(await foco(pagina), /^Quitar /);
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 0);
    assert.equal(await foco(pagina), 'b-mas');
  }, { hash: '#/plugins' });
});

test('nada se desborda a 390 ni a 1280, en claro y en oscuro', async () => {
  for (const [ancho, alto] of [[390, 844], [1280, 860]]) {
    for (const tema of ['light', 'dark']) {
      await abrirApp(async (pagina) => {
        const medir = async (donde) => {
          const r = await pagina.evaluate(() => {
            const malos = [document.documentElement, document.querySelector('#pagina'), document.querySelector('#charla'),
              document.querySelector('#dlg-plugin .dlg-cuerpo-p'), document.querySelector('#flota'), document.querySelector('#comandos')]
              .filter((e) => e && e.scrollWidth > e.clientWidth + 1).map((e) => e.id || e.tagName);
            const afuera = [...document.querySelectorAll('#caja, #caja .fila > *, .plug, #flota:popover-open, #comandos:popover-open, #dlg-plugin[open]')]
              .filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.left < -1 || b.right > innerWidth + 1); }).map((e) => e.id || e.className);
            return { malos, afuera, estilos: document.querySelectorAll('#pagina [style*="color"], #dlg-plugin [onclick]').length };
          });
          assert.deepEqual(r, { malos: [], afuera: [], estilos: 0 }, `${ancho} ${tema} ${donde}`);
        };
        const largo = 'palabralarguisima'.repeat(3);
        await simularGitHub(pagina, { ...VISTA, plugins: [PLUGIN_GH({ nombre: largo, descripcion: largo.repeat(5), instrucciones: largo.repeat(40) })], ignorados: [{ ruta: `${largo}/`.repeat(8), motivo: 'script' }] });
        await medir('tienda');
        await pagina.getByRole('button', { name: 'Agregar desde GitHub' }).click();
        await dialogo(pagina).getByLabel('Link del repositorio').fill(REPO);
        await pagina.keyboard.press('Enter');
        const instalar = dialogo(pagina).getByRole('button', { name: 'Instalar 1 plugin' });
        await instalar.waitFor();
        for (const s of await dialogo(pagina).locator('summary').all()) await s.click();
        await medir('vista previa');
        await instalar.click();
        await medir('tienda con uno de GitHub');
        await pagina.locator('#pagina .filtros').getByRole('button', { name: 'Todos' }).click();
        for (const b of (await pagina.locator('.plug .sw-b').all()).slice(-6)) await b.click();
        await pagina.getByRole('button', { name: 'Crear plugin' }).click();
        await medir('crear');
        await pagina.keyboard.press('Escape');
        await pagina.evaluate(() => { location.hash = '#/'; });
        await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 6);
        await medir('inicio con 6 activos');
        await abrirMas(pagina);
        await medir('menú +');
        await pagina.keyboard.press('Escape');
        await pagina.locator('#texto').fill('/');
        await pagina.locator('#comandos [role="option"]').first().waitFor();
        await medir('comandos');
      }, { ancho, alto, tema, hash: '#/plugins' });
    }
  }
});

// ---- arreglos de la revisión ----

test('la tarjeta dice Apagado o Activado, y el aviso de instalar y de crear trae "Usar ahora"', async () => {
  await abrirApp(async (pagina) => {
    const estadoDe = (n) => tarjeta(pagina, n).locator('.plug-estado').textContent();
    assert.equal(await estadoDe('Depurador'), 'Apagado');
    await tarjeta(pagina, 'Depurador').getByRole('switch').click();
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
    assert.equal(await estadoDe('Depurador'), 'Activado');

    await simularGitHub(pagina, { ...VISTA, plugins: [VISTA.plugins[0]] });
    await pagina.getByRole('button', { name: 'Agregar desde GitHub' }).click();
    await dialogo(pagina).getByLabel('Link del repositorio').fill(REPO);
    await pagina.keyboard.press('Enter');
    await dialogo(pagina).getByRole('button', { name: 'Instalar 1 plugin' }).click();
    await aviso(pagina, 'Instalaste Poeta. Está apagado.');
    assert.equal(await estadoDe('Poeta'), 'Apagado');
    await pagina.locator('#aviso').getByRole('button', { name: 'Usar ahora' }).click();
    // Lo prende y lleva a un chat nuevo, donde se ve la pastilla.
    await pagina.locator('#inicio').waitFor();
    await aviso(pagina, 'Poeta: activado. Queda así en todos tus chats.');
    assert.deepEqual(await activos(pagina), ['Depurador', 'Poeta']);

    await pagina.locator('#barra [data-pagina="plugins"]').click();
    await pagina.getByRole('button', { name: 'Crear plugin' }).click();
    await dialogo(pagina).getByLabel('Nombre').fill('Pirata');
    await dialogo(pagina).getByLabel('Instrucciones').fill('Hablá como pirata.');
    await dialogo(pagina).getByRole('button', { name: 'Guardar', exact: true }).click();
    await aviso(pagina, 'Guardaste Pirata. Está apagado.');
    await pagina.locator('#aviso').getByRole('button', { name: 'Usar ahora' }).click();
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 3);
    // El + dice que quedan prendidos en todos los chats.
    await abrirMas(pagina);
    assert.match(await pagina.locator('#flota').textContent(), /Quedan activos en todos tus chats/);
  }, { hash: '#/plugins' });
});

test('editar uno activo que ya no entra lo apaga y dice por qué; las pastillas muestran lo que viaja', async () => {
  await abrirApp(async (pagina) => {
    await conPlugins(pagina, [propio('mio-a', 'Aa', 11000, { activo: true }), propio('mio-b', 'Bb', 11000, { activo: true }), propio('mio-c', 'Cc', 1000, { activo: true })]);
    assert.deepEqual(await activos(pagina), ['Aa', 'Bb', 'Cc']);
    await tarjeta(pagina, 'Cc').getByRole('button', { name: 'Cc', exact: true }).click();
    await dialogo(pagina).getByRole('button', { name: 'Editar' }).click();
    await dialogo(pagina).getByLabel('Instrucciones').fill('z'.repeat(9000));
    await dialogo(pagina).getByRole('button', { name: 'Guardar', exact: true }).click();
    await aviso(pagina, 'Guardaste Cc, pero quedó apagado: no entra con los que ya tenés activos (entre todos son demasiado largos).');
    assert.deepEqual(await activos(pagina), ['Aa', 'Bb']);
    await pagina.locator('#b-nuevo').click();
    assert.deepEqual((await mandar(pagina, 'hola')).plugins.map((p) => p.nombre), ['Aa', 'Bb']);
    assert.doesNotMatch(await pagina.locator('#aviso').textContent(), /no pude/i);
  }, { hash: '#/plugins' });
});

test('deshacer con los 8 lugares ocupados lo devuelve apagado y dice por qué', async () => {
  await abrirApp(async (pagina) => {
    await conPlugins(pagina, delPaquete('tutor', 'fichas', 'resumen', 'explicamelo', 'mails', 'corrector', 'informes', 'plan'));
    await tarjeta(pagina, 'Tutor paso a paso').locator('[data-accion="pl-instalar"]').click();
    await aviso(pagina, 'Desinstalaste Tutor paso a paso');
    await tarjeta(pagina, 'Marca y paletas').getByRole('switch').click();
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 8);
    await pagina.locator('#aviso').getByRole('button', { name: 'Deshacer' }).click();
    await aviso(pagina, 'Tutor paso a paso volvió apagado: podés usar hasta 8 plugins a la vez.');
    assert.equal(await pagina.locator('#activos .pastilla').count(), 8);
    assert.equal(await tarjeta(pagina, 'Tutor paso a paso').getByRole('switch').getAttribute('aria-checked'), 'false');
    await pagina.locator('#b-nuevo').click();
    assert.equal((await mandar(pagina, 'hola')).plugins.length, 8);
  }, { hash: '#/plugins' });
});

test('si en el navegador quedaron más de los que entran, los de más se apagan al abrir', async () => {
  await abrirApp(async (pagina) => {
    await conPlugins(pagina, [...delPaquete('tutor', 'fichas', 'resumen', 'explicamelo', 'mails', 'corrector', 'informes', 'plan'), propio('mio-a', 'Aa', 10, { activo: true })]);
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 8);
    await aviso(pagina, 'Aa quedó apagado: podés usar hasta 8 plugins a la vez.');
  });
});

test('un SKILL.md que no llega no traba el mensaje: Detener corta en el momento', async () => {
  await abrirApp(async (pagina) => {
    await conPlugins(pagina, delPaquete('mails'));
    await pagina.locator('#texto').fill('hola');
    await pagina.locator('#texto').press('Enter');
    await pagina.waitForFunction(() => document.querySelector('#mandar').getAttribute('aria-label') === 'Detener');
    await pagina.waitForTimeout(300);
    assert.equal(pagina.pedidos.length, 0);
    await pagina.locator('#mandar').click();
    await pagina.waitForFunction(() => document.querySelector('#mandar').getAttribute('aria-label') === 'Mandar', null, { timeout: 1000 });
    assert.equal(await pagina.locator('#hilo [aria-busy="true"]').count(), 0);
    assert.equal(pagina.pedidos.length, 0, 'no salió ningún pedido');
  }, { antes: (p) => p.route('**/plugins/mails/SKILL.md', () => {}) });
});

test('un SKILL.md que no llega se deja de esperar: el mensaje sale sin él y lo dice', async () => {
  await abrirApp(async (pagina) => {
    await conPlugins(pagina, [...delPaquete('mails'), propio('mio-a', 'Aa', 10, { activo: true })]);
    const inicio = Date.now();
    const pedido = await mandar(pagina, 'hola');
    assert.ok(Date.now() - inicio < 7000);
    assert.deepEqual(pedido.plugins.map((p) => p.nombre), ['Aa']);
    await aviso(pagina, 'Este mensaje fue sin Mails y mensajes: no pude cargarlo.');
  }, { antes: (p) => p.route('**/plugins/mails/SKILL.md', () => {}) });
});

test('en el celular: con uno se lee su nombre, con varios "N plugins" abre el +; Mandar y Auto no se achican', async () => {
  const ids = ['tutor', 'resumen', 'mails', 'plan', 'fichas', 'corrector', 'informes', 'marca'];
  for (const ancho of [390, 320]) {
    await abrirApp(async (pagina) => {
      for (const n of [1, 2, 4, 8]) {
        await sembrar(pagina, ids.map((id, i) => ({ id, origen: 'quantum', instalado: true, activo: i < n })));
        await pagina.reload();
        await listo(pagina);
        await pagina.waitForFunction((k) => document.querySelectorAll('#activos .pastilla').length === k, n);
        const donde = `${ancho} px con ${n}`;
        const m = await pagina.evaluate(() => {
          const caja = (q) => { const b = document.querySelector(q).getBoundingClientRect(); return { x: b.left, w: b.width, h: b.height, d: b.right }; };
          const auto = document.querySelector('#modelo-texto');
          return { mandar: caja('#mandar'), activos: caja('#activos'), caja: caja('#caja'), autoEntero: auto.offsetWidth > 20 && auto.scrollWidth <= auto.clientWidth, scroll: document.documentElement.scrollWidth };
        });
        assert.deepEqual([m.mandar.w, m.mandar.h], [38, 38], donde);
        assert.ok(m.autoEntero, `Auto se lee: ${donde}`);
        assert.ok(m.activos.h <= 40, `una sola fila: ${donde}, ${m.activos.h}`);
        assert.ok(m.mandar.d <= m.caja.d && m.scroll <= ancho, donde);
        const varios = pagina.locator('#activos .pastilla-n');
        if (n === 1) {
          assert.equal(await varios.isVisible(), false);
          assert.ok((await pagina.locator('#activos .txt-p').boundingBox()).width >= 40, donde);
          assert.ok(await pagina.locator('#activos').getByRole('button', { name: 'Quitar Tutor paso a paso' }).isVisible());
        } else {
          assert.equal((await varios.textContent()).trim(), `${n} plugins`);
          assert.equal(await pagina.locator('#activos .pastilla:visible').count(), 0);
          assert.match(await varios.getAttribute('aria-label'), /^\d plugins activos: .*Tutor paso a paso/);
        }
      }
      // La pastilla abre el +; apagando desde ahí hasta que queda uno, vuelve a leerse el nombre.
      await pagina.locator('#activos .pastilla-n').tap();
      await pagina.locator('#flota:popover-open').waitFor();
      for (const id of ids.slice(1)) await pagina.locator(`#flota [data-accion="${id}"]`).tap();
      await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
      await pagina.keyboard.press('Escape');
      assert.equal(await foco(pagina), 'b-mas', 'el foco no se pierde aunque la pastilla ya no esté');
      assert.ok(await pagina.locator('#activos .txt-p').isVisible());
    }, { ancho, alto: 844, contexto: { hasTouch: true, isMobile: true } });
  }
});

test('un borrador que llega cortado se completa con lo que hay y se avisa', async () => {
  const F = '```';
  const cuerpo = `# Recetas\n\n## Formato de salida\n${F}\nIngredientes\n${F}\n\n## Qué no hacer\n- no inventes`;
  const archivo = `---\nname: Recetas\ndescription: cuando cocino\n---\n\n${cuerpo}`;
  for (const [respuesta, dice] of [[`${F}markdown\n${archivo}\n${F}`, 'Listo. Revisalo'], [`${F}markdown\n${archivo}`, 'El borrador llegó cortado']]) {
    await abrirApp(async (pagina) => {
      await pagina.getByRole('button', { name: 'Crear plugin' }).click();
      const d = dialogo(pagina);
      await d.getByLabel('Contame qué querés que haga').fill('recetas');
      await d.getByRole('button', { name: 'Ayudame a escribirlo' }).click();
      await d.getByText(dice).waitFor();
      assert.equal(await d.getByLabel('Instrucciones').inputValue(), cuerpo);
    }, { hash: '#/plugins', respuesta });
  }
});

test('la vista previa avisa si pide correr comandos, y los errores de rama y de tamaño dicen qué hacer', async () => {
  await abrirApp(async (pagina) => {
    let respuesta = { json: { ...VISTA, plugins: [PLUGIN_GH({ instrucciones: 'Estado: !`git status`\n\nResumilo.' }), PLUGIN_GH({ id: 'gh-b', nombre: 'Otro', instrucciones: '¡Ojo! `git status` es un comando.' })] } };
    await pagina.route('**/api/plugins/github', (ruta) => ruta.fulfill(respuesta));
    const revisar = async () => {
      await dialogo(pagina).getByLabel('Link del repositorio').fill('https://github.com/ana/skills/tree/release/2');
      await dialogo(pagina).getByRole('button', { name: 'Revisar' }).click();
    };
    await pagina.getByRole('button', { name: 'Agregar desde GitHub' }).click();
    await revisar();
    const comandos = dialogo(pagina).getByText(/Pide correr comandos en una compu/);
    await comandos.first().waitFor();
    assert.equal(await comandos.count(), 1, 'solo en el que los pide');
    await dialogo(pagina).getByRole('button', { name: 'Probar otro link' }).click();
    respuesta = { status: 404, json: { error: 'rama', mensaje: 'x' } };
    await revisar();
    await dialogo(pagina).getByRole('alert').filter({ hasText: /rama tiene una barra/ }).waitFor();
    respuesta = { status: 422, json: { error: 'grande', mensaje: 'x' } };
    await revisar();
    await dialogo(pagina).getByRole('alert').filter({ hasText: /demasiado grande.*link de la carpeta/ }).waitFor();
  }, { hash: '#/plugins', permitidos: /Failed to load resource/ });
});

test('el interruptor del + cambia junto con la pastilla, sin esperar a que se guarde', async () => {
  await abrirApp(async (pagina) => {
    await pagina.evaluate(async () => {
      const { almacenDeLaApp } = await import('/js/almacen.js');
      (await almacenDeLaApp()).plugins.guardar = () => new Promise(() => {}); // un disco que no contesta
    });
    await abrirMas(pagina);
    await interruptor(pagina, 'Tutor paso a paso').click();
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 1);
    assert.equal(await interruptor(pagina, 'Tutor paso a paso').getAttribute('aria-checked'), 'true');
  });
});

test('sin colecciones de terceros, esa sección no se muestra', async () => {
  await abrirApp(async (pagina) => {
    await pagina.locator('.plug').first().waitFor();
    assert.equal(await pagina.locator('#pagina .terceros').count(), 0);
  }, {
    hash: '#/plugins',
    antes: (p) => p.route('**/plugins/indice.json', async (r) => r.fulfill({ json: { ...await (await r.fetch()).json(), terceros: [] } })),
  });
});

test('varios plugins que no entran se cuentan en un solo aviso, con todos los nombres', async () => {
  await abrirApp(async (pagina) => {
    // Al abrir: 11 prendidos, tres de más.
    const ocho = ['tutor', 'fichas', 'resumen', 'explicamelo', 'mails', 'corrector', 'informes', 'plan'];
    await conPlugins(pagina, [...delPaquete(...ocho), ...['Aa', 'Bb', 'Cc'].map((n, i) => propio(`mio-${i}`, n, 10, { activo: true, creado: i + 1 }))]);
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 8);
    await aviso(pagina, 'Aa, Bb y Cc quedaron apagados: podés usar hasta 8 plugins a la vez.');

    // "Usar ahora" con dos nuevos y los lugares ocupados.
    await pagina.locator('#barra [data-pagina="plugins"]').click();
    await simularGitHub(pagina, VISTA);
    await pagina.getByRole('button', { name: 'Agregar desde GitHub' }).click();
    await dialogo(pagina).getByLabel('Link del repositorio').fill(REPO);
    await pagina.keyboard.press('Enter');
    await dialogo(pagina).getByRole('button', { name: 'Instalar 2 plugins' }).click();
    await pagina.locator('#aviso').getByRole('button', { name: 'Usar ahora' }).click();
    await aviso(pagina, 'No prendí Poeta y Otro: podés usar hasta 8 plugins a la vez.');
  });
});

test('un mensaje al que le faltan plugins por dos motivos los nombra en un solo aviso', async () => {
  await abrirApp(async (pagina) => {
    await conPlugins(pagina, [...delPaquete('mails', 'corrector'), propio('mio-a', 'Aa', 11000, { activo: true }), propio('mio-b', 'Bb', 11000, { activo: true })]);
    await pagina.waitForFunction(() => document.querySelectorAll('#activos .pastilla').length === 4);
    await mandar(pagina, 'hola');
    await aviso(pagina, 'Este mensaje fue sin Mails y mensajes y Corrector de estilo: no pude cargarlos.');
  }, { antes: (p) => p.route(/plugins\/(mails|corrector)\/SKILL\.md/, (r) => r.abort()), permitidos: /Failed to load resource/ });
});
