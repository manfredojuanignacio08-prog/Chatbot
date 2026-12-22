// Artefactos: un bloque de código de más de 15 líneas o con nombre de archivo ("```python ventas.py")
// se ve en la respuesta como una tarjeta que abre el panel de la derecha, con el código resaltado,
// copiar, descargar y abrir en otra ventana. Se guardan con el chat (chat.artefactos).
import { t } from './textos.js';
import { icono } from './marca.js';
import { bloquesDeCodigo, resaltarTexto } from './markdown.js';
import { aviso, conTransicion } from './flotantes.js';
// app.js también importa (por chat.js) este módulo: ponerVista se usa solo al abrir el panel.
import { estado, ponerVista } from './app.js';

const MAX_LINEAS_EN_TEXTO = 15;
const MS_BLOB = 60000; // lo que vive la URL blob: de "abrir en otra ventana"

// lenguaje (como lo escribe la IA) -> [nombre para mostrar, extensión]
const LENGUAJES = {
  python: ['Python', 'py'], py: ['Python', 'py'],
  javascript: ['JavaScript', 'js'], js: ['JavaScript', 'js'], mjs: ['JavaScript', 'mjs'], cjs: ['JavaScript', 'cjs'],
  jsx: ['JSX', 'jsx'], typescript: ['TypeScript', 'ts'], ts: ['TypeScript', 'ts'], tsx: ['TSX', 'tsx'],
  html: ['HTML', 'html'], xml: ['XML', 'xml'], svg: ['SVG', 'svg'], css: ['CSS', 'css'], scss: ['SCSS', 'scss'],
  json: ['JSON', 'json'], yaml: ['YAML', 'yaml'], yml: ['YAML', 'yml'], toml: ['TOML', 'toml'], ini: ['INI', 'ini'],
  sql: ['SQL', 'sql'], bash: ['Bash', 'sh'], sh: ['Bash', 'sh'], shell: ['Bash', 'sh'], zsh: ['Zsh', 'zsh'],
  powershell: ['PowerShell', 'ps1'], ps1: ['PowerShell', 'ps1'], bat: ['Batch', 'bat'],
  java: ['Java', 'java'], kotlin: ['Kotlin', 'kt'], kt: ['Kotlin', 'kt'], swift: ['Swift', 'swift'],
  go: ['Go', 'go'], rust: ['Rust', 'rs'], rs: ['Rust', 'rs'], c: ['C', 'c'], h: ['C', 'h'],
  cpp: ['C++', 'cpp'], 'c++': ['C++', 'cpp'], csharp: ['C#', 'cs'], cs: ['C#', 'cs'], php: ['PHP', 'php'],
  ruby: ['Ruby', 'rb'], rb: ['Ruby', 'rb'], r: ['R', 'r'], lua: ['Lua', 'lua'], dart: ['Dart', 'dart'],
  markdown: ['Markdown', 'md'], md: ['Markdown', 'md'], dockerfile: ['Dockerfile', 'dockerfile'],
  text: [null, 'txt'], txt: [null, 'txt'], plaintext: [null, 'txt'],
};
const ATRIBUTO_NOMBRE = /(?:^|\s)(?:title|file|filename|archivo|nombre)=["']?([^"'\s]+)["']?/i;
const PARECE_ARCHIVO = /^[\w./-]*\w\.[A-Za-z0-9]*[A-Za-z][A-Za-z0-9]*$/;

const lenguajePorExtension = (nombre) => {
  const ext = nombre.split('.').pop().toLowerCase();
  return Object.keys(LENGUAJES).find((k) => LENGUAJES[k][1] === ext) || ext;
};

// "python", "js app.js", "python:ventas.py", "ventas.py" o 'js title="app.js"' -> { lenguaje, nombre }
function leerInfo(info) {
  const nombreAtributo = ATRIBUTO_NOMBRE.exec(info)?.[1];
  const partes = info.replace(new RegExp(ATRIBUTO_NOMBRE.source, 'gi'), ' ').split(/[\s:]+/).filter(Boolean);
  const nombre = (nombreAtributo || partes.find((p) => PARECE_ARCHIVO.test(p)) || '').split('/').pop();
  let lenguaje = (partes.find((p) => !PARECE_ARCHIVO.test(p)) || '').toLowerCase();
  if (!lenguaje && nombre) lenguaje = lenguajePorExtension(nombre);
  return { lenguaje, nombre };
}

// Los lenguajes de texto plano ("text", "txt") se muestran como "Texto", no como "TEXT".
export const nombreDeLenguaje = (lenguaje) => (LENGUAJES[lenguaje]
  ? LENGUAJES[lenguaje][0] || t('artefactos.texto')
  : (lenguaje ? lenguaje.toUpperCase() : t('artefactos.texto')));
const extensionDe = (lenguaje) => LENGUAJES[lenguaje]?.[1] || (/^[a-z0-9]{1,8}$/.test(lenguaje) ? lenguaje : 'txt');
const contarLineas = (codigo) => (codigo ? codigo.split('\n').length : 0);

// Todos los bloques de código de un texto, en el orden de sus <pre><code>, con su análisis.
export function analizarBloques(texto) {
  return bloquesDeCodigo(texto).map(({ info, codigo }, indice) => {
    const { lenguaje, nombre } = leerInfo(info);
    const lineas = contarLineas(codigo);
    return {
      indice, lenguaje, codigo, lineas,
      nombre: nombre || t('artefactos.sinNombre', extensionDe(lenguaje)),
      artefacto: Boolean(nombre) || lineas > MAX_LINEAS_EN_TEXTO,
    };
  });
}

// Los artefactos de una respuesta, listos para guardar con el chat.
export function artefactosDe(mensaje) {
  if (mensaje?.rol !== 'asistente' || !mensaje.texto) return [];
  return analizarBloques(mensaje.texto).filter((b) => b.artefacto).map((b) => ({
    id: `${mensaje.id}-${b.indice}`, mensajeId: mensaje.id, nombre: b.nombre, lenguaje: b.lenguaje,
    codigo: b.codigo, lineas: b.lineas, modelo: mensaje.modelo || null,
  }));
}

const subtitulo = (a) => t('artefactos.tipo', nombreDeLenguaje(a.lenguaje), t('artefactos.lineas', a.lineas));

// La tarjeta que reemplaza al bloque en la respuesta.
export function crearTarjeta(artefacto) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'tarjeta luz luz-borde inclina';
  b.dataset.accion = 'artefacto';
  b.dataset.artefacto = artefacto.id;
  b.insertAdjacentHTML('beforeend', `<span class="ic">${icono('codigo')}</span>`);
  const textos = document.createElement('span');
  textos.className = 't';
  const nombre = document.createElement('b');
  nombre.textContent = artefacto.nombre;
  const detalle = document.createElement('small');
  detalle.textContent = subtitulo(artefacto);
  textos.append(nombre, detalle);
  const abrir = document.createElement('span');
  abrir.className = 'abrir';
  abrir.append(t('artefactos.abrir'));
  abrir.insertAdjacentHTML('beforeend', icono('der'));
  b.append(textos, abrir);
  return b;
}

// ---- panel ----
let panel = null;
let abierto = null; // { artefacto, origen }

function boton(accion, nombreIcono, etiqueta) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'icono';
  b.dataset.panel = accion;
  b.setAttribute('aria-label', etiqueta);
  b.title = etiqueta;
  b.insertAdjacentHTML('beforeend', icono(nombreIcono));
  return b;
}

function pintarPanel(artefacto, nombreIA) {
  const cabeza = document.createElement('header');
  cabeza.insertAdjacentHTML('beforeend', `<span class="ic-art">${icono('codigo')}</span>`);
  const titulo = document.createElement('h2');
  titulo.className = 'art-nombre';
  titulo.id = 'art-nombre';
  titulo.textContent = artefacto.nombre;
  cabeza.append(
    titulo,
    boton('copiar', 'copiar', t('artefactos.copiar')),
    boton('descargar', 'descargar', t('artefactos.descargar')),
    boton('ventana', 'ventana', t('artefactos.ventana')),
    boton('cerrar', 'cerrar', t('artefactos.cerrar')),
  );

  const pestanas = document.createElement('div');
  pestanas.className = 'pestanas';
  pestanas.setAttribute('role', 'tablist');
  pestanas.setAttribute('aria-labelledby', 'art-nombre');
  const pestana = document.createElement('button');
  pestana.type = 'button';
  pestana.id = 'art-pestana';
  pestana.setAttribute('role', 'tab');
  pestana.setAttribute('aria-selected', 'true');
  pestana.setAttribute('aria-controls', 'art-cuerpo');
  pestana.textContent = t('artefactos.codigo');
  pestanas.append(pestana);

  const cuerpo = document.createElement('div');
  cuerpo.className = 'art-cuerpo';
  cuerpo.id = 'art-cuerpo';
  cuerpo.tabIndex = 0;
  cuerpo.setAttribute('role', 'tabpanel');
  cuerpo.setAttribute('aria-labelledby', 'art-pestana');
  const numeros = document.createElement('div');
  numeros.className = 'numeros';
  numeros.setAttribute('aria-hidden', 'true');
  numeros.textContent = Array.from({ length: artefacto.lineas }, (_, i) => i + 1).join('\n');
  const pre = document.createElement('pre');
  pre.className = 'codigo';
  const code = document.createElement('code');
  code.className = 'hljs';
  // resaltarTexto devuelve HTML saneado (solo <span class>): el código de la IA nunca entra crudo.
  code.innerHTML = resaltarTexto(artefacto.codigo, artefacto.lenguaje);
  pre.append(code);
  cuerpo.append(numeros, pre);

  const pie = document.createElement('footer');
  pie.textContent = t('artefactos.pie', nombreIA, nombreDeLenguaje(artefacto.lenguaje), t('artefactos.lineas', artefacto.lineas));

  panel.setAttribute('aria-labelledby', 'art-nombre');
  panel.replaceChildren(cabeza, pestanas, cuerpo, pie);
}

// El archivo siempre como texto plano: un HTML de la IA abierto en otra pestaña no se ejecuta.
const urlDeTexto = (codigo) => URL.createObjectURL(new Blob([codigo], { type: 'text/plain;charset=utf-8' }));

async function alTocarPanel(ev) {
  const b = ev.target.closest('[data-panel]');
  if (!b || !abierto) return;
  const { artefacto } = abierto;
  if (b.dataset.panel === 'cerrar') {
    cerrarPanel();
  } else if (b.dataset.panel === 'copiar') {
    try {
      await navigator.clipboard.writeText(artefacto.codigo);
      aviso(t('artefactos.copiado'));
    } catch {
      aviso(t('chat.noCopiado'));
    }
  } else if (b.dataset.panel === 'descargar') {
    const url = urlDeTexto(artefacto.codigo);
    const a = document.createElement('a');
    a.href = url;
    a.download = artefacto.nombre;
    a.hidden = true;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), MS_BLOB);
  } else if (b.dataset.panel === 'ventana') {
    const url = urlDeTexto(artefacto.codigo);
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), MS_BLOB);
  }
}

function iniciarPanel() {
  if (panel) return panel;
  panel = document.getElementById('panel');
  panel.addEventListener('click', alTocarPanel);
  panel.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    cerrarPanel();
  });
  return panel;
}

export const artefactoAbierto = () => abierto?.artefacto.id ?? null;

// origen: la tarjeta que lo abrió (el foco vuelve ahí al cerrar). nombreIA: quién lo escribió.
// Enfoque no muestra el panel: abrir un artefacto, que es pedirlo, pasa a la vista Normal.
export function abrirPanel(artefacto, { origen = null, nombreIA = '' } = {}) {
  iniciarPanel();
  if (estado.vista === 'enfoque') ponerVista('normal', { animar: false });
  abierto = { artefacto, origen };
  return conTransicion(() => {
    panel.hidden = false;
    pintarPanel(artefacto, nombreIA);
  }).then(() => panel.querySelector('[data-panel="cerrar"]')?.focus({ preventScroll: true }));
}

export function cerrarPanel({ devolverFoco = true } = {}) {
  if (!panel || panel.hidden) {
    abierto = null;
    return Promise.resolve();
  }
  const origen = abierto?.origen;
  abierto = null;
  const conFoco = panel.contains(document.activeElement);
  return conTransicion(() => {
    panel.hidden = true;
    panel.replaceChildren();
  }).then(() => {
    if (!devolverFoco || !conFoco) return;
    const destino = origen?.isConnected ? origen
      : (origen && document.querySelector(`[data-artefacto="${CSS.escape(origen.dataset.artefacto)}"]`));
    (destino || document.getElementById('texto'))?.focus({ preventScroll: true });
  });
}
