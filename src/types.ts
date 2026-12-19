/**
 * Tipos del contexto de Hono.
 *
 * Sin esto, `c.get("requestId")` devuelve `never` y hay que castear a mano en
 * cada handler. Declarar las variables aca las hace verificar por TypeScript.
 */
/** Contexto de un request a /v1 ya autenticado (lo arma middleware/api-auth). */
export type ApiContexto = {
  /** Comercio principal del cliente (el mas antiguo); null si no tiene comercios. */
  comercioId: string | null;
  /** Todos los comercios del cliente duenio de la llave. */
  comercioIds: string[];
  integracionId: string;
  apiKeyId: string;
  ambiente: "Homologacion" | "Produccion";
  legajo: string;
};

export type AppEnv = {
  Variables: {
    requestId: string;
    siteTransactionId: string | null;
    api: ApiContexto;
    /** Body crudo del request a /v1 (ya leido para verificar la firma). */
    apiBody: string;
  };
};