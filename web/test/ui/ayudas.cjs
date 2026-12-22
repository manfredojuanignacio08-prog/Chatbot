'use strict';
// Lo que comparten las pruebas de navegador.

// Un contexto que abre la app como alguien que ya pasó por la Bienvenida: así cada prueba arranca
// en la app y no detrás del diálogo. Las pruebas de la Bienvenida usan { aceptado: false }.
async function nuevoContexto(navegador, opciones = {}, { aceptado = true } = {}) {
  const contexto = await navegador.newContext(opciones);
  if (aceptado) {
    await contexto.addInitScript(() => {
      try {
        if (localStorage.getItem('quantum.acepto') === null) localStorage.setItem('quantum.acepto', '1');
      } catch { /* sin localStorage: la prueba lo sacó a propósito */ }
    });
  }
  return contexto;
}

module.exports = { nuevoContexto };
