import { z } from "zod";
import { envDefaults } from "./config/env.defaults";

/**
 * Validacion fail-fast del entorno.
 *
 * El servidor NO debe arrancar si falta o es invalida una variable critica:
 * es preferible que el deploy falle de inmediato y visible, y no que un
 * cobro de dinero se procese contra una configuracion a medias.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  /** Base URL de la API de Payway, sin barra final.
   *  Sandbox SDK:      https://developers.decidir.com/api/v2
   *  Produccion SDK:   https://ventasonline.payway.com.ar/api/v2
   *  Gateway API v2:   https://api-sandbox.payway.com.ar/api/v2
   *  Son productos/entornos distintos: las claves NO son intercambiables. */
  PAYWAY_BASE_URL: z
    .string()
    .url()
    .refine((v) => v.startsWith("https://"), {
      message: "PAYWAY_BASE_URL debe usar HTTPS (requisito de Payway: se rechazan requests HTTP)",
    })
    .refine((v) => !v.endsWith("/"), { message: "PAYWAY_BASE_URL no debe terminar en '/'" }),

  /**
   * API Key PRIVADA / PCI. Solo la usa el backend para POST /payments.
   * Nunca debe viajar al frontend ni registrarse en logs.
   */
  PAYWAY_API_KEY_PCI: z.string().min(16, "PAYWAY_API_KEY_PCI demasiado corta"),

  /**
   * API Key PUBLICA. Solo se usa para tokenizar la tarjeta en el navegador.
   * Es publica por diseno de la pasarela: sin ella, el checkout no puede
   * crear el token. Aun asi se valida aqui para que falte en el deploy y no
   * en el primer pago de un cliente.
   */
  PAYWAY_API_KEY_PUBLIC: z.string().min(8, "PAYWAY_API_KEY_PUBLIC requerida (tokenizacion en el navegador)"),

  /**
   * Base URL del endpoint de tokenizacion. Se separa de la de pagos porque la
   * doc de Payway los ubica en hosts distintos en sandbox.
   * Si se omite, se reutiliza PAYWAY_BASE_URL.
   */
  PAYWAY_TOKENS_BASE_URL: z
    .string()
    .url()
    .refine((v) => v.startsWith("https://"), {
      message: "PAYWAY_TOKENS_BASE_URL debe usar HTTPS",
    })
    .refine((v) => !v.endsWith("/"), {
      message: "PAYWAY_TOKENS_BASE_URL no debe terminar en '/'",
    })
    .optional(),

  /**
   * URL del script oficial `decidir.js` que tokeniza en el navegador.
   *
   * El SDK se carga desde el host del entorno: el de sandbox no es el mismo
   * archivo que el de produccion, y usar el equivocado es una de las causas
   * del 401 `APIM-401`. Si se omite, el frontend usa el de produccion.
   */
  PAYWAY_SDK_URL: z
    .string()
    .url()
    .refine((v) => v.startsWith("https://"), {
      message: "PAYWAY_SDK_URL debe usar HTTPS",
    })
    .optional(),

  /** Site id de MOLIPAY en Payway. Identifica contra quien se liquida el cobro. */
  PAYWAY_SITE_ID: z.string().min(1, "PAYWAY_SITE_ID requerido"),

  SUPABASE_URL: z.string().url().refine((v) => v.startsWith("https://"), {
    message: "SUPABASE_URL debe usar HTTPS",
  }),

  /**
   * Service role: se usa porque el flujo del checkout es anonimo (el pagador
   * final no tiene sesion). Bypassa RLS a proposito, controlado por las
   * validaciones de negocio de este backend.
   */
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20, "SUPABASE_SERVICE_ROLE_KEY demasiado corta"),

  /** Origenes permitidos para el checkout. Lista separada por coma. */
  CORS_ALLOWED_ORIGINS: z.string().min(1, "CORS_ALLOWED_ORIGINS requerido"),

  /**
   * Modo CORS abierto: acepta cualquier origen.
   *
   * Funciona tambien en produccion (ver `corsAllowAny`). Poner `false` para
   * volver a la allowlist de `CORS_ALLOWED_ORIGINS`, que es lo recomendado si
   * el checkout ya se sirve desde un dominio fijo.
   */
  CORS_ALLOW_ANY: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),

  /** Timeout de la llamada a Payway en ms. */
  PAYWAY_TIMEOUT_MS: z.coerce.number().int().positive().max(60_000).default(15_000),

  /** Ventana del rate limit en ms. */
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),

  /** Maximo de intentos de pago por ventana y por IP. */
  RATE_LIMIT_MAX_PAYMENTS: z.coerce.number().int().positive().default(20),

  /**
   * Tiempo tras el cual un intento de pago abandonado se considera reciclable.
   *
   * Debe superar el peor caso de la llamada a Payway (timeout x reintentos),
   * que con los defaults es de unos 48 segundos. 5 minutos deja margen.
   */
  IDEMPOTENCY_STALE_MS: z.coerce.number().int().positive().default(300_000),

  // --- Banco de Comercio / BDC Conecta ------------------------------------
  BDC_MODE: z.enum(["sandbox", "homologacion", "produccion"]).default("sandbox"),
  BDC_BASE_URL_SANDBOX: z
    .string()
    .url()
    .default("https://dashboard.bdcconecta.com/api/sandboxtest")
    .transform((v) => v.replace(/\/+$/, "")),
  BDC_BASE_URL_HOMOLOGACION: z
    .string()
    .url()
    .default("https://apihomo.bdcconecta.com")
    .transform((v) => v.replace(/\/+$/, "")),
  BDC_BASE_URL_PRODUCCION: z
    .string()
    .url()
    .default("https://api.bdcconecta.com")
    .transform((v) => v.replace(/\/+$/, "")),
  BDC_CLIENT_ID: z.string().optional().default(""),
  BDC_CLIENT_SECRET: z.string().optional().default(""),
  BDC_SECRET_KEY: z.string().optional().default(""),
  BDC_MONEDA: z.string().default("032"),
  BDC_CONCEPTO: z.string().default("VAR"),
  BDC_TIMEOUT_MS: z.coerce.number().int().positive().max(60_000).default(20_000),

  // --- Cliente HTTP CVU (`lib/bdc.ts`) ---------------------------------------
  // Variables que usa el cliente de asignacion de CVU/alias. Today ese modulo
  // no esta conectado a ninguna ruta, asi que quedan vacias por default y el
  // cliente arranca en modo stub: `bdcIsLiveMode()` es false y ninguna llamada
  // real sale a la red. Ver `lib/bdc.ts` para el contrato esperado.

  /** Fuerza el modo stub aunque haya credenciales. Para desarrollo y tests. */
  BDC_STUB_MODE: z
    .string()
    .optional()
    .default("false")
    .transform((v) => v === "true"),

  /** Credencial de API del lado CVU. Sin esta + BDC_SIGNING_SECRET, modo stub. */
  BDC_API_KEY: z.string().optional().default(""),

  /** Secreto para firmar `X-SIGNATURE`. Sin este + BDC_API_KEY, modo stub. */
  BDC_SIGNING_SECRET: z.string().optional().default(""),

  /**
   * Base URL del cliente CVU. Se deriva de BDC_MODE si no viene explicita,
   * para no tener que mantener los tres hosts sincronizados a mano.
   */
  BDC_BASE_URL: z.string().optional().default(""),

  /**
   * Ruta al bundle PEM con el chain CA custom para validar el TLS de BDC.
   *
   * OJO: hoy NINGUN modulo lee esta variable. El manejo de CA se hace con el
   * flag `--use-system-ca` en los scripts `dev`/`start`. Ademas el archivo
   * `certs/bdc-bundle.pem` no esta en el repo, asi que el path apunta a algo
   * inexistente. Se declara para que el contrato de entorno sea completo, pero
   * no tiene efecto hasta que se implemente la carga del bundle.
   */
  BDC_CA_FILE: z.string().optional().default("certs/bdc-bundle.pem"),

  // --- Scheduled transfers ---------------------------------------------------
  // How often the worker looks for due scheduled transfers and runs them.
  // 0 = disabled (tests). Dates and times are interpreted in Argentina time (UTC-3).
  SCHEDULED_WORKER_MS: z.coerce.number().int().min(0).default(60_000),
  // Optional secret to trigger the worker from outside (e.g. pg_cron):
  // POST /api/bdc/scheduled-transfers/run with the x-cron-secret header.
  CRON_SECRET: z.string().optional().default(""),

  // --- Critical alerts by email ------------------------------------------------
  // The backend does not send email: it triggers the Edge Function
  // `alertas-criticas-email` (recipients and Resend live in its secrets).
  // Same value as the function's ALERTAS_CRON_SECRET. Empty = disabled (logged).
  ALERTAS_CRON_SECRET: z.string().optional().default(""),
  // How often critical alerts are checked. 0 = disabled.
  ALERTAS_WORKER_MS: z.coerce.number().int().min(0).default(120_000),

  // --- Pay-in (webhooks de Banco de Comercio) --------------------------------
  // Frase secreta compartida: BDC la manda en el header X-Secret-Phrase al
  // notificarnos una transferencia entrante. Sin esto no se acepta nada.
  WEBHOOK_SECRET_PHRASE: z.string().optional().default(""),
  // URL publica NUESTRA que se registra en BDC (https://...). No puede ser localhost.
  WEBHOOK_PUBLIC_URL: z.string().optional().default(""),

  // --- API publica para comercios (/v1) ---------------------------------------
  // Llave AES-256 (32 bytes en base64) para cifrar los secretos de las API Keys
  // y de los webhooks. Sin esto no se pueden generar ni verificar llaves.
  // Generar con: openssl rand -base64 32
  API_SECRETS_KEY: z.string().optional().default(""),
  // Diferencia maxima (segundos) entre X-MoliPay-Timestamp y el reloj del servidor.
  API_TIMESTAMP_TOLERANCE_SEC: z.coerce.number().int().min(30).max(3600).default(300),
  // Base publica de los links de pago creados por API (ej. https://pay.molly.com.ar).
  PUBLIC_PAY_URL: z.string().optional().default(""),
  // Cada cuanto el worker envia webhooks pendientes. 0 = desactivado (usar el cron).
  WEBHOOK_WORKER_MS: z.coerce.number().int().min(0).default(30_000),
  // Polling de pagos de Payway (devoluciones y contracargos). 0 = desactivado (usar el cron).
  PAYWAY_POLL_MS: z.coerce.number().int().min(0).default(0),
  // Con "true" y NODE_ENV=production, el arranque FALLA si la revision de
  // configuracion (lib/entorno-audit.ts) detecta algo a corregir. Sin esto, solo
  // se avisa por log. Recomendado en el despliegue productivo.
  STRICT_CONFIG: z
    .enum(["true", "false"])
    .optional()
    .default("false")
    .transform((v) => v === "true"),
  // Habilita POST /api/payway/simulate (pago aprobado sin pasar por Payway).
  // Sin definir: habilitado fuera de produccion y deshabilitado en produccion.
  // Solo se activa en produccion con "true" explicito (entornos de demo).
  PAYWAY_SIMULATE_ENABLED: z.enum(["true", "false"]).optional(),
  // Dias hacia atras de pagos que consulta el polling.
  PAYWAY_POLL_DAYS: z.coerce.number().int().min(1).max(540).default(120),
});

/**
 * Los valores de `config/env.defaults.ts` actuan como base y `process.env` los
 * pisa. Asi el backend arranca sin `.env` ni variables en Vercel, pero
 * cualquier variable real definida en el entorno sigue ganando.
 */
const parsed = schema.safeParse({ ...envDefaults, ...process.env });

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
    .join("\n");
  console.error(`\n[env] Configuracion invalida o incompleta:\n${issues}\n`);
  throw new Error("Configuracion de entorno invalida");
}

const data = parsed.data;

/**
 * Base URL efectiva del cliente CVU (`lib/bdc.ts`).
 *
 * Si `BDC_BASE_URL` no viene en el entorno, se resuelve desde `BDC_MODE` para
 * que el cliente nunca quede apuntando a un string vacio (que produciria
 * requests a rutas relativas y un error de red opaco). El override explicito
 * manda, porque es lo que permite apuntar a un ambiente que todavia no esta
 * en la lista de modos.
 */
const bdcBaseUrl =
  data.BDC_BASE_URL ||
  {
    sandbox: data.BDC_BASE_URL_SANDBOX,
    homologacion: data.BDC_BASE_URL_HOMOLOGACION,
    produccion: data.BDC_BASE_URL_PRODUCCION,
  }[data.BDC_MODE];

export const env = { ...data, BDC_BASE_URL: bdcBaseUrl };

export const isProduction = env.NODE_ENV === "production";

/**
 * Si el endpoint de pago simulado esta disponible. Una venta simulada se
 * registra como aprobada y acredita igual que una real, por eso en produccion
 * exige activacion explicita.
 */
export const paywaySimulateEnabled = env.PAYWAY_SIMULATE_ENABLED
  ? env.PAYWAY_SIMULATE_ENABLED === "true"
  : !isProduction;

/** Origenes permitidos, normalizados (sin barra final) para comparar contra Origin. */
export const allowedOrigins = env.CORS_ALLOWED_ORIGINS.split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);

/**
 * Si el middleware CORS debe aceptar cualquier origen.
 *
 * Antes esto era `!isProduction && CORS_ALLOW_ANY`: la variable se ignoraba en
 * produccion por diseno, y con eso el preflight desde el checkout de Vite
 * (`localhost:8080`) fallaba con 403 contra el deploy.
 *
 * Ahora la variable manda en cualquier entorno. Sigue siendo reversible sin
 * deploy: basta con poner `CORS_ALLOW_ANY=false` y la allowlist de
 * `CORS_ALLOWED_ORIGINS` vuelve a ser la unica fuente de verdad.
 *
 * Riesgo asumido: con esto abierto, cualquier pagina que un visitante abra
 * puede llamar a la API y leer las respuestas, incluidas las de los endpoints
 * que disparan cobros. Las claves de Payway no se exponen (siguen siendo del
 * backend), pero la superficie de disparo queda abierta a terceros.
 */
export const corsAllowAny = env.CORS_ALLOW_ANY;