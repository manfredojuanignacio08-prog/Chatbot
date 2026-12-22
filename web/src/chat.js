// POST /api/chat: valida, elige la cadena de modelos, cuida el cupo y devuelve el streaming del proveedor sin tocarlo.
import { armarCadena, detectarIntencion } from './auto.js';
import {
  consumir, devolver, devolverNeuronas, diaUTC, estadoCupo, quienEs, renuevaDe, reservarNeuronas,
} from './cupo.js';
import { leerClaves } from './claves.js';
import { ErrorLectura, leerJson } from './entrada.js';
import { CATALOGO, cloudflarePrimero, conRespaldos, MAX_ENTRADA_GROQ, MAX_RESPUESTA, neuronasPara, PROVEEDORES } from './modelos.js';
import { ErrorProveedor, pedir } from './proveedores.js';
import { errorJson } from './respuestas.js';
import { bloqueDePlugins, revisarPlugins } from './plugins.js';

export const SISTEMA_BASE = 'Sos Quantum, un asistente para tareas de trabajo del día a día: código, ideas, textos y diseño simple. Respondé en español rioplatense, claro y directo, con ejemplos cuando ayuden. Si no sabés algo, decilo. Usá Markdown.';

const MAX_INSTRUCCIONES = 4000;
const MIN_COLA = 500; // menos que eso de un mensaje cortado no ayuda
const MAX_CUERPO = 1024 * 1024; // bytes: lo más grande que manda la app no llega a la mitad
const MAX_MENSAJES = 200;
const MAX_CARACTERES = 48000; // de mensajes, para Cloudflare y las claves propias (Groq: MAX_ENTRADA_GROQ)
const MIN_CARACTERES = 2000; // de mensajes, aunque los plugins casi llenen Groq
const MAX_ID_MODELO = 200;
const ROLES = new Set(['usuario', 'asistente']);
// Claves y nombres de modelos propios: ASCII visible, para que nunca rompan un encabezado.
const ASCII_VISIBLE = /^[\x21-\x7e]+$/;

// Los últimos max caracteres de un texto, sin partir un emoji.
function finalDe(texto, max) {
  if (texto.length <= max) return texto;
  const final = texto.slice(-max);
  return /^[\udc00-\udfff]/.test(final) ? final.slice(1) : final;
}

// Un texto que no muestra nada: espacios, controles y letras invisibles.
const enBlanco = (texto) => /^[\s\p{Cc}\p{Default_Ignorable_Code_Point}\u2800]*$/u.test(texto);

// Varios proveedores exigen que usuario y asistente se turnen, que empiece el usuario y que nada venga vacío.
// Al reintentar o cortar quedan dos preguntas seguidas: se juntan, no se pierde ninguna.
export function unirRoles(mensajes) {
  const unidos = [];
  for (const { rol, texto } of mensajes) {
    if (enBlanco(texto) || (!unidos.length && rol !== 'usuario')) continue;
    const anterior = unidos.at(-1);
    if (anterior?.rol === rol) anterior.texto += `\n\n${texto}`;
    else unidos.push({ rol, texto });
  }
  return unidos;
}

// Saca los mensajes más viejos hasta entrar; el último (del usuario) nunca sale: si solo él no entra, se corta por el principio.
// De un mensaje largo de la persona que no entra queda el final, si hay lugar: suele ser el texto del que se habla.
// reservado: lo que ocupan los plugins, que cuenta dentro del tope. Por ellos salen mensajes viejos, pero
// el último no se corta: solo lo hace el tope entero.
export function recortar(mensajes, maxCaracteres = MAX_CARACTERES, reservado = 0) {
  const largo = (m) => m.texto.length;
  let total = mensajes.reduce((suma, m) => suma + largo(m), 0);
  const lugar = Math.max(0, maxCaracteres - reservado);
  if (total <= lugar) return { mensajes, recortado: false };
  const ultimo = mensajes.length - 1;
  let desde = 0;
  while (desde < ultimo && total > lugar) total -= largo(mensajes[desde++]);
  const libre = lugar - total;
  const afuera = mensajes[desde - 1];
  if (afuera?.rol === 'usuario' && libre >= MIN_COLA) {
    return { mensajes: [{ ...afuera, texto: finalDe(afuera.texto, libre) }, ...mensajes.slice(desde)], recortado: true };
  }
  // Anthropic exige que la conversación empiece por el usuario.
  while (desde < ultimo && mensajes[desde].rol !== 'usuario') desde++;
  const resto = mensajes.slice(desde);
  if (total > maxCaracteres) {
    const solo = resto[0];
    resto[0] = { ...solo, texto: finalDe(solo.texto, maxCaracteres) };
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
    cuerpo = await leerJson(request, MAX_CUERPO);
  } catch (e) {
    if (e instanceof ErrorLectura) return { respuesta: errorJson('tamano', 'Ese pedido es demasiado grande.', 413) };
    return { error: 'El pedido no es JSON válido.' };
  }
  if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) return { error: 'El pedido no es JSON válido.' };
  const { modelo = 'auto', mensajes: todos, instrucciones, plugins } = cuerpo;
  if (typeof modelo !== 'string' || modelo.length > MAX_ID_MODELO) return { error: 'Ese modelo no existe.' };
  if (!Array.isArray(todos) || todos.length === 0) return { error: 'Faltan los mensajes.' };
  // Lo que queda afuera no se revisa: un chat larguísimo no cuesta más que uno de 200 mensajes.
  const mensajes = todos.slice(-MAX_MENSAJES);
  if (!mensajes.every((m) => m && ROLES.has(m.rol) && typeof m.texto === 'string')) {
    return { error: 'Cada mensaje necesita un rol (usuario o asistente) y un texto.' };
  }
  if (mensajes.at(-1).rol !== 'usuario') return { error: 'El último mensaje tiene que ser del usuario.' };
  if (instrucciones != null && (typeof instrucciones !== 'string' || instrucciones.length > MAX_INSTRUCCIONES)) {
    return { error: 'Las instrucciones del proyecto tienen que ser un texto de hasta 4.000 caracteres.' };
  }
  const errorPlugins = revisarPlugins(plugins);
  if (errorPlugins) return { error: errorPlugins };
  // Lo que la persona acaba de pedir, sin lo que no va a llegar a la IA: con esto se decide la intención.
  const ultimo = finalDe(mensajes.at(-1).texto, MAX_CARACTERES);
  if (enBlanco(ultimo)) return { error: 'Escribí un mensaje.' };
  return {
    modelo,
    mensajes: unirRoles(mensajes.map(({ rol, texto }) => ({ rol, texto }))),
    ultimo,
    faltan: todos.length > mensajes.length,
    instrucciones,
    plugins: plugins ?? [],
  };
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

// El final del motivo si hubo que pasar a otra: la primera que no respondió, o el proveedor si es la misma IA.
function motivoDe(motivo, primeroQueFallo, paso) {
  if (!primeroQueFallo) return motivo;
  if (primeroQueFallo.id !== paso.id) return `${motivo} · ${nombreDe(primeroQueFallo)} no respondió`;
  const corto = (id) => PROVEEDORES[id].nombre.replace(' Workers AI', '');
  return `${motivo} · desde ${corto(paso.proveedor)}, porque ${corto(primeroQueFallo.proveedor)} no respondió`;
}

// Con propia, el nombre del proveedor de la clave que probó Auto y falló: la persona tiene una clave, así que
// "agregá tu clave" no alcanza para entender qué pasó.
function errorCupoMensajes({ estado, dia, propia }) {
  const mensaje = propia
    ? `Tu clave de ${propia} no respondió y se terminó tu cupo gratis de hoy.`
    : 'Se terminó tu cupo gratis de hoy. Agregá tu clave para seguir.';
  const extra = { limite: estado.mensaje.limite, usados: estado.mensaje.usados, renueva: renuevaDe(dia) };
  if (propia) extra.propiaFallo = true;
  return errorJson('cupo', mensaje, 429, extra);
}

const errorIntentos = (dia) => errorJson('intentos', 'Llegaste al tope de pedidos a las IAs gratis por hoy.', 429, { renueva: renuevaDe(dia) });

// El freno para apagar las IAs gratis sin publicar de nuevo (README): IAS_GRATIS = apagadas.
const gratisApagadas = (env) => String(env.IAS_GRATIS ?? '').trim().toLowerCase() === 'apagadas';
const errorApagadas = () => errorJson('apagadas', 'Las IAs gratis están apagadas por un rato. Con una clave propia podés seguir.', 503);

// Hasta 10 pedidos por minuto por persona (ratelimits en wrangler.jsonc). Es aproximado y puede faltar: si no
// contesta bien, el pedido sigue y quedan los topes del día.
async function vaMuyRapido(env, quien) {
  try {
    return (await env.RITMO.limit({ key: quien })).success === false;
  } catch {
    return false;
  }
}

// Segundos a minutos, para arriba y sin falsa precisión: 1 a 10, de a 5 hasta la hora y de a 60 después.
function redondearEspera(segundos) {
  const minutos = Math.ceil(segundos / 60);
  const paso = minutos <= 10 ? 1 : minutos <= 60 ? 5 : 60;
  return Math.ceil(minutos / paso) * paso;
}

// Las IAs de la casa que se probaron no tienen lugar: su capacidad gratis es una sola para todas las personas,
// o esta persona ya usó su parte del día en Cloudflare ('persona').
// fallas: { limite, espera } de cada una (ErrorProveedor). Devuelve null si no fue por eso.
function errorCapacidad({ fallas, dia, elegido, propiaFallo }) {
  const llenas = fallas.filter((f) => ['dia', 'momento', 'persona'].includes(f.limite));
  if (!llenas.length || fallas.some((f) => f.limite === null)) return null;
  const hoy = llenas.every((f) => f.limite !== 'momento');
  const tuParte = llenas.some((f) => f.limite === 'persona');
  const extra = { hoy };
  // Lo de hoy es solo de Workers AI, que se renueva a la medianoche UTC. Si a alguna le falta lugar por el
  // momento, no es "por hoy": va la espera más corta que haya dicho Groq, redondeada.
  const esperas = llenas.map((f) => f.espera).filter(Boolean);
  if (hoy) extra.renueva = renuevaDe(dia);
  else if (esperas.length) extra.esperaMin = redondearEspera(Math.min(...esperas));
  if (tuParte) extra.tuParte = true;
  if (elegido) extra.modelo = elegido;
  if (propiaFallo) extra.propiaFallo = true;
  const mensaje = tuParte
    ? 'Ya usaste tu parte de hoy de las IAs gratis que funcionan en Cloudflare.'
    : 'Las IAs gratis no tienen lugar: su capacidad es una sola para todas las personas.';
  return errorJson('capacidad', mensaje, 503, extra);
}

// La IA elegida a mano ya no está gratis (la retiraron o pide un plan pago), tampoco en su respaldo.
function errorRetirada({ fallas, elegido }) {
  if (!elegido || !fallas.length || fallas.some((f) => f.limite !== 'retirada')) return null;
  return errorJson('retirada', 'Esa IA ya no está disponible gratis. Probá con otra.', 410, { modelo: elegido });
}

// El motivo es uno de la lista de proveedores.js; lo que contestó el proveedor no se cuenta.
const MOTIVOS_PROPIA = {
  sinCredito: (n) => `Tu cuenta de ${n} no tiene crédito.`,
  limite: (n) => `Tu clave de ${n} llegó a su límite por ahora.`,
  modeloNoDisponible: (n) => `Tu clave de ${n} no puede usar ese modelo.`,
  otro: (n) => `${n} no pudo responder con tu clave.`,
};
function errorPropia(proveedor, motivo) {
  return errorJson('propia', MOTIVOS_PROPIA[motivo](PROVEEDORES[proveedor].nombre), 502, { proveedor, motivo });
}

const topeDe = (paso) => (paso.casa ? MAX_RESPUESTA.casa : PROVEEDORES[paso.proveedor].maxRespuesta ?? MAX_RESPUESTA.propia);

function claveDe(paso, claves, env) {
  if (!paso.casa) return claves.get(paso.proveedor);
  const { secreto } = PROVEEDORES[paso.proveedor];
  return secreto ? env[secreto] : undefined;
}

// El Worker se entera de que la persona se fue por request.signal, que necesita enable_request_signal en
// wrangler.jsonc (con compatibility_date desde 2026-11-17 viene solo).
// Todo el pedido queda en waitUntil: si la persona se va (Detener), Cloudflare cortaría el Worker ahí mismo,
// con el mensaje y las neuronas ya descontados. Así se corta la IA y la devolución termina.
export function manejarChat(request, env, ctx) {
  const trabajo = responder(request, env);
  ctx?.waitUntil?.(trabajo.catch(() => {}));
  return trabajo;
}

// Devolver no puede cortar el pedido: se intenta dos veces y se sigue.
async function devolverSeguro(devolucion) {
  for (let i = 0; i < 2; i++) {
    try {
      return await devolucion();
    } catch { /* la base falló: se prueba una vez más */ }
  }
  return undefined;
}

async function responder(request, env) {
  // Una señal propia: workerd no pasa la del pedido entrante a los fetch que hace el Worker.
  const control = new AbortController();
  const { signal } = control;
  if (request.signal?.aborted) control.abort();
  request.signal?.addEventListener('abort', () => control.abort(), { once: true });
  const db = env.DB;
  const dia = diaUTC();
  const quien = await quienEs(request, env.SAL, dia);
  if (await vaMuyRapido(env, quien)) return errorJson('ritmo', 'Vas muy rápido. Esperá un minuto y seguí.', 429);
  const pedido = await leerPedido(request);
  if (pedido.respuesta) return pedido.respuesta;
  if (pedido.error) return errorJson('entrada', pedido.error, 400);
  const claves = leerClaves(request);
  const fetchImpl = env.fetchSimulado;

  // 1. La cadena de modelos a probar, en orden.
  let cadena;
  let motivo;
  let intencion = null; // solo en Auto: 'codigo' | 'razonar' | 'charla'
  if (pedido.modelo === 'auto') {
    intencion = detectarIntencion(pedido.ultimo);
    // Con un plugin activo, lo que no es código va a la cadena de razonar: sigue mejor las instrucciones.
    const porPlugin = pedido.plugins.length > 0 && intencion === 'charla';
    if (porPlugin) intencion = 'razonar';
    ({ cadena, motivo } = armarCadena({ intencion, clavesPropias: new Set(claves.keys()) }));
    if (porPlugin) motivo = 'porque usás un plugin';
  } else {
    const elegido = resolverElegido(pedido.modelo, claves);
    if (elegido.error) return errorJson('entrada', elegido.error, 400);
    cadena = [elegido.paso];
    motivo = 'elegido a mano';
  }
  cadena = conRespaldos(cadena);

  // Lo que recibe cada IA: casi todas, el chat entero hasta MAX_CARACTERES; las de Groq, lo que entra ahí.
  const bloquePlugins = bloqueDePlugins(pedido.plugins);
  const sistema = armarSistema(pedido.instrucciones, bloquePlugins);
  const entero = recortar(pedido.mensajes, undefined, bloquePlugins.length);
  const caracteres = entero.mensajes.reduce((n, m) => n + m.texto.length, sistema.length);
  const lugarEnGroq = MAX_ENTRADA_GROQ - sistema.length;
  const paraGroq = () => recortar(pedido.mensajes, Math.max(lugarEnGroq, MIN_CARACTERES));
  if (pedido.ultimo.length > lugarEnGroq) {
    cadena = cloudflarePrimero(cadena, caracteres);
    if (pedido.modelo === 'auto' && cadena[0].casa && pedido.ultimo.length > lugarEnGroq + bloquePlugins.length) motivo = 'porque tu mensaje es muy largo';
  }

  // 2. Se prueba la cadena: la clave propia, si va, siempre es la primera. El mensaje y el intento de la casa se
  // consumen una sola vez, el mensaje antes de reservar y el intento justo antes de llamar a la primera.
  let mensajeConsumido = false;
  let intentoConsumido = false;
  let primeroQueFallo = null;
  let propiaFallo = null; // el proveedor de la clave propia que probó Auto y falló
  const fallas = []; // de las IAs de la casa que se probaron: { limite, espera }
  const devolverMensaje = async () => {
    if (mensajeConsumido) await devolverSeguro(() => devolver(db, { dia, quien, tipo: 'mensaje' }));
  };

  for (let i = 0; i < cadena.length; i++) {
    if (signal.aborted) break; // la persona se fue: ni se reserva ni se llama a nadie más
    const paso = cadena[i];
    if (paso.casa && !mensajeConsumido) {
      if (gratisApagadas(env)) return errorApagadas();
      mensajeConsumido = await consumir(db, { dia, quien, tipo: 'mensaje' });
      if (!mensajeConsumido) {
        const propia = propiaFallo && PROVEEDORES[propiaFallo].nombre;
        return errorCupoMensajes({ estado: await estadoCupo(db, { dia, quien }), dia, propia });
      }
    }

    // Las neuronas tienen dos topes: el de todas las personas (Cloudflare está lleno por hoy) y la parte de esta.
    const neuronas = paso.casa ? neuronasPara(paso.precio ?? fichaDe(paso)?.precio, caracteres) : 0;
    if (neuronas) {
      const reserva = await reservarNeuronas(db, { dia, quien, neuronas }).catch(() => null);
      if (reserva !== 'ok') {
        primeroQueFallo ??= paso;
        fallas.push({ limite: { persona: 'persona', todas: 'dia' }[reserva] ?? null });
        continue;
      }
    }
    const devolverReserva = async () => {
      if (neuronas) await devolverSeguro(() => devolverNeuronas(db, { dia, quien, neuronas }));
    };

    if (paso.casa && !intentoConsumido) {
      intentoConsumido = await consumir(db, { dia, quien, tipo: 'intento' }).catch(() => null);
      if (!intentoConsumido) {
        await devolverReserva();
        await devolverMensaje();
        if (intentoConsumido === null) throw new Error('la base no anotó el intento');
        return errorIntentos(dia);
      }
    }
    if (signal.aborted) { // se fue mientras se anotaba: todavía no se llamó a nadie
      await devolverReserva();
      break;
    }

    try {
      const mandar = ({ mensajes }, maxTokens) => pedir({
        proveedor: paso.proveedor, clave: claveDe(paso, claves, env), modelo: paso.modelo, sistema, mensajes, maxTokens, signal, env, fetchImpl,
      });
      let envio = paso.proveedor === 'groq' ? paraGroq() : entero;
      let respuesta;
      try {
        respuesta = await mandar(envio, topeDe(paso));
      } catch (e) {
        // Una clave gratis de Groq tiene los mismos topes que la de la casa.
        if (paso.proveedor !== 'groq-propia' || e.estado !== 413 || signal.aborted) throw e;
        envio = paraGroq();
        respuesta = await mandar(envio, MAX_RESPUESTA.casa);
      }
      if (signal.aborted) { // contestó justo cuando la persona se iba: no lo va a ver
        await respuesta.body?.cancel().catch(() => {});
        throw new Error('cortado');
      }
      const encabezados = {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        'x-quantum-modelo': paso.id,
        'x-quantum-motivo': encodeURIComponent(motivoDe(motivo, primeroQueFallo, paso)),
        'x-quantum-casa': paso.casa ? '1' : '0',
      };
      if (paso.casa) encabezados['x-quantum-proveedor'] = paso.proveedor; // dónde anduvo: puede ser el respaldo
      if (intencion) encabezados['x-quantum-intencion'] = intencion;
      if (propiaFallo) encabezados['x-quantum-propia-fallo'] = propiaFallo;
      if (envio.recortado || pedido.faltan) encabezados['x-quantum-recortado'] = '1';
      return new Response(respuesta.body, { status: 200, headers: encabezados });
    } catch (e) {
      // Si la persona se va con Cloudflare ya trabajando, lo que gastó no vuelve: si no, mandar y Detener chats largos
      // se llevaría la capacidad de todas. Un rechazo con código (lleno, retirada, plan pago) no gastó nada.
      const yaTrabajaba = signal.aborted && !(e instanceof ErrorProveedor && e.limite);
      if (!yaTrabajaba) await devolverReserva();
      const motivoPropia = !paso.casa && ((e instanceof ErrorProveedor && e.motivo) || 'otro');
      if (motivoPropia === 'clave') {
        const { nombre } = PROVEEDORES[paso.proveedor];
        return errorJson('clave', `Tu clave de ${nombre} no funciona.`, 401, { proveedor: paso.proveedor });
      }
      if (motivoPropia && pedido.modelo !== 'auto') return errorPropia(paso.proveedor, motivoPropia);
      primeroQueFallo ??= paso;
      if (paso.casa) fallas.push(e instanceof ErrorProveedor ? { limite: e.limite, espera: e.espera } : { limite: null });
      else propiaFallo = paso.proveedor;
    }
  }

  // 3. Nadie respondió: se devuelve lo consumido.
  await devolverMensaje();
  const elegido = pedido.modelo === 'auto' ? null : pedido.modelo;
  const error = errorCapacidad({ fallas, dia, elegido, propiaFallo }) ?? errorRetirada({ fallas, elegido });
  if (error) return error;
  return errorJson('proveedor', 'Ningún modelo respondió. Reintentá o probá con otro modelo.', 502);
}
