// La Q de órbita y los íconos de la interfaz, como texto SVG (sin estilos en línea: los pinta app.css).

const TRAZOS = {
  mas: '<path d="M12 5v14M5 12h14"/>',
  buscar: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  chats: '<path d="M5 5h14v10H9l-4 4z"/>',
  carpeta: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  cubos: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  reloj: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  panelIzq: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
  panelDer: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M15 4v16"/>',
  fijar: '<path d="M12 17v5M8 3h8l-1 6 3 3H6l3-3z"/>',
  leido: '<circle cx="12" cy="12" r="4"/>',
  renombrar: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  compartir: '<path d="M12 3v12M7 8l5-5 5 5M5 14v6h14v-6"/>',
  copiar: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
  mover: '<path d="M3 7h6l2 2h10v10H3z"/><path d="M10 14h6M13 11l3 3-3 3"/>',
  proyecto: '<path d="M3 7h6l2 2h10v10H3z"/><path d="M12 11.5v5M9.5 14h5"/>',
  ventana: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M14 3h7v7M21 3l-9 9"/>',
  comentario: '<path d="M5 5h14v10H9l-4 4z"/><path d="M9 9h6M9 12h4"/>',
  archivar: '<path d="M4 7h16v13H4zM3 4h18v3H3zM10 11h4"/>',
  eliminar: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
  editar: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  voz: '<path d="M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/>',
  rama: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="9" r="2"/><path d="M6 7v10M18 11c0 4-6 3-12 6"/>',
  bien: '<path d="M7 11v9H4v-9zM7 11l4-7a2 2 0 0 1 3 2l-1 4h5a2 2 0 0 1 2 2l-2 6a2 2 0 0 1-2 2H7"/>',
  mal: '<path d="M17 13V4h3v9zM17 13l-4 7a2 2 0 0 1-3-2l1-4H6a2 2 0 0 1-2-2l2-6a2 2 0 0 1 2-2h9"/>',
  reintentar: '<path d="M4 12a8 8 0 0 1 14-5.3M20 4v5h-5M20 12a8 8 0 0 1-14 5.3M4 20v-5h5"/>',
  ok: '<path d="m5 12 5 5 9-10"/>',
  llave: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>',
  clip: '<path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7"/>',
  camara: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  web: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  pensar: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z"/>',
  plan: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  subir: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  cerrar: '<path d="M6 6l12 12M18 6 6 18"/>',
  descargar: '<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>',
  codigo: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>',
  abajo: '<path d="m6 9 6 6 6-6"/>',
  der: '<path d="m9 6 6 6-6 6"/>',
  izq: '<path d="m15 6-6 6 6 6"/>',
  arribaAbajo: '<path d="m8 9 4-4 4 4M8 15l4 4 4-4"/>',
  ajustes: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  ayuda: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.6V14M12 17.5v.01"/>',
  teclado: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  novedades: '<path d="M12 3l1.8 4.7L18.5 9l-4.7 1.8L12 15.5l-1.8-4.7L5.5 9l4.7-1.3zM18 15l.8 2.2 2.2.8-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z"/>',
  idioma: '<path d="M4 5h9M8.5 3v2M6 5c1 4 4 7 7 8M11 5c-1 4-4 7-7 8M13 21l4-10 4 10M14.5 17.5h5"/>',
  privacidad: '<path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/>',
  archivo: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  anclar: '<path d="M12 17v5M8 3h8l-1 6 3 3H6l3-3z"/>',
  parar: '<rect x="7" y="7" width="10" height="10" rx="2.5" fill="currentColor" stroke="none"/>',
  tabla: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 10h16M10 5v14"/>',
  paleta: '<path d="M12 3a9 9 0 0 0 0 18c1.2 0 1.6-1 1-2-.7-1.2 0-2.5 1.4-2.5H17a4 4 0 0 0 4-4C21 7 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7.5" r="1"/><circle cx="14.5" cy="7.5" r="1"/>',
  escribir: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
  aprender: '<path d="M3 8l9-4 9 4-9 4zM7 10v5c3 2 7 2 10 0v-5"/>',
  plug: '<path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5"/>',
  columnas: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
  imagen: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  rayo: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  grafico: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  presentacion: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8"/>',
  servidor: '<rect x="4" y="4" width="16" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2"/><path d="M8 7.5h.01M8 16.5h.01"/>',
  ojo: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  externo: '<path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5"/>',
};

const PUNTOS = '<circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/>';

export const ICONOS = Object.keys(TRAZOS).concat('puntos');

// Ícono de línea de 24×24 que toma el color del texto.
export function icono(nombre) {
  if (nombre === 'puntos') {
    return `<svg class="i" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">${PUNTOS}</svg>`;
  }
  return '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
    + `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${TRAZOS[nombre] || ''}</svg>`;
}

// La Q de órbita (web/DISENO.md): el electrón toma --c o, sin él, el degradado del espectro.
export function q({ clase = '' } = {}) {
  return `<svg class="q${clase ? ' ' + clase : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">`
    + '<g class="q-giro"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2.3" '
    + 'stroke-linecap="round" stroke-dasharray="42.27 8" stroke-dashoffset="40"/>'
    + '<circle class="q-e" cx="18.4" cy="18.4" r="2.9"/></g>'
    + '<circle cx="12" cy="12" r="2.1" fill="currentColor"/></svg>';
}

// Cambia los marcadores <i data-icono="nombre"> y <i data-q> del HTML por sus SVG.
export function ponerIconos(raiz = document) {
  for (const el of raiz.querySelectorAll('i[data-icono]')) el.outerHTML = icono(el.dataset.icono);
  for (const el of raiz.querySelectorAll('i[data-q]')) el.outerHTML = q({ clase: el.dataset.q });
}
