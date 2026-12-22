// Modo Auto: detecta la intención de un mensaje y arma la cadena ordenada de modelos a probar.
import { CADENAS_AUTO, CATALOGO, PROPIOS_PARA_CODIGO, PROVEEDORES } from './modelos.js';

const normalizar = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const PALABRAS_CODIGO = /\b(codigo|bug|funcion|script|python|javascript|typescript|react|php|json|html|css|sql)\b/;
const PATRONES_CODIGO = /(\bfunction |\bdef |\bclass \w+\s*[({:]|\bconst |\bimport |\bSELECT |<div)/;
// "error" es una palabra de todos los días ("cometí un error"): cuenta como código solo con otra señal técnica al
// lado (me tira un error, error 404, TypeError) o en el resto del mensaje.
const EXCEPCION = /\b[A-Z]\w*(?:Error|Exception)\b/;
const ERROR_TECNICO = new RegExp([
  '\\b(?:tir[ao]|da|dio|sale|salio|salta|salto|aparece|aparecio|devuelve|devolvio|marca|tengo|analiza|arregla\\w*|soluciona\\w*|entiendo)'
    + ' (?:un |el |este |ese |mucho )?error\\b',
  '\\berror (?:\\d{3}\\b|de (?:sintaxis|compilacion|conexion|ejecucion|servidor|red|tipo)\\b)',
].join('|'));
const COSAS_TECNICAS = /\b(?:compil\w*|consola|terminal|servidor|instal\w*|api|app|programa|windows|linux|excel|docker|npm|git)\b/;
const errorDeCodigo = (original, t) => EXCEPCION.test(original)
  || (/\berror\b/.test(t) && (ERROR_TECNICO.test(t) || COSAS_TECNICAS.test(t)));

const PALABRAS_RAZONAR = /\b(analiza|compara|paso a paso|plan|estrategia|por que)\b/;

// Para los mensajes de largo medio (de 200 a 1.200 letras) sin una palabra de las de arriba: pedidos de pensar,
// de calcular o de trabajar sobre un texto. Van por la raíz: "organiza" es organizame, organizá, organizar.
const SENALES_RAZONAR = new RegExp(`\\b(?:${[
  'analis\\w*', 'analiz\\w*', 'compar[ao]\\w*', 'evalu[ae]\\w*', 'explica\\w*', 'resum[ie]\\w*', 'argument\\w*', 'demostra\\w*', 'justifica\\w*',
  'organiza(?:me|nos|lo|la|r|rme|rnos)?', 'planific\\w*', 'planea\\w*', 'itinerario\\w*', 'cronograma\\w*', 'estrateg\\w*', 'diagnostic\\w*',
  'calcul[aeo]\\w*', 'cuentas', 'porcentaje\\w*', 'presupuest\\w*', 'costos?', 'riesgos?', 'inversion\\w*', 'hipotesis', 'teorema\\w*',
  'convien\\w*', 'elegir\\w*', 'te quedari\\w+', 'vale la pena', 'cada paso', 'cuanto (?:se )?(?:gan|pierd|perd|pag)\\w+', 'formulas?', 'descargo', 'reclamo\\w*', 'conven[dg]\\w*', 'decidir\\w*', 'decision\\w*', 'no se si', 'alternativas?', 'ventajas?', 'desventajas?', 'pros y (?:los )?contras', 'diferencias?',
  'consecuencias?', 'causas?', 'revisa(?:me|lo|la|r)?', 'corregi\\w*', 'examen\\w*', 'rendir', 'parcial(?:es)?', 'entrevista', 'legal\\w*', 'contrato\\w*',
].join('|')})\\b`);
const LARGO_PARA_PENSAR = 600;

// Un texto pegado: varios renglones escritos o una cita larga.
const RENGLONES_PEGADOS = 4;
const CITA_LARGA = /["“«][^"”»\n]{80,}["”»]/;

function pideRazonar(original, t) {
  if (original.length >= LARGO_PARA_PENSAR || SENALES_RAZONAR.test(t)) return true;
  if ((original.match(/\?/g) ?? []).length >= 2) return true;
  return original.split('\n').filter((r) => r.trim()).length >= RENGLONES_PEGADOS || CITA_LARGA.test(original);
}

// Solo con reglas: preguntarle a una IA gastaría de la capacidad de todas las personas por cada mensaje dudoso.
export function detectarIntencion(texto) {
  const original = String(texto ?? '');
  const t = normalizar(original);
  if (original.includes('```') || PALABRAS_CODIGO.test(t) || PATRONES_CODIGO.test(original) || errorDeCodigo(original, t)) return 'codigo';
  if (original.length > 1200 || PALABRAS_RAZONAR.test(t)) return 'razonar';
  if (original.length < 200) return 'charla';
  return pideRazonar(original, t) ? 'razonar' : 'charla';
}

const MOTIVOS = {
  codigo: 'porque es código',
  razonar: 'porque pide pensar más',
  charla: 'para responder rápido',
};

export function armarCadena({ intencion, clavesPropias }) {
  const clave = Object.hasOwn(CADENAS_AUTO, intencion) ? intencion : 'charla';
  const ids = CADENAS_AUTO[clave];
  const motivo = MOTIVOS[clave];
  const cadena = [];
  if (intencion === 'codigo') {
    const p = PROPIOS_PARA_CODIGO.find((x) => clavesPropias?.has(x) && PROVEEDORES[x] && !PROVEEDORES[x].casa);
    if (p) {
      const modelo = PROVEEDORES[p].recomendado;
      cadena.push({ id: `${p}:${modelo}`, proveedor: p, modelo, casa: false });
    }
  }
  for (const id of ids) {
    const m = CATALOGO.find((x) => x.id === id);
    if (!m) continue;
    cadena.push({ id: m.id, proveedor: m.proveedor, modelo: m.modelo, casa: true });
  }
  return { cadena, motivo };
}
