'use strict';
// Armazón de la app: grilla, barra, vistas, inicio con el átomo, luz y tema.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { iniciarServidor } = require('./servidor.cjs');
const { nuevoContexto } = require('./ayudas.cjs');

const m = (proveedor, modelo, nombre, empresa, para) => ({
  id: `${proveedor}:${modelo}`, proveedor, modelo, nombre, empresa, para,
  acepta: ['texto'], neuronas: 0,
});
const MODELOS = {
  proveedores: [],
  modelos: [
    m('groq', 'openai/gpt-oss-20b', 'GPT-OSS 20B', 'OpenAI', 'Respuestas rápidas del día a día'),
    m('groq', 'openai/gpt-oss-120b', 'GPT-OSS 120B', 'OpenAI', 'Pensar más: análisis, planes, código'),
    m('groq', 'qwen/qwen3.8-27b', 'Qwen 3.8', 'Alibaba', 'Texto e imágenes'),
    m('cloudflare', 'gemma', 'Gemma 4', 'Google', 'Google abierto, liviano'),
    m('cloudflare', 'mistral', 'Mistral Small 3.1', 'Mistral', 'Europeo, prolijo para escribir'),
    m('cloudflare', 'llama', 'Llama 4 Scout', 'Meta', 'Meta, texto e imágenes'),
    m('cloudflare', 'glm', 'GLM 4.7 Flash', 'Z.ai', 'Rápido, en muchos idiomas'),
    m('otra', 'rara', 'Modelo Raro', 'Rara', 'De una empresa sin color propio'),
  ],
};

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

// Abre la app real en "/" con /api/modelos y /api/cupo simulados y la CSP del sitio.
async function abrirApp(fn, { ancho = 1280, alto = 860, contexto: opciones = {}, antes } = {}) {
  const contexto = await nuevoContexto(navegador, { viewport: { width: ancho, height: alto }, ...opciones });
  try {
    const pagina = await contexto.newPage();
    pagina.setDefaultTimeout(8000);
    const errores = [];
    pagina.on('console', (msj) => { if (msj.type() === 'error') errores.push(msj.text()); });
    pagina.on('pageerror', (err) => errores.push(err.message));
    await pagina.route('**/api/modelos', (ruta) => ruta.fulfill({ json: MODELOS }));
    await pagina.route('**/api/cupo', (ruta) => ruta.fulfill({
      json: { mensaje: { usados: 0, limite: 40 } },
    }));
    if (antes) await antes(pagina);
    await pagina.goto(servidor.url + '/');
    await listo(pagina);
    return await fn(pagina, errores);
  } finally {
    await contexto.close();
  }
}

const listo = (pagina) => pagina.waitForFunction(() => document.querySelectorAll('#ias .ia').length > 0);

// Rectángulo de un elemento, redondeado.
const caja = (pagina, selector) => pagina.evaluate((s) => {
  const r = document.querySelector(s).getBoundingClientRect();
  return { x: Math.round(r.left), y: Math.round(r.top), ancho: Math.round(r.width), derecha: Math.round(r.right) };
}, selector);

const visible = (pagina, selector) => pagina.evaluate((s) => {
  const el = document.querySelector(s);
  return !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
}, selector);

test('index.html no tiene estilos, scripts ni manejadores en línea', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /<style/i);
  assert.doesNotMatch(html, /\sstyle\s*=/i);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  for (const [, atributos, cuerpo] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)) {
    assert.match(atributos, /\ssrc=/, 'todo script es un archivo externo');
    assert.equal(cuerpo.trim(), '');
  }
});

test('carga sin errores de consola', async () => {
  await abrirApp(async (pagina, errores) => {
    await pagina.waitForTimeout(600);
    assert.deepEqual(errores, []);
    assert.equal(await pagina.locator('h1').textContent(), 'Contame qué tenés que resolver');
    assert.equal(await pagina.locator('#ias .ia').count(), MODELOS.modelos.length);
    assert.equal(await pagina.getByRole('button', { name: 'Elegir IA' }).textContent(), 'Auto');
  });
});

test('Enfoque oculta la barra y la conversación ocupa todo el ancho; el indicador queda sobre el botón elegido; volver a Normal la muestra', async () => {
  await abrirApp(async (pagina) => {
    const barra = await caja(pagina, '#barra');
    assert.equal(barra.x, 0);
    assert.equal((await caja(pagina, '#principal')).x, barra.derecha);

    // Justo después del clic, sin esperar: aria-selected e indicador ya apuntan a Enfoque.
    const alInstante = await pagina.evaluate(() => {
      const boton = document.querySelector('[role="tab"][data-vista="enfoque"]');
      boton.click();
      const ind = document.querySelector('.indicador');
      return {
        elegido: boton.getAttribute('aria-selected'),
        x: ind.style.getPropertyValue('--x'), w: ind.style.getPropertyValue('--w'),
        esperadoX: boton.offsetLeft + 'px', esperadoW: boton.offsetWidth + 'px',
      };
    });
    assert.equal(alInstante.elegido, 'true');
    assert.equal(alInstante.x, alInstante.esperadoX);
    assert.equal(alInstante.w, alInstante.esperadoW);

    await pagina.waitForFunction(() => document.querySelector('#app').dataset.vista === 'enfoque');
    await pagina.waitForFunction(() => getComputedStyle(document.querySelector('#barra')).display === 'none');
    const principal = await caja(pagina, '#principal');
    assert.equal(principal.x, 0);
    assert.equal(principal.ancho, 1280);
    // Cuando termina de deslizarse, el indicador queda encima del botón elegido.
    await pagina.waitForFunction(() => {
      const a = document.querySelector('.indicador').getBoundingClientRect();
      const b = document.querySelector('[role="tab"][aria-selected="true"]').getBoundingClientRect();
      return Math.abs(a.left - b.left) < 1 && Math.abs(a.width - b.width) < 1;
    });
    assert.equal(await pagina.evaluate(() => document.querySelector('[role="tab"][aria-selected="true"]').dataset.vista), 'enfoque');

    await pagina.getByRole('tab', { name: 'Normal' }).click();
    await pagina.waitForFunction(() => getComputedStyle(document.querySelector('#barra')).display !== 'none');
    const barraOtraVez = await caja(pagina, '#barra');
    assert.equal(barraOtraVez.x, 0);
    assert.equal((await caja(pagina, '#principal')).x, barraOtraVez.derecha);
  });
});

test('las flechas mueven la vista elegida en el selector de vistas', async () => {
  await abrirApp(async (pagina) => {
    await pagina.getByRole('tab', { name: 'Normal' }).focus();
    await pagina.keyboard.press('ArrowRight');
    assert.equal(await pagina.evaluate(() => document.activeElement.dataset.vista), 'detallada');
    assert.equal(await pagina.evaluate(() => document.activeElement.getAttribute('aria-selected')), 'true');
    await pagina.waitForFunction(() => document.querySelector('#app').dataset.vista === 'detallada');
    await pagina.keyboard.press('ArrowLeft');
    await pagina.waitForFunction(() => document.querySelector('#app').dataset.vista === 'normal');
    assert.equal(await pagina.evaluate(() => document.activeElement.tabIndex), 0);
  });
});

test('la vista elegida se recuerda al recargar', async () => {
  await abrirApp(async (pagina) => {
    await pagina.getByRole('tab', { name: 'Detallada' }).click();
    await pagina.waitForFunction(() => document.querySelector('#app').dataset.vista === 'detallada');
    assert.equal(await pagina.evaluate(() => localStorage.getItem('quantum.vista')), 'detallada');
    await pagina.reload();
    await listo(pagina);
    assert.equal(await pagina.getAttribute('#app', 'data-vista'), 'detallada');
    assert.equal(await pagina.getAttribute('[role="tab"][data-vista="detallada"]', 'aria-selected'), 'true');
    await pagina.waitForFunction(() => {
      const a = document.querySelector('.indicador').getBoundingClientRect();
      const b = document.querySelector('[role="tab"][data-vista="detallada"]').getBoundingClientRect();
      return Math.abs(a.left - b.left) < 1 && Math.abs(a.width - b.width) < 1;
    });
  });
});

test('Ctrl+B pliega y despliega la barra', async () => {
  await abrirApp(async (pagina) => {
    assert.equal((await caja(pagina, '#barra')).ancho, 260);
    await pagina.keyboard.press('Control+b');
    await pagina.waitForFunction(() => document.querySelector('#barra').getBoundingClientRect().width === 64);
    assert.equal(await pagina.getAttribute('#app', 'data-barra'), 'plegada');
    // Plegada, cada botón conserva su nombre accesible.
    assert.equal(await pagina.getByRole('button', { name: 'Nuevo chat' }).count(), 1);
    assert.equal((await caja(pagina, '#principal')).x, 64);
    await pagina.keyboard.press('Control+b');
    await pagina.waitForFunction(() => document.querySelector('#barra').getBoundingClientRect().width === 260);
    assert.equal((await caja(pagina, '#principal')).x, 260);
  });
});

test('a 390 px la barra se abre como capa y Escape la cierra devolviendo el foco', async () => {
  await abrirApp(async (pagina) => {
    const cerrada = () => pagina.waitForFunction(() => document.querySelector('#barra').getBoundingClientRect().right <= 0);
    await cerrada();
    assert.equal(await pagina.evaluate(() => document.querySelector('#barra').inert), true);
    const abrir = pagina.getByRole('button', { name: 'Abrir la barra' });
    await abrir.click();
    await pagina.waitForFunction(() => document.querySelector('#barra').getBoundingClientRect().left >= 0);
    assert.equal(await visible(pagina, '#velo'), true);
    assert.equal(await pagina.evaluate(() => document.querySelector('#barra').contains(document.activeElement)), true);
    assert.equal(await pagina.evaluate(() => document.querySelector('#principal').inert), true);
    await pagina.keyboard.press('Escape');
    await cerrada();
    assert.equal(await pagina.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Abrir la barra');
    assert.equal(await pagina.evaluate(() => document.querySelector('#principal').inert), false);

    // Tocar el velo también la cierra.
    await abrir.click();
    await pagina.waitForFunction(() => document.querySelector('#barra').getBoundingClientRect().left >= 0);
    await pagina.mouse.click(370, 400);
    await cerrada();
  }, { ancho: 390, alto: 844 });
});

test('sin scroll horizontal a 390 y a 1280 px', async () => {
  for (const [ancho, alto] of [[390, 844], [1280, 860]]) {
    await abrirApp(async (pagina) => {
      await pagina.waitForTimeout(300);
      const r = await pagina.evaluate(() => ({
        doc: document.documentElement.scrollWidth, body: document.body.scrollWidth,
        charla: document.querySelector('#charla').scrollWidth - document.querySelector('#charla').clientWidth,
        vista: innerWidth,
      }));
      assert.ok(r.doc <= r.vista, `${ancho}: documento ${r.doc} > ${r.vista}`);
      assert.ok(r.body <= r.vista, `${ancho}: body ${r.body} > ${r.vista}`);
      assert.ok(r.charla <= 0, `${ancho}: la columna principal se desborda ${r.charla} px`);
    }, { ancho, alto });
  }
});

test('tocar la etiqueta de una IA la marca como elegida', async () => {
  await abrirApp(async (pagina) => {
    const etiqueta = pagina.locator('#ias .ia', { hasText: 'Mistral Small 3.1' });
    assert.equal(await etiqueta.evaluate((el) => el.style.getPropertyValue('--c')), 'var(--ia-mistral)');
    assert.equal(await pagina.locator('#ias .ia', { hasText: 'Modelo Raro' })
      .evaluate((el) => el.style.getPropertyValue('--c')), 'var(--ia-propia)');

    // Pasar por encima cambia la luz ambiente de la columna principal.
    await etiqueta.hover();
    await pagina.waitForFunction(() => document.querySelector('#principal').style.getPropertyValue('--amb') === 'var(--ia-mistral)');

    await etiqueta.click();
    assert.equal(await etiqueta.getAttribute('aria-pressed'), 'true');
    assert.equal(await pagina.locator('#ias .ia[aria-pressed="true"]').count(), 1);
    assert.equal(await pagina.getByRole('button', { name: 'Elegir IA' }).textContent(), 'Mistral Small 3.1');

    // Tocarla otra vez vuelve a Auto.
    await etiqueta.click();
    assert.equal(await etiqueta.getAttribute('aria-pressed'), 'false');
    assert.equal(await pagina.getByRole('button', { name: 'Elegir IA' }).textContent(), 'Auto');
  });
});

test('las sugerencias llenan la caja de escribir', async () => {
  await abrirApp(async (pagina) => {
    const mandar = pagina.getByRole('button', { name: 'Mandar' });
    assert.equal(await mandar.isDisabled(), true);
    await pagina.locator('.sugerencias button').first().click();
    const r = await pagina.evaluate(() => ({ valor: document.querySelector('#texto').value, foco: document.activeElement.id }));
    assert.ok(r.valor.length > 10);
    assert.equal(r.foco, 'texto');
    assert.equal(await mandar.isDisabled(), false);
  });
});

// Pone una tarjeta .inclina en la columna principal, mueve el puntero sobre ella y devuelve sus variables.
const probarLuz = (pagina) => pagina.evaluate(async () => {
  const tarjeta = document.createElement('div');
  tarjeta.className = 'inclina luz';
  tarjeta.textContent = 'tarjeta';
  document.querySelector('#hilo').before(tarjeta);
  const r = tarjeta.getBoundingClientRect();
  const mover = (el, pointerType, x, y) => el.dispatchEvent(new PointerEvent('pointermove', {
    bubbles: true, pointerType, clientX: x, clientY: y,
  }));
  const cuadro = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  const mesa = document.querySelector('.mesa');
  const leer = () => ({
    mx: tarjeta.style.getPropertyValue('--mx'), rx: tarjeta.style.getPropertyValue('--rx'),
    gx: mesa.style.getPropertyValue('--gx'),
  });
  await cuadro();
  const antes = leer();
  mover(tarjeta, 'touch', r.left + 5, r.top + 5);
  await cuadro();
  const tacto = leer();
  mover(tarjeta, 'mouse', r.left + 5, r.top + 5);
  await cuadro();
  return { antes, tacto, mouse: leer() };
});

test('la luz sigue al puntero fino, inclina tarjetas y no reacciona al tacto', async () => {
  await abrirApp(async (pagina) => {
    const r = await probarLuz(pagina);
    assert.deepEqual(r.tacto, r.antes);
    assert.equal(r.tacto.mx, '');
    assert.equal(r.mouse.mx, '5px');
    assert.match(r.mouse.rx, /^-?\d+(\.\d+)?deg$/);
    assert.ok(Math.abs(parseFloat(r.mouse.rx)) <= 3.5);
    assert.match(r.mouse.gx, /px$/);
  });
  await abrirApp(async (pagina) => {
    const r = await probarLuz(pagina);
    assert.equal(r.mouse.mx, '5px');
    assert.equal(r.mouse.rx, '', 'con reducir movimiento no se inclina');
  }, { contexto: { reducedMotion: 'reduce' } });
});

// Cuenta los cuadros que dibuja el átomo (cada cuadro empieza con clearRect).
const contarCuadros = (pagina) => pagina.addInitScript(() => {
  window.__cuadros = 0;
  const borrar = CanvasRenderingContext2D.prototype.clearRect;
  CanvasRenderingContext2D.prototype.clearRect = function (...args) {
    if (this.canvas && this.canvas.id === 'atomo') window.__cuadros++;
    return borrar.apply(this, args);
  };
});

test('con reducedMotion el átomo dibuja un cuadro y no sigue animando', async () => {
  await abrirApp(async (pagina) => {
    await pagina.waitForFunction(() => window.__cuadros >= 1);
    await pagina.waitForTimeout(400);
    const antes = await pagina.evaluate(() => window.__cuadros);
    await pagina.waitForTimeout(800);
    const despues = await pagina.evaluate(() => window.__cuadros);
    assert.equal(despues, antes);
    // El cuadro tiene algo dibujado.
    const pintado = await pagina.evaluate(() => {
      const c = document.querySelector('#atomo');
      const datos = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      for (let i = 3; i < datos.length; i += 4) if (datos[i] > 0) return true;
      return false;
    });
    assert.equal(pintado, true);
  }, { contexto: { reducedMotion: 'reduce' }, antes: contarCuadros });
});

test('el átomo se duerme a los 30 s sin actividad y vuelve a girar con cualquier movimiento', async () => {
  await abrirApp(async (pagina) => {
    await pagina.clock.runFor(20000);
    const cuadros = () => pagina.evaluate(() => window.__cuadros);
    const avanza = async (ms) => {
      const antes = await cuadros();
      await pagina.clock.runFor(ms);
      return (await cuadros()) - antes;
    };
    assert.ok(await avanza(1000) > 10, 'a los 20 s sigue');
    await pagina.clock.runFor(16000); // pasa los 30 s y se frena de a poco
    assert.equal(await avanza(3000), 0);
    await pagina.mouse.move(300, 300);
    assert.ok(await avanza(1000) > 10, 'despierta con el puntero');
    await pagina.clock.runFor(36000);
    assert.equal(await avanza(1000), 0);
    await pagina.keyboard.press('Shift');
    assert.ok(await avanza(1000) > 10, 'despierta con el teclado');
    // Con la pestaña oculta también se frena.
    await pagina.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await pagina.clock.runFor(100);
    assert.equal(await avanza(1000), 0);
  }, { antes: async (pagina) => { await pagina.clock.install(); await contarCuadros(pagina); } });
});

test('sin reducir movimiento el átomo sigue animando, y se detiene con el reducir movimiento de la app', async () => {
  await abrirApp(async (pagina) => {
    await pagina.waitForFunction(() => window.__cuadros >= 1);
    const antes = await pagina.evaluate(() => window.__cuadros);
    await pagina.waitForFunction((n) => window.__cuadros > n + 10, antes);

    await pagina.evaluate(async () => (await import('/js/app.js')).ponerMovimiento(true));
    assert.equal(await pagina.getAttribute('html', 'data-movimiento'), 'reducido');
    assert.equal(await pagina.evaluate(() => localStorage.getItem('quantum.movimiento')), 'reducido');
    await pagina.waitForTimeout(200);
    const quieto = await pagina.evaluate(() => window.__cuadros);
    await pagina.waitForTimeout(600);
    assert.equal(await pagina.evaluate(() => window.__cuadros), quieto);

    await pagina.evaluate(async () => (await import('/js/app.js')).ponerMovimiento(false));
    await pagina.waitForFunction((n) => window.__cuadros > n + 10, quieto);
  }, { antes: contarCuadros });
});

test('el modo oscuro de data-tema cambia el fondo', async () => {
  await abrirApp(async (pagina) => {
    assert.equal(await pagina.getAttribute('html', 'data-tema'), 'oscuro');
    assert.equal(await pagina.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(13, 15, 30)');
    await pagina.evaluate(async () => (await import('/js/app.js')).ponerTema('claro'));
    assert.equal(await pagina.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(255, 255, 255)');
    assert.equal(await pagina.evaluate(() => localStorage.getItem('quantum.tema')), 'claro');
  }, {
    contexto: { colorScheme: 'light' },
    antes: (pagina) => pagina.addInitScript(() => {
      if (!sessionStorage.getItem('ya')) { sessionStorage.setItem('ya', '1'); localStorage.setItem('quantum.tema', 'oscuro'); }
    }),
  });
});

test('las rutas #/ y #/chat/<id> cambian entre el inicio y la conversación', async () => {
  await abrirApp(async (pagina) => {
    assert.equal(await visible(pagina, '#inicio'), true);
    // Un chat guardado (uno que no existe vuelve al inicio: lo prueba chat.test.cjs).
    await pagina.evaluate(async () => {
      const { abrirAlmacen } = await import('/js/almacen.js');
      await (await abrirAlmacen()).chats.guardar({ id: 'abc', proyectoId: null, titulo: 'Un chat', fijado: false,
        mensajes: [{ id: 'm', rol: 'usuario', texto: 'hola', fecha: 1 }], creado: 1, actualizado: 1 });
    });
    await pagina.evaluate(() => { location.hash = '#/chat/abc'; });
    await pagina.waitForFunction(() => document.querySelector('#inicio').hidden);
    await pagina.waitForFunction(() => document.querySelectorAll('#hilo .msg').length === 1);
    assert.equal(await visible(pagina, '#hilo'), true);
    assert.equal(await pagina.evaluate(() => document.querySelector('#abajo').contains(document.querySelector('#caja'))), true);
    await pagina.evaluate(() => { location.hash = '#/'; });
    await pagina.waitForFunction(() => !document.querySelector('#inicio').hidden);
    assert.equal(await pagina.evaluate(() => document.querySelector('#centro').contains(document.querySelector('#caja'))), true);
  });
});

test('abrirMenu se maneja con flechas, Enter y Escape y devuelve el foco', async () => {
  await abrirApp(async (pagina) => {
    // Un botón propio de la prueba: la píldora de la caja ya abre el selector de verdad.
    await pagina.evaluate(() => {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = 'b-prueba';
      b.textContent = 'Prueba';
      b.setAttribute('aria-label', 'Botón de prueba');
      document.querySelector('.der').prepend(b);
    });
    const abrir = () => pagina.evaluate(async () => {
      const { abrirMenu } = await import('/js/flotantes.js');
      const boton = document.querySelector('#b-prueba');
      boton.focus();
      window.__menu = abrirMenu(boton, [
        { accion: 'uno', texto: 'Uno', icono: 'copiar' },
        { separador: true },
        { accion: 'dos', texto: 'Dos', detalle: 'Con detalle' },
      ]);
    });
    await abrir();
    await pagina.waitForFunction(() => document.querySelector('#flota').matches(':popover-open'));
    assert.equal(await pagina.evaluate(() => document.activeElement.textContent), 'Uno');
    await pagina.keyboard.press('ArrowDown');
    await pagina.keyboard.press('Enter');
    assert.equal(await pagina.evaluate(() => window.__menu), 'dos');
    assert.equal(await pagina.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Botón de prueba');

    await abrir();
    await pagina.waitForFunction(() => document.querySelector('#flota').matches(':popover-open'));
    await pagina.keyboard.press('Escape');
    assert.equal(await pagina.evaluate(() => window.__menu), null);
    assert.equal(await pagina.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Botón de prueba');
    assert.equal(await pagina.getAttribute('#b-prueba', 'aria-expanded'), 'false');

    // Con un botón que abre el menú: tocarlo otra vez lo cierra, y un clic afuera también.
    await pagina.evaluate(async () => {
      const { abrirMenu } = await import('/js/flotantes.js');
      const boton = document.querySelector('#b-prueba');
      boton.addEventListener('click', () => { window.__menu = abrirMenu(boton, [{ accion: 'uno', texto: 'Uno' }]); });
    });
    const pildora = pagina.getByRole('button', { name: 'Botón de prueba' });
    await pildora.click();
    await pagina.waitForFunction(() => document.querySelector('#flota').matches(':popover-open'));
    await pildora.click();
    assert.equal(await pagina.evaluate(() => window.__menu), null);
    assert.equal(await pagina.evaluate(() => document.querySelector('#flota').matches(':popover-open')), false);
    await pildora.click();
    await pagina.waitForFunction(() => document.querySelector('#flota').matches(':popover-open'));
    await pagina.mouse.click(1180, 400);
    assert.equal(await pagina.evaluate(() => window.__menu), null);
    assert.equal(await pagina.evaluate(() => document.querySelector('#flota').matches(':popover-open')), false);

    // aviso con deshacer
    await pagina.evaluate(async () => {
      const { aviso } = await import('/js/flotantes.js');
      aviso('Chat eliminado', { deshacer: () => { window.__deshecho = true; } });
    });
    await pagina.getByRole('button', { name: 'Deshacer' }).click();
    assert.equal(await pagina.evaluate(() => window.__deshecho), true);
  });
});

// ---- arreglos de la revisión ----

test('dos cambios de vista seguidos (en la misma tarea) terminan coherentes', async () => {
  await abrirApp(async (pagina) => {
    const estadoVista = () => pagina.evaluate(() => ({
      app: document.querySelector('#app').dataset.vista,
      pestana: document.querySelector('[role="tab"][aria-selected="true"]').dataset.vista,
      guardada: localStorage.getItem('quantum.vista'),
      barra: getComputedStyle(document.querySelector('#barra')).display !== 'none',
    }));
    const tocar = (a, b) => pagina.evaluate(([x, y]) => {
      document.querySelector(`[role="tab"][data-vista="${x}"]`).click();
      document.querySelector(`[role="tab"][data-vista="${y}"]`).click();
    }, [a, b]);

    await tocar('enfoque', 'normal');
    await pagina.waitForTimeout(600);
    assert.deepEqual(await estadoVista(), { app: 'normal', pestana: 'normal', guardada: 'normal', barra: true });

    await tocar('enfoque', 'detallada');
    await pagina.waitForTimeout(600);
    assert.deepEqual(await estadoVista(), { app: 'detallada', pestana: 'detallada', guardada: 'detallada', barra: true });

    await tocar('normal', 'enfoque');
    await pagina.waitForTimeout(600);
    assert.deepEqual(await estadoVista(), { app: 'enfoque', pestana: 'enfoque', guardada: 'enfoque', barra: false });

    // Con las flechas: derecha e izquierda en la misma tarea vuelven a la de partida.
    await tocar('enfoque', 'normal');
    await pagina.waitForTimeout(600);
    await pagina.evaluate(() => {
      const tecla = (key) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      document.querySelector('[role="tab"][data-vista="normal"]').focus();
      tecla('ArrowRight');
      tecla('ArrowLeft');
    });
    await pagina.waitForTimeout(600);
    assert.deepEqual(await estadoVista(), { app: 'normal', pestana: 'normal', guardada: 'normal', barra: true });
  });
});

test('cambios rápidos de vista y Ctrl+B no dejan errores, y dos Ctrl+B seguidos vuelven al principio', async () => {
  await abrirApp(async (pagina, errores) => {
    // Elegir una vista y apretar Ctrl+B enseguida: dos transiciones que se pisan.
    for (const vista of ['detallada', 'normal']) {
      await pagina.evaluate((v) => {
        document.querySelector(`[role="tab"][data-vista="${v}"]`).click();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }));
      }, vista);
    }
    await pagina.getByRole('tab', { name: 'Normal' }).focus();
    await pagina.keyboard.press('ArrowRight');
    await pagina.keyboard.press('ArrowRight');
    await pagina.waitForTimeout(800);
    assert.deepEqual(errores, []);

    // Dos Ctrl+B en la misma tarea dejan la barra como estaba (en Normal: en Enfoque Ctrl+B vuelve a Normal).
    await pagina.getByRole('tab', { name: 'Normal' }).click();
    await pagina.waitForFunction(() => document.querySelector('#app').dataset.vista === 'normal');
    const antes = await pagina.evaluate(() => ({
      barra: document.querySelector('#app').dataset.barra ?? null, guardada: localStorage.getItem('quantum.barra'),
    }));
    await pagina.evaluate(() => {
      for (let k = 0; k < 2; k++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }));
    });
    await pagina.waitForTimeout(600);
    const despues = await pagina.evaluate(() => ({
      barra: document.querySelector('#app').dataset.barra ?? null, guardada: localStorage.getItem('quantum.barra'),
    }));
    assert.deepEqual(despues, antes);
    assert.deepEqual(errores, []);
  });
});

test('Ctrl+B en Enfoque vuelve a Normal y muestra la barra, sin trabar la página', async () => {
  // Celular (700 px): la barra se abre como capa; Escape la cierra y la caja se puede usar.
  await abrirApp(async (pagina) => {
    await pagina.getByRole('tab', { name: 'Enfoque' }).click();
    await pagina.waitForFunction(() => document.querySelector('#app').dataset.vista === 'enfoque');
    await pagina.keyboard.press('Control+b');
    await pagina.waitForFunction(() => document.querySelector('#app').dataset.vista === 'normal');
    await pagina.waitForFunction(() => document.querySelector('#barra').getBoundingClientRect().left >= 0);
    assert.equal(await visible(pagina, '#barra'), true);
    assert.equal(await visible(pagina, '#velo'), true);
    assert.equal(await pagina.evaluate(() => document.querySelector('#barra').contains(document.activeElement)), true);
    await pagina.keyboard.press('Escape');
    await pagina.waitForFunction(() => !document.querySelector('#principal').inert);
    await pagina.locator('#texto').click();
    await pagina.keyboard.type('hola');
    assert.equal(await pagina.inputValue('#texto'), 'hola');
  }, { ancho: 700, alto: 800 });

  // Compu: vuelve a Normal y la barra se ve desplegada, sin guardar "plegada".
  await abrirApp(async (pagina) => {
    await pagina.getByRole('tab', { name: 'Enfoque' }).click();
    await pagina.waitForFunction(() => document.querySelector('#app').dataset.vista === 'enfoque');
    await pagina.keyboard.press('Control+b');
    await pagina.waitForFunction(() => document.querySelector('#app').dataset.vista === 'normal');
    await pagina.waitForFunction(() => document.querySelector('#barra').getBoundingClientRect().width === 260);
    assert.equal(await pagina.evaluate(() => localStorage.getItem('quantum.barra')), null);
    assert.equal(await pagina.evaluate(() => document.querySelector('#principal').inert), false);
  });
});

test('el aviso no se va mientras tiene el foco, y al irse no queda nada que se pueda tocar', async () => {
  await abrirApp(async (pagina) => {
    await pagina.clock.install();
    await pagina.evaluate(async () => {
      const { aviso } = await import('/js/flotantes.js');
      aviso('Chat eliminado', { deshacer: () => { window.__deshecho = true; } });
    });
    await pagina.getByRole('button', { name: 'Deshacer' }).focus();
    await pagina.clock.fastForward(10000);
    assert.equal(await pagina.evaluate(() => document.querySelector('#aviso').classList.contains('ver')), true);
    assert.equal(await pagina.evaluate(() => document.activeElement.textContent), 'Deshacer');

    await pagina.locator('#texto').focus();
    await pagina.clock.fastForward(10000);
    await pagina.clock.fastForward(1000); // la salida (fundido) termina y el aviso se vacía
    const r = await pagina.evaluate(() => ({
      ver: document.querySelector('#aviso').classList.contains('ver'),
      botones: document.querySelectorAll('#aviso button').length,
      contenido: document.querySelector('#aviso').textContent,
    }));
    assert.deepEqual(r, { ver: false, botones: 0, contenido: '' });
    assert.equal(await pagina.evaluate(() => window.__deshecho), undefined);

    // El puntero encima también lo frena.
    await pagina.evaluate(async () => {
      const { aviso } = await import('/js/flotantes.js');
      aviso('Movido a Trabajo');
    });
    await pagina.locator('#aviso').hover();
    await pagina.clock.fastForward(10000);
    assert.equal(await pagina.evaluate(() => document.querySelector('#aviso').classList.contains('ver')), true);
    await pagina.mouse.move(5, 5);
    await pagina.clock.fastForward(10000);
    await pagina.clock.fastForward(1000);
    assert.equal(await pagina.evaluate(() => document.querySelector('#aviso').textContent), '');

    // Deshacer con el foco adentro: el foco vuelve a la caja, no se pierde.
    await pagina.evaluate(async () => {
      const { aviso } = await import('/js/flotantes.js');
      aviso('Chat archivado', { deshacer: () => { window.__deshecho = true; } });
    });
    await pagina.getByRole('button', { name: 'Deshacer' }).focus();
    await pagina.keyboard.press('Enter');
    assert.equal(await pagina.evaluate(() => window.__deshecho), true);
    assert.equal(await pagina.evaluate(() => document.activeElement.id), 'texto');
  });
});

test('tocar Deshacer o cambiar el aviso con el foco puesto por el puntero no lleva el foco a la caja', async () => {
  await abrirApp(async (pagina) => {
    // Con el dedo: Deshacer suelta el foco (en el celular, el foco en la caja abriría el teclado).
    await pagina.evaluate(async () => {
      const { aviso } = await import('/js/flotantes.js');
      aviso('Chat archivado', { deshacer: () => { window.__deshecho = true; } });
    });
    await pagina.getByRole('button', { name: 'Deshacer' }).tap();
    assert.equal(await pagina.evaluate(() => window.__deshecho), true);
    assert.equal(await pagina.evaluate(() => document.activeElement === document.body), true);

    // Con el mouse apretado sobre Deshacer (foco sin :focus-visible), un aviso nuevo tampoco va a la caja.
    await pagina.evaluate(async () => {
      const { aviso } = await import('/js/flotantes.js');
      aviso('Chat movido', { deshacer: () => {} });
    });
    await pagina.getByRole('button', { name: 'Deshacer' }).hover();
    await pagina.mouse.down();
    assert.equal(await pagina.evaluate(() => document.activeElement.textContent), 'Deshacer');
    await pagina.evaluate(async () => {
      const { aviso } = await import('/js/flotantes.js');
      aviso('Otro aviso');
    });
    assert.notEqual(await pagina.evaluate(() => document.activeElement.id), 'texto');
    await pagina.mouse.up();
  }, { ancho: 390, alto: 844, contexto: { hasTouch: true } });
});

test('en la capa del celular, un botón que abre un menú no cierra la barra', async () => {
  await abrirApp(async (pagina) => {
    await pagina.getByRole('button', { name: 'Abrir la barra' }).click();
    await pagina.waitForFunction(() => document.querySelector('#barra').getBoundingClientRect().left >= 0);
    await pagina.evaluate(() => {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = 'menu-de-chat';
      b.setAttribute('aria-haspopup', 'menu');
      b.textContent = '⋯';
      document.querySelector('#lista').append(b);
    });
    await pagina.locator('#menu-de-chat').click();
    assert.equal(await pagina.evaluate(() => document.querySelector('#app').hasAttribute('data-barra-abierta')), true);
    await pagina.locator('#barra [data-pagina="chats"]').click();
    assert.equal(await pagina.evaluate(() => document.querySelector('#app').hasAttribute('data-barra-abierta')), false);
  }, { ancho: 390, alto: 844 });
});

test('el latido del átomo pasa por todas las IAs, sea cual sea su cantidad', async () => {
  await abrirApp(async (pagina) => {
    const faltan = await pagina.evaluate(async () => {
      const { pasoDeLatido } = await import('/js/atomo.js');
      const malos = [];
      for (let n = 1; n <= 30; n++) {
        const paso = pasoDeLatido(n);
        const vistos = new Set();
        let i = 0;
        for (let k = 0; k < n; k++) { vistos.add(i); i = (i + paso) % n; }
        if (vistos.size !== n) malos.push(n);
      }
      return malos;
    });
    assert.deepEqual(faltan, []);
  });
});

test('el globo del átomo no mide la página en cada cuadro', async () => {
  await abrirApp(async (pagina) => {
    await pagina.evaluate(() => {
      window.__lecturas = 0;
      const contar = (el, prop, proto) => {
        const original = Object.getOwnPropertyDescriptor(proto, prop).get;
        Object.defineProperty(el, prop, { configurable: true, get() { window.__lecturas++; return original.call(this); } });
      };
      contar(document.querySelector('#globo'), 'offsetWidth', HTMLElement.prototype);
      contar(document.querySelector('#lienzo'), 'clientWidth', Element.prototype);
    });
    await pagina.locator('#ias .ia', { hasText: 'GLM 4.7 Flash' }).hover();
    await pagina.waitForFunction(() => document.querySelector('#globo').classList.contains('ver'));
    await pagina.waitForTimeout(600); // decenas de cuadros con la IA resaltada
    assert.ok(await pagina.evaluate(() => window.__lecturas) <= 2, 'a lo sumo una medida al cambiar de IA');
  });
});

const comoMac = (pagina) => pagina.addInitScript(() => {
  Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' });
  Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => ({ platform: 'macOS' }) });
});

test('los atajos dicen Ctrl, o ⌘ en una Mac', async () => {
  await abrirApp(async (pagina) => {
    assert.equal(await pagina.textContent('#b-buscar kbd'), 'Ctrl K');
    assert.equal(await pagina.getAttribute('#b-plegar', 'title'), 'Plegar la barra (Ctrl B)');
    assert.match(await pagina.getAttribute('#b-plegar', 'aria-keyshortcuts'), /Control\+B/);
  });
  await abrirApp(async (pagina) => {
    assert.equal(await pagina.textContent('#b-buscar kbd'), '⌘ K');
    assert.equal(await pagina.textContent('#b-nuevo kbd'), '⌘ ⇧ O');
    assert.equal(await pagina.getAttribute('#b-plegar', 'title'), 'Plegar la barra (⌘ B)');
    assert.match(await pagina.getAttribute('#b-plegar', 'aria-keyshortcuts'), /Meta\+B/);
    // En la Mac, ⌘B también pliega la barra.
    await pagina.keyboard.press('Meta+b');
    await pagina.waitForFunction(() => document.querySelector('#barra').getBoundingClientRect().width === 64);
  }, { antes: comoMac });
});

test('la Q del favicon cambia de tinta en modo oscuro', () => {
  const svg = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'favicon.svg'), 'utf8');
  assert.match(svg, /@media\s*\(prefers-color-scheme:\s*dark\)/);
  assert.match(svg, /#ECEEFA/i);
});

test('la Q del favicon tiene la tinta clara en atributos: se ve aunque la CSP bloquee su <style>', () => {
  const svg = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'favicon.svg'), 'utf8');
  assert.match(svg, /<circle class="trazo"[^>]*\sstroke="#14162B"/);
  assert.match(svg, /<circle class="relleno"[^>]*\sfill="#14162B"/);
  // El <style> solo cambia la tinta en modo oscuro: afuera del @media no pone colores.
  const estilo = /<style>([\s\S]*?)<\/style>/.exec(svg)[1];
  const fueraDelMedia = estilo.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  assert.doesNotMatch(fueraDelMedia, /#[0-9a-f]{3,6}/i);
});
