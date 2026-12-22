// POST /api/plugins/github (con fetch simulado: nunca sale a internet) y el paquete de Quantum.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import worker from '../../src/index.js';
import { analizarUrl } from '../../src/plugins.js';
import { leerSkill } from '../../public/js/skill.js';
import { crearEntorno } from '../ayudas/entorno.mjs';

const KB = 1024;
const TOKEN = 'token-de-prueba';

const skill = (nombre, descripcion = `Cuándo usar ${nombre}`, cuerpo = `# ${nombre}\n\nHacé esto.`) => (
  `---\nname: ${nombre}\ndescription: ${descripcion}\n---\n\n${cuerpo}\n`);

function pedido(cuerpo, { ip = '203.0.113.7', encabezados = {} } = {}) {
  return new Request('https://q.test/api/plugins/github', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...encabezados },
    body: typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo),
  });
}
const enviar = (env, url, opciones) => worker.fetch(pedido({ url }, opciones), env);

// Un GitHub simulado con un repositorio. archivos: { ruta: texto | { texto, tam (declarado), estado } }.
function github({
  dueno = 'ana', repo = 'skills', rama = 'main', archivos = {}, licencia = { spdx_id: 'MIT', name: 'MIT License' },
  info = {}, arbol = {}, otras = {}, ramas = null,
} = {}) {
  const llamadas = [];
  const base = `https://api.github.com/repos/${dueno}/${repo}`;
  const fetchSimulado = async (url, init = {}) => {
    llamadas.push({ url, encabezados: new Headers(init.headers), redirect: init.redirect });
    if (otras[url]) return otras[url]();
    if (url === base) return Response.json({ full_name: `${dueno}/${repo}`, default_branch: rama, private: false, license: licencia, ...info });
    if (url.startsWith(`${base}/git/trees/`)) {
      // Como la API de verdad: "rama:carpeta" da solo esa carpeta, con las rutas desde ahí.
      const [pedida, carpeta = ''] = decodeURIComponent(url.slice(`${base}/git/trees/`.length).split('?')[0]).split(':');
      const prefijo = carpeta ? `${carpeta}/` : '';
      const adentro = Object.entries(archivos).filter(([path]) => path.startsWith(prefijo));
      if ((ramas && !ramas.includes(pedida)) || (carpeta && !adentro.length)) return new Response('{}', { status: 404 });
      return Response.json({
        sha: 'x', truncated: false, ...arbol,
        tree: adentro.map(([path, a]) => ({
          path: path.slice(prefijo.length), type: 'blob', mode: '100644', size: a.tam ?? Buffer.byteLength(a.texto ?? a),
        })),
      });
    }
    const crudo = `https://raw.githubusercontent.com/${dueno}/${repo}/`;
    if (url.startsWith(crudo)) {
      const ruta = decodeURIComponent(url.slice(crudo.length)).split('/').slice(1).join('/');
      const a = archivos[ruta];
      if (a?.estado) return new Response('no', { status: a.estado });
      if (a !== undefined) return new Response(a.texto ?? a);
    }
    return new Response('{}', { status: 404 });
  };
  return { llamadas, env: crearEntorno({ fetchSimulado }) };
}

// ---- la dirección ----

test('una URL que no es de GitHub responde 400 y no se pide nada', async () => {
  const { env, llamadas } = github();
  for (const url of [
    '', 'hola', 'https://gitlab.com/ana/skills', 'http://github.com/ana/skills', 'https://github.com.malo.com/ana/skills',
    'https://malo.com/https://github.com/ana/skills', 'https://github.com@malo.com/ana/skills', 'https://ana:clave@github.com/ana/skills',
    'https://github.com:8443/ana/skills', 'https://api.github.com/repos/ana/skills', 'https://raw.githubusercontent.com/ana/skills/main/SKILL.md',
    'https://gist.github.com/ana/123', 'file:///etc/passwd', 'https://169.254.169.254/ana/skills', 'https://github.com/ana',
    'https://github.com/ana/skills/blob/main/README.md', 'https://github.com/ana/skills/blob/main', 'https://github.com/ana/skills/tree', 'https://github.com/ana/skills/issues/1',
    `https://github.com/ana/${'a'.repeat(200)}`, 7, null, { a: 1 }, ['https://github.com/ana/skills'],
  ]) {
    const r = await enviar(env, url);
    assert.equal(r.status, 400, JSON.stringify(url));
    assert.equal((await r.json()).error, 'entrada');
  }
  for (const cuerpo of ['no es json', '[]', 'null', '{}', `{"url":"${'a'.repeat(5000)}"}`]) {
    assert.equal((await worker.fetch(pedido(cuerpo), env)).status, 400, cuerpo.slice(0, 20));
  }
  assert.equal(llamadas.length, 0);
});

test('dueño, repo, rama y ruta se validan: nada de .., barras escondidas ni caracteres de control', () => {
  const mal = [
    'https://github.com/../ana', 'https://github.com/-ana/skills', 'https://github.com/an%61%2Fx/skills', 'https://github.com/ana/..%2F..',
    'https://github.com/ana/sk%20ills', 'https://github.com/ana/skills/tree/..%2Fmain',
    'https://github.com/ana/skills/tree/main/%2e%2e%2fotro', 'https://github.com/ana/skills/tree/main/a%5Cb', 'https://github.com/ana/skills/tree/main/a%00b',
    'https://github.com/ana/skills/tree/main/a%0Ab', 'https://github.com/ana/skills/tree/ma%3Fin', 'https://github.com/ana/skills/tree/main/%zz',
    'https://github.com/ana/skills/tree/main//a', 'https://github.com/ana/.', 'https://github.com/ana\\skills\\tree\\..\\..',
  ];
  for (const url of mal) assert.equal(analizarUrl(url), null, url);
  assert.deepEqual(analizarUrl('https://github.com/ana/skills'), { dueno: 'ana', repo: 'skills', rama: null, ruta: '' });
  assert.deepEqual(analizarUrl('  https://github.com/ana/skills.git/ '), { dueno: 'ana', repo: 'skills', rama: null, ruta: '' });
  assert.deepEqual(analizarUrl('https://github.com/ana/skills?tab=readme-ov-file#uso'), { dueno: 'ana', repo: 'skills', rama: null, ruta: '' });
  assert.deepEqual(analizarUrl('https://github.com/ana/skills/tree/v1.2/plugins/mi%20skill/'),
    { dueno: 'ana', repo: 'skills', rama: 'v1.2', ruta: 'plugins/mi skill' });
});

// ---- lo que devuelve ----

test('un repo con dos SKILL.md los devuelve con nombre, descripción y licencia', async () => {
  const { env, llamadas } = github({ archivos: {
    'README.md': '# hola', 'skills/uno/SKILL.md': skill('uno', '"Usalo: siempre"'), 'skills/dos/SKILL.md': skill('dos', '>\n  Una línea\n  y otra'),
    'commands/revisar.md': '---\ndescription: Revisa un cambio\n---\nRevisá $ARGUMENTS y contá $ARGUMENTS.',
  } });
  const r = await enviar(env, 'https://github.com/ana/skills');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const datos = await r.json();
  assert.equal(datos.repo, 'ana/skills');
  assert.equal(datos.rama, 'main');
  assert.equal(datos.licencia, 'MIT');
  assert.deepEqual(datos.plugins.map((p) => [p.nombre, p.descripcion, p.ruta, p.tipo]), [
    ['uno', 'Usalo: siempre', 'skills/uno/SKILL.md', 'skill'],
    ['dos', 'Una línea y otra', 'skills/dos/SKILL.md', 'skill'],
    ['revisar', 'Revisa un cambio', 'commands/revisar.md', 'comando'],
  ]);
  assert.equal(datos.plugins[0].instrucciones, '# uno\n\nHacé esto.');
  assert.equal(datos.plugins[2].instrucciones, 'Revisá lo que la persona escriba en su mensaje y contá lo que la persona escriba en su mensaje.');
  assert.equal(new Set(datos.plugins.map((p) => p.id)).size, 3);
  for (const p of datos.plugins) assert.match(p.id, /^gh-[a-z0-9-]{1,100}$/);
  assert.deepEqual(datos.ignorados, []);
  // Solo los dos dominios de GitHub, siempre sin seguir redirecciones a ciegas.
  for (const l of llamadas) {
    assert.ok(['api.github.com', 'raw.githubusercontent.com'].includes(new URL(l.url).hostname), l.url);
    assert.equal(l.redirect, 'manual');
  }
  assert.equal(llamadas[1].url, 'https://api.github.com/repos/ana/skills/git/trees/main?recursive=1');
});

test('con /tree/rama/ruta lee solo esa carpeta de esa rama, con cada parte codificada', async () => {
  const { env, llamadas } = github({ archivos: {
    'a/SKILL.md': skill('afuera'), 'mis skills/x?y#z/SKILL.md': skill('adentro'), 'mis skills 2/SKILL.md': skill('parecida'),
  } });
  const datos = await (await enviar(env, 'https://github.com/ana/skills/tree/dev/mis%20skills')).json();
  assert.deepEqual(datos.plugins.map((p) => p.nombre), ['adentro']);
  assert.equal(datos.rama, 'dev');
  const urls = llamadas.map((l) => l.url);
  assert.ok(urls.includes('https://api.github.com/repos/ana/skills/git/trees/dev%3Amis%20skills?recursive=1'), 'pide solo esa carpeta');
  assert.ok(urls.includes('https://raw.githubusercontent.com/ana/skills/dev/mis%20skills/x%3Fy%23z/SKILL.md'));
  assert.equal(llamadas.length, 3);
});

test('un repo sin licencia lo dice, y sin frontmatter usa el nombre de la carpeta', async () => {
  const { env } = github({ licencia: null, archivos: { 'mapas/SKILL.md': 'Dibujá mapas.' } });
  const datos = await (await enviar(env, 'https://github.com/ana/skills')).json();
  assert.equal(datos.licencia, null);
  assert.equal(datos.plugins[0].nombre, 'mapas');
  assert.equal(datos.plugins[0].instrucciones, 'Dibujá mapas.');
  const otra = github({ licencia: { spdx_id: 'NOASSERTION', name: 'Other' }, archivos: { 'SKILL.md': skill('x') } });
  assert.equal((await (await enviar(otra.env, 'https://github.com/ana/skills')).json()).licencia, 'Other');
});

test('un SKILL.md de más de 64 KB y un script van a ignorados', async () => {
  const { env, llamadas } = github({ archivos: {
    'bien/SKILL.md': skill('bien'), 'grande/SKILL.md': skill('grande', 'x', 'a'.repeat(65 * KB)),
    // Este dice pesar poco: el tope se controla al leer, no por lo que declara.
    'mentira/SKILL.md': { texto: skill('mentira', 'x', 'a'.repeat(65 * KB)), tam: 10 },
    'bien/scripts/correr.sh': '#!/bin/sh', 'hooks/hooks.json': '{}', 'bien/logo.png': 'x', 'bien/referencia.md': 'más', 'LICENSE': 'MIT',
    'bien/LICENSE.txt': 'otra', 'bien/README.md': 'hola',
  } });
  const datos = await (await enviar(env, 'https://github.com/ana/skills')).json();
  assert.deepEqual(datos.plugins.map((p) => p.nombre), ['bien']);
  assert.deepEqual(Object.fromEntries(datos.ignorados.map((i) => [i.ruta, i.motivo])), {
    'grande/SKILL.md': 'grande', 'mentira/SKILL.md': 'grande', 'bien/scripts/correr.sh': 'script', 'hooks/hooks.json': 'hook',
    'bien/logo.png': 'binario', 'bien/referencia.md': 'apoyo',
    // La licencia propia de un plugin se avisa: puede ser distinta de la del repositorio.
    'bien/LICENSE.txt': 'licencia',
  });
  assert.ok(!llamadas.some((l) => l.url.includes('grande') || l.url.includes('correr.sh') || l.url.includes('logo')), 'lo que se ignora no se pide');
});

test('hasta 30 archivos y 512 KB en total: lo demás va a ignorados, sin pasarse de 50 pedidos', async () => {
  const muchos = Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`s${i}/SKILL.md`, skill(`s${i}`)]));
  const uno = github({ archivos: muchos });
  let datos = await (await enviar(uno.env, 'https://github.com/ana/skills')).json();
  assert.equal(datos.plugins.length, 30);
  assert.equal(datos.ignorados.filter((i) => i.motivo === 'limite').length, 15);
  assert.ok(uno.llamadas.length <= 32);

  // Doce de 60 KB que dicen pesar 1 byte: el total se corta al leer.
  const pesados = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [
    `p${i}/SKILL.md`, { texto: skill(`p${i}`, 'x', 'a'.repeat(60 * KB)), tam: 1 }]));
  const dos = github({ archivos: pesados });
  const r = await enviar(dos.env, 'https://github.com/ana/skills');
  const crudo = await r.text();
  datos = JSON.parse(crudo);
  assert.ok(datos.plugins.length >= 1 && datos.plugins.length <= 8, String(datos.plugins.length));
  assert.equal(datos.plugins.length + datos.ignorados.length, 12);
  assert.ok(datos.ignorados.every((i) => i.motivo === 'limite'));
  assert.ok(crudo.length < 540 * KB);
});

test('una respuesta sin fin no se lee entera', async () => {
  let trozos = 0;
  const infinito = () => new Response(new ReadableStream({
    pull(c) { trozos += 1; c.enqueue(new Uint8Array(16 * KB).fill(97)); },
  }));
  const { env } = github({
    archivos: { 'a/SKILL.md': { texto: 'x', tam: 5 }, 'b/SKILL.md': skill('b') },
    otras: { 'https://raw.githubusercontent.com/ana/skills/main/a/SKILL.md': infinito },
  });
  const datos = await (await enviar(env, 'https://github.com/ana/skills')).json();
  assert.deepEqual(datos.plugins.map((p) => p.nombre), ['b']);
  assert.ok(trozos < 12, `leyó ${trozos} trozos`);
  // Lo mismo con el árbol.
  trozos = 0;
  const otro = github({ otras: { 'https://api.github.com/repos/ana/skills/git/trees/main?recursive=1': infinito } });
  const r = await enviar(otro.env, 'https://github.com/ana/skills');
  assert.equal(r.status, 422);
  const error = await r.json();
  assert.equal(error.error, 'grande');
  assert.equal(error.mensaje, 'Ese repositorio es demasiado grande para revisarlo entero. Pegá el link de la carpeta del plugin.');
  assert.ok(trozos < 80, `leyó ${trozos} trozos`);
});

test('un repo sin SKILL.md responde 422', async () => {
  const { env } = github({ archivos: { 'README.md': 'hola', 'src/a.js': '1' } });
  const r = await enviar(env, 'https://github.com/ana/skills');
  assert.equal(r.status, 422);
  assert.equal((await r.json()).mensaje, 'Ese repositorio no tiene plugins que Quantum pueda usar.');
  const vacio = github({ archivos: { 'a/SKILL.md': '---\nname: a\n---\n  ' } });
  assert.equal((await enviar(vacio.env, 'https://github.com/ana/skills')).status, 422);
});

test('un repo que no existe, o uno privado, responde 404', async () => {
  const uno = github();
  const r = await enviar(uno.env, 'https://github.com/ana/otro');
  assert.equal(r.status, 404);
  assert.equal((await r.json()).mensaje, 'No encontré ese repositorio.');
  // Con GITHUB_TOKEN la API podría mostrar un repositorio privado de quien puso el token: no se lee.
  const dos = github({ info: { private: true }, archivos: { 'SKILL.md': skill('secreto') } });
  assert.equal((await enviar({ ...dos.env, GITHUB_TOKEN: TOKEN }, 'https://github.com/ana/skills')).status, 404);
  assert.equal(dos.llamadas.length, 1);
});

test('GitHub con 403 de límite responde 429, y caído responde 502', async () => {
  const base = 'https://api.github.com/repos/ana/skills';
  for (const [estado, esperado] of [[403, 429], [429, 429], [500, 502]]) {
    const { env } = github({ otras: { [base]: () => new Response('API rate limit exceeded', { status: estado }) } });
    const r = await enviar(env, 'https://github.com/ana/skills');
    assert.equal(r.status, esperado);
    const datos = await r.json();
    assert.equal(datos.error, 'proveedor');
    assert.equal(datos.mensaje, 'GitHub no respondió, probá en un rato.');
  }
  const { env } = github({ otras: { [base]: () => { throw new TypeError('sin red'); } } });
  assert.equal((await enviar(env, 'https://github.com/ana/skills')).status, 502);
});

test('el link de un SKILL.md o de un comando (/blob/) trae solo ese', async () => {
  const archivos = {
    'SKILL.md': skill('raiz'), 'a/SKILL.md': skill('a'), 'a/correr.sh': '1', 'a/b/SKILL.md': skill('b'), 'commands/uno.md': 'Uno', 'commands/dos.md': 'Dos',
  };
  for (const [ruta, nombre, ignorados] of [['a/SKILL.md', 'a', ['a/correr.sh']], ['commands/uno.md', 'uno', []], ['SKILL.md', 'raiz', []]]) {
    const { env, llamadas } = github({ archivos });
    const r = await enviar(env, `https://github.com/ana/skills/blob/main/${ruta}?plain=1#L3`);
    assert.equal(r.status, 200, ruta);
    const datos = await r.json();
    assert.deepEqual(datos.plugins.map((p) => [p.nombre, p.ruta]), [[nombre, ruta]]);
    assert.deepEqual(datos.ignorados.map((i) => i.ruta), ignorados);
    assert.equal(llamadas.filter((l) => l.url.includes('raw.')).length, 1);
  }
  assert.equal(analizarUrl('https://github.com/ana/skills/blob/main/a%2FSKILL.md'), null);
});

test('una rama con barra o una carpeta que no está responde 404 con una pista', async () => {
  for (const url of ['https://github.com/ana/skills/tree/release/2/skills', 'https://github.com/ana/skills/tree/main/no-esta', 'https://github.com/ana/skills/tree/otra']) {
    const { env } = github({ archivos: { 'a/SKILL.md': skill('a') }, ramas: ['main'] });
    const r = await enviar(env, url);
    assert.equal(r.status, 404, url);
    const datos = await r.json();
    assert.equal(datos.error, 'rama');
    assert.match(datos.mensaje, /rama.*barra/);
  }
});

test('un árbol con miles de rutas largas se ordena rápido, y las rutas de más de 1.000 caracteres no se miran', async () => {
  const hondo = 'd/'.repeat(490);
  const archivos = { 'skills/s/SKILL.md': skill('s'), 'skills/s/nota.txt': 'x' };
  for (let i = 0; i < 700; i++) archivos[`${hondo}f${i}.txt`] = 'x';
  for (let i = 0; i < 100; i++) archivos[`skills/s/${'e/'.repeat(500)}f${i}.txt`] = 'x';
  const { env } = github({ archivos });
  await enviar(env, 'https://github.com/ana/skills'); // en caliente
  const antes = process.cpuUsage();
  const r = await enviar(env, 'https://github.com/ana/skills');
  const { user, system } = process.cpuUsage(antes);
  const datos = await r.json();
  assert.deepEqual(datos.plugins.map((p) => p.nombre), ['s']);
  assert.deepEqual(datos.ignorados, [{ ruta: 'skills/s/nota.txt', motivo: 'apoyo' }]);
  assert.ok((user + system) / 1000 < 120, `${(user + system) / 1000} ms`); // con margen: la máquina se comparte
});

// ---- SSRF, token y claves ----

test('una redirección a otro dominio no se sigue; un repo que cambió de nombre sí', async () => {
  const base = 'https://api.github.com/repos/ana/skills';
  const redirigir = (location, status = 301) => () => new Response(null, { status, headers: { location } });
  for (const destino of [
    'https://malo.com/x', 'http://api.github.com/repositories/1', 'https://169.254.169.254/', 'https://api.github.com.malo.com/repositories/1',
    'https://api.github.com/user', 'https://raw.githubusercontent.com/ana/skills/main/SKILL.md',
  ]) {
    const { env, llamadas } = github({ otras: { [base]: redirigir(destino) } });
    assert.equal((await enviar({ ...env, GITHUB_TOKEN: TOKEN }, 'https://github.com/ana/skills')).status, 502, destino);
    assert.equal(llamadas.length, 1, destino);
  }
  const { env, llamadas } = github({
    dueno: 'nueva', archivos: { 'SKILL.md': skill('mudado') },
    otras: {
      [base]: redirigir('https://api.github.com/repositories/42'),
      'https://api.github.com/repositories/42': () => Response.json({ full_name: 'nueva/skills', default_branch: 'main', private: false }),
    },
  });
  const datos = await (await enviar(env, 'https://github.com/ana/skills')).json();
  assert.equal(datos.repo, 'nueva/skills');
  assert.equal(datos.plugins[0].nombre, 'mudado');
  assert.ok(llamadas.at(-1).url.startsWith('https://raw.githubusercontent.com/nueva/skills/main/'));

  // El archivo crudo que redirige a otro lado se ignora.
  const raro = github({
    archivos: { 'a/SKILL.md': skill('a'), 'b/SKILL.md': skill('b') },
    otras: { 'https://raw.githubusercontent.com/ana/skills/main/a/SKILL.md': redirigir('https://malo.com/', 302) },
  });
  const quedo = await (await enviar(raro.env, 'https://github.com/ana/skills')).json();
  assert.deepEqual(quedo.plugins.map((p) => p.nombre), ['b']);
  assert.deepEqual(quedo.ignorados, [{ ruta: 'a/SKILL.md', motivo: 'no-leido' }]);
  assert.ok(raro.llamadas.every((l) => !l.url.includes('malo.com')));
});

test('lo que dice la API tampoco arma direcciones sin validar', async () => {
  for (const info of [{ full_name: '../../user' }, { full_name: 'a/b/c' }, { default_branch: '../x' }, { default_branch: null }]) {
    const { env, llamadas } = github({ info });
    assert.equal((await enviar(env, 'https://github.com/ana/skills')).status, 502, JSON.stringify(info));
    assert.equal(llamadas.length, 1);
  }
  const { env, llamadas } = github({ archivos: { '../../otro/main/SKILL.md': skill('escapado'), 'ok/SKILL.md': skill('ok') } });
  const datos = await (await enviar(env, 'https://github.com/ana/skills')).json();
  assert.deepEqual(datos.plugins.map((p) => p.nombre), ['ok']);
  assert.ok(llamadas.every((l) => !l.url.includes('otro')));
});

test('GITHUB_TOKEN va solo a la API de GitHub y nunca vuelve en la respuesta ni en los registros', async () => {
  const { env, llamadas } = github({ archivos: { 'SKILL.md': skill('x') } });
  const registros = [];
  const antes = {};
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) { antes[k] = console[k]; console[k] = (...a) => registros.push(a.join(' ')); }
  let cuerpo;
  try {
    const r = await enviar({ ...env, GITHUB_TOKEN: TOKEN }, 'https://github.com/ana/skills', { encabezados: { 'x-quantum-claves': btoa('{"openai":"sk-propia"}') } });
    cuerpo = JSON.stringify([...r.headers]) + await r.text();
  } finally {
    Object.assign(console, antes);
  }
  assert.ok(!cuerpo.includes(TOKEN));
  assert.deepEqual(registros, []);
  for (const l of llamadas) {
    const esApi = new URL(l.url).hostname === 'api.github.com';
    assert.equal(l.encabezados.get('authorization'), esApi ? `Bearer ${TOKEN}` : null, l.url);
    assert.equal(l.encabezados.get('x-quantum-claves'), null);
    assert.ok(l.encabezados.get('user-agent'));
  }
  // Sin el secreto anda igual, sin encabezado de autorización.
  const sin = github({ archivos: { 'SKILL.md': skill('x') } });
  assert.equal((await enviar(sin.env, 'https://github.com/ana/skills')).status, 200);
  assert.ok(sin.llamadas.every((l) => !l.encabezados.has('authorization')));
});

test('tope diario por persona: el 21.º pedido responde 429 sin tocar GitHub ni el cupo de mensajes', async () => {
  const { env, llamadas } = github({ archivos: { 'SKILL.md': skill('x') } });
  for (let i = 0; i < 20; i++) assert.equal((await enviar(env, 'https://github.com/ana/skills')).status, 200);
  // Un link que no sirve no gasta.
  assert.equal((await enviar(env, 'https://gitlab.com/a/b')).status, 400);
  const van = llamadas.length;
  const r = await enviar(env, 'https://github.com/ana/skills');
  assert.equal(r.status, 429);
  assert.equal((await r.json()).error, 'cupo');
  assert.equal(llamadas.length, van);
  assert.equal((await enviar(env, 'https://github.com/ana/skills', { ip: '203.0.113.8' })).status, 200);
  const cupo = await (await worker.fetch(new Request('https://q.test/api/cupo', { headers: { 'cf-connecting-ip': '203.0.113.7' } }), env)).json();
  assert.equal(cupo.mensaje.usados, 0);
});

// ---- el paquete de Quantum ----

const PAQUETE = fileURLToPath(new URL('../../public/plugins/', import.meta.url));

test('el paquete: 17 plugins, cada SKILL.md completo, corto y de acuerdo con indice.json', () => {
  const indice = JSON.parse(readFileSync(`${PAQUETE}indice.json`, 'utf8'));
  assert.equal(indice.plugins.length, 17);
  // Las colecciones de terceros: solo links a GitHub que el Worker sabe leer, sin repetir.
  assert.equal(indice.terceros.length, 5);
  for (const p of indice.terceros) {
    assert.deepEqual(Object.keys(p).sort(), ['descripcion', 'nombre', 'url']);
    assert.ok(analizarUrl(p.url)?.ruta, `${p.nombre}: la carpeta, no el repositorio entero`);
    assert.ok(p.nombre.length <= 60 && p.descripcion.length <= 200, p.nombre);
  }
  assert.equal(new Set(indice.terceros.map((p) => p.url)).size, 5);
  const cuantos = {};
  for (const p of indice.plugins) cuantos[p.categoria] = (cuantos[p.categoria] ?? 0) + 1;
  assert.deepEqual(cuantos, { estudio: 3, comprension: 2, codigo: 4, diseno: 2, escritura: 3, datos: 1, trabajo: 2 });
  const carpetas = readdirSync(PAQUETE, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  assert.deepEqual(indice.plugins.map((p) => p.id).sort(), carpetas);
  for (const p of indice.plugins) {
    const texto = readFileSync(`${PAQUETE}${p.id}/SKILL.md`, 'utf8');
    assert.ok(texto.length <= 4000, `${p.id}: ${texto.length} caracteres`);
    const s = leerSkill(texto);
    assert.equal(s.nombre, p.nombre, p.id);
    assert.equal(s.descripcion, p.descripcion, p.id);
    assert.equal(s.categoria, p.categoria, p.id);
    assert.equal(s.icono, p.icono, p.id);
    for (const parte of ['## Cuándo usarlo', '## Pasos', '## Formato de salida', '## Qué no hacer']) {
      assert.ok(s.instrucciones.includes(parte), `${p.id} tiene "${parte}"`);
    }
    assert.match(s.instrucciones, /Ejemplo/, `${p.id} trae un ejemplo`);
    assert.ok(Array.isArray(p.palabras) && p.palabras.length >= 4, `${p.id} tiene palabras para la sugerencia`);
  }
});

const textoDelPaquete = (id) => readFileSync(`${PAQUETE}${id}/SKILL.md`, 'utf8');

test('los ejemplos del paquete cumplen lo que piden: contraste, resumen, página completa y fórmulas', () => {
  // Marca: todo color de texto llega a 4,5 sobre el fondo y la superficie, y los números impresos son los reales.
  const luz = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((suma, v, i) => suma + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contraste = (a, b) => (Math.max(luz(a), luz(b)) + 0.05) / (Math.min(luz(a), luz(b)) + 0.05);
  const filas = Object.fromEntries([...textoDelPaquete('marca').matchAll(/^\| ([^|]+) \| `(#[0-9A-F]{6})` \| ([^|]+) \| ([^|]*)\|$/gm)].map((m) => [m[1], { hex: m[2], dice: m[4] }]));
  assert.deepEqual(Object.keys(filas), ['Fondo', 'Superficie', 'Texto', 'Texto suave', 'Principal', 'Acento']);
  for (const rol of ['Texto', 'Texto suave', 'Principal', 'Acento']) {
    const { hex, dice } = filas[rol];
    const impresos = [...dice.matchAll(/(\d+,\d) (sobre fondo|sobre superficie|con texto blanco)/g)];
    assert.ok(impresos.length >= 2, rol);
    for (const [, numero, donde] of impresos) {
      const otro = { 'sobre fondo': filas.Fondo.hex, 'sobre superficie': filas.Superficie.hex, 'con texto blanco': '#FFFFFF' }[donde];
      const real = contraste(hex, otro);
      assert.ok(real >= 4.5, `${rol} ${donde}: ${real}`);
      assert.equal(Number(numero.replace(',', '.')), Math.floor(real * 10) / 10, `${rol} ${donde}`);
    }
  }

  // Resumen: entre 15 y 20 % del párrafo del ejemplo.
  const resumen = textoDelPaquete('resumen');
  const palabras = (x) => x.match(/\p{L}+/gu).length;
  const parrafo = palabras(/^> (.+)$/m.exec(resumen)[1]);
  const corto = palabras(/\*\*Resumen\*\*\n((?:- .+\n)+)/.exec(resumen)[1]);
  assert.ok(parrafo >= 90);
  assert.ok(corto / parrafo >= 0.15 && corto / parrafo <= 0.2, `${corto} de ${parrafo}`);

  // Interfaces: una página entera con variables, foco visible, estados y zonas para tocar.
  const html = /```html\n([\s\S]*?)\n```/.exec(textoDelPaquete('interfaces'))[1];
  for (const parte of ['<!doctype html>', 'lang="es"', 'name="viewport"', ':root {', 'var(--acento)', ':focus-visible', ':disabled', 'min-height: 44px', 'role="status"', '</html>']) {
    assert.ok(html.includes(parte), parte);
  }

  // Planillas: el separador de Google Sheets y la fórmula entera en inglés.
  const planillas = textoDelPaquete('planillas');
  assert.match(planillas, /separador depende de la configuración regional/);
  assert.ok(planillas.includes('=SUMIFS(C:C,B:B,"Norte",A:A,">="&DATE(2026,3,1),A:A,"<"&DATE(2026,4,1))'));
  for (const id of readdirSync(PAQUETE).filter((x) => !x.includes('.'))) assert.doesNotMatch(textoDelPaquete(id), /(?<!\p{L})dá(?!\p{L})/iu, id);
});
