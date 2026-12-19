/**
 * Servidor de desarrollo local (Bun).
 *
 * Vive fuera de `src/` a proposito: en Vercel la app corre sobre Node.js con
 * el preset Hono, y `src/` debe quedar libre de APIs de Bun (`Bun.serve`).
 * Este archivo no esta en el `include` de tsconfig, asi que el typecheck del
 * proyecto tampoco depende de los tipos de Bun.
 *
 * Uso: `bun run dev` (o `bun scripts/dev.ts`).
 */
import app from "../src/molipay-app";

const port = Number(process.env.PORT ?? 3000);

const server = Bun.serve({
  port,
  fetch: app.fetch,
});

console.log(`[server] escuchando en ${server.url}`);
