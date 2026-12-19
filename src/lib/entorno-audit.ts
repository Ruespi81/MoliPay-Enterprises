/**
 * Revision de la configuracion al arrancar en produccion.
 *
 * No impide el arranque (la validacion obligatoria vive en `env.ts`): deja en el
 * log, una sola vez y con el nombre de cada variable, lo que conviene revisar
 * antes de operar con dinero real. Es una funcion pura para poder probarla.
 */
export type ConfigRevisable = {
  NODE_ENV: string;
  CORS_ALLOW_ANY: boolean;
  CRON_SECRET: string;
  WEBHOOK_SECRET_PHRASE: string;
  API_SECRETS_KEY: string;
  BDC_MODE: string;
  PAYWAY_BASE_URL: string;
};

export function auditarEntorno(cfg: ConfigRevisable, simulacionHabilitada: boolean): string[] {
  if (cfg.NODE_ENV !== "production") return [];
  const avisos: string[] = [];
  if (cfg.CORS_ALLOW_ANY) {
    avisos.push("CORS_ALLOW_ANY=true acepta cualquier origen; fijar CORS_ALLOWED_ORIGINS y poner CORS_ALLOW_ANY=false cuando el dominio del checkout sea fijo");
  }
  if (!cfg.CRON_SECRET) avisos.push("CRON_SECRET sin definir: los crons y las rutas operativas de /api/bdc responden 503");
  if (!cfg.WEBHOOK_SECRET_PHRASE) avisos.push("WEBHOOK_SECRET_PHRASE sin definir: el webhook de dinero entrante responde 503");
  if (!cfg.API_SECRETS_KEY) avisos.push("API_SECRETS_KEY sin definir: la API publica /v1, las llaves y los webhooks salientes estan desactivados");
  if (cfg.BDC_MODE !== "produccion") avisos.push(`BDC_MODE=${cfg.BDC_MODE}: las transferencias no usan el banco de produccion`);
  if (/decidir\.com|sandbox/i.test(cfg.PAYWAY_BASE_URL)) {
    avisos.push("PAYWAY_BASE_URL apunta a un entorno de pruebas de Payway");
  }
  if (simulacionHabilitada) avisos.push("PAYWAY_SIMULATE_ENABLED=true: /api/payway/simulate registra ventas aprobadas sin dinero real");
  return avisos;
}
