'use strict';
// Servidor estático mínimo para las pruebas de navegador: sirve web/public/ como lo hace Cloudflare,
// con los encabezados de public/_headers (la misma CSP que el sitio publicado) y la página 404.html.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.resolve(__dirname, '..', '..', 'public');

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
};

function resolverRuta(urlCruda) {
  let ruta;
  try {
    ruta = decodeURIComponent(new URL(urlCruda, 'http://x').pathname);
  } catch {
    return null;
  }
  if (ruta.includes('\0')) return null;
  const destino = path.resolve(RAIZ, '.' + path.sep + ruta);
  if (destino !== RAIZ && !destino.startsWith(RAIZ + path.sep)) return null;
  return destino;
}

// Los encabezados de las reglas de public/_headers que valen para una ruta. Entiende lo que usa el
// archivo: una ruta por bloque (con * al final o exacta), "Nombre: valor" con sangría y comentarios.
function leerReglas() {
  let texto;
  try {
    texto = fs.readFileSync(path.join(RAIZ, '_headers'), 'utf8');
  } catch {
    return [];
  }
  const reglas = [];
  for (const linea of texto.split(/\r?\n/)) {
    if (!linea.trim() || linea.trim().startsWith('#')) continue;
    if (/^\s/.test(linea)) {
      const corte = linea.indexOf(':');
      reglas.at(-1).encabezados[linea.slice(0, corte).trim().toLowerCase()] = linea.slice(corte + 1).trim();
    } else {
      reglas.push({ ruta: linea.trim(), encabezados: {} });
    }
  }
  return reglas;
}

const REGLAS = leerReglas();
const encabezadosDe = (ruta) => Object.assign({}, ...REGLAS
  .filter((r) => (r.ruta.endsWith('*') ? ruta.startsWith(r.ruta.slice(0, -1)) : r.ruta === ruta))
  .map((r) => r.encabezados));

function responder404(res, ruta, conCuerpo = true) {
  let pagina = null;
  try {
    pagina = fs.readFileSync(path.join(RAIZ, '404.html'));
  } catch { /* sin 404.html: un 404 pelado, como Cloudflare */ }
  res.writeHead(404, { ...encabezadosDe(ruta), 'content-type': pagina ? TIPOS['.html'] : 'text/plain; charset=utf-8' });
  res.end(conCuerpo ? pagina ?? 'No encontrado' : undefined);
}

// Página en blanco solo para pruebas: nunca vive en public/.
const PAGINA_PRUEBA = '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>prueba</title></head><body></body></html>';

// ponerApi(fn) deja que una prueba atienda /api/* desde el servidor (por ejemplo, un streaming
// que llega de a poco y que se puede cortar); con null vuelve a responder 404.
function iniciarServidor() {
  let api = null;
  const servidor = http.createServer((req, res) => {
    const ruta = new URL(req.url, 'http://x').pathname;
    if (api && ruta.startsWith('/api/')) return api(req, res);
    const conCuerpo = req.method !== 'HEAD';
    const no = () => responder404(res, ruta, conCuerpo);
    if ((conCuerpo && req.method !== 'GET') || ruta === '/_headers' || ruta === '/404.html') return no();
    if (ruta === '/__prueba') {
      res.writeHead(200, { ...encabezadosDe(ruta), 'content-type': TIPOS['.html'], 'cache-control': 'no-store' });
      return res.end(conCuerpo ? PAGINA_PRUEBA : undefined);
    }
    let destino = resolverRuta(req.url);
    if (!destino) return no();
    fs.stat(destino, (err, info) => {
      if (!err && info.isDirectory()) {
        // Como Cloudflare: /terminos va a /terminos/.
        if (!ruta.endsWith('/')) {
          res.writeHead(307, { location: `${ruta}/` });
          return res.end();
        }
        destino = path.join(destino, 'index.html');
      }
      return fs.readFile(destino, (err2, datos) => {
        if (err2) return no();
        const tipo = TIPOS[path.extname(destino).toLowerCase()] || 'application/octet-stream';
        res.writeHead(200, { ...encabezadosDe(ruta), 'content-type': tipo, 'cache-control': 'no-store' });
        res.end(conCuerpo ? datos : undefined);
      });
    });
  });
  return new Promise((resolve, reject) => {
    servidor.once('error', reject);
    servidor.listen(0, '127.0.0.1', () => {
      const { port } = servidor.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        ponerApi: (fn) => { api = fn; },
        cerrar: () => new Promise((ok) => {
          servidor.closeAllConnections();
          servidor.close(() => ok());
        }),
      });
    });
  });
}

module.exports = { iniciarServidor };
