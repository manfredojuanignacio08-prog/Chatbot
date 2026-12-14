// La luz de Quantum: el puntero ilumina superficies y bordes, inclina tarjetas, enciende la mesa
// de luz del inicio, y la columna principal toma el color de la IA (luz ambiente).
// Todo con propiedades por elemento (setProperty): la CSP no permite estilos en línea.

const SELECTOR_LUZ = '.luz, .luz-borde, .inclina, .caja';
const INCLINACION_MAX = 3.5; // grados
const sistemaReduce = matchMedia('(prefers-reduced-motion: reduce)');

let raizLuz = null;
let quitarLuz = null;

// Con "reducir movimiento" del sistema o de la app (<html data-movimiento="reducido">) todo queda quieto.
export function movimientoReducido() {
  return sistemaReduce.matches || document.documentElement.dataset.movimiento === 'reducido';
}

export function alCambiarMovimiento(fn) {
  sistemaReduce.addEventListener('change', fn);
  return () => sistemaReduce.removeEventListener('change', fn);
}

function enderezar(el) {
  el.style.setProperty('--rx', '0deg');
  el.style.setProperty('--ry', '0deg');
}

export function iniciarLuz(raiz) {
  if (quitarLuz) quitarLuz();
  raizLuz = raiz;

  // Se procesa como mucho una vez por cuadro: primero se miden las cajas, después se escribe.
  let pendiente = null;
  let cuadro = 0;
  const pintar = () => {
    cuadro = 0;
    const ev = pendiente;
    pendiente = null;
    if (!ev) return;
    const el = ev.target instanceof Element ? ev.target.closest(SELECTOR_LUZ) : null;
    const conLuz = el && raiz.contains(el) ? el : null;
    const mesas = [...raiz.querySelectorAll('.mesa')].filter((m) => !m.closest('[hidden]'));
    const rLuz = conLuz?.getBoundingClientRect();
    const rMesas = mesas.map((m) => m.getBoundingClientRect());
    if (conLuz) {
      const x = ev.clientX - rLuz.left;
      const y = ev.clientY - rLuz.top;
      conLuz.style.setProperty('--mx', `${x}px`);
      conLuz.style.setProperty('--my', `${y}px`);
      if (conLuz.classList.contains('inclina') && !movimientoReducido() && rLuz.width && rLuz.height) {
        const k = INCLINACION_MAX * 2;
        conLuz.style.setProperty('--ry', `${((x / rLuz.width - 0.5) * k).toFixed(2)}deg`);
        conLuz.style.setProperty('--rx', `${((0.5 - y / rLuz.height) * k).toFixed(2)}deg`);
      }
    }
    mesas.forEach((mesa, i) => {
      mesa.style.setProperty('--gx', `${ev.clientX - rMesas[i].left}px`);
      mesa.style.setProperty('--gy', `${ev.clientY - rMesas[i].top}px`);
    });
  };
  const mover = (ev) => {
    if (ev.pointerType === 'touch') return;
    pendiente = { target: ev.target, clientX: ev.clientX, clientY: ev.clientY };
    if (!cuadro) cuadro = requestAnimationFrame(pintar);
  };

  const salir = (ev) => {
    const el = ev.target instanceof Element ? ev.target.closest('.inclina') : null;
    if (el && !el.contains(ev.relatedTarget)) enderezar(el);
  };

  document.addEventListener('pointermove', mover, { passive: true });
  document.addEventListener('pointerout', salir, { passive: true });
  quitarLuz = () => {
    if (cuadro) cancelAnimationFrame(cuadro);
    document.removeEventListener('pointermove', mover);
    document.removeEventListener('pointerout', salir);
    quitarLuz = null;
  };
  return quitarLuz;
}

// color: nombre de un token del espectro ("--ia-openai") o null para apagarla.
export function ambiente(color) {
  const destino = raizLuz?.querySelector('.principal') ?? document.querySelector('.principal');
  if (!destino) return;
  destino.style.setProperty('--amb', color ? `var(${color})` : 'transparent');
}
