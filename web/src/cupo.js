// Cupo diario por persona y presupuesto de neuronas de Workers AI (el de todas las personas y la parte de cada una).
// "mensaje" es el cupo que ve la persona: se devuelve si nadie respondió. "intento" cuenta los pedidos que llegaron
// a una IA de la casa y no se devuelve nunca: sin eso, mandar y Detener sin parar gastaría gratis la capacidad de
// Groq, que es una sola para todas las personas. Son 60: los 40 mensajes y 20 más, cortados o fallidos.
// "comentario" cuenta los comentarios del día (POST /api/comentario) con el mismo código anónimo:
// la fila del contador vive en cupos y el comentario, en su propia tabla, sin ese código.
// "github" cuenta los repositorios revisados en el día (POST /api/plugins/github).
export const LIMITES = { mensaje: 40, intento: 60, comentario: 10, github: 20 };
export const PRESUPUESTO_NEURONAS = 9000; // por día, entre todas las personas
export const NEURONAS_POR_PERSONA = 1500; // por día, para que nadie se lleve lo de todas

export function diaUTC(fecha = new Date()) {
  return fecha.toISOString().slice(0, 10);
}

// Cuándo se renueva todo lo que se cuenta por día: la medianoche UTC que sigue.
export function renuevaDe(dia) {
  return new Date(Date.parse(`${dia}T00:00:00Z`) + 24 * 60 * 60 * 1000).toISOString();
}

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?!$)|$)){4}$/;
const SIN_IP = 'sin-ip';

// Los 8 grupos de una IPv6 como números, con el "::" completado y la IPv4 del final (a.b.c.d) en dos; o null.
function gruposDe(ip) {
  const partes = ip.split('::');
  if (partes.length > 2) return null;
  const leer = (texto, esElFinal) => {
    const grupos = [];
    const trozos = texto === '' ? [] : texto.split(':');
    for (const [i, trozo] of trozos.entries()) {
      if (/^[0-9a-f]{1,4}$/.test(trozo)) grupos.push(parseInt(trozo, 16));
      else if (esElFinal && i === trozos.length - 1 && IPV4.test(trozo)) {
        const [a, b, c, d] = trozo.split('.').map(Number);
        grupos.push(a * 256 + b, c * 256 + d);
      } else return null;
    }
    return grupos;
  };
  const antes = leer(partes[0], partes.length === 1);
  const despues = partes.length === 2 ? leer(partes[1], true) : [];
  if (!antes || !despues) return null;
  const faltan = 8 - antes.length - despues.length;
  if (partes.length === 2 ? faltan < 1 : faltan !== 0) return null;
  return [...antes, ...Array(faltan).fill(0), ...despues];
}

// Quién es una conexión, para contar: la IPv4 entera o la red /64 de la IPv6, que es lo que se le da a una casa
// (cada aparato puede cambiar de dirección ahí adentro cuantas veces quiera). ::ffff:a.b.c.d es esa IPv4. Lo que
// falta o no se entiende va todo a la misma cuenta.
export function redDe(cruda) {
  const ip = String(cruda ?? '').trim().toLowerCase().replace(/%[\w.-]*$/, '');
  if (IPV4.test(ip)) return ip;
  const g = ip.includes(':') && ip.length <= 45 ? gruposDe(ip) : null;
  if (!g) return SIN_IP;
  if (g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) return [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join('.');
  return `${g.slice(0, 4).map((n) => n.toString(16)).join(':')}::/64`;
}

// Identificador anónimo: nunca se guarda ni se devuelve la IP en claro.
// Sin la palabra secreta el código sería fácil de revertir: mejor fallar que guardarlo así.
export async function quienEs(request, sal, dia) {
  if (typeof sal !== 'string' || !sal.trim()) throw new Error('Falta el secreto SAL');
  const datos = new TextEncoder().encode(`${sal}|${dia}|${redDe(request.headers.get('cf-connecting-ip'))}`);
  const hash = await crypto.subtle.digest('SHA-256', datos);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function consumir(db, { dia, quien, tipo }) {
  const limite = LIMITES[tipo];
  if (!limite) throw new Error(`tipo de cupo desconocido: ${tipo}`);
  const fila = await db
    .prepare(
      `INSERT INTO cupos (dia, quien, tipo, usados) VALUES (?, ?, ?, 1)
       ON CONFLICT (dia, quien, tipo) DO UPDATE SET usados = usados + 1
       WHERE usados < ? RETURNING usados`,
    )
    .bind(dia, quien, tipo, limite)
    .first();
  return fila !== null && fila !== undefined;
}

export async function devolver(db, { dia, quien, tipo }) {
  await db
    .prepare('UPDATE cupos SET usados = MAX(usados - 1, 0) WHERE dia = ? AND quien = ? AND tipo = ?')
    .bind(dia, quien, tipo)
    .run();
}

// Anota las neuronas a la persona y al total (quien = '') en una sola sentencia: entran las dos o ninguna.
// Devuelve 'ok', 'persona' (no le queda a ella) o 'todas' (no queda para nadie).
export async function reservarNeuronas(db, { dia, quien, neuronas }) {
  const fila = await db
    .prepare(
      `INSERT INTO presupuesto (dia, quien, neuronas)
       SELECT ?1, filas.column1, ?3 FROM (VALUES (''), (?2)) AS filas
       WHERE ?3 + COALESCE((SELECT neuronas FROM presupuesto WHERE dia = ?1 AND quien = ?2), 0) <= ?4
         AND ?3 + COALESCE((SELECT neuronas FROM presupuesto WHERE dia = ?1 AND quien = ''), 0) <= ?5
       ON CONFLICT (dia, quien) DO UPDATE SET neuronas = neuronas + excluded.neuronas
       RETURNING quien`,
    )
    .bind(dia, quien, neuronas, NEURONAS_POR_PERSONA, PRESUPUESTO_NEURONAS)
    .first();
  if (fila) return 'ok';
  const suyas = (await db
    .prepare('SELECT neuronas FROM presupuesto WHERE dia = ? AND quien = ?')
    .bind(dia, quien)
    .first('neuronas')) ?? 0;
  return suyas + neuronas > NEURONAS_POR_PERSONA ? 'persona' : 'todas';
}

export async function devolverNeuronas(db, { dia, quien, neuronas }) {
  await db
    .prepare("UPDATE presupuesto SET neuronas = MAX(neuronas - ?, 0) WHERE dia = ? AND quien IN ('', ?)")
    .bind(neuronas, dia, quien)
    .run();
}

export async function estadoCupo(db, { dia, quien }) {
  const usados = (await db
    .prepare('SELECT usados FROM cupos WHERE dia = ? AND quien = ? AND tipo = ?')
    .bind(dia, quien, 'mensaje')
    .first('usados')) ?? 0;
  return { mensaje: { usados, limite: LIMITES.mensaje } };
}

// Los contadores sirven solo en su día. Se guardan 7 más, por si hay que mirar algo raro, y se borran. Los
// comentarios no se tocan.
export const DIAS_DE_CONTADORES = 7;
export async function borrarViejos(db, hoy) {
  const desde = diaUTC(new Date(Date.parse(`${hoy}T00:00:00Z`) - DIAS_DE_CONTADORES * 24 * 60 * 60 * 1000));
  await db.batch(['cupos', 'presupuesto'].map((tabla) => db.prepare(`DELETE FROM ${tabla} WHERE dia < ?`).bind(desde)));
}
