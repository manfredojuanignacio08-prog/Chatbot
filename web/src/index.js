import { errorJson, json } from './respuestas.js';
import { catalogoPublico } from './modelos.js';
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

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/')) {
      const manejador = RUTAS[`${request.method} ${pathname}`];
      if (manejador) return manejador(request, env, ctx);
      return errorJson('no-encontrado', 'No existe esa ruta.', 404);
    }
    return env.ASSETS.fetch(request);
  },
};
