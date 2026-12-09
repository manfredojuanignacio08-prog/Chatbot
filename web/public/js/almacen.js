// Almacén en el navegador: chats y proyectos de cada persona, en su propio IndexedDB.
// Si IndexedDB no está disponible (o falla al abrir) usa memoria con la misma interfaz.

const NOMBRE_BD = 'quantum';
const VERSION_BD = 1;

// ---------- Utilidades ----------

function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

function coincide(chat, consulta) {
  if (normalizar(chat.titulo).includes(consulta)) return true;
  return (chat.mensajes || []).some((m) => normalizar(m.texto).includes(consulta));
}

function ordenar(chats) {
  return chats.sort(
    (a, b) => Number(Boolean(b.fijado)) - Number(Boolean(a.fijado)) || (b.actualizado || 0) - (a.actualizado || 0),
  );
}

function pedir(peticion) {
  return new Promise((resolver, rechazar) => {
    peticion.onsuccess = () => resolver(peticion.result);
    peticion.onerror = () => rechazar(peticion.error);
  });
}

function transaccion(bd, tiendas, modo, trabajo) {
  return new Promise((resolver, rechazar) => {
    const tx = bd.transaction(tiendas, modo);
    let resultado;
    tx.oncomplete = () => resolver(resultado);
    tx.onabort = () => rechazar(tx.error || new Error('Se canceló la operación en el almacén.'));
    Promise.resolve(trabajo(tx)).then((r) => { resultado = r; }, (e) => {
      rechazar(e);
      try { tx.abort(); } catch { /* ya terminó */ }
    });
  });
}

// ---------- Soportes: IndexedDB y memoria ----------
// Cada soporte ofrece: todos(tienda), poner(tienda, obj), quitar(tienda, id),
// quitarProyecto(id) y sumar({ proyectos, chats }) -> conteos de lo añadido.

function soporteIndexedDB(bd) {
  return {
    todos: (tienda) => transaccion(bd, tienda, 'readonly', (tx) => pedir(tx.objectStore(tienda).getAll())),
    poner: (tienda, obj) => transaccion(bd, tienda, 'readwrite', (tx) => pedir(tx.objectStore(tienda).put(obj))),
    quitar: (tienda, id) => transaccion(bd, tienda, 'readwrite', (tx) => pedir(tx.objectStore(tienda).delete(id))),
    quitarProyecto: (id) => transaccion(bd, ['proyectos', 'chats'], 'readwrite', async (tx) => {
      tx.objectStore('proyectos').delete(id);
      const chats = await pedir(tx.objectStore('chats').index('proyectoId').getAll(id));
      for (const c of chats) tx.objectStore('chats').put({ ...c, proyectoId: null });
    }),
    sumar: ({ proyectos, chats }) => transaccion(bd, ['proyectos', 'chats'], 'readwrite', async (tx) => {
      const conteo = { proyectos: 0, chats: 0 };
      const intentos = [];
      for (const [tienda, lista] of [['proyectos', proyectos], ['chats', chats]]) {
        for (const obj of lista) {
          intentos.push(new Promise((resolver, rechazar) => {
            const peticion = tx.objectStore(tienda).add(obj);
            peticion.onsuccess = () => { conteo[tienda] += 1; resolver(); };
            peticion.onerror = (evento) => {
              if (peticion.error && peticion.error.name === 'ConstraintError') {
                evento.preventDefault(); // ya existía: no se pisa
                resolver();
              } else rechazar(peticion.error);
            };
          }));
        }
      }
      await Promise.all(intentos);
      return conteo;
    }),
  };
}

function soporteMemoria() {
  const tiendas = { proyectos: new Map(), chats: new Map() };
  return {
    todos: async (tienda) => [...tiendas[tienda].values()].map((o) => structuredClone(o)),
    poner: async (tienda, obj) => { tiendas[tienda].set(obj.id, structuredClone(obj)); },
    quitar: async (tienda, id) => { tiendas[tienda].delete(id); },
    quitarProyecto: async (id) => {
      tiendas.proyectos.delete(id);
      for (const c of tiendas.chats.values()) if (c.proyectoId === id) c.proyectoId = null;
    },
    sumar: async ({ proyectos, chats }) => {
      const conteo = { proyectos: 0, chats: 0 };
      for (const [tienda, lista] of [['proyectos', proyectos], ['chats', chats]]) {
        for (const obj of lista) {
          if (tiendas[tienda].has(obj.id)) continue;
          tiendas[tienda].set(obj.id, structuredClone(obj));
          conteo[tienda] += 1;
        }
      }
      return conteo;
    },
  };
}

function abrirIndexedDB() {
  return new Promise((resolver, rechazar) => {
    let peticion;
    try {
      peticion = indexedDB.open(NOMBRE_BD, VERSION_BD);
    } catch (error) {
      rechazar(error);
      return;
    }
    peticion.onupgradeneeded = () => {
      const bd = peticion.result;
      if (!bd.objectStoreNames.contains('proyectos')) bd.createObjectStore('proyectos', { keyPath: 'id' });
      if (!bd.objectStoreNames.contains('chats')) {
        bd.createObjectStore('chats', { keyPath: 'id' }).createIndex('proyectoId', 'proyectoId');
      }
    };
    peticion.onsuccess = () => {
      const bd = peticion.result;
      bd.onversionchange = () => bd.close();
      resolver(bd);
    };
    peticion.onerror = () => rechazar(peticion.error);
    peticion.onblocked = () => rechazar(new Error('La base de datos está bloqueada por otra pestaña.'));
  });
}

// ---------- Interfaz común ----------

function validarImportacion(texto) {
  let datos;
  try {
    datos = JSON.parse(texto);
  } catch {
    throw new Error('El archivo no es un JSON válido.');
  }
  if (!datos || typeof datos !== 'object' || datos.version !== 1) {
    throw new Error('El archivo no es una copia compatible (se esperaba la versión 1).');
  }
  const proyectos = datos.proyectos ?? [];
  const chats = datos.chats ?? [];
  const bien = (lista) => Array.isArray(lista) && lista.every((o) => o && typeof o === 'object' && typeof o.id === 'string');
  if (!bien(proyectos) || !bien(chats)) {
    throw new Error('El archivo tiene proyectos o chats con un formato inesperado.');
  }
  return { proyectos, chats };
}

function crearAlmacen(soporte, persistente) {
  return {
    persistente,
    proyectos: {
      listar: async () => (await soporte.todos('proyectos')).sort((a, b) => (b.actualizado || 0) - (a.actualizado || 0)),
      guardar: (proyecto) => soporte.poner('proyectos', proyecto),
      borrar: (id) => soporte.quitarProyecto(id),
    },
    chats: {
      async listar({ proyectoId, buscar } = {}) {
        let chats = await soporte.todos('chats');
        if (proyectoId !== undefined) chats = chats.filter((c) => (c.proyectoId ?? null) === proyectoId);
        const consulta = normalizar(buscar).trim();
        if (consulta) chats = chats.filter((c) => coincide(c, consulta));
        return ordenar(chats);
      },
      guardar: (chat) => soporte.poner('chats', chat),
      borrar: (id) => soporte.quitar('chats', id),
    },
    async exportar() {
      const [proyectos, chats] = await Promise.all([soporte.todos('proyectos'), soporte.todos('chats')]);
      return new Blob([JSON.stringify({ version: 1, proyectos, chats })], { type: 'application/json' });
    },
    async importar(archivo) {
      const { proyectos, chats } = validarImportacion(await archivo.text());
      return soporte.sumar({ proyectos, chats });
    },
  };
}

export async function abrirAlmacen() {
  if (typeof indexedDB !== 'undefined' && indexedDB) {
    try {
      return crearAlmacen(soporteIndexedDB(await abrirIndexedDB()), true);
    } catch {
      // Cae a memoria: la persona puede chatear aunque no se guarde nada.
    }
  }
  return crearAlmacen(soporteMemoria(), false);
}
