// Cupo diario por persona y presupuesto global de neuronas de Workers AI.
// "comentario" cuenta los comentarios del día (POST /api/comentario) con el mismo código anónimo:
// la fila del contador vive en cupos y el comentario, en su propia tabla, sin ese código.
export const LIMITES = { mensaje: 40, pesado: 5, comentario: 10 };
export const PRESUPUESTO_NEURONAS = 9000;
const NEURONAS_PESADO = 470;

export function diaUTC(fecha = new Date()) {
  return fecha.toISOString().slice(0, 10);
}

// Identificador anónimo: nunca se guarda ni se devuelve la IP en claro.
// Sin la palabra secreta el código sería fácil de revertir: mejor fallar que guardarlo así.
export async function quienEs(request, sal, dia) {
  if (typeof sal !== 'string' || !sal.trim()) throw new Error('Falta el secreto SAL');
  const ip = request.headers.get('cf-connecting-ip') || 'sin-ip';
  const datos = new TextEncoder().encode(`${sal}|${dia}|${ip}`);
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

export async function reservarNeuronas(db, { dia, neuronas }) {
  if (neuronas > PRESUPUESTO_NEURONAS) return false;
  const fila = await db
    .prepare(
      `INSERT INTO presupuesto (dia, neuronas) VALUES (?, ?)
       ON CONFLICT (dia) DO UPDATE SET neuronas = neuronas + excluded.neuronas
       WHERE neuronas + excluded.neuronas <= ? RETURNING neuronas`,
    )
    .bind(dia, neuronas, PRESUPUESTO_NEURONAS)
    .first();
  return fila !== null && fila !== undefined;
}

export async function devolverNeuronas(db, { dia, neuronas }) {
  await db
    .prepare('UPDATE presupuesto SET neuronas = MAX(neuronas - ?, 0) WHERE dia = ?')
    .bind(neuronas, dia)
    .run();
}

export async function estadoCupo(db, { dia, quien }) {
  const usadosDe = async (tipo) =>
    (await db
      .prepare('SELECT usados FROM cupos WHERE dia = ? AND quien = ? AND tipo = ?')
      .bind(dia, quien, tipo)
      .first('usados')) ?? 0;
  const usadas =
    (await db.prepare('SELECT neuronas FROM presupuesto WHERE dia = ?').bind(dia).first('neuronas')) ?? 0;
  return {
    mensaje: { usados: await usadosDe('mensaje'), limite: LIMITES.mensaje },
    pesado: { usados: await usadosDe('pesado'), limite: LIMITES.pesado },
    pesadosDisponibles: PRESUPUESTO_NEURONAS - usadas >= NEURONAS_PESADO,
  };
}
