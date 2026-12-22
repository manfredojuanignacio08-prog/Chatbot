import { rechazarPost } from './entrada.js';
import { errorJson, json } from './respuestas.js';
import { catalogoPublico } from './modelos.js';
import { borrarViejos, diaUTC } from './cupo.js';
import { manejarChat } from './chat.js';
import { manejarCupo, manejarModelosPropios } from './extras.js';
import { manejarComentario } from './comentarios.js';
import { manejarPluginsGitHub } from './plugins.js';

// Las tareas siguientes registran acá sus rutas: 'GET /api/modelos': fn(request, env, ctx)
export const RUTAS = {
  'GET /api/modelos': async () => json(catalogoPublico()),
  'POST /api/chat': manejarChat,
  'GET /api/cupo': manejarCupo,
  'GET /api/modelos-propios': manejarModelosPropios,
  'POST /api/comentario': manejarComentario,
  'POST /api/plugins/github': manejarPluginsGitHub,
};

async function responderApi(request, env, ctx, pathname) {
  const manejador = RUTAS[`${request.method} ${pathname}`];
  if (!manejador) return errorJson('no-encontrado', 'No existe esa ruta.', 404);
  const rechazo = request.method === 'POST' ? rechazarPost(request) : null;
  if (rechazo) return rechazo;
  try {
    return await manejador(request, env, ctx);
  } catch {
    // Algo inesperado o mal configurado (por ejemplo, falta SAL): no se cuenta qué fue ni se anota nada.
    return errorJson('interno', 'Algo falló en Quantum. Probá de nuevo en un rato.', 500);
  }
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/')) {
      const respuesta = await responderApi(request, env, ctx, pathname);
      respuesta.headers.set('x-content-type-options', 'nosniff'); // public/_headers no llega a /api
      return respuesta;
    }
    return env.ASSETS.fetch(request);
  },

  // Una vez por día (triggers en wrangler.jsonc).
  async scheduled(evento, env) {
    await borrarViejos(env.DB, diaUTC(new Date(evento.scheduledTime)));
  },
};
