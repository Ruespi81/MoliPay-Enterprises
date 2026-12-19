/**
 * Valores de entorno embebidos en el codigo.
 *
 * Por que existe este archivo: el backend tiene que arrancar sin depender de
 * que exista un `.env` o de que las variables esten cargadas en el panel de
 * Vercel. `env.ts` mergea estos valores con `process.env`, y **las variables
 * de entorno reales tienen precedencia** (`{ ...envDefaults, ...process.env }`).
 * Es decir: esto es un fallback, no un candado. Podes sobrescribir cualquier
 * valor desde el dashboard de Vercel sin tocar el codigo.
 *
 * Las credenciales (`SUPABASE_SERVICE_ROLE_KEY`, `BDC_CLIENT_ID`,
 * `BDC_CLIENT_SECRET`, `BDC_SECRET_KEY`) NO viven aca: se definen en `.env` en
 * local y en las variables de entorno del despliegue. Si falta alguna, el
 * arranque falla con un mensaje claro (ver `env.ts`).
 *
 * Las claves de Payway de abajo son placeholders de desarrollo (`dev-*`), no
 * credenciales reales: las rutas de Payway no van a cobrar hasta reemplazarlas
 * por las de produccion en Vercel.
 */
export const envDefaults: Record<string, string> = {
  // --- Entorno ---------------------------------------------------------------
  NODE_ENV: "development",

  // --- Payway ----------------------------------------------------------------
  PAYWAY_BASE_URL: "https://developers.decidir.com/api/v2",
  PAYWAY_API_KEY_PCI: "dev_payway_pci_key_placeholder",
  PAYWAY_API_KEY_PUBLIC: "dev_public_key",
  PAYWAY_SDK_URL: "https://developers.decidir.com/static/v2.6.4/decidir.js",
  PAYWAY_SITE_ID: "dev-site",

  // --- Supabase --------------------------------------------------------------
  SUPABASE_URL: "https://doqghevvrfufsynwkzxj.supabase.co",

  // --- CORS ------------------------------------------------------------------
  CORS_ALLOWED_ORIGINS:
    "http://localhost:8080,http://localhost:8081,http://localhost:5173,http://localhost:3000",
  CORS_ALLOW_ANY: "true",

  // --- Ajustes ---------------------------------------------------------------
  PAYWAY_TIMEOUT_MS: "15000",
  RATE_LIMIT_WINDOW_MS: "60000",
  RATE_LIMIT_MAX_PAYMENTS: "20",
  IDEMPOTENCY_STALE_MS: "300000",

  // --- Banco de Comercio / BDC Conecta ---------------------------------------
  BDC_MODE: "sandbox",
  BDC_BASE_URL_SANDBOX: "https://dashboard.bdcconecta.com/api/sandboxtest",
  BDC_BASE_URL_HOMOLOGACION: "https://apihomo.bdcconecta.com",
  BDC_BASE_URL_PRODUCCION: "https://api.bdcconecta.com",
  BDC_MONEDA: "032",
  BDC_CONCEPTO: "VAR",
  BDC_TIMEOUT_MS: "20000",

  // Bundle PEM con el chain CA custom para validar a BDC. Ver nota en el
  // schema de `env.ts`: hoy ningun modulo lee esta variable, y el archivo
  // `certs/bdc-bundle.pem` no esta en el repo.
  BDC_CA_FILE: "certs/bdc-bundle.pem",
};
