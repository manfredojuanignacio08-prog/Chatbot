# Quantum: identidad visual aprobada

Aprobada por Juan el 9 de diciembre de 2026, sobre la cuarta página de muestra.
Copia de esa página: `docs/diseno/propuesta-aprobada.html`. Es una **referencia visual**:
se mira para saber cómo se ve y cómo se mueve, pero el código de la app se escribe de nuevo,
limpio, con los tokens de `public/css/tokens.css`. No se copia su HTML ni su JS tal cual.

## Tesis

**Visual.** Quantum es un laboratorio de luz. Fondo blanco y tinta azul noche para todo lo
que se lee y se toca; cada IA es un color del espectro. La luz es el material: el puntero
ilumina lo que toca, la conversación se tiñe suave con el color de la IA que responde, un
resplandor del espectro sale por debajo de la caja de escribir y, en el inicio, una mesa de
puntos se enciende alrededor del puntero. El átomo 3D recibe; la Q de órbita firma todo lo chico.

**Movimiento.** Fluido y con física, de 140 a 420 ms, sin rebotes. Al mandar en Auto, las
órbitas aceleran, las IAs que no eligió caen en espiral al núcleo, la elegida dispara un rayo
hasta la respuesta y la luz de la sala cambia a su color. Con "reducir movimiento" todo queda
quieto: sin animaciones, sin inclinación de tarjetas, la etiqueta de la IA aparece directo.

**Forma de trabajo.** La de Claude: barra lateral plegable con Nuevo chat, Buscar, Chats,
Proyectos, Artefactos, Plugins y Tareas; caja de escribir con **+** y selector de IA;
artefactos en un panel a la derecha; menús por chat y por mensaje; vistas Normal, Detallada y
Enfoque.

## Patrones permitidos

- Luz que sigue al puntero en superficies (`.luz`) y bordes (`.luz-borde`): un degradado
  radial en `--mx`/`--my`, solo en hover, solo con puntero fino (nada en pantallas táctiles).
- Luz ambiente del color de la IA: `--amb` (propiedad registrada, transición de 900 ms) en un
  degradado radial arriba de la conversación, con una línea de luz bajo la barra de arriba.
- Resplandor del espectro bajo la caja de escribir (`--espectro-lineal`, desenfoque 28 px,
  opacidad `--brillo-caja`), que respira mientras responde.
- Borde de la caja que recorre el espectro mientras responde (`--espectro` con `--giro`).
- Mesa de luz en el inicio: grilla de puntos enmascarada alrededor del puntero.
- Tarjetas que se inclinan hasta 3,5° hacia el puntero (`.inclina`).
- Punto de luz del color de la IA al final del texto mientras se escribe; el texto aparece en
  pedacitos con un leve desenfoque.
- Imagen generada que aparece con un barrido de luz de arriba hacia abajo.
- "Está pensando" con un brillo que recorre el texto y la Q girando.
- Átomo 3D con brillo propio (composición `lighter`) en modo oscuro.

## Lo que queda afuera

Rebotes, neón saturado, degradados violetas de fondo fijos, partículas flotando, vidrio
esmerilado, los puntitos de "escribiendo", la estética oscura tipo hacker y el átomo 3D en
tamaño chico.

## Marca

- **Átomo 3D** (canvas, solo en el inicio): tres órbitas inclinadas 1,18 rad y giradas 0°, 60°
  y 120°, que se esfuman hacia atrás; un anillo graduado de instrumento; electrones como
  esferas con estela de luz de su color; núcleo de 9 partículas (protones en tinta, neutrones en
  `--texto-2`) con un anillo iridiscente que pasa por delante y por detrás. Sigue al puntero,
  se arrastra con inercia, gira lento en reposo, late una IA cada 1,6 s y suelta una onda al
  elegir. Se pausa cuando no se ve y con "reducir movimiento".
- **Q de órbita** (SVG, en todo lo chico: barra, caja, búsqueda, favicon): círculo de radio 8
  con un hueco abajo a la derecha, un electrón de radio 2,9 en el hueco y un núcleo de radio
  2,1. En Auto el electrón lleva el degradado del espectro; con una IA elegida, su color; gira
  mientras responde.

```html
<svg class="q" viewBox="0 0 24 24" aria-hidden="true">
  <g class="q-giro">
    <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2.3"
            stroke-linecap="round" stroke-dasharray="42.27 8" stroke-dashoffset="40"/>
    <circle class="q-e" cx="18.4" cy="18.4" r="2.9"/>
  </g>
  <circle cx="12" cy="12" r="2.1" fill="currentColor"/>
</svg>
```

## Tokens

Todo está en `public/css/tokens.css`. Resumen:

| Grupo | Tokens |
|---|---|
| Superficies | `--fondo` #FFFFFF / #0D0F1E, `--superficie`, `--superficie-2`, `--linea` |
| Tinta | `--texto` #14162B / #ECEEFA, `--texto-2`, `--accion`, `--accion-texto`, `--peligro`, `--exito` |
| Espectro (solo IAs) | `--ia-openai`, `--ia-google`, `--ia-alibaba`, `--ia-zai`, `--ia-deepseek`, `--ia-mistral`, `--ia-meta`, `--ia-moonshot`, `--ia-propia`, `--espectro`, `--espectro-lineal` |
| Luz | `--luz`, `--luz-borde`, `--grilla`, `--luz-ambiente`, `--brillo-caja`, `--sombra` |
| Letras | `--letra` Atkinson Hyperlegible Next 400/600/800, `--letra-mono` Atkinson Hyperlegible Mono 400/600 (nombres de modelos, cupos, atajos y código), escala `--t-1` a `--t-6` |
| Espacios | `--e-1` a `--e-8` (4 a 48 px) |
| Radios | `--r-1` 6, `--r-2` 12, `--r-3` 20, `--r-4` 24, `--r-pastilla` 999 |
| Movimiento | `--d-1` 140 ms, `--d-2` 220 ms, `--d-3` 420 ms, `--curva` cubic-bezier(.16,1,.3,1), `--curva-sale` cubic-bezier(.4,0,1,1) |

El modo oscuro usa `light-dark()`: sigue al sistema, salvo `<html data-tema="claro|oscuro">`.
Los colores que necesita el canvas se leen con un elemento sonda dentro de la app
(`getComputedStyle`), porque `light-dark()` se resuelve según el elemento.

## Reglas

- Un solo color de acción (la tinta). Los colores del espectro marcan IAs y nada más.
  Única excepción, de la página de muestra aprobada: la barra de luz del chat abierto en la barra lateral
  usa el degradado de `--ia-mistral` a `--ia-moonshot`.
- Sombras solo en lo que flota: caja de escribir, menús, diálogos, paneles.
- Los menús son `popover`, los diálogos `<dialog>`, los cambios de vista y de panel usan View
  Transitions; todo tiene una salida sin animación.
- Contraste AA en ambos modos; foco visible con contorno de 2 px en la tinta.
- Primero celular: a 390 px la barra y el panel de artefactos son capas que se abren encima;
  nada de scroll horizontal.
