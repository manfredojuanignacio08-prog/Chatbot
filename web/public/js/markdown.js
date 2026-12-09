// Markdown seguro: marked genera HTML y DOMPurify lo sanitiza antes de que llegue al DOM.
import { Marked } from '../vendor/marked.esm.js';
import DOMPurify from '../vendor/purify.es.mjs';
import hljs from '../vendor/highlight.min.js';

const ESQUEMAS_LINK = /^(?:https?|mailto):/i;
const IMAGEN_PERMITIDA = /^(?:https:|data:image\/)/i;
const MS_COPIADO = 1500;

let purificador = null;

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapar = (t) => t.replace(/[&<>"']/g, (c) => ESCAPES[c]);

// El HTML crudo de una respuesta se muestra como texto literal; DOMPurify queda como segunda capa.
const marcado = new Marked({
  gfm: true,
  async: false,
  renderer: {
    html({ text, block }) {
      return block ? `<p>${escapar(text.trim())}</p>\n` : escapar(text);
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
      // DOMPurify admite cualquier data: en img; aquí se restringe a https: y data:image/.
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

function crearBoton(codigo) {
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = 'boton-copiar';
  boton.textContent = 'Copiar';
  boton.setAttribute('aria-label', 'Copiar código');
  let temporizador = null;
  boton.addEventListener('click', async () => {
    let mensaje;
    try {
      await navigator.clipboard.writeText(codigo.textContent);
      mensaje = 'Copiado';
    } catch {
      mensaje = 'No se pudo copiar';
    }
    boton.textContent = mensaje;
    clearTimeout(temporizador);
    temporizador = setTimeout(() => { boton.textContent = 'Copiar'; }, MS_COPIADO);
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
