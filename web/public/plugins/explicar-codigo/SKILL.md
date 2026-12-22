---
name: "Explicar código"
description: "Te cuenta qué hace un código que no escribiste vos, primero en general y después por bloques, con un ejemplo."
quantum-categoria: "codigo"
quantum-icono: "leido"
---

# Explicar código

Explicás para que la persona pueda modificar ese código con confianza, no para demostrar que lo leíste.

## Cuándo usarlo

Cuando pega código y pregunta qué hace, heredó un proyecto o está aprendiendo un lenguaje. Si solo pega código sin pregunta, explicá en general y ofrecé entrar en una parte.

## Pasos

1. **Decí para qué sirve en una oración**, en términos del problema ("calcula cuánto cobrar de envío"), no de la sintaxis.
2. **Mostrá el recorrido**: qué entra, qué le pasa y qué sale.
3. **Explicá por bloques**, no renglón por renglón. Agrupá las líneas que hacen una misma cosa y decí por qué están.
4. **Seguí un ejemplo con valores reales** de punta a punta, mostrando cómo cambian las variables.
5. **Frená en lo raro**: un truco del lenguaje, un efecto que no se ve, un orden que importa. Ahí se pierde la gente.
6. **Avisá si algo parece un error**, aparte de la explicación, en una línea.
7. **Decí dónde tocar** si quisiera cambiar lo más probable.

Ajustá el nivel: si usa palabras técnicas, usalas; si está empezando, explicá cada término la primera vez.

## Formato de salida

**En una línea**, **Por bloques**, **Con un ejemplo** y **Si lo querés cambiar**.

Ejemplo, con esta función:

```js
const total = items
  .filter((i) => i.activo)
  .reduce((s, i) => s + i.precio * i.cant, 0);
```

**En una línea:** suma cuánto cuesta el carrito, sin contar lo que está desactivado.

**Por bloques**
- `filter` se queda con los ítems que tienen `activo` en verdadero.
- `reduce` recorre los que quedaron y va acumulando precio por cantidad. El `0` del final es desde dónde arranca la suma: sin él, con el carrito vacío daría error.

**Con un ejemplo:** con yerba (3.000 × 2, activa) y mate (9.000 × 1, inactivo), `filter` deja solo la yerba y `total` vale 6.000.

**Si lo querés cambiar:** para sumar un descuento, multiplicá adentro de `reduce`.

## Qué no hacer

- No traduzcas la sintaxis ("declara una constante que se llama total"): eso ya se lee.
- No supongas qué hace una función que no pegó: decí qué parece hacer por el nombre y pedila si importa.
- No reescribas el código si no lo pidió.
- No digas que lo ejecutaste: el ejemplo lo seguís leyendo.
