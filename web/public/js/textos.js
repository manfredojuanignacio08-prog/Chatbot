// Todos los textos de la interfaz (español rioplatense). Las etapas siguientes suman inglés y portugués.
// En el HTML, los elementos piden su texto con data-t (contenido), data-t-aria (aria-label),
// data-t-title (title) y data-t-placeholder (placeholder).

// En una Mac los atajos usan ⌘ en lugar de Ctrl.
export const ES_MAC = typeof navigator !== 'undefined'
  && /mac|iphone|ipad|ipod/i.test(navigator.userAgentData?.platform || navigator.platform || '');
const mod = () => (ES_MAC ? '⌘' : 'Ctrl');

export const TEXTOS = {
  app: {
    nombre: 'Quantum',
  },
  barra: {
    etiqueta: 'Chats y proyectos',
    plegar: 'Plegar la barra',
    desplegar: 'Desplegar la barra',
    abrir: 'Abrir la barra',
    cerrar: 'Cerrar la barra',
    nuevo: 'Nuevo chat',
    buscar: 'Buscar',
    chats: 'Chats',
    proyectos: 'Proyectos',
    artefactos: 'Artefactos',
    plugins: 'Plugins',
    tareas: 'Tareas',
    lista: 'Chats',
    fijados: 'Fijados',
    recientes: 'Recientes',
    vacia: 'Tus chats van a aparecer acá.',
  },
  arriba: {
    vistas: 'Vista',
    normal: 'Normal',
    detallada: 'Detallada',
    enfoque: 'Enfoque',
    compartir: 'Compartir',
  },
  inicio: {
    titulo: 'Contame qué tenés que resolver',
    leyenda: (n) => (n > 0
      ? `Auto elige entre ${n} IAs gratis y te dice por qué.`
      : 'Auto elige la mejor IA gratis para cada cosa y te dice por qué.'),
    atomo: 'Las IAs disponibles hoy, en órbita alrededor de Quantum. Arrastralo para girarlo y tocá una para elegirla.',
    sugerencias: 'Sugerencias',
    ias: 'IAs disponibles',
    pieLegal: 'Quantum puede equivocarse: revisá lo importante.',
    terminos: 'Términos',
    privacidad: 'Privacidad',
  },
  // Cada sugerencia: [ícono, etiqueta, texto que se pone en la caja]
  sugerencias: [
    ['codigo', 'Código', 'Me tira error este código, ¿qué está mal?\n\n'],
    ['escribir', 'Escribir', 'Mejorá este mail para que sea más claro y más corto: '],
    ['aprender', 'Aprender', 'Explicame qué es una tasa de interés compuesta'],
    ['plan', 'Planear', 'Armame un plan para estudiar para un examen en dos semanas'],
    ['archivo', 'Resumir', 'Resumí este texto en cinco puntos: '],
  ],
  conversacion: {
    nota: 'Quantum usa IAs de varias empresas y puede equivocarse: revisá lo importante.',
  },
  caja: {
    etiqueta: 'Mensaje',
    placeholder: 'Escribí lo que necesitás',
    mas: 'Adjuntar y herramientas',
    modelo: 'Elegir IA',
    auto: 'Auto',
    mandar: 'Mandar',
  },
  atajos: {
    nuevo: () => `${mod()} ⇧ O`,
    buscar: () => `${mod()} K`,
    barra: () => `${mod()} B`,
    // "Plegar la barra (Ctrl B)"
    conAtajo: (accion, atajo) => `${accion} (${atajo})`,
  },
  avisos: {
    elegiste: (nombre) => `Elegiste ${nombre}`,
    auto: 'Auto elige por vos',
    deshacer: 'Deshacer',
    sinModelos: 'No pude traer la lista de IAs. Auto sigue andando.',
  },
  flotantes: {
    menu: 'Opciones',
  },
};

// Busca un texto por su clave con puntos ("barra.nuevo"). Si es una función, la llama con los argumentos.
export function t(clave, ...args) {
  const valor = clave.split('.').reduce((obj, parte) => (obj == null ? undefined : obj[parte]), TEXTOS);
  if (typeof valor === 'function') return valor(...args);
  if (valor === undefined) return clave;
  return valor;
}

const ATRIBUTOS = [
  ['data-t-aria', 'aria-label'],
  ['data-t-title', 'title'],
  ['data-t-placeholder', 'placeholder'],
];

// Pone los textos en los elementos marcados con data-t*.
export function aplicarTextos(raiz = document) {
  for (const el of raiz.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const [origen, destino] of ATRIBUTOS) {
    for (const el of raiz.querySelectorAll(`[${origen}]`)) el.setAttribute(destino, t(el.getAttribute(origen)));
  }
}
