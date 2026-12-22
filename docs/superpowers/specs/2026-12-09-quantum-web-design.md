# Quantum 2: diseño

Fecha: 9 de diciembre de 2026. Autor del pedido: Juan Ignacio Manfredo.
Estado: aprobado por Juan el 9/12/2026, con cambios posteriores: se publica en Cloudflare
(él pidió que eligiera yo), se suman más IAs (sección 5.2) y, con la dirección de arte
aprobada el mismo día (cuarta página de muestra, `web/DISENO.md`), la interfaz sigue la
forma de trabajo de Claude, los plugins pasan a la etapa 1 y se suman las funciones de la
muestra (secciones 7.1, 7.6, 7.7, 7.10 y 8).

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
   GLM, Mistral, Llama, Gemma, GPT-OSS y FLUX (Workers AI), sin tope de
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
| Gemini (Google AI Studio) | **No** con clave de la casa (decisión de Juan del 22/12/2026) | Flash y Flash-Lite: imágenes, audio, video y PDF; leer páginas (URL context); voz (TTS) | Sus condiciones piden 18 años, no son para uso de consumo y no dejan ofrecer el plan gratis a personas del Espacio Económico Europeo, Suiza o el Reino Unido. Cada persona puede usar **su propia** clave de Google; sin facturación activada, Google puede usar lo que se escribe para mejorar sus productos. |
| Cloudflare Workers AI | Sí (10.000 "neuronas" por día para toda la app) | **Gemma 4, Mistral Small 3.1, Llama 4 Scout y GLM 4.7 Flash**, y GPT-OSS 20B y 120B como respaldo de Groq; imágenes con FLUX.1 Schnell, FLUX.2 Klein y Leonardo (Lucid Origin, Phoenix); Whisper | Uso comercial permitido. Costo aproximado por mensaje típico (1.500 tokens de entrada, 700 de salida): Gemma 4 33 neuronas, GLM 4.7 Flash 34, GPT-OSS 20B 47, Mistral 84, Llama 91, GPT-OSS 120B 96. Imagen FLUX.1 Schnell de 1024 px ~60. La voz Aura-2 en español es cara (~2.700 por cada 1.000 caracteres): no se usa con la clave de la casa. |
| NVIDIA (build.nvidia.com) | **No** con clave de la casa | Más de 80 modelos, MiniMax, FLUX 3 | Sus condiciones de prueba permiten **solo pruebas y evaluación, no producción**. Por eso no se usa la clave de Juan para el público: cada persona puede pegar **su propia** clave gratuita de NVIDIA. |
| Mistral (Europa), Cerebras | No con clave de la casa | Mistral Large y otros; Cerebras muy rápido | Planes gratis pensados para probar. Se ofrecen como clave propia. |
| Midjourney | No existe | — | No tiene API oficial. No se muestra en la app. |
| Claude, GPT, Gemini, video (Veo y otros) | No | — | Solo con clave propia (casi todas pagas). |

**Decisión del 22/12/2026:** Quantum sigue en el plan gratis de Cloudflare, así que las IAs de la casa son solo
las que andan ahí: 7 (GPT-OSS 20B y 120B y Qwen 3.8 en Groq; Gemma 4, Mistral Small 3.1, Llama 4 Scout y GLM 4.7
Flash en Cloudflare). Kimi K2.6 y K2.7 Code fueron retirados el 20/11/2026, y DeepSeek V4.1 Flash y GLM 5.3 piden
el plan pago. DeepSeek, Kimi y GLM grandes siguen con clave propia. MeloTTS también fue retirado ese día.

Los nombres exactos de modelos cambian seguido: se verifican al construir contra el
listado de modelos de cada proveedor y viven en **un solo archivo de configuración**.

### 5.3 Seguridad y privacidad
- Las claves de la casa viven solo como secretos del Worker en Cloudflare.
- Las claves propias viven solo en el navegador de la persona. Viajan por HTTPS a
  nuestra función, solo las que cada pedido puede usar, y la función las reenvía al proveedor. **Nunca** se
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
La forma de trabajo es la de Claude, con el diseño de Quantum (`web/DISENO.md`).
- **Barra lateral plegable** (botón y Ctrl+B; en celular, una capa que se abre encima):
  Nuevo chat, Buscar (paleta de comandos, Ctrl+K), Chats, Proyectos, Artefactos, Plugins y
  Tareas; chats agrupados en Fijados, uno por proyecto y Recientes; abajo, el cupo del día
  en un anillo y el menú con Configuración, Idioma, Atajos, Novedades, Ayuda, Términos y
  Privacidad.
- **Barra de arriba**: título del chat con su menú, vistas **Normal**, **Detallada** (muestra
  cómo pensó, modelo, proveedor y tiempo) y **Enfoque** (solo la conversación) y Compartir.
- **Inicio**: átomo 3D, título, caja de escribir en el centro (baja sola al mandar),
  sugerencias y las IAs disponibles.
- **Caja de escribir**: **+** (adjuntar, captura, herramientas, modo plan y plugins),
  comandos con `/`, selector de IA (Auto, las gratis, las de tu clave y "Agregá tu clave"),
  dictar y mandar (que pasa a "detener" mientras responde).
- **Conversación**: por respuesta, chip con la IA y el motivo ("por qué" abre la cadena de
  Auto), copiar, leer en voz alta, me gusta o no, reintentar con otra IA, comparar, anclar,
  ramificar en un chat nuevo, archivar y eliminar con deshacer. Por mensaje propio: editar
  (crea una rama, con flechas para recorrerlas) y copiar.
- **Menú por chat**: fijar, marcar como leído o no leído, cambiar nombre, compartir,
  copiar, mover a proyecto, continuar como proyecto nuevo, abrir en otra ventana, enviar
  comentarios, archivar y eliminar.
- **Panel de artefactos** a la derecha: el código y los archivos que arma la IA, con copiar,
  descargar y abrir en otra ventana.
- **Páginas**: Chats (con búsqueda), Proyectos (instrucciones, archivos y chats),
  Artefactos, Plugins (tienda), Términos, Privacidad y Cómo funciona.
- **Configuración**: General (idioma, tema, vista al abrir, voz, mandar con Enter), Modelos
  y claves (Tus claves), Atajos, Privacidad y datos (archivados, exportar, borrar todo) y
  Novedades.
- **Bienvenida** la primera vez, con la aceptación de Términos y Privacidad.
- **Conversación compartida**: página de solo lectura (etapa 4).

### 7.2 Modo Auto
Elige el modelo según el pedido y lo muestra en un chip ("Respondió Qwen 3.8 · porque
mandaste una imagen"), con un toque para reintentar con otro. Reglas, en orden:
1. Si hay una imagen adjunta: Qwen 3.8 en Groq. Audio: Whisper en Groq. Video y PDF: a definir
   en la etapa 2 (sin Gemini de la casa); con clave propia de Google, Gemini.
2. Si pide crear una imagen: FLUX.
3. Si hay un plugin o la búsqueda web activos: GPT-OSS 120B en Groq.
4. Código: con clave propia de un proveedor que Auto use, su modelo; si no, Qwen 3.8, GPT-OSS 120B y
   GLM 4.7 Flash. Razonar: GPT-OSS 120B, Qwen 3.8 y GLM 4.7 Flash.
5. Resto: GPT-OSS 20B (rápido), Gemma 4 y GLM 4.7 Flash.
Si Groq no puede con un GPT-OSS, responde el mismo modelo en Cloudflare, y la respuesta dice dónde anduvo.
Auto decide solo con reglas, también con los mensajes de largo medio (cambio del 22/12/2026: la
llamada a un modelo que clasificaba gastaba de la capacidad de todas las personas). Si un proveedor falla o se queda sin cupo, Auto pasa al siguiente sin que la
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
- Escuchar la respuesta: las voces del navegador (MeloTTS, en Cloudflare, fue retirado el 20/11/2026).
- Crear imágenes: FLUX.1 Schnell y FLUX.2 Klein en Cloudflare con clave de la casa (Leonardo
  con cupo chico, porque cuesta ~10 veces más); con clave propia, los pagos de 7.8. Se pueden
  descargar.

### 7.5 Herramientas incluidas
- Búsqueda en internet y ejecución de código (herramientas que Groq corre en sus servidores).
- Leer una página web que la persona pega (a definir en su etapa: ya no hay Gemini de la casa).

### 7.6 Plugins (habilidades)
Un plugin es un paquete de instrucciones que le enseña a la IA a hacer algo mejor: un
`SKILL.md` con nombre, descripción ("cuándo usarlo") e instrucciones, el mismo formato de
las skills de Claude. Funciona con cualquier modelo porque se suma a lo que la IA lee.
Hay tres formas de tenerlos:
- **El paquete de Quantum**, escrito para esta app y preinstalado: Estudio (tutor paso a
  paso, fichas y examen de práctica, resumen y mapa conceptual), Comprensión (explicámelo
  simple, leer un texto difícil), Código (depurador, revisor, planificar antes de programar,
  explicar código), Diseño (interfaces web, marca y paletas), Escritura (mails y mensajes,
  corrector de estilo, informes), Datos (planillas y fórmulas) y Trabajo (presentaciones,
  modo plan).
- **Desde GitHub**: se pega el link de un repositorio; Quantum lo lee, encuentra sus
  `SKILL.md` (y los comandos de los plugins de Claude Code), muestra qué trae, su licencia y
  qué partes no puede usar, y se instala con un toque. Solo se usa el texto de las
  instrucciones: los scripts, hooks y herramientas que dependen de Claude Code se ignoran y
  se avisa.
- **Creados por la persona**: un editor con nombre, cuándo usarlo e instrucciones, y un
  botón "Ayudame a escribirlo" que le pide a la IA un borrador. Se pueden exportar e
  importar como `.md`.
Se usan desde el **+**, con `/nombre` o cuando Auto sugiere uno porque el pedido coincide
con su descripción (lo sugiere, no lo activa solo). Se guardan en el navegador. El texto de
un plugin de terceros es contenido no confiable: se muestra antes de instalar, tiene tope de
tamaño y nunca ve las claves.

### 7.7 Plugins con servicios (MCP)
- Un servidor MCP remoto (la norma que usan Claude y ChatGPT) suma herramientas: buscar en
  Notion, leer documentación, etc. Se instala pegando su dirección y, si hace falta, una
  clave del servicio. Etapa 3.
- Se ejecutan con el soporte de MCP remoto de Groq. Cuando hay uno activo, Auto usa un
  modelo de Groq que lo soporte.

### 7.8 Claves propias y cupo
- Proveedores con clave propia, por grupo (cada uno con su link para sacar la clave y una
  línea de qué desbloquea; el constructor verifica que cada API exista y funcione, y saca
  de la lista la que no):
  - **Texto:** OpenAI (GPT), Anthropic (Claude), Google (Gemini, gratis o pago), xAI (Grok), DeepSeek,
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
  dictado por día. Además, un presupuesto diario global de neuronas: cada IA de Cloudflare reserva las
  suyas y, cuando se terminan, cuenta como llena por hoy. Si no hay lugar en ninguna, Quantum avisa que la
  capacidad gratis es de todas las personas juntas y no descuenta el mensaje. Con clave propia no hay cupo de la casa para ese proveedor.
- Topes que cuidan esa capacidad compartida (22/12/2026): 60 pedidos por día a las IAs de la casa, que no
  se devuelven aunque se devuelva el mensaje; 1.500 neuronas por persona y por día, de las 9.000 de todas, que no
  se devuelven si se corta con la IA de Cloudflare ya trabajando;
  unos 10 pedidos por minuto; y un freno, `IAS_GRATIS=apagadas`, que apaga las IAs de la casa y deja andar
  las claves propias. Una persona es su IPv4 o su red /64 de IPv6. Los POST salen solo de la propia página.
- Largo de lo que recibe la IA: hasta 48.000 caracteres de mensajes; en Groq, 18.000 en total, porque su plan
  gratis deja 8.000 tokens por minuto. Un mensaje que no entra entero en Groq va primero a Cloudflare.
- Tope de largo de respuesta: 2.048 tokens con claves de la casa y 8.192 con clave propia (4.096 en Groq).
  Tope de tamaño de adjuntos con claves de la casa.

### 7.9 Compartir
- "Compartir" sube una copia de la conversación (sin claves ni adjuntos pesados) a
  D1 y devuelve un link difícil de adivinar. Antes avisa que cualquiera con el
  link la puede ver. Quien compartió puede borrar el link desde el chat.

### 7.10 Funciones nuevas (*propuesta mía*)
- **Comparar**: la misma pregunta a dos modelos más, lado a lado, y quedarse con la mejor.
  Cada respuesta gasta un mensaje del cupo.
- **Por qué esta IA**: el motivo del chip abre qué tipo de pedido detectó Auto y la cadena
  de IAs de respaldo.
- **Comandos con `/`**: activar modo plan, plugins y herramientas desde la caja.
- **Modo plan**: antes de una tarea larga, la IA propone los pasos y espera que se aprueben.
- **Plantillas de trabajo**: arranques de un toque (corregir código, mejorar un mail,
  armar una paleta, resumir un PDF, tirar ideas).
- **Lienzo**: cuando la IA escribe HTML, CSS o SVG, se ve funcionando al costado en un
  marco aislado, se puede editar y descargar.
- **Exportar** una conversación a Markdown.

### 7.11 Términos, privacidad y "Cómo funciona"
Qué es Quantum y para qué sirve; qué IAs usa; límites diarios; qué se guarda y dónde
(navegador, links compartidos); que con una clave propia de Google sin facturación, Google puede usar lo que
se escribe; no pegar datos confidenciales; que la IA se puede equivocar; reglas de uso;
cómo borrar todo. Aclaración: es un proyecto personal y no es asesoramiento legal.
Edad mínima para usar Quantum: 18 años (decisión de Juan del 22/12/2026, porque lo exigen
algunas de las empresas de IA). Se confirma en la Bienvenida y no se comprueba.

### 7.12 Diseño visual
Aprobado por Juan el 9/12/2026: `web/DISENO.md` (tesis, marca, tokens y reglas) y la página
de muestra en `docs/diseno/propuesta-aprobada.html`. Laboratorio de luz: luz que sigue al
puntero, luz ambiente del color de la IA que responde, átomo 3D en el inicio y una Q de
órbita como logo. Requisitos fijos: primero celular, modo claro y oscuro, accesible con
teclado y lector de pantalla, movimiento que respete "reducir movimiento".

### 7.13 Mudanza
- Cuando la nueva esté en línea, Juan pasa la app de Streamlit a privada desde su panel.
- Portafolio: la versión B (pública, en manfredojuanignacio08-prog.github.io) y la A (privada,
  repo `portafolio-privado`) se actualizan las dos: botón "Abrir Quantum" al link nuevo,
  capturas nuevas, texto y tecnologías actualizados.
- README del repo con las dos versiones.

## 8. Etapas

Cada etapa termina publicada y probada en el link nuevo.
1. **Base**: identidad visual aprobada; la app con la forma de trabajo de Claude (barra,
   vistas, menús, panel de artefactos, paleta, Configuración); chat con streaming, Auto,
   "por qué", comparar y comandos con `/`; historial, ramas y proyectos; claves propias y
   cupo; plugins (paquete de Quantum, desde GitHub y creados por la persona) y modo plan;
   Bienvenida, Términos, Privacidad y Cómo funciona.
2. **Archivos, voz e imágenes**: adjuntos, dictado, modo voz, crear imágenes, artefactos
   vivos (HTML y SVG que se ven funcionando en un marco aislado).
3. **Herramientas**: búsqueda web, ejecución de código, leer páginas, plugins MCP, tareas
   en segundo plano y programadas, IA del navegador cuando el cupo se termina (si el
   navegador la tiene).
4. **Compartir**: links de solo lectura, exportar a Markdown, plantillas.
5. **Cierre**: inglés y portugués, Streamlit a privado, portafolio A y B, README.
Opcional después: videos con clave propia.

## 9. Lo que tiene que hacer Juan (yo lo guío paso a paso)
- Crear la cuenta gratis de Cloudflare.
- En Cloudflare: crear la app conectando el repo `Chatbot` de GitHub, con carpeta `web`,
  cargar la clave de Groq como secreto y elegir el nombre (queda en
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
