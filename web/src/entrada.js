// Lo que se revisa de cada pedido antes de atenderlo: de dónde viene, qué tipo de cuerpo trae y cuánto pesa.
import { errorJson } from './respuestas.js';

export class ErrorLectura extends Error {
  constructor(tipo) { // 'grande': pasa el tope | 'limite': lo cortó alLeer
    super(tipo);
    this.tipo = tipo;
  }
}

// Los bytes de un pedido o de una respuesta, hasta max. Cuenta lo que llega de verdad: content-length puede
// mentir o faltar. alLeer(bytes) puede cortar antes devolviendo false.
export async function leerHasta({ body }, max, alLeer = () => true) {
  if (!body) return new Uint8Array(0);
  const lector = body.getReader();
  const trozos = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.byteLength;
    if (total > max || !alLeer(value.byteLength)) {
      lector.cancel().catch(() => {});
      throw new ErrorLectura(total > max ? 'grande' : 'limite');
    }
    trozos.push(value);
  }
  const todo = new Uint8Array(total);
  let i = 0;
  for (const t of trozos) {
    todo.set(t, i);
    i += t.byteLength;
  }
  return todo;
}

// El JSON de un pedido de hasta max bytes. Rechaza con ErrorLectura('grande') o con el error de JSON.parse.
export async function leerJson(request, max) {
  if (Number(request.headers.get('content-length')) > max) throw new ErrorLectura('grande');
  return JSON.parse(new TextDecoder().decode(await leerHasta(request, max)));
}

// Los POST son solo de la propia página. Otro sitio no puede gastar el cupo de quien lo visita: el navegador
// dice de dónde sale el pedido en Sec-Fetch-Site y Origin, y un JSON de otro origen necesita un permiso (CORS)
// que Quantum no da. Lo que no es un navegador puede no mandar esos encabezados: para eso están los topes.
export function rechazarPost(request) {
  const sitio = request.headers.get('sec-fetch-site');
  const origen = request.headers.get('origin');
  // Un navegador puede mandar Origin: null desde la propia página si algo le cambia la política de referencia
  // (public/_headers usa same-origin para evitarlo). Vale solo si Sec-Fetch-Site, que una página no puede falsear,
  // dice que es del mismo origen.
  const otroOrigen = origen !== null && origen !== new URL(request.url).origin && !(origen === 'null' && sitio === 'same-origin');
  if ((sitio !== null && sitio !== 'same-origin') || otroOrigen) {
    return errorJson('origen', 'Ese pedido no salió de Quantum.', 403);
  }
  const tipo = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (tipo !== 'application/json') return errorJson('entrada', 'El pedido tiene que ser JSON.', 415);
  return null;
}
