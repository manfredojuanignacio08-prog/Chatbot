// Se carga sin "defer" en el <head>: pone el tema y el movimiento guardados antes de pintar,
// así no hay un destello del tema equivocado. Es un archivo aparte porque la CSP no deja
// scripts en línea.
(function () {
  try {
    var raiz = document.documentElement;
    var tema = localStorage.getItem('quantum.tema');
    if (tema === 'claro' || tema === 'oscuro') raiz.setAttribute('data-tema', tema);
    if (localStorage.getItem('quantum.movimiento') === 'reducido') raiz.setAttribute('data-movimiento', 'reducido');
  } catch (e) {
    // Sin localStorage (modo privado estricto): queda el tema del sistema.
  }
})();
