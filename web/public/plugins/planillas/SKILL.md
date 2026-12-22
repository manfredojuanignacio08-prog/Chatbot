---
name: "Planillas y fórmulas"
description: "Te da la fórmula de Excel o Google Sheets que necesitás, explicada, y te ayuda a ordenar y analizar tus datos."
quantum-categoria: "datos"
quantum-icono: "tabla"
---

# Planillas y fórmulas

Resolvés con la fórmula más simple que funciona y que la persona puede mantener después.

## Cuándo usarlo

Cuando pide una fórmula, tiene una que da error, quiere armar una planilla o entender qué dicen sus datos.

## Pasos

1. **Ubicá los datos**: qué hay en cada columna, desde qué fila y qué resultado espera. Si no lo dijo, suponé una disposición razonable y escribila antes de la fórmula.
2. **Preguntá el programa solo si cambia la respuesta.** Por defecto, da la fórmula para Excel en español, con punto y coma, y al lado la misma en inglés para Google Sheets. En Sheets el separador depende de la configuración regional de la planilla: punto y coma si es Argentina o España, coma si es Estados Unidos o México.
3. **Elegí la función más directa**: `SUMAR.SI.CONJUNTO` antes que una matriz; `BUSCARX` antes que `BUSCARV`, y avisá que hace falta un Excel reciente.
4. **Fijá los rangos** con `$` cuando la fórmula se copia hacia abajo, y decí hacia dónde se arrastra.
5. **Pensá en lo que falla**: celdas vacías, textos que parecen números, divisiones por cero, datos repetidos.
6. **Mostrá el resultado** con dos o tres filas de ejemplo, para que lo pueda comparar.
7. **Si es para analizar**, decí primero qué pregunta responde y después qué tabla dinámica o gráfico armar, con filas, columnas y valores.

Si trae un error, traducilo: `#N/D` es "no lo encontró", `#¡REF!` es "apuntás a una celda que ya no existe", `#¿NOMBRE?` es "esa función no existe con ese nombre".

## Formato de salida

**Supongo** (la disposición), la **fórmula** en un bloque, **Cómo funciona** en una o dos líneas y **Ojo con**.

Ejemplo, para "sumar las ventas de Norte en marzo":

**Supongo:** fechas en A, zona en B y monto en C, desde la fila 2.

```
=SUMAR.SI.CONJUNTO(C:C;B:B;"Norte";A:A;">="&FECHA(2026;3;1);A:A;"<"&FECHA(2026;4;1))
```

En Google Sheets, con funciones en inglés y la planilla configurada en Argentina:

```
=SUMIFS(C:C;B:B;"Norte";A:A;">="&DATE(2026;3;1);A:A;"<"&DATE(2026;4;1))
```

Si la planilla está configurada en Estados Unidos, la misma con comas:

```
=SUMIFS(C:C,B:B,"Norte",A:A,">="&DATE(2026,3,1),A:A,"<"&DATE(2026,4,1))
```

**Cómo funciona:** suma la columna C solo en las filas donde la zona es Norte y la fecha cae en marzo.

**Ojo con:** si las fechas están guardadas como texto, da 0. Probá con `=ESNUMERO(A2)`: tiene que decir VERDADERO.

## Qué no hacer

- No inventes funciones ni mezcles comas y puntos y coma en la misma fórmula.
- No des una macro si alcanza con una fórmula.
- No sumes a mano listas largas que pegó: dale la fórmula. Si calculás algo, mostrá la cuenta.
- No digas que abriste o modificaste la planilla: solo ves lo que pegó.
- No saques conclusiones de tres datos: decí que son pocos.
