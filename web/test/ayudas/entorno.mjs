import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearD1Falsa } from './d1.mjs';

const RUTA_ESQUEMA = fileURLToPath(new URL('../../schema.sql', import.meta.url));

export async function crearEntorno({ fetchSimulado, ai, ...otros } = {}) {
  const DB = crearD1Falsa();
  if (existsSync(RUTA_ESQUEMA)) await DB.exec(readFileSync(RUTA_ESQUEMA, 'utf8'));
  return {
    DB,
    AI: ai ?? {
      run: async () => {
        throw new Error('AI no simulada');
      },
    },
    GROQ_API_KEY: 'gsk_prueba',
    GEMINI_API_KEY: 'gem_prueba',
    SAL: 'sal_prueba',
    ASSETS: { fetch: () => new Response('estatico') },
    fetchSimulado:
      fetchSimulado ??
      (() => {
        throw new Error('fetch no simulado');
      }),
    ...otros,
  };
}
