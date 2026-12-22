// Markdown seguro: marked genera HTML y DOMPurify lo sanitiza antes de que llegue al DOM.
import { Marked } from '../vendor/marked.esm.js';
import DOMPurify from '../vendor/purify.es.mjs';
import hljs from '../vendor/highlight.min.js';
import { t } from './textos.js';

const ESQUEMAS_LINK = /^(?:https?|mailto):/i;
// La CSP solo deja cargar imágenes incluidas en el texto: las de otros sitios se muestran como link, así
// abrir una respuesta nunca le avisa nada al sitio de la imagen.
const IMAGEN_PERMITIDA = /^data:image\//i;
const IMAGEN_DE_AFUERA = /^https?:\/\//i;
const MS_COPIADO = 1500;

let purificador = null;

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapar = (t) => t.replace(/[&<>"']/g, (c) => ESCAPES[c]);

// Anota en las imágenes de un link que están ahí adentro (también si van en negrita).
function marcarImagenes(tokens) {
  for (const token of tokens ?? []) {
    if (token.type === 'image') token.enLink = true;
    else marcarImagenes(token.tokens);
  }
}

// El HTML crudo de una respuesta se muestra como texto literal; DOMPurify queda como segunda capa.
const marcado = new Marked({
  gfm: true,
  async: false,
  walkTokens(token) {
    if (token.type === 'link') marcarImagenes(token.tokens);
  },
  renderer: {
    html({ text, block }) {
      return block ? `<p>${escapar(text.trim())}</p>\n` : escapar(text);
    },
    image({ href, text, enLink }) {
      if (IMAGEN_PERMITIDA.test(href)) return false; // la arma marked, como siempre
      const nombre = escapar(text.trim() || t('chat.verImagen'));
      // Adentro de un link (las insignias de los README) queda el texto: un link no va adentro de otro.
      return IMAGEN_DE_AFUERA.test(href) && !enLink ? `<a href="${escapar(href)}">${nombre}</a>` : nombre;
    },
  },
});

function obtenerPurificador() {
  if (purificador) return purificador;
  purificador = DOMPurify(window);
  // Se ejecuta tras sanear los atributos de cada nodo; el registro ocurre una sola vez.
  purificador.addHook('afterSanitizeAttributes', (nodo) => {
    if (nodo.tagName === 'A' && nodo.hasAttribute('href')) {
      nodo.setAttribute('target', '_blank');
      nodo.setAttribute('rel', 'noopener noreferrer');
    }
    if (nodo.tagName === 'IMG') {
      // DOMPurify admite cualquier data: en img; aquí se restringe a data:image/.
      const src = (nodo.getAttribute('src') || '').trim();
      if (!IMAGEN_PERMITIDA.test(src)) {
        nodo.remove();
        return;
      }
      nodo.setAttribute('loading', 'lazy');
    }
  });
  return purificador;
}

export function renderizarMarkdown(texto) {
  const html = marcado.parse(String(texto ?? ''));
  return obtenerPurificador().sanitize(html, {
    USE_PROFILES: { html: true },
    ALLOWED_URI_REGEXP: ESQUEMAS_LINK,
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'video', 'audio', 'source', 'picture', 'track'],
    FORBID_ATTR: ['style', 'srcset', 'poster', 'background'],
  });
}

// Los bloques de código de un texto en Markdown, en el mismo orden en que quedan los <pre><code>
// de renderizarMarkdown: { info (lo que sigue a ```), codigo }.
export function bloquesDeCodigo(texto) {
  const bloques = [];
  marcado.walkTokens(marcado.lexer(String(texto ?? '')), (token) => {
    if (token.type === 'code') bloques.push({ info: (token.lang || '').trim(), codigo: token.text });
  });
  return bloques;
}

// Código resaltado como HTML (spans de highlight.js, saneados); sin lenguaje conocido, solo escapado.
export function resaltarTexto(codigo, lenguaje) {
  const texto = String(codigo ?? '');
  const html = lenguaje && hljs.getLanguage(lenguaje)
    ? hljs.highlight(texto, { language: lenguaje, ignoreIllegals: true }).value
    : escapar(texto);
  return obtenerPurificador().sanitize(html, { ALLOWED_TAGS: ['span'], ALLOWED_ATTR: ['class'] });
}

function crearBoton(codigo) {
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = 'boton-copiar';
  boton.textContent = t('codigo.copiar');
  boton.setAttribute('aria-label', t('codigo.copiarEtiqueta'));
  let temporizador = null;
  boton.addEventListener('click', async () => {
    let mensaje;
    try {
      await navigator.clipboard.writeText(codigo.textContent);
      mensaje = t('codigo.copiado');
    } catch {
      mensaje = t('codigo.noCopiado');
    }
    boton.textContent = mensaje;
    clearTimeout(temporizador);
    temporizador = setTimeout(() => { boton.textContent = t('codigo.copiar'); }, MS_COPIADO);
  });
  return boton;
}

export function resaltarCodigo(contenedor) {
  for (const codigo of contenedor.querySelectorAll('pre > code')) {
    if (codigo.dataset.resaltado) continue;
    codigo.dataset.resaltado = '1';
    const lenguaje = [...codigo.classList].find((c) => c.startsWith('language-'))?.slice(9);
    if (lenguaje && hljs.getLanguage(lenguaje)) hljs.highlightElement(codigo);
    else codigo.classList.add('hljs');
    const pre = codigo.parentElement;
    const envoltorio = document.createElement('div');
    envoltorio.className = 'bloque-codigo';
    pre.replaceWith(envoltorio);
    envoltorio.append(crearBoton(codigo), pre);
  }
}
