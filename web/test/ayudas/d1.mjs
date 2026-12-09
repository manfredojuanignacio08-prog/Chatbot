import { DatabaseSync } from 'node:sqlite';

// D1 falsa sobre SQLite en memoria; misma forma que la D1 real.
export function crearD1Falsa() {
  const bd = new DatabaseSync(':memory:');

  function sentencia(sql, valores = []) {
    return {
      bind(...v) {
        return sentencia(sql, v);
      },
      async first(columna) {
        const fila = bd.prepare(sql).get(...valores);
        if (fila === undefined) return null;
        return columna === undefined ? { ...fila } : fila[columna];
      },
      async run() {
        const r = bd.prepare(sql).run(...valores);
        return { success: true, meta: { changes: Number(r.changes) } };
      },
      async all() {
        const filas = bd.prepare(sql).all(...valores);
        return { results: filas.map((f) => ({ ...f })) };
      },
    };
  }

  return {
    prepare: (sql) => sentencia(sql),
    exec: async (sql) => {
      bd.exec(sql);
      return { count: 1 };
    },
    async batch(sentencias) {
      const resultados = [];
      bd.exec('BEGIN');
      try {
        for (const s of sentencias) resultados.push(await s.run());
        bd.exec('COMMIT');
      } catch (e) {
        bd.exec('ROLLBACK');
        throw e;
      }
      return resultados;
    },
  };
}
