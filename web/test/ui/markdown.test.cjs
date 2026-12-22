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

async function enPagina(fn, arg, { permisos = [] } = {}) {
  const contexto = await navegador.newContext();
  try {
    if (permisos.length) await contexto.grantPermissions(permisos);
    const pagina = await contexto.newPage();
    await pagina.goto(servidor.url + '/__prueba');
    return await pagina.evaluate(fn, arg);
  } finally {
    await contexto.close();
  }
}

// Renderiza un texto en un contenedor de la página y devuelve datos sobre el resultado.
const renderizar = (texto) => enPagina(async (t) => {
  const { renderizarMarkdown } = await import('/js/markdown.js');
  const html = renderizarMarkdown(t);
  const div = document.createElement('div');
  div.innerHTML = html;
  document.body.append(div);
  return { html, pwned: window.pwned, texto: div.textContent };
}, texto);

test('renderiza títulos, listas, tablas y código', async () => {
  const r = await enPagina(async () => {
    const { renderizarMarkdown } = await import('/js/markdown.js');
    const div = document.createElement('div');
    div.innerHTML = renderizarMarkdown('# Título\n\n- uno\n- dos\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nconst x = 1;\n```\n\nUn `código` en línea y **negrita**.');
    return {
      h1: div.querySelector('h1')?.textContent,
      li: div.querySelectorAll('ul > li').length,
      td: div.querySelectorAll('table td').length,
      codigo: div.querySelector('pre > code')?.textContent,
      negrita: div.querySelector('strong')?.textContent,
    };
  });
  assert.equal(r.h1, 'Título');
  assert.equal(r.li, 2);
  assert.equal(r.td, 2);
  assert.equal(r.codigo.trim(), 'const x = 1;');
  assert.equal(r.negrita, 'negrita');
});

test('un <script> o un onerror no se ejecutan y se ven como texto', async () => {
  const r = await enPagina(async () => {
    const { renderizarMarkdown } = await import('/js/markdown.js');
    const div = document.createElement('div');
    div.innerHTML = renderizarMarkdown('<img src=x onerror="window.pwned=1"><script>window.pwned=2</script>\n\nUsa la etiqueta <div> y <script>alert(1)</script> aqui');
    document.body.append(div);
    await new Promise((ok) => setTimeout(ok, 50));
    return { pwned: window.pwned, texto: div.textContent, divs: div.querySelectorAll('div, script, img').length };
  });
  assert.equal(r.pwned, undefined);
  assert.equal(r.divs, 0);
  assert.ok(r.texto.includes('<div>'));
  assert.ok(r.texto.includes('<script>alert(1)</script>'));
  assert.ok(r.texto.includes('<img src=x onerror="window.pwned=1">'));
});

test('el código con HTML, los links y las listas siguen funcionando', async () => {
  const r = await enPagina(async () => {
    const { renderizarMarkdown } = await import('/js/markdown.js');
    const div = document.createElement('div');
    div.innerHTML = renderizarMarkdown('`<b>x</b>` y [l](https://e.com)\n\n- a\n- b\n\n```html\n<div>hi</div>\n```');
    return { code: div.querySelector('p > code').textContent, a: div.querySelectorAll('a').length, li: div.querySelectorAll('li').length, pre: div.querySelector('pre code').textContent.trim() };
  });
  assert.deepEqual(r, { code: '<b>x</b>', a: 1, li: 2, pre: '<div>hi</div>' });
});

test('srcset, source, video, audio y background no permiten cargar recursos http', async () => {
  const casos = [
    '<img src=https://ok.com/a.png srcset="http://t.com/x.png 1x">',
    '<picture><source srcset="http://t.com/x.png"></picture>',
    '<video src="http://t.com/v.mp4" poster="http://t.com/p.png"></video>',
    '<audio src="http://t.com/a.mp3"></audio>',
    '<table background="http://t.com/b.png"><tr><td>x</td></tr></table>',
  ];
  const r = await enPagina(async (cs) => {
    const { renderizarMarkdown } = await import('/js/markdown.js');
    return cs.map((c) => {
      const div = document.createElement('div');
      div.innerHTML = renderizarMarkdown(c);
      return { html: renderizarMarkdown(c), elementos: div.querySelectorAll('img, source, video, audio, picture, [srcset], [poster], [background]').length };
    });
  }, casos);
  for (const x of r) {
    // El HTML crudo se muestra escapado (texto), así que 'http://t.com' solo puede aparecer como texto visible.
    assert.doesNotMatch(x.html, /<(img|source|video|audio|picture|table|track)\b/i, x.html);
    assert.equal(x.elementos, 0, x.html);
  }
});

test('el HTML peligroso queda neutralizado en el DOM', async () => {
  const r = await enPagina(async () => {
    const { renderizarMarkdown } = await import('/js/markdown.js');
    const div = document.createElement('div');
    div.innerHTML = renderizarMarkdown('<img src=x onerror="window.pwned=1">\n\n<iframe src="https://e.com"></iframe>\n\n<svg onload="window.pwned=3"></svg>');
    document.body.append(div);
    await new Promise((ok) => setTimeout(ok, 50));
    return { pwned: window.pwned, peligrosos: div.querySelectorAll('script, iframe, svg, [onerror], [onload]').length };
  });
  assert.equal(r.pwned, undefined);
  assert.equal(r.peligrosos, 0);
});

test('los links se abren en otra pestaña con rel="noopener noreferrer"', async () => {
  const r = await enPagina(async () => {
    const { renderizarMarkdown } = await import('/js/markdown.js');
    const div = document.createElement('div');
    div.innerHTML = renderizarMarkdown('[a](https://ejemplo.com) y [b](mailto:x@y.com)');
    return [...div.querySelectorAll('a')].map((a) => ({ href: a.getAttribute('href'), target: a.target, rel: a.rel }));
  });
  assert.equal(r.length, 2);
  for (const a of r) {
    assert.equal(a.target, '_blank');
    assert.equal(a.rel, 'noopener noreferrer');
  }
});

test('los links javascript: y otros esquemas se eliminan', async () => {
  const r = await enPagina(async () => {
    const { renderizarMarkdown } = await import('/js/markdown.js');
    const div = document.createElement('div');
    div.innerHTML = renderizarMarkdown('[a](javascript:alert(1)) [b](data:text/html,hola) [c](ftp://x.com/f) [d](http://ok.com) <a href="JaVaScRiPt:alert(1)">e</a>');
    return [...div.querySelectorAll('a')].map((a) => a.getAttribute('href'));
  });
  assert.deepEqual(r.filter(Boolean), ['http://ok.com']);
});

test('solo se cargan imágenes data:image, con loading="lazy"', async () => {
  const r = await enPagina(async () => {
    const { renderizarMarkdown } = await import('/js/markdown.js');
    const div = document.createElement('div');
    div.innerHTML = renderizarMarkdown('![a](https://ejemplo.com/a.png) ![b](http://ejemplo.com/b.png) ![c](data:image/png;base64,iVBORw0KGgo=) ![d](data:text/html;base64,AAAA) ![e](javascript:alert(1))');
    return [...div.querySelectorAll('img')].map((i) => ({ src: i.getAttribute('src'), lazy: i.getAttribute('loading') }));
  });
  assert.deepEqual(r.map((i) => i.src), ['data:image/png;base64,iVBORw0KGgo=']);
  for (const i of r) assert.equal(i.lazy, 'lazy');
});

test('una imagen de otro sitio se muestra como link seguro y no le pide nada a ese sitio', async () => {
  const contexto = await navegador.newContext();
  try {
    const pagina = await contexto.newPage();
    const errores = [];
    const afuera = [];
    pagina.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
    pagina.on('request', (r) => { if (!r.url().startsWith(servidor.url)) afuera.push(r.url()); });
    await pagina.goto(servidor.url + '/__prueba');
    const r = await pagina.evaluate(async () => {
      const { renderizarMarkdown } = await import('/js/markdown.js');
      const div = document.createElement('div');
      div.innerHTML = renderizarMarkdown([
        '![Un <b>gato</b> "gris"](https://fotos.ejemplo/gato.png?a=1&b=2 "título")',
        '![](https://fotos.ejemplo/sin-texto.png)',
        '[![insignia](https://fotos.ejemplo/i.svg)](https://destino.ejemplo/)',
        '[**![en negrita](https://fotos.ejemplo/n.svg)**](https://destino.ejemplo/n)',
        '![peligro](javascript:alert(1))',
        '![x](https://fotos.ejemplo/"onmouseover="window.pwned=1)',
      ].join('\n\n'));
      document.body.append(div);
      await new Promise((ok) => { setTimeout(ok, 200); });
      return {
        img: div.querySelectorAll('img').length,
        links: [...div.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.textContent, a.target, a.rel]),
        parrafos: [...div.querySelectorAll('p')].map((p) => p.textContent),
        raros: div.querySelectorAll('b, [onmouseover]').length,
      };
    });
    assert.equal(r.img, 0);
    assert.deepEqual(r.links.slice(0, 4).map(([href, texto]) => [href, texto]), [
      ['https://fotos.ejemplo/gato.png?a=1&b=2', 'Un <b>gato</b> "gris"'],
      ['https://fotos.ejemplo/sin-texto.png', 'Ver la imagen'],
      ['https://destino.ejemplo/', 'insignia'],
      ['https://destino.ejemplo/n', 'en negrita'],
    ]);
    for (const [, , destino, rel] of r.links) assert.deepEqual([destino, rel], ['_blank', 'noopener noreferrer']);
    assert.equal(r.parrafos[4], 'peligro');
    assert.ok(r.links.every(([href]) => href.startsWith('https://')));
    assert.equal(r.raros, 0);
    assert.deepEqual(afuera, []);
    assert.deepEqual(errores, []);
  } finally {
    await contexto.close();
  }
});

test('la salida no contiene atributos style', async () => {
  const r = await enPagina(async () => {
    const { renderizarMarkdown } = await import('/js/markdown.js');
    const div = document.createElement('div');
    div.innerHTML = renderizarMarkdown('<p style="color:red">hola</p>\n\n<span style="x">y</span> ![a](data:image/png;base64,iVBORw0KGgo=)\n\n```js\nlet a;\n```');
    return { elementos: div.querySelectorAll('[style]').length, hayImagen: !!div.querySelector('img') };
  });
  assert.equal(r.elementos, 0);
  assert.equal(r.hayImagen, true);
});

test('Copiar copia el código del bloque', async () => {
  const r = await enPagina(async () => {
    const { renderizarMarkdown, resaltarCodigo } = await import('/js/markdown.js');
    const div = document.createElement('div');
    div.innerHTML = renderizarMarkdown('```python\nprint("hola")\n```');
    document.body.append(div);
    resaltarCodigo(div);
    const boton = div.querySelector('.bloque-codigo button');
    const nombre = boton.getAttribute('aria-label') || boton.textContent;
    const antes = boton.textContent;
    boton.click();
    await new Promise((ok) => setTimeout(ok, 100));
    return { nombre, antes, tipo: boton.type, despues: boton.textContent, copiado: await navigator.clipboard.readText(), resaltado: div.querySelectorAll('code .hljs-built_in, code [class^="hljs-"]').length };
  }, undefined, { permisos: ['clipboard-read', 'clipboard-write'] });
  assert.equal(r.nombre, 'Copiar código');
  assert.equal(r.antes, 'Copiar');
  assert.equal(r.tipo, 'button');
  assert.equal(r.despues, 'Copiado');
  assert.equal(r.copiado.trim(), 'print("hola")');
  assert.ok(r.resaltado > 0);
});

test('si el portapapeles falla muestra "No se pudo copiar"', async () => {
  const r = await enPagina(async () => {
    const { renderizarMarkdown, resaltarCodigo } = await import('/js/markdown.js');
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('no')) }, configurable: true });
    const div = document.createElement('div');
    div.innerHTML = renderizarMarkdown('```\nx\n```');
    document.body.append(div);
    resaltarCodigo(div);
    const boton = div.querySelector('.bloque-codigo button');
    boton.click();
    await new Promise((ok) => setTimeout(ok, 100));
    return boton.textContent;
  });
  assert.equal(r, 'No se pudo copiar');
});

test('resaltarCodigo dos veces no resalta ni agrega botones de más', async () => {
  const r = await enPagina(async () => {
    const { renderizarMarkdown, resaltarCodigo } = await import('/js/markdown.js');
    const div = document.createElement('div');
    div.innerHTML = renderizarMarkdown('```js\nconst a = 1;\n```\n\n```sql\nSELECT 1;\n```');
    document.body.append(div);
    resaltarCodigo(div);
    const html1 = div.innerHTML;
    resaltarCodigo(div);
    return { igual: html1 === div.innerHTML, botones: div.querySelectorAll('button').length, pres: div.querySelectorAll('pre').length, texto: div.querySelector('code').textContent };
  });
  assert.equal(r.igual, true);
  assert.equal(r.botones, 2);
  assert.equal(r.texto.trim(), 'const a = 1;');
});
