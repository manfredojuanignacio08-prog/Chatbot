// Catálogo único de proveedores y modelos. Verificado contra la documentación oficial (2026-12-09).

// tope: el parámetro donde cada proveedor recibe el largo máximo de la respuesta, según su documentación oficial
// (revisada el 2026-12-22). Va uno solo: OpenAI rechaza max_tokens en los modelos que piensan, y otros no
// aceptan los dos juntos. La documentación de Google no nombra ninguno: sigue max_tokens, el que ya andaba.
//   openai      github.com/openai/openai-openapi (CreateChatCompletionRequest)
//   xai         docs.grok.com/developers/rest-api-reference/inference/chat-completions
//   moonshot    platform.kimi.ai/docs/api/chat             minimax    platform.minimax.io/docs/api-reference/text-openai-api
//   alibaba     alibabacloud.com/help/en/model-studio/qwen-api-via-openai-chat-completions
//   perplexity  docs.perplexity.ai/api-reference/gateway-chat-completions-post
//   groq        console.groq.com/docs/api-reference        cerebras   inference-docs.cerebras.ai/api-reference/chat-completions
//   anthropic   platform.claude.com/docs/en/api/messages   deepseek   api-docs.deepseek.com/api/create-chat-completion
//   zai         docs.z.ai/api-reference/llm/chat-completion           mistral   docs.mistral.ai/api/endpoint/chat
//   cohere      docs.cohere.com/docs/compatibility-api     nvidia     docs.api.nvidia.com/nim/reference
//   openrouter  openrouter.ai/docs/api-reference/parameters (acepta los dos)
//   together    docs.together.ai/reference/chat-completions-1
//   fireworks   docs.fireworks.ai/api-reference/post-chatcompletions (acepta los dos)
//   huggingface huggingface.co/docs/inference-providers/tasks/chat-completion
const NUEVO = 'max_completion_tokens';
const VIEJO = 'max_tokens';

const propio = (nombre, base, linkClave, desbloquea, recomendado, tope, tipo = 'openai') => ({
  nombre, tipo, base, casa: false, linkClave, desbloquea, recomendado, tope,
});

// El largo máximo de una respuesta, en tokens. En los modelos que piensan, lo que piensan sale de ahí.
export const MAX_RESPUESTA = { casa: 2048, propia: 8192 };

// Lo que se le manda a Groq, en letras: las reglas, los plugins y los últimos mensajes, todo junto. Su plan gratis deja
// 8.000 tokens por minuto y por modelo, contando el largo pedido para la respuesta (console.groq.com/docs/rate-limits):
// quedan 5.952 para la entrada. En español son unas 4 letras por token y, en lo más apretado que medimos (CSS), 3,08:
// 18.000 letras son como mucho unos 5.850. Un pedido más grande vuelve siempre con un 413, y así los chats largos
// terminaban todos en Cloudflare y gastaban en 5 mensajes la parte del día.
export const MAX_ENTRADA_GROQ = 18000;

export const PROVEEDORES = {
  groq: { nombre: 'Groq', tipo: 'openai', base: 'https://api.groq.com/openai/v1', casa: true, secreto: 'GROQ_API_KEY', tope: NUEVO },
  cloudflare: { nombre: 'Cloudflare Workers AI', tipo: 'workers-ai', casa: true },

  openai: propio('OpenAI', 'https://api.openai.com/v1', 'https://platform.openai.com/api-keys',
    'GPT y los modelos de OpenAI', 'gpt-6.2-astra', NUEVO),
  anthropic: propio('Anthropic (Claude)', 'https://api.anthropic.com/v1', 'https://platform.claude.com/settings/keys',
    'Claude, el de Anthropic', 'claude-sonnet-5-5', VIEJO, 'anthropic'),
  google: propio('Google (Gemini)', 'https://generativelanguage.googleapis.com/v1beta/openai',
    'https://aistudio.google.com/apikey', 'Gemini con tu propia cuota de Google', 'gemini-3.8-flash', VIEJO),
  xai: propio('xAI (Grok)', 'https://api.x.ai/v1', 'https://console.x.ai/team/default/api-keys',
    'Grok, el de xAI', 'grok-4.7', NUEVO),
  deepseek: propio('DeepSeek', 'https://api.deepseek.com', 'https://platform.deepseek.com/api_keys',
    'DeepSeek directo, razonar y programar', 'deepseek-flash', VIEJO),
  moonshot: propio('Moonshot (Kimi)', 'https://api.moonshot.ai/v1', 'https://platform.kimi.ai/console/api-keys',
    'Kimi, para tareas largas', 'kimi-k3.1-pro', NUEVO),
  zai: propio('Z.ai (GLM)', 'https://api.z.ai/api/paas/v4', 'https://z.ai/manage-apikey/apikey-list',
    'GLM, los modelos de Z.ai', 'glm-5.4', VIEJO),
  alibaba: propio('Alibaba (Qwen)', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    'https://modelstudio.console.alibabacloud.com/model/settings/api-key', 'Qwen, los modelos de Alibaba', 'qwen4-max', NUEVO),
  minimax: propio('MiniMax', 'https://api.minimax.io/v1', 'https://platform.minimax.io/user-center/basic-information/interface-key',
    'Los modelos de MiniMax', 'MiniMax-M4', NUEVO),
  mistral: propio('Mistral', 'https://api.mistral.ai/v1', 'https://console.mistral.ai',
    'Mistral, el europeo', 'mistral-medium-latest', VIEJO),
  cohere: propio('Cohere', 'https://api.cohere.ai/compatibility/v1', 'https://dashboard.cohere.com/api-keys',
    'Command, los modelos de Cohere', 'command-a-plus-05-2026', VIEJO),
  perplexity: propio('Perplexity', 'https://api.perplexity.ai/orchestrator/v1', 'https://console.perplexity.ai/project/keys',
    'Perplexity, con búsqueda en la web', 'perplexity/glm-5.3', NUEVO),
  openrouter: propio('OpenRouter', 'https://openrouter.ai/api/v1', 'https://openrouter.ai/keys',
    'Cientos de modelos con una sola clave', '~openai/gpt-sol-latest', VIEJO),
  nvidia: propio('NVIDIA', 'https://integrate.api.nvidia.com/v1', 'https://build.nvidia.com/meta/llama-3_1-8b-instruct',
    'Modelos abiertos en la nube de NVIDIA', 'nvidia/nemotron-3-super-120b-a12b', VIEJO),
  // Una clave gratis tiene el mismo tope de 8.000 tokens por minuto: con 8.192 de respuesta no entraría nada. Una
  // paga tiene mucho más, y no se sabe cuál es: si no entra, se prueba de nuevo como con la de la casa (chat.js).
  'groq-propia': {
    ...propio('Groq (tu clave)', 'https://api.groq.com/openai/v1', 'https://console.groq.com/keys',
      'Todos los modelos de Groq, sin los topes de la casa', 'openai/gpt-oss-120b', NUEVO),
    maxRespuesta: 4096,
  },
  cerebras: propio('Cerebras', 'https://api.cerebras.ai/v1', 'https://cloud.cerebras.ai',
    'Respuestas rapidísimas con Cerebras', 'gpt-oss-120b', NUEVO),
  together: propio('Together AI', 'https://api.together.ai/v1', 'https://api.together.ai/settings/projects/~current/api-keys',
    'Modelos abiertos en Together', 'MiniMaxAI/MiniMax-M3.1-Flash', VIEJO),
  fireworks: propio('Fireworks AI', 'https://api.fireworks.ai/inference/v1', 'https://app.fireworks.ai/settings/users/api-keys',
    'Modelos abiertos en Fireworks', 'accounts/fireworks/models/glm-5p3-flash', VIEJO),
  huggingface: propio('Hugging Face', 'https://router.huggingface.co/v1', 'https://huggingface.co/settings/tokens',
    'Miles de modelos abiertos con tu token', 'deepseek-ai/DeepSeek-V4.1-Flash', VIEJO),
};

const T = ['texto'];
const TI = ['texto', 'imagen'];
const modelo = (proveedor, id, nombre, empresa, para, acepta, precio = null) => ({
  id: `${proveedor}:${id}`, proveedor, modelo: id, nombre, empresa, para, acepta, precio,
});

// Las IAs gratis. Solo van modelos que andan en los planes gratis de Groq y de Cloudflare (revisado el
// 2026-12-22: Cloudflare retiró Kimi K2.6 y K2.7 Code, y DeepSeek V4.1 Flash y GLM 5.3 piden el plan pago).
// precio: neuronas de Workers AI por millón de tokens [de entrada, de salida], leídas ese día en
// https://developers.cloudflare.com/workers-ai/platform/pricing/
export const CATALOGO = [
  modelo('groq', 'openai/gpt-oss-20b', 'GPT-OSS 20B', 'OpenAI', 'Respuestas rápidas del día a día', T),
  modelo('groq', 'openai/gpt-oss-120b', 'GPT-OSS 120B', 'OpenAI', 'Pensar más: análisis, planes, código', T),
  modelo('groq', 'qwen/qwen3.8-27b', 'Qwen 3.8', 'Alibaba', 'Texto e imágenes', TI),
  modelo('cloudflare', '@cf/google/gemma-4-26b-a4b-it', 'Gemma 4', 'Google', 'Google abierto, liviano', TI, [9091, 27273]),
  modelo('cloudflare', '@cf/mistralai/mistral-small-3.1-24b-instruct', 'Mistral Small 3.1', 'Mistral', 'Europeo, prolijo para escribir', TI, [31876, 50488]),
  modelo('cloudflare', '@cf/meta/llama-4-scout-17b-16e-instruct', 'Llama 4 Scout', 'Meta', 'Meta, texto e imágenes', TI, [24545, 77273]),
  modelo('cloudflare', '@cf/zai-org/glm-4.7-flash', 'GLM 4.7 Flash', 'Z.ai', 'Rápido, en muchos idiomas', T, [5500, 36400]),
];

// Los GPT-OSS andan en Groq y, si ahí no hay lugar o falla, los mismos modelos en Cloudflare. No son IAs
// aparte: la respuesta lleva el mismo id y dice dónde anduvo (x-quantum-proveedor, chat.js).
export const RESPALDOS = {
  'groq:openai/gpt-oss-20b': { proveedor: 'cloudflare', modelo: '@cf/openai/gpt-oss-20b', precio: [18182, 27273] },
  'groq:openai/gpt-oss-120b': { proveedor: 'cloudflare', modelo: '@cf/openai/gpt-oss-120b', precio: [31818, 68182] },
};

// Lo que se reserva por mensaje del presupuesto de Workers AI, que es uno solo para todas las personas. Es una
// estimación: la entrada, a 4 caracteres por token, y 700 tokens de salida (lo que piensa un modelo cuenta
// como salida). Un mensaje de 6.000 caracteres: Gemma 33 neuronas, GLM 34, GPT-OSS 20B 47 y 120B 96.
const TOKENS_SALIDA = 700;
export function neuronasPara(precio, caracteres) {
  if (!precio) return 0;
  const [entrada, salida] = precio;
  return Math.ceil(((caracteres / 4) * entrada + TOKENS_SALIDA * salida) / 1e6);
}

// Los pasos [{ id, proveedor, ... }] de una lista con los respaldos: van juntos después de la última IA de
// Groq, así Auto prueba antes las otras de Groq, que no gastan neuronas. Elegida a mano, va enseguida.
export function conRespaldos(pasos) {
  const ultima = pasos.findLastIndex((p) => p.proveedor === 'groq');
  const respaldos = pasos.filter((p) => Object.hasOwn(RESPALDOS, p.id)).map((p) => ({ ...p, ...RESPALDOS[p.id] }));
  return pasos.toSpliced(ultima + 1, 0, ...respaldos);
}

// Para un mensaje que no entra entero en Groq: antes las de Cloudflare, que lo reciben entero, de la que menos gasta
// a la que más. Las de Groq quedan para el final, con el mensaje cortado. La clave propia sigue primera.
export function cloudflarePrimero(pasos, caracteres) {
  const gasto = (p) => neuronasPara(p.precio ?? CATALOGO.find((m) => m.id === p.id)?.precio, caracteres);
  const deCloudflare = pasos.filter((p) => p.proveedor === 'cloudflare').sort((a, b) => gasto(a) - gasto(b));
  return [...pasos.filter((p) => !p.casa), ...deCloudflare, ...pasos.filter((p) => p.proveedor === 'groq')];
}

// IAs gratis que ya no están. No se pueden pedir: quedan solo para que las respuestas viejas, guardadas
// en el navegador de cada persona, sigan mostrando su nombre y su color. proveedor: quién las respondía.
export const RETIRADOS = [
  { id: 'gemini:gemini-3.8-flash', nombre: 'Gemini 3.8 Flash', empresa: 'Google', proveedor: 'Google' },
  { id: 'gemini:gemini-3.5-flash-lite', nombre: 'Gemini 3.5 Flash-Lite', empresa: 'Google', proveedor: 'Google' },
  { id: 'cloudflare:@cf/deepseek-ai/deepseek-v4.1-flash-1017', nombre: 'DeepSeek V4.1 Flash', empresa: 'DeepSeek', proveedor: 'Cloudflare Workers AI' },
  { id: 'cloudflare:@cf/moonshotai/kimi-k2.7-code', nombre: 'Kimi K2.7 Code', empresa: 'Moonshot', proveedor: 'Cloudflare Workers AI' },
  { id: 'cloudflare:@cf/moonshotai/kimi-k2.6', nombre: 'Kimi K2.6', empresa: 'Moonshot', proveedor: 'Cloudflare Workers AI' },
  { id: 'cloudflare:@cf/zai-org/glm-5.3', nombre: 'GLM 5.3', empresa: 'Z.ai', proveedor: 'Cloudflare Workers AI' },
];

// Las cadenas de Auto: los modelos de la casa que prueba, en orden, para cada intención.
// armarCadena (auto.js) las usa y GET /api/modelos las publica para el "por qué" y para comparar.
// Cada una empieza por un modelo distinto de Groq, que limita cada modelo por separado, y termina en
// Cloudflare, por si falla Groq o el pedido es más largo de lo que acepta. Con clave propia, en código va
// primero la propia. Los respaldos (RESPALDOS) no se listan: son la misma IA.
export const CADENAS_AUTO = {
  codigo: ['groq:qwen/qwen3.8-27b', 'groq:openai/gpt-oss-120b', 'cloudflare:@cf/zai-org/glm-4.7-flash'],
  razonar: ['groq:openai/gpt-oss-120b', 'groq:qwen/qwen3.8-27b', 'cloudflare:@cf/zai-org/glm-4.7-flash'],
  charla: ['groq:openai/gpt-oss-20b', 'cloudflare:@cf/google/gemma-4-26b-a4b-it', 'cloudflare:@cf/zai-org/glm-4.7-flash'],
};

// Las claves propias que Auto prueba primero, y solo en los pedidos de código: la primera de esta lista
// que la persona tenga (armarCadena, auto.js). GET /api/modelos la publica para que la interfaz no
// prometa más de lo que hace.
export const PROPIOS_PARA_CODIGO = ['anthropic', 'openai', 'deepseek', 'moonshot', 'zai', 'nvidia', 'openrouter'];

// Para GET /api/modelos: nunca expone el nombre del secreto, ni lo que solo usa el Worker.
export function catalogoPublico() {
  const proveedores = Object.entries(PROVEEDORES).map(([id, { secreto, tope, maxRespuesta, ...resto }]) => ({ id, ...resto }));
  const cadenas = Object.fromEntries(Object.entries(CADENAS_AUTO).map(([intencion, ids]) => [intencion, [...ids]]));
  // Lo que Auto prueba de verdad, con los respaldos: lo muestra el "por qué".
  const recorridos = Object.fromEntries(Object.entries(CADENAS_AUTO).map(([intencion, ids]) => [
    intencion, conRespaldos(ids.map((id) => ({ id, proveedor: id.slice(0, id.indexOf(':')) }))).map(({ id, proveedor }) => ({ id, proveedor })),
  ]));
  return {
    proveedores, modelos: CATALOGO, retirados: RETIRADOS, cadenas, recorridos, propiosParaCodigo: [...PROPIOS_PARA_CODIGO],
  };
}
