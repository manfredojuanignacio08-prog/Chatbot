// POST /api/chat: valida, elige la cadena de modelos, cuida el cupo y devuelve el streaming del proveedor sin tocarlo.
import { armarCadena, clasificarConIA, detectarIntencion } from './auto.js';
import {
  consumir, devolver, devolverNeuronas, diaUTC, estadoCupo, LIMITES, quienEs, reservarNeuronas,
} from './cupo.js';
import { leerClaves } from './claves.js';
import { CATALOGO, PROVEEDORES } from './modelos.js';
import { ErrorProveedor, pedir } from './proveedores.js';
import { errorJson } from './respuestas.js';
import { bloqueDePlugins, revisarPlugins } from './plugins.js';

export const SISTEMA_BASE = 'Sos Quantum, un asistente para tareas de trabajo del día a día: código, ideas, textos y diseño simple. Respondé en español rioplatense, claro y directo, con ejemplos cuando ayuden. Si no sabés algo, decilo. Usá Markdown.';

const MAX_TOKENS = 2048;
const MAX_INSTRUCCIONES = 4000;
const MAX_ID_MODELO = 200;
const ROLES = new Set(['usuario', 'asistente']);
// Claves y nombres de modelos propios: ASCII visible, para que nunca rompan un encabezado.
const ASCII_VISIBLE = /^[\x21-\x7e]+$/;

// Saca los mensajes más viejos hasta entrar; el último (del usuario) nunca sale: si solo él no entra, se corta por el principio.
// reservado: lo que ocupan los plugins, que cuenta dentro del tope. Por ellos salen mensajes viejos, pero
// el último no se corta: solo lo hace el tope entero.
export function recortar(mensajes, maxCaracteres = 48000, reservado = 0) {
  const largo = (m) => m.texto.length;
  let total = mensajes.reduce((suma, m) => suma + largo(m), 0);
  const lugar = Math.max(0, maxCaracteres - reservado);
  if (total <= lugar) return { mensajes, recortado: false };
  const ultimo = mensajes.length - 1;
  let desde = 0;
  while (desde < ultimo && total > lugar) total -= largo(mensajes[desde++]);
  // Anthropic exige que la conversación empiece por el usuario.
  while (desde < ultimo && mensajes[desde].rol !== 'usuario') desde++;
  const resto = mensajes.slice(desde);
  if (total > maxCaracteres) {
    const solo = resto[0];
    resto[0] = { ...solo, texto: solo.texto.slice(solo.texto.length - maxCaracteres) };
  }
  return { mensajes: resto, recortado: desde > 0 || total > maxCaracteres };
}

// Las reglas de la casa siempre primero; después las instrucciones del proyecto y los plugins activos.
function armarSistema(instrucciones, bloquePlugins) {
  return [SISTEMA_BASE, (instrucciones ?? '').trim(), bloquePlugins].filter(Boolean).join('\n\n');
}

async function leerPedido(request) {
  let cuerpo;
  try {
    cuerpo = await request.json();
  } catch {
    return { error: 'El pedido no es JSON válido.' };
  }
  if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) return { error: 'El pedido no es JSON válido.' };
  const { modelo = 'auto', mensajes, instrucciones, plugins } = cuerpo;
  if (typeof modelo !== 'string') return { error: 'Ese modelo no existe.' };
  if (!Array.isArray(mensajes) || mensajes.length === 0) return { error: 'Faltan los mensajes.' };
  if (!mensajes.every((m) => m && ROLES.has(m.rol) && typeof m.texto === 'string')) {
    return { error: 'Cada mensaje necesita un rol (usuario o asistente) y un texto.' };
  }
  if (mensajes.at(-1).rol !== 'usuario') return { error: 'El último mensaje tiene que ser del usuario.' };
  if (instrucciones != null && (typeof instrucciones !== 'string' || instrucciones.length > MAX_INSTRUCCIONES)) {
    return { error: 'Las instrucciones del proyecto tienen que ser un texto de hasta 4.000 caracteres.' };
  }
  const errorPlugins = revisarPlugins(plugins);
  if (errorPlugins) return { error: errorPlugins };
  return { modelo, mensajes: mensajes.map(({ rol, texto }) => ({ rol, texto })), instrucciones, plugins: plugins ?? [] };
}

const esPropio = (proveedor) => Object.hasOwn(PROVEEDORES, proveedor) && PROVEEDORES[proveedor].casa === false;

const fichaDe = (paso) => (paso.casa ? CATALOGO.find((m) => m.id === paso.id) : undefined);
const nombreDe = (paso) => fichaDe(paso)?.nombre ?? PROVEEDORES[paso.proveedor].nombre;

// Modelo elegido a mano: de la casa si está en el catálogo; propio si su proveedor existe y vino su clave.
function resolverElegido(id, claves) {
  const ficha = CATALOGO.find((m) => m.id === id);
  if (ficha) return { paso: { id, proveedor: ficha.proveedor, modelo: ficha.modelo, casa: true } };
  const corte = id.indexOf(':');
  const proveedor = id.slice(0, corte);
  const modelo = id.slice(corte + 1);
  if (corte <= 0 || !esPropio(proveedor) || id.length > MAX_ID_MODELO || !ASCII_VISIBLE.test(modelo)) {
    return { error: 'Ese modelo no existe.' };
  }
  if (!claves.has(proveedor)) {
    return { error: `Para usar ese modelo agregá tu clave de ${PROVEEDORES[proveedor].nombre}.` };
  }
  return { paso: { id, proveedor, modelo, casa: false } };
}

const sinPesados = (estado) => !estado.pesadosDisponibles || estado.pesado.usados >= LIMITES.pesado;

const errorCupoMensajes = (estado) => errorJson('cupo', 'Se terminó tu cupo gratis de hoy. Agregá tu clave para seguir.', 429, {
  limite: estado.mensaje.limite, usados: estado.mensaje.usados,
});

const errorCupoPesados = (estado) => errorJson(
  'cupo',
  'Por hoy no quedan respuestas con modelos pesados. Probá con otro modelo o agregá tu clave.',
  429,
  { limite: estado.pesado.limite, usados: estado.pesado.usados },
);

function claveDe(paso, claves, env) {
  if (!paso.casa) return claves.get(paso.proveedor);
  const { secreto } = PROVEEDORES[paso.proveedor];
  return secreto ? env[secreto] : undefined;
}

export async function manejarChat(request, env) {
  const pedido = await leerPedido(request);
  if (pedido.error) return errorJson('entrada', pedido.error, 400);
  const claves = leerClaves(request);
  const db = env.DB;
  const dia = diaUTC();
  const quien = await quienEs(request, env.SAL, dia);
  const fetchImpl = env.fetchSimulado;

  // 1. La cadena de modelos a probar, en orden.
  let cadena;
  let motivo;
  let intencion = null; // solo en Auto: 'codigo' | 'razonar' | 'charla'
  if (pedido.modelo === 'auto') {
    const estado = await estadoCupo(db, { dia, quien });
    const texto = pedido.mensajes.at(-1).texto;
    intencion = detectarIntencion(texto);
    // Con un plugin activo, lo que no es código va a la cadena de razonar: sigue mejor las instrucciones.
    const porPlugin = pedido.plugins.length > 0 && (intencion === null || intencion === 'charla');
    if (porPlugin) intencion = 'razonar';
    // Sin cupo de la casa no se gasta una consulta de la casa en clasificar.
    if (intencion === null) {
      intencion = estado.mensaje.usados < estado.mensaje.limite ? await clasificarConIA(texto, env, fetchImpl) : 'charla';
    }
    ({ cadena, motivo } = armarCadena({
      intencion, clavesPropias: new Set(claves.keys()), pesadosDisponibles: !sinPesados(estado),
    }));
    if (porPlugin) motivo = 'porque usás un plugin';
  } else {
    const elegido = resolverElegido(pedido.modelo, claves);
    if (elegido.error) return errorJson('entrada', elegido.error, 400);
    if (fichaDe(elegido.paso)?.pesado) {
      const estado = await estadoCupo(db, { dia, quien });
      if (sinPesados(estado)) return errorCupoPesados(estado);
    }
    cadena = [elegido.paso];
    motivo = 'elegido a mano';
  }

  const bloquePlugins = bloqueDePlugins(pedido.plugins);
  const { mensajes, recortado } = recortar(pedido.mensajes, undefined, bloquePlugins.length);
  const sistema = armarSistema(pedido.instrucciones, bloquePlugins);

  // 2. Se prueba la cadena. El mensaje de la casa se consume una sola vez, antes del primer modelo de la casa.
  let mensajeConsumido = false;
  let sinCupoCasa = false;
  let faltoLugarPesado = false;
  let intentos = 0;
  let primeroQueFallo = null;
  const devolverMensaje = async () => {
    if (mensajeConsumido) await devolver(db, { dia, quien, tipo: 'mensaje' });
  };

  for (let i = 0; i < cadena.length; i++) {
    const paso = cadena[i];
    const ficha = fichaDe(paso);
    if (paso.casa && !mensajeConsumido && !sinCupoCasa) {
      if (await consumir(db, { dia, quien, tipo: 'mensaje' })) {
        mensajeConsumido = true;
      } else if (cadena.slice(i + 1).some((p) => !p.casa)) {
        sinCupoCasa = true;
      } else {
        return errorCupoMensajes(await estadoCupo(db, { dia, quien }));
      }
    }
    if (paso.casa && sinCupoCasa) {
      primeroQueFallo ??= paso;
      continue;
    }

    let reservado = false;
    if (ficha?.pesado) {
      if (!(await consumir(db, { dia, quien, tipo: 'pesado' }))) {
        faltoLugarPesado = true;
        primeroQueFallo ??= paso;
        continue;
      }
      if (!(await reservarNeuronas(db, { dia, neuronas: ficha.neuronas }))) {
        await devolver(db, { dia, quien, tipo: 'pesado' });
        faltoLugarPesado = true;
        primeroQueFallo ??= paso;
        continue;
      }
      reservado = true;
    }

    intentos++;
    try {
      const respuesta = await pedir({
        proveedor: paso.proveedor,
        clave: claveDe(paso, claves, env),
        modelo: paso.modelo,
        sistema,
        mensajes,
        maxTokens: MAX_TOKENS,
        signal: request.signal,
        env,
        fetchImpl,
      });
      const motivoFinal = primeroQueFallo ? `${motivo} · ${nombreDe(primeroQueFallo)} no respondió` : motivo;
      const encabezados = {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        'x-quantum-modelo': paso.id,
        'x-quantum-motivo': encodeURIComponent(motivoFinal),
        'x-quantum-casa': paso.casa ? '1' : '0',
      };
      if (intencion) encabezados['x-quantum-intencion'] = intencion;
      if (recortado) encabezados['x-quantum-recortado'] = '1';
      return new Response(respuesta.body, { status: 200, headers: encabezados });
    } catch (e) {
      if (reservado) {
        await devolver(db, { dia, quien, tipo: 'pesado' });
        await devolverNeuronas(db, { dia, neuronas: ficha.neuronas });
      }
      if (!paso.casa && e instanceof ErrorProveedor && (e.estado === 401 || e.estado === 403)) {
        await devolverMensaje();
        const { nombre } = PROVEEDORES[paso.proveedor];
        return errorJson('clave', `Tu clave de ${nombre} no funciona.`, 401, { proveedor: paso.proveedor });
      }
      primeroQueFallo ??= paso;
      // Si la persona cortó el pedido, no se sigue probando.
      if (request.signal?.aborted) break;
    }
  }

  // 3. Nadie respondió: se devuelve lo consumido.
  await devolverMensaje();
  if (intentos === 0 && faltoLugarPesado) return errorCupoPesados(await estadoCupo(db, { dia, quien }));
  return errorJson('proveedor', 'Ningún modelo respondió. Reintentá o probá con otro modelo.', 502);
}
