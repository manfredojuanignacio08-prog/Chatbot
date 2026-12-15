'use strict';
// Servidor estático mínimo para las pruebas de navegador: sirve web/public/.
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

function responder404(res) {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('No encontrado');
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
    if (req.method !== 'GET' && req.method !== 'HEAD') return responder404(res);
    if (ruta === '/__prueba') {
      res.writeHead(200, { 'content-type': TIPOS['.html'], 'cache-control': 'no-store' });
      return res.end(req.method === 'HEAD' ? undefined : PAGINA_PRUEBA);
    }
    let destino = resolverRuta(req.url);
    if (!destino) return responder404(res);
    fs.stat(destino, (err, info) => {
      if (!err && info.isDirectory()) destino = path.join(destino, 'index.html');
      fs.readFile(destino, (err2, datos) => {
        if (err2) return responder404(res);
        const tipo = TIPOS[path.extname(destino).toLowerCase()] || 'application/octet-stream';
        res.writeHead(200, { 'content-type': tipo, 'cache-control': 'no-store' });
        res.end(req.method === 'HEAD' ? undefined : datos);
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
