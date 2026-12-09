# Quantum 2, etapa 1 (Base): plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publicar en Cloudflare la base de Quantum 2: chat con respuesta en vivo, modo Auto y selector de modelos (Groq, Gemini y Workers AI), historial y proyectos en el navegador, claves propias, cupo diario y las páginas de Términos, Privacidad y Cómo funciona, con la identidad visual aprobada por Juan.

**Architecture:** Un solo Cloudflare Worker en `web/`: sirve los archivos estáticos de `web/public/` y atiende `/api/*`. El Worker elige el modelo, controla el cupo en D1 y **reenvía sin transformar** el streaming del proveedor; el navegador interpreta los tres formatos de streaming y guarda todo en IndexedDB.

**Tech Stack:** Cloudflare Workers (static assets, Workers AI binding, D1), JavaScript con módulos sin compilación, HTML y CSS. Librerías del navegador copiadas en el repo: marked 15.0.12, DOMPurify 3.2.6, highlight.js 11.11.1. Pruebas: `node --test` (Node 22, con `node:sqlite` para simular D1) y Playwright (ya instalado en el entorno, no es dependencia del proyecto). `wrangler` 4 solo para desarrollo y publicación.

**Spec:** `docs/superpowers/specs/2026-12-09-quantum-web-design.md`

Esta es la primera de cinco etapas (sección 8 del diseño). Las etapas 2 a 5 (archivos y voz, herramientas, compartir y funciones nuevas, cierre) tienen su propio plan, que se escribe al terminar esta, con lo aprendido de las APIs reales.

## Global Constraints

- Todo el código nuevo va en `web/` del repo `manfredojuanignacio08-prog/Chatbot`. `main.py`, `requirements.txt` y `.streamlit/` de la raíz no se tocan.
- Sin dependencias de npm en producción. `web/package.json` solo tiene `wrangler` en `devDependencies`. Nada se carga desde un CDN en tiempo de ejecución: librerías y fuentes van copiadas en `web/public/`.
- `web/package.json` tiene `"type": "module"`. Código del Worker en `web/src/`, del navegador en `web/public/js/`.
- Textos de la interfaz en español rioplatense (voseo). Nombres de funciones y archivos en español, como en el resto de los proyectos de Juan.
- Claves de la casa solo como secretos del Worker: `GROQ_API_KEY`, `GEMINI_API_KEY`, `SAL`. Workers AI por binding `AI`; D1 por binding `DB`.
- Las claves propias viven solo en `localStorage` del navegador y viajan en el encabezado `x-quantum-claves`. El Worker nunca las escribe en registros, en D1 ni en respuestas. Nada de `console.log` de encabezados ni de cuerpos.
- El Worker no parsea el streaming token por token (límite de 10 ms de CPU del plan gratis): devuelve `response.body` del proveedor tal cual.
- Cupo de la casa por persona y por día (UTC): 40 mensajes, de los cuales como mucho 5 "pesados". Presupuesto global diario de Workers AI: 9.000 neuronas (de las 10.000 gratis). Con clave propia no se cuenta cupo de la casa.
- Respuestas con claves de la casa: `max_tokens` 2048; entrada recortada a 48.000 caracteres.
- Primero celular, modo claro y oscuro, accesible con teclado y lector de pantalla, movimiento que respeta "reducir movimiento".
- Cada commit termina con estas dos líneas:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_01QiY8ZZNAM9gwPKiqSkCaaj`
- Los IDs exactos de modelos y las direcciones de las APIs se verifican contra la documentación oficial de cada proveedor al escribir el catálogo (Tarea 3). Si uno no existe, se saca; no se inventa.

## Review Focus

1. **Un proveedor falla antes de empezar a responder** (429, 5xx, caído): en Auto, se pasa al siguiente modelo y el chip lo dice; con modelo elegido a mano, se ve un error claro con "Reintentar" y "Probar con otro", nunca una burbuja vacía que queda "escribiendo". Pruebas en Tareas 7 y 12.
2. **Una clave propia no sirve** (401/403): mensaje "Tu clave de <Proveedor> no funciona" con acceso a "Tus claves"; no se gasta cupo de la casa y no se cae en silencio a un modelo de la casa. Pruebas en Tareas 7 y 14.
3. **La IA devuelve HTML o `<script>`**: se muestra como texto, nunca se ejecuta. Prueba en Tarea 11.
4. **Conversación muy larga**: se recortan los mensajes más viejos del pedido (no del historial guardado) y se avisa con una línea; no falla. Pruebas en Tareas 7 y 12.
5. **Navegador sin IndexedDB** (modo privado o almacenamiento lleno): la app funciona en memoria y avisa "Esta conversación no se va a guardar". Prueba en Tarea 10.

---

## Estructura de archivos

```
web/
  package.json              scripts y devDependency wrangler
  wrangler.jsonc            Worker "quantum": assets, AI, D1, sin observability
  schema.sql                tablas de cupo y presupuesto
  README.md                 cómo probar, publicar y configurar Cloudflare
  DISENO.md                 identidad visual aprobada (sale de la Tarea 1)
  src/
    index.js                enrutador: /api/* y archivos estáticos
    respuestas.js           json(), errorJson()
    modelos.js              PROVEEDORES y CATALOGO (única fuente de modelos)
    cupo.js                 cupo por persona y presupuesto global en D1
    proveedores.js          pedirOpenAICompat, pedirAnthropic, pedirWorkersAI
    auto.js                 detectarIntencion, clasificarConIA, armarCadena
    chat.js                 POST /api/chat
    extras.js               GET /api/cupo y GET /api/modelos-propios
  public/
    index.html              la app
    como-funciona/index.html, terminos/index.html, privacidad/index.html
    _headers                CSP y encabezados de seguridad
    css/tokens.css          tokens de la Tarea 1
    css/app.css, css/paginas.css
    fuentes/                woff2 autoalojadas + licencias
    vendor/                 marked, purify, highlight + VERSIONES.md
    js/sse.js               leerEventos(): interpreta los 3 formatos
    js/almacen.js           IndexedDB con respaldo en memoria
    js/markdown.js          renderizarMarkdown(): seguro
    js/claves.js            claves propias en localStorage
    js/api.js               llamadas a /api
    js/chat.js              enviar, detener, reintentar, chip
    js/barra.js             proyectos y chats
    js/dialogos.js          selector de modelo, Tus claves, proyecto, cupo
    js/app.js               arranque y rutas (#/chat/<id>)
  test/
    ayudas/d1.mjs           D1 falsa sobre node:sqlite
    ayudas/entorno.mjs      env falso: DB, AI, secretos, fetch simulado
    worker/*.test.mjs       node --test
    cliente/*.test.mjs      node --test (sse.js)
    ui/servidor.cjs         servidor estático de public/
    ui/*.test.cjs           Playwright, con /api simulado por page.route
```

---

### Task 1: Dirección de arte (requiere aprobación de Juan)

**Files:**
- Create: `web/DISENO.md`, `web/public/css/tokens.css`, `web/public/fuentes/*.woff2`, `web/public/fuentes/LICENCIAS.md`

**Interfaces:**
- Produces: variables CSS en `tokens.css` que usan todas las tareas de interfaz: colores `--fondo`, `--superficie`, `--superficie-2`, `--texto`, `--texto-2`, `--linea`, `--accion`, `--accion-texto`, `--peligro`, `--exito`; tipografía `--letra`, `--letra-mono`, escala `--t-1` a `--t-6`; espacios `--e-1` a `--e-8` (base 4 px); radios `--r-1` a `--r-3`; duraciones `--d-1` a `--d-3` y `--curva`. Modo oscuro con `@media (prefers-color-scheme: dark)` y `[data-tema="oscuro"]`.

- [ ] **Step 1:** Correr `/genjutsu:paint` sobre Quantum con el modo de vista previa "página de muestra" (el que Juan ya eligió para el portafolio). Insumos: diseño secciones 2, 3 y 7.12; anti-objetivo "nada de estética genérica de chat de IA"; el nombre Quantum y el ⚛ de la versión 1.
- [ ] **Step 2:** Mostrar a Juan la tesis visual y de interacción con la página de muestra (incluye pantalla de chat con barra lateral, burbuja con código, chip de modelo y diálogo de claves, en claro y oscuro, celular y compu). **Esperar su aprobación.** Ajustar y volver a mostrar si pide cambios.
- [ ] **Step 3:** Escribir `tokens.css` y `DISENO.md` (tesis aprobadas, tokens, reglas de movimiento) y copiar las fuentes elegidas (solo licencia OFL o similar) a `fuentes/` con su licencia.
- [ ] **Step 4:** Commit: `Quantum 2: identidad visual aprobada`.

---

### Task 2: Esqueleto del Worker y entorno de pruebas

**Files:**
- Create: `web/package.json`, `web/wrangler.jsonc`, `web/src/index.js`, `web/src/respuestas.js`, `web/test/ayudas/d1.mjs`, `web/test/ayudas/entorno.mjs`, `web/test/worker/index.test.mjs`, `web/.gitignore`

**Interfaces:**
- Produces:
  - `export default { fetch(request, env, ctx) }` en `src/index.js`; rutas registradas en un objeto `RUTAS = { 'GET /api/modelos': fn, ... }` que las tareas siguientes completan.
  - `json(datos, estado = 200, encabezados = {}) -> Response` y `errorJson(tipo, mensaje, estado, extra = {}) -> Response` con cuerpo `{ error: tipo, mensaje, ...extra }`. Tipos: `'cupo' | 'clave' | 'proveedor' | 'entrada' | 'no-encontrado'`.
  - `crearD1Falsa() -> { prepare(sql) -> { bind(...v) -> { first(), run(), all() } }, exec(sql) }` (misma forma que D1).
  - `crearEntorno({ fetchSimulado, ai, ... }) -> env` con `DB` (D1 falsa con `schema.sql` aplicado), `AI`, `GROQ_API_KEY: 'gsk_prueba'`, `GEMINI_API_KEY: 'gem_prueba'`, `SAL: 'sal_prueba'`, `ASSETS: { fetch: () => new Response('estatico') }`.
- `package.json`: `scripts` = `test` → `node --test "test/worker/*.test.mjs" "test/cliente/*.test.mjs"`, `test:ui` → `node --test "test/ui/*.test.cjs"`, `dev` → `wrangler dev`, `deploy` → `wrangler deploy`; `devDependencies` = `{ "wrangler": "^4.172.0" }`.
- `wrangler.jsonc`: `name: "quantum"`, `main: "src/index.js"`, `compatibility_date: "2026-11-01"`, `assets: { directory: "public", binding: "ASSETS", run_worker_first: ["/api/*"] }`, `ai: { binding: "AI" }`, `d1_databases: [{ binding: "DB", database_name: "quantum", database_id: "COMPLETAR" }]`, `observability: { enabled: false }`.

- [ ] **Step 1: Prueba que falla** en `test/worker/index.test.mjs`:

```js
test('una ruta /api desconocida responde 404 en JSON', async () => {
  const r = await worker.fetch(new Request('https://q.test/api/nada'), crearEntorno());
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { error: 'no-encontrado', mensaje: 'No existe esa ruta.' });
});
test('lo que no es /api lo sirven los archivos estáticos', async () => {
  const r = await worker.fetch(new Request('https://q.test/'), crearEntorno());
  assert.equal(await r.text(), 'estatico');
});
```

- [ ] **Step 2:** `cd web && npm test` → FALLA (no existe `src/index.js`).
- [ ] **Step 3:** Implementar `src/index.js`, `src/respuestas.js`, las ayudas de prueba y los archivos de configuración. `.gitignore`: `node_modules/`, `.wrangler/`, `.dev.vars`.
- [ ] **Step 4:** `npm test` → PASA.
- [ ] **Step 5:** Commit: `Quantum 2: esqueleto del Worker y pruebas`.

---

### Task 3: Catálogo de proveedores y modelos

**Files:**
- Create: `web/src/modelos.js`, `web/test/worker/modelos.test.mjs`
- Modify: `web/src/index.js` (ruta `GET /api/modelos`)

**Interfaces:**
- Produces:
  - `PROVEEDORES`: objeto por id con `{ nombre, tipo: 'openai' | 'anthropic' | 'workers-ai', base?, casa: boolean, secreto?, linkClave?, desbloquea?, recomendado? }`.
    - De la casa: `groq` (`https://api.groq.com/openai/v1`, secreto `GROQ_API_KEY`), `gemini` (`https://generativelanguage.googleapis.com/v1beta/openai`, secreto `GEMINI_API_KEY`), `cloudflare` (`tipo: 'workers-ai'`).
    - Con clave propia (`casa: false`), todos `tipo: 'openai'` salvo `anthropic`: `openai`, `anthropic`, `google`, `xai`, `deepseek`, `moonshot`, `zai`, `alibaba`, `minimax`, `mistral`, `cohere`, `perplexity`, `openrouter`, `nvidia`, `groq-propia`, `cerebras`, `together`, `fireworks`, `huggingface`. Cada uno con `base`, `linkClave` (página oficial donde se saca la clave), `desbloquea` (una línea) y `recomendado` (ID del modelo que Auto usa con esa clave).
  - `CATALOGO`: lista de modelos de la casa `{ id: '<proveedor>:<modelo>', proveedor, modelo, nombre, empresa, para, acepta: ['texto' | 'imagen' | ...], pesado: boolean, neuronas: number }`. `neuronas` es el costo estimado de un mensaje típico (0 fuera de Workers AI); `pesado = neuronas >= 250`.
  - Modelos iniciales (verificar cada ID en la documentación oficial y sacar el que no exista):

| id | nombre | para | neuronas |
|---|---|---|---|
| `groq:openai/gpt-oss-20b` | GPT-OSS 20B | Respuestas rápidas del día a día | 0 |
| `groq:openai/gpt-oss-120b` | GPT-OSS 120B | Pensar más: análisis, planes, código | 0 |
| `groq:qwen/qwen3.8-27b` | Qwen 3.8 | Texto e imágenes | 0 |
| `gemini:gemini-3.8-flash` | Gemini 3.8 Flash | Textos largos, PDF e imágenes | 0 |
| `gemini:gemini-3.5-flash-lite` | Gemini 3.5 Flash-Lite | Lo más liviano de Google | 0 |
| `cloudflare:@cf/zai-org/glm-5.3-flash` | GLM 5.3 Flash | Rápido y multilingüe | 50 |
| `cloudflare:@cf/deepseek-ai/deepseek-v4.1-flash-1017` | DeepSeek V4.1 Flash | Razonar y programar | 120 |
| `cloudflare:@cf/mistralai/mistral-small-3.1-24b-instruct` | Mistral Small 3.1 | Europeo, prolijo para escribir | 85 |
| `cloudflare:@cf/meta/llama-4-scout-17b-16e-instruct` | Llama 4 Scout | Meta, texto e imágenes | 90 |
| `cloudflare:@cf/google/gemma-4-26b-a4b-it` | Gemma 4 | Google abierto, liviano | 35 |
| `cloudflare:@cf/moonshotai/kimi-k2.7-code` | Kimi K2.7 Code | Programar a fondo | 390 |
| `cloudflare:@cf/moonshotai/kimi-k2.6` | Kimi K2.6 | Tareas largas y complejas | 390 |
| `cloudflare:@cf/deepseek-ai/deepseek-v4-pro-0813` | DeepSeek V4 Pro | El más fuerte de DeepSeek | 430 |
| `cloudflare:@cf/zai-org/glm-5.3` | GLM 5.3 | Código y agentes | 470 |

  - `catalogoPublico() -> { proveedores: [...sin 'secreto'], modelos: CATALOGO }` para `GET /api/modelos`.

- [ ] **Step 1: Pruebas que fallan:** `los ids son únicos y tienen la forma proveedor:modelo`; `todo modelo apunta a un proveedor de la casa`; `pesado es true solo con neuronas >= 250`; `todo proveedor con clave propia tiene base https, linkClave https, desbloquea y recomendado`; `GET /api/modelos no devuelve ningún campo "secreto"` (`assert.ok(!JSON.stringify(cuerpo).includes('secreto'))`).
- [ ] **Step 2:** `npm test` → FALLAN.
- [ ] **Step 3:** Verificar IDs y direcciones en la documentación oficial (Groq models, Gemini models, Workers AI models, y la página de API de cada proveedor de clave propia) y escribir `src/modelos.js`; registrar la ruta.
- [ ] **Step 4:** `npm test` → PASAN.
- [ ] **Step 5:** Commit: `Quantum 2: catálogo de proveedores y modelos`.

---

### Task 4: Cupo por persona y presupuesto global

**Files:**
- Create: `web/schema.sql`, `web/src/cupo.js`, `web/test/worker/cupo.test.mjs`

**Interfaces:**
- `schema.sql`:

```sql
CREATE TABLE IF NOT EXISTS cupos (dia TEXT NOT NULL, quien TEXT NOT NULL, tipo TEXT NOT NULL,
  usados INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (dia, quien, tipo));
CREATE TABLE IF NOT EXISTS presupuesto (dia TEXT PRIMARY KEY, neuronas INTEGER NOT NULL DEFAULT 0);
```

- Produces (en `src/cupo.js`):
  - `LIMITES = { mensaje: 40, pesado: 5 }`, `PRESUPUESTO_NEURONAS = 9000`.
  - `diaUTC(fecha = new Date()) -> 'AAAA-MM-DD'`.
  - `quienEs(request, sal, dia) -> Promise<string>`: SHA-256 en hex de `sal + '|' + dia + '|' + ip`, con `ip` de `cf-connecting-ip` (o `'sin-ip'`).
  - `consumir(db, { dia, quien, tipo }) -> Promise<boolean>`: suma 1 solo si `usados < LIMITES[tipo]`, en una sola sentencia (`INSERT ... ON CONFLICT ... DO UPDATE SET usados = usados + 1 WHERE usados < ? RETURNING usados`); `false` si no había lugar.
  - `devolver(db, { dia, quien, tipo }) -> Promise<void>`: resta 1 sin bajar de 0.
  - `reservarNeuronas(db, { dia, neuronas }) -> Promise<boolean>`: igual que `consumir` contra `PRESUPUESTO_NEURONAS`.
  - `devolverNeuronas(db, { dia, neuronas }) -> Promise<void>`.
  - `estadoCupo(db, { dia, quien }) -> Promise<{ mensaje: { usados, limite }, pesado: { usados, limite }, pesadosDisponibles: boolean }>`; `pesadosDisponibles` es `false` si quedan menos de 470 neuronas en el presupuesto.

- [ ] **Step 1: Pruebas que fallan:** `el mensaje 40 entra y el 41 no` (40 `consumir` → `true`, el 41 → `false`); `pesado tiene su propio límite de 5`; `al cambiar el día se reinicia`; `devolver no baja de cero`; `reservarNeuronas rechaza cuando pasaría de 9000`; `quienEs no contiene la IP` (`assert.ok(!(await quienEs(req, 's', 'd')).includes('203.0.113.7'))`) y da distinto con otra `sal`.
- [ ] **Step 2:** `npm test` → FALLAN.
- [ ] **Step 3:** Implementar `src/cupo.js` (hash con `crypto.subtle.digest`).
- [ ] **Step 4:** `npm test` → PASAN.
- [ ] **Step 5:** Commit: `Quantum 2: cupo diario y presupuesto de neuronas`.

---

### Task 5: Adaptadores de proveedores

**Files:**
- Create: `web/src/proveedores.js`, `web/test/worker/proveedores.test.mjs`

**Interfaces:**
- Consumes: `PROVEEDORES` (Tarea 3).
- Produces:
  - `class ErrorProveedor extends Error { constructor(proveedor, estado, detalle) }`; `estado` es el HTTP del proveedor o `0` si no respondió.
  - `aMensajesOpenAI(sistema, mensajes) -> [{ role, content }]` desde `[{ rol: 'usuario' | 'asistente', texto }]`.
  - `pedirOpenAICompat({ base, clave, modelo, sistema, mensajes, maxTokens, signal, fetchImpl = fetch }) -> Promise<Response>`: `POST {base}/chat/completions` con `Authorization: Bearer <clave>` y `{ model, messages, stream: true, max_tokens }`; si `!res.ok` lanza `ErrorProveedor`.
  - `pedirAnthropic({ clave, modelo, sistema, mensajes, maxTokens, signal, fetchImpl })`: `POST https://api.anthropic.com/v1/messages` con `x-api-key`, `anthropic-version: 2023-06-01`, `{ model, system, messages, stream: true, max_tokens }`.
  - `pedirWorkersAI({ ai, modelo, sistema, mensajes, maxTokens }) -> Promise<Response>`: `ai.run(modelo, { messages, stream: true, max_tokens })` envuelto en `new Response(stream)`; si `run` lanza, `ErrorProveedor('cloudflare', 0, ...)`.
  - `pedir({ proveedor, clave, modelo, ... , env }) -> Promise<Response>`: elige el adaptador según `PROVEEDORES[proveedor].tipo`. Ninguno lee ni transforma el cuerpo.

- [ ] **Step 1: Pruebas que fallan** (con `fetchImpl` simulado que guarda el pedido): `OpenAI compatible: URL, Bearer, stream true y max_tokens`; `Anthropic: x-api-key, anthropic-version y system aparte`; `Workers AI: llama a ai.run con el id @cf completo`; `un 429 se convierte en ErrorProveedor con estado 429`; `una caída de red se convierte en ErrorProveedor con estado 0`; `el cuerpo sale idéntico` (`assert.equal(await r.text(), 'data: {"x":1}\n\n')`).
- [ ] **Step 2:** `npm test` → FALLAN.
- [ ] **Step 3:** Implementar `src/proveedores.js`.
- [ ] **Step 4:** `npm test` → PASAN.
- [ ] **Step 5:** Commit: `Quantum 2: adaptadores de proveedores`.

---

### Task 6: Modo Auto

**Files:**
- Create: `web/src/auto.js`, `web/test/worker/auto.test.mjs`

**Interfaces:**
- Consumes: `CATALOGO`, `PROVEEDORES`, `pedirOpenAICompat`.
- Produces:
  - `detectarIntencion(texto) -> 'codigo' | 'razonar' | 'charla' | null`. `codigo` si hay ``` o palabras como código, error, bug, función, script, python, javascript, html, css, sql, o patrones `function `, `def `, `class `, `const `, `import `, `SELECT `, `<div`. `razonar` si pasa de 1.200 caracteres o tiene analizá, compará, paso a paso, plan, estrategia, por qué. `charla` si tiene menos de 200 caracteres. `null` en el resto.
  - `clasificarConIA(texto, env, fetchImpl) -> Promise<'codigo' | 'razonar' | 'charla'>`: una llamada sin streaming a `groq:openai/gpt-oss-20b` que pide una sola palabra; corte a 1.500 ms; ante cualquier error o respuesta rara, `'charla'`.
  - `armarCadena({ intencion, clavesPropias: Set<string>, pesadosDisponibles: boolean }) -> { cadena: Array<{ id, proveedor, modelo, casa: boolean }>, motivo: string }`:
    - `codigo`: primero, si hay clave propia, el `recomendado` del primero que esté en `['anthropic', 'openai', 'deepseek', 'moonshot', 'zai', 'nvidia', 'openrouter']`; después `cloudflare:@cf/moonshotai/kimi-k2.7-code` (solo si `pesadosDisponibles`), `groq:openai/gpt-oss-120b`, `cloudflare:@cf/deepseek-ai/deepseek-v4.1-flash-1017`. Motivo: `"porque es código"`.
    - `razonar`: `groq:openai/gpt-oss-120b`, `gemini:gemini-3.8-flash`, `cloudflare:@cf/deepseek-ai/deepseek-v4.1-flash-1017`. Motivo: `"porque pide pensar más"`.
    - `charla`: `groq:openai/gpt-oss-20b`, `gemini:gemini-3.5-flash-lite`, `cloudflare:@cf/zai-org/glm-5.3-flash`. Motivo: `"para responder rápido"`.

- [ ] **Step 1: Pruebas que fallan:** una por intención con su primer modelo esperado; `con clave propia de deepseek, código empieza por deepseek`; `sin pesados disponibles, Kimi no aparece en la cadena`; `un texto largo sin palabras clave da null`; `clasificarConIA devuelve charla si Groq tarda más de 1,5 s` (fetch simulado que nunca responde) y `devuelve codigo si Groq contesta "codigo"`.
- [ ] **Step 2:** `npm test` → FALLAN.
- [ ] **Step 3:** Implementar `src/auto.js`.
- [ ] **Step 4:** `npm test` → PASAN.
- [ ] **Step 5:** Commit: `Quantum 2: modo Auto`.

---

### Task 7: `POST /api/chat`

**Files:**
- Create: `web/src/chat.js`, `web/test/worker/chat.test.mjs`
- Modify: `web/src/index.js` (ruta)

**Interfaces:**
- Consumes: Tareas 3 a 6.
- Produces:
  - Pedido: `{ modelo: 'auto' | '<id>' | '<proveedor-propio>:<modelo>', mensajes: [{ rol, texto }], instrucciones?: string }` y encabezado opcional `x-quantum-claves` = base64 de JSON `{ [proveedor]: clave }`.
  - Respuesta correcta: el streaming del proveedor con encabezados `content-type: text/event-stream`, `x-quantum-modelo: <id>`, `x-quantum-motivo: <encodeURIComponent(motivo)>`, `x-quantum-casa: '1' | '0'`, `x-quantum-recortado: '1'` si se recortó la entrada.
  - Errores: `entrada` 400 (JSON inválido, sin mensajes, rol desconocido, modelo inexistente), `cupo` 429 (`{ ..., limite, usados }`), `clave` 401 (`{ ..., proveedor }`), `proveedor` 502 (todos fallaron).
  - `SISTEMA_BASE = 'Sos Quantum, un asistente para tareas de trabajo del día a día: código, ideas, textos y diseño simple. Respondé en español rioplatense, claro y directo, con ejemplos cuando ayuden. Si no sabés algo, decilo. Usá Markdown.'`; con `instrucciones` del proyecto se agregan debajo, separadas por una línea en blanco.
  - `recortar(mensajes, maxCaracteres = 48000) -> { mensajes, recortado: boolean }`: saca los más viejos hasta entrar; nunca saca el último mensaje del usuario (si solo ese no entra, lo corta por el principio).
  - El id de un modelo se separa en proveedor y modelo por el **primer** `:` (hay modelos con `:` en el nombre, como los de OpenRouter).
  - Flujo:
    1. Validar el pedido.
    2. Armar la cadena: con `modelo === 'auto'`, intención (`detectarIntencion` y, si da `null`, `clasificarConIA`) y `armarCadena` con `pesadosDisponibles = estado.pesadosDisponibles && estado.pesado.usados < 5` (de `estadoCupo`); con un modelo elegido, una cadena de un solo modelo (si es pesado y no hay cupo de pesados o presupuesto → 429 tipo `cupo`).
    3. Probar la cadena en orden. Antes del **primer** modelo de la casa que se intente, `consumir(mensaje)` una sola vez (si da `false` → 429 tipo `cupo`, salvo que queden modelos con clave propia en la cadena). Antes de un modelo pesado, `consumir(pesado)` y `reservarNeuronas`; si no hay lugar, se saltea ese modelo.
    4. Ante `ErrorProveedor` con estado 429, 5xx o 0 se pasa al siguiente y se devuelve lo reservado para ese modelo pesado. Con 401 o 403 y clave propia → 401 tipo `clave` sin probar más.
    5. Si hubo modelos salteados o caídos antes del que respondió, el motivo termina en ` · <nombre del primero que falló> no respondió`.
    6. Si todos fallan → `devolver` el mensaje consumido y 502 tipo `proveedor`.

- [ ] **Step 1: Pruebas que fallan:**
  - `auto con "hola" responde con gpt-oss-20b y motivo "para responder rápido"`;
  - `si Groq da 429, Auto pasa a Gemini: x-quantum-modelo es Gemini y el motivo termina en "GPT-OSS 20B no respondió"` (Review Focus 1);
  - `un respaldo no consume dos mensajes del cupo`;
  - `con modelo elegido a mano y su proveedor caído responde 502 tipo proveedor, sin probar otros`;
  - `si todos fallan, se devuelve el cupo consumido` (`estadoCupo` vuelve a 0);
  - `el mensaje 41 del día responde 429 tipo cupo`;
  - `con clave propia no se consume cupo de la casa`;
  - `clave propia inválida (401) responde 401 tipo clave con el proveedor y no cae a la casa` (Review Focus 2);
  - `una conversación de 60.000 caracteres se recorta, conserva el último mensaje y marca x-quantum-recortado` (Review Focus 4);
  - `las instrucciones del proyecto llegan en el mensaje de sistema`;
  - `JSON inválido o rol desconocido responden 400 tipo entrada`;
  - `ninguna respuesta de error contiene la clave propia enviada` (`assert.ok(!texto.includes('sk-prueba-propia'))`).
- [ ] **Step 2:** `npm test` → FALLAN.
- [ ] **Step 3:** Implementar `src/chat.js` y registrar la ruta.
- [ ] **Step 4:** `npm test` → PASAN.
- [ ] **Step 5:** Commit: `Quantum 2: endpoint de chat con Auto, cupo y respaldo`.

---

### Task 8: `GET /api/cupo` y `GET /api/modelos-propios`

**Files:**
- Create: `web/src/extras.js`, `web/test/worker/extras.test.mjs`
- Modify: `web/src/index.js`

**Interfaces:**
- Produces:
  - `GET /api/cupo` → `estadoCupo` de quien pregunta.
  - `GET /api/modelos-propios?proveedor=<id>` con `x-quantum-claves` → `{ modelos: [{ id, nombre }] }` desde `GET {base}/models` del proveedor (orden alfabético, como mucho 200); `entrada` 400 si el proveedor no existe o es de la casa; `clave` 401 si el proveedor rechaza la clave. Para `anthropic`, `GET https://api.anthropic.com/v1/models` con sus encabezados.

- [ ] **Step 1: Pruebas que fallan:** `cupo de alguien nuevo: 0 de 40 y 0 de 5`; `modelos-propios lista y ordena los modelos del proveedor`; `proveedor de la casa o inexistente da 400`; `clave rechazada da 401 tipo clave`.
- [ ] **Step 2:** `npm test` → FALLAN.
- [ ] **Step 3:** Implementar `src/extras.js` y registrar las rutas.
- [ ] **Step 4:** `npm test` → PASAN.
- [ ] **Step 5:** Commit: `Quantum 2: cupo y modelos de claves propias`.

---

### Task 9: Lector de streaming en el navegador

**Files:**
- Create: `web/public/js/sse.js`, `web/test/cliente/sse.test.mjs`

**Interfaces:**
- Produces: `async function* leerEventos(cuerpo: ReadableStream) -> { tipo: 'texto' | 'razonamiento' | 'fin', texto?: string }`. Por cada línea `data:` con JSON toma, en este orden: `choices[0].delta.content` (OpenAI), `response` (Workers AI), `delta.text` cuando `type === 'content_block_delta'` (Anthropic) como `texto`; `choices[0].delta.reasoning` o `choices[0].delta.reasoning_content` como `razonamiento`. `data: [DONE]` o `type === 'message_stop'` → `fin`. Ignora líneas `event:`, comentarios y JSON roto. Si el cuerpo termina sin `fin`, emite `{ tipo: 'fin', cortado: true }`.

- [ ] **Step 1: Pruebas que fallan:** una por formato con texto partido entre dos fragmentos de red (`'data: {"choices":[{"delta":{"content":"Ho'` + `'la"}}]}\n\n'` → `'Hola'`); `razonamiento de gpt-oss sale aparte`; `JSON roto se ignora`; `cuerpo que se corta sin [DONE] da fin cortado`.
- [ ] **Step 2:** `npm test` → FALLAN.
- [ ] **Step 3:** Implementar `public/js/sse.js` (sin acceso al DOM, para poder probarlo en Node).
- [ ] **Step 4:** `npm test` → PASAN.
- [ ] **Step 5:** Commit: `Quantum 2: lector de streaming`.

---

### Task 10: Almacén en el navegador

**Files:**
- Create: `web/public/js/almacen.js`, `web/test/ui/servidor.cjs`, `web/test/ui/almacen.test.cjs`

**Interfaces:**
- Produces (`almacen.js`):
  - `abrirAlmacen() -> Promise<Almacen>`; `almacen.persistente: boolean` (false si IndexedDB no está o falla al abrir: usa memoria).
  - Proyecto: `{ id, nombre, instrucciones, creado, actualizado }`. Chat: `{ id, proyectoId: string | null, titulo, fijado: boolean, mensajes: [{ id, rol, texto, modelo?, motivo?, cortado?, fecha }], creado, actualizado }`.
  - `almacen.proyectos.listar() / guardar(p) / borrar(id)` (borrar un proyecto pasa sus chats a "sin proyecto"); `almacen.chats.listar({ proyectoId?, buscar? })` ordenado por fijado y luego `actualizado` descendente; `guardar(chat)`; `borrar(id)`.
  - `almacen.exportar() -> Promise<Blob>` (JSON `{ version: 1, proyectos, chats }`) e `importar(archivo) -> Promise<{ proyectos: n, chats: n }>` (suma sin pisar ids existentes).
- `servidor.cjs`: `iniciarServidor() -> Promise<{ url, cerrar() }>` que sirve `web/public/` en un puerto libre.

- [ ] **Step 1: Pruebas que fallan** (Playwright, evaluando en la página): `guarda y lista un chat`; `buscar encuentra por título y por texto de mensajes`; `borrar un proyecto deja sus chats sin proyecto`; `exportar e importar devuelve lo mismo`; `sin IndexedDB funciona en memoria y persistente es false` (Review Focus 5: `page.addInitScript(() => { delete window.indexedDB; })`).
- [ ] **Step 2:** `npm run test:ui` → FALLAN.
- [ ] **Step 3:** Implementar `almacen.js` y `servidor.cjs`.
- [ ] **Step 4:** `npm run test:ui` → PASAN.
- [ ] **Step 5:** Commit: `Quantum 2: historial y proyectos en el navegador`.

---

### Task 11: Markdown seguro

**Files:**
- Create: `web/public/vendor/marked.esm.js`, `web/public/vendor/purify.es.mjs`, `web/public/vendor/highlight.min.js`, `web/public/vendor/highlight.css`, `web/public/vendor/VERSIONES.md`, `web/public/js/markdown.js`, `web/test/ui/markdown.test.cjs`

**Interfaces:**
- Produces: `renderizarMarkdown(texto: string) -> string` (HTML ya sanitizado) y `resaltarCodigo(contenedor: Element) -> void` (aplica highlight.js y agrega un botón "Copiar" por bloque).
- Copiar marked 15.0.12, DOMPurify 3.2.6 y highlight.js 11.11.1 (build común con sus estilos claro y oscuro) desde el paquete oficial; `VERSIONES.md` dice versión, origen y licencia de cada uno.

- [ ] **Step 1: Pruebas que fallan:** `renderiza títulos, listas, tablas y código`; `un <script> o un onerror no se ejecutan y se ven como texto` (Review Focus 3: `renderizarMarkdown('<img src=x onerror="window.pwned=1"><script>window.pwned=2</script>')` insertado en la página → `window.pwned` queda `undefined`); `los links se abren en otra pestaña con rel="noopener noreferrer"`; `Copiar copia el código del bloque`.
- [ ] **Step 2:** `npm run test:ui` → FALLAN.
- [ ] **Step 3:** Copiar las librerías e implementar `markdown.js`.
- [ ] **Step 4:** `npm run test:ui` → PASAN.
- [ ] **Step 5:** Commit: `Quantum 2: Markdown seguro con código resaltado`.

---

### Task 12: Pantalla de chat

**Files:**
- Create: `web/public/index.html`, `web/public/css/app.css`, `web/public/js/api.js`, `web/public/js/chat.js`, `web/public/js/app.js`, `web/test/ui/chat.test.cjs`

**Interfaces:**
- Consumes: `tokens.css` (Tarea 1), `leerEventos` (9), `almacen` (10), `renderizarMarkdown` (11), contrato de `/api/chat` (7).
- Produces:
  - `api.chat({ modelo, mensajes, instrucciones, signal }) -> Promise<Response>` (agrega `x-quantum-claves` desde `claves.encabezado()` de la Tarea 14; hasta que exista, sin encabezado) y `api.modelos()`, `api.cupo()`.
  - `chat.enviar(texto)`: agrega el mensaje, lo guarda, crea la burbuja de respuesta, lee eventos y va mostrando el Markdown; al terminar guarda `{ modelo, motivo }`. El botón Enviar pasa a "Detener" mientras responde (no se puede mandar otro); Detener aborta y guarda lo recibido con `cortado: true`.
  - Chip bajo cada respuesta: `Respondió <nombre> · <motivo>` con botón "Probar con otro" (abre el selector de la Tarea 14 y reenvía el mismo mensaje).
  - Razonamiento en un bloque plegable "Cómo lo pensó", cerrado por defecto.
  - Errores en la burbuja: `cupo` → texto con botón "Agregá tu clave"; `clave` → "Tu clave de <Proveedor> no funciona" con botón "Tus claves"; `proveedor` o red → "No pude responder" con "Reintentar" y "Probar con otro". Respuesta cortada → marca "(respuesta cortada)" con "Reintentar".
  - Con `x-quantum-recortado: 1`, línea arriba de la respuesta: "La conversación es larga: usé los mensajes más recientes."
  - Rutas: `#/` chat nuevo; `#/chat/<id>`.

- [ ] **Step 1: Pruebas que fallan** (Playwright con `page.route('**/api/chat', ...)` que responde SSE): `escribir y mandar muestra la respuesta en vivo y el chip con modelo y motivo`; `mientras responde no se puede mandar otro y Detener corta y guarda lo recibido`; `un 502 muestra Reintentar y Probar con otro, sin burbuja vacía` (Review Focus 1); `un 429 de cupo muestra Agregá tu clave`; `x-quantum-recortado muestra el aviso` (Review Focus 4); `si la red corta sin [DONE] se ve (respuesta cortada)`; `al recargar, la conversación sigue ahí`; `con teclado: Enter manda, Shift+Enter hace salto de línea, el foco vuelve a la caja`; `a 390 px de ancho no hay scroll horizontal`.
- [ ] **Step 2:** `npm run test:ui` → FALLAN.
- [ ] **Step 3:** Implementar con los tokens de `DISENO.md`.
- [ ] **Step 4:** `npm run test:ui` → PASAN.
- [ ] **Step 5:** Commit: `Quantum 2: pantalla de chat`.

---

### Task 13: Barra lateral de proyectos y chats

**Files:**
- Create: `web/public/js/barra.js`, `web/test/ui/barra.test.cjs`
- Modify: `web/public/index.html`, `web/public/css/app.css`, `web/public/js/app.js`

**Interfaces:**
- Consumes: `almacen` (10), rutas de la Tarea 12.
- Produces: barra con buscador, botón "Nuevo chat", lista de proyectos (cada uno con sus chats) y "Sin proyecto"; por chat: renombrar, fijar, mover a proyecto, borrar (con confirmación propia, no `confirm()`); por proyecto: diálogo para nombre e instrucciones (`instrucciones` viaja en cada `api.chat` de sus chats); Exportar e Importar, con la línea fija "Tus chats se guardan en este navegador. Si borrás los datos del navegador, se pierden: exportalos para tener una copia." En celular la barra es un panel que se abre con un botón. Título del chat: las primeras 6 palabras del primer mensaje.

- [ ] **Step 1: Pruebas que fallan:** `crear proyecto con instrucciones y que viajen en el pedido` (capturando el cuerpo en `page.route`); `fijar sube el chat`; `buscar filtra`; `borrar pide confirmación y lo saca`; `exportar descarga un JSON que se puede importar`; `en 390 px la barra se abre y se cierra con teclado y Escape`.
- [ ] **Step 2:** `npm run test:ui` → FALLAN.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm run test:ui` → PASAN.
- [ ] **Step 5:** Commit: `Quantum 2: proyectos y chats en la barra lateral`.

---

### Task 14: Selector de modelo, Tus claves y cupo

**Files:**
- Create: `web/public/js/claves.js`, `web/public/js/dialogos.js`, `web/test/ui/dialogos.test.cjs`
- Modify: `web/public/index.html`, `web/public/css/app.css`, `web/public/js/api.js`, `web/public/js/chat.js`

**Interfaces:**
- Consumes: `GET /api/modelos`, `GET /api/cupo`, `GET /api/modelos-propios` (3, 8).
- Produces:
  - `claves.js`: `leerClaves() -> { [proveedor]: clave }`, `guardarClave(proveedor, clave)`, `borrarClave(proveedor)`, `borrarTodas()`, `encabezado() -> string | null` (base64 de JSON; `null` sin claves). Guardadas en `localStorage['quantum.claves']`, envuelto en `try/catch`.
  - Selector (`<dialog>`): "Auto" arriba; modelos de la casa agrupados por empresa con su `para` y una marca "Gratis" (los pesados muestran "Sin cupo hoy" si `pesadosDisponibles` es `false`); debajo, los proveedores con clave propia: los configurados muestran sus modelos (de `/api/modelos-propios`), los otros muestran "Necesita tu clave" y llevan a Tus claves. El modelo elegido queda guardado por chat.
  - Tus claves (`<dialog>`): un campo por proveedor (tipo contraseña, con mostrar/ocultar), link `linkClave`, línea `desbloquea`, botones Guardar y Borrar, "Borrar todas", y el aviso: "Tus claves se guardan solo en este navegador. Viajan cifradas a Quantum en cada pedido y no se guardan en ningún otro lado."
  - Botón "Agregá tu clave" siempre visible en la barra superior, con el cupo de hoy (`12 de 40`); al llegar a 35 de 40 el cupo se resalta.

- [ ] **Step 1: Pruebas que fallan:** `el selector muestra Auto, los modelos gratis y los que necesitan clave`; `guardar una clave la manda en x-quantum-claves y borrarla deja de mandarla`; `con clave de deepseek aparecen sus modelos en el selector`; `una respuesta 401 tipo clave ofrece abrir Tus claves en ese proveedor` (Review Focus 2); `el cupo se ve en la barra superior y cambia después de un mensaje`; `los diálogos se cierran con Escape y devuelven el foco`.
- [ ] **Step 2:** `npm run test:ui` → FALLAN.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm run test:ui` → PASAN.
- [ ] **Step 5:** Commit: `Quantum 2: selector de modelos, claves propias y cupo`.

---

### Task 15: Bienvenida, Cómo funciona, Términos, Privacidad y seguridad

**Files:**
- Create: `web/public/como-funciona/index.html`, `web/public/terminos/index.html`, `web/public/privacidad/index.html`, `web/public/css/paginas.css`, `web/public/_headers`, `web/public/404.html`, `web/test/ui/paginas.test.cjs`
- Modify: `web/public/index.html`, `web/public/js/app.js`

**Interfaces:**
- Contenido de las páginas, en palabras simples (diseño 7.11): qué es Quantum y para qué sirve; qué IAs usa (las de la casa y las que se suman con clave propia); límites diarios (40 mensajes, 5 con modelos pesados); qué se guarda y dónde (todo en el navegador; claves propias solo en el navegador; el servidor solo cuenta cupos con un código anónimo que cambia cada día); que en el plan gratis de Gemini Google puede usar lo que se escribe para mejorar sus productos; no pegar datos confidenciales; que la IA se puede equivocar; reglas de uso (nada ilegal, nada para dañar a otros, no automatizar pedidos para gastar el cupo); cómo borrar todo (botón en Tus claves y en la barra); aclaración: proyecto personal de Juan Ignacio Manfredo, no es asesoramiento legal. Fecha de actualización.
- Bienvenida en un chat nuevo: qué puede hacer Quantum, 4 sugerencias de uno de trabajo (corregir código, mejorar un mail, tirar ideas, resumir un texto), el aviso "No pegues datos confidenciales" con link a Privacidad, y "Agregá tu clave" destacado.
- `_headers` para `/*`: `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), geolocation=()` (micrófono queda para la etapa 2).

- [ ] **Step 1: Pruebas que fallan:** `las tres páginas cargan, tienen título y link de vuelta al chat`; `la bienvenida muestra el aviso de datos confidenciales y Agregá tu clave`; `ninguna página tiene errores de CSP en consola` (escuchando `console` con `Content Security Policy`); `una sugerencia de la bienvenida llena la caja de texto`.
- [ ] **Step 2:** `npm run test:ui` → FALLAN.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm run test:ui` → PASAN.
- [ ] **Step 5:** Commit: `Quantum 2: bienvenida, términos, privacidad y encabezados de seguridad`.

---

### Task 16: Publicar en Cloudflare (requiere a Juan)

**Files:**
- Create: `web/README.md`
- Modify: `web/wrangler.jsonc` (`database_id` real), `README.md` de la raíz (Quantum 1 en Python y Quantum 2 en `web/`)

**Interfaces:**
- `web/README.md`: cómo probar (`npm test`, `npm run test:ui`, `npm run dev` con `.dev.vars`), cómo publicar, secretos necesarios y qué hace cada parte.

- [ ] **Step 1:** `npm test` y `npm run test:ui` → todo PASA. `npx wrangler deploy --dry-run` → sin errores.
- [ ] **Step 2: Juan, con guía paso a paso:** crear la cuenta gratis de Cloudflare; en su compu, `npx wrangler login` (aprueba en su navegador); yo corro desde su compu `npx wrangler d1 create quantum` y `npx wrangler d1 execute quantum --remote --file schema.sql` y pongo el `database_id` en `wrangler.jsonc`.
- [ ] **Step 3: Juan, en el panel de Cloudflare:** crear el Worker conectando el repo `Chatbot` (carpeta `web`, comando `npx wrangler deploy`), cargar los secretos `GROQ_API_KEY` y `GEMINI_API_KEY` (él los pega; nunca pasan por el chat) y `SAL` (lo genero en su compu con un valor al azar que no se muestra).
- [ ] **Step 4:** Commit y push: `Quantum 2: lista para publicar en Cloudflare`. Verificar que Cloudflare publicó.
- [ ] **Step 5: Prueba en el sitio publicado** con Playwright: la página carga sin errores; `GET /api/modelos` responde; un "hola" en Auto responde con texto y chip; un pedido de código usa la cadena de código; `GET /api/cupo` sube a 2. Capturas de celular y compu para mostrarle a Juan.
