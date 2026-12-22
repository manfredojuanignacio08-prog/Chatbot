// Modo Auto: detecta la intención de un mensaje y arma la cadena ordenada de modelos a probar.
import { CADENAS_AUTO, CATALOGO, PROPIOS_PARA_CODIGO, PROVEEDORES } from './modelos.js';

// Sin mayúsculas ni acentos, y con "q" y "xq" escritos enteros: así se escribe en el celular.
const normalizar = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\b[xp]q\b/g, 'por que').replace(/\bq\b/g, 'que');

const palabras = (...listas) => new RegExp(`\\b(?:${listas.join('|')})(?![a-z0-9_])`);

// Ninguna búsqueda mira más de 120 letras alrededor, y de un texto larguísimo se leen 4.000: un mensaje armado a
// propósito no puede hacer trabajar de más al Worker.

// ---- código ----

// Lenguajes, herramientas y palabras que casi siempre son de programar. Quedan afuera las que también son otra cosa
// (swift, ruby, consola, programa, macro): esas necesitan compañía.
const CODIGO_SOLO = palabras(
  'python|javascript|typescript|java|kotlin|golang|php|c\\+\\+|c#|sql|mysql|postgres\\w*|mongodb|html|css|react|angular|django|flask|laravel|firebase|wordpress|pandas',
  'json|xml|yaml|csv|regex|expresion(?:es)? regular(?:es)?|api|query|backend|frontend|localhost|docker|kubernetes|git|github|commit|npm|bash|powershell|node(?:js|\\.js)?',
  'bugs?|debug\\w*|compil(?:a|ar|ador|o)|undefined|nan|async|await|onclick|div|algoritmo (?:para|que|de (?:orden|busqueda))\\w*|segmentation fault|permission denied',
  'js|cmd|vscode|cors|null|strings?|modulos? de (?:node|python)|module|chmod|sudo|ssh|pip|comandos?|programacion|recursividad|deploy|responsive|localstorage|unity',
  'bases? de datos|excel|google sheets|hosting|login|warning|unused|deprecated|unexpected|stack ?trace|scrap(?:er|ing|ear)|[a-z]{3,}(?:error|exception)|aprender a programar|programar en',
  'codigo(?! (?:postal|qr|civil|penal|procesal|etico|de (?:barras|descuento|area|etica|vestimenta|verificacion|seguridad|reserva|convivencia|conducta|\\d)))',
);
const PATRONES_CODIGO = new RegExp([
  '```|<\\/?(?:div|span|script|style|p|a|body|table)\\b|\\bfunction\\b.{0,120}\\(|\\bdef \\w|\\bclass \\w+\\s*[({:]|\\b(?:const|let|var|int|float|string) \\w+\\s*=',
  '\\bimport \\w|\\bSELECT |\\bconsole\\.\\w|=>|\\w\\(\\)|\\);|\\b(?:if|for|while) ?\\(|\\brm -|\\b[A-Z]\\w*(?:Error|Exception)\\b',
].join('|'));

// "error", "función", "script", "página"... son palabras de todos los días: cuentan solo con otra señal al lado.
const HACER = '(?:hac[eé]\\w*|hago|hacer\\w*|arm[aoe]\\w*|cre[aoe]\\w*|escrib\\w*|disen\\w*|program\\w*|desarroll\\w*|quiero|necesito)';
const UN = ' (?:me |nos |un |una |el |la |unos |unas |hacer |armar |crear |desarrollar |programar ){0,3}';
const CODIGO_EN_PAREJA = new RegExp([
  `\\b${HACER}${UN}(?:(?:pagina|sitio|landing|app|aplicacion|bot|juego)\\b(?! de mesa)|web\\b|programa (?:que|en)\\b|base de datos)`,
  `\\b(?:${HACER}|arregl\\w*|correg\\w*|corr[eo]\\w*|ejecut\\w*|este|ese|mi|un)(?: me)?(?: un| una| el| este| mi)? script\\b(?! (?:de|para) (?:venta|vende|llama))`,
  `\\b${HACER}(?: una| la)? funcion(?:es)?\\b(?! (?:de teatro|de cine|a beneficio))|\\bfuncion(?:es)? (?:que (?:sum|devuel|recib|orden|calcul)|recursiva|anonima)`,
  '\\b(?:un|el|mi|este|del|los) (?:for|while|if|switch|loop|bucle|array)s?\\b|\\b(?:if|for)s? anidad|\\b(?:hola mundo|programa|punteros?|funcion|vector|hacer|hago) .{0,20}\\ben c\\b',
  '\\bmi (?:sitio|pagina|web|app)\\b|\\bmi programa (?:no|se|anda|tira)\\b|(?<!vi |ver |veo |hay )\\bun programa que\\b|\\b(?:rama|branch) nueva\\b|\\bget y post\\b',
  '\\b(?:formulario|boton|menu)\\b.{0,40}\\b(?:contacto|registro|validacion|color|pagina|desplegable|formulario|fijo)\\b|\\bselect?\\b.{0,80}\\bfrom\\b',
  '\\bscript\\b.{0,40}\\b(?:tilda|cuelga|linea|corre)\\b|\\blenguajes?\\b.{0,20}\\b(?:program|aprend)|\\bque es (?:un|una) (?:variable|funcion en)\\b|\\bint\\b.{0,20}\\bfloat\\b',
  '\\bbot (?:de|para) (?:telegram|whatsapp|discord|slack)',
  '\\b(?:planilla|hoja de calculo)\\b.{0,120}\\b(?:macros?|formulas?|funcion|celdas?|columnas?|filas?|tabla dinamica)\\b',
  '\\b(?:macros?|formulas?|funcion|celdas?|columnas?|filas?|tabla dinamica)\\b.{0,120}\\b(?:planilla|hoja de calculo)\\b|\\b(?:buscarv|vlookup)\\b',
  '\\b(?:array|arreglo|bucle|loop|string|variable)s?\\b.{0,120}(?:\\[|\\b(?:orden|recorr|inviert|cort|par[ae])\\w*)',
  '\\b(?:tir[ao]|da|dio|sale|salio|salta|salto|aparece|aparecio|devuelve|devolvio|marca|tengo|analiza|arregla\\w*|soluciona\\w*|entiendo)'
    + ' (?:un |el |este |ese |mucho )?error\\b',
  '\\berror (?:\\d{3}\\b|de (?:sintaxis|compilacion|conexion|ejecucion|servidor|red|tipo)\\b)|\\b(?:servidor|pagina|sitio)\\b.{0,120}\\b(?:404|500|502|503)\\b',
  '\\b(?:comando|terminal)\\b.{0,120}\\b(?:linux|windows|mac|consola|terminal|hace|corr\\w*|sale)\\b|\\b(?:sale|corr\\w*|escrib\\w*)\\b.{0,120}\\bterminal\\b',
].join('|'));
const COSAS_TECNICAS = /\b(?:compil\w*|consola|terminal|servidor|instal\w*|app|programa|windows|linux)\b/;

const esCodigo = (original, t) => PATRONES_CODIGO.test(original) || CODIGO_SOLO.test(t) || CODIGO_EN_PAREJA.test(t)
  || (/\berror\b/.test(t) && COSAS_TECNICAS.test(t));

// ---- pensar ----

// Pedidos de pensar, de calcular, de decidir o de trabajar sobre un texto, a cualquier largo.
const RAZONAR = new RegExp([
  '\\b(?:analis[ie]s|analiz\\w*|compar[ae](?!tir)\\w*|evalu[ae]\\w*|explic\\w*|resum[ie]\\w*|argument\\w*|demostra\\w*|justific\\w*|interpret\\w*|debat[ie]\\w*|ensayo|foda|resolv\\w*|influ[iy]\\w*|impacto|opinion|efectos?)\\b',
  '\\bpor que\\b|\\bpaso a paso\\b|\\b(?:estrategia|cronograma|itinerario|hipotesis|teorema|ecuacion|derivada|integral|probabilidad|porcentaje)s?\\b|\\bcalcul[aeo]\\w*',
  '\\borganiz(?:a|ame|anos|ar|arme|arnos|alo|ala)\\b|\\bplanific\\w*',
  // Un plan de algo, o pedir que lo armen; no el del celular ni el del finde.
  '\\bplan para (?:aprender|estudiar|ordenar|bajar|ahorrar|vender)\\b|\\bplan(?:es)? de (?:comidas?|estudios?|negocios?|entrenamiento|accion|trabajo|ahorro|marketing|lectura|clases|viaje|contenidos?|pagos?)\\b',
  '\\b(?:arm|hac|prepar|dise[n]|elabor|cre|propon|necesit)\\w*(?: me| nos)? (?:un|una|el|la) (?:plan|dieta|rutina|menu|presupuesto|agenda|calendario)\\b'
    + '(?! (?:de (?:celular|datos|internet|telefon\\w*|salud)|para (?:el (?:finde|sabado|domingo|viernes)|hoy|esta noche)))',
  // Decidir.
  '\\bconvien\\w*|\\bconvendri\\w*|\\b(?:ayuda\\w*|tengo que|no se) (?:a )?(?:decidir|elegir|cual)\\b|\\bdecid(?:ir|irme)\\b|\\bpros y (?:los )?contras\\b|\\ba favor y en contra\\b',
  '\\b(?:vale la pena|que harias|no se si|(?:que|cual|quien) es mejor|cual (?:elegirias|agarrarias|preferis)|te quedarias|(?:des)?ventajas|riesgos|causas|consecuencias)\\b|\\bdiferencias? (?:hay |tiene |de |y |entre )',
  '\\bcomo (?:hago para|lo (?:arreglo|soluciono|encaro|hablo)|organizo|calculo)\\b|\\bpor donde (?:empiezo|arranco)\\b|\\bque pasaria si\\b|\\bes legal\\b|\\besta bien (?:eso|que)\\b|\\bcuanto (?:tendria|deberia)\\b',
  '\\bno se (?:como|que hacer|por donde)\\b|\\b(?:hago|elijo|acepto|estudio|compro|vendo|alquilo|renuncio|dejo|cambio|pido|invierto|me (?:quedo|mudo|caso|separo))\\b[^.,;:\\n]{0,60}\\bo \\w',
  '\\b\\w+(?:o|ar) .{0,60}\\bo (?:(?:mejor|me|le|lo|la|hago|hacer|espero|sigo|compro|alquilo)\\b|\\w+(?:ar|er|ir)\\b).{0,120}\\?',
  // Estudio, trabajo y trámites.
  '\\b(?:monografia|informe|redaccion|tesis|tp|exposicion)\\b|\\bpara la (?:facu\\w*|escuela|universidad)\\b|\\b(?:parcial|examen|final)\\b.{0,60}\\b(?:preguntas|tomame|estudi\\w*|repas\\w*)\\b',
  '\\btengo que (?:exponer|rendir|presentar|estudiar)\\b|\\brepas(?:o|ar|emos|ame)\\b',
  '\\bprepar\\w* .{0,30}\\b(?:entrevista|examen|parcial|exposicion|presentacion)\\b|\\bme corresponden?\\b|\\bme (?:echaron|despidieron)\\b|\\b(?:indemnizacion|aguinaldo|carta documento)\\b',
  '\\bmejorar (?:las |mis )?ventas\\b|\\b(?:vender|crecer) mas\\b|\\b(?:arm|hac|prepar)\\w* .{0,30}\\b(?:por semanas?|por dias?|cada dia|semanal)\\b',
  // Plata y cuentas.
  '\\b(?:bajar|ordenar|controlar|reducir) (?:los |mis )?gastos\\b|\\bahorr\\w*',
  '\\b(?:tna|tea|cft|cuotas?|prestamo|hipoteca|inversion|invertir|plazo fijo|iva)\\b.{0,120}\\d|\\d.{0,120}\\b(?:tna|tea|cft|cuotas?|iva)\\b|\\d ?%|\\bkm\\/h\\b',
  '\\bnegoci(?:o|ar) (?:un |el |mi )?(?:aumento|sueldo|contrato)\\b',
].join('|'));
// Un problema con números: dos o más, y algo para averiguar.
const AVERIGUAR = /\b(?:cuant[oa]s?|cuando|a que hora|que edad|gano|gasto|cobro|debo|vale|vend[oe]|prest[oe])\b/;
const conCuentas = (t) => AVERIGUAR.test(t) && (t.match(/\d+(?:[.,]\d+)*/g) ?? []).length >= 2;

// En un mensaje de 200 letras o más alcanza con menos: una palabra de un tema para pensar, o cómo está escrito.
const TEMAS = palabras('cuentas|presupuest\\w*|costos?|alternativas?|cada paso|cuanto (?:se )?(?:gan|pierd|perd|pag)\\w+|formulas?|descargo|reclamo\\w*',
  'elegir\\w*|decision\\w*|diferencias?|revisa(?:me|lo|la|r)?|corregi\\w*|examen\\w*|rendir|parcial(?:es)?|entrevista|legal\\w*|contrato\\w*|diagnostic\\w*');
const LARGO_PARA_PENSAR = 600;
const RENGLONES_PEGADOS = 4; // un texto pegado: varios renglones escritos o una cita larga
const CITA_LARGA = /["“«][^"”»\n]{80,}["”»]/;

function parecePensar(original, t) {
  if (original.length >= LARGO_PARA_PENSAR || TEMAS.test(t) || CITA_LARGA.test(original)) return true;
  return (original.match(/\?/g) ?? []).length >= 2 || original.split('\n').filter((r) => r.trim()).length >= RENGLONES_PEGADOS;
}

const PALABRAS_PARA_PENSAR = 8;
const COTIDIANO = palabras(
  'hola|holis|buen(?:as|os)?|gracias|jaja\\w*|feliz|felic\\w*|cumple\\w*|salud[oa]\\w*|besos?|chistes?|cuento|poema|poesia|rima|frases?|nombres?|apodos?|titulo|bio|adivinanza',
  'mensaje|dedicatoria|tarjeta|traduc\\w*|recomend\\w*|regal\\w*|receta|cocin\\w*|comer|serie|pelicula|cancion|musica|libro|juegos?|partido|mundial|horoscopo|signo',
  'hoy|ayer|anoche|manana|finde|sabado|domingo|vacaciones|novi[oa]|abuel[oa]|mama|vieja|tia|cunad[oa]|perr[oa]|gat[oa]|extrano|triste|content[oa]|cine|teatro|celu(?:lar)?|super|vendedor\\w*|cansad[oa]|aburrid[oa]',
);

// Solo con reglas: preguntarle a una IA gastaría de la capacidad de todas las personas por cada mensaje dudoso.
// Cada intención empieza por un modelo distinto de Groq, así que repartir bien también reparte la carga.
export function detectarIntencion(texto) {
  const entero = String(texto ?? '');
  // De un texto larguísimo alcanza con el principio, donde suele estar el pedido, y el final.
  const original = entero.length > 4000 ? `${entero.slice(0, 3000)}\n${entero.slice(-1000)}` : entero;
  const t = normalizar(original);
  if (esCodigo(original, t)) return 'codigo';
  if (RAZONAR.test(t) || conCuentas(t)) return 'razonar';
  if (original.length >= 200) return parecePensar(original, t) ? 'razonar' : 'charla';
  // Sin ninguna señal: lo cortito y lo cotidiano, para responder rápido; un pedido más armado, a pensar.
  return t.split(/\s+/).length >= PALABRAS_PARA_PENSAR && !COTIDIANO.test(t) ? 'razonar' : 'charla';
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
