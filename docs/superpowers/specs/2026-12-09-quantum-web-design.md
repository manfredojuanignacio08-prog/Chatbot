# Quantum 2: diseño

Fecha: 9 de diciembre de 2026. Autor del pedido: Juan Ignacio Manfredo.
Estado: aprobado por Juan el 9/12/2026, con dos cambios posteriores: se publica en Cloudflare
(él pidió que eligiera yo) y se suman más IAs (sección 5.2).

## 1. Qué es y por qué

Quantum hoy es un chat en Python con Streamlit que habla con modelos de Groq
(`main.py`, 90 líneas, en vivo en `quantumchat.streamlit.app`). Es una caja vacía:
un selector de modelo y una conversación que se pierde al cerrar.

Juan quiere convertirlo en una IA "como las de hoy": varias IAs por detrás, que elija
sola la mejor para cada pedido, historial, proyectos, herramientas instalables
(skills y plugins), adjuntar imágenes y audio, compartir, y un diseño mucho mejor.
Tiene que funcionar gratis, con claves gratuitas, y dejar que cada persona sume su
propia clave (gratis o paga) para tener más cupo o modelos pagos.

## 2. Para quién

Gente común que usa la IA para sacar trabajo del día a día, de complejidad baja a
media: corregir un código, tirar ideas, una tarea de diseño simple, resumir un PDF,
mejorar un texto. **No** es para empresas grandes. Es público, se abre desde el
portafolio de Juan y desde un link, sin crear cuenta.

## 3. Objetivos, no objetivos y anti-objetivos

**Objetivos**
- Chat con respuesta en vivo, que se sienta rápido y prolijo en celular y en compu.
- Varias IAs gratis por detrás, modo **Auto** que elige y explica por qué, y elección manual.
- Historial y **proyectos** (agrupar chats, con instrucciones y archivos propios).
- **Claves propias** bien visibles: cualquiera puede sumar la suya, gratis o paga.
- Adjuntar imágenes, PDF y audio; dictar con la voz; escuchar las respuestas; crear imágenes.
- **Skills** y **plugins** instalables, con una tienda por categorías y varios ya instalados.
- **Compartir** una conversación con un link de solo lectura.
- Términos, condiciones y privacidad en palabras simples.

**No objetivos (esta versión)**
- Controlar el escritorio de la persona (una web no puede; haría falta un programa instalado).
- Hacer clics en páginas por la persona (navegador remoto).
- Crear videos con las claves de la casa (no hay opción gratis que sirva). Queda para
  una etapa opcional con clave propia.
- Cuentas de usuario, pagos, planes, panel de administración.
- Otros idiomas además del español rioplatense.

**Anti-objetivos (aunque funcione, sería un fracaso si…)**
- Se filtra una clave: la de Juan en el código o en el navegador, o la de un usuario en
  nuestros registros o almacenamiento.
- Se ve como una plantilla genérica de chat de IA o como Streamlit maquillado.
- Un desconocido agota en minutos el cupo gratis de todos.
- Se usa una IA gratis en contra de sus condiciones (ver 5.2, NVIDIA).
- Promete cosas que no hace (por ejemplo, mostrar "Midjourney" o "controla tu PC").

## 4. Enfoques que se consideraron

1. **Seguir en Streamlit, rediseñado.** Conserva Python y el link. Descartado: la
   estructura de pantalla es fija, cada clic recarga todo, la app se duerme sin uso, y
   historial en el navegador y links para compartir requieren parches.
2. **Web app propia en Netlify.** Página hecha a medida (HTML, CSS y JavaScript) más
   funciones de Netlify que guardan las claves y hablan con las IAs. Diseño libre, rápida,
   no se duerme, mismo lugar que A Punto, Saldado y Ambientes. Costo: deja Python, cambia
   el link, cada respuesta en streaming tiene tope de 60 s, y para las IAs de Cloudflare
   haría falta igual una cuenta de Cloudflare.
3. **La misma web app propia, en Cloudflare (elegido).** Juan eligió la web app propia y
   después pidió que yo decidiera entre Netlify y Cloudflare. Cloudflare gana porque la
   cuenta ya hacía falta para las imágenes y, con ella, la app accede **directo y gratis** a
   DeepSeek, Kimi, GLM, Qwen, Mistral, Llama, Gemma y FLUX (Workers AI), sin tope de
   tiempo por respuesta, con base de datos y almacenamiento gratis para cupos y links
   compartidos. Costo: una plataforma nueva para Juan.

## 5. Restricciones

### 5.1 Plataforma
- Cloudflare Workers, plan gratis: un Worker sirve la página (archivos estáticos) y la API.
  Límites del plan gratis: 100.000 pedidos por día y **10 ms de CPU por pedido** (esperar a
  otra API no cuenta, así que el streaming se reenvía casi sin procesar). Sin tope de tiempo
  mientras la persona siga conectada.
- Workers AI por "binding" (sin token en el código): **10.000 neuronas por día gratis**,
  compartidas por toda la app (ver costos en 5.2).
- Datos del lado del servidor: D1 (base SQLite) para cupos y links compartidos. KV no sirve
  para contar cupos (solo 1.000 escrituras por día en el plan gratis).
- Sin paso de compilación ni dependencias de npm en producción (como las otras apps de
  Juan): HTML, CSS y JavaScript con módulos. El Worker llama a las APIs con `fetch`.
  `wrangler` se usa solo para publicar. Librerías chicas del navegador (Markdown,
  sanitizado, resaltado de código) van copiadas dentro del repo, no desde un CDN.
- Todo el código nuevo vive en la carpeta `web/` del repo `manfredojuanignacio08-prog/Chatbot`.
  La versión 1 en Python queda en la raíz como historia. Cloudflare publica desde `web/`
  conectado a GitHub (cada push a `main` publica).

### 5.2 IAs gratis y sus condiciones (verificado el 9/12/2026)
| Proveedor | Gratis con clave de la casa | Para qué | Condición importante |
|---|---|---|---|
| Groq | Sí | GPT-OSS 20B y 120B (rápidos, con búsqueda web y ejecución de código), Qwen 3.8 27B (entiende imágenes), Whisper (voz a texto), plugins MCP remotos (beta, Responses API) | Cupo por modelo y por día. Llama ya no está en el plan gratis. |
| Gemini (Google AI Studio) | Sí | Flash y Flash-Lite: imágenes, audio, video y PDF; leer páginas (URL context); voz (TTS) | En el plan gratis Google puede usar lo que se escribe para mejorar sus productos. Verificar si las condiciones limitan servir a usuarios de la UE, el Reino Unido o Suiza. Crear imágenes (Nano Banana) **no** es gratis. |
| Cloudflare Workers AI | Sí (10.000 "neuronas" por día para toda la app) | **DeepSeek V4 Flash y V4 Pro, Kimi K2.6 y K2.7 Code, GLM 5.3 y 5.3 Flash, Qwen 3.8, Mistral Small 3.1, Llama 4 Scout, Gemma 4, GPT-OSS**; imágenes con FLUX.1 Schnell, FLUX.2 Klein y Leonardo (Lucid Origin, Phoenix); voz MeloTTS; Whisper | Uso comercial permitido. Costo aproximado por mensaje típico (1.500 de entrada, 700 de salida): GLM 5.3 Flash ~50 neuronas, DeepSeek V4.1 Flash ~120, Kimi K2.6 ~390, DeepSeek V4 Pro ~430. Imagen FLUX.1 Schnell de 1024 px ~60. La voz Aura-2 en español es cara (~2.700 por cada 1.000 caracteres): no se usa con la clave de la casa. |
| NVIDIA (build.nvidia.com) | **No** con clave de la casa | Más de 80 modelos, MiniMax, FLUX 3 | Sus condiciones de prueba permiten **solo pruebas y evaluación, no producción**. Por eso no se usa la clave de Juan para el público: cada persona puede pegar **su propia** clave gratuita de NVIDIA. |
| Mistral (Europa), Cerebras | No con clave de la casa | Mistral Large y otros; Cerebras muy rápido | Planes gratis pensados para probar. Se ofrecen como clave propia. |
| Midjourney | No existe | — | No tiene API oficial. No se muestra en la app. |
| Claude, GPT, Gemini Pro, video (Veo y otros) | No | — | Solo con clave propia (pagas). |

Los nombres exactos de modelos cambian seguido: se verifican al construir contra el
listado de modelos de cada proveedor y viven en **un solo archivo de configuración**.

### 5.3 Seguridad y privacidad
- Las claves de la casa viven solo como secretos del Worker en Cloudflare.
- Las claves propias viven solo en el navegador de la persona. Viajan por HTTPS a
  nuestra función en cada pedido y la función las reenvía al proveedor. **Nunca** se
  guardan ni se escriben en registros. Hay un botón para borrarlas.
- Política de seguridad de contenido estricta, sin scripts en línea; todo el Markdown
  que llega de una IA se sanitiza antes de mostrarse.
- No se guardan conversaciones del lado del servidor, salvo las que la persona decide
  compartir. Sin analíticas ni rastreadores.

### 5.4 Licencias
- Las skills preinstaladas que vienen de plugins de terceros se incluyen solo si su
  licencia lo permite (MIT, Apache 2.0 o similar), con el aviso de licencia y el autor.
  Candidatas con licencia MIT ya confirmada en los plugins que instaló Juan: Superpowers,
  Genjutsu, Emil, Agent Protocols. Revisar una por una el resto (Frontend Design, Modern
  Web Guidance, Motion Design, y las de repositorios públicos de GitHub).

## 6. Lo que decidió Juan

- Web app propia (enfoque 2). Sobre dónde publicarla, Juan pidió que decidiera yo:
  Cloudflare (enfoque 3, ver sección 4).
- Varias IAs gratis, modo Auto que elige y también elección manual.
- Sumar marcas conocidas de China, Europa y Estados Unidos (DeepSeek, Kimi, Qwen y otras).
- Historial, proyectos, compartir, tienda de skills y plugins por categorías (diseño,
  código, imágenes y video, audio, entre otras), con varias ya instaladas, incluidas las
  que él fue instalando desde GitHub (no los conectores).
- Que cada persona pueda agregar sus claves, gratis o pagas, y que **se note** que puede.
- Cupo diario por persona.
- Aviso de privacidad y una página de términos y condiciones que explique qué es la
  página y cuáles son sus límites.
- El Quantum viejo de Streamlit pasa a privado y el nuevo queda público. El portafolio
  (versiones A y B) apunta al nuevo.

## 7. Diseño

### 7.1 Pantallas
- **Chat**: barra lateral con proyectos y chats (buscador, fijar, renombrar, borrar);
  área de conversación; caja de escritura con adjuntar, dictar, elegir modelo y
  herramientas activas.
- **Selector de modelo**: "Auto" arriba. Debajo, modelos agrupados por empresa con una
  línea de "para qué es bueno", marca de "gratis" o "necesita tu clave", y lo que acepta
  (texto, imágenes, audio, PDF).
- **Tienda** (skills y plugins): categorías Diseño, Código, Imágenes y video, Audio,
  Investigación, Trabajo y escritura. Instaladas, recomendadas e "instalar desde link".
- **Tus claves**: un lugar por proveedor, con link a dónde sacar cada clave, aviso de
  qué se desbloquea y un indicador del cupo gratis que queda hoy.
- **Conversación compartida**: página de solo lectura.
- **Cómo funciona, Términos y Privacidad**: páginas en palabras simples.

### 7.2 Modo Auto
Elige el modelo según el pedido y lo muestra en un chip ("Respondió Qwen 3.8 · porque
mandaste una imagen"), con un toque para reintentar con otro. Reglas, en orden:
1. Si hay imagen, audio, video o PDF adjunto: Gemini (o Qwen 3.8 en Groq si Gemini no
   tiene cupo).
2. Si pide crear una imagen: FLUX.
3. Si hay un plugin o la búsqueda web activos: GPT-OSS 120B en Groq.
4. Código: el mejor modelo de código disponible para esa persona (con clave propia de
   NVIDIA, DeepSeek o Qwen grande; si no, GPT-OSS 120B).
5. Resto: GPT-OSS 20B (rápido).
Cuando la regla no alcanza, un modelo rápido clasifica el pedido en una sola llamada
corta. Si un proveedor falla o se queda sin cupo, Auto pasa al siguiente sin que la
persona tenga que hacer nada, y lo avisa en el chip.

### 7.3 Historial y proyectos
- Todo se guarda en el navegador (IndexedDB): chats, proyectos, archivos adjuntos.
- Un proyecto tiene nombre, instrucciones propias que se suman a cada chat suyo, archivos
  de referencia y sus chats.
- Exportar e importar todo en un archivo, para pasar de una compu a otra o hacer copia.
- Aviso claro: "se guarda en este navegador; si borrás los datos del navegador, se pierde".

### 7.4 Archivos y voz
- Adjuntar imágenes, PDF y audio (con tamaño máximo visible).
- Dictar: graba en el navegador y pasa a texto con Whisper (Groq).
- Escuchar la respuesta: voz de Gemini (TTS, gratis); si Gemini no tiene cupo, MeloTTS en
  Cloudflare.
- Crear imágenes: FLUX.1 Schnell y FLUX.2 Klein en Cloudflare con clave de la casa (Leonardo
  con cupo chico, porque cuesta ~10 veces más); con clave propia, los pagos de 7.8. Se pueden
  descargar.

### 7.5 Herramientas incluidas
- Búsqueda en internet y ejecución de código (herramientas que Groq corre en sus servidores).
- Leer una página web que la persona pega (Gemini, URL context).

### 7.6 Skills
- Una skill es un paquete de instrucciones (un `SKILL.md` con nombre y descripción).
- Se instala pegando el link de GitHub; la función trae el archivo, controla el tamaño y
  lo guarda en el navegador. Se puede activar a mano o dejar que Auto la sume cuando su
  descripción coincide con el pedido.
- Las preinstaladas se adaptan: se quitan las partes que dependen de Claude Code
  (ejecutar comandos, subagentes, herramientas que Quantum no tiene).

### 7.7 Plugins
- Un plugin es un servidor MCP remoto (la misma norma que usan Claude y ChatGPT). Se
  instala pegando su dirección y, si hace falta, una clave del servicio.
- Se ejecutan con el soporte de MCP remoto de Groq. Cuando hay un plugin activo, Auto usa
  un modelo de Groq que lo soporte.
- La tienda trae algunos ya probados y gratis (por ejemplo, documentación de librerías
  para código). El constructor verifica cada uno antes de incluirlo.

### 7.8 Claves propias y cupo
- Proveedores con clave propia, por grupo (cada uno con su link para sacar la clave y una
  línea de qué desbloquea; el constructor verifica que cada API exista y funcione, y saca
  de la lista la que no):
  - **Texto:** OpenAI (GPT), Anthropic (Claude), Google (Gemini pago), xAI (Grok), DeepSeek,
    Moonshot (Kimi), Z.ai (GLM), Alibaba (Qwen), MiniMax, Mistral, Cohere, Perplexity
    (respuestas con búsqueda).
  - **Muchos modelos con una sola clave:** OpenRouter, NVIDIA, Groq propia, Cerebras,
    Together, Fireworks, Hugging Face.
  - **Imágenes:** Black Forest Labs (FLUX Pro), Ideogram (texto dentro de imágenes),
    Stability AI, Leonardo, Google (Nano Banana), OpenAI.
  - **Video** (etapa opcional): Google (Veo), Runway, Luma, MiniMax (Hailuo), fal.ai (Kling y otros).
  - **Audio:** ElevenLabs (voces y música).
- La mayoría usa el formato de OpenAI, así que comparten un mismo adaptador; Anthropic,
  imágenes y video llevan adaptadores propios.
- Botón "Agregá tu clave" siempre visible; aviso cuando se termina el cupo gratis, con
  el atajo para sumar una clave.
- Cupo con claves de la casa, por persona y por día (contado por IP, guardado en D1).
  Valores iniciales (*decisión mía*, ajustables): 40 mensajes, 10 imágenes y 10 minutos de
  dictado por día; de esos mensajes, como mucho 5 con los modelos "pesados" de Cloudflare
  (Kimi, DeepSeek Pro, GLM 5.3). Además, un presupuesto diario global de neuronas: cuando
  se gasta, esos modelos se muestran como "sin cupo hoy, usá tu clave" y Auto usa los de
  Groq y Gemini. Con clave propia no hay cupo de la casa para ese proveedor.
- Tope de largo de respuesta y de tamaño de adjuntos con claves de la casa.

### 7.9 Compartir
- "Compartir" sube una copia de la conversación (sin claves ni adjuntos pesados) a
  D1 y devuelve un link difícil de adivinar. Antes avisa que cualquiera con el
  link la puede ver. Quien compartió puede borrar el link desde el chat.

### 7.10 Funciones nuevas (*propuesta mía*)
- **Comparar**: la misma pregunta a dos o tres modelos, lado a lado, y elegir la mejor.
- **Plantillas de trabajo**: arranques de un toque (corregir código, mejorar un mail,
  armar una paleta, resumir un PDF, tirar ideas).
- **Lienzo**: cuando la IA escribe HTML, CSS o SVG, se ve funcionando al costado en un
  marco aislado, se puede editar y descargar.
- **Exportar** una conversación a Markdown.

### 7.11 Términos, privacidad y "Cómo funciona"
Qué es Quantum y para qué sirve; qué IAs usa; límites diarios; qué se guarda y dónde
(navegador, links compartidos); que en el plan gratis de Gemini Google puede usar lo que
se escribe; no pegar datos confidenciales; que la IA se puede equivocar; reglas de uso;
cómo borrar todo. Aclaración: es un proyecto personal y no es asesoramiento legal.

### 7.12 Diseño visual
Lo define una etapa de dirección de arte con una página de muestra que Juan aprueba antes
de construir pantallas (mismo método que el portafolio). Requisitos fijos: primero
celular, modo claro y oscuro, accesible con teclado y lector de pantalla, movimiento que
respete "reducir movimiento", nada de estética genérica de "chat de IA".

### 7.13 Mudanza
- Cuando la nueva esté en línea, Juan pasa la app de Streamlit a privada desde su panel.
- Portafolio: la versión B (pública, en manfredojuanignacio08-prog.github.io) y la A (privada,
  repo `portafolio-privado`) se actualizan las dos: botón "Abrir Quantum" al link nuevo,
  capturas nuevas, texto y tecnologías actualizados.
- README del repo con las dos versiones.

## 8. Etapas

Cada etapa termina publicada y probada en el link nuevo.
1. **Base**: identidad visual aprobada; chat con streaming (Groq y Gemini); Auto y
   selector; historial y proyectos; claves propias; cupo; Términos, Privacidad y Cómo
   funciona.
2. **Archivos y voz**: adjuntos, dictado, escuchar respuestas, crear imágenes.
3. **Herramientas**: búsqueda web, código, leer páginas, skills (preinstaladas e
   instalables), plugins MCP, tienda.
4. **Compartir y funciones nuevas**: links, Comparar, Plantillas, Lienzo, Exportar.
5. **Cierre**: Streamlit a privado, portafolio A y B, README.
Opcional después: videos con clave propia.

## 9. Lo que tiene que hacer Juan (yo lo guío paso a paso)
- Crear la clave de Gemini en Google AI Studio.
- Crear la cuenta gratis de Cloudflare.
- En Cloudflare: crear la app conectando el repo `Chatbot` de GitHub, con carpeta `web`,
  cargar las claves de Groq y Gemini como secretos y elegir el nombre (queda en
  `<nombre>.<subdominio>.workers.dev`).
- Al final: pasar la app de Streamlit a privada.
Nadie le pide las claves por chat; se cargan directamente en Cloudflare.

## 10. Lo que queda a criterio del constructor
- Estructura de archivos dentro de `web/`, nombres de funciones y rutas.
- Qué librerías chicas copiar para Markdown, sanitizado y resaltado de código.
- Cómo probar sin claves reales (proveedor simulado en local) y qué se prueba recién en
  el sitio publicado.
- La lista final de modelos por proveedor, skills y plugins preinstalados, tras
  verificarlos.
- Ajustar los valores de cupo si las cuentas gratis de los proveedores lo piden.

## 11. Riesgos
- Los planes gratis cambian seguido: un modelo o un cupo puede desaparecer. Mitigación:
  configuración en un solo archivo y Auto con plan B.
- El MCP remoto de Groq está en beta.
- El cupo por IP es aproximado (redes compartidas, VPN).
- 10 ms de CPU por pedido en el plan gratis de Workers: el Worker tiene que reenviar el
  streaming sin transformarlo token por token; el armado de cada respuesta se hace en el navegador.
- Las 10.000 neuronas diarias de Workers AI se comparten entre todos: los modelos grandes de
  Cloudflare son un extra limitado, no la base.
