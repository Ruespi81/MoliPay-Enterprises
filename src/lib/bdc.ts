/**
 * Cliente HTTP de BDC Conecta (Banco de Comercio / COELSA).
 *
 * Por que este archivo existe: la integracion con COELSA es unica para el
 * sistema de CVUs y no queremos que el resto del backend ensucie la logica
 * de headers / X-SIGNATURE / manejo de errores. Todo eso vive aca, detras
 * de una interfaz con 3 funciones (checkAlias, assignCvu, fetchAccount).
 *
 * Estado actual (oct 2026): la documentacion publica de BDC Conecta no esta
 * disponible sin autenticacion. El codigo de este archivo esta armado con
 * el shape razonable de la API conocido por la pagina de inicio de docs
 * (endpoints `Cuentas/alias_consulta`, `Cuentas/alias_alta`,
 * `Subcuentas/crear`, cabecera `X-SIGNATURE`).
 *
 * El dia que llegue el contrato real, los puntos a ajustar son UNICAMENTE:
 *   1. La construccion del header X-SIGNATURE (ver `buildSignature`).
 *   2. El path / payload exacto de cada endpoint.
 *   3. El mapeo del response (ver interfaces BdcAliasCheckResponse,
 *      BdcAssignCvuResponse).
 *
 * Nada de esto toca el resto del backend: las funciones exportadas tienen
 * contrato cerrado y dejan pasar la logica de negocio sin cambios.
 */

import { env } from "../env";

// ============================================================================
// Tipos del contrato (placeholders hasta la doc real)
// ============================================================================

export type BdcAliasCheckResponse =
  | { disponible: true }
  | { disponible: false; motivo?: string };

export type BdcAssignCvuResponse = {
  /** CVU de 22 digitos emitido por BDC/COELSA. */
  cvu: string;
  /** Alias asignado (el que devolvio el banco, puede diferir del pedido). */
  alias: string;
  /** ID de origin que devolvio COELSA, util para idempotencia. */
  originId?: string;
};

export class BdcError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "alias_taken"
      | "cuit_invalid"
      | "auth_failed"
      | "rate_limited"
      | "timeout"
      | "server_error"
      | "not_configured"
      | "unknown",
    public readonly httpStatus?: number,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = "BdcError";
  }
}

// ============================================================================
// Configuracion del cliente
// ============================================================================

const TIMEOUT_MS = env.BDC_TIMEOUT_MS;

/** True cuando el backend tiene credenciales de BDC para hablar de verdad. */
export function bdcIsLiveMode(): boolean {
  if (env.BDC_STUB_MODE) return false;
  return Boolean(env.BDC_API_KEY && env.BDC_SIGNING_SECRET);
}

// ============================================================================
// Helper: stub local (mismo algoritmo que `generarCbu()` del front admin)
// ============================================================================

/**
 * Generador local de CVU para desarrollo y modo fallback.
 *
 * Mismo prefijo `00000031` que el front admin. Por que existe dos veces:
 * cada proceso (front Hono vs bundle admin) corre aislado y necesita poder
 * generar CVUs localmente. Si te suena a duplicacion: lo es, pero al no ser
 * el camino critico, la duplicacion vale menos que un import cross-project
 * entre admin y backend.
 */
function stubGenerateCvu(): string {
  let r = "";
  for (let i = 0; i < 14; i++) r += Math.floor(Math.random() * 10).toString();
  return `00000031${r}`;
}

function stubCheckAlias(_alias: string): BdcAliasCheckResponse {
  // En stub cualquier alias esta "disponible". La validacion real sucede
  // cuando llegue la integracion.
  return { disponible: true };
}

// ============================================================================
// Construccion de la firma X-SIGNATURE
// ============================================================================

/**
 * Construye la firma `X-SIGNATURE` segun lo documentado por BDC Conecta.
 *
 * El algoritmo concreto (HMAC-SHA256 sobre `${method}+${path}+${body}+${timestamp}`)
 * es la version tipica de cualquier API que use X-SIGNATURE; se ajusta en
 * el dia que llegue la doc si resulta ser otro.
 *
 * Lo que SI sabemos por la pagina de inicio: la cabecera existe y es por
 * request (no por sesion), lo cual obliga a calcularla en cada llamada.
 */
async function buildSignature(
  method: string,
  path: string,
  body: string,
  timestamp: string,
): Promise<string> {
  if (!env.BDC_SIGNING_SECRET) {
    // bdcIsLiveMode() chequea esto antes; si llegamos aca es bug.
    throw new BdcError("BDC_SIGNING_SECRET no configurado", "not_configured");
  }
  const payload = `${method.toUpperCase()}${path}${body}${timestamp}`;
  // HMAC-SHA256 real via WebCrypto (SubtleCrypto), sin dependencias externas.
  // Si BDC usa otro algoritmo (HMAC-SHA512, hash canonico, etc) esto se
  // reemplaza por una sola funcion.
  return hmacSha256Hex(env.BDC_SIGNING_SECRET, payload);
}

/**
 * HMAC-SHA256 (RFC 2104) con WebCrypto. Es la unica implementacion: antes
 * convivia con un `hmacSha256Hex` sync que devolvia `"placeholder-" + hash`
 * no criptografico, lo cual habria firmado requests con una firma que BDC
 * rechaza (o peor, o que aceptaria por ser trivial de falsificar).
 *
 * `crypto.subtle` esta disponible de forma nativa en Bun, Node 19+, Deno y
 * browsers, asi que no hace falta un polyfill.
 */
async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await globalThis.crypto.subtle.sign("HMAC", key, enc.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// ============================================================================
// Cliente HTTP base
// ============================================================================

/**
 * Llamada HTTP a BDC. Maneja timeout, headers, X-SIGNATURE, y mapea
 * respuestas de error a `BdcError` tipado.
 *
 * El body es siempre JSON. La respuesta se devuelve como `unknown` y cada
 * operacion (alias, asignar, etc.) la valida contra la interfaz esperada.
 */
async function callBdc<TResponse>(
  method: "POST" | "GET",
  path: string,
  body: unknown,
): Promise<TResponse> {
  if (!bdcIsLiveMode()) {
    throw new BdcError(
      "BDC no configurado (BDC_STUB_MODE=true o faltan credenciales)",
      "not_configured",
    );
  }
  const url = `${env.BDC_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
  const bodyStr = body === undefined ? "" : JSON.stringify(body);
  const timestamp = new Date().toISOString();
  const signature = await buildSignature(method, path, bodyStr, timestamp);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": env.BDC_API_KEY!,
        "X-SIGNATURE": signature,
        "X-Timestamp": timestamp,
      },
      body: method === "POST" ? bodyStr : undefined,
      signal: ctrl.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    if ((e as Error).name === "AbortError") {
      throw new BdcError(`BDC timeout tras ${TIMEOUT_MS}ms`, "timeout");
    }
    throw new BdcError(
      `Error de red contra BDC: ${(e as Error).message}`,
      "server_error",
    );
  }
  clearTimeout(timer);

  let parsed: unknown = undefined;
  const text = await res.text();
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      // BDC devolvio algo que no es JSON. Lo pasamos crudo en el body del error.
    }
  }

  if (res.ok) return parsed as TResponse;

  // Mapeo de errores tipados segun codigos de error centralizados de BDC.
  // El catalogo exacto de codigos sale de `/codigo_de_errores` en la doc.
  // Mientras tanto, mapeamos basico por HTTP status + un campo `code` que
  // varias APIs REST suelen incluir.
  const codeFromBody =
    typeof parsed === "object" && parsed !== null && "code" in parsed
      ? String((parsed as { code: unknown }).code)
      : null;

  const map: Record<number, BdcError["code"]> = {
    401: "auth_failed",
    403: "auth_failed",
    404: "server_error",
    409: "alias_taken",
    422: "cuit_invalid",
    429: "rate_limited",
    500: "server_error",
    502: "server_error",
    503: "server_error",
    504: "server_error",
  };

  const code = (codeFromBody as BdcError["code"]) ?? map[res.status] ?? "unknown";
  throw new BdcError(
    `BDC ${res.status}: ${text.slice(0, 200)}`,
    code,
    res.status,
    parsed ?? text,
  );
}

// ============================================================================
// API publica (la usan las routes/Hono, no el resto del codigo)
// ============================================================================

/**
 * Verifica si un alias esta libre en la red interbancaria nacional.
 *
 * El endpoint concreto (`/api/v1/aliases/{alias}/availability` vs
 * `/Cuentas/alias_consulta` con payload) se ajusta el dia que llegue la doc.
 * La interfaz publica NO cambia.
 */
export async function checkAlias(
  alias: string,
  /** Opcional: el banco sponsor del cliente titular, si aplica. */
  _origen?: "BDC" | "OTRO",
): Promise<BdcAliasCheckResponse> {
  if (!bdcIsLiveMode()) return stubCheckAlias(alias);
  // Path de la doc (placeholder): /Cuentas/alias_consulta
  return callBdc<BdcAliasCheckResponse>("POST", "/Cuentas/alias_consulta", {
    alias,
  });
}

/**
 * Pide a BDC/COELSA que cree la subcuenta y devuelva el CVU emitido + alias.
 *
 * Si el alias ya esta tomado, `BdcError("alias_taken")`.
 * Si el CUIT no es valido, `BdcError("cuit_invalid")`.
 */
export async function assignCvu(input: {
  cuit: string;
  alias?: string;
  /** Nombre del titular, solo para trazabilidad en BDC. */
  titularNombre: string;
  /** Tipo de subcuenta (Operativa / Recaudacion / etc.). */
  tipo: "Operativa" | "Recaudacion" | "Garantias" | "Sueldos";
}): Promise<BdcAssignCvuResponse> {
  if (!bdcIsLiveMode()) {
    return {
      cvu: stubGenerateCvu(),
      alias: input.alias ?? "",
      originId: undefined,
    };
  }
  // Path placeholder: BDC/COELSA emite CVU al crear la subcuenta.
  return callBdc<BdcAssignCvuResponse>("POST", "/Subcuentas/crear", {
    cuit: input.cuit,
    alias: input.alias,
    titular: input.titularNombre,
    tipo: input.tipo,
  });
}
