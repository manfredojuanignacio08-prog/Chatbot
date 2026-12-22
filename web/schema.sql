CREATE TABLE IF NOT EXISTS cupos (dia TEXT NOT NULL, quien TEXT NOT NULL, tipo TEXT NOT NULL,
  usados INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (dia, quien, tipo));
-- Las neuronas de Workers AI de cada día: una fila por persona (el mismo código de cupos) y la de quien = '',
-- que es el total de todas las personas.
CREATE TABLE IF NOT EXISTS presupuesto (dia TEXT NOT NULL, quien TEXT NOT NULL, neuronas INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (dia, quien));
-- Comentarios ("Enviar comentarios" y "No me gusta"): sin IP ni código de quien los manda.
-- fecha es solo el día (AAAA-MM-DD). El tope de 10 por día se cuenta en cupos (tipo 'comentario').
CREATE TABLE IF NOT EXISTS comentarios (id INTEGER PRIMARY KEY AUTOINCREMENT, fecha TEXT NOT NULL,
  tipo TEXT NOT NULL, motivo TEXT, texto TEXT NOT NULL);
