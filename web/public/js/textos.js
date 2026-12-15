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
    detener: 'Detener',
  },
  chat: {
    tuMensaje: 'Tu mensaje',
    respuestaDe: (nombre) => `Respuesta de ${nombre}`,
    respuesta: 'Respuesta',
    pensando: 'Pensando…',
    piensa: (nombre) => `${nombre} está pensando…`,
    comoPenso: 'Cómo lo pensó',
    // Lo que escucha el lector de pantalla cuando termina una respuesta (una sola vez, no por pedacito).
    anuncio: (nombre, texto) => `${nombre} respondió: ${texto}`,
    detenido: 'Detuviste la respuesta.',
    cortado: '(respuesta cortada)',
    recortado: 'La conversación es larga: usé los mensajes más recientes.',
    reintentar: 'Reintentar',
    probarOtro: 'Probar con otro',
    noEncontrado: 'No encontré ese chat.',
    sinGuardar: 'Esta conversación no se va a guardar: este navegador no deja guardar datos.',
    tituloRama: (titulo) => `Rama: ${titulo}`,
    ramificado: 'Se creó un chat nuevo desde este mensaje',
    eliminado: 'Mensaje eliminado',
    archivado: 'Mensaje archivado',
    mostrar: 'Mostrar',
    anclado: 'Anclado',
    irAlAnclado: 'Ir al mensaje anclado',
    quitarAnclado: 'Quitar el anclado',
    copiado: 'Copiado',
    noCopiado: 'No se pudo copiar',
    gracias: 'Gracias, lo tenemos en cuenta',
    sinVoz: 'Tu navegador no puede leer en voz alta',
    motivoReintento: 'reintento',
    motivoComparar: 'elegida al comparar',
    quedaste: (nombre) => `Te quedás con la respuesta de ${nombre}`,
    version: (i, n) => `Versión ${i} de ${n}`,
    tiempo: (segundos) => `${segundos} s`,
    tuClave: 'tu clave',
  },
  mensaje: {
    editar: 'Editar',
    editarEtiqueta: 'Editar mensaje',
    cancelar: 'Cancelar',
    guardar: 'Guardar y responder',
    copiar: 'Copiar',
    anterior: 'Versión anterior',
    siguiente: 'Versión siguiente',
    voz: 'Leer en voz alta',
    bien: 'Me gusta',
    mal: 'No me gusta',
    reintentarCon: 'Reintentar con otra IA',
    comparar: 'Comparar con otras IAs',
    mas: 'Más opciones',
    anclar: 'Anclar arriba del chat',
    desanclar: 'Quitar el anclado',
    ramificar: 'Ramificar en un chat nuevo',
    archivar: 'Archivar',
    eliminar: 'Eliminar',
    reintentarTitulo: 'Reintentar con',
    autoDetalle: 'Que Quantum elija',
  },
  porque: {
    etiqueta: 'Por qué esta IA',
    titulo: (nombre) => `Por qué ${nombre}`,
    clasifico: 'Auto leyó tu mensaje y lo clasificó así:',
    tipos: 'Tipo de pedido',
    intenciones: { charla: 'Charla', razonar: 'Razonar', codigo: 'Código' },
    cadena: (intencion) => `Cadena para ${intencion.toLowerCase()}`,
    respondio: 'respondió esta',
    fallo: 'no respondió o no tenía cupo',
    respaldo: 'de respaldo si la anterior falla o se queda sin cupo',
    conClave: 'con tu clave',
    clave: 'Si agregás una clave propia, Auto la prueba primero.',
    manualTitulo: 'La elegiste vos',
    manual: (nombre) => `Elegiste ${nombre} en el selector. Volvé a Auto para que Quantum elija por vos.`,
    reintentoTitulo: 'Pediste reintentar',
    reintento: (nombre) => `Esta respuesta la hizo ${nombre} porque la elegiste en Reintentar.`,
    compararTitulo: 'La elegiste al comparar',
    comparar: (nombre) => `Comparaste respuestas y te quedaste con la de ${nombre}.`,
  },
  comparar: {
    etiqueta: 'Comparación con otras IAs',
    quedarme: 'Quedarme con esta',
    sinOtras: 'Ahora no hay otras IAs para comparar.',
    sinCupo: 'Se terminó tu cupo gratis de hoy: comparar gasta un mensaje por IA.',
  },
  errores: {
    proveedor: 'No pude responder.',
    red: 'No pude conectarme. Revisá tu conexión y reintentá.',
    cupo: 'Se terminó tu cupo gratis de hoy.',
    clave: (proveedor) => `Tu clave de ${proveedor} no funciona.`,
    entrada: 'No pude mandar ese pedido.',
    vacia: 'La IA terminó sin escribir una respuesta.',
    agregarClave: 'Agregá tu clave',
    tusClaves: 'Tus claves',
    sinConfiguracion: 'Todavía no se pueden cargar claves en esta versión.',
  },
  codigo: {
    copiar: 'Copiar',
    copiarEtiqueta: 'Copiar código',
    copiado: 'Copiado',
    noCopiado: 'No se pudo copiar',
  },
  artefactos: {
    abrir: 'Abrir',
    codigo: 'Código',
    copiar: 'Copiar',
    copiado: 'Código copiado',
    descargar: 'Descargar',
    ventana: 'Abrir en otra ventana',
    cerrar: 'Cerrar',
    lineas: (n) => (n === 1 ? '1 línea' : `${n} líneas`),
    tipo: (lenguaje, lineas) => `Código · ${lenguaje} · ${lineas}`,
    pie: (ia, lenguaje, lineas) => `Lo escribió ${ia} · ${lenguaje} · ${lineas}`,
    sinNombre: (extension) => `codigo.${extension}`,
    texto: 'Texto',
    panel: (nombre) => `Artefacto: ${nombre}`,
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
