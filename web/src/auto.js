// Modo Auto: detecta la intención de un mensaje y arma la cadena ordenada de modelos a probar.
import { CATALOGO, PROVEEDORES } from './modelos.js';

const normalizar = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const PALABRAS_CODIGO = /\b(codigo|error|bug|funcion|script|python|javascript|html|css|sql)\b/;
const PATRONES_CODIGO = /(\bfunction |\bdef |\bclass \w+\s*[({:]|\bconst |\bimport |\bSELECT |<div)/;
const PALABRAS_RAZONAR = /\b(analiza|compara|paso a paso|plan|estrategia|por que)\b/;

export function detectarIntencion(texto) {
  const original = String(texto ?? '');
  const t = normalizar(original);
  if (original.includes('```') || PALABRAS_CODIGO.test(t) || PATRONES_CODIGO.test(original)) return 'codigo';
  if (original.length > 1200 || PALABRAS_RAZONAR.test(t)) return 'razonar';
  if (original.length < 200) return 'charla';
  return null;
}

const MODELO_CLASIFICADOR = 'openai/gpt-oss-20b';
const URL_GROQ = `${PROVEEDORES.groq.base}/chat/completions`;
const LIMITE_MS = 1500;
const INTENCIONES = ['codigo', 'razonar', 'charla'];

export async function clasificarConIA(texto, env, fetchImpl = fetch) {
  const control = new AbortController();
  let temporizador;
  const corte = new Promise((resolve) => {
    temporizador = setTimeout(() => { control.abort(); resolve('charla'); }, LIMITE_MS);
  });
  const consulta = (async () => {
    const r = await fetchImpl(URL_GROQ, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.GROQ_API_KEY}` },
      body: JSON.stringify({
        model: MODELO_CLASIFICADOR,
        stream: false,
        max_tokens: 64,
        reasoning_effort: 'low',
        temperature: 0,
        messages: [
          { role: 'system', content: 'Clasificá el mensaje del usuario. Respondé con exactamente una palabra: codigo (programación o errores técnicos), razonar (análisis, planes o preguntas que piden pensar mucho) o charla (conversación simple).' },
          { role: 'user', content: String(texto).slice(0, 2000) },
        ],
      }),
      signal: control.signal,
    });
    if (!r.ok) return 'charla';
    const datos = await r.json();
    const palabra = normalizar(datos?.choices?.[0]?.message?.content ?? '').replace(/[^a-z]/g, '');
    return INTENCIONES.includes(palabra) ? palabra : 'charla';
  })().catch(() => 'charla');
  try {
    return await Promise.race([consulta, corte]);
  } finally {
    clearTimeout(temporizador);
  }
}

const PRIORIDAD_PROPIOS = ['anthropic', 'openai', 'deepseek', 'moonshot', 'zai', 'nvidia', 'openrouter'];
const ENTRADAS_CODIGO = [
  'cloudflare:@cf/moonshotai/kimi-k2.7-code', 'groq:openai/gpt-oss-120b', 'cloudflare:@cf/deepseek-ai/deepseek-v4.1-flash-1017',
];
const CADENAS = {
  codigo: { ids: ENTRADAS_CODIGO, motivo: 'porque es código' },
  razonar: {
    ids: ['groq:openai/gpt-oss-120b', 'gemini:gemini-3.8-flash', 'cloudflare:@cf/deepseek-ai/deepseek-v4.1-flash-1017'],
    motivo: 'porque pide pensar más',
  },
  charla: {
    ids: ['groq:openai/gpt-oss-20b', 'gemini:gemini-3.5-flash-lite', 'cloudflare:@cf/google/gemma-4-26b-a4b-it'],
    motivo: 'para responder rápido',
  },
};

export function armarCadena({ intencion, clavesPropias, pesadosDisponibles }) {
  const { ids, motivo } = CADENAS[intencion] ?? CADENAS.charla;
  const cadena = [];
  if (intencion === 'codigo') {
    const p = PRIORIDAD_PROPIOS.find((x) => clavesPropias?.has(x) && PROVEEDORES[x] && !PROVEEDORES[x].casa);
    if (p) {
      const modelo = PROVEEDORES[p].recomendado;
      cadena.push({ id: `${p}:${modelo}`, proveedor: p, modelo, casa: false });
    }
  }
  for (const id of ids) {
    const m = CATALOGO.find((x) => x.id === id);
    if (!m || (m.pesado && !pesadosDisponibles)) continue;
    cadena.push({ id: m.id, proveedor: m.proveedor, modelo: m.modelo, casa: true });
  }
  return { cadena, motivo };
}
