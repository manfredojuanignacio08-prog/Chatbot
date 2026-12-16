import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerEventos } from '../../public/js/sse.js';

function flujo(trozos) {
  const codificador = new TextEncoder();
  return new ReadableStream({
    start(c) {
      for (const t of trozos) c.enqueue(t instanceof Uint8Array ? t : codificador.encode(t));
      c.close();
    },
  });
}

async function recoger(trozos) {
  const eventos = [];
  for await (const e of leerEventos(flujo(trozos))) eventos.push(e);
  return eventos;
}

const unir = (eventos) => eventos.filter((e) => e.tipo === 'texto').map((e) => e.texto).join('');

test('OpenAI: texto partido entre dos fragmentos de red', async () => {
  const ev = await recoger([
    'data: {"choices":[{"delta":{"content":"Ho',
    'la"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":" mundo"}}]}\n\ndata: [DONE]\n\n',
  ]);
  assert.equal(unir(ev), 'Hola mundo');
  assert.deepEqual(ev.at(-1), { tipo: 'fin' });
});

test('Workers AI: response partido entre fragmentos', async () => {
  const ev = await recoger(['data: {"response":"Ho', 'la"}\n\n', 'data: [DONE]\n\n']);
  assert.equal(unir(ev), 'Hola');
  assert.deepEqual(ev.at(-1), { tipo: 'fin' });
});

test('Workers AI con forma OpenAI también funciona', async () => {
  const ev = await recoger(['data: {"choices":[{"delta":{"content":"Hi"}}]}\n\ndata: [DONE]\n\n']);
  assert.equal(unir(ev), 'Hi');
});

test('Anthropic: content_block_delta y message_stop, ignora líneas event:', async () => {
  const ev = await recoger([
    'event: message_start\ndata: {"type":"message_start"}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Ho',
    'la"}}\n\nevent: message_stop\ndata: {"type":"message_stop"}\n\n',
  ]);
  assert.deepEqual(ev, [{ tipo: 'texto', texto: 'Hola' }, { tipo: 'fin' }]);
});

test('razonamiento de gpt-oss sale aparte', async () => {
  const ev = await recoger([
    'data: {"choices":[{"delta":{"reasoning":"pienso"}}]}\n\n',
    'data: {"choices":[{"delta":{"reasoning_content":"más"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"listo"}}]}\n\ndata: [DONE]\n\n',
  ]);
  assert.deepEqual(ev, [
    { tipo: 'razonamiento', texto: 'pienso' },
    { tipo: 'razonamiento', texto: 'más' },
    { tipo: 'texto', texto: 'listo' },
    { tipo: 'fin' },
  ]);
});

test('JSON roto, comentarios y líneas event: se ignoran', async () => {
  const ev = await recoger([
    ': keep-alive\n\n',
    'data: {roto\n\n',
    'data: {"response":"ok"}\n\n',
    'data: [DONE]\n\n',
  ]);
  assert.deepEqual(ev, [{ tipo: 'texto', texto: 'ok' }, { tipo: 'fin' }]);
});

test('cuerpo que se corta sin [DONE] da fin cortado', async () => {
  const ev = await recoger(['data: {"response":"Hola"}\n\n']);
  assert.deepEqual(ev, [{ tipo: 'texto', texto: 'Hola' }, { tipo: 'fin', cortado: true }]);
});

test('un último evento sin línea en blanco final se procesa', async () => {
  const ev = await recoger(['data: {"response":"fin"}']);
  assert.deepEqual(ev, [{ tipo: 'texto', texto: 'fin' }, { tipo: 'fin', cortado: true }]);
});

test('terminadores \\r\\n y data: sin espacio', async () => {
  const ev = await recoger(['data:{"response":"a"}\r\n\r\ndata: {"response":"b"}\r\n\r\ndata: [DONE]\r\n\r\n']);
  assert.equal(unir(ev), 'ab');
  assert.deepEqual(ev.at(-1), { tipo: 'fin' });
});

test('carácter UTF-8 multibyte partido entre fragmentos', async () => {
  const bytes = new TextEncoder().encode('data: {"response":"ñandú é"}\n\ndata: [DONE]\n\n');
  const corte = bytes.indexOf(0xc3) + 1; // en medio de la "ñ"
  const ev = await recoger([bytes.slice(0, corte), bytes.slice(corte)]);
  assert.equal(unir(ev), 'ñandú é');
});

test('nunca emite texto vacío', async () => {
  const ev = await recoger([
    'data: {"choices":[{"delta":{"content":""}}]}\n\n',
    'data: {"response":""}\n\n',
    'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n',
    'data: [DONE]\n\n',
  ]);
  assert.deepEqual(ev, [{ tipo: 'fin' }]);
});

test('emite un solo fin y descarta lo posterior a [DONE]', async () => {
  const ev = await recoger([
    'data: {"response":"a"}\n\ndata: [DONE]\n\ndata: {"response":"zzz"}\n\ndata: [DONE]\n\n',
  ]);
  assert.deepEqual(ev, [{ tipo: 'texto', texto: 'a' }, { tipo: 'fin' }]);
  const ev2 = await recoger([
    'data: {"type":"message_stop"}\n\ndata: {"response":"zzz"}\n\n',
  ]);
  assert.deepEqual(ev2, [{ tipo: 'fin' }]);
});

test('salir antes del for await libera el lector', async () => {
  let cancelado = false;
  const cuerpo = new ReadableStream({
    pull(c) {
      c.enqueue(new TextEncoder().encode('data: {"response":"x"}\n\n'));
    },
    cancel() {
      cancelado = true;
    },
  });
  for await (const e of leerEventos(cuerpo)) {
    assert.equal(e.texto, 'x');
    break;
  }
  assert.equal(cuerpo.locked, false);
  assert.equal(cancelado, false);
});
