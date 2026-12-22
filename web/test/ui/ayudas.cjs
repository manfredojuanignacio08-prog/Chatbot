'use strict';
// Lo que comparten las pruebas de navegador.
const fs = require('node:fs');
const path = require('node:path');

// La fecha de los términos que la app da por aceptados (public/js/bienvenida.js).
const TERMINOS_DEL = /TERMINOS_DEL = '([\d-]+)'/.exec(
  fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'bienvenida.js'), 'utf8'),
)[1];

// Un contexto que abre la app como alguien que ya pasó por la Bienvenida: así cada prueba arranca
// en la app y no detrás del diálogo. Las pruebas de la Bienvenida usan { aceptado: false }.
async function nuevoContexto(navegador, opciones = {}, { aceptado = true } = {}) {
  const contexto = await navegador.newContext(opciones);
  if (aceptado) {
    await contexto.addInitScript((fecha) => {
      try {
        if (localStorage.getItem('quantum.acepto') === null) localStorage.setItem('quantum.acepto', fecha);
      } catch { /* sin localStorage: la prueba lo sacó a propósito */ }
    }, TERMINOS_DEL);
  }
  return contexto;
}

module.exports = { nuevoContexto, TERMINOS_DEL };
