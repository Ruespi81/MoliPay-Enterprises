import { env } from "../env";

/**
 * Cliente HTTP de Payway.
 *
 * Decisiones relevantes para un flujo de cobro:
 *
 * 1. La API Key viaja en el header `apikey`, no en Authorization. Es lo que
 *    define la doc de Payway.
 * 2. Timeout obligatorio en cada request: un cobro nunca puede quedar colgado
 *    indefinidamente. Un timeout sin `AbortController` deja conexiones abiertas y, en un
 *    escenario de reintentos, puede dejar Requests huerfanos hacia Payway.
 * 3. Retry solo en condiciones que NO ambiguan la operacion: 429 y 5xx con
 *    backoff y jitter. Un 4xx (salvo 429) es un rechazo de negocio: reintentar
 *    no lo va a cambiar y solo multiplica la carga.
 * 4. El cuerpo de la respuesta se lee una sola vez y se cachea, para poder
 *    mapear errores sin volver a consumir el stream.
 */

export type PaywayCreatePaymentRequest = {
  site_transaction_id: string;
  token: string;
  payment_method_id: number;
  /** Los 6 primeros digitos de la tarjeta. Obligatorio: Payway lo valida
   *  contra el payment_method_id y contra el token. */
  bin: string;
  /** En centavos (Payway opera en la unidad minima). */
  amount: number;
  currency: string;
  installments: number;
  description: string;

  /**
   * Tipo de pago. Payway lo exige siempre: omitirlo devuelve 400
   * `param_required: payment_type`.
   *
   * - `single`: un solo cobro. Es el unico que usa MOLIPAY hoy.
   * - `distributed`: el cobro se reparte entre varios comercios y obliga a
   *   llenar `sub_payments` con la parte de cada uno.
   */
  payment_type: "single" | "distributed";

  /**
   * Datos del pagador para el pago tokenizado.
   *
   * Solo `email`: es lo unico que el esquema de `POST /payments` documenta
   * dentro de `customer` (junto con `id`, que MOLIPAY no usa).
   *
   * DELIBERADAMENTE no se manda `identification`. La identificacion del titular
   * ya viaja en la tokenizacion, dentro de `card_holder_identification`. Al
   * mandarla tambien aca, Payway la parsea con el deserializador del otro
   * endpoint, donde `type` es un enum NUMERICO (`IdentificationType.fromId(1)`),
   * y responde 500 `For input string: "dni"`.
   */
  customer?: {
    email?: string;
  };
  /**
   * Lista de sub-pagos. En el flujo simple va VACIA, pero Payway la exige
   * siempre: omitirla devuelve 400 `param_required: sub_payments`. Verificado
   * contra sandbox; la doc lo dice como "debe enviarse una lista vacia".
   */
  sub_payments: Array<{ site_id: string; amount: number; installments: number }>;
};

export type PaywayPaymentResponse = {
  id?: number | string;
  payment_id?: number | string;
  site_transaction_id?: string;
  site_operation_id?: string;
  status?: string;
  status_detail?: string;
  status_code?: number;
  payment_method_id?: number;
  amount?: number;
  installments?: number;
  currency?: string;
  confirmed?: {
    id?: number | string;
    origin_amount?: number;
    date?: string;
  };
  /** Presente en algunos errores de la pasarela. */
  message?: string;
  error?: string;
  error_description?: string;
};

/** Error de negocio devuelto al cliente final, ya saneado. */
export class PaywayError extends Error {
  readonly kind: "rejected" | "upstream_unavailable" | "bad_request" | "unknown";
  readonly httpStatus: number;
  readonly statusDetail?: string;
  readonly paywayStatus?: string;
  /** Campos que la pasarela rechazo. Vacio si el error no los specifics. */
  readonly rejectedParams: string[];

  /**
   * Cuerpo crudo de la respuesta de Payway, tal cual llego.
   *
   * Antes se descartaba al construir el error, y con el se perdia lo unico que
   * permitia entender un rechazo: `extractUpstreamError` aplana el cuerpo a un
   * mensaje mas una lista de campos, asi que cualquier detalle que no este en
   * `message`/`validation_errors`/`errors` llegaba al log como un string
   * generico. Un 400 con la causa en otra parte del cuerpo era indistinguible de
   * uno sin causa.
   *
   * Se expone para diagnostico, siempre pasado por el saneador del route antes
   * de salir a la red: este objeto puede contener datos de tarjeta.
   */
  readonly rawBody: unknown;

  /**
   * Cuerpo como texto, para cuando NO era JSON.
   *
   * Un 502 de un proxy devuelve HTML, y `rawText` es lo unico que permite
   * distinguir "Payway contesto algo raro" de "Payway no contesto".
   */
  readonly rawText: string | null;

  constructor(opts: {
    kind: PaywayError["kind"];
    message: string;
    httpStatus: number;
    statusDetail?: string;
    paywayStatus?: string;
    rejectedParams?: string[];
    rawBody?: unknown;
    rawText?: string | null;
  }) {
    super(opts.message);
    this.name = "PaywayError";
    this.kind = opts.kind;
    this.httpStatus = opts.httpStatus;
    this.statusDetail = opts.statusDetail;
    this.paywayStatus = opts.paywayStatus;
    this.rejectedParams = opts.rejectedParams ?? [];
    this.rawBody = opts.rawBody ?? null;
    this.rawText = opts.rawText ?? null;
  }
}

/**
 * Maximo real de `site_transaction_id` en Payway.
 *
 * Verificado contra sandbox: 40 caracteres responde 201, 41 responde
 * 400 `site_transaction_id (invalid_param)`.
 *
 * Ojo con el codigo de error: `invalid_param` NO significa "id repetido". Payway
 * usa `repeated` para lo duplicado (asi responde un `token` reenviado, que si se
 * compro). `invalid_param` es un id mal formado, y en la practica siempre fue
 * longitud.
 */
export const PAYWAY_SITE_TXN_MAX = 40;

/**
 * True si Payway rechazo el `site_transaction_id` por formato.
 *
 * Es un defecto NUESTRO, no un problema del pagador: el id lo genera el
 * checkout. Por eso no corresponde decirle que "reintente" ni que "recargue",
 * porque un reintento regenera el id con el mismo defecto y falla igual.
 */
export function isInvalidSiteTransactionId(err: unknown): boolean {
  if (!(err instanceof PaywayError)) return false;
  if (err.kind !== "bad_request") return false;
  if (err.rejectedParams.includes("site_transaction_id")) return true;
  // Formato API Manager: `params` viene vacio y el detalle va en el mensaje.
  return /site_transaction_id/.test(err.message);
}

/**
 * Detalle de un error de la pasarela, ya normalizado.
 *
 * Payway no usa un unico formato de error, y `safeMessage` mirando solo
 * `message`/`error` devolvia el fallback genérico para TODOS los 400, dejando
 * ciego al que depura. Los tres formatos reales verificados:
 *
 *   1. REST v2:      { error_type, validation_errors: [{ code, param }] }
 *   2. API Manager:  { errors: [{ status, code, title }] }        (host Gateway)
 *   3. Generico:     { message } / { error_description }
 */
type UpstreamError = {
  message: string;
  code: string | null;
  params: string[];
};

/**
 * Traduce el cuerpo de error de Payway a algo legible.
 *
 * `params` lista los campos concretos que la pasarela rechazo. Es la
 * informacion que de verdad sirve para corregir una integracion: sin esto un
 * 400 por `sub_payments` es indistinguible de uno por cualquier otro campo.
 */
function extractUpstreamError(body: unknown, fallback: string): UpstreamError {
  const empty: UpstreamError = { message: fallback, code: null, params: [] };
  if (!body || typeof body !== "object") return empty;
  const b = body as Record<string, unknown>;

  // Formato 1: REST v2 con validation_errors
  if (Array.isArray(b.validation_errors)) {
    const items = b.validation_errors as Array<Record<string, unknown>>;
    const params = items
      .map((i) => String(i.param ?? i.field ?? ""))
      .filter(Boolean);
    const codes = items.map((i) => String(i.code ?? "")).filter(Boolean);
    const detail = items
      .map((i) => {
        const p = i.param ?? i.field;
        const c = i.code;
        if (p && c) return `${String(p)} (${String(c)})`;
        return String(p ?? c ?? "");
      })
      .filter(Boolean);
    return {
      message: `${String(b.error_type ?? "invalid_request")}${detail.length ? `: ${detail.join("; ")}` : ""}`,
      code: codes[0] ?? null,
      params,
    };
  }

  // Formato 2: API Manager (host Gateway)
  if (Array.isArray(b.errors)) {
    const items = b.errors as Array<Record<string, unknown>>;
    const title = String(items[0]?.title ?? items[0]?.code ?? "error");
    return { message: title, code: String(items[0]?.code ?? "") || null, params: [] };
  }

  // Formato 3: generico
  for (const key of ["message", "error_description", "error"]) {
    const v = b[key];
    if (typeof v === "string" && v.length > 0 && v.length < 300) {
      return { message: v, code: null, params: [] };
    }
  }

  return empty;
}

/** Backoff exponencial con jitter. */
function backoffMs(attempt: number): number {
  const base = Math.min(250 * 2 ** attempt, 2_000);
  return base + Math.floor(Math.random() * 100);
}

const MAX_ATTEMPTS = 3;

/**
 * Ejecuta un pago contra Payway.
 *
 * IMPORTANTE sobre reintentos: el unico reintento automaticamente seguro es
 * cuando Payway no llego a procesar la operacion (timeout previo a enviar, o
 * 5xx/429 explicitos). Aun ahi, la idempotencia la garantiza el
 * `site_transaction_id`: si el primer intento llego a cobrarse y la respuesta
 * se perdio, el reintento con el mismo id es rechazado por Payway en vez de
 * duplicar el cobro. Esa es la razon de usar un id estable por intento.
 */
export async function createPayment(
  payload: PaywayCreatePaymentRequest,
  opts: { requestId?: string } = {},
): Promise<PaywayPaymentResponse> {
  let lastError: unknown;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, backoffMs(attempt - 1)));
    }

    try {
      const res = await fetch(`${env.PAYWAY_BASE_URL}/payments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: env.PAYWAY_API_KEY_PCI,
          ...(opts.requestId ? { "X-Request-Id": opts.requestId } : {}),
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(env.PAYWAY_TIMEOUT_MS),
      });

      const raw = await res.text();
      let parsed: PaywayPaymentResponse | undefined;
      try {
        parsed = raw ? (JSON.parse(raw) as PaywayPaymentResponse) : undefined;
      } catch {
        parsed = undefined;
      }

      if (res.ok) {
        if (!parsed) {
          throw new PaywayError({
            kind: "unknown",
            message: "Payway devolvio una respuesta vacia o ilegible",
            httpStatus: 502,
            rawBody: parsed,
            rawText: raw,
          });
        }
        return parsed;
      }

      // 429: throttling. Reintentable.
      if (res.status === 429) {
        lastError = new PaywayError({
          kind: "upstream_unavailable",
          message: "Payway esta saturado, reintentando",
          httpStatus: 503,
          statusDetail: parsed?.status_detail,
          rawBody: parsed,
          rawText: raw,
        });
        continue;
      }

      // 5xx: la pasarela fallo. Puede o no haber procesado. Se reintenta, la
      // idempotencia protege del doble cobro.
      if (res.status >= 500) {
        const up = extractUpstreamError(parsed, "Payway no esta disponible");
        lastError = new PaywayError({
          kind: "upstream_unavailable",
          message: up.message,
          httpStatus: 503,
          statusDetail: parsed?.status_detail,
          rejectedParams: up.params,
          rawBody: parsed,
          rawText: raw,
        });
        continue;
      }

      // 4xx: error de negocio o de peticion. No reintentable.
      const up = extractUpstreamError(parsed, "Payway rechazo la operacion");
      throw new PaywayError({
        kind: res.status === 403 ? "rejected" : "bad_request",
        message: up.message,
        httpStatus: res.status,
        rejectedParams: up.params,
        statusDetail: parsed?.status_detail,
        paywayStatus: parsed?.status,
        rawBody: parsed,
        rawText: raw,
      });
    } catch (err) {
      if (err instanceof PaywayError && err.kind !== "upstream_unavailable") {
        throw err;
      }

      // Timeout o fallo de red.
      const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      lastError = new PaywayError({
        kind: "upstream_unavailable",
        message: isTimeout
          ? "Payway no respondio a tiempo"
          : "No se pudo conectar con Payway",
        httpStatus: 504,
      });
    }
  }

  throw lastError instanceof PaywayError
    ? lastError
    : new PaywayError({
        kind: "upstream_unavailable",
        message: "No se pudo completar la operacion con Payway",
        httpStatus: 503,
      });
}

export async function confirmPayment(
  paymentId: string | number,
  amount: number,
  opts: { requestId?: string } = {},
): Promise<PaywayPaymentResponse> {
  let lastError: unknown;
  const pid = String(paymentId);

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, backoffMs(attempt - 1)));
    }

    try {
      const res = await fetch(`${env.PAYWAY_BASE_URL}/payments/${encodeURIComponent(pid)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          apikey: env.PAYWAY_API_KEY_PCI,
          ...(opts.requestId ? { "X-Request-Id": opts.requestId } : {}),
        },
        body: JSON.stringify({ amount }),
        signal: AbortSignal.timeout(env.PAYWAY_TIMEOUT_MS),
      });

      const raw = await res.text();
      let parsed: PaywayPaymentResponse | undefined;
      try {
        parsed = raw ? (JSON.parse(raw) as PaywayPaymentResponse) : undefined;
      } catch {
        parsed = undefined;
      }

      if (res.ok) {
        if (!parsed) {
          throw new PaywayError({
            kind: "unknown",
            message: "Payway devolvio una respuesta vacia o ilegible",
            httpStatus: 502,
            rawBody: parsed,
            rawText: raw,
          });
        }
        return parsed;
      }

      if (res.status === 429) {
        lastError = new PaywayError({
          kind: "upstream_unavailable",
          message: "Payway esta saturado, reintentando",
          httpStatus: 503,
          statusDetail: parsed?.status_detail,
          rawBody: parsed,
          rawText: raw,
        });
        continue;
      }

      if (res.status >= 500) {
        const up = extractUpstreamError(parsed, "Payway no esta disponible");
        lastError = new PaywayError({
          kind: "upstream_unavailable",
          message: up.message,
          httpStatus: 503,
          statusDetail: parsed?.status_detail,
          rejectedParams: up.params,
          rawBody: parsed,
          rawText: raw,
        });
        continue;
      }

      const up = extractUpstreamError(parsed, "Payway rechazo la operacion");
      throw new PaywayError({
        kind: res.status === 403 ? "rejected" : "bad_request",
        message: up.message,
        rejectedParams: up.params,
        httpStatus: res.status,
        statusDetail: parsed?.status_detail,
        paywayStatus: parsed?.status,
        rawBody: parsed,
        rawText: raw,
      });
    } catch (err) {
      if (err instanceof PaywayError && err.kind !== "upstream_unavailable") {
        throw err;
      }

      const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      lastError = new PaywayError({
        kind: "upstream_unavailable",
        message: isTimeout
          ? "Payway no respondio a tiempo"
          : "No se pudo conectar con Payway",
        httpStatus: 504,
      });
    }
  }

  throw lastError instanceof PaywayError
    ? lastError
    : new PaywayError({
        kind: "upstream_unavailable",
        message: "No se pudo completar la operacion con Payway",
        httpStatus: 503,
      });
}

export async function findPaymentBySiteOperationId(
  siteOperationId: string,
  opts: { requestId?: string } = {},
): Promise<PaywayPaymentResponse | null> {
  const url = new URL(`${env.PAYWAY_BASE_URL}/payments`);
  url.searchParams.set("siteOperationId", siteOperationId);

  try {
    const res = await fetch(url.toString(), {
      method: "GET",
      headers: {
        apikey: env.PAYWAY_API_KEY_PCI,
        ...(opts.requestId ? { "X-Request-Id": opts.requestId } : {}),
      },
      signal: AbortSignal.timeout(env.PAYWAY_TIMEOUT_MS),
    });

    const raw = await res.text();
    let parsed: unknown;
    try {
      parsed = raw ? JSON.parse(raw) : undefined;
    } catch {
      parsed = undefined;
    }

    if (!res.ok) {
      if (res.status >= 500 || res.status === 429) {
        throw new PaywayError({
          kind: "upstream_unavailable",
          message: "No se pudo consultar el estado del pago",
          httpStatus: 503,
          rawBody: parsed,
          rawText: raw,
        });
      }
      return null;
    }

    if (!parsed) return null;
    if (Array.isArray(parsed)) {
      return (parsed[0] as PaywayPaymentResponse) ?? null;
    }
    if (typeof parsed === "object" && "results" in (parsed as Record<string, unknown>)) {
      const results = (parsed as { results?: unknown[] }).results;
      if (Array.isArray(results) && results[0]) return results[0] as PaywayPaymentResponse;
    }
    if (typeof parsed === "object" && "payments" in (parsed as Record<string, unknown>)) {
      const payments = (parsed as { payments?: unknown[] }).payments;
      if (Array.isArray(payments) && payments[0]) return payments[0] as PaywayPaymentResponse;
    }
    return parsed as PaywayPaymentResponse;
  } catch (err) {
    if (err instanceof PaywayError) throw err;
    const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new PaywayError({
      kind: "upstream_unavailable",
      message: isTimeout ? "Payway no respondio a tiempo" : "No se pudo conectar con Payway",
      httpStatus: 504,
    });
  }
}
// ---------------------------------------------------------------------------
// Devoluciones y consulta de un pago
// ---------------------------------------------------------------------------

export type PaywayRefundResult =
  /** Payway contesto: aprobada o rechazada, con su cuerpo. */
  | { outcome: "approved" | "rejected"; refundId?: string; status?: string; message?: string; body: unknown }
  /** Sin respuesta clara (timeout, red, 5xx): la devolucion pudo haberse hecho. */
  | { outcome: "uncertain"; message: string };

/**
 * Devolucion total (sin monto) o parcial (monto en pesos) de un pago:
 * POST /payments/{id}/refunds.
 *
 * Sin reintentos: un reintento despues de un timeout puede devolver dos veces.
 * Lo que no tiene respuesta clara vuelve como "uncertain" y lo resuelve el
 * polling consultando el pago.
 */
export async function refundPayment(
  paymentId: string,
  amount?: number,
  opts: { requestId?: string } = {},
): Promise<PaywayRefundResult> {
  let res: Response;
  try {
    res = await fetch(`${env.PAYWAY_BASE_URL}/payments/${encodeURIComponent(paymentId)}/refunds`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env.PAYWAY_API_KEY_PCI,
        ...(opts.requestId ? { "X-Request-Id": opts.requestId } : {}),
      },
      body: JSON.stringify(amount != null ? { amount: Math.round(amount * 100) } : {}),
      signal: AbortSignal.timeout(env.PAYWAY_TIMEOUT_MS),
    });
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return { outcome: "uncertain", message: isTimeout ? "Payway no respondio a tiempo" : "No se pudo conectar con Payway" };
  }

  const raw = await res.text();
  let parsed: { id?: number | string; status?: string } | undefined;
  try {
    parsed = raw ? JSON.parse(raw) : undefined;
  } catch {
    parsed = undefined;
  }

  if (res.status >= 500 || res.status === 429) {
    return { outcome: "uncertain", message: `Payway respondio ${res.status}` };
  }
  if (!res.ok) {
    const up = extractUpstreamError(parsed, "Payway rechazo la devolucion");
    return { outcome: "rejected", status: parsed?.status, message: up.message, body: parsed ?? raw };
  }
  const status = String(parsed?.status ?? "").toLowerCase();
  if (status && status !== "approved") {
    return { outcome: "rejected", status, message: `Payway devolvio estado ${status}`, body: parsed };
  }
  return {
    outcome: "approved",
    refundId: parsed?.id != null ? String(parsed.id) : undefined,
    status: status || "approved",
    body: parsed,
  };
}

/** Estado actual de un pago: GET /payments/{id}. null si Payway no lo encuentra. */
export async function getPayment(
  paymentId: string,
  opts: { requestId?: string } = {},
): Promise<PaywayPaymentResponse | null> {
  const res = await fetch(`${env.PAYWAY_BASE_URL}/payments/${encodeURIComponent(paymentId)}`, {
    method: "GET",
    headers: {
      apikey: env.PAYWAY_API_KEY_PCI,
      ...(opts.requestId ? { "X-Request-Id": opts.requestId } : {}),
    },
    signal: AbortSignal.timeout(env.PAYWAY_TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  const raw = await res.text();
  if (!res.ok) {
    throw new PaywayError({
      kind: res.status >= 500 || res.status === 429 ? "upstream_unavailable" : "bad_request",
      message: `No se pudo consultar el pago (${res.status})`,
      httpStatus: res.status,
      rawText: raw,
    });
  }
  return raw ? (JSON.parse(raw) as PaywayPaymentResponse) : null;
}
