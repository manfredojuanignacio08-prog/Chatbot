import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectarIntencion, armarCadena } from '../../src/auto.js';
import { APARTADOS, REVISADOS } from '../ayudas/mensajes.mjs';
import { CATALOGO } from '../../src/modelos.js';

const ids = (r) => r.cadena.map((c) => c.id);
const sinClaves = new Set();

test('detecta código por palabras, acentuadas o no', () => {
  for (const t of ['tengo un error', 'Un BUG raro', 'escribí una función', 'escribi una funcion', 'mi código', 'mi codigo',
    'algo en Python', 'html y css', 'una consulta sql', '```x```', 'def hola():', 'const a = 1', 'SELECT * from t', '<div>']) {
    assert.equal(detectarIntencion(t), 'codigo', t);
  }
});

test('detecta razonar, acentuadas o no', () => {
  for (const t of ['analizá esto', 'analiza esto', 'compará A y B', 'compara A y B', 'paso a paso', 'armame un plan',
    'una estrategia', 'por qué pasa', 'POR QUE pasa']) {
    assert.equal(detectarIntencion(t), 'razonar', t);
  }
});

test('los mensajes cortos de todos los días van a la lista que les toca', () => {
  assert.equal(REVISADOS.length, 40);
  for (const [intencion, texto] of REVISADOS) assert.equal(detectarIntencion(texto), intencion, texto);
});

test('con mensajes que no se usaron para ajustar las reglas acierta al menos 85 de cada 100, y reparte entre las tres', () => {
  const casos = Object.entries(APARTADOS).flatMap(([intencion, textos]) => textos.map((texto) => [intencion, detectarIntencion(texto)]));
  const bien = casos.filter(([esperada, dio]) => esperada === dio).length;
  assert.ok(casos.length >= 70 && bien / casos.length >= 0.85, `${bien} de ${casos.length}`);
  for (const intencion of Object.keys(APARTADOS)) assert.ok(casos.filter(([, dio]) => dio === intencion).length >= casos.length / 5, intencion);
});

test('las palabras de todos los días no son código aunque se usen al programar', () => {
  for (const t of ['me perdí la función de las 20', 'pasame el código postal de Rosario', 'me tocó un código de descuento', 'qué script usan los vendedores', 'me compré una consola nueva',
    'me atendió un bot, qué bronca', 'vi un programa buenísimo anoche', 'una página para ver películas gratis?', 'una lista: pan;\nvino;\nqueso']) assert.notEqual(detectarIntencion(t), 'codigo', t);
  for (const t of ['un plan de celular barato', 'qué plan tenés para el finde?', 'armemos un plan para el sábado']) assert.equal(detectarIntencion(t), 'charla', t);
});

test('"error" solo no alcanza para ser código: hace falta otra señal técnica', () => {
  for (const t of [
    'cometí un error con mi novia', 'fue un error mudarme tan lejos, extraño a mis amigos', 'Error mío, perdón, era el martes', 'me da miedo cometer un error en la entrevista',
    'el error más grande de mi vida', 'tuve un error con la fecha del turno', 'corregime los errores de ortografía',
  ]) assert.notEqual(detectarIntencion(t), 'codigo', t);
  for (const t of [
    'me tira un error', 'me da error', 'me dio un error raro', 'me sale este error', 'me aparece un error', 'tengo un error', 'analizá este error', 'solucioname este error',
    'TypeError: x is not a function', 'NullPointerException en la línea 12', 'error 404', 'error de sintaxis', 'hay un error al compilar', 'un error en la consola',
    'error al instalar Windows', 'no entiendo el error del servidor', 'un error en python', 'un error en mi código',
  ]) assert.equal(detectarIntencion(t), 'codigo', t);
});

test('código gana sobre razonar', () => {
  assert.equal(detectarIntencion('analizá este error'), 'codigo');
});

test('texto largo (>1200) es razonar; corto es charla; siempre decide algo', () => {
  assert.equal(detectarIntencion('a'.repeat(1300)), 'razonar');
  assert.equal(detectarIntencion('hola, qué tal'), 'charla');
  assert.equal(detectarIntencion('hola '.repeat(50)), 'charla');
  for (const raro of [undefined, null, '', 7]) assert.equal(detectarIntencion(raro), 'charla');
  for (let n = 0; n < 1400; n += 7) assert.ok(['charla', 'razonar'].includes(detectarIntencion('a '.repeat(n / 2))));
});

// Mensajes de 200 a 1.200 letras, como los escribe la gente. Con una palabra de las reglas de siempre
// (código, plan, compará...) ya estaba resuelto: acá van los que no la tienen.
const MEDIOS = {
  charla: [
    'Hola! recién llego a casa después de un día larguísimo en el trabajo, encima llovió todo el viaje y me olvidé el paraguas en la oficina. Tenía ganas de charlar un rato con alguien, contame algo lindo o divertido para levantar el ánimo.',
    'Hoy cumple años mi abuela, cumple ochenta y cinco, y vamos a comer todos juntos el domingo en lo de mi tía. Somos como veinte entre primos y sobrinos. Estoy muy contenta porque hace mucho que no nos juntábamos todos, desde antes de la mudanza.',
    'Escribime un saludo de cumpleaños para mi compañera de trabajo Laura, que es muy divertida y le encantan los gatos y el mate. Que sea cortito, cariñoso y con algún chiste, porque lo vamos a poner en una tarjeta que firmamos todos los de la oficina.',
    'Necesito un mensaje para el grupo del edificio avisando que mañana a la mañana cortan el agua de nueve a doce porque vienen a limpiar los tanques. Que sea amable pero claro, y que les recuerde a todos que junten un poco de agua desde temprano.',
    'Me gusta mucho la música de los ochenta, sobre todo el rock nacional: Soda, Virus, Los Abuelos de la Nada. Recomendame diez canciones parecidas que no sean las que pasan siempre en la radio, así armo una lista para escuchar en el auto el fin de semana.',
    'Mi perro se llama Rocco, es un mestizo color té con leche que adoptamos hace dos semanas. Todavía es medio tímido pero ya duerme en el sillón y le roba las medias a todo el mundo. Decime nombres para una perrita que vamos a adoptar pronto, que peguen con Rocco.',
    'Traducime al inglés este mensaje para el dueño del departamento que alquilamos: hola, llegamos bien, la casa es hermosa, solo queríamos avisar que la luz del baño no prende y que no encontramos las toallas. Muchas gracias por todo, saludos de la familia.',
    'Contame un cuento corto para mi hija de cinco años antes de dormir. Que haya un dragón chiquito que le tiene miedo a la oscuridad, una luciérnaga que lo ayuda y un final tranquilo, sin nada que asuste. Se llama Olivia, si podés poné su nombre en el cuento.',
    'Qué lindo día hace hoy, por fin salió el sol después de una semana entera de lluvia. Saqué la reposera al balcón, me hice unos mates y me puse a leer. A la tarde capaz salgo a caminar por el parque con mi hermana y después tomamos un helado en la plaza.',
    'Gracias por la ayuda de ayer, al final la torta salió buenísima y todos repitieron. La próxima le pongo un poco menos de azúcar, como dijiste, y pruebo con ralladura de naranja en vez de limón. Mi suegra me pidió la receta y todo, imaginate lo contenta que quedé.',
    'Quiero ponerle un nombre a mi emprendimiento de velas artesanales. Las hago a mano con cera de soja y perfumes suaves, tipo lavanda o vainilla, y las vendo en ferias. Tirame quince nombres cortos en español, que suenen cálidos y que sean fáciles de recordar.',
  ],
  razonar: [
    'Tengo 34 años, trabajo hace diez en la misma empresa y me ofrecieron un puesto en otra, con un sueldo 20% más alto pero sin obra social y a una hora de viaje. Tengo un nene chiquito y mi pareja trabaja desde casa. No sé si aceptar o quedarme donde estoy. ¿Qué me conviene?',
    'Estoy por mudarme y encontré dos departamentos. Uno queda cerca del trabajo pero es chico y no tiene balcón; el otro es más grande y luminoso, aunque tendría que viajar cincuenta minutos todos los días. Los dos cuestan casi lo mismo. ¿Con cuál te quedarías y qué mirarías antes de firmar?',
    'Explicame cómo funciona la inflación y qué relación tiene con el dólar y con la tasa de interés. Estudié administración hace muchos años y me acuerdo poco, así que arrancá de lo básico y después andá a algo más profundo, con ejemplos de la vida diaria.',
    'Tengo que rendir historia argentina en tres semanas y me entran siete unidades. Trabajo a la mañana y me quedan libres las tardes, menos los jueves. Organizame los días para llegar bien, dejando los últimos cuatro para repasar todo y hacer exámenes viejos.',
    'Resumime este texto en cinco puntos: "La fotosíntesis es el proceso por el cual las plantas transforman la luz del sol en energía química. Ocurre en los cloroplastos, usa agua y dióxido de carbono, y libera oxígeno. Tiene una fase luminosa y otra oscura, llamada ciclo de Calvin."',
    'Leé este mail y decime si suena agresivo:\n\nHola Martín:\nTe escribo por tercera vez por la factura de octubre.\nTodavía no recibí respuesta.\nNecesito que me confirmes hoy la fecha de pago.\nSi no, voy a tener que frenar el trabajo.\nSaludos,\nCarla',
    'Un tanque de 1.200 litros se llena con una canilla que tira 15 litros por minuto, y a la vez pierde 3 litros por minuto por una rajadura. Si arranca vacío a las 8 de la mañana, a qué hora se llena y cuánta agua se perdió hasta ese momento. Mostrame las cuentas, por favor.',
    'Mi hijo tiene nueve años y desde que empezó las clases no quiere ir a la escuela. Se queja de la panza a la mañana, pero los fines de semana está perfecto. La maestra dice que lo ve bien. ¿Puede ser que algo le esté pasando con los compañeros? ¿Cómo lo hablo sin presionarlo?',
    'Quiero poner una cafetería chica en un barrio de oficinas. Tengo ahorrado para seis meses de alquiler y para una máquina usada. Decime qué costos no estoy viendo, qué riesgos tiene abrir en esa zona y cuántos cafés tendría que vender por día para no perder plata.',
    'Mis ventajas para el puesto son la experiencia y los idiomas, y mis desventajas, que nunca lideré un equipo y que hace dos años que no trabajo en el rubro. La entrevista es el martes. Preparame las preguntas más difíciles que me podrían hacer y cómo responder cada una con honestidad.',
    'Revisá la ortografía y el tono de este párrafo de mi monografía, y proponeme una versión más clara: Los jóvenes de hoy en día usan mucho las redes sociales y esto a generado cambios en la forma en que se comunican, lo cual trae consecuencias tanto buenas como malas para la sociedad actual.',
    'Vamos a viajar cuatro días a Mendoza en familia, con dos chicos y mi mamá, que camina poco. Queremos ver una bodega, algo de montaña y tener una tarde libre. Armanos un itinerario por día con horarios razonables, y calculá más o menos cuánto se nos iría en comidas y entradas.',
    'Me propusieron ser garante del alquiler de un amigo. Lo quiero mucho, pero ya tuvo atrasos con otras deudas y yo tengo mi casa como único bien. Quiero entender a qué me expongo legalmente, qué pasa si deja de pagar y qué alternativas le puedo ofrecer para ayudarlo sin arriesgar todo.',
    `Te cuento toda la situación con mi hermano porque necesito otra mirada. ${'Compartimos el local que nos dejó mi papá, él atiende a la mañana y yo a la tarde, y desde hace unos meses siento que hago mucho más que él. '.repeat(4)}Ya lo hablamos una vez y terminó mal. No quiero pelearme, pero tampoco seguir así.`,
  ],
  codigo: [
    'Estoy haciendo una página para mi negocio y cuando la abro en el celular el menú queda tapado por la foto de arriba. Uso HTML y CSS nomás, nada raro. Probé con z-index y no cambió nada. En la compu se ve perfecto, el problema es solamente en pantallas chicas.',
    'Tengo una planilla de ventas y quiero un script que lea todas las filas, sume los montos por vendedor y me mande un resumen por mail cada lunes. Nunca programé, así que explicame dónde lo pego, cómo lo pruebo y qué tengo que cambiar si agrego una columna nueva.',
    'Estoy aprendiendo a programar y me trabé con este ejercicio: hay que recorrer una lista de números y devolver solo los pares ordenados de mayor a menor. Escribí esto y no anda:\n\ndef pares(xs):\n    return [x for x in xs if x % 2]\n\nEl resultado me da los impares.',
    'La consulta me tarda como veinte segundos: SELECT * FROM pedidos JOIN clientes ON pedidos.cliente = clientes.id WHERE clientes.ciudad = "Rosario" ORDER BY pedidos.fecha. La tabla de pedidos tiene dos millones de filas y no le puse ningún índice. Cómo la acelero sin romper lo que ya anda.',
    'Me pasaron una app hecha en JavaScript por otra persona y no entiendo cómo está armada. Hay un archivo de casi mil líneas que hace todo. Quiero separarlo en partes sin romper nada, porque la usan los clientes todos los días. Por dónde empezarías y cómo me aseguro de no meter la pata.',
  ],
};

test('los mensajes de largo medio se deciden solo con reglas, como lo haría una persona', () => {
  assert.ok(Object.values(MEDIOS).flat().length >= 30);
  const fallas = [];
  for (const [intencion, textos] of Object.entries(MEDIOS)) {
    for (const texto of textos) {
      assert.ok(texto.length >= 200 && texto.length <= 1200, `${texto.length}: ${texto.slice(0, 40)}`);
      const dio = detectarIntencion(texto);
      if (dio !== intencion) fallas.push(`${dio}, no ${intencion}: ${texto.slice(0, 70)}`);
    }
  }
  assert.deepEqual(fallas, []);
});

test('cadena de charla', () => {
  const r = armarCadena({ intencion: 'charla', clavesPropias: sinClaves });
  assert.deepEqual(ids(r), ['groq:openai/gpt-oss-20b', 'cloudflare:@cf/google/gemma-4-26b-a4b-it', 'cloudflare:@cf/zai-org/glm-4.7-flash']);
  assert.equal(r.motivo, 'para responder rápido');
  assert.deepEqual(r.cadena[0], { id: 'groq:openai/gpt-oss-20b', proveedor: 'groq', modelo: 'openai/gpt-oss-20b', casa: true });
});

test('cadena de razonar', () => {
  const r = armarCadena({ intencion: 'razonar', clavesPropias: sinClaves });
  assert.deepEqual(ids(r), ['groq:openai/gpt-oss-120b', 'groq:qwen/qwen3.8-27b', 'cloudflare:@cf/zai-org/glm-4.7-flash']);
  assert.equal(r.motivo, 'porque pide pensar más');
});

test('cadena de código sin claves propias', () => {
  const r = armarCadena({ intencion: 'codigo', clavesPropias: sinClaves });
  assert.deepEqual(ids(r), ['groq:qwen/qwen3.8-27b', 'groq:openai/gpt-oss-120b', 'cloudflare:@cf/zai-org/glm-4.7-flash']);
  assert.equal(r.motivo, 'porque es código');
});

test('con clave propia de deepseek, código empieza por deepseek', () => {
  const r = armarCadena({ intencion: 'codigo', clavesPropias: new Set(['deepseek']) });
  assert.deepEqual(r.cadena[0], { id: 'deepseek:deepseek-flash', proveedor: 'deepseek', modelo: 'deepseek-flash', casa: false });
  assert.equal(r.cadena.length, 4);
});

test('respeta el orden de prioridad de proveedores propios', () => {
  const r = armarCadena({ intencion: 'codigo', clavesPropias: new Set(['nvidia', 'openai']) });
  assert.equal(r.cadena[0].proveedor, 'openai');
});

test('ninguna cadena tiene un id fuera del catálogo', () => {
  const casa = new Set(CATALOGO.map((m) => m.id));
  for (const intencion of ['codigo', 'razonar', 'charla']) {
    for (const id of ids(armarCadena({ intencion, clavesPropias: sinClaves }))) assert.ok(casa.has(id), id);
  }
});

test('los patrones de código respetan límites de palabra', () => {
  assert.notEqual(detectarIntencion('first class seats'), 'codigo');
  assert.notEqual(detectarIntencion('please select one'), 'codigo');
  assert.equal(detectarIntencion('hola, ¿cómo andás?'), 'charla');
  assert.equal(detectarIntencion('def hola():'), 'codigo');
});
