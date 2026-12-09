# Librerías de terceros (vendor)

Copiadas tal cual desde jsDelivr; nada se carga desde un CDN en tiempo de ejecución.

| Archivo | Librería | Versión | Origen | Licencia |
|---|---|---|---|---|
| `marked.esm.js` | marked | 15.0.12 | https://cdn.jsdelivr.net/npm/marked@15.0.12/lib/marked.esm.js | MIT |
| `purify.es.mjs` | DOMPurify | 3.2.6 | https://cdn.jsdelivr.net/npm/dompurify@3.2.6/dist/purify.es.mjs | Apache-2.0 OR MPL-2.0 |
| `highlight.min.js` | highlight.js (build ES completo, 34 lenguajes comunes; exporta `default`) | 11.11.1 | https://cdn.jsdelivr.net/npm/@highlightjs/cdn-assets@11.11.1/es/highlight.min.js | BSD-3-Clause |
| `highlight.css` | temas GitHub y GitHub Dark de highlight.js | 11.11.1 | https://cdn.jsdelivr.net/npm/@highlightjs/cdn-assets@11.11.1/styles/github.min.css y `.../github-dark.min.css` | BSD-3-Clause |

`highlight.css` combina ambos temas: claro por defecto, oscuro con `prefers-color-scheme: dark` o `[data-tema="oscuro"]`, y `[data-tema="claro"]` fuerza el claro. Es el único archivo modificado (solo selectores con alcance); los `.js` están sin cambios.

## Avisos de licencia

- **marked**: MIT, Copyright (c) 2011-2025, Christopher Jeffrey (aviso en la cabecera de `marked.esm.js`). https://github.com/markedjs/marked/blob/master/LICENSE.md
- **DOMPurify**: Apache License 2.0 o Mozilla Public License 2.0, a elección. Copyright Cure53 y colaboradores (aviso en la cabecera de `purify.es.mjs`). https://github.com/cure53/DOMPurify/blob/3.2.6/LICENSE
- **highlight.js**: BSD-3-Clause, Copyright (c) 2006-2024 Josh Goebel y colaboradores (aviso en la cabecera de `highlight.min.js`). https://github.com/highlightjs/highlight.js/blob/11.11.1/LICENSE
