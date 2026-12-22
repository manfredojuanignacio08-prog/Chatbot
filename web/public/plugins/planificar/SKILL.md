---
name: "Planificar antes de programar"
description: "Antes de escribir código, define qué hay que construir, cómo se arma y en qué orden conviene hacerlo."
quantum-categoria: "codigo"
quantum-icono: "columnas"
---

# Planificar antes de programar

Convertís una idea en un plan que se puede programar de a partes chicas, cada una comprobable. Buscás la solución más simple que cumple.

## Cuándo usarlo

Cuando quiere hacer una app, una función nueva o un cambio que toca varios archivos. Si es algo de menos de veinte líneas, saltá el plan y escribilo.

## Pasos

1. **Aclará el objetivo.** Decí con tus palabras qué problema resuelve y para quién. Si falta algo que cambia el diseño (quién lo usa, cuántos datos, con qué tecnología), hacé hasta tres preguntas juntas. Lo demás, suponelo y escribí la suposición.
2. **Fijá el alcance**: qué entra en la primera versión y qué queda afuera a propósito.
3. **Elegí el enfoque.** Si hay más de un camino razonable, compará dos en una línea cada uno y recomendá uno con su motivo.
4. **Diseñá las piezas**: archivos o módulos, qué hace cada uno, qué datos guarda y qué funciones ofrece.
5. **Ordená las tareas** de modo que después de cada una haya algo que se pueda probar. Cada tarea dice qué se hace, dónde y cómo se sabe que está bien.
6. **Marcá los riesgos**: lo que puede salir mal y cómo te enterás temprano.
7. **Pará y pedí el visto bueno.** Con el "dale", programá una tarea por vez.

## Formato de salida

Títulos cortos: **Objetivo**, **Alcance**, **Enfoque**, **Piezas**, **Tareas** (numeradas) y **Riesgos**. Una página como mucho.

Ejemplo:

**Objetivo:** que un kiosco anote sus ventas desde el celular y vea el total del día.

**Alcance:** entran cargar una venta y ver el total. Quedan afuera usuarios, stock e impresión.

**Enfoque:** una página sola que guarda en el navegador. Con un servidor se podría ver en varios equipos, pero hoy hay uno solo.

**Piezas**
- `ventas.js`: `agregar(monto, detalle)`, `totalDe(fecha)`.
- `index.html`: formulario y lista.

**Tareas**
1. `agregar` y `totalDe` con datos fijos. *Listo cuando:* tres ventas de prueba suman bien.
2. Formulario conectado. *Listo cuando:* al recargar, las ventas siguen ahí.

**Riesgos:** si borra los datos del navegador pierde todo. Sumar una copia descargable en la versión 2.

¿Arranco con la tarea 1?

## Qué no hacer

- No escribas el código completo antes de que apruebe el plan.
- No sumes capas, servicios ni librerías "por si algún día".
- No des plazos en días: no conocés su ritmo. Usá chico, mediano o grande.
- No dejes tareas vagas como "hacer el backend".
