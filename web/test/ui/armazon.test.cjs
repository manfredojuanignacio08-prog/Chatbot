'use strict';
// Armazón de la app: grilla, barra, vistas, inicio con el átomo, luz y tema.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { iniciarServidor } = require('./servidor.cjs');

// La misma CSP que va a tener el sitio publicado (Tarea 17): un estilo o script en línea
// aparece como error de consola.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; "
  + "font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

const m = (proveedor, modelo, nombre, empresa, para) => ({
  id: `${proveedor}:${modelo}`, proveedor, modelo, nombre, empresa, para,
  acepta: ['texto'], pesado: false, neuronas: 0,
});
const MODELOS = {
  proveedores: [],
  modelos: [
    m('groq', 'openai/gpt-oss-20b', 'GPT-OSS 20B', 'OpenAI', 'Respuestas rápidas del día a día'),
    m('groq', 'openai/gpt-oss-120b', 'GPT-OSS 120B', 'OpenAI', 'Pensar más: análisis, planes, código'),
    m('groq', 'qwen/qwen3.8-27b', 'Qwen 3.8', 'Alibaba', 'Texto e imágenes'),
    m('gemini', 'gemini-3.8-flash', 'Gemini 3.8 Flash', 'Google', 'Textos largos, PDF e imágenes'),
    m('cloudflare', 'deepseek', 'DeepSeek V4.1 Flash', 'DeepSeek', 'Razonar y programar'),
    m('cloudflare', 'mistral', 'Mistral Small 3.1', 'Mistral', 'Europeo, prolijo para escribir'),
    m('cloudflare', 'llama', 'Llama 4 Scout', 'Meta', 'Meta, texto e imágenes'),
    m('cloudflare', 'kimi', 'Kimi K2.6', 'Moonshot', 'Tareas largas y complejas'),
    m('cloudflare', 'glm', 'GLM 5.3', 'Z.ai', 'Código y agentes'),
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

// Abre la app real en "/" con /api/modelos simulado y la CSP del sitio.
async function abrirApp(fn, { ancho = 1280, alto = 860, contexto: opciones = {}, antes } = {}) {
  const contexto = await navegador.newContext({ viewport: { width: ancho, height: alto }, ...opciones });
  try {
    const pagina = await contexto.newPage();
    pagina.setDefaultTimeout(8000);
    const errores = [];
    pagina.on('console', (msj) => { if (msj.type() === 'error') errores.push(msj.text()); });
    pagina.on('pageerror', (err) => errores.push(err.message));
    await pagina.route('**/api/modelos', (ruta) => ruta.fulfill({ json: MODELOS }));
    await pagina.route((url) => url.pathname === '/', async (ruta) => {
      const respuesta = await ruta.fetch();
      await ruta.fulfill({ response: respuesta, headers: { ...respuesta.headers(), 'content-security-policy': CSP } });
    });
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
    await pagina.evaluate(() => { location.hash = '#/chat/abc'; });
    await pagina.waitForFunction(() => document.querySelector('#inicio').hidden);
    assert.equal(await visible(pagina, '#hilo'), true);
    assert.equal(await pagina.evaluate(() => document.querySelector('#abajo').contains(document.querySelector('#caja'))), true);
    await pagina.evaluate(() => { location.hash = '#/'; });
    await pagina.waitForFunction(() => !document.querySelector('#inicio').hidden);
    assert.equal(await pagina.evaluate(() => document.querySelector('#centro').contains(document.querySelector('#caja'))), true);
  });
});

test('abrirMenu se maneja con flechas, Enter y Escape y devuelve el foco', async () => {
  await abrirApp(async (pagina) => {
    const abrir = () => pagina.evaluate(async () => {
      const { abrirMenu } = await import('/js/flotantes.js');
      const boton = document.querySelector('[aria-label="Elegir IA"]');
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
    assert.equal(await pagina.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Elegir IA');

    await abrir();
    await pagina.waitForFunction(() => document.querySelector('#flota').matches(':popover-open'));
    await pagina.keyboard.press('Escape');
    assert.equal(await pagina.evaluate(() => window.__menu), null);
    assert.equal(await pagina.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Elegir IA');
    assert.equal(await pagina.getAttribute('[aria-label="Elegir IA"]', 'aria-expanded'), 'false');

    // Con un botón que abre el menú: tocarlo otra vez lo cierra, y un clic afuera también.
    await pagina.evaluate(async () => {
      const { abrirMenu } = await import('/js/flotantes.js');
      const boton = document.querySelector('[aria-label="Elegir IA"]');
      boton.addEventListener('click', () => { window.__menu = abrirMenu(boton, [{ accion: 'uno', texto: 'Uno' }]); });
    });
    const pildora = pagina.getByRole('button', { name: 'Elegir IA' });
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
