// Catálogo único de proveedores y modelos. Verificado contra la documentación oficial (2026-12-09).

const propio = (nombre, base, linkClave, desbloquea, recomendado, tipo = 'openai') => ({
  nombre, tipo, base, casa: false, linkClave, desbloquea, recomendado,
});

export const PROVEEDORES = {
  groq: { nombre: 'Groq', tipo: 'openai', base: 'https://api.groq.com/openai/v1', casa: true, secreto: 'GROQ_API_KEY' },
  cloudflare: { nombre: 'Cloudflare Workers AI', tipo: 'workers-ai', casa: true },

  openai: propio('OpenAI', 'https://api.openai.com/v1', 'https://platform.openai.com/api-keys',
    'GPT y los modelos de OpenAI', 'gpt-6.2-astra'),
  anthropic: propio('Anthropic (Claude)', 'https://api.anthropic.com/v1', 'https://platform.claude.com/settings/keys',
    'Claude, el de Anthropic', 'claude-sonnet-5-5', 'anthropic'),
  google: propio('Google (Gemini)', 'https://generativelanguage.googleapis.com/v1beta/openai',
    'https://aistudio.google.com/apikey', 'Gemini con tu propia cuota de Google', 'gemini-3.8-flash'),
  xai: propio('xAI (Grok)', 'https://api.x.ai/v1', 'https://console.x.ai/team/default/api-keys',
    'Grok, el de xAI', 'grok-4.7'),
  deepseek: propio('DeepSeek', 'https://api.deepseek.com', 'https://platform.deepseek.com/api_keys',
    'DeepSeek directo, razonar y programar', 'deepseek-flash'),
  moonshot: propio('Moonshot (Kimi)', 'https://api.moonshot.ai/v1', 'https://platform.kimi.ai/console/api-keys',
    'Kimi, para tareas largas', 'kimi-k3.1-pro'),
  zai: propio('Z.ai (GLM)', 'https://api.z.ai/api/paas/v4', 'https://z.ai/manage-apikey/apikey-list',
    'GLM, los modelos de Z.ai', 'glm-5.4'),
  alibaba: propio('Alibaba (Qwen)', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    'https://modelstudio.console.alibabacloud.com/model/settings/api-key', 'Qwen, los modelos de Alibaba', 'qwen4-max'),
  minimax: propio('MiniMax', 'https://api.minimax.io/v1', 'https://platform.minimax.io/user-center/basic-information/interface-key',
    'Los modelos de MiniMax', 'MiniMax-M4'),
  mistral: propio('Mistral', 'https://api.mistral.ai/v1', 'https://console.mistral.ai',
    'Mistral, el europeo', 'mistral-medium-latest'),
  cohere: propio('Cohere', 'https://api.cohere.ai/compatibility/v1', 'https://dashboard.cohere.com/api-keys',
    'Command, los modelos de Cohere', 'command-a-plus-05-2026'),
  perplexity: propio('Perplexity', 'https://api.perplexity.ai/orchestrator/v1', 'https://console.perplexity.ai/project/keys',
    'Perplexity, con búsqueda en la web', 'perplexity/glm-5.3'),
  openrouter: propio('OpenRouter', 'https://openrouter.ai/api/v1', 'https://openrouter.ai/keys',
    'Cientos de modelos con una sola clave', '~openai/gpt-sol-latest'),
  nvidia: propio('NVIDIA', 'https://integrate.api.nvidia.com/v1', 'https://build.nvidia.com/meta/llama-3_1-8b-instruct',
    'Modelos abiertos en la nube de NVIDIA', 'nvidia/nemotron-3-super-120b-a12b'),
  'groq-propia': propio('Groq (tu clave)', 'https://api.groq.com/openai/v1', 'https://console.groq.com/keys',
    'Todos los modelos de Groq, sin los topes de la casa', 'openai/gpt-oss-120b'),
  cerebras: propio('Cerebras', 'https://api.cerebras.ai/v1', 'https://cloud.cerebras.ai',
    'Respuestas rapidísimas con Cerebras', 'gpt-oss-120b'),
  together: propio('Together AI', 'https://api.together.ai/v1', 'https://api.together.ai/settings/projects/~current/api-keys',
    'Modelos abiertos en Together', 'MiniMaxAI/MiniMax-M3.1-Flash'),
  fireworks: propio('Fireworks AI', 'https://api.fireworks.ai/inference/v1', 'https://app.fireworks.ai/settings/users/api-keys',
    'Modelos abiertos en Fireworks', 'accounts/fireworks/models/glm-5p3-flash'),
  huggingface: propio('Hugging Face', 'https://router.huggingface.co/v1', 'https://huggingface.co/settings/tokens',
    'Miles de modelos abiertos con tu token', 'deepseek-ai/DeepSeek-V4.1-Flash'),
};

const T = ['texto'];
const TI = ['texto', 'imagen'];
const modelo = (proveedor, id, nombre, empresa, para, acepta, neuronas = 0) => ({
  id: `${proveedor}:${id}`, proveedor, modelo: id, nombre, empresa, para, acepta, pesado: neuronas >= 250, neuronas,
});

export const CATALOGO = [
  modelo('groq', 'openai/gpt-oss-20b', 'GPT-OSS 20B', 'OpenAI', 'Respuestas rápidas del día a día', T),
  modelo('groq', 'openai/gpt-oss-120b', 'GPT-OSS 120B', 'OpenAI', 'Pensar más: análisis, planes, código', T),
  modelo('groq', 'qwen/qwen3.8-27b', 'Qwen 3.8', 'Alibaba', 'Texto e imágenes', TI),
  modelo('cloudflare', '@cf/deepseek-ai/deepseek-v4.1-flash-1017', 'DeepSeek V4.1 Flash', 'DeepSeek', 'Razonar y programar', TI, 120),
  modelo('cloudflare', '@cf/mistralai/mistral-small-3.1-24b-instruct', 'Mistral Small 3.1', 'Mistral', 'Europeo, prolijo para escribir', TI, 85),
  modelo('cloudflare', '@cf/meta/llama-4-scout-17b-16e-instruct', 'Llama 4 Scout', 'Meta', 'Meta, texto e imágenes', TI, 90),
  modelo('cloudflare', '@cf/google/gemma-4-26b-a4b-it', 'Gemma 4', 'Google', 'Google abierto, liviano', TI, 35),
  modelo('cloudflare', '@cf/moonshotai/kimi-k2.7-code', 'Kimi K2.7 Code', 'Moonshot', 'Programar a fondo', TI, 390),
  modelo('cloudflare', '@cf/moonshotai/kimi-k2.6', 'Kimi K2.6', 'Moonshot', 'Tareas largas y complejas', TI, 390),
  modelo('cloudflare', '@cf/zai-org/glm-5.3', 'GLM 5.3', 'Z.ai', 'Código y agentes', T, 470),
];

// IAs gratis que ya no están. No se pueden pedir: quedan solo para que las respuestas viejas, guardadas
// en el navegador de cada persona, sigan mostrando su nombre y su color. proveedor: quién las respondía.
export const RETIRADOS = [
  { id: 'gemini:gemini-3.8-flash', nombre: 'Gemini 3.8 Flash', empresa: 'Google', proveedor: 'Google' },
  { id: 'gemini:gemini-3.5-flash-lite', nombre: 'Gemini 3.5 Flash-Lite', empresa: 'Google', proveedor: 'Google' },
];

// Las cadenas de Auto: los modelos de la casa que prueba, en orden, para cada intención.
// armarCadena (auto.js) las usa y GET /api/modelos las publica para el "por qué" y para comparar.
// Groq limita cada modelo por separado, así que el segundo de Groq sirve aunque el primero no tenga cupo;
// el tercero es de Cloudflare, por si falla Groq o el pedido es más largo de lo que acepta.
// Un modelo pesado se saltea si ya no quedan pesados; con clave propia, en código va primero la propia.
export const CADENAS_AUTO = {
  codigo: [
    'cloudflare:@cf/moonshotai/kimi-k2.7-code', 'groq:openai/gpt-oss-120b', 'cloudflare:@cf/deepseek-ai/deepseek-v4.1-flash-1017',
  ],
  razonar: ['groq:openai/gpt-oss-120b', 'groq:qwen/qwen3.8-27b', 'cloudflare:@cf/deepseek-ai/deepseek-v4.1-flash-1017'],
  charla: ['groq:openai/gpt-oss-20b', 'groq:qwen/qwen3.8-27b', 'cloudflare:@cf/google/gemma-4-26b-a4b-it'],
};

// Las claves propias que Auto prueba primero, y solo en los pedidos de código: la primera de esta lista
// que la persona tenga (armarCadena, auto.js). GET /api/modelos la publica para que la interfaz no
// prometa más de lo que hace.
export const PROPIOS_PARA_CODIGO = ['anthropic', 'openai', 'deepseek', 'moonshot', 'zai', 'nvidia', 'openrouter'];

// Para GET /api/modelos: nunca expone el nombre del secreto.
export function catalogoPublico() {
  const proveedores = Object.entries(PROVEEDORES).map(([id, { secreto, ...resto }]) => ({ id, ...resto }));
  const cadenas = Object.fromEntries(Object.entries(CADENAS_AUTO).map(([intencion, ids]) => [intencion, [...ids]]));
  return { proveedores, modelos: CATALOGO, retirados: RETIRADOS, cadenas, propiosParaCodigo: [...PROPIOS_PARA_CODIGO] };
}
