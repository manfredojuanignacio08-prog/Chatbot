// Unir un chat que cambió en dos pestañas a la vez, sin perder lo de ninguna. Son tres copias: "base" (lo
// último que esta pestaña leyó o guardó), "mio" (como lo tiene ahora) y "suyo" (lo que hay guardado, que
// escribió otra). Lo que cambió uno solo, queda; lo que sumaron los dos, queda todo: primero lo suyo y
// después lo mío. Si los dos escribieron el mismo texto de otra forma, quedan como dos versiones.
//
// Un chat es un árbol: cada mensaje sigue a una versión de otro mensaje. Acá cada mensaje es un nodo que
// recuerda a quién sigue; se unen los nodos y se vuelve a armar la lista. Sin DOM ni imports: también
// corre en Node.

// Los campos que son del mensaje; los demás son de la versión que se ve.
const DEL_MENSAJE = new Set(['id', 'rol', 'versiones', 'version', 'archivado', 'pendiente']);
// Los que no se comparan campo por campo: se arman aparte.
const DEL_ARMADO = new Set(['id', 'rev', 'mensajes', 'artefactos', 'creado', 'actualizado']);

const tiene = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const esObjeto = (v) => v !== null && typeof v === 'object';

// Iguales por contenido. Un campo que no está vale lo mismo que uno undefined.
export function iguales(a, b) {
  if (Object.is(a, b)) return true;
  if (!esObjeto(a) || !esObjeto(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => iguales(v, b[i]));
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!iguales(tiene(a, k) ? a[k] : undefined, tiene(b, k) ? b[k] : undefined)) return false;
  }
  return true;
}

const sinLosDelMensaje = (m) => Object.fromEntries(Object.entries(m).filter(([k]) => !DEL_MENSAJE.has(k)));
const sinSiguientes = ({ siguientes, ...campos }) => campos;

// Map id -> { id, rol, archivado, versiones: [campos], version, varias, padre }. padre: { id, k } (el mensaje
// y la versión a la que sigue) o null si es el primero.
function nodosDe(chat) {
  const nodos = new Map();
  const recorrer = (lista, padre) => {
    let anterior = padre;
    for (const m of Array.isArray(lista) ? lista : []) {
      if (!esObjeto(m) || nodos.has(m.id)) continue;
      const guardadas = Array.isArray(m.versiones) && m.versiones.length ? m.versiones : null;
      const n = guardadas?.length ?? 1;
      const version = guardadas && Number.isInteger(m.version) && m.version >= 0 && m.version < n ? m.version : n - 1;
      nodos.set(m.id, {
        id: m.id, rol: m.rol, archivado: m.archivado, varias: Boolean(guardadas), version, padre: anterior,
        versiones: guardadas ? guardadas.map((v, k) => (k === version ? sinLosDelMensaje(m) : sinSiguientes(v))) : [sinLosDelMensaje(m)],
      });
      guardadas?.forEach((v, k) => { if (k !== version) recorrer(v?.siguientes, { id: m.id, k }); });
      anterior = { id: m.id, k: version };
    }
  };
  recorrer(chat?.mensajes, null);
  return nodos;
}

const mismoContenido = (a, b) => a.archivado === b.archivado && iguales(a.versiones, b.versiones);
const mismoPadre = (a, b) => a?.id === b?.id && a?.k === b?.k;

// Un valor en tres copias: gana quien lo cambió; si lo cambiaron los dos, el mío.
const deTres = (b, m, s) => (iguales(m, b) ? s : m);

function unirCampos(b, m, s, saltear = new Set()) {
  const unido = {};
  for (const k of new Set([...Object.keys(s), ...Object.keys(m)])) {
    if (saltear.has(k)) continue;
    const v = deTres(b?.[k], m[k], s[k]);
    if (v !== undefined) unido[k] = v;
  }
  return unido;
}

// Dos textos de la misma versión: si uno es el comienzo del otro (llegaba en vivo), alcanza con el largo.
const seContradicen = (b, m, s) => {
  const [tb, tm, ts] = [b?.texto ?? '', m.texto ?? '', s.texto ?? ''].map(String);
  return tm !== '' && ts !== '' && tm !== tb && ts !== tb && !tm.startsWith(ts) && !ts.startsWith(tm);
};

// Une un mensaje que está en las dos copias. mapaM y mapaS: en qué lugar quedó cada versión de cada una.
function unirNodo(b, m, s, prefiereMio) {
  const versiones = [];
  const mapaM = [];
  const mapaS = [];
  const extras = []; // versiones mías que se suman al final
  const comunes = b ? Math.min(b.versiones.length, m.versiones.length, s.versiones.length) : 0;
  for (let k = 0; k < comunes; k++) {
    const [vb, vm, vs] = [b.versiones[k], m.versiones[k], s.versiones[k]];
    mapaS[k] = k;
    mapaM[k] = k;
    if (seContradicen(vb, vm, vs)) {
      versiones.push(vs);
      extras.push(k);
    } else {
      const v = unirCampos(vb, vm, vs);
      // Lo que llegaba en vivo: el texto más largo es el más nuevo.
      if (String(vs.texto ?? '').startsWith(String(vm.texto ?? '')) && vm.texto !== vb.texto && vs.texto !== vb.texto) v.texto = vs.texto;
      // Una respuesta con texto no es un error: uno reintentó y le falló, y al otro le salió.
      if (v.texto && v.error && !(vm.texto && vm.error) && !(vs.texto && vs.error)) delete v.error;
      versiones.push(v);
    }
  }
  for (let k = comunes; k < s.versiones.length; k++) mapaS[k] = versiones.push(s.versiones[k]) - 1;
  for (let k = comunes; k < m.versiones.length; k++) extras.push(k);
  for (const k of extras) {
    const igual = versiones.findIndex((v, i) => i >= comunes && iguales(v, m.versiones[k]));
    mapaM[k] = igual >= 0 ? igual : versiones.push(m.versiones[k]) - 1;
  }
  const miVista = mapaM[m.version];
  const suVista = mapaS[s.version];
  const cambieVista = Boolean(b) && m.version !== b.version;
  return {
    nodo: {
      id: s.id, rol: s.rol, archivado: deTres(b?.archivado, m.archivado, s.archivado), versiones,
      varias: m.varias || s.varias || versiones.length > 1, version: cambieVista || prefiereMio ? miVista : suVista,
    },
    mapaM,
    mapaS,
  };
}

// fijos: ids de mensajes míos que están llegando ahora. No se borran ni quedan en una rama que no se ve.
export function unirChats(base, mio, suyo, { fijos = [] } = {}) {
  const B = nodosDe(base);
  const M = nodosDe(mio);
  const S = nodosDe(suyo);
  const quietos = new Set(fijos);
  const cambio = (lado, id) => !B.has(id) || quietos.has(id) || !mismoContenido(lado.get(id), B.get(id));

  // Los mensajes que tienen algo mío nuevo, ahí o más abajo: se sigue viendo mi rama.
  const conAlgoMio = new Set();
  for (const id of M.keys()) {
    if (!cambio(M, id)) continue;
    conAlgoMio.add(id);
    for (let p = M.get(id).padre; p; p = M.get(p.id).padre) {
      if (M.get(p.id).version !== p.k) break; // está en una rama que tampoco veo yo
      conAlgoMio.add(p.id);
    }
  }

  const unidos = new Map();
  const mapas = new Map(); // id -> { M: lugares, S: lugares }
  for (const id of new Set([...S.keys(), ...M.keys()])) {
    const [b, m, s] = [B.get(id), M.get(id), S.get(id)];
    if (m && s) {
      const { nodo, mapaM, mapaS } = unirNodo(b, m, s, conAlgoMio.has(id));
      unidos.set(id, nodo);
      mapas.set(id, { M: mapaM, S: mapaS });
    } else {
      // Está en una sola copia: es nuevo, o la otra lo borró. Un borrado vale si acá no cambió nada.
      const [lado, solo] = m ? [M, m] : [S, s];
      if (b && !cambio(lado, id)) continue;
      unidos.set(id, { ...solo });
      const lugares = solo.versiones.map((_, k) => k);
      mapas.set(id, { M: lugares, S: lugares });
    }
  }

  // A quién sigue cada uno. Si ese se borró, a quien seguía el borrado.
  const seguir = (lado, letra, padre) => {
    let p = padre;
    while (p && !unidos.has(p.id)) p = lado.get(p.id)?.padre ?? null;
    return p ? `${mapas.get(p.id)[letra][p.k] ?? 0}#${p.id}` : '';
  };
  const hijos = new Map(); // "versión#id" del padre ('' el principio) -> ids que lo siguen, primero los suyos
  for (const id of unidos.keys()) {
    const [b, m, s] = [B.get(id), M.get(id), S.get(id)];
    // Lo movió uno (borró o devolvió el de antes): vale ese lugar, salvo que el borrado haya quedado.
    const movio = (lado, n) => b && !mismoPadre(n.padre, b.padre) && !(b.padre && !lado.has(b.padre.id) && unidos.has(b.padre.id));
    const deMio = m && (!s || movio(M, m) || (!mismoPadre(s.padre, b?.padre) && b && !movio(S, s)));
    const lugar = deMio ? seguir(M, 'M', m.padre) : seguir(S, 'S', s.padre);
    if (!hijos.has(lugar)) hijos.set(lugar, []);
    hijos.get(lugar).push(id);
  }

  // Se arma la lista: cada mensaje, lo que sigue a su versión que se ve y, si hay otro en el mismo lugar
  // (los dos escribieron a la vez), después.
  const usados = new Set();
  const armar = (lugar) => {
    const lista = [];
    const cola = [...(hijos.get(lugar) ?? [])];
    while (cola.length) {
      const id = cola.shift();
      if (usados.has(id)) continue;
      usados.add(id);
      const n = unidos.get(id);
      const mensaje = { id, rol: n.rol, ...n.versiones[n.version] };
      if (n.archivado !== undefined) mensaje.archivado = n.archivado;
      if (n.varias) {
        mensaje.version = n.version;
        mensaje.versiones = n.versiones;
      }
      lista.push(mensaje);
      cola.unshift(...(hijos.get(`${n.version}#${id}`) ?? []));
    }
    // Las ramas que no se ven, después: lo que se ve tiene prioridad.
    for (const mensaje of lista) {
      if (!mensaje.versiones) continue;
      mensaje.versiones = mensaje.versiones.map((v, k) => (k === mensaje.version ? v : { ...v, siguientes: armar(`${k}#${mensaje.id}`) }));
    }
    return lista;
  };
  const mensajes = armar('');
  // Por las dudas: nada queda afuera, aunque el árbol guardado estuviera roto.
  for (const id of unidos.keys()) {
    if (usados.has(id)) continue;
    hijos.set(`suelto#${id}`, [id]);
    mensajes.push(...armar(`suelto#${id}`));
  }

  return {
    // Sin base no se sabe quién cambió qué: en los campos del chat manda lo guardado.
    ...(base ? unirCampos(base, mio, suyo, DEL_ARMADO) : { ...sinArmado(mio), ...sinArmado(suyo) }),
    id: suyo.id,
    creado: suyo.creado ?? mio.creado ?? 0,
    actualizado: Math.max(suyo.actualizado || 0, mio.actualizado || 0),
    artefactos: suyo.artefactos ?? [],
    mensajes,
  };
}

const sinArmado = (chat) => Object.fromEntries(Object.entries(chat).filter(([k]) => !DEL_ARMADO.has(k)));
