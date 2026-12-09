# Quantum 2: diseño

Fecha: 9 de diciembre de 2026. Autor del pedido: Juan Ignacio Manfredo.
Estado: borrador para aprobar.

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
2. **Web app propia en Netlify (elegido por Juan).** Página hecha a medida (HTML, CSS y
   JavaScript) más funciones de Netlify que guardan las claves y hablan con las IAs.
   Diseño libre, rápida, no se duerme, mismo lugar que A Punto, Saldado y Ambientes.
   Costo: deja Python, cambia el link, cada respuesta en streaming tiene tope de 60 s.
3. **Lo mismo en Cloudflare.** Imágenes integradas y sin tope por respuesta, pero es
   otra cuenta y otra plataforma que Juan no usa. Descartado por eso.

## 5. Restricciones

### 5.1 Plataforma
- Netlify, plan gratis. Funciones con streaming: tope de **60 s** por ejecución y 20 MB
  por respuesta. Netlify Blobs para guardar datos del lado del servidor.
- Sin paso de compilación ni dependencias de npm en producción (como las otras apps de
  Juan): HTML, CSS y JavaScript con módulos. Las funciones llaman a las APIs con `fetch`.
  Librerías chicas del lado del navegador (Markdown, sanitizado, resaltado de código)
  van copiadas dentro del repo, no desde un CDN en tiempo de ejecución.
- Todo el código nuevo vive en la carpeta `web/` del repo `manfredojuanignacio08-prog/Chatbot`.
  La versión 1 en Python queda en la raíz como historia. Netlify usa `web/` como carpeta base.

### 5.2 IAs gratis y sus condiciones (verificado el 9/12/2026)
| Proveedor | Gratis con clave de la casa | Para qué | Condición importante |
|---|---|---|---|
| Groq | Sí | GPT-OSS 20B y 120B (rápidos, con búsqueda web y ejecución de código), Qwen 3.8 27B (entiende imágenes), Whisper (voz a texto), plugins MCP remotos (beta, Responses API) | Cupo por modelo y por día. Llama ya no está en el plan gratis. |
| Gemini (Google AI Studio) | Sí | Flash y Flash-Lite: imágenes, audio, video y PDF; leer páginas (URL context); voz (TTS) | En el plan gratis Google puede usar lo que se escribe para mejorar sus productos. Verificar si las condiciones limitan servir a usuarios de la UE, el Reino Unido o Suiza. Crear imágenes (Nano Banana) **no** es gratis. |
| Cloudflare Workers AI | Sí (10.000 "neuronas" por día) | Crear imágenes con FLUX | Solo se usa para imágenes. Requiere cuenta de Cloudflare de Juan. |
| NVIDIA (build.nvidia.com) | **No** con clave de la casa | DeepSeek, Kimi, GLM, MiniMax, Qwen grandes, FLUX 3 | Sus condiciones de prueba permiten **solo pruebas y evaluación, no producción**. Por eso no se usa la clave de Juan para el público: cada persona puede pegar **su propia** clave gratuita de NVIDIA. |
| Midjourney | No existe | — | No tiene API oficial. No se muestra en la app. |
| Claude, GPT, Gemini Pro, video (Veo y otros) | No | — | Solo con clave propia (pagas). |

Los nombres exactos de modelos cambian seguido: se verifican al construir contra el
listado de modelos de cada proveedor y viven en **un solo archivo de configuración**.

### 5.3 Seguridad y privacidad
- Las claves de la casa viven solo en variables de entorno de Netlify.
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

- Web app propia en Netlify (enfoque 2).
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
- Escuchar la respuesta: voz de Gemini (TTS).
- Crear imágenes: FLUX en Cloudflare con clave de la casa; FLUX 3 en NVIDIA o modelos
  pagos con clave propia. Se pueden descargar.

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
- Proveedores con clave propia: NVIDIA, OpenRouter, OpenAI, Anthropic (Claude), Google
  (Gemini pago), DeepSeek, Mistral. Cada uno con su link para sacar la clave.
- Botón "Agregá tu clave" siempre visible; aviso cuando se termina el cupo gratis, con
  el atajo para sumar una clave.
- Cupo con claves de la casa, por persona y por día (contado por IP, guardado en Netlify
  Blobs). Valores iniciales (*decisión mía*, ajustables): 40 mensajes, 10 imágenes y
  10 minutos de dictado por día. Con clave propia no hay cupo de la casa para ese proveedor.
- Tope de largo de respuesta y de tamaño de adjuntos con claves de la casa.

### 7.9 Compartir
- "Compartir" sube una copia de la conversación (sin claves ni adjuntos pesados) a
  Netlify Blobs y devuelve un link difícil de adivinar. Antes avisa que cualquiera con el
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
- Portafolio, versiones A y B: botón "Abrir Quantum" al link nuevo, capturas nuevas,
  texto y tecnologías actualizados.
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
- Crear la cuenta gratis de Cloudflare y un token de Workers AI (solo para imágenes).
- En Netlify: importar el repo `Chatbot` desde GitHub, con carpeta base `web`, y cargar
  las claves como variables de entorno. Elegir el nombre del sitio.
- Al final: pasar la app de Streamlit a privada.
Nadie le pide las claves por chat; se cargan directamente en Netlify.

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
- El plan gratis de Netlify tiene límites mensuales de uso de funciones.
