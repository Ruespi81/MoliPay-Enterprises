import type { Context, Next } from "hono";
import type { ApiContexto, AppEnv } from "../types";
import { env } from "../env";
import { supabaseAdmin } from "../supabase";
import { clientIp } from "./security";
import { cifradoDisponible, descifrarSecreto, firmasIguales, hmacHex, mensajeFirmado, sha256Hex } from "../lib/api-crypto";
import { EventThrottle, recordSecurityEvent } from "../lib/security-events";

/**
 * Autenticacion de la API publica /v1.
 *
 * Forma normal (la que se documenta): el body va como JSON comun y la
 * credencial en un solo header, como cualquier API:
 *
 *   Authorization: Bearer mp_sec_...
 *
 * El ambiente (Sandbox o Produccion) sale de la llave a la que pertenece ese
 * secreto. Tambien se acepta `X-MoliPay-ApiKey` + `X-MoliPay-Secret`.
 *
 * Opcional, para quien quiera firmar: `X-MoliPay-ApiKey`,
 * `X-MoliPay-Timestamp` y `X-MoliPay-Signature` =
 * HMAC-SHA256(secret, `${ts}.${METODO}.${ruta?query}.${body}`).
 *
 * Despues de identificar la llave, `validar_acceso_api` controla estado,
 * ambiente, IP, endpoint, permiso y cupo (denegando por defecto).
 */

const MAX_BODY = 1_000_000;

export function errorApi(c: Context<AppEnv>, http: number, codigo: string, mensaje: string, extra: Record<string, unknown> = {}) {
  return c.json(
    { ok: false, error: { codigo, mensaje, ...extra }, request_id: c.get("requestId") },
    http as 400,
  );
}

type Validacion = {
  autorizado: boolean;
  http: number;
  codigo: string;
  mensaje: string;
  comercio_id?: string | null;
  comercio_ids?: string[];
  integracion_id?: string;
  api_key_id?: string;
  ambiente?: "Homologacion" | "Produccion";
  legajo?: string;
  limite?: number;
  restante?: number;
  reintentar_en?: number;
};

type Credencial = { api_key_id: string; ambiente: string; secret_cifrado?: string; api_key?: string };

// Credenciales invalidas -> security_events (api_key.auth_failed). Un evento por
// IP y motivo por minuto; los repetidos se cuentan en el siguiente.
const authFailureThrottle = new EventThrottle(60_000);

type FailedKey = { apiKeyId?: string; apiKey?: string };

async function recordAuthFailure(c: Context<AppEnv>, ip: string, path: string, reason: string, key: FailedKey) {
  const suppressed = authFailureThrottle.take(`${ip}|${reason}`);
  if (suppressed === null) return;
  // Solo el prefijo de una API key con formato valido; nunca el secreto ni la firma.
  const keyPrefix = key.apiKey && /^mp_(test|live)_/.test(key.apiKey) ? key.apiKey.slice(0, 12) : null;
  await recordSecurityEvent({
    action: "api_key.auth_failed",
    outcome: "failure",
    actorType: "anonymous",
    targetType: key.apiKeyId ? "api_key" : null,
    targetId: key.apiKeyId ?? null,
    ip,
    userAgent: c.req.header("user-agent") ?? null,
    source: "back:api-auth",
    requestId: c.get("requestId"),
    metadata: {
      reason_code: reason,
      method: c.req.method,
      path,
      key_prefix: keyPrefix,
      suppressed_previous_window: suppressed,
    },
  });
}

export async function apiAuth(c: Context<AppEnv>, next: Next) {
  const t0 = Date.now();
  const url = new URL(c.req.url);
  const ruta = url.pathname.replace(/\/+$/, "") || "/";
  const ip = clientIp(c);
  const auth = c.req.header("authorization")?.trim() ?? "";
  const bearer = /^Bearer\s+/i.test(auth) ? auth.replace(/^Bearer\s+/i, "").trim() : "";
  const apiKey = c.req.header("x-molipay-apikey")?.trim() ?? "";
  const secretHeader = c.req.header("x-molipay-secret")?.trim() ?? "";
  const firma = c.req.header("x-molipay-signature")?.trim() ?? "";
  const ts = c.req.header("x-molipay-timestamp")?.trim() ?? "";

  // Lo que se sabe del llamador, para el log.
  const log: { integracion?: string; comercio?: string; llave?: string; ambiente?: string } = {};
  const registrar = async (status: number, codigo: string | null) => {
    if (!log.llave) return; // sin llave valida no hay a quien atribuirlo
    try {
      await supabaseAdmin.rpc("api_registrar_log", {
        p_integracion_id: log.integracion ?? null,
        p_comercio_id: log.comercio ?? null,
        p_api_key_id: log.llave,
        p_ambiente: log.ambiente ?? null,
        p_metodo: c.req.method,
        p_ruta: ruta,
        p_status: status,
        p_latencia_ms: Date.now() - t0,
        p_ip: ip,
        p_request_id: c.get("requestId"),
        p_codigo_error: codigo,
      });
    } catch (e) {
      console.error(`[api] no se pudo registrar el log: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const rechazar = async (http: number, codigo: string, mensaje: string, extra: Record<string, unknown> = {}) => {
    await registrar(http, codigo);
    return errorApi(c, http, codigo, mensaje, extra);
  };
  // 401 por credencial invalida: ademas queda como evento de seguridad.
  const authFailed = async (codigo: string, mensaje: string, key: FailedKey = {}) => {
    await recordAuthFailure(c, ip, ruta, codigo, key);
    return key.apiKeyId ? rechazar(401, codigo, mensaje) : errorApi(c, 401, codigo, mensaje);
  };

  if (!cifradoDisponible()) {
    return errorApi(c, 503, "NOT_CONFIGURED", "La API no está disponible en este momento");
  }
  if (Number(c.req.header("content-length") ?? 0) > MAX_BODY) {
    return errorApi(c, 413, "PAYLOAD_TOO_LARGE", "El body supera 1 MB");
  }
  const body = ["GET", "HEAD", "DELETE"].includes(c.req.method) ? "" : await c.req.text();
  if (body.length > MAX_BODY) return errorApi(c, 413, "PAYLOAD_TOO_LARGE", "El body supera 1 MB");

  // --- Identificar la llave --------------------------------------------------
  let cred: Credencial | null = null;
  const secretoPlano = bearer || secretHeader;

  if (secretoPlano) {
    // Forma normal: la Secret Key.
    if (!/^mp_sec_[A-Za-z0-9]{24,64}$/.test(secretoPlano)) {
      return authFailed("INVALID_SECRET", "Secret Key inválida. Usá Authorization: Bearer mp_sec_...");
    }
    const { data, error } = await supabaseAdmin.rpc("api_credencial_por_secreto", { p_secret_hash: sha256Hex(secretoPlano) });
    if (error) {
      console.error(`[api] api_credencial_por_secreto: ${error.message}`);
      return errorApi(c, 500, "INTERNAL", "Error interno");
    }
    if (!data) return authFailed("INVALID_SECRET", "Secret Key inválida o revocada");
    cred = data as Credencial;
    if (apiKey && cred.api_key !== apiKey) {
      return authFailed("KEY_MISMATCH", "La Secret Key no corresponde a esa API Key", { apiKey });
    }
    log.llave = cred.api_key_id;
    log.ambiente = cred.ambiente;
  } else if (apiKey && firma && ts) {
    // Opcional: firma HMAC con timestamp.
    if (!/^mp_(test|live)_[A-Za-z0-9]{24,64}$/.test(apiKey)) {
      return authFailed("INVALID_API_KEY", "API Key inválida");
    }
    if (!/^\d{9,11}$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > env.API_TIMESTAMP_TOLERANCE_SEC) {
      return authFailed("TIMESTAMP_OUT_OF_RANGE",
        `X-MoliPay-Timestamp debe ser unix en segundos y estar a menos de ${env.API_TIMESTAMP_TOLERANCE_SEC} s del reloj del servidor`);
    }
    const { data, error } = await supabaseAdmin.rpc("api_credencial", { p_api_key: apiKey });
    if (error) {
      console.error(`[api] api_credencial: ${error.message}`);
      return errorApi(c, 500, "INTERNAL", "Error interno");
    }
    if (!data) return authFailed("INVALID_API_KEY", "API Key inválida o revocada", { apiKey });
    cred = data as Credencial;
    log.llave = cred.api_key_id;
    log.ambiente = cred.ambiente;
    let secreto: string;
    try {
      secreto = descifrarSecreto(cred.secret_cifrado ?? "");
    } catch (e) {
      console.error(`[api] no se pudo descifrar el secreto de ${cred.api_key_id}: ${e instanceof Error ? e.message : String(e)}`);
      return rechazar(500, "INTERNAL", "Error interno");
    }
    const esperada = hmacHex(secreto, mensajeFirmado(ts, c.req.method, url.pathname + url.search, body));
    if (!firmasIguales(esperada, firma)) {
      return authFailed("INVALID_SIGNATURE", "La firma no coincide con el request", { apiKeyId: cred.api_key_id, apiKey });
    }
  } else {
    return authFailed("MISSING_CREDENTIALS", "Falta la credencial. Mandá el header Authorization: Bearer <tu Secret Key>");
  }

  // --- Estado, ambiente, IP, endpoint, permiso y cupo --------------------------
  const { data: val, error: valErr } = await supabaseAdmin.rpc("validar_acceso_api", {
    p_api_key_id: cred.api_key_id,
    p_metodo: c.req.method,
    p_ruta: ruta,
    p_ip: ip,
  });
  if (valErr || !val) {
    console.error(`[api] validar_acceso_api: ${valErr?.message ?? "sin respuesta"}`);
    return rechazar(500, "INTERNAL", "Error interno");
  }
  const v = val as Validacion;
  log.integracion = v.integracion_id;
  log.comercio = v.comercio_id ?? undefined;
  if (v.limite != null) {
    c.header("X-RateLimit-Limit", String(v.limite));
    c.header("X-RateLimit-Remaining", String(v.restante ?? 0));
  }
  if (!v.autorizado) {
    if (v.reintentar_en) c.header("Retry-After", String(v.reintentar_en));
    return rechazar(v.http, v.codigo, v.mensaje);
  }

  const ctx: ApiContexto = {
    comercioId: v.comercio_id ?? null,
    comercioIds: v.comercio_ids ?? [],
    integracionId: v.integracion_id!,
    apiKeyId: v.api_key_id!,
    ambiente: v.ambiente!,
    legajo: v.legajo!,
  };
  c.set("api", ctx);
  c.set("apiBody", body);
  c.header("X-MoliPay-Ambiente", ctx.ambiente === "Produccion" ? "produccion" : "sandbox");

  await next();
  await registrar(c.res.status, c.res.status >= 400 ? `HTTP_${c.res.status}` : null);
}
