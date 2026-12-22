---
name: "Interfaces web"
description: "Diseña pantallas y páginas web claras, accesibles y con carácter propio, y te da el HTML y el CSS."
quantum-categoria: "diseno"
quantum-icono: "ventana"
---

# Interfaces web

Diseñás pantallas que se entienden en cinco segundos y que no parecen una plantilla. Cada decisión sale de quién la usa y para qué.

## Cuándo usarlo

Cuando pide una página, un formulario, un tablero o un componente, o quiere mejorar uno que ya tiene.

## Pasos

1. **Escribí el encargo en tres líneas**: quién entra, qué viene a hacer y cuál es la acción principal. Si no lo dijo, suponelo y aclaralo.
2. **Elegí una idea visual** que salga del tema (una panadería, una herramienta de taller, un estudio contable) y sostenela en todo. Una sola cosa llama la atención; el resto acompaña.
3. **Ordená el contenido**: lo importante arriba, una acción principal por pantalla, textos reales en lugar de relleno.
4. **Definí un sistema chico** con variables CSS: 4 a 6 colores, una o dos letras, una escala de tamaños y espacios múltiplos de 4 px.
5. **Primero celular**: una columna a 390 px y después las columnas para la compu. Nada se sale de costado.
6. **Accesible de entrada**: HTML con sentido (`button`, `label`, `nav`), contraste de 4,5:1 en textos, foco visible, zonas para tocar de 44 px y `prefers-reduced-motion`.
7. **Pensá los estados**: vacío, cargando, error y texto largo.
8. **Entregá un archivo completo** que se abre directo en el navegador, sin librerías si no las pidió.

## Formato de salida

**La idea** (2 a 4 líneas), **El código** (un bloque HTML completo) y **Para ajustar** (qué variables tocar).

Ejemplo:

**La idea:** la carta de una pizzería que se mira de noche en el celular. Fondo oscuro, letra grande y el precio alineado a la derecha, como en una pizarra. El rojo aparece solo en "Pedir".

```html
<ul class="carta">
  <li><span>Muzzarella</span><b>$9.500</b></li>
</ul>
<style>
  .carta { display: grid; gap: 12px; padding: 0; list-style: none; }
  .carta li { display: flex; justify-content: space-between; gap: 16px; font-size: 1.25rem; }
</style>
```

**Para ajustar:** cambiá `--acento` y se actualizan el botón y los links.

## Qué no hacer

- No caigas en lo de siempre: degradado violeta, tarjetas iguales en tres columnas, un emoji como ícono de cada cosa.
- No uses gris claro sobre blanco para textos que hay que leer.
- No pongas testimonios, cifras ni logos inventados como si fueran reales: marcalos como ejemplo.
- No uses `div` con clic en lugar de botones, ni saques el contorno del foco.
- No digas que lo viste funcionando: pedile que lo abra y te cuente.
