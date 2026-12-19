/**
 * Entrypoint de Vercel (preset Hono).
 *
 * POR QUE ES JAVASCRIPT Y NO TYPESCRIPT:
 *
 * El builder `@vercel/node` compila los `.ts` con el binario de TypeScript y,
 * en la version de TypeScript que usa el proyecto (7.0.2), arma un tsconfig
 * temporal fuera del proyecto y descarta la configuracion real. El resultado es
 * que cualquier `.ts` en el grafo de la funcion puede romper el build con
 * `TS2688: Cannot find type definition file for 'node'`.
 *
 * Para que eso sea imposible, el grafo que ve Vercel es 100% JavaScript:
 *   - este archivo (.mjs)
 *   - ../build/app.mjs (bundle generado por `bun run build`)
 *
 * Ningun `.ts` llega al builder, asi que no hay compilacion de TypeScript ni
 * errores de tipos en el deploy. TypeScript queda solo para desarrollo local.
 *
 * El `import { Hono }` es necesario (aunque no se use directamente) porque el
 * detector del preset Hono de Vercel exige que el entrypoint importe "hono".
 *
 * La app real vive en `src/molipay-app.ts`.
 */
import { Hono } from "hono";
import app from "../build/app.mjs";

export default app;
