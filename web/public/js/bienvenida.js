// La Bienvenida: el diálogo de la primera vez. Se cierra solo con "Empezar", que se habilita al
// marcar que se leyeron los Términos y la Privacidad (se abren en otra pestaña, así el diálogo no se
// pierde). Queda anotado en localStorage['quantum.acepto']; si el navegador no deja guardar, vale
// mientras la pestaña esté abierta.
import { t } from './textos.js';
import { aviso } from './flotantes.js';

const CLAVE = 'quantum.acepto';
// Los atajos de la app: atrás del diálogo no se ve lo que hacen.
const ATAJOS = new Set(['b', 'k', 'o', ',', '/']);

const $ = (id) => document.getElementById(id);

function yaAcepto() {
  try {
    return Boolean(localStorage.getItem(CLAVE));
  } catch {
    return false;
  }
}

export function iniciarBienvenida() {
  if (yaAcepto()) return;
  const dialogo = $('bienvenida');
  const casilla = $('acepto');
  const empezar = $('b-empezar');
  const escuchas = new AbortController(); // se sueltan todos juntos al aceptar
  const { signal } = escuchas;

  const terminar = () => {
    escuchas.abort();
    dialogo.close();
  };

  // Al recargar, algunos navegadores recuerdan la casilla marcada: se empieza siempre de cero.
  casilla.checked = false;
  empezar.disabled = true;
  casilla.addEventListener('change', () => { empezar.disabled = !casilla.checked; }, { signal });
  empezar.addEventListener('click', (ev) => {
    if (!casilla.checked) return;
    try { localStorage.setItem(CLAVE, '1'); } catch { /* vale para esta pestaña */ }
    const conTeclado = ev.detail === 0;
    terminar();
    // Tocando no: en el celular abriría el teclado.
    if (conTeclado) $('texto').focus({ preventScroll: true });
    aviso(t('bienvenida.listo'));
  }, { signal });

  // Escape no la saltea. El gesto de volver de Android puede cerrar un <dialog> igual: se reabre.
  dialogo.addEventListener('cancel', (ev) => ev.preventDefault(), { signal });
  dialogo.addEventListener('close', () => dialogo.showModal(), { signal });
  // En window y en captura: también vale si el foco quedó en la página (al tocar afuera).
  window.addEventListener('keydown', (ev) => {
    const atajo = ev.ctrlKey || ev.metaKey;
    if (ev.key !== 'Escape' && !atajo) return;
    ev.stopPropagation();
    if (ev.key === 'Escape' || ATAJOS.has(ev.key.toLowerCase())) ev.preventDefault();
  }, { signal, capture: true });
  // Si se acepta en otra pestaña, acá también.
  window.addEventListener('storage', (ev) => {
    if (ev.key === CLAVE && ev.newValue) terminar();
  }, { signal });

  dialogo.showModal();
}
