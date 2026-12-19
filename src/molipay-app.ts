import { Hono } from "hono";
import { env, isProduction, paywaySimulateEnabled } from "./env";
import { auditarEntorno } from "./lib/entorno-audit";
import type { AppEnv } from "./types";
import { cors, requestId, secureHeaders } from "./middleware/security";
import { rateLimitPayments, rateLimitStrict } from "./middleware/rate-limit";
import { paywayRoutes } from "./routes/payway";
import { bdcRoutes } from "./routes/bdc";
import { webhookRoutes } from "./routes/webhooks";
import { startScheduledTransfersWorker } from "./lib/programadas";
import { startCriticalAlertsWorker } from "./lib/alertas-email";
import { apiAuth } from "./middleware/api-auth";
import { v1Routes } from "./routes/v1";
import { developerRoutes, webhookCronRoutes } from "./routes/developers";
import { startWebhookWorker } from "./lib/webhook-dispatcher";
import { paywayCronRoutes, paywayRefundRoutes } from "./routes/payway-refunds";
import { startPaywayPollingWorker } from "./lib/payway-polling";

/**
 * Backend de pagos MOLIPAY.
 *
 * Por que Hono y no Next.js: el flujo del checkout es anonimo y solo necesita
 * POST /payments. Un runtime sin framework mantiene la superficie minima y
 * evita arrastrar el bundle del frontend a un proceso que va a tocar la API
 * Key PCI.
 *
 * Este modulo solo DEFINE la app y la exporta por default. Ese es el contrato
 * del preset Hono de Vercel (runtime Node.js), que detecta `src/index.ts` sin
 * configuracion extra. El arranque local vive en `scripts/dev.ts`, para que
 * tests y builds puedan importar la app sin abrir un puerto.
 *
 * IMPORTANTE: este archivo y todo lo que importa NO debe usar APIs de Bun
 * (`Bun.*`). En Vercel corre sobre Node.js; el unico lugar con Bun es el
 * script de desarrollo local.
 */

const avisosConfig = auditarEntorno(env, paywaySimulateEnabled);
for (const aviso of avisosConfig) console.warn(`[config] ${aviso}`);
if (env.STRICT_CONFIG && avisosConfig.length > 0) {
  throw new Error(
    `Configuracion de produccion a corregir (STRICT_CONFIG=true): ${avisosConfig.join(" | ")}`,
  );
}

const app = new Hono<AppEnv>();

/**
 * Orden de los middlewares. `secureHeaders` envuelve todo para que ningun
 * camino (incluido un error thrown) salga sin los headers aplicados.
 */
app.use("*", secureHeaders);
app.use("*", requestId);
app.use("/api/*", cors);

app.get("/health", rateLimitStrict, (c) =>
  c.json({
    ok: true,
    env: env.NODE_ENV,
    // Se expone la version del contrato de Payway para confirmar en el deploy
    // que se esta usando la API esperada.
    payway: env.PAYWAY_BASE_URL,
  }),
);

/**
 * Rutas de pago. El rate limit se aplica sobre la ruta exacta del cobro y no
 * globalmente, para que /health y /config no consuman cuota del mismo bucket.
 */
app.use("/api/payway/payments", rateLimitPayments);
// Devoluciones por API de Payway desde el backoffice (JWT de la sesion).
app.route("/api/payway/refunds", paywayRefundRoutes);
app.route("/api/payway", paywayRoutes);
app.route("/api/bdc", bdcRoutes);

// Webhooks entrantes de Banco de Comercio (PAY-IN): los llama el banco, no un
// usuario, para avisar que entro plata a un CBU/CVU nuestro.
app.route("/api/webhooks", webhookRoutes);

// API publica para comercios (B2B). Server-to-server: sin CORS; la
// autenticacion es por llave + firma HMAC + timestamp (middleware/api-auth).
app.use("/v1/*", apiAuth);
app.route("/v1", v1Routes);

// Portal de la empresa: generar llaves y configurar webhooks (JWT de la sesion).
app.route("/api/developers", developerRoutes);
// Envio de webhooks pendientes por cron (x-cron-secret).
app.route("/api/cron/webhooks", webhookCronRoutes);
// Polling de pagos de Payway por cron (x-cron-secret).
app.route("/api/cron/payway", paywayCronRoutes);

// Worker de transferencias programadas (cada PROGRAMADAS_WORKER_MS).
startScheduledTransfersWorker();
// Critical alerts of the back-office alert center, by email.
startCriticalAlertsWorker();
// Worker de webhooks salientes (cada WEBHOOK_WORKER_MS).
startWebhookWorker();
// Polling de Payway (cada PAYWAY_POLL_MS; 0 = solo por cron).
startPaywayPollingWorker();

app.notFound((c) => c.json({ ok: false, message: "Not found" }, 404));

app.onError((err, c) => {
  // Se loguea el request id, que es lo que permite correlacionar con Payway y
  // con Supabase. El detalle del error no se expone al cliente.
  console.error(`[error] request=${c.get("requestId")} ${err.message}`);
  return c.json(
    {
      ok: false,
      message: "Error interno. Si ya se realizo un cobro, lo vamos a revertir.",
      // Fuera de produccion el detalle va en la respuesta: sin el mensaje real
      // un 500 solo dice "error interno" y hay que abrir los logs del servidor
      // (que en local ni siempre estan a la vista) para saber que exploto.
      ...(isProduction ? {} : { detalle: err.message, stack: err.stack?.split("\n").slice(0, 4).join("\n") }),
    },
    500,
  );
});

export { app };
export default app;
