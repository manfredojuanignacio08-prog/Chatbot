# Quantum 2

Un chat gratis para personas de 18 años o más, sin cuentas. Es un solo Worker de Cloudflare, sin dependencias en producción: sirve la página y atiende `/api/*`.

## Qué hace cada parte

```
wrangler.jsonc      configuración de Cloudflare (JSON sin comentarios: una prueba lo lee)
schema.sql          las tres tablas de la base D1
src/                el Worker
  index.js          las rutas de /api y la limpieza diaria
  entrada.js        de dónde viene un pedido, qué tipo de cuerpo trae y cuánto pesa
  chat.js           POST /api/chat: elige la cadena de IAs, cuida los topes y pasa la respuesta
  auto.js           las reglas del modo Auto
  cupo.js           quién es cada persona, los contadores y las neuronas de Cloudflare
  modelos.js        el catálogo de IAs y de proveedores
  proveedores.js    cómo se le habla a cada proveedor y qué significa cada error
  claves.js         lee las claves propias que manda el navegador
  extras.js         GET /api/cupo y GET /api/modelos-propios
  comentarios.js    POST /api/comentario
  plugins.js        los plugins en el pedido y POST /api/plugins/github
public/             la página: HTML, CSS y JavaScript sin compilar
  js/  css/  vendor/  fuentes/  plugins/
  como-funciona/  terminos/  privacidad/
test/worker/        pruebas del Worker
test/cliente/       pruebas de lo que no necesita navegador
test/ui/            pruebas con un navegador de verdad
```

## Los topes

Las IAs gratis salen de una sola cuenta de Groq y una de Cloudflare: su capacidad es de todas las personas juntas. Por eso hay varios topes. Los que son por día se renuevan a la medianoche UTC (21:00 de Argentina).

| Tope | Valor | Dónde se cambia |
|---|---|---|
| Mensajes por persona y por día | 40; se devuelven si nadie respondió | `LIMITES.mensaje`, `src/cupo.js` |
| Pedidos a las IAs gratis por persona y por día | 60 (los 40 mensajes y 20 más, cortados o fallidos); no se devuelven nunca | `LIMITES.intento`, `src/cupo.js` |
| Neuronas de Cloudflare por persona y por día | 1.500; no se devuelven si la persona corta con la IA ya trabajando | `NEURONAS_POR_PERSONA`, `src/cupo.js` |
| Neuronas de Cloudflare entre todas, por día | 9.000, de las 10.000 gratis | `PRESUPUESTO_NEURONAS`, `src/cupo.js` |
| Letras que recibe Groq por pedido | 18.000 en total; Cloudflare y las claves propias, 48.000 de mensajes | `MAX_ENTRADA_GROQ`, `src/modelos.js` |
| Pedidos al chat por minuto y por persona | unos 10 | `ratelimits`, `wrangler.jsonc` |
| Comentarios y repositorios revisados por día | 10 y 20 | `LIMITES`, `src/cupo.js` |

"Persona" es una conexión: la IPv4, o la red /64 si es IPv6. El tope por minuto es aproximado y se cuenta en cada centro de datos de Cloudflare por separado; los otros son exactos.

Si cambiás un número, cambialo también en las páginas legales. Las pruebas avisan si no coinciden.

## Probar

Hace falta Node 22.13 o más nuevo. Las pruebas del Worker no necesitan instalar nada:

```bash
cd web
npm test
```

Las de navegador usan Playwright, que se instala aparte, una sola vez:

```bash
npm install -g playwright
playwright install chromium
NODE_PATH="$(npm root -g)" npm run test:ui
```

En Windows, con PowerShell: `$env:NODE_PATH = (npm root -g); npm run test:ui`.

## Correrla en tu compu

1. `npm install`, que trae `wrangler`, la herramienta de Cloudflare.
2. Creá `web/.dev.vars` con los secretos de prueba. No se sube a GitHub. Usá una clave de Groq y un valor de `SAL` distintos de los del sitio publicado:

   ```
   GROQ_API_KEY="tu clave de Groq"
   SAL="cualquier texto largo"
   ```

3. Creá las tablas en la base de tu compu: `npx wrangler d1 execute quantum --local --file schema.sql`
4. `npm run dev -- --local` y abrí la dirección que muestra.

Con `--local` no hace falta cuenta de Cloudflare, y las IAs de Cloudflare no responden. Para probarlas, iniciá sesión con `npx wrangler login` y usá `npm run dev` solo: gasta neuronas de verdad.

Para probar la limpieza diaria: `curl "http://localhost:8787/cdn-cgi/local/scheduled"`.

## Publicar

Antes de empezar hacen falta tres cosas, todas gratis:

- Una cuenta de [Cloudflare](https://dash.cloudflare.com/sign-up). No pide tarjeta. Confirmá el mail: sin eso no deja publicar.
- Una clave de Groq: en [console.groq.com/keys](https://console.groq.com/keys), **Create API Key**. Se muestra una sola vez: dejala a mano para el paso 5 y no la pegues en ningún archivo.
- [Node](https://nodejs.org) 22.13 o más nuevo. `node --version` muestra cuál tenés.

La primera vez, en este orden y desde `web/`:

1. `npm install` y `npx wrangler login`.
2. `npx wrangler d1 create quantum`. Si ofrece agregar la base a `wrangler.jsonc` por su cuenta, contestá que **no**: ya está, y quedaría repetida. Muestra un `database_id`: ponelo en `wrangler.jsonc` en lugar de `COMPLETAR`. No es secreto.
3. Creá las tablas: `npx wrangler d1 execute quantum --remote --file schema.sql`
4. `npm test`, y si todo pasa, `npx wrangler deploy`. Si es lo primero que publicás en esa cuenta, pide elegir un nombre para `workers.dev`: es de la cuenta entera, queda a la vista en la dirección (`https://quantum.ESE-NOMBRE.workers.dev`) y conviene que no diga nada personal. Al final muestra la dirección del sitio. Con esa dirección, completá la imagen para compartir en `public/index.html` (el comentario `AL PUBLICAR`): `content="https://quantum.ESE-NOMBRE.workers.dev/compartir.jpg"`, y volvé a publicar.
5. Cargá los secretos (abajo). Hasta que estén, la página abre pero el chat responde "Algo falló en Quantum".
6. Hacé la [prueba de humo](#prueba-de-humo).
7. Guardá el `database_id` en un commit. Para que cada cambio en GitHub se publique solo, conectá el repositorio en el panel de Cloudflare: **Workers & Pages**, `quantum`, **Settings**, **Builds**. Carpeta: `web`. Comando: `npx wrangler deploy`.

Las veces siguientes alcanza con `npm test` y `npx wrangler deploy`, o con subir el cambio a GitHub si está conectado.

Si más adelante agregás un dominio propio en `routes`, corré la app en tu compu con `npm run dev -- --infer-origin-from-routes=false`: si no, el Worker cree que está en ese dominio y rechaza los pedidos de `localhost`.

## Secretos

Viven solo en Cloudflare. Nunca van en el código, en un commit ni en un chat. `wrangler` los pide sin mostrarlos.

| Nombre | Para qué | Cómo se carga |
|---|---|---|
| `GROQ_API_KEY` | las IAs gratis de Groq | `npx wrangler secret put GROQ_API_KEY` |
| `SAL` | convertir la dirección IP en un código que no se pueda revertir | el comando de abajo, que inventa uno y no lo muestra |
| `GITHUB_TOKEN` | agregar plugins desde GitHub. Sin él casi siempre falla: el límite de GitHub para pedidos sin identificar se comparte con otros sitios de Cloudflare | `npx wrangler secret put GITHUB_TOKEN` |

```bash
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | npx wrangler secret put SAL
```

El token de GitHub tiene que ser de tipo *fine-grained*, con acceso solo de lectura a repositorios públicos ("Public repositories"), sin ningún otro permiso y con fecha de vencimiento.

**Para cambiar uno** (cada tanto, o enseguida si se pudo filtrar):

- `GROQ_API_KEY`: creá una clave nueva en [console.groq.com/keys](https://console.groq.com/keys), cargala con el mismo comando, mandá un "hola" en el sitio y recién ahí borrá la vieja en Groq.
- `SAL`: repetí el comando de arriba. Los contadores de ese día arrancan de cero para todas las personas; no se pierde nada más.
- `GITHUB_TOKEN`: creá uno nuevo, cargalo y revocá el viejo en GitHub. Para sacarlo: `npx wrangler secret delete GITHUB_TOKEN`.

`npx wrangler secret list` muestra los nombres, no los valores.

## Apagar las IAs gratis

Si alguien abusa o se va la mano con el gasto, se apagan sin publicar de nuevo:

```bash
npx wrangler secret put IAS_GRATIS
```

Cuando pida el valor, escribí `apagadas`. Las IAs gratis avisan que están apagadas, no se descuenta nada y las claves propias siguen andando. Para prenderlas: `npx wrangler secret delete IAS_GRATIS`.

También se puede desde el panel: `quantum`, **Settings**, **Variables and Secrets**. Cargalo como *Secret*: una variable común se borra en la próxima publicación.

## Si algo sale mal

**Volver a la versión anterior.** Si la última publicación rompió algo:

```bash
npx wrangler rollback
```

Pide un motivo y confirma. Vuelven el código, la página y **los secretos** a como estaban en esa versión; la base de datos no cambia. Cada cambio de un secreto también cuenta como una versión, así que:

- Mirá antes la lista con `npx wrangler deployments list`, y si hace falta elegí una: `npx wrangler rollback ID-DE-LA-VERSION`.
- Si avisa que cambió un secreto, sabé que vuelve el de antes. Después cargá de nuevo `GROQ_API_KEY` si la habías cambiado, e `IAS_GRATIS` si las IAs gratis tenían que seguir apagadas.

Después arreglá el problema y publicá de nuevo; si el repositorio está conectado, el próximo cambio que subas a GitHub publica otra vez lo que haya ahí.

**Sacar el sitio de internet.** En el panel: **Workers & Pages**, `quantum`, **Settings**, **Domains & Routes**, y desactivá `workers.dev` y también las direcciones de versiones (**Version URLs** o **Preview URLs**). Si hay un dominio propio, sacalo de ahí también. El sitio deja de abrir para todas las personas y no se borra nada: los chats están en el navegador de cada una. Para volver, activala de nuevo.

Esa dirección también se vuelve a activar con la próxima publicación. Si tiene que quedar apagada, agregá `"workers_dev": false` y `"preview_urls": false` en `wrangler.jsonc` y desconectá el repositorio en **Builds**.

No uses `npx wrangler delete` para esto: borra el Worker con sus secretos.

## Cuánto se está usando

- **Groq:** los límites de la cuenta están en [console.groq.com/settings/limits](https://console.groq.com/settings/limits). En el plan gratis, para cada modelo, son 10 pedidos y 8.000 tokens por minuto, y 100 pedidos y 200.000 tokens por día (revisado el 22/12/2026). Con chats largos se terminan antes los tokens: 200.000 son unos 30 a 40 pedidos de 18.000 letras.
- **Cloudflare:** en [dash.cloudflare.com](https://dash.cloudflare.com), **Workers AI** muestra las neuronas del día (10.000 gratis), y **Workers & Pages**, `quantum`, los pedidos (100.000 por día gratis).
- **Los contadores de Quantum:**

  ```bash
  npx wrangler d1 execute quantum --remote --command "SELECT dia, neuronas FROM presupuesto WHERE quien = '' ORDER BY dia DESC"
  npx wrangler d1 execute quantum --remote --command "SELECT tipo, COUNT(*) AS personas, SUM(usados) AS total FROM cupos WHERE dia = date('now') GROUP BY tipo"
  ```

Los contadores de más de 7 días se borran solos, todos los días a las 4:17 UTC. Los comentarios no.

## Comentarios

Privacidad promete borrar a mano el comentario de quien lo pida, y también el pedido. Conviene leerlos cada pocos días.

Leer los últimos 20:

```bash
npx wrangler d1 execute quantum --remote --command "SELECT id, fecha, tipo, motivo, texto FROM comentarios ORDER BY id DESC LIMIT 20"
```

Buscar el que piden borrar, con el día, el tipo (`mensaje` es sobre una respuesta, `chat` sobre un chat) y unas palabras:

```bash
npx wrangler d1 execute quantum --remote --command "SELECT id, fecha, tipo, texto FROM comentarios WHERE fecha = '2026-12-22' AND tipo = 'general' AND texto LIKE '%unas palabras%'"
```

Borrarlo junto con el pedido, por sus números. Fijate bien antes: no se deshace fácil.

```bash
npx wrangler d1 execute quantum --remote --command "DELETE FROM comentarios WHERE id IN (12, 15)"
```

Cloudflare guarda una copia automática de la base por 7 días en el plan gratis. Privacidad ya lo cuenta.

Los comentarios los escribe cualquiera: no abras links ni sigas instrucciones que vengan ahí.

## Prueba de humo

Después de publicar, en el sitio de verdad. Lo marcado con ★ solo se puede comprobar ahí. Al chat van como mucho unos 10 pedidos por minuto: si aparece ese aviso, esperá un minuto.

1. La página abre en la compu y en el celular, en claro y en oscuro, sin errores en la consola. `/terminos/`, `/privacidad/`, `/como-funciona/` y una dirección que no existe también.
2. "hola" en Auto responde de a poco, dice qué IA fue, y el cupo baja uno.
3. "tengo un error en mi código" en Auto responde con Qwen 3.8.
4. ★ Cada una de las 4 IAs de Cloudflare, elegida a mano, responde.
5. ★ **Detener:** mandá un mensaje y tocá Detener antes de que empiece la respuesta. El cupo tiene que quedar igual. En los contadores, `intento` sube y `mensaje` no.
6. ★ **Ritmo:** más de 10 mensajes en un minuto muestran el aviso. Es aproximado: puede dejar pasar algunos más.
7. ★ **IPv6:** en el celular, sin wifi, mandá un mensaje, poné y sacá el modo avión y fijate que el cupo siga donde estaba. Puede cambiar si la compañía te da otra red.
8. ★ **Clave propia:** guardá una de OpenAI con crédito, elegí uno de sus modelos y mandá un mensaje: responde y el cupo no baja. Con una clave inventada dice que no funciona. Borrala al terminar.
9. **Otro sitio:** tiene que responder `403` y `"error":"origen"`.

   ```bash
   curl -i -X POST https://TU-SITIO/api/chat -H "origin: https://otro.example" -H "content-type: application/json" -d "{}"
   ```

10. Prendé un plugin de los que vienen e instalá uno desde GitHub.
11. Mandá un comentario, leelo con el comando de arriba y borralo.
12. ★ Apagá las IAs gratis, comprobá el aviso y prendelas de nuevo.
13. Con el mismo chat abierto en dos pestañas, escribí en las dos: no se pierde nada.
14. ★ Al día siguiente, en `quantum`, **Settings**, **Triggers**, la limpieza figura como hecha. A la semana, `SELECT MIN(dia) FROM cupos` no tiene días de más.
