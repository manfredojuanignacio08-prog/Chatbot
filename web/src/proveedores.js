// Adaptadores de proveedores: envían el pedido y devuelven el Response en streaming sin tocarlo.
import { MAX_RESPUESTA, PROVEEDORES } from './modelos.js';

const MAX_DETALLE = 300;
const MAX_LEIDO = 4000; // de lo que contesta un proveedor al fallar: el código suele venir después del mensaje
// Los modelos de Groq que piensan, salvo GPT-OSS (que no acepta reasoning_format y ya lo manda aparte):
// si no se pide 'parsed', lo que piensan llega entre etiquetas <think> dentro del texto. Según Groq, Qwen
// con el esfuerzo por defecto no devuelve lo que piensa; se pide igual, por si lo hace.
// https://console.groq.com/docs/reasoning
const APARTE = { reasoning_format: 'parsed' };
const EXTRAS_GROQ = {
  'qwen/qwen3.8-27b': APARTE, 'minimaxai/minimax-m2.7': APARTE, 'meta-models/muse-spark-open': APARTE,
};
const ES_GROQ = new Set(['groq', 'groq-propia']);
const ROLES = { usuario: 'user', asistente: 'assistant' };

// GLM 4.7 Flash y Gemma 4 piensan por defecto y no tienen niveles: lo que piensan saldría del tope de la
// respuesta y del presupuesto de neuronas. Va apagado, así tampoco puede mezclarse con el texto.
const SIN_PENSAR = { chat_template_kwargs: { enable_thinking: false } };
const EXTRAS_CLOUDFLARE = { '@cf/zai-org/glm-4.7-flash': SIN_PENSAR, '@cf/google/gemma-4-26b-a4b-it': SIN_PENSAR };

// Qué dice un error del proveedor. 'dia': se terminó lo gratis de hoy (solo Cloudflare). 'momento': no hay
// lugar ahora (el cupo de Groq, también el diario, se repone de a poco). 'retirada': esa IA ya no está gratis (la sacaron o pide el plan pago). 'no-cuenta': no puede con
// este pedido (muy largo). null: falló.
// Groq avisa con un 429. Workers AI no trae estado: el código viene en el texto, "3036: ...".
// https://developers.cloudflare.com/workers-ai/platform/errors/
function limiteDe(proveedor, estado, detalle) {
  if (proveedor === 'cloudflare') {
    const codigo = /(?:^|\s)(\d{4}):/.exec(detalle)?.[1];
    return { 3036: 'dia', 3040: 'momento', 3006: 'no-cuenta', 5028: 'retirada', 5035: 'retirada', 5007: 'retirada', 3042: 'retirada' }[codigo] ?? null;
  }
  if (estado === 413) return 'no-cuenta';
  if (estado === 404 || (estado === 400 && /decommissioned/i.test(detalle))) return 'retirada';
  return estado === 429 ? 'momento' : null;
}

// Por qué no anduvo una clave propia, en una palabra segura: lo que contestó el proveedor no sale del Worker.
// Los códigos y los textos son los que documenta cada uno. "You exceeded your current quota" a secas no alcanza
// para decir que falta crédito: Google usa esa misma frase para el límite por minuto de una clave gratis.
const SIN_CREDITO = new RegExp([
  'insufficient[_ ](?:quota|balance|credits?|funds)', 'credit[_ ]balance[_ ](?:exhausted|is too low)', 'exceeded_current_quota', 'billing_error',
  "(?:doesn't|does not) have any credits", 'used all available credits', 'credits? (?:are|is) depleted', 'spending[_ ]limit', 'arrearage', 'freetieronly',
].join('|'), 'i');
const CLAVE_MALA = /(?:invalid|incorrect)[_ ]api[_ ]key|api key not valid/i;
const SIN_MODELO = new RegExp([
  'model_not_(?:found|supported)', 'unknown model', 'not a valid model', 'invalid model', 'model\\b.{0,200}\\b(?:does not exist|decommissioned|deprecated)',
  '(?:does not|doesn.t|can.t|cannot) (?:have )?access (?:to )?(?:the )?(?:requested )?model',
].join('|'), 'i');
const OTRA_PROHIBICION = /unsupported_country|moderation|flagged/i;

export function motivoDe(estado, texto) {
  if (estado === 402 || (estado >= 400 && estado < 500 && SIN_CREDITO.test(texto))) return 'sinCredito';
  if (estado === 401 || (estado === 400 && CLAVE_MALA.test(texto))) return 'clave';
  if (estado === 404 || estado === 410 || ((estado === 400 || estado === 403) && SIN_MODELO.test(texto))) return 'modeloNoDisponible';
  if (estado === 403) return OTRA_PROHIBICION.test(texto) ? 'otro' : 'clave';
  if (estado === 429 || (estado === 413 && /tokens per minute|\bTPM\b/i.test(texto))) return 'limite';
  return 'otro';
}

// Los segundos de retry-after, solo si son razonables (hasta un día). Si no, null.
function esperaDe(res) {
  const crudo = res.headers.get('retry-after') ?? '';
  const segundos = /^\d+(\.\d+)?$/.test(crudo) ? Number(crudo) : 0;
  return segundos > 0 && segundos <= 24 * 60 * 60 ? segundos : null;
}

export class ErrorProveedor extends Error {
  constructor(proveedor, estado, texto, espera = null) {
    const detalle = String(texto).slice(0, MAX_DETALLE);
    super(`${proveedor} ${estado}: ${detalle}`);
    this.name = 'ErrorProveedor';
    this.proveedor = proveedor;
    this.estado = estado;
    this.detalle = detalle;
    this.limite = limiteDe(proveedor, estado, detalle);
    this.motivo = motivoDe(estado, String(texto));
    // El modelo acepta respuestas más cortas que la pedida.
    this.topeAlto = estado === 400 && /max_(?:completion_|output_)?tokens/i.test(texto);
    this.espera = espera;
  }
}

const aRoles = (mensajes) => mensajes.map((m) => ({ role: ROLES[m.rol] ?? 'user', content: m.texto }));

export function aMensajesOpenAI(sistema, mensajes) {
  const lista = aRoles(mensajes);
  return sistema ? [{ role: 'system', content: sistema }, ...lista] : lista;
}

async function enviar(proveedor, fetchImpl, url, init) {
  let res;
  try {
    res = await fetchImpl(url, init);
  } catch (e) {
    throw new ErrorProveedor(proveedor, 0, String(e?.message ?? e));
  }
  if (!res.ok) {
    let detalle = '';
    try {
      detalle = (await res.text()).slice(0, MAX_LEIDO);
    } catch {
      // cuerpo ilegible: se usa el texto de estado
    }
    throw new ErrorProveedor(proveedor, res.status, detalle || res.statusText || `HTTP ${res.status}`, esperaDe(res));
  }
  return res;
}

export function pedirOpenAICompat({
  proveedor = 'openai', base, clave, modelo, sistema, mensajes, maxTokens, signal, fetchImpl = fetch,
}) {
  const extras = ES_GROQ.has(proveedor) && Object.hasOwn(EXTRAS_GROQ, modelo) ? EXTRAS_GROQ[modelo] : {};
  return enviar(proveedor, fetchImpl, `${base}/chat/completions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${clave}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: modelo, messages: aMensajesOpenAI(sistema, mensajes), stream: true, [PROVEEDORES[proveedor].tope]: maxTokens, ...extras,
    }),
    signal,
  });
}

export function pedirAnthropic({ clave, modelo, sistema, mensajes, maxTokens, signal, fetchImpl = fetch }) {
  const cuerpo = { model: modelo, messages: aRoles(mensajes), stream: true, max_tokens: maxTokens };
  if (sistema) cuerpo.system = sistema;
  return enviar('anthropic', fetchImpl, 'https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': clave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify(cuerpo),
    signal,
  });
}

// Se cumple solo si se corta: así no se espera a una IA que tarda en enterarse.
const alCortar = (signal) => new Promise((_, rechazar) => {
  signal?.addEventListener('abort', () => rechazar(new Error('cortado')), { once: true });
});

export async function pedirWorkersAI({ ai, modelo, sistema, mensajes, maxTokens, signal }) {
  let flujo;
  let corrida;
  try {
    corrida = Promise.resolve(ai.run(modelo, {
      messages: aMensajesOpenAI(sistema, mensajes), stream: true, max_tokens: maxTokens, ...EXTRAS_CLOUDFLARE[modelo],
    }, { signal }));
    flujo = await Promise.race([alCortar(signal), corrida]);
  } catch (e) {
    // Si igual contestó después de cortar, se suelta el streaming.
    if (signal?.aborted) corrida?.then((f) => f?.cancel?.()).catch(() => {});
    throw new ErrorProveedor('cloudflare', 0, String(e?.message ?? e));
  }
  return new Response(flujo, { headers: { 'content-type': 'text/event-stream' } });
}

export async function pedir({ proveedor, clave, modelo, sistema, mensajes, maxTokens, signal, env, fetchImpl }) {
  const def = PROVEEDORES[proveedor];
  if (!def) throw new Error(`Proveedor desconocido: ${proveedor}`);
  if (def.tipo === 'workers-ai') return pedirWorkersAI({ ai: env.AI, modelo, sistema, mensajes, maxTokens, signal });
  const conTope = (tope) => (def.tipo === 'anthropic'
    ? pedirAnthropic({ clave, modelo, sistema, mensajes, maxTokens: tope, signal, fetchImpl })
    : pedirOpenAICompat({ proveedor, base: def.base, clave, modelo, sistema, mensajes, maxTokens: tope, signal, fetchImpl }));
  try {
    return await conTope(maxTokens);
  } catch (e) {
    // Con clave propia se puede elegir cualquier modelo, y algunos aceptan menos: se prueba una vez más, más corto.
    if (def.casa || !e.topeAlto || maxTokens <= MAX_RESPUESTA.casa) throw e;
    return conTope(MAX_RESPUESTA.casa);
  }
}
