// Tipos de error: 'cupo' | 'clave' | 'proveedor' | 'entrada' | 'no-encontrado' | 'interno'
export function json(datos, estado = 200, encabezados = {}) {
  return new Response(JSON.stringify(datos), {
    status: estado,
    headers: { 'content-type': 'application/json; charset=utf-8', ...encabezados },
  });
}

export function errorJson(tipo, mensaje, estado, extra = {}) {
  return json({ error: tipo, mensaje, ...extra }, estado);
}
