// El átomo 3D del inicio (canvas). Tres órbitas inclinadas, un anillo graduado de instrumento,
// una IA por electrón con su estela de luz y un núcleo de 9 partículas con un anillo iridiscente.
// Los colores salen de los tokens, leídos con una sonda dentro de la app (light-dark() se
// resuelve según el elemento). Se pausa fuera de pantalla, con la pestaña oculta, con "reducir
// movimiento" y después de un rato sin que nadie toque nada: vuelve a girar con cualquier movimiento.
import { movimientoReducido } from './luz.js';

const TAU = Math.PI * 2;
const INCLINACION = 1.18;
const GIROS = [0, Math.PI / 3, (2 * Math.PI) / 3];
const LATIDO = 1.6; // segundos entre una onda suave y la siguiente
const COLAPSO_MS = 450;
const REPOSO_MS = 30000; // sin actividad por este rato, se frena de a poco y deja de dibujar
const CASI_QUIETO = 0.02;
const ACTIVIDAD = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'focusin'];
const RADIO_TOQUE = { mouse: 18, pen: 18, touch: 28 };
const NUCLEO = Array.from({ length: 9 }, (_, k) => {
  const y = 1 - (2 * (k + 0.5)) / 9;
  const r = Math.sqrt(1 - y * y);
  const a = k * 2.39996;
  return { x: Math.cos(a) * r, y, z: Math.sin(a) * r, neutron: k % 3 === 1 };
});
// Orden de los colores del anillo iridiscente del núcleo (índices de IA, se recortan a las que hay).
const IRIDISCENCIA = [0, 3, 2, 5, 6, 4, 0];

const mcd = (a, b) => (b ? mcd(b, a % b) : a);

// El latido salta de a varias IAs para que dos seguidas no estén pegadas; el salto no comparte
// divisores con la cantidad de IAs, así recorre todas (con 10 IAs, saltar de a 5 visitaría solo 2).
export function pasoDeLatido(n) {
  if (n <= 2) return 1;
  for (let paso = 5; paso < 5 + n; paso++) {
    if (mcd(paso % n, n) === 1) return paso % n;
  }
  return 1;
}

const numeros = (color) => (color.match(/[\d.]+/g) || ['0', '0', '0']).slice(0, 3).map(Number);
const alfa = (color, a) => {
  const [r, g, b] = numeros(color);
  return `rgba(${r},${g},${b},${a})`;
};
const oscurecer = (color, f) => {
  const [r, g, b] = numeros(color);
  return `rgb(${Math.round(r * f)},${Math.round(g * f)},${Math.round(b * f)})`;
};

// ias: [{ nombre, para, color: '--ia-openai' }]
export function crearAtomo(canvas, { ias = [], alElegir, alResaltar } = {}) {
  const ctx = canvas.getContext('2d');
  const sonda = document.createElement('i');
  sonda.hidden = true;
  sonda.className = 'sonda';
  canvas.after(sonda);

  let W = 1;
  let H = 1;
  let dpr = 1;
  let visible = true;
  let raf = 0;
  let ultimo = 0;
  let reloj = 0;
  let proximoLatido = 1.4;
  let latido = 0;
  let focoAvisado = -1;
  let destruido = false;
  let ultimaActividad = performance.now();
  let pal = null;

  const s = {
    yaw: 0.5, pitch: -0.2, tYaw: 0, tPitch: 0, mYaw: 0, mPitch: 0, vYaw: 0,
    vel: 1, obj: 1, colapso: 0, elegida: -1, marcada: -1, hover: -1, resalto: -1, arrastre: null, giro: 0,
  };

  // Reparte las IAs en las tres órbitas, parejas en cada una.
  const n = ias.length;
  const orbitaDe = (i) => (n < 3 ? i : Math.floor((i * 3) / n));
  const porOrbita = [0, 0, 0];
  ias.forEach((_, i) => { porOrbita[orbitaDe(i)]++; });
  const vistos = [0, 0, 0];
  const electrones = ias.map((_, i) => {
    const o = orbitaDe(i);
    const k = vistos[o]++;
    return { i, o, t: (k * TAU) / porOrbita[o] + o * 0.7 };
  });
  const ondas = [];
  const pos2d = [];
  const saltoLatido = pasoDeLatido(n);

  const radio = () => Math.min(W, H * 1.15) * 0.4;

  function color(token) {
    sonda.style.color = `var(${token})`;
    return getComputedStyle(sonda).color;
  }

  function leerColores() {
    const tinta = color('--texto');
    const tinta2 = color('--texto-2');
    const colores = ias.map((ia) => color(ia.color || '--ia-propia'));
    const [r, g, b] = numeros(color('--fondo'));
    pal = {
      tinta, tinta2,
      tintaOsc: oscurecer(tinta, 0.55), tinta2Osc: oscurecer(tinta2, 0.6),
      ias: colores, iasOsc: colores.map((c) => oscurecer(c, 0.6)),
      oscuro: r * 0.3 + g * 0.59 + b * 0.11 < 80,
    };
  }

  function medir() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, r.width);
    H = Math.max(1, r.height);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    dibujar();
  }

  function rotar(x, y, z) {
    const yaw = s.yaw + s.tYaw;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    const p = s.pitch + s.tPitch;
    const cp = Math.cos(p);
    const sp = Math.sin(p);
    [y, z] = [y * cp - z * sp, y * sp + z * cp];
    return [x, y, z];
  }

  function enOrbita(o, t, r) {
    let x = Math.cos(t) * r;
    let y = Math.sin(t) * r;
    let z;
    [y, z] = [y * Math.cos(INCLINACION), y * Math.sin(INCLINACION)];
    const g = GIROS[o];
    const cg = Math.cos(g);
    const sg = Math.sin(g);
    [x, y] = [x * cg - y * sg, x * sg + y * cg];
    return rotar(x, y, z);
  }

  function enPlano(a, r, incl, h = 0) {
    const x = Math.cos(a) * r;
    let z = Math.sin(a) * r;
    let y = -h;
    [y, z] = [y * Math.cos(incl) - z * Math.sin(incl), y * Math.sin(incl) + z * Math.cos(incl)];
    return rotar(x, y, z);
  }

  function proyectar([x, y, z]) {
    const R = radio();
    const k = 3.4 / (3.4 + z);
    return [W / 2 + x * R * k, H / 2 + y * R * k, k, z];
  }

  function linea(a, b) {
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }

  function esfera(x, y, r, base, sombra, a, brillo = 0.92) {
    const g = ctx.createRadialGradient(x - r * 0.38, y - r * 0.42, r * 0.06, x, y, r * 1.04);
    g.addColorStop(0, `rgba(255,255,255,${brillo * a})`);
    g.addColorStop(0.32, alfa(base, a));
    g.addColorStop(1, alfa(sombra, a));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }

  function dibujar() {
    if (destruido) return;
    if (!pal) leerColores();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const R = radio();
    const cx = W / 2;
    const cy = H / 2;
    const e = s.colapso <= 0 ? 0 : 1 - Math.pow(1 - s.colapso, 3);
    const marcada = s.elegida >= 0 && e > 0 ? s.elegida : s.marcada;
    const foco = s.hover >= 0 ? s.hover : s.resalto;

    const fondo = ctx.createRadialGradient(cx, cy, R * 0.05, cx, cy, R * 1.25);
    fondo.addColorStop(0, alfa(pal.tinta, 0.075));
    fondo.addColorStop(0.5, alfa(pal.tinta, 0.028));
    fondo.addColorStop(1, alfa(pal.tinta, 0));
    ctx.fillStyle = fondo;
    ctx.fillRect(0, 0, W, H);

    // Todo lo que tiene profundidad se ordena de atrás hacia adelante.
    const items = [];
    let previo = proyectar(enPlano(s.giro, 1.2, 0.32));
    for (let j = 1; j <= 90; j++) {
      const p = proyectar(enPlano((j / 90) * TAU + s.giro, 1.2, 0.32));
      items.push({ z: (previo[3] + p[3]) / 2, f: 'anillo', a: previo, b: p });
      previo = p;
    }
    for (let j = 0; j < 60; j++) {
      const t = (j / 60) * TAU + s.giro;
      const largo = j % 5 === 0 ? 0.07 : 0.03;
      const a = proyectar(enPlano(t, 1.2, 0.32));
      items.push({ z: a[3], f: 'marca', a, b: proyectar(enPlano(t, 1.2, 0.32, largo)) });
    }

    ctx.lineCap = 'butt';
    for (let o = 0; o < 3; o++) {
      const tinte = marcada >= 0 && electrones[marcada]?.o === o ? marcada : -1;
      // Halo ancho y tenue de la órbita.
      ctx.strokeStyle = tinte >= 0 ? alfa(pal.ias[tinte], 0.14) : alfa(pal.tinta, 0.035);
      ctx.lineWidth = 6;
      ctx.beginPath();
      for (let j = 0; j <= 96; j++) {
        const p = proyectar(enOrbita(o, (j / 96) * TAU, 1));
        if (j) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]);
      }
      ctx.stroke();
      let ant = proyectar(enOrbita(o, 0, 1));
      for (let j = 1; j <= 96; j++) {
        const p = proyectar(enOrbita(o, (j / 96) * TAU, 1));
        items.push({ z: (ant[3] + p[3]) / 2, f: 'orbita', a: ant, b: p, tinte });
        ant = p;
      }
    }

    for (const el of electrones) {
      const sigue = s.elegida === el.i;
      const visib = sigue ? 1 : 1 - e;
      if (visib <= 0.01) {
        pos2d[el.i] = null;
        continue;
      }
      const r = sigue ? 1 : 1 - e;
      const p = proyectar(enOrbita(el.o, el.t, r));
      pos2d[el.i] = p;
      items.push({ z: p[3], f: 'electron', el, p, r, visib });
    }
    items.push({ z: 0, f: 'nucleo' });
    items.sort((a, b) => b.z - a.z);

    for (const it of items) {
      const cerca = (1 - it.z) / 2;
      if (it.f === 'orbita') {
        ctx.strokeStyle = it.tinte >= 0 ? alfa(pal.ias[it.tinte], 0.3 + 0.55 * cerca) : alfa(pal.tinta, 0.08 + 0.34 * cerca);
        ctx.lineWidth = 1.25 * it.a[2] * (it.tinte >= 0 ? 1.5 : 1);
        linea(it.a, it.b);
      } else if (it.f === 'anillo') {
        ctx.strokeStyle = alfa(pal.tinta, 0.05 + 0.13 * cerca);
        ctx.lineWidth = 0.8;
        linea(it.a, it.b);
      } else if (it.f === 'marca') {
        ctx.strokeStyle = alfa(pal.tinta, 0.06 + 0.24 * cerca);
        ctx.lineWidth = 0.9;
        linea(it.a, it.b);
      } else if (it.f === 'nucleo') {
        nucleo(cx, cy, R, e);
      } else {
        electron(it, e, foco, marcada);
      }
    }

    for (const o of ondas) {
      const p = pos2d[o.i];
      if (!p) continue;
      ctx.strokeStyle = alfa(pal.ias[o.i], (o.suave ? 0.34 : 0.65) * (1 - o.t));
      ctx.lineWidth = o.suave ? 1.2 : 2;
      ctx.beginPath();
      ctx.arc(p[0], p[1], 6 * p[2] + o.t * (o.suave ? 20 : 44), 0, TAU);
      ctx.stroke();
    }
    avisarFoco(foco);
  }

  function avisarFoco(foco) {
    if (!alResaltar) return;
    const p = foco >= 0 ? pos2d[foco] : null;
    if (p) {
      alResaltar(foco, { x: p[0], y: p[1] });
      focoAvisado = foco;
    } else if (focoAvisado >= 0) {
      alResaltar(-1, null);
      focoAvisado = -1;
    }
  }

  function nucleo(cx, cy, R, e) {
    const nr = R * 0.13;
    if (s.elegida >= 0 && e > 0) {
      const c = pal.ias[s.elegida];
      const halo = ctx.createRadialGradient(cx, cy, nr * 0.4, cx, cy, nr * 3.4);
      halo.addColorStop(0, alfa(c, 0.3 * e));
      halo.addColorStop(1, alfa(c, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, nr * 3.4, 0, TAU);
      ctx.fill();
    }
    const puntos = [];
    for (let j = 0; j <= 72; j++) puntos.push(proyectar(enPlano((j / 72) * TAU + s.giro * 2, 0.234, 0.55)));
    let trazo = alfa(pal.tinta, 0.5);
    if (ctx.createConicGradient && pal.ias.length) {
      trazo = ctx.createConicGradient(s.giro * 3, cx, cy);
      IRIDISCENCIA.forEach((k, ix, lista) => trazo.addColorStop(ix / (lista.length - 1), alfa(pal.ias[k % pal.ias.length], 0.85)));
    }
    const mitad = (atras) => {
      ctx.strokeStyle = trazo;
      for (let j = 1; j < puntos.length; j++) {
        const z = (puntos[j - 1][3] + puntos[j][3]) / 2;
        if ((z > 0) !== atras) continue;
        ctx.globalAlpha = atras ? 0.45 : 1;
        ctx.lineWidth = (atras ? 1.3 : 2) * puntos[j][2];
        linea(puntos[j - 1], puntos[j]);
      }
      ctx.globalAlpha = 1;
    };
    mitad(true);
    NUCLEO
      .map((q) => ({ p: proyectar(rotar(q.x * 0.072, q.y * 0.072, q.z * 0.072)), neutron: q.neutron }))
      .sort((a, b) => b.p[3] - a.p[3])
      .forEach(({ p, neutron }) => esfera(p[0], p[1], nr * 0.5 * p[2],
        neutron ? pal.tinta2 : pal.tinta, neutron ? pal.tinta2Osc : pal.tintaOsc, 1, 0.85));
    mitad(false);
  }

  function electron({ el, p, r, visib }, e, foco, marcada) {
    const c = pal.ias[el.i];
    const sel = s.elegida === el.i && e > 0;
    const brilla = sel || foco === el.i || marcada === el.i;
    const rad = 6.2 * p[2] * (sel ? 1 + 0.5 * e : 1) * (foco === el.i ? 1.3 : 1);
    // Estela: una cinta que se afina y se apaga hacia atrás.
    const largo = 0.5 + 0.24 * Math.min(s.vel, 6);
    const N = 28;
    const q = [p];
    for (let k = 1; k <= N; k++) q.push(proyectar(enOrbita(el.o, el.t - (k * largo) / N, r)));
    const borde = q.map((pt, k) => {
      const a = q[Math.max(0, k - 1)];
      const b = q[Math.min(N, k + 1)];
      const nx = a[1] - b[1];
      const ny = b[0] - a[0];
      const m = Math.hypot(nx, ny) || 1;
      const w = rad * 0.68 * (1 - k / N);
      return [pt[0] + (nx / m) * w, pt[1] + (ny / m) * w, pt[0] - (nx / m) * w, pt[1] - (ny / m) * w];
    });
    if (pal.oscuro) ctx.globalCompositeOperation = 'lighter';
    for (let k = 1; k <= N; k++) {
      const f = 1 - (k - 0.5) / N;
      const A = borde[k - 1];
      const B = borde[k];
      ctx.fillStyle = alfa(c, 0.55 * f * f * visib);
      ctx.beginPath();
      ctx.moveTo(A[0], A[1]);
      ctx.lineTo(B[0], B[1]);
      ctx.lineTo(B[2], B[3]);
      ctx.lineTo(A[2], A[3]);
      ctx.closePath();
      ctx.fill();
    }
    if (brilla || pal.oscuro) {
      const halo = ctx.createRadialGradient(p[0], p[1], rad * 0.6, p[0], p[1], rad * 3.4);
      halo.addColorStop(0, alfa(c, (brilla ? 0.32 : 0.16) * visib));
      halo.addColorStop(1, alfa(c, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(p[0], p[1], rad * 3.4, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    esfera(p[0], p[1], rad, c, pal.iasOsc[el.i], visib);
  }

  function paso(t) {
    raf = 0;
    if (destruido) return;
    const dt = Math.min(0.05, (t - (ultimo || t)) / 1000);
    ultimo = t;
    reloj += dt;
    // Mientras elige o colapsa no se duerme.
    const cansado = s.obj === 1 && s.elegida < 0 && !s.arrastre && t - ultimaActividad > REPOSO_MS;
    s.vel += ((cansado ? 0 : s.obj) - s.vel) * Math.min(1, dt * 3);
    s.tYaw += (s.mYaw - s.tYaw) * Math.min(1, dt * 5);
    s.tPitch += (s.mPitch - s.tPitch) * Math.min(1, dt * 5);
    if (!s.arrastre) {
      s.yaw += s.vYaw * dt;
      s.vYaw *= Math.pow(0.05, dt);
      s.yaw += dt * 0.08 * s.vel;
    }
    s.giro += dt * 0.12 * Math.min(s.vel, 3);
    for (const el of electrones) el.t += dt * (0.45 - el.o * 0.08) * s.vel;
    if (n && !cansado && s.obj === 1 && s.elegida < 0 && reloj > proximoLatido) {
      proximoLatido = reloj + LATIDO;
      ondas.push({ i: latido, t: 0, suave: true });
      latido = (latido + saltoLatido) % n;
    }
    for (let k = ondas.length - 1; k >= 0; k--) {
      ondas[k].t += dt / (ondas[k].suave ? 1.1 : 0.6);
      if (ondas[k].t >= 1) ondas.splice(k, 1);
    }
    dibujar();
    if (cansado && s.vel < CASI_QUIETO && !ondas.length) return; // despierta con alActuar()
    if (seMueve()) raf = requestAnimationFrame(paso);
  }

  const seMueve = () => visible && document.visibilityState === 'visible' && !movimientoReducido();

  // Arranca la animación si se puede; si no, dibuja un solo cuadro.
  function arrancar() {
    if (destruido) return;
    ultimaActividad = performance.now();
    if (seMueve()) {
      if (!raf) {
        ultimo = 0;
        raf = requestAnimationFrame(paso);
      }
    } else {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      dibujar();
    }
  }

  const quieto = () => !raf;

  function alActuar() {
    ultimaActividad = performance.now();
    if (!raf && seMueve()) arrancar();
  }

  function masCercana(x, y, alcance) {
    let mejor = -1;
    let dmin = alcance;
    pos2d.forEach((p, i) => {
      if (!p) return;
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d < dmin) {
        dmin = d;
        mejor = i;
      }
    });
    return mejor;
  }

  const local = (ev) => {
    const b = canvas.getBoundingClientRect();
    return [ev.clientX - b.left, ev.clientY - b.top];
  };

  function alMover(ev) {
    const [x, y] = local(ev);
    if (s.arrastre) {
      const dx = x - s.arrastre.x;
      s.yaw += dx * 0.01;
      s.vYaw = dx * 0.6;
      s.arrastre.x = x;
      s.arrastre.mov += Math.abs(dx);
    } else if (ev.pointerType !== 'touch') {
      s.mYaw = (x / W - 0.5) * 0.5;
      s.mPitch = (y / H - 0.5) * 0.4;
      if (movimientoReducido()) {
        s.tYaw = s.mYaw;
        s.tPitch = s.mPitch;
      }
    }
    if (ev.pointerType !== 'touch') s.hover = masCercana(x, y, RADIO_TOQUE.mouse);
    canvas.dataset.cursor = s.arrastre ? 'arrastra' : s.hover >= 0 ? 'elige' : 'gira';
    if (quieto()) dibujar();
  }

  function alSalir() {
    s.mYaw = 0;
    s.mPitch = 0;
    s.hover = -1;
    if (movimientoReducido()) {
      s.tYaw = 0;
      s.tPitch = 0;
    }
    if (quieto()) dibujar();
  }

  function alApretar(ev) {
    if (ev.button > 0) return;
    try { canvas.setPointerCapture(ev.pointerId); } catch { /* el puntero ya no existe */ }
    s.arrastre = { x: local(ev)[0], mov: 0 };
    canvas.dataset.cursor = 'arrastra';
  }

  function alSoltar(ev) {
    const a = s.arrastre;
    s.arrastre = null;
    canvas.dataset.cursor = 'gira';
    if (!a || a.mov >= 4) return;
    const [x, y] = local(ev);
    const i = masCercana(x, y, RADIO_TOQUE[ev.pointerType] || RADIO_TOQUE.mouse);
    if (i >= 0 && alElegir) alElegir(i);
  }

  function alCancelar() {
    s.arrastre = null;
    canvas.dataset.cursor = 'gira';
  }

  canvas.dataset.cursor = 'gira';
  canvas.addEventListener('pointermove', alMover);
  canvas.addEventListener('pointerleave', alSalir);
  canvas.addEventListener('pointerdown', alApretar);
  canvas.addEventListener('pointerup', alSoltar);
  canvas.addEventListener('pointercancel', alCancelar);
  for (const tipo of ACTIVIDAD) document.addEventListener(tipo, alActuar, { passive: true, capture: true });
  document.addEventListener('visibilitychange', arrancar);

  const tamano = new ResizeObserver(medir);
  tamano.observe(canvas);
  const vista = new IntersectionObserver(([entrada]) => {
    visible = entrada.isIntersecting;
    arrancar();
  });
  vista.observe(canvas);

  return {
    modo(m) {
      s.obj = m === 'eligiendo' ? 7 : 1;
      arrancar();
    },
    colapsar(i) {
      s.elegida = i;
      return new Promise((fin) => {
        if (movimientoReducido() || !visible) {
          s.colapso = 1;
          dibujar();
          fin();
          return;
        }
        const t0 = performance.now();
        const tic = (t) => {
          if (destruido) return fin();
          s.colapso = Math.min(1, (t - t0) / COLAPSO_MS);
          if (quieto()) dibujar();
          if (s.colapso < 1) requestAnimationFrame(tic); else fin();
        };
        requestAnimationFrame(tic);
      });
    },
    puntoEnPantalla(i) {
      const b = canvas.getBoundingClientRect();
      const p = pos2d[i];
      return p ? { x: b.left + p[0], y: b.top + p[1] } : { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    },
    resaltar(i) {
      s.resalto = i;
      if (quieto()) dibujar();
    },
    marcar(i) {
      s.marcada = i;
      if (quieto()) dibujar();
    },
    onda(i) {
      if (movimientoReducido() || i < 0 || i >= n) return;
      ondas.push({ i, t: 0 });
      arrancar();
    },
    reiniciar() {
      s.elegida = -1;
      s.colapso = 0;
      s.obj = 1;
      s.vel = 1;
      ondas.length = 0;
      arrancar();
    },
    redibujar() {
      leerColores();
      dibujar();
      arrancar();
    },
    destruir() {
      destruido = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      tamano.disconnect();
      vista.disconnect();
      canvas.removeEventListener('pointermove', alMover);
      canvas.removeEventListener('pointerleave', alSalir);
      canvas.removeEventListener('pointerdown', alApretar);
      canvas.removeEventListener('pointerup', alSoltar);
      canvas.removeEventListener('pointercancel', alCancelar);
      for (const tipo of ACTIVIDAD) document.removeEventListener(tipo, alActuar, { capture: true });
      document.removeEventListener('visibilitychange', arrancar);
      sonda.remove();
    },
  };
}
