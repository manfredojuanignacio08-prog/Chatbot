'use strict';
// La Bienvenida, las páginas fijas (Cómo funciona, Términos, Privacidad y la 404) y los encabezados
// de seguridad. Lo que dicen los textos legales se compara con el código, para que no se separen.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { iniciarServidor } = require('./servidor.cjs');
const { nuevoContexto, TERMINOS_DEL } = require('./ayudas.cjs');

const RAIZ = path.resolve(__dirname, '..', '..');
const PUBLICO = path.join(RAIZ, 'public');
const CUPO = { mensaje: { usados: 3, limite: 40 } };
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; "
  + "font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

const PAGINAS = [
  { ruta: '/como-funciona/', h1: 'Cómo funciona Quantum' },
  { ruta: '/terminos/', h1: 'Términos y condiciones' },
  { ruta: '/privacidad/', h1: 'Política de privacidad' },
];
const NO_EXISTE = '/no-existe/para-nada';

let servidor;
let navegador;
let modelos; // src/modelos.js
let cupo; // src/cupo.js

const importar = (ruta) => import(pathToFileURL(path.join(RAIZ, ruta)).href);
const archivoDe = (ruta) => fs.readFileSync(path.join(PUBLICO, ruta, 'index.html'), 'utf8');

before(async () => {
  modelos = await importar('src/modelos.js');
  cupo = await importar('src/cupo.js');
  servidor = await iniciarServidor();
  navegador = await chromium.launch();
});

after(async () => {
  await navegador?.close();
  await servidor?.cerrar();
});

// Abre una dirección del sitio con /api simulado. errores junta los de consola (la CSP avisa ahí).
async function abrir(ruta, fn, {
  ancho = 1280, alto = 860, tema, reducido = true, aceptado = true, guardado = {}, antes,
} = {}) {
  const contexto = await nuevoContexto(navegador, {
    viewport: { width: ancho, height: alto }, deviceScaleFactor: 1, reducedMotion: reducido ? 'reduce' : 'no-preference',
    ...(tema ? { colorScheme: tema } : {}),
  }, { aceptado });
  try {
    await contexto.route('**/api/modelos', (r) => r.fulfill({ json: modelos.catalogoPublico() }));
    await contexto.route('**/api/cupo', (r) => r.fulfill({ json: CUPO }));
    const pagina = await contexto.newPage();
    pagina.setDefaultTimeout(8000);
    const errores = [];
    pagina.on('console', (msj) => { if (msj.type() === 'error') errores.push(msj.text()); });
    pagina.on('pageerror', (err) => errores.push(err.message));
    if (Object.keys(guardado).length) {
      await pagina.addInitScript((g) => { for (const [k, v] of Object.entries(g)) localStorage.setItem(k, v); }, guardado);
    }
    if (antes) await antes(pagina);
    const respuesta = await pagina.goto(servidor.url + ruta);
    if (new URL(pagina.url()).pathname === '/') await listo(pagina);
    return await fn(pagina, { errores, respuesta, contexto });
  } finally {
    await contexto.close();
  }
}

const listo = (pagina) => pagina.waitForFunction(() => document.querySelectorAll('#ias .ia').length > 0);
const abierta = (pagina, id = 'bienvenida') => pagina.evaluate((x) => document.getElementById(x)?.open === true, id);
const sinScrollHorizontal = (pagina) => pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth
  && [...document.querySelectorAll('body *')].every((e) => {
    const r = e.getBoundingClientRect();
    return !r.width || e.closest('svg, .desliza') || (r.left >= -0.5 && r.right <= innerWidth + 0.5);
  }));

// Los textos con menos contraste que AA (4,5) contra el fondo opaco que tienen atrás.
const pocoContraste = (pagina, raiz) => pagina.evaluate((sel) => {
  const lienzo = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (color) => {
    lienzo.clearRect(0, 0, 1, 1);
    lienzo.fillStyle = color;
    lienzo.fillRect(0, 0, 1, 1);
    return [...lienzo.getImageData(0, 0, 1, 1).data];
  };
  const luz = ([r, g, b]) => {
    const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * x + 0.7152 * y + 0.0722 * z;
  };
  const malos = [];
  const paseo = document.createTreeWalker(document.querySelector(sel), NodeFilter.SHOW_TEXT);
  while (paseo.nextNode()) {
    const e = paseo.currentNode.parentElement;
    if (!paseo.currentNode.data.trim() || !e.getClientRects().length || e.closest('button:disabled, .solo-lector')) continue;
    let detras = e;
    let fondo = [0, 0, 0, 0];
    while (detras && fondo[3] < 255) {
      fondo = rgba(getComputedStyle(detras).backgroundColor);
      detras = detras.parentElement;
    }
    const [a, b] = [luz(rgba(getComputedStyle(e).color)), luz(fondo)].sort((x, y) => y - x);
    const contraste = (a + 0.05) / (b + 0.05);
    if (contraste < 4.5) malos.push(`${contraste.toFixed(2)} ${paseo.currentNode.data.trim().slice(0, 40)}`);
  }
  return malos;
}, raiz);

// ---- Bienvenida ----

test('la bienvenida aparece la primera vez y Empezar se habilita con la casilla', async () => {
  await abrir('/', async (pagina, { errores }) => {
    const dialogo = pagina.getByRole('dialog', { name: 'Te damos la bienvenida a Quantum' });
    await dialogo.waitFor();
    const casilla = dialogo.getByRole('checkbox', { name: /^Tengo 18 años o más, y leí y acepto los Términos y condiciones y la Política de privacidad\.$/ });
    const empezar = dialogo.getByRole('button', { name: 'Empezar' });
    assert.equal(await casilla.isChecked(), false);
    assert.equal(await empezar.isDisabled(), true);
    await casilla.check();
    assert.equal(await empezar.isDisabled(), false);
    await casilla.uncheck();
    assert.equal(await empezar.isDisabled(), true);
    assert.equal(await pagina.evaluate(() => localStorage.getItem('quantum.acepto')), null, 'nada se guarda antes de Empezar');
    assert.match(await dialogo.textContent(), /una o más empresas de IA/);
    assert.equal(await dialogo.getByRole('checkbox').count(), 1);
    assert.deepEqual(errores, []);
  }, { aceptado: false });
});

test('después de aceptar no vuelve a aparecer', async () => {
  await abrir('/', async (pagina) => {
    await pagina.locator('#acepto').check();
    await pagina.locator('#b-empezar').click();
    await pagina.waitForFunction(() => !document.getElementById('bienvenida').open);
    assert.equal(await pagina.evaluate(() => localStorage.getItem('quantum.acepto')), TERMINOS_DEL);
    await pagina.locator('#texto').fill('hola');
    assert.equal(await pagina.locator('#mandar').isDisabled(), false);
    await pagina.reload();
    await listo(pagina);
    assert.equal(await abierta(pagina), false);
  }, { aceptado: false });
});

test('quien aceptó otros términos los vuelve a aceptar', async () => {
  for (const vieja of ['1', '2026-12-01']) {
    await abrir('/', async (pagina) => {
      assert.equal(await abierta(pagina), true, vieja);
      await pagina.locator('#acepto').check();
      await pagina.locator('#b-empezar').click();
      assert.equal(await pagina.evaluate(() => localStorage.getItem('quantum.acepto')), TERMINOS_DEL);
    }, { aceptado: false, guardado: { 'quantum.acepto': vieja } });
  }
  // La fecha que se acepta es la de las páginas o una anterior (un arreglo menor no vuelve a preguntar).
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  for (const ruta of ['/terminos/', '/privacidad/']) {
    const [, d, mes, a] = /Última actualización: (\d+) de ([a-z]+) de (\d+)/.exec(textoDe(ruta));
    const deLaPagina = `${a}-${String(MESES.indexOf(mes) + 1).padStart(2, '0')}-${d.padStart(2, '0')}`;
    assert.ok(TERMINOS_DEL <= deLaPagina, `${ruta}: ${deLaPagina}`);
  }
});

test('Escape, tocar afuera y pedir cerrar el diálogo no saltean la bienvenida', async () => {
  await abrir('/', async (pagina) => {
    await pagina.locator('#bienvenida').waitFor();
    for (let i = 0; i < 4; i++) await pagina.keyboard.press('Escape');
    assert.equal(await abierta(pagina), true, 'Escape');
    await pagina.mouse.click(8, 8);
    for (let i = 0; i < 3; i++) await pagina.keyboard.press('Escape');
    assert.equal(await abierta(pagina), true, 'tocar afuera y Escape con el foco en la página');
    // El gesto de volver de Android cierra un <dialog> sin pasar por Escape: vuelve a abrirse.
    await pagina.evaluate(() => document.getElementById('bienvenida').close());
    await pagina.waitForFunction(() => document.getElementById('bienvenida').open);
    assert.equal(await pagina.evaluate(() => localStorage.getItem('quantum.acepto')), null);
  }, { aceptado: false });
});

test('los atajos no actúan detrás de la bienvenida, tampoco con el foco en la página', async () => {
  await abrir('/', async (pagina) => {
    await pagina.locator('#bienvenida').waitFor();
    const como = () => pagina.evaluate(() => ({
      bienvenida: document.getElementById('bienvenida').open,
      paleta: document.getElementById('paleta').open,
      ajustes: document.getElementById('ajustes').open,
      barra: document.getElementById('app').dataset.barra ?? null,
      hash: location.hash,
    }));
    const antes = await como();
    const probar = async () => {
      for (const tecla of ['Control+k', 'Control+b', 'Control+Shift+o', 'Control+,', 'Control+/', 'Meta+k']) {
        await pagina.keyboard.press(tecla);
        assert.deepEqual(await como(), antes, tecla);
      }
    };
    await pagina.locator('#acepto').focus();
    await probar();
    await pagina.mouse.click(8, 8);
    await pagina.evaluate(() => document.activeElement?.blur());
    await probar();
    // Después de aceptar vuelven a andar.
    await pagina.locator('#acepto').check();
    await pagina.locator('#b-empezar').click();
    await pagina.waitForFunction(() => !document.getElementById('bienvenida').open);
    await pagina.keyboard.press('Control+k');
    await pagina.waitForFunction(() => document.getElementById('paleta').open);
  }, { aceptado: false });
});

test('los Términos y la Privacidad se leen antes de aceptar sin perder la bienvenida', async () => {
  await abrir('/', async (pagina, { contexto }) => {
    await pagina.locator('#bienvenida').waitFor();
    await pagina.locator('#acepto').check();
    for (const [nombre, ruta] of [['Términos y condiciones', '/terminos/'], ['Política de privacidad', '/privacidad/']]) {
      const otra = contexto.waitForEvent('page');
      await pagina.locator('#bienvenida').getByRole('link', { name: nombre }).click();
      const nueva = await otra;
      await nueva.waitForLoadState();
      assert.equal(new URL(nueva.url()).pathname, ruta);
      assert.equal(await nueva.locator('h1').textContent(), nombre);
      assert.equal(await nueva.evaluate(() => window.opener), null);
      await nueva.close();
      assert.equal(await abierta(pagina), true);
      assert.equal(await pagina.locator('#acepto').isChecked(), true, 'tocar el link no cambia la casilla');
    }
  }, { aceptado: false });
});

test('sin localStorage la app anda igual después de aceptar', async () => {
  await abrir('/', async (pagina, { errores }) => {
    await pagina.locator('#acepto').check();
    await pagina.locator('#b-empezar').click();
    await pagina.waitForFunction(() => !document.getElementById('bienvenida').open);
    await pagina.locator('#texto').fill('hola');
    assert.equal(await pagina.locator('#mandar').isDisabled(), false);
    await pagina.evaluate(() => { location.hash = '#/chats'; });
    await pagina.locator('#pagina').waitFor();
    assert.equal(await abierta(pagina), false);
    assert.deepEqual(errores, []);
  }, {
    aceptado: false,
    antes: (pagina) => pagina.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('bloqueado', 'SecurityError'); } });
    }),
  });
});

test('aceptar en una pestaña cierra la bienvenida de las otras', async () => {
  await abrir('/', async (pagina, { contexto }) => {
    await pagina.locator('#bienvenida').waitFor();
    const otra = await contexto.newPage();
    await otra.goto(servidor.url + '/');
    await otra.locator('#acepto').check();
    await otra.locator('#b-empezar').click();
    await pagina.waitForFunction(() => !document.getElementById('bienvenida').open);
  }, { aceptado: false });
});

test('con el teclado: el foco arranca en el diálogo, no sale de él y termina en la caja', async () => {
  await abrir('/', async (pagina) => {
    await pagina.locator('#bienvenida').waitFor();
    assert.equal(await pagina.evaluate(() => document.getElementById('bienvenida').contains(document.activeElement)), true);
    await pagina.locator('#acepto').focus();
    await pagina.keyboard.press('Space');
    await pagina.locator('#b-empezar').focus();
    await pagina.keyboard.press('Enter');
    await pagina.waitForFunction(() => document.activeElement?.id === 'texto');
    assert.equal(await pagina.locator('#texto').inputValue(), '', 'el Enter no llega a la caja');
  }, { aceptado: false });
});

test('la bienvenida entra en pantalla, tiene contraste y respeta reducir movimiento', async () => {
  for (const [ancho, alto] of [[1280, 860], [390, 844], [360, 560]]) {
    for (const tema of ['light', 'dark']) {
      await abrir('/', async (pagina) => {
        const donde = `${ancho}x${alto} ${tema}`;
        await pagina.locator('#bienvenida').waitFor();
        const caja = await pagina.locator('#bienvenida').boundingBox();
        assert.ok(caja.x >= 0 && caja.x + caja.width <= ancho && caja.y >= 0 && caja.y + caja.height <= alto, donde);
        assert.equal(await pagina.evaluate(() => {
          const d = document.getElementById('bienvenida');
          return d.scrollWidth <= d.clientWidth;
        }), true, donde);
        await pagina.locator('#acepto').check();
        await pagina.locator('#b-empezar').scrollIntoViewIfNeeded();
        assert.equal(await pagina.locator('#b-empezar').isVisible(), true, donde);
        assert.deepEqual(await pocoContraste(pagina, '#bienvenida .bv-cuerpo'), [], donde);
        assert.equal(await pagina.evaluate(() => document.getAnimations()
          .filter((a) => a.effect.target.closest('#bienvenida')).length), 0, donde);
      }, { aceptado: false, ancho, alto, tema });
    }
  }
});

// ---- las páginas ----

test('las tres páginas cargan, tienen título y link de vuelta al chat', async () => {
  for (const { ruta, h1 } of PAGINAS) {
    await abrir(ruta, async (pagina, { errores, respuesta }) => {
      assert.equal(respuesta.status(), 200, ruta);
      assert.equal(await pagina.title(), h1.includes('Quantum') ? h1 : `${h1} · Quantum`);
      assert.equal(await pagina.getAttribute('html', 'lang'), 'es');
      assert.ok((await pagina.getAttribute('meta[name="description"]', 'content')).length > 40);
      assert.deepEqual(await pagina.locator('h1').allTextContents(), [h1]);
      assert.equal(await pagina.locator('main').count(), 1);
      if (ruta !== '/como-funciona/') assert.match(await pagina.locator('main').textContent(), /Última actualización: \d{1,2} de [a-z]+ de 20\d\d/);
      // Los títulos no saltan de nivel.
      const niveles = await pagina.locator('h1,h2,h3,h4').evaluateAll((hs) => hs.map((h) => Number(h.tagName[1])));
      niveles.forEach((n, i) => assert.ok(i === 0 || n <= niveles[i - 1] + 1, `${ruta}: ${niveles}`));
      await pagina.getByRole('link', { name: 'Volver al chat' }).first().click();
      await pagina.waitForURL(`${servidor.url}/`);
      await listo(pagina);
      assert.deepEqual(errores, []);
    });
  }
});

test('ninguna página tiene errores de CSP en consola, tampoco la app ni la 404', async () => {
  for (const ruta of ['/', ...PAGINAS.map((p) => p.ruta), NO_EXISTE]) {
    await abrir(ruta, async (pagina, { errores, respuesta }) => {
      assert.equal(respuesta.headers()['content-security-policy'], CSP, ruta);
      await pagina.waitForLoadState('load');
      // El 404 mismo sale en la consola como un recurso que no cargó: es lo esperado.
      assert.deepEqual(errores.filter((e) => !(ruta === NO_EXISTE && /404/.test(e))), [], ruta);
      assert.match(await pagina.evaluate(() => getComputedStyle(document.body).fontFamily), /Atkinson/, 'el CSS cargó');
    });
  }
});

test('ningún elemento tiene atributo style, ni hay estilos, scripts u on* en el HTML', async () => {
  const archivos = ['index.html', '404.html', ...PAGINAS.map((p) => `${p.ruta.slice(1)}index.html`)];
  for (const archivo of archivos) {
    const html = fs.readFileSync(path.join(PUBLICO, archivo), 'utf8');
    assert.doesNotMatch(html, /<[^>]+\sstyle\s*=/i, archivo);
    assert.doesNotMatch(html, /<style/i, archivo);
    assert.doesNotMatch(html, /<[^>]+\son[a-z]+\s*=/i, archivo);
    assert.doesNotMatch(html, /javascript:/i, archivo);
    for (const [, atributos, cuerpo] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
      assert.match(atributos, /src="\/js\//, archivo);
      assert.equal(cuerpo.trim(), '', archivo);
    }
    // Nada se pide a otro sitio al abrir: los links de afuera son solo <a>.
    for (const [etiqueta] of html.matchAll(/<(?:link|script|img|iframe|source)[^>]*>/g)) assert.doesNotMatch(etiqueta, /https?:/, archivo);
  }
});

test('todo el sitio lleva los encabezados de _headers', async () => {
  for (const ruta of ['/', '/terminos/', '/css/paginas.css', '/js/app.js', NO_EXISTE]) {
    const r = await fetch(servidor.url + ruta);
    assert.equal(r.headers.get('content-security-policy'), CSP, ruta);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff', ruta);
    assert.equal(r.headers.get('referrer-policy'), 'same-origin', ruta);
    assert.equal(r.headers.get('permissions-policy'), 'camera=(), geolocation=()', ruta);
  }
  assert.equal((await fetch(`${servidor.url}/_headers`)).status, 404, '_headers no se sirve');
});

test('la página manda su Origin al servidor de Quantum, y a otros sitios no les dice de dónde viene', async () => {
  const http = require('node:http');
  const vistos = [];
  const otro = http.createServer((req, res) => { vistos.push(req.headers); res.end('ok'); });
  await new Promise((ok) => { otro.listen(0, '127.0.0.1', ok); });
  let propio;
  servidor.ponerApi((req, res) => { propio = req.headers; res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); });
  const contexto = await navegador.newContext();
  try {
    const pagina = await contexto.newPage();
    await pagina.goto(`${servidor.url}/terminos/`);
    await pagina.evaluate(() => fetch('/api/prueba', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }));
    assert.equal(propio.origin, servidor.url);
    // Un link a otro sitio, sin rel="noreferrer".
    await pagina.evaluate((url) => { const a = document.createElement('a'); a.href = url; a.id = 'fuera'; a.textContent = 'x'; document.body.prepend(a); }, `http://127.0.0.1:${otro.address().port}/`);
    await Promise.all([pagina.waitForURL(`http://127.0.0.1:${otro.address().port}/`), pagina.evaluate(() => document.getElementById('fuera').click())]);
    assert.ok(vistos.length >= 1);
    for (const h of vistos) assert.equal(h.referer, undefined);
  } finally {
    servidor.ponerApi(null);
    await contexto.close();
    otro.closeAllConnections();
    otro.close();
  }
});

test('una dirección que no existe muestra la 404 con la vuelta al chat', async () => {
  await abrir(NO_EXISTE, async (pagina, { respuesta }) => {
    assert.equal(respuesta.status(), 404);
    assert.equal(await pagina.getAttribute('html', 'lang'), 'es');
    assert.equal(await pagina.locator('h1').count(), 1);
    assert.match(await pagina.locator('h1').textContent(), /no existe/i);
    assert.match(await pagina.title(), /Quantum/);
    await pagina.getByRole('link', { name: 'Volver al chat' }).first().click();
    await pagina.waitForURL(`${servidor.url}/`);
  });
  const conf = JSON.parse(fs.readFileSync(path.join(RAIZ, 'wrangler.jsonc'), 'utf8'));
  assert.equal(conf.assets.not_found_handling, '404-page');
  assert.equal(conf.assets.directory, 'public');
});

test('las páginas usan el tema elegido en la app y, sin elegir, el del sistema', async () => {
  const oscuro = (pagina) => pagina.evaluate(() => {
    const [r, g, b] = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number);
    return r + g + b < 200;
  });
  for (const ruta of [...PAGINAS.map((p) => p.ruta), NO_EXISTE]) {
    await abrir(ruta, async (pagina) => assert.equal(await oscuro(pagina), true, ruta), { tema: 'light', guardado: { 'quantum.tema': 'oscuro' } });
    await abrir(ruta, async (pagina) => assert.equal(await oscuro(pagina), false, ruta), { tema: 'dark', guardado: { 'quantum.tema': 'claro' } });
    await abrir(ruta, async (pagina) => assert.equal(await oscuro(pagina), true, ruta), { tema: 'dark' });
  }
});

test('las páginas se leen bien a 390 y 1280 en claro y oscuro: sin scroll horizontal y con contraste', async () => {
  for (const ruta of [...PAGINAS.map((p) => p.ruta), NO_EXISTE]) {
    for (const ancho of [390, 1280]) {
      for (const tema of ['light', 'dark']) {
        await abrir(ruta, async (pagina) => {
          const donde = `${ruta} ${ancho} ${tema}`;
          await pagina.evaluate(() => document.fonts.ready);
          assert.equal(await sinScrollHorizontal(pagina), true, donde);
          assert.deepEqual(await pocoContraste(pagina, 'body'), [], donde);
          assert.ok(await pagina.evaluate(() => [...document.querySelectorAll('main p, main li')]
            .every((e) => parseFloat(getComputedStyle(e).fontSize) >= 14)), donde);
          // Se puede bajar hasta el final (la app traba el scroll del body; estas páginas no).
          await pagina.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
          if (await pagina.evaluate(() => document.documentElement.scrollHeight > innerHeight + 4)) {
            assert.ok(await pagina.evaluate(() => scrollY > 0), donde);
          }
        }, { ancho, alto: 844, tema });
      }
    }
  }
});

test('el foco se ve en los links de las páginas y el primero salta al texto', async () => {
  for (const ruta of [...PAGINAS.map((p) => p.ruta), NO_EXISTE]) {
    await abrir(ruta, async (pagina) => {
      const cuantos = await pagina.locator('a').count();
      assert.ok(cuantos >= 5, ruta);
      for (let i = 0; i < cuantos; i++) {
        await pagina.keyboard.press('Tab');
        const foco = await pagina.evaluate(() => {
          const e = document.activeElement;
          const s = getComputedStyle(e);
          return { a: e.tagName, texto: e.textContent.trim(), ancho: parseFloat(s.outlineWidth), estilo: s.outlineStyle, visible: e.getBoundingClientRect().width > 8 };
        });
        assert.deepEqual([foco.a, foco.estilo, foco.visible], ['A', 'solid', true], `${ruta} ${foco.texto}`);
        assert.ok(foco.ancho >= 2, `${ruta} ${foco.texto}`);
        if (i === 0 && ruta !== NO_EXISTE) assert.equal(foco.texto, 'Saltar al texto');
      }
    });
  }
});

test('impresas, las páginas salen en claro y sin la navegación', async () => {
  await abrir('/terminos/', async (pagina) => {
    await pagina.emulateMedia({ media: 'print' });
    const r = await pagina.evaluate(() => ({
      fondo: getComputedStyle(document.body).backgroundColor,
      navegacion: [...document.querySelectorAll('nav, .p-volver, .salto')].some((e) => e.getClientRects().length > 0),
      titulo: document.querySelector('h1').getClientRects().length,
    }));
    assert.match(r.fondo, /rgb\(255, 255, 255\)/);
    assert.equal(r.navegacion, false);
    assert.equal(r.titulo, 1);
    assert.deepEqual(await pocoContraste(pagina, 'main'), []);
  }, { tema: 'dark', guardado: { 'quantum.tema': 'oscuro' } });
});

test('los links de adentro del sitio llevan a páginas que existen', async () => {
  for (const archivo of ['index.html', '404.html', ...PAGINAS.map((p) => `${p.ruta.slice(1)}index.html`)]) {
    const html = fs.readFileSync(path.join(PUBLICO, archivo), 'utf8');
    for (const [, destino] of html.matchAll(/(?:href|src)="(\/[^"]*|#[^"]*)"/g)) {
      const [ruta, ancla] = destino.split('#');
      if (ruta) assert.equal((await fetch(servidor.url + ruta)).status, 200, `${archivo}: ${destino}`);
      else if (ancla && !ancla.startsWith('/')) assert.match(html, new RegExp(`id="${ancla}"`), `${archivo}: ${destino}`);
    }
  }
});

test('desde la app se llega a las páginas: el pie, el menú, Configuración y la paleta', async () => {
  const llega = async (pagina, ruta) => {
    await pagina.waitForURL(servidor.url + ruta);
    assert.equal(await pagina.locator('h1').textContent(), PAGINAS.find((p) => p.ruta === ruta).h1);
    await pagina.goto(`${servidor.url}/`);
    await listo(pagina);
  };
  await abrir('/', async (pagina) => {
    for (const [nombre, ruta] of [['Términos', '/terminos/'], ['Privacidad', '/privacidad/']]) {
      await pagina.locator('.pie-legal').getByRole('link', { name: nombre }).click();
      await llega(pagina, ruta);
    }
    for (const [nombre, ruta] of [['Ayuda', '/como-funciona/'], ['Términos y condiciones', '/terminos/'], ['Política de privacidad', '/privacidad/']]) {
      await pagina.locator('#b-usuario').click();
      await pagina.getByRole('menuitem', { name: nombre }).click();
      await llega(pagina, ruta);
    }
    for (const [nombre, ruta] of [['Términos', '/terminos/'], ['Privacidad', '/privacidad/']]) {
      await pagina.keyboard.press('Control+,');
      await pagina.locator('#ajustes').getByRole('tab', { name: 'Privacidad y datos' }).click();
      await pagina.locator('#ajustes-panel').getByRole('link', { name: nombre, exact: true }).click();
      await llega(pagina, ruta);
    }
    for (const { ruta, h1 } of PAGINAS) {
      await pagina.keyboard.press('Control+k');
      await pagina.locator('#p-busca').fill(h1);
      await pagina.locator('#p-lista').getByRole('option', { name: h1 }).click();
      await llega(pagina, ruta);
    }
  });
});

// ---- lo que dicen, contra el código ----

const textoDe = (ruta) => archivoDe(ruta).replace(/<head>[\s\S]*?<\/head>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
// "Anthropic (Claude)" → "Anthropic"; "Groq (tu clave)" → "Groq"
const corto = (nombre) => nombre.replace(/\s*\(.*\)$/, '');

test('los límites que dicen las páginas son los del código', () => {
  const { mensaje, comentario } = cupo.LIMITES;
  const como = textoDe('/como-funciona/');
  const terminos = textoDe('/terminos/');
  assert.match(como, new RegExp(`${mensaje} mensajes por día`));
  assert.match(terminos, new RegExp(`${mensaje} mensajes por día`));
  assert.match(textoDe('/privacidad/'), new RegExp(`${comentario} comentarios por día`));
  const chat = fs.readFileSync(path.join(RAIZ, 'src', 'chat.js'), 'utf8');
  assert.match(chat, /MAX_CARACTERES = 48000/);
  assert.match(chat, /MAX_MENSAJES = 200/);
  // El navegador manda el final del chat; el Worker usa hasta 200 mensajes y le pasa a la IA hasta 48.000 caracteres.
  const viaja = /como mucho, los últimos 200 mensajes o 60\.000 caracteres/;
  assert.match(como, viaja);
  assert.match(textoDe('/privacidad/'), viaja);
  for (const ruta of ['/como-funciona/', '/privacidad/']) assert.doesNotMatch(textoDe(ruta), /todos los anteriores/, ruta);
  assert.equal(modelos.MAX_ENTRADA_GROQ, 18000);
  assert.match(como, /las que funcionan en Groq reciben hasta unos 18\.000 caracteres, contando las instrucciones; las de Cloudflare y las de tus claves, hasta 48\.000 de mensajes/);
  assert.match(como, /quedan afuera los más viejos y Quantum te avisa/);
  assert.match(textoDe('/privacidad/'), /la IA recibe solo el final: hasta unos 18\.000 caracteres en Groq y 48\.000 en Cloudflare o con una clave tuya/);
  assert.match(textoDe('/privacidad/'), /Con Auto o con un GPT-OSS, si tu último mensaje no entra entero en Groq, va primero a Cloudflare/);
  assert.match(como, /la IA no recibe el principio/);
});

test('Auto decide solo con reglas, y las páginas no hablan de otra IA que lea el mensaje', () => {
  const auto = fs.readFileSync(path.join(RAIZ, 'src', 'auto.js'), 'utf8');
  assert.doesNotMatch(auto, /fetch\w*\(|\bawait [a-z]|https?:/, 'auto.js no le pide nada a nadie');
  assert.match(textoDe('/como-funciona/'), /con reglas simples.*No le pregunta a ninguna IA/);
  for (const ruta of ['/como-funciona/', '/privacidad/', '/terminos/']) assert.doesNotMatch(textoDe(ruta), /clasific|modelo chico/, ruta);
});

test('los topes que cuidan la capacidad de todas las personas están contados, con los números del código', () => {
  const [como, terminos, privacidad] = PAGINAS.map((p) => textoDe(p.ruta));
  const { simple } = JSON.parse(fs.readFileSync(path.join(RAIZ, 'wrangler.jsonc'), 'utf8')).ratelimits[0];
  assert.equal(simple.period, 60);
  assert.equal(cupo.PRESUPUESTO_NEURONAS / cupo.NEURONAS_POR_PERSONA, 6);
  for (const texto of [como, terminos]) {
    assert.ok(texto.includes(`${cupo.LIMITES.intento} pedidos por día a las IAs gratis`));
    assert.ok(texto.includes(`${simple.limit} pedidos por minuto`));
    assert.match(texto, /una sexta parte/);
  }
  assert.match(como, /si tocás Detener antes de que empiece la respuesta/);
  assert.match(como, /Si tocás Detener antes de que empiece la respuesta y una de ellas ya estaba trabajando, el mensaje se devuelve, pero lo que gastó no\./);
  assert.ok(privacidad.includes(`más de ${simple.limit} pedidos por minuto`));
  assert.match(privacidad, /le pasa ese mismo código al limitador de Cloudflare/);
  // IPv6: la red, no la dirección entera.
  assert.match(privacidad, /Si tu conexión usa IPv6, toma solo la primera mitad de la dirección, que identifica a tu red/);
  assert.equal(cupo.redDe('2001:db8:1:2:3:4:5:6'), '2001:db8:1:2::/64');
  assert.match(terminos, /las IAs gratis se pueden apagar por un tiempo/);
});

test('las páginas cuentan lo incómodo: varias empresas, cortes, intermediarios, fechas y respaldos', () => {
  const como = textoDe('/como-funciona/');
  const privacidad = textoDe('/privacidad/');
  assert.match(privacidad, /llegan a una o más empresas de IA/);
  assert.doesNotMatch(privacidad, /a una empresa de IA/);
  assert.match(como, /fallan antes de empezar a responder, el mensaje no se descuenta/);
  assert.match(como, /empieza y se corta, o termina sin escribir nada, sí/);
  assert.match(privacidad, /como OpenRouter, Hugging Face o Perplexity/);
  assert.match(privacidad, /si ese día comentó una sola persona/);
  assert.doesNotMatch(privacidad, /el texto que mandaste/);
  assert.match(privacidad, /se borra a mano, y tu pedido también/);
  assert.match(privacidad, /7 días en su plan gratis y 30 en el pago/);
  assert.match(privacidad, /o más tiempo si la ley lo exige/);
  assert.match(privacidad, /obligaciones legales o de seguridad/);
});

test('la edad mínima es 18 en todos lados', () => {
  assert.match(textoDe('/terminos/'), /Tenés que tener 18 años o más para usar Quantum/);
  assert.match(textoDe('/privacidad/'), /no es para menores de 18 años/);
  assert.match(textoDe('/privacidad/'), /no comprueba tu edad/);
  const textos = fs.readFileSync(path.join(PUBLICO, 'js', 'textos.js'), 'utf8');
  for (const texto of [...PAGINAS.map((p) => textoDe(p.ruta)), textos]) {
    assert.doesNotMatch(texto, /\b1[3-7] años|menores de 1[3-7]|entre 1[3-7] y/);
  }
});

test('Cómo funciona nombra todas las IAs gratis, dónde corren y las listas de Auto', () => {
  const html = archivoDe('/como-funciona/');
  const texto = textoDe('/como-funciona/');
  assert.match(texto, new RegExp(`${modelos.CATALOGO.length} IAs gratis`));
  const bloque = (id) => new RegExp(`<([a-z]+) id="${id}">([\\s\\S]*?)</\\1>`).exec(html)?.[2] ?? '';
  const nombres = (x) => [...x.matchAll(/<li>([^<]+)/g)].map(([, n]) => n.trim());
  const deLaCasa = Object.entries(modelos.PROVEEDORES).filter(([, p]) => p.casa).map(([id]) => id);
  assert.deepEqual([...html.matchAll(/id="ias-([a-z-]+)"/g)].map(([, id]) => id).sort(), deLaCasa.sort());
  for (const proveedor of deLaCasa) {
    assert.deepEqual(nombres(bloque(`ias-${proveedor}`)), modelos.CATALOGO.filter((m) => m.proveedor === proveedor).map((m) => m.nombre), proveedor);
  }
  for (const [intencion, ids] of Object.entries(modelos.CADENAS_AUTO)) {
    assert.deepEqual(nombres(bloque(`auto-${intencion}`)), ids.map((id) => modelos.CATALOGO.find((m) => m.id === id).nombre), intencion);
  }
});

test('Privacidad nombra a todos los proveedores: los de la casa y los de clave propia', () => {
  const texto = textoDe('/privacidad/');
  for (const [id, p] of Object.entries(modelos.PROVEEDORES)) assert.ok(texto.includes(corto(p.nombre)), id);
});

test('los mensajes gratis van solo a Groq y a Cloudflare: Google los recibe solo con la clave propia', () => {
  const privacidad = textoDe('/privacidad/');
  const terminos = textoDe('/terminos/');
  const como = textoDe('/como-funciona/');
  const deLaCasa = Object.values(modelos.PROVEEDORES).filter((p) => p.casa).map((p) => p.nombre);
  assert.equal(deLaCasa.length, 2);
  // La lista de empresas de Privacidad es la de los proveedores de la casa, ni más ni menos.
  const lista = /<h2>A dónde van tus mensajes<\/h2>[\s\S]*?<ul>([\s\S]*?)<\/ul>/.exec(archivoDe('/privacidad/'))[1];
  assert.deepEqual([...lista.matchAll(/<li><b>([^<]+)\.<\/b>/g)].map(([, n]) => n), deLaCasa);
  assert.match(privacidad, /Las IAs gratis funcionan en los servidores de dos empresas/);
  assert.match(terminos, /Las respuestas de las IAs gratis las dan Groq y Cloudflare\./);
  // Gemma sigue: es de Google, pero funciona en Cloudflare.
  assert.equal(modelos.CATALOGO.find((m) => m.nombre === 'Gemma 4').proveedor, 'cloudflare');
  assert.match(privacidad, /Con las IAs gratis, tus mensajes no van a Google: Gemma 4 es de Google, pero funciona en Cloudflare\./);
  // Lo de Google vale para la clave propia, que Auto no usa.
  assert.ok(!modelos.PROPIOS_PARA_CODIGO.includes('google'));
  for (const texto of [como, terminos, privacidad]) {
    assert.doesNotMatch(texto, /Ojo con Gemini|[Pp]lan gratis de (Google|Gemini|su API)|IAs? gratis de Google|pueden usar Gemini/);
    for (const m of modelos.RETIRADOS) assert.ok(!texto.includes(m.nombre), m.nombre);
  }
  assert.match(archivoDe('/como-funciona/'), /href="\/privacidad\/#clave-google"/);
  assert.match(archivoDe('/privacidad/'), /<h2 id="clave-google">/);
  // Los textos de la app no nombran a Google como quien responde gratis.
  const textos = fs.readFileSync(path.join(PUBLICO, 'js', 'textos.js'), 'utf8');
  assert.doesNotMatch(textos, /Gemini|entre las de Groq, Google|\b12 (IAs|modelos)/);
});

test('Términos cuenta lo mismo que Privacidad: los intermediarios y las condiciones de la clave de Google', () => {
  const terminos = textoDe('/terminos/');
  const privacidad = textoDe('/privacidad/');
  for (const texto of [terminos, privacidad]) {
    assert.match(texto, /como OpenRouter, Hugging Face o Perplexity, pueden pasarle tu pedido a otra empresa para que responda/);
    assert.match(texto, /facturación activada, Google puede usar/);
    assert.match(texto, /Espacio Económico Europeo, Suiza o el Reino Unido/);
  }
  assert.match(terminos, /algunas de las empresas cuyas IAs usa lo exigen, como Groq/);
});

test('las condiciones de Google: dirección actual, y la excepción de Europa en las tres páginas', () => {
  for (const ruta of ['/terminos/', '/privacidad/']) {
    assert.match(archivoDe(ruta), /href="https:\/\/aistudio\.google\.com\/docs\/terms"/, ruta);
    assert.doesNotMatch(archivoDe(ruta), /ai\.google\.dev/, ruta);
  }
  assert.match(textoDe('/terminos/'), /En esos lugares, Google pide usar solo el servicio pago en las apps que se ofrecen a otras personas\./);
  assert.match(textoDe('/como-funciona/'), /para mejorar sus productos, salvo que estés en el Espacio Económico Europeo, Suiza o el Reino Unido\./);
});

test('nada dice que Auto elige entre todas las IAs gratis: sus listas usan menos', () => {
  const deAuto = new Set(Object.values(modelos.CADENAS_AUTO).flat());
  assert.ok(deAuto.size < modelos.CATALOGO.length);
  const textos = fs.readFileSync(path.join(PUBLICO, 'js', 'textos.js'), 'utf8');
  for (const x of [textos, archivoDe('/'), ...PAGINAS.map((p) => textoDe(p.ruta))]) {
    assert.doesNotMatch(x, /Auto elige entre|elige la IA gratis que mejor|entre las (que funcionan|\d+)/);
  }
  assert.match(textos, /Tenés \$\{n\} IAs gratis\. Auto elige por vos y te dice por qué\./);
});

test('las páginas cuentan que la capacidad gratis es de todas las personas juntas', () => {
  assert.match(textoDe('/como-funciona/'), /Groq y Cloudflare ponen límites a las IAs gratis, y son los mismos para todas las personas juntas\. Si se llenan, Quantum te avisa y ese mensaje no se descuenta\./);
  assert.match(textoDe('/terminos/'), /una capacidad que es una sola para todas las personas que usan Quantum: si se llena, puede que no respondan/);
});

test('no queda nada de los modelos pesados ni de las IAs que se retiraron', () => {
  const textos = fs.readFileSync(path.join(PUBLICO, 'js', 'textos.js'), 'utf8');
  for (const texto of [textos, ...PAGINAS.map((p) => textoDe(p.ruta))]) {
    assert.doesNotMatch(texto, /pesad[oa]s?\b|Sin cupo hoy/);
    for (const m of modelos.RETIRADOS) assert.ok(!texto.includes(m.nombre), m.nombre);
  }
});

test('las páginas cuentan que los GPT-OSS pueden responder desde Cloudflare', () => {
  const conRespaldo = Object.keys(modelos.RESPALDOS).map((id) => modelos.CATALOGO.find((m) => m.id === id).nombre).join(' y ');
  assert.ok(textoDe('/como-funciona/').includes(`${conRespaldo} también funcionan en Cloudflare: si en Groq no hay lugar o falla, la misma IA te puede responder desde ahí. Si la elegiste a mano, enseguida; en Auto, después de probar las otras de esa lista que funcionan en Groq.`));
  assert.ok(textoDe('/privacidad/').includes(`${conRespaldo} funcionan en las dos empresas: el mensaje va primero a Groq y, si ahí no hay lugar o falla, puede ir también a Cloudflare`));
  for (const ruta of ['/como-funciona/', '/privacidad/']) assert.doesNotMatch(textoDe(ruta), /va solo a esa/, ruta);
});

test('las dos tarjetas de IAs gratis ocupan todo el ancho en la compu y van una abajo de la otra en el celular', async () => {
  for (const [ancho, columnas] of [[1280, 2], [390, 1]]) {
    await abrir('/como-funciona/', async (pagina) => {
      const r = await pagina.evaluate(() => {
        const g = document.querySelector('#ias-groq').closest('.p-grilla');
        const ultima = g.lastElementChild.getBoundingClientRect();
        return { columnas: getComputedStyle(g).gridTemplateColumns.split(' ').length, sobra: g.getBoundingClientRect().right - ultima.right };
      });
      assert.equal(r.columnas, columnas);
      assert.ok(Math.abs(r.sobra) < 1);
    }, { ancho });
  }
});

test('las páginas dicen qué claves viajan, igual que el código', () => {
  const privacidad = textoDe('/privacidad/');
  assert.doesNotMatch(privacidad, /Viajan todas/);
  assert.match(privacidad, /A Quantum viajan solo las claves que el pedido puede usar/);
  assert.match(privacidad, /Si elegís a mano una IA gratis, ninguna/);
  assert.match(privacidad, /Si elegís un modelo de una clave tuya, solo esa/);
  assert.match(privacidad, /Con Auto, como mucho una/);
  assert.match(privacidad, /Comparar no manda ninguna/);
  // La de Auto va con todos los mensajes de Auto: ninguna página ni texto dice "solo cuando puede usarla".
  const como = textoDe('/como-funciona/');
  assert.match(como, /Viaja al servidor de Quantum cuando elegís uno de sus modelos y para pedir la lista de esos modelos\. La que usa Auto va con cada mensaje que mandás con Auto\./);
  const textos = fs.readFileSync(path.join(PUBLICO, 'js', 'textos.js'), 'utf8');
  assert.match(textos, /La que usa Auto va con cada mensaje que mandás con Auto\./);
  for (const x of [como, textos]) assert.doesNotMatch(x, /solo (cuando el|las que cada) pedido puede usar/);
});

test('lo que dicen las páginas de los plugins es lo que hace el código', async () => {
  const [como, terminos, privacidad] = PAGINAS.map((p) => textoDe(p.ruta));
  const { MAX_PLUGINS } = await importar('public/js/skill.js');
  const indice = JSON.parse(fs.readFileSync(path.join(PUBLICO, 'plugins', 'indice.json'), 'utf8'));
  const textos = fs.readFileSync(path.join(PUBLICO, 'js', 'textos.js'), 'utf8');
  // Los números: cuántos vienen, cuántos a la vez y cuántos repositorios por día.
  assert.ok(como.includes(`Hay ${indice.plugins.length} que ya vienen con Quantum`));
  assert.ok(textos.includes(`Plugins: ${indice.plugins.length} para`), 'Novedades');
  assert.ok(como.includes(`hasta ${MAX_PLUGINS} a la vez`));
  assert.ok(como.includes(`hasta ${cupo.LIMITES.github} repositorios de GitHub por día`));
  assert.ok(terminos.includes(`hasta ${cupo.LIMITES.github} repositorios de GitHub por día`));
  assert.ok(privacidad.includes(`tu contador del día, que llega hasta ${cupo.LIMITES.github}`));
  // Los tres contadores de la base, ni más ni menos.
  assert.deepEqual(Object.keys(cupo.LIMITES), ['mensaje', 'intento', 'comentario', 'github']);
  assert.match(privacidad, /qué se cuenta \(mensajes, pedidos a las IAs gratis, comentarios o revisiones de repositorios de GitHub\)/);
  // Lo que viaja, a quién le llega y lo que no.
  for (const texto of [como, privacidad]) assert.match(texto, /todos tus chats: su texto va (a la IA )?con cada mensaje/);
  assert.match(privacidad, /GitHub recibe el pedido del servidor de Quantum, no de vos/);
  assert.match(privacidad, /revisar un repositorio de GitHub tampoco/);
  assert.match(privacidad, /Las IAs y los plugins no las ven\./);
  // Quién los revisa: nadie por vos, tampoco las colecciones de la tienda.
  for (const texto of [como, terminos, privacidad]) assert.match(texto, /Quantum no los revisa por vos/);
  assert.match(terminos, /Se miraron una sola vez, antes de sumarlas a la lista, y sus autores pueden cambiarlas cuando quieran\./);
  assert.ok(textos.includes("terceros: 'Para instalar desde GitHub'") && terminos.includes('Para instalar desde GitHub'));
  // Borrar y exportar los incluyen.
  assert.match(privacidad, /Todos los chats, proyectos y plugins: en Configuración, Privacidad y datos, Borrar todo/);
  assert.match(privacidad, /exportala antes: trae los chats, los proyectos y los plugins, pero no las claves/);
});

test('Privacidad dice todo lo que guarda el servidor, qué se borra solo y qué no', () => {
  // Si aparece otra tabla u otra columna, o una limpieza programada, hay que contarlo en la página.
  const esquema = fs.readFileSync(path.join(RAIZ, 'schema.sql'), 'utf8').replace(/--.*$/gm, '');
  const tablas = [...esquema.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\);/g)]
    .map(([, nombre, cuerpo]) => [nombre, [...cuerpo.matchAll(/(?:^|,)\s*([a-z]\w*) (?:TEXT|INTEGER)/g)].map(([, c]) => c)]);
  assert.deepEqual(tablas, [
    ['cupos', ['dia', 'quien', 'tipo', 'usados']],
    ['presupuesto', ['dia', 'quien', 'neuronas']],
    ['comentarios', ['id', 'fecha', 'tipo', 'motivo', 'texto']],
  ]);
  const codigo = fs.readdirSync(path.join(RAIZ, 'src')).map((f) => fs.readFileSync(path.join(RAIZ, 'src', f), 'utf8')).join('\n');
  assert.doesNotMatch(codigo, /console\.(log|error|warn|info|debug)/);
  const privacidad = textoDe('/privacidad/');
  // La limpieza diaria: solo los contadores, después de los días que dice la página.
  assert.deepEqual([...codigo.matchAll(/DELETE FROM (\S+)/g)].map(([, tabla]) => tabla), ['${tabla}']);
  assert.match(codigo, /\['cupos', 'presupuesto'\]\.map\(\(tabla\) => db\.prepare\(`DELETE FROM/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(RAIZ, 'wrangler.jsonc'), 'utf8')).triggers.crons.length, 1);
  assert.ok(privacidad.includes(`Los contadores se borran solos: una limpieza diaria saca los que tienen más de ${cupo.DIAS_DE_CONTADORES} días.`));
  assert.match(privacidad, /Los comentarios no se borran solos/);
  assert.match(privacidad, /con el mismo código, cuánto usaste de la capacidad de Cloudflare/);
});

test('las páginas dicen lo que no puede faltar y no publican datos de contacto', () => {
  const como = textoDe('/como-funciona/');
  const terminos = textoDe('/terminos/');
  const privacidad = textoDe('/privacidad/');
  for (const texto of [como, terminos, privacidad]) {
    assert.doesNotMatch(texto, /[\w.+-]+@[\w-]+\.\w+/, 'sin mails');
    assert.doesNotMatch(texto, /\+?\d[\d ()-]{8,}\d/, 'sin teléfonos');
    assert.match(texto, /Enviar comentarios/);
    assert.match(texto, /Google puede usar/);
  }
  for (const texto of [terminos, privacidad]) {
    assert.match(texto, /Juan Ignacio Manfredo/);
    assert.match(texto, /no es asesoramiento legal/);
    assert.match(texto, /18 años/);
    assert.match(texto, /[Pp]lugin/);
  }
  assert.match(privacidad, /Ley 25\.326/);
  assert.match(privacidad, /Borrar todo/);
  assert.match(privacidad, /computadora compartida/);
});
