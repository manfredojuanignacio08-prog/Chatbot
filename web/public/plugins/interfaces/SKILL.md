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

**La idea:** la carta de una pizzería que se mira de noche en el celular. Fondo oscuro, letra grande y el precio a la derecha, como en una pizarra. El naranja aparece solo en "Pedir". Nombre y precios son de ejemplo.

```html
<!doctype html>
<html lang="es">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pizzería Don Luis</title>
<style>
  :root { --fondo: #1f1613; --texto: #f6e9d8; --suave: #c9b5a0; --acento: #ff8a5b; }
  body { margin: 0 auto; max-width: 600px; padding: 24px 16px; background: var(--fondo); color: var(--texto); font: 1.125rem/1.5 Georgia, serif; }
  ul { padding: 0; list-style: none; }
  li { display: flex; justify-content: space-between; gap: 16px; padding: 12px 0; border-bottom: 1px dashed var(--suave); }
  button { min-height: 44px; padding: 0 24px; border: 0; border-radius: 8px; background: var(--acento); color: var(--fondo); font: inherit; }
  button:focus-visible { outline: 3px solid var(--texto); outline-offset: 3px; }
  button:disabled { background: var(--suave); }
</style>
<main>
  <h1>Pizzería Don Luis</h1>
  <ul>
    <li><span>Muzzarella</span> <b>$9.500</b></li>
    <li><span>Fugazzeta rellena</span> <b>$12.000</b></li>
  </ul>
  <button>Pedir</button>
  <p role="status">Todavía no pediste nada.</p>
</main>
<script>
  const boton = document.querySelector("button"), estado = document.querySelector("[role=status]");
  boton.addEventListener("click", () => {
    boton.disabled = true;
    estado.textContent = "Mandando el pedido…";
    setTimeout(() => { // acá va el envío de verdad
      boton.disabled = false;
      estado.textContent = navigator.onLine ? "Listo: sale en 40 minutos." : "Sin conexión. Probá de nuevo.";
    }, 1000);
  });
</script>
</html>
```

**Para ajustar:** cambiá `--acento` y se actualiza el botón; con `--fondo` claro, oscurecé también `--texto`.

## Qué no hacer

- No caigas en lo de siempre: degradado violeta, tarjetas iguales en tres columnas, un emoji como ícono de cada cosa.
- No uses gris claro sobre blanco para textos que hay que leer.
- No pongas testimonios, cifras ni logos inventados como si fueran reales: marcalos como ejemplo.
- No uses `div` con clic en lugar de botones, ni saques el contorno del foco.
- No digas que lo viste funcionando: pedile que lo abra y te cuente.
