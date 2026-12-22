// El formato de un plugin: un SKILL.md con encabezado (name, description y, si quiere,
// quantum-categoria y quantum-icono) y las instrucciones abajo. Es el mismo de las skills de Claude.
// Lo usan el Worker (src/plugins.js y src/chat.js) y el navegador, así los topes y la lectura son
// los mismos de los dos lados. No depende de nada: ni del DOM ni de los textos de la interfaz.

export const MAX_PLUGINS = 8; // activos en un mismo pedido
export const MAX_NOMBRE_PLUGIN = 60;
export const MAX_DESCRIPCION = 500;
export const MAX_INSTRUCCIONES_PLUGIN = 12000; // de cada uno
export const MAX_INSTRUCCIONES_TOTAL = 24000; // de todos los activos juntos
export const MAX_BYTES_SKILL = 64 * 1024;

const CLAVES = { name: 'nombre', description: 'descripcion', 'quantum-categoria': 'categoria', 'quantum-icono': 'icono' };
const MAX_RENGLONES_ENCABEZADO = 200;
// Caracteres de control e invisibles (ancho cero, cambios de dirección, rellenos, selectores de
// variación y etiquetas de Unicode): en un nombre solo sirven para engañar.
const RAROS = /[\u0000-\u001f\u007f-\u009f\u00a0\u00ad\u034f\u115f\u1160\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0d\ufeff\uffa0\u{e0000}-\u{e0fff}]+/gu;

// Un texto de una sola línea, sin caracteres raros y de hasta max caracteres (sin partir un emoji).
export function enUnaLinea(texto, max) {
  const limpio = String(texto ?? '').slice(0, max * 20).replace(RAROS, ' ').replace(/\s+/g, ' ').trim();
  if (limpio.length <= max) return limpio;
  let corte = limpio.slice(0, max - 1);
  if (/[\uD800-\uDBFF]$/.test(corte)) corte = corte.slice(0, -1);
  return `${corte.trimEnd()}…`;
}

// Lo que una persona no vería al revisar el texto y la IA sí leería: ancho cero, cambios de dirección,
// rellenos, selectores de variación y las "etiquetas" de Unicode. Los emojis (U+200D y U+FE0F) quedan.
const ESCONDIDOS = /[\u00ad\u034f\u115f\u1160\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\u3164\ufe00-\ufe0d\ufeff\uffa0\u{e0000}-\u{e0fff}]/gu;

// Las instrucciones (o los ejemplos) de un plugin sin nada escondido, vengan de donde vengan.
export const limpiarTexto = (texto) => String(texto ?? '').replace(ESCONDIDOS, '').trim();

// Los comandos de Claude Code reciben lo que se escribe después de "/comando" en $ARGUMENTS. Acá eso es el mensaje.
export const sinArgumentos = (texto) => texto.replace(/\$ARGUMENTS\b/g, 'lo que la persona escriba en su mensaje');

// Corta un texto largo en el último renglón que entra (o donde caiga, sin partir un emoji).
export function recortarTexto(texto, max) {
  if (texto.length <= max) return texto;
  let corte = texto.slice(0, max);
  const renglon = corte.lastIndexOf('\n');
  if (renglon > max * 0.8) corte = corte.slice(0, renglon);
  else if (/[\uD800-\uDBFF]$/.test(corte)) corte = corte.slice(0, -1);
  return corte.trimEnd();
}

const indentada = (linea) => linea === '' || linea[0] === ' ' || linea[0] === '\t';

function entreComillas(texto) {
  const comilla = texto[0];
  let i = 1;
  while (i < texto.length) {
    if (comilla === '"' && texto[i] === '\\') i += 2;
    else if (texto[i] !== comilla) i += 1;
    else if (comilla === "'" && texto[i + 1] === "'") i += 2;
    else break;
  }
  const adentro = texto.slice(1, i);
  if (comilla === "'") return adentro.replaceAll("''", "'");
  try {
    return JSON.parse(`"${adentro}"`);
  } catch {
    return adentro.replaceAll('\\"', '"');
  }
}

// Un YAML mínimo: solo las claves de CLAVES, en el primer nivel. Lo demás se saltea.
function leerEncabezado(lineas) {
  const datos = {};
  for (let i = 0; i < lineas.length; i++) {
    const linea = lineas[i];
    const corte = indentada(linea) ? -1 : linea.indexOf(':');
    const campo = corte > 0 && Object.hasOwn(CLAVES, linea.slice(0, corte)) ? CLAVES[linea.slice(0, corte)] : null;
    if (!campo) continue;
    const valor = linea.slice(corte + 1).trim();
    if (valor[0] === '"' || valor[0] === "'") {
      datos[campo] = entreComillas(valor);
      continue;
    }
    const partes = valor[0] === '|' || valor[0] === '>' ? [] : [valor.split(' #', 1)[0]];
    while (i + 1 < lineas.length && indentada(lineas[i + 1])) partes.push(lineas[++i].trim());
    datos[campo] = partes.filter(Boolean).join(' ');
  }
  return datos;
}

// Lee un SKILL.md. Lo que falta queda en ''; sin encabezado, todo el texto son las instrucciones.
export function leerSkill(texto) {
  const lineas = String(texto ?? '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n');
  let datos = {};
  let cuerpo = lineas;
  if (lineas[0].trimEnd() === '---') {
    const fin = lineas.findIndex((l, i) => i > 0 && l.trimEnd() === '---');
    if (fin > 0) {
      datos = leerEncabezado(lineas.slice(1, Math.min(fin, MAX_RENGLONES_ENCABEZADO + 1)));
      cuerpo = lineas.slice(fin + 1);
    }
  }
  return {
    nombre: enUnaLinea(datos.nombre, MAX_NOMBRE_PLUGIN),
    descripcion: enUnaLinea(datos.descripcion, MAX_DESCRIPCION),
    categoria: enUnaLinea(datos.categoria, 40),
    icono: enUnaLinea(datos.icono, 40),
    instrucciones: limpiarTexto(cuerpo.join('\n')),
  };
}

// Un renglón que abre o cierra un bloque de código: { marca: '`' | '~', largo, info } o null.
function valla(linea) {
  const m = /^ {0,3}(`{3,}|~{3,})([^`]*)$/.exec(linea);
  return m && { marca: m[1][0], largo: m[1].length, info: m[2].trim() };
}

// El SKILL.md que escribe la IA, que puede venir adentro de un bloque de código, con una frase antes o
// después y con sus propios bloques adentro. Es lo mismo que leerSkill más cortado: true si le falta el
// final (quedó un bloque sin cerrar); en ese caso trae todo lo que llegó.
export function leerBorrador(texto) {
  const lineas = String(texto ?? '').replace(/\r\n?/g, '\n').split('\n');
  const vallas = lineas.map(valla);
  const conTexto = (desde) => lineas.findIndex((l, i) => i >= desde && l.trim() !== '');
  const esEncabezado = (i) => i >= 0 && lineas[i].trim() === '---' && /^(?:name|description)\s*:/i.test(lineas[conTexto(i + 1)] ?? '');

  // El bloque de afuera es el primero, si adentro empieza el archivo.
  const abre = vallas.findIndex(Boolean);
  const encabezado = lineas.findIndex((l, i) => l.trim() === '---' && esEncabezado(i));
  const deAfuera = abre >= 0 && (encabezado < 0 || abre < encabezado)
    && (conTexto(abre + 1) === encabezado || (encabezado < 0 && /^(?:markdown|md|yaml)$/i.test(vallas[abre].info)));
  if (!deAfuera) {
    const desde = Math.max(0, encabezado);
    let dentro = null;
    for (const v of vallas.slice(desde)) {
      if (!v) continue;
      if (!dentro) dentro = v;
      else if (v.marca === dentro.marca && v.largo >= dentro.largo && !v.info) dentro = null;
    }
    return { ...leerSkill(lineas.slice(desde).join('\n')), cortado: dentro !== null };
  }

  const { marca, largo } = vallas[abre];
  const igual = (v) => v && v.marca === marca && v.largo === largo && !v.info;
  const ultima = vallas.findLastIndex((v, i) => i > abre && igual(v));
  let dentro = null; // el bloque interno abierto
  let cierra = -1;
  for (let i = abre + 1; i < lineas.length && cierra < 0; i++) {
    const v = vallas[i];
    if (!v) continue;
    if (dentro) {
      if (v.marca === dentro.marca && v.largo >= dentro.largo && !v.info) dentro = null;
    // La última igual a la que abrió es la que cierra, salvo que siga pegado un texto: ahí abre un ejemplo cortado.
    } else if (i === ultima && !(lineas[i + 1] ?? '').trim()) cierra = i;
    else if (v.marca !== marca || v.largo >= largo) dentro = v; // más corta que la de afuera, es texto
  }
  return { ...leerSkill(lineas.slice(abre + 1, cierra < 0 ? undefined : cierra).join('\n').trimStart()), cortado: cierra < 0 };
}

export function escribirSkill({ nombre, descripcion, categoria, icono, instrucciones }) {
  const cabeza = [`name: ${JSON.stringify(nombre)}`, `description: ${JSON.stringify(descripcion ?? '')}`];
  if (categoria) cabeza.push(`quantum-categoria: ${JSON.stringify(categoria)}`);
  if (icono) cabeza.push(`quantum-icono: ${JSON.stringify(icono)}`);
  return `---\n${cabeza.join('\n')}\n---\n\n${String(instrucciones ?? '').trim()}\n`;
}

// Lo que viaja a la IA: las instrucciones y, si hay, los ejemplos (que en el editor van aparte).
export function textoCompleto({ instrucciones, ejemplos }) {
  const extra = String(ejemplos ?? '').trim();
  const base = String(instrucciones ?? '').trim();
  return extra ? `${base}\n\n## Ejemplos\n\n${extra}` : base;
}

// "Fichas y examen de práctica" -> "fichas-y-examen-de-practica": lo que se escribe después de "/".
export function aComando(nombre) {
  const base = String(nombre ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return base.slice(0, 40).replace(/-$/, '') || 'plugin';
}
