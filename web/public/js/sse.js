// Lector de streaming (SSE) para el navegador. Sin DOM ni imports: también corre en Node.
// Convierte los formatos OpenAI, Workers AI y Anthropic en una sola secuencia de eventos:
// { tipo: 'texto' | 'razonamiento', texto } y { tipo: 'fin', cortado? }.

function eventosDeDatos(datos) {
  if (datos === '[DONE]') return { fin: true, eventos: [] };
  let json;
  try {
    json = JSON.parse(datos);
  } catch {
    return { fin: false, eventos: [] };
  }
  if (!json || typeof json !== 'object') return { fin: false, eventos: [] };
  if (json.type === 'message_stop') return { fin: true, eventos: [] };

  const eventos = [];
  const delta = json.choices?.[0]?.delta;
  const razonamiento = delta?.reasoning || delta?.reasoning_content;
  if (typeof razonamiento === 'string' && razonamiento) {
    eventos.push({ tipo: 'razonamiento', texto: razonamiento });
  }
  const texto = [
    delta?.content,
    json.response,
    json.type === 'content_block_delta' ? json.delta?.text : undefined,
  ].find((t) => typeof t === 'string' && t);
  if (texto) eventos.push({ tipo: 'texto', texto });
  return { fin: false, eventos };
}

// Un evento SSE es un bloque de líneas; solo interesan las que empiezan por "data:".
function datosDelBloque(bloque) {
  const partes = [];
  for (const linea of bloque.split(/\r\n|\n|\r/)) {
    if (!linea.startsWith('data:')) continue;
    const valor = linea.slice(5);
    partes.push(valor.startsWith(' ') ? valor.slice(1) : valor);
  }
  return partes.join('\n').trim();
}

export async function* leerEventos(cuerpo) {
  const lector = cuerpo.getReader();
  const decodificador = new TextDecoder();
  let pendiente = '';
  try {
    while (true) {
      const { done, value } = await lector.read();
      if (done) break;
      pendiente += decodificador.decode(value, { stream: true });
      const bloques = pendiente.split(/\r\n\r\n|\n\n|\r\r/);
      pendiente = bloques.pop();
      for (const bloque of bloques) {
        const datos = datosDelBloque(bloque);
        if (!datos) continue;
        const { fin, eventos } = eventosDeDatos(datos);
        yield* eventos;
        if (fin) {
          yield { tipo: 'fin' };
          return;
        }
      }
    }
    pendiente += decodificador.decode();
    const datos = datosDelBloque(pendiente);
    if (datos) {
      const { fin, eventos } = eventosDeDatos(datos);
      yield* eventos;
      if (fin) {
        yield { tipo: 'fin' };
        return;
      }
    }
    yield { tipo: 'fin', cortado: true };
  } finally {
    lector.releaseLock();
  }
}
