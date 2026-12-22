// POST /api/comentario { tipo: 'chat' | 'mensaje' | 'general', motivo?, texto }: lo usan "Enviar
// comentarios" y "No me gusta". Se guarda el día, el tipo, el motivo y el texto, nada más: ni la IP
// ni el código anónimo de quien lo manda. Ese código (el mismo del cupo) solo cuenta el tope diario
// en la tabla cupos, aparte del comentario.
import { consumir, devolver, diaUTC, quienEs } from './cupo.js';
import { errorJson, json } from './respuestas.js';

const TIPOS = new Set(['chat', 'mensaje', 'general']);
const MAX_TEXTO = 1000; // letras (puntos de código), después de sacar los espacios de los bordes
const MAX_CUERPO = 16 * 1024; // bytes: un comentario de 1.000 letras entra holgado
// El motivo es un código corto de la interfaz ("incorrecto", "muy-largo"), nunca texto libre.
const MOTIVO = /^[a-z0-9-]{1,40}$/;

const entrada = (mensaje) => errorJson('entrada', mensaje, 400);

async function leerComentario(request) {
  if (Number(request.headers.get('content-length')) > MAX_CUERPO) return { error: 'El comentario es demasiado largo.' };
  let bytes;
  try {
    bytes = await request.arrayBuffer();
  } catch {
    return { error: 'No pude leer el comentario.' };
  }
  // En bytes, como content-length (que puede no venir).
  if (bytes.byteLength > MAX_CUERPO) return { error: 'El comentario es demasiado largo.' };
  const crudo = new TextDecoder().decode(bytes);
  let cuerpo;
  try {
    cuerpo = JSON.parse(crudo);
  } catch {
    return { error: 'El pedido no es JSON válido.' };
  }
  if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) return { error: 'El pedido no es JSON válido.' };
  const { tipo, motivo = null, texto } = cuerpo;
  if (!TIPOS.has(tipo)) return { error: 'El tipo tiene que ser chat, mensaje o general.' };
  if (motivo !== null && (typeof motivo !== 'string' || !MOTIVO.test(motivo))) return { error: 'Ese motivo no existe.' };
  const limpio = typeof texto === 'string' ? texto.trim() : '';
  const letras = [...limpio].length;
  if (letras === 0 || letras > MAX_TEXTO) return { error: 'El comentario tiene que tener entre 1 y 1.000 letras.' };
  return { tipo, motivo, texto: limpio };
}

export async function manejarComentario(request, env) {
  const comentario = await leerComentario(request);
  if (comentario.error) return entrada(comentario.error);
  const db = env.DB;
  const dia = diaUTC();
  const quien = await quienEs(request, env.SAL, dia);
  if (!(await consumir(db, { dia, quien, tipo: 'comentario' }))) {
    return errorJson('cupo', 'Ya mandaste muchos comentarios hoy. Probá de nuevo mañana.', 429);
  }
  try {
    await db
      .prepare('INSERT INTO comentarios (fecha, tipo, motivo, texto) VALUES (?, ?, ?, ?)')
      .bind(dia, comentario.tipo, comentario.motivo, comentario.texto)
      .run();
  } catch {
    await devolver(db, { dia, quien, tipo: 'comentario' });
    return errorJson('proveedor', 'No pude guardar el comentario. Probá de nuevo en un rato.', 502);
  }
  return json({ ok: true }, 201, { 'cache-control': 'no-store' });
}
