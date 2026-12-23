# La otra dirección de Quantum

Algunos bloqueadores de publicidad cierran las páginas que terminan en `workers.dev`. Por eso Quantum también se abre en https://quantum-probalo.pages.dev.

No es otra copia: esta puerta le pasa cada pedido al Worker `quantum` de la carpeta `web/`. Si se publica un cambio ahí, se ve en las dos direcciones, y el cupo es el mismo. Los chats se guardan en el navegador por dirección, así que los de una no aparecen en la otra.

Se publica una sola vez, desde esta carpeta y con el Worker `quantum` ya publicado:

```bash
npx wrangler@4.172.1 pages project create quantum-probalo --production-branch main
npx wrangler@4.172.1 pages deploy --branch main
```

El `package.json` está para que Wrangler reconozca esta carpeta como el proyecto. Sin él, arma su carpeta de trabajo en la del usuario, busca ahí la sesión de Cloudflare y dice que falta un token.
