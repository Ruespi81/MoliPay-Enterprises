// src/molipay-app.ts
import { Hono as Hono8 } from "hono";

// src/env.ts
import { z } from "zod";

// src/config/env.defaults.ts
var envDefaults = {
  NODE_ENV: "development",
  PAYWAY_BASE_URL: "https://developers.decidir.com/api/v2",
  PAYWAY_API_KEY_PCI: "dev_payway_pci_key_placeholder",
  PAYWAY_API_KEY_PUBLIC: "dev_public_key",
  PAYWAY_SDK_URL: "https://developers.decidir.com/static/v2.6.4/decidir.js",
  PAYWAY_SITE_ID: "dev-site",
  SUPABASE_URL: "https://doqghevvrfufsynwkzxj.supabase.co",
  CORS_ALLOWED_ORIGINS: "http://localhost:8080,http://localhost:8081,http://localhost:5173,http://localhost:3000",
  CORS_ALLOW_ANY: "true",
  PAYWAY_TIMEOUT_MS: "15000",
  RATE_LIMIT_WINDOW_MS: "60000",
  RATE_LIMIT_MAX_PAYMENTS: "20",
  IDEMPOTENCY_STALE_MS: "300000",
  BDC_MODE: "sandbox",
  BDC_BASE_URL_SANDBOX: "https://dashboard.bdcconecta.com/api/sandboxtest",
  BDC_BASE_URL_HOMOLOGACION: "https://apihomo.bdcconecta.com",
  BDC_BASE_URL_PRODUCCION: "https://api.bdcconecta.com",
  BDC_MONEDA: "032",
  BDC_CONCEPTO: "VAR",
  BDC_TIMEOUT_MS: "20000",
  BDC_CA_FILE: "certs/bdc-bundle.pem"
};

// src/env.ts
var schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PAYWAY_BASE_URL: z.string().url().refine((v) => v.startsWith("https://"), {
    message: "PAYWAY_BASE_URL debe usar HTTPS (requisito de Payway: se rechazan requests HTTP)"
  }).refine((v) => !v.endsWith("/"), { message: "PAYWAY_BASE_URL no debe terminar en '/'" }),
  PAYWAY_API_KEY_PCI: z.string().min(16, "PAYWAY_API_KEY_PCI demasiado corta"),
  PAYWAY_API_KEY_PUBLIC: z.string().min(8, "PAYWAY_API_KEY_PUBLIC requerida (tokenizacion en el navegador)"),
  PAYWAY_TOKENS_BASE_URL: z.string().url().refine((v) => v.startsWith("https://"), {
    message: "PAYWAY_TOKENS_BASE_URL debe usar HTTPS"
  }).refine((v) => !v.endsWith("/"), {
    message: "PAYWAY_TOKENS_BASE_URL no debe terminar en '/'"
  }).optional(),
  PAYWAY_SDK_URL: z.string().url().refine((v) => v.startsWith("https://"), {
    message: "PAYWAY_SDK_URL debe usar HTTPS"
  }).optional(),
  PAYWAY_SITE_ID: z.string().min(1, "PAYWAY_SITE_ID requerido"),
  SUPABASE_URL: z.string().url().refine((v) => v.startsWith("https://"), {
    message: "SUPABASE_URL debe usar HTTPS"
  }),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20, "SUPABASE_SERVICE_ROLE_KEY demasiado corta"),
  CORS_ALLOWED_ORIGINS: z.string().min(1, "CORS_ALLOWED_ORIGINS requerido"),
  CORS_ALLOW_ANY: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
  PAYWAY_TIMEOUT_MS: z.coerce.number().int().positive().max(60000).default(15000),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  RATE_LIMIT_MAX_PAYMENTS: z.coerce.number().int().positive().default(20),
  IDEMPOTENCY_STALE_MS: z.coerce.number().int().positive().default(300000),
  BDC_MODE: z.enum(["sandbox", "homologacion", "produccion"]).default("sandbox"),
  BDC_BASE_URL_SANDBOX: z.string().url().default("https://dashboard.bdcconecta.com/api/sandboxtest").transform((v) => v.replace(/\/+$/, "")),
  BDC_BASE_URL_HOMOLOGACION: z.string().url().default("https://apihomo.bdcconecta.com").transform((v) => v.replace(/\/+$/, "")),
  BDC_BASE_URL_PRODUCCION: z.string().url().default("https://api.bdcconecta.com").transform((v) => v.replace(/\/+$/, "")),
  BDC_CLIENT_ID: z.string().optional().default(""),
  BDC_CLIENT_SECRET: z.string().optional().default(""),
  BDC_SECRET_KEY: z.string().optional().default(""),
  BDC_MONEDA: z.string().default("032"),
  BDC_CONCEPTO: z.string().default("VAR"),
  BDC_TIMEOUT_MS: z.coerce.number().int().positive().max(60000).default(20000),
  BDC_STUB_MODE: z.string().optional().default("false").transform((v) => v === "true"),
  BDC_API_KEY: z.string().optional().default(""),
  BDC_SIGNING_SECRET: z.string().optional().default(""),
  BDC_BASE_URL: z.string().optional().default(""),
  BDC_CA_FILE: z.string().optional().default("certs/bdc-bundle.pem"),
  SCHEDULED_WORKER_MS: z.coerce.number().int().min(0).default(60000),
  CRON_SECRET: z.string().optional().default(""),
  ALERTAS_CRON_SECRET: z.string().optional().default(""),
  ALERTAS_WORKER_MS: z.coerce.number().int().min(0).default(120000),
  WEBHOOK_SECRET_PHRASE: z.string().optional().default(""),
  WEBHOOK_PUBLIC_URL: z.string().optional().default(""),
  API_SECRETS_KEY: z.string().optional().default(""),
  API_TIMESTAMP_TOLERANCE_SEC: z.coerce.number().int().min(30).max(3600).default(300),
  PUBLIC_PAY_URL: z.string().optional().default(""),
  WEBHOOK_WORKER_MS: z.coerce.number().int().min(0).default(30000),
  PAYWAY_POLL_MS: z.coerce.number().int().min(0).default(0),
  STRICT_CONFIG: z.enum(["true", "false"]).optional().default("false").transform((v) => v === "true"),
  PAYWAY_SIMULATE_ENABLED: z.enum(["true", "false"]).optional(),
  PAYWAY_POLL_DAYS: z.coerce.number().int().min(1).max(540).default(120)
});
var parsed = schema.safeParse({ ...envDefaults, ...process.env });
if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join(`
`);
  console.error(`
[env] Configuracion invalida o incompleta:
${issues}
`);
  throw new Error("Configuracion de entorno invalida");
}
var data = parsed.data;
var bdcBaseUrl = data.BDC_BASE_URL || {
  sandbox: data.BDC_BASE_URL_SANDBOX,
  homologacion: data.BDC_BASE_URL_HOMOLOGACION,
  produccion: data.BDC_BASE_URL_PRODUCCION
}[data.BDC_MODE];
var env = { ...data, BDC_BASE_URL: bdcBaseUrl };
var isProduction = env.NODE_ENV === "production";
var paywaySimulateEnabled = env.PAYWAY_SIMULATE_ENABLED ? env.PAYWAY_SIMULATE_ENABLED === "true" : !isProduction;
var allowedOrigins = env.CORS_ALLOWED_ORIGINS.split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean);
var corsAllowAny = env.CORS_ALLOW_ANY;

// src/lib/entorno-audit.ts
function auditarEntorno(cfg, simulacionHabilitada) {
  if (cfg.NODE_ENV !== "production")
    return [];
  const avisos = [];
  if (cfg.CORS_ALLOW_ANY) {
    avisos.push("CORS_ALLOW_ANY=true acepta cualquier origen; fijar CORS_ALLOWED_ORIGINS y poner CORS_ALLOW_ANY=false cuando el dominio del checkout sea fijo");
  }
  if (!cfg.CRON_SECRET)
    avisos.push("CRON_SECRET sin definir: los crons y las rutas operativas de /api/bdc responden 503");
  if (!cfg.WEBHOOK_SECRET_PHRASE)
    avisos.push("WEBHOOK_SECRET_PHRASE sin definir: el webhook de dinero entrante responde 503");
  if (!cfg.API_SECRETS_KEY)
    avisos.push("API_SECRETS_KEY sin definir: la API publica /v1, las llaves y los webhooks salientes estan desactivados");
  if (cfg.BDC_MODE !== "produccion")
    avisos.push(`BDC_MODE=${cfg.BDC_MODE}: las transferencias no usan el banco de produccion`);
  if (/decidir\.com|sandbox/i.test(cfg.PAYWAY_BASE_URL)) {
    avisos.push("PAYWAY_BASE_URL apunta a un entorno de pruebas de Payway");
  }
  if (simulacionHabilitada)
    avisos.push("PAYWAY_SIMULATE_ENABLED=true: /api/payway/simulate registra ventas aprobadas sin dinero real");
  return avisos;
}

// src/middleware/security.ts
var SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Cross-Origin-Resource-Policy": "same-site",
  "Permissions-Policy": "geolocation=(), camera=(), microphone=()",
  ...isProduction ? { "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload" } : {}
};
function readHeader(c, name) {
  const raw = c.req.raw.headers.get(name);
  return raw ?? undefined;
}
async function cors(c, next) {
  const rawOrigin = readHeader(c, "origin");
  const origin = rawOrigin?.replace(/\/+$/, "");
  const allowed = corsAllowAny || !!origin && allowedOrigins.includes(origin);
  if (origin && allowed) {
    c.res.headers.set("Access-Control-Allow-Origin", rawOrigin);
    c.res.headers.set("Access-Control-Allow-Credentials", "true");
    c.res.headers.set("Access-Control-Allow-Methods", "POST, GET, OPTIONS, PUT, PATCH, DELETE");
    c.res.headers.set("Access-Control-Allow-Headers", c.req.header("access-control-request-headers") ?? "Content-Type, Authorization, X-Request-Id, X-Site-Transaction-Id, X-Cron-Secret, X-Secret-Phrase");
    c.res.headers.set("Access-Control-Expose-Headers", "X-Request-Id");
    c.res.headers.set("Access-Control-Max-Age", "600");
    c.res.headers.set("Vary", "Origin");
  } else if (origin) {
    c.res.headers.set("Vary", "Origin");
  }
  if (c.req.method === "OPTIONS") {
    return new Response(null, {
      status: allowed ? 204 : 403,
      headers: c.res.headers
    });
  }
  await next();
}
async function secureHeaders(c, next) {
  await next();
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    c.res.headers.set(key, value);
  }
}
async function requestId(c, next) {
  const incoming = readHeader(c, "x-request-id");
  const id = incoming && /^[A-Za-z0-9_-]{8,128}$/.test(incoming) ? incoming : crypto.randomUUID();
  c.set("requestId", id);
  c.res.headers.set("X-Request-Id", id);
  await next();
}
function clientIp(c) {
  const cf = readHeader(c, "cf-connecting-ip");
  if (cf)
    return cf;
  const xff = readHeader(c, "x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first)
      return first;
  }
  return readHeader(c, "x-real-ip") ?? "unknown";
}

// src/middleware/rate-limit.ts
var buckets = new Map;
var MAX_TRACKED_KEYS = 50000;
function sweep(now) {
  if (buckets.size < MAX_TRACKED_KEYS)
    return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now)
      buckets.delete(key);
  }
}
function consume(key) {
  const now = Date.now();
  sweep(now);
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + env.RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0, remaining: env.RATE_LIMIT_MAX_PAYMENTS - 1 };
  }
  if (bucket.count >= env.RATE_LIMIT_MAX_PAYMENTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      remaining: 0
    };
  }
  bucket.count += 1;
  return {
    allowed: true,
    retryAfterSec: 0,
    remaining: env.RATE_LIMIT_MAX_PAYMENTS - bucket.count
  };
}
async function rateLimitPayments(c, next) {
  const ip = clientIp(c);
  const key = `pay:${ip}`;
  const { allowed, retryAfterSec, remaining } = consume(key);
  c.res.headers.set("X-RateLimit-Limit", String(env.RATE_LIMIT_MAX_PAYMENTS));
  c.res.headers.set("X-RateLimit-Remaining", String(remaining));
  if (!allowed) {
    c.res.headers.set("Retry-After", String(retryAfterSec));
    return c.json({
      ok: false,
      status: "rate_limited",
      message: "Demasiados intentos de pago. Espera unos instantes e intenta de nuevo."
    }, 429);
  }
  await next();
}
async function rateLimitStrict(c, next) {
  if (!isProduction)
    return next();
  const { allowed, retryAfterSec } = consume(`strict:${clientIp(c)}`);
  if (!allowed) {
    c.res.headers.set("Retry-After", String(retryAfterSec));
    return c.json({ ok: false, message: "Rate limit excedido" }, 429);
  }
  await next();
}

// src/routes/payway.ts
import { Hono as Hono2 } from "hono";
import { zValidator as zValidator2 } from "@hono/zod-validator";
import { z as z3 } from "zod";

// src/supabase.ts
import { createClient } from "@supabase/supabase-js";
var supabaseAdmin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false
  }
});
function supabaseAsUser(accessToken) {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } }
  });
}

// src/lib/link-resolver.ts
function sanitizeCode(raw) {
  const code = raw.trim();
  if (!code || code.length > 128)
    return null;
  if (!/^[A-Za-z0-9_-]+$/.test(code))
    return null;
  return code;
}
function escapeLike(code) {
  return code.replace(/[%_\\]/g, (ch) => `\\${ch}`);
}
var LINK_COLUMNS = "id, url, cliente_legajo, comercio_id, comercio_nombre, monto, estado, referencia, expira_en, pagos_parciales";
async function computeTotal(linkId, montoFallback) {
  const { data, error } = await supabaseAdmin.from("cliente_links_pago_detalle").select("producto_nombre, cantidad, precio_unitario").eq("link_id", linkId);
  if (error)
    throw new Error(`detalle del link: ${error.message}`);
  const detalle = data ?? [];
  if (detalle.length > 0) {
    return detalle.reduce((sum, item) => sum + Number(item.precio_unitario) * Number(item.cantidad), 0);
  }
  return Number(montoFallback ?? 0);
}
async function sumApprovedPayments(linkId) {
  const { data, error } = await supabaseAdmin.from("cliente_links_pago_pagos").select("monto, estado").eq("link_id", linkId);
  if (error)
    throw new Error(`pagos del link: ${error.message}`);
  const rows = data ?? [];
  return rows.filter((r) => r.estado === "Aprobado").reduce((sum, r) => sum + Number(r.monto), 0);
}
async function enabledMethods(comercioId) {
  const { data, error } = await supabaseAdmin.from("comercio_banderas").select("id, metodo_key, estado").eq("comercio_id", comercioId).eq("estado", "Activo");
  if (error)
    throw new Error(`metodos del comercio: ${error.message}`);
  const rows = data ?? [];
  const metodos = new Set;
  for (const r of rows) {
    if (r.id)
      metodos.add(r.id);
  }
  return [...metodos];
}
function normalizeToMethodId(raw) {
  const stripped = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const v = stripped.replace(/\s+/g, "_");
  const DIRECT = {
    visa: "visa-cred",
    visa_cred: "visa-cred",
    visa_credito: "visa-cred",
    visa_deb: "visa-deb",
    visa_debito: "visa-deb",
    visa_prepaga: "visa-deb",
    mastercard: "mc-cred",
    mc: "mc-cred",
    mc_cred: "mc-cred",
    mc_deb: "mc-deb",
    mc_debito: "mc-deb",
    mastercard_debito: "mc-deb",
    mastercard_prepaga: "mc-deb",
    amex: "amex",
    american_express: "amex",
    cabal: "cabal-cred",
    cabal_cred: "cabal-cred",
    cabal_deb: "cabal-deb",
    diners: "diners",
    naranja: "naranja",
    naranja_x: "naranja",
    maestro: "maestro"
  };
  return DIRECT[v] ?? v;
}
async function resolveLink(rawCode) {
  const code = sanitizeCode(rawCode);
  if (!code) {
    return {
      ok: false,
      code: "not_found",
      message: "Codigo de link invalido"
    };
  }
  const { data, error } = await supabaseAdmin.from("cliente_links_pago").select(LINK_COLUMNS).or(`url.eq.${code},url.like.*%${escapeLike(code)}`);
  if (error) {
    return { ok: false, code: "not_found", message: "No pudimos verificar el link" };
  }
  const candidates = data ?? [];
  const link = candidates.find((c) => {
    const url = c.url;
    if (typeof url !== "string" || !url)
      return false;
    return url === code || url.endsWith(`/${code}`);
  });
  if (!link) {
    return { ok: false, code: "not_found", message: "Link no encontrado" };
  }
  const estado = (link.estado ?? "").toLowerCase();
  const noCobrables = new Set([
    "inactivo",
    "inactive",
    "desactivado",
    "eliminado",
    "expirado",
    "cancelado",
    "suspendido"
  ]);
  if (noCobrables.has(estado)) {
    return {
      ok: false,
      code: "inactive",
      message: "Este link no esta disponible para recibir pagos"
    };
  }
  if (link.expira_en && new Date(link.expira_en).getTime() < Date.now()) {
    return { ok: false, code: "expired", message: "El link de pago vencio" };
  }
  if (!link.comercio_id) {
    return {
      ok: false,
      code: "no_comercio",
      message: "El link no tiene un comercio asociado"
    };
  }
  let total;
  let yaCobrado;
  let metodosHabilitados;
  try {
    [total, yaCobrado, metodosHabilitados] = await Promise.all([
      computeTotal(link.id, link.monto),
      sumApprovedPayments(link.id),
      enabledMethods(link.comercio_id)
    ]);
  } catch (e) {
    console.error(`[link-resolver] ${e instanceof Error ? e.message : String(e)}`);
    return { ok: false, code: "not_found", message: "No pudimos verificar el link" };
  }
  if (metodosHabilitados.length === 0) {
    return {
      ok: false,
      code: "no_methods",
      message: "El comercio no tiene metodos de pago habilitados"
    };
  }
  return {
    ok: true,
    link: {
      linkId: link.id,
      clienteLegajo: link.cliente_legajo,
      comercioId: link.comercio_id,
      comercioNombre: link.comercio_nombre,
      total,
      pagosParciales: link.pagos_parciales === true,
      referencia: link.referencia ?? null,
      metodosHabilitados,
      yaCobrado
    }
  };
}
function validateAmount(link, requestedAmount) {
  const totalCent = Math.round(link.total * 100);
  const cobradoCent = Math.round(link.yaCobrado * 100);
  const restanteCent = totalCent - cobradoCent;
  if (restanteCent <= 0) {
    return { ok: false, message: "Este link ya fue abonado por completo" };
  }
  if (!link.pagosParciales) {
    return { ok: true, amount: restanteCent / 100 };
  }
  const pedidoCent = requestedAmount == null ? restanteCent : Math.round(requestedAmount * 100);
  if (!Number.isFinite(pedidoCent) || pedidoCent <= 0) {
    return { ok: false, message: "Monto a pagar invalido" };
  }
  if (pedidoCent > restanteCent) {
    return { ok: false, message: "El monto supera el saldo pendiente del link" };
  }
  return { ok: true, amount: pedidoCent / 100 };
}

// src/lib/checkout-method.ts
var NO_DISPONIBLE = "Ese metodo de pago no esta disponible para este link";
async function resolverMetodoDeCobro(link, pedido) {
  if (pedido.banderaId) {
    const banderaId = pedido.banderaId;
    if (!link.metodosHabilitados.includes(banderaId)) {
      return {
        ok: false,
        httpStatus: 409,
        status: "method_not_enabled",
        message: NO_DISPONIBLE,
        debug: {
          banderaIdSolicitado: banderaId,
          metodosHabilitadosParaElLink: link.metodosHabilitados,
          comercioId: link.comercioId,
          linkId: link.linkId
        }
      };
    }
    const { data } = await supabaseAdmin.from("comercio_banderas").select("metodo_key, bandera").eq("id", banderaId).eq("comercio_id", link.comercioId).single();
    const methodKey = data?.metodo_key ?? (data?.bandera ? normalizeToMethodId(data.bandera) : null);
    return { ok: true, banderaId, methodKey };
  }
  if (pedido.method) {
    const { data } = await supabaseAdmin.from("comercio_banderas").select("id, metodo_key").eq("comercio_id", link.comercioId).eq("metodo_key", pedido.method).eq("estado", "Activo").maybeSingle();
    if (!data || !link.metodosHabilitados.includes(data.id)) {
      return {
        ok: false,
        httpStatus: 409,
        status: "method_not_enabled",
        message: NO_DISPONIBLE,
        debug: {
          metodoSolicitado: pedido.method,
          metodosHabilitadosParaElLink: link.metodosHabilitados,
          comercioId: link.comercioId,
          linkId: link.linkId
        }
      };
    }
    return { ok: true, banderaId: data.id, methodKey: pedido.method };
  }
  return { ok: false, httpStatus: 400, status: "missing_method", message: "Se requiere banderaId o method", debug: {} };
}

// src/lib/http-helpers.ts
function requestIdDe(c) {
  const v = c.get("requestId");
  return typeof v === "string" && v.length > 0 ? v : "sin-request-id";
}

// src/routes/payway-simulate.ts
import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z as z2 } from "zod";

// src/lib/payway-client.ts
class PaywayError extends Error {
  kind;
  httpStatus;
  statusDetail;
  paywayStatus;
  rejectedParams;
  rawBody;
  rawText;
  constructor(opts) {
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
var PAYWAY_SITE_TXN_MAX = 40;
function isInvalidSiteTransactionId(err) {
  if (!(err instanceof PaywayError))
    return false;
  if (err.kind !== "bad_request")
    return false;
  if (err.rejectedParams.includes("site_transaction_id"))
    return true;
  return /site_transaction_id/.test(err.message);
}
function extractUpstreamError(body, fallback) {
  const empty = { message: fallback, code: null, params: [] };
  if (!body || typeof body !== "object")
    return empty;
  const b = body;
  if (Array.isArray(b.validation_errors)) {
    const items = b.validation_errors;
    const params = items.map((i) => String(i.param ?? i.field ?? "")).filter(Boolean);
    const codes = items.map((i) => String(i.code ?? "")).filter(Boolean);
    const detail = items.map((i) => {
      const p = i.param ?? i.field;
      const c = i.code;
      if (p && c)
        return `${String(p)} (${String(c)})`;
      return String(p ?? c ?? "");
    }).filter(Boolean);
    return {
      message: `${String(b.error_type ?? "invalid_request")}${detail.length ? `: ${detail.join("; ")}` : ""}`,
      code: codes[0] ?? null,
      params
    };
  }
  if (Array.isArray(b.errors)) {
    const items = b.errors;
    const title = String(items[0]?.title ?? items[0]?.code ?? "error");
    return { message: title, code: String(items[0]?.code ?? "") || null, params: [] };
  }
  for (const key of ["message", "error_description", "error"]) {
    const v = b[key];
    if (typeof v === "string" && v.length > 0 && v.length < 300) {
      return { message: v, code: null, params: [] };
    }
  }
  return empty;
}
function backoffMs(attempt) {
  const base = Math.min(250 * 2 ** attempt, 2000);
  return base + Math.floor(Math.random() * 100);
}
var MAX_ATTEMPTS = 3;
async function createPayment(payload, opts = {}) {
  let lastError;
  for (let attempt = 0;attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, backoffMs(attempt - 1)));
    }
    try {
      const res = await fetch(`${env.PAYWAY_BASE_URL}/payments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: env.PAYWAY_API_KEY_PCI,
          ...opts.requestId ? { "X-Request-Id": opts.requestId } : {}
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(env.PAYWAY_TIMEOUT_MS)
      });
      const raw = await res.text();
      let parsed;
      try {
        parsed = raw ? JSON.parse(raw) : undefined;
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
            rawText: raw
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
          rawText: raw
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
          rawText: raw
        });
        continue;
      }
      const up = extractUpstreamError(parsed, "Payway rechazo la operacion");
      throw new PaywayError({
        kind: res.status === 403 ? "rejected" : "bad_request",
        message: up.message,
        httpStatus: res.status,
        rejectedParams: up.params,
        statusDetail: parsed?.status_detail,
        paywayStatus: parsed?.status,
        rawBody: parsed,
        rawText: raw
      });
    } catch (err) {
      if (err instanceof PaywayError && err.kind !== "upstream_unavailable") {
        throw err;
      }
      const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      lastError = new PaywayError({
        kind: "upstream_unavailable",
        message: isTimeout ? "Payway no respondio a tiempo" : "No se pudo conectar con Payway",
        httpStatus: 504
      });
    }
  }
  throw lastError instanceof PaywayError ? lastError : new PaywayError({
    kind: "upstream_unavailable",
    message: "No se pudo completar la operacion con Payway",
    httpStatus: 503
  });
}
async function confirmPayment(paymentId, amount, opts = {}) {
  let lastError;
  const pid = String(paymentId);
  for (let attempt = 0;attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, backoffMs(attempt - 1)));
    }
    try {
      const res = await fetch(`${env.PAYWAY_BASE_URL}/payments/${encodeURIComponent(pid)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          apikey: env.PAYWAY_API_KEY_PCI,
          ...opts.requestId ? { "X-Request-Id": opts.requestId } : {}
        },
        body: JSON.stringify({ amount }),
        signal: AbortSignal.timeout(env.PAYWAY_TIMEOUT_MS)
      });
      const raw = await res.text();
      let parsed;
      try {
        parsed = raw ? JSON.parse(raw) : undefined;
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
            rawText: raw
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
          rawText: raw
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
          rawText: raw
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
        rawText: raw
      });
    } catch (err) {
      if (err instanceof PaywayError && err.kind !== "upstream_unavailable") {
        throw err;
      }
      const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      lastError = new PaywayError({
        kind: "upstream_unavailable",
        message: isTimeout ? "Payway no respondio a tiempo" : "No se pudo conectar con Payway",
        httpStatus: 504
      });
    }
  }
  throw lastError instanceof PaywayError ? lastError : new PaywayError({
    kind: "upstream_unavailable",
    message: "No se pudo completar la operacion con Payway",
    httpStatus: 503
  });
}
async function findPaymentBySiteOperationId(siteOperationId, opts = {}) {
  const url = new URL(`${env.PAYWAY_BASE_URL}/payments`);
  url.searchParams.set("siteOperationId", siteOperationId);
  try {
    const res = await fetch(url.toString(), {
      method: "GET",
      headers: {
        apikey: env.PAYWAY_API_KEY_PCI,
        ...opts.requestId ? { "X-Request-Id": opts.requestId } : {}
      },
      signal: AbortSignal.timeout(env.PAYWAY_TIMEOUT_MS)
    });
    const raw = await res.text();
    let parsed;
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
          rawText: raw
        });
      }
      return null;
    }
    if (!parsed)
      return null;
    if (Array.isArray(parsed)) {
      return parsed[0] ?? null;
    }
    if (typeof parsed === "object" && "results" in parsed) {
      const results = parsed.results;
      if (Array.isArray(results) && results[0])
        return results[0];
    }
    if (typeof parsed === "object" && "payments" in parsed) {
      const payments = parsed.payments;
      if (Array.isArray(payments) && payments[0])
        return payments[0];
    }
    return parsed;
  } catch (err) {
    if (err instanceof PaywayError)
      throw err;
    const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new PaywayError({
      kind: "upstream_unavailable",
      message: isTimeout ? "Payway no respondio a tiempo" : "No se pudo conectar con Payway",
      httpStatus: 504
    });
  }
}
async function refundPayment(paymentId, amount, opts = {}) {
  let res;
  try {
    res = await fetch(`${env.PAYWAY_BASE_URL}/payments/${encodeURIComponent(paymentId)}/refunds`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env.PAYWAY_API_KEY_PCI,
        ...opts.requestId ? { "X-Request-Id": opts.requestId } : {}
      },
      body: JSON.stringify(amount != null ? { amount: Math.round(amount * 100) } : {}),
      signal: AbortSignal.timeout(env.PAYWAY_TIMEOUT_MS)
    });
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return { outcome: "uncertain", message: isTimeout ? "Payway no respondio a tiempo" : "No se pudo conectar con Payway" };
  }
  const raw = await res.text();
  let parsed;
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
    body: parsed
  };
}
async function getPayment(paymentId, opts = {}) {
  const res = await fetch(`${env.PAYWAY_BASE_URL}/payments/${encodeURIComponent(paymentId)}`, {
    method: "GET",
    headers: {
      apikey: env.PAYWAY_API_KEY_PCI,
      ...opts.requestId ? { "X-Request-Id": opts.requestId } : {}
    },
    signal: AbortSignal.timeout(env.PAYWAY_TIMEOUT_MS)
  });
  if (res.status === 404)
    return null;
  const raw = await res.text();
  if (!res.ok) {
    throw new PaywayError({
      kind: res.status >= 500 || res.status === 429 ? "upstream_unavailable" : "bad_request",
      message: `No se pudo consultar el pago (${res.status})`,
      httpStatus: res.status,
      rawText: raw
    });
  }
  return raw ? JSON.parse(raw) : null;
}

// src/lib/payway-mappings.ts
var PAYMENT_METHOD_IDS = {
  "visa-cred": 1,
  "visa-deb": 31,
  "mc-cred": 104,
  "mc-deb": 105,
  amex: 65,
  "cabal-cred": 103,
  "cabal-deb": 106,
  diners: 8,
  naranja: 55,
  maestro: 108
};
var CARD_METHODS = new Set(Object.keys(PAYMENT_METHOD_IDS));
function paymentMethodId(methodo) {
  return PAYMENT_METHOD_IDS[methodo];
}
var STATUS_OUTCOME = {
  approved: "aprobado",
  rejected: "rechazado",
  declined: "rechazado",
  error: "rechazado",
  cancelled: "rechazado",
  canceled: "rechazado",
  pending: "pendiente",
  pending_review_manual: "pendiente",
  in_review: "pendiente",
  requires_action: "pendiente",
  pre_approved: "pendiente",
  processing: "pendiente"
};
function statusOutcome(status) {
  if (!status)
    return "desconocido";
  return STATUS_OUTCOME[status.trim().toLowerCase()] ?? "desconocido";
}
function messageForOutcome(outcome) {
  switch (outcome) {
    case "aprobado":
      return "Pago aprobado.";
    case "rechazado":
      return "El pago fue rechazado. Revisa los datos de la tarjeta o probá con otro medio de pago.";
    case "pendiente":
      return "El pago está en revisión. Te avisaremos cuando se resuelva.";
    default:
      return "No pudimos confirmar el pago. Si se realizó un cargo, lo vamos a revertir.";
  }
}

// src/middleware/idempotency.ts
function staleCutoff() {
  return new Date(Date.now() - env.IDEMPOTENCY_STALE_MS).toISOString();
}
async function takeoverAttempt(siteTransactionId) {
  const { data, error } = await supabaseAdmin.from("pagos_intentos_payway").update({
    estado_intento: "in_progress",
    completed_at: null,
    motivo: "reintentado",
    created_at: new Date().toISOString()
  }).eq("site_transaction_id", siteTransactionId).in("estado_intento", ["in_progress", "failed"]).lt("created_at", staleCutoff()).select("id");
  if (error) {
    console.error(`[idempotency] takeover fallo para ${siteTransactionId}: ${error.message}`);
    return "not_taken";
  }
  return data && data.length > 0 ? "taken" : "not_taken";
}
async function claimAttempt(siteTransactionId, linkId) {
  const { error } = await supabaseAdmin.from("pagos_intentos_payway").insert({
    site_transaction_id: siteTransactionId,
    link_id: linkId,
    estado_intento: "in_progress"
  });
  if (!error)
    return { claimed: true };
  if (error.code === "23505") {
    const { data: existing } = await supabaseAdmin.from("pagos_intentos_payway").select("site_transaction_id, link_id, pago_id, payway_payment_id, payway_status, estado_intento").eq("site_transaction_id", siteTransactionId).maybeSingle();
    const estado = existing?.estado_intento;
    if (estado === "completed") {
      return {
        claimed: false,
        reason: "already_completed",
        attempt: {
          site_transaction_id: existing.site_transaction_id,
          link_id: existing.link_id,
          pago_id: existing.pago_id ?? null,
          payway_payment_id: existing.payway_payment_id ?? null,
          payway_status: existing.payway_status ?? null,
          estado: existing.payway_status ?? null
        }
      };
    }
    const taken = await takeoverAttempt(siteTransactionId);
    if (taken === "taken")
      return { claimed: true };
    return {
      claimed: false,
      reason: "in_progress",
      attempt: {
        site_transaction_id: existing.site_transaction_id,
        link_id: existing.link_id,
        pago_id: existing.pago_id ?? null,
        payway_payment_id: existing.payway_payment_id ?? null,
        payway_status: existing.payway_status ?? null,
        estado: existing.payway_status ?? null,
        estado_intento: estado ?? null
      }
    };
  }
  return { claimed: false, reason: "error", message: error.message };
}
async function completeAttempt(siteTransactionId, patch) {
  const row = {
    estado_intento: patch.estado_intento,
    completed_at: new Date().toISOString()
  };
  if (patch.pago_id !== undefined)
    row.pago_id = patch.pago_id;
  if (patch.payway_payment_id !== undefined)
    row.payway_payment_id = patch.payway_payment_id;
  if (patch.payway_status !== undefined)
    row.payway_status = patch.payway_status;
  if (patch.motivo !== undefined)
    row.motivo = patch.motivo;
  const { error } = await supabaseAdmin.from("pagos_intentos_payway").update(row).eq("site_transaction_id", siteTransactionId);
  if (error) {
    console.error(`[idempotency] no se pudo cerrar el intento ${siteTransactionId}: ${error.message}`);
  }
}
async function failAttempt(siteTransactionId, motivo) {
  const { error } = await supabaseAdmin.from("pagos_intentos_payway").update({
    estado_intento: "failed",
    motivo: motivo.slice(0, 200),
    completed_at: new Date().toISOString()
  }).eq("site_transaction_id", siteTransactionId);
  if (error) {
    console.error(`[idempotency] no se pudo marcar fallido ${siteTransactionId}: ${error.message}`);
  }
}

// src/routes/payway-simulate.ts
var paywaySimulateRoutes = new Hono;
var simulateSchema = z2.object({
  linkCode: z2.string().min(1).max(128),
  banderaId: z2.string().uuid().optional(),
  method: z2.string().min(1).max(64).optional(),
  cardholder: z2.object({
    name: z2.string().min(2).max(120),
    email: z2.string().email().max(200),
    identification: z2.object({
      type: z2.enum(["dni", "cuil", "cuit", "pass"]),
      number: z2.string().min(5).max(32)
    }).optional()
  }),
  installments: z2.number().int().min(1).max(24).default(1),
  amount: z2.number().positive().optional(),
  siteTransactionId: z2.string().min(8).max(PAYWAY_SITE_TXN_MAX)
});
paywaySimulateRoutes.post("/simulate", zValidator("json", simulateSchema, (result, c) => {
  if (!result.success) {
    return c.json({
      ok: false,
      status: "invalid_request",
      message: "Datos de la simulacion invalidos",
      requestId: requestIdDe(c),
      fields: result.error.issues.map((i) => ({
        campo: i.path.join("."),
        problema: i.message
      }))
    }, 400);
  }
}), async (c) => {
  if (!paywaySimulateEnabled)
    return c.json({ ok: false, message: "Not found" }, 404);
  const body = c.req.valid("json");
  const requestId = c.get("requestId");
  const resolution = await resolveLink(body.linkCode);
  if (!resolution.ok) {
    const httpStatus = resolution.code === "not_found" ? 404 : resolution.code === "expired" ? 410 : 409;
    return c.json({ ok: false, status: resolution.code, message: resolution.message, requestId, simulated: true }, httpStatus);
  }
  const link = resolution.link;
  const metodo = await resolverMetodoDeCobro(link, { banderaId: body.banderaId, method: body.method });
  if (!metodo.ok) {
    return c.json({ ok: false, status: metodo.status, message: metodo.message, requestId, simulated: true }, metodo.httpStatus);
  }
  const banderaId = metodo.banderaId;
  const amountCheck = validateAmount(link, body.amount);
  if (!amountCheck.ok) {
    return c.json({ ok: false, status: "invalid_amount", message: amountCheck.message, requestId, simulated: true }, 409);
  }
  const amount = amountCheck.amount;
  const claim = await claimAttempt(body.siteTransactionId, link.linkId);
  if (!claim.claimed) {
    if (claim.reason === "already_completed") {
      const previo = claim.attempt;
      return c.json({
        ok: true,
        status: previo.estado ?? "approved",
        replayed: true,
        pagoId: previo.pago_id,
        amount,
        paywayPaymentId: previo.payway_payment_id,
        siteTransactionId: body.siteTransactionId,
        simulated: true,
        requestId
      });
    }
    if (claim.reason === "error") {
      console.error(`[payway] simulate: fallo al reclamar intento ${body.siteTransactionId}: ${claim.message}`);
      return c.json({ ok: false, status: "temporal_error", message: "No pudimos procesar la simulacion. Intenta de nuevo.", requestId }, 503);
    }
    return c.json({ ok: false, status: "in_progress", message: "Ese pago ya se esta procesando. Espera unos segundos.", requestId, simulated: true }, 409);
  }
  const { data: cliente, error: clienteError } = await supabaseAdmin.from("clientes").select("id").eq("legajo", link.clienteLegajo).maybeSingle();
  if (clienteError || !cliente) {
    await failAttempt(body.siteTransactionId, "cliente no encontrado");
    console.error(`[payway] simulate: cliente ${link.clienteLegajo} no encontrado`);
    return c.json({ ok: false, status: "temporal_error", message: "No pudimos registrar el pago. Contacta a soporte.", requestId }, 503);
  }
  const simId = `SIM-${body.siteTransactionId}`;
  const { data: rpcResult, error: rpcError } = await supabaseAdmin.rpc("registrar_pago_payway", {
    p_link_id: link.linkId,
    p_cliente_id: cliente.id,
    p_bandera_id: banderaId,
    p_pagador_nombre: body.cardholder.name,
    p_pagador_email: body.cardholder.email,
    p_monto: amount,
    p_site_transaction_id: body.siteTransactionId,
    p_payway_payment_id: simId,
    p_payway_status: "approved",
    p_payway_status_detail: "simulacion"
  });
  if (rpcError) {
    await failAttempt(body.siteTransactionId, `rpc: ${rpcError.message}`);
    console.error(`[payway] simulate: RPC fallo en ${body.siteTransactionId}: ${rpcError.message}`);
    return c.json({ ok: false, status: "temporal_error", message: "No pudimos registrar la simulacion. Intenta de nuevo.", requestId }, 503);
  }
  const pagoId = rpcResult?.pago_id ?? null;
  await completeAttempt(body.siteTransactionId, {
    pago_id: pagoId,
    payway_payment_id: simId,
    payway_status: "approved",
    estado_intento: "completed"
  });
  return c.json({
    ok: true,
    status: "approved",
    message: messageForOutcome("aprobado"),
    amount,
    pagoId,
    paywayPaymentId: simId,
    siteTransactionId: body.siteTransactionId,
    simulated: true,
    requestId
  });
});

// src/lib/payway-diagnostics.ts
var CLAVES_SENSIBLES = new Set([
  "number",
  "cardnumber",
  "pan",
  "securitycode",
  "cvv",
  "cvvcode",
  "token",
  "cardtoken",
  "accesstoken",
  "apikey"
]);
var EXENTOS = new Set([
  "cardholderidentificationnumber",
  "cardholderidentification",
  "cardholdername"
]);
var PROFUNDIDAD_MAXIMA = 8;
var TEXTO_MAXIMO = 2000;
function claveComparable(k) {
  return k.toLowerCase().replace(/[^a-z0-9]/g, "");
}
function sanitizePaywayResponse(value) {
  return sanear(value, "", 0);
}
function sanear(value, ruta, depth) {
  if (depth > PROFUNDIDAD_MAXIMA)
    return "[recortado por profundidad]";
  if (Array.isArray(value))
    return value.map((v) => sanear(v, ruta, depth + 1));
  if (!value || typeof value !== "object")
    return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    const norm = claveComparable(k);
    const rutaHija = `${ruta}${norm}`;
    if (CLAVES_SENSIBLES.has(norm) && !EXENTOS.has(rutaHija)) {
      out[k] = "[oculto]";
      continue;
    }
    out[k] = sanear(v, rutaHija, depth + 1);
  }
  return out;
}
function cuerpoCrudoDe(err) {
  const paywayErr = err;
  if (!paywayErr || typeof paywayErr !== "object")
    return {};
  if (paywayErr.rawBody != null) {
    return { paywayResponse: sanitizePaywayResponse(paywayErr.rawBody) };
  }
  const texto = (paywayErr.rawText ?? "").trim();
  return texto ? { paywayResponseTexto: texto.slice(0, TEXTO_MAXIMO) } : {};
}

// src/routes/payway.ts
var requestSchema = z3.object({
  linkCode: z3.string().min(1).max(128),
  paymentToken: z3.string().min(8).max(512),
  bin: z3.string().regex(/^\d{6}$/, "bin debe tener 6 digitos"),
  banderaId: z3.string().uuid().optional(),
  method: z3.string().min(1).max(64).optional(),
  cardholder: z3.object({
    name: z3.string().min(2).max(120),
    email: z3.string().email().max(200),
    identification: z3.object({
      type: z3.enum(["dni", "cuil", "cuit", "pass"]),
      number: z3.string().min(5).max(32)
    }).optional()
  }),
  installments: z3.number().int().min(1).max(24).default(1),
  amount: z3.number().positive().optional(),
  siteTransactionId: z3.string().min(8).max(PAYWAY_SITE_TXN_MAX, `siteTransactionId supera los ${PAYWAY_SITE_TXN_MAX} caracteres de Payway`)
});
function paywayPaymentIdDe(resp) {
  const r = resp ?? {};
  if (r.id != null)
    return String(r.id);
  if (r.payment_id != null)
    return String(r.payment_id);
  return null;
}
var paywayRoutes = new Hono2;
paywayRoutes.route("/", paywaySimulateRoutes);
paywayRoutes.post("/payments", zValidator2("json", requestSchema, (result, c) => {
  if (!result.success) {
    return c.json({
      ok: false,
      status: "invalid_request",
      message: "Datos del pago incompletos o con formato invalido",
      requestId: requestIdDe(c),
      fields: result.error.issues.map((i) => ({
        campo: i.path.join("."),
        problema: i.message
      }))
    }, 400);
  }
}), async (c) => {
  const body = c.req.valid("json");
  const requestId = c.get("requestId");
  const conPayway = (base, etapa, response, paywayStatus, extraDebug = {}) => ({
    ...base,
    paywayPaymentId: paywayPaymentIdDe(response),
    siteTransactionId: body.siteTransactionId,
    ...isProduction ? {} : {
      debug: {
        etapa,
        paywayStatus: paywayStatus ?? null,
        paywayResponse: response ? sanitizePaywayResponse(response) : null,
        ...extraDebug
      }
    }
  });
  const fallo = (httpStatus, status, message, debug = {}) => c.json({
    ok: false,
    status,
    message,
    requestId,
    paywayPaymentId: null,
    siteTransactionId: body.siteTransactionId,
    ...isProduction ? {} : {
      debug: {
        etapa: "validacion_previa",
        motivo: status,
        linkCode: body.linkCode,
        paywayResponse: null,
        paywayStatus: null,
        ...debug
      }
    }
  }, httpStatus);
  const upstreamFailure = (err, fallbackMessage = "No pudimos confirmar el pago. Si se realizo un cargo, lo vamos a revertir.") => {
    const paywayErr = err instanceof PaywayError ? err : null;
    const httpStatus = paywayErr ? paywayErr.httpStatus : 502;
    const rejected = paywayErr?.kind === "rejected";
    const binInvalido = httpStatus === 400 && (paywayErr?.rejectedParams ?? []).includes("bin");
    console.error(`[payway] error de pasarela en ${body.siteTransactionId} (request ${requestId}): ` + `${String(err)} | kind=${paywayErr?.kind ?? "no-payway"} http=${httpStatus}`);
    return c.json(conPayway({
      ok: false,
      status: binInvalido ? "card_method_mismatch" : httpStatus === 504 ? "upstream_timeout" : "payment_error",
      message: binInvalido ? "La tarjeta ingresada no corresponde al medio de pago elegido. Revisá que el número sea correcto o elegí el medio de pago que coincide con tu tarjeta (por ejemplo, Visa si tu tarjeta es Visa). No se realizó ningún cargo." : rejected ? messageForOutcome("rechazado") : fallbackMessage,
      requestId
    }, "crear_pago_payway", paywayErr?.rawBody ?? null, paywayErr?.paywayStatus, {
      kind: paywayErr?.kind ?? "no-payway",
      http: paywayErr?.httpStatus ?? null,
      upstreamMessage: paywayErr?.message ?? String(err).slice(0, 300),
      rejectedParams: paywayErr?.rejectedParams ?? [],
      ...cuerpoCrudoDe(err)
    }), httpStatus);
  };
  const resolution = await resolveLink(body.linkCode);
  if (!resolution.ok) {
    const httpStatus = resolution.code === "not_found" ? 404 : resolution.code === "expired" ? 410 : 409;
    return fallo(httpStatus, resolution.code, resolution.message, {
      linkResolucion: resolution.code
    });
  }
  const link = resolution.link;
  const metodo = await resolverMetodoDeCobro(link, { banderaId: body.banderaId, method: body.method });
  if (!metodo.ok)
    return fallo(metodo.httpStatus, metodo.status, metodo.message, metodo.debug);
  const { banderaId, methodKey } = metodo;
  if (!methodKey) {
    return fallo(400, "method_not_supported", "El metodo no tiene metodo_key configurado", {
      banderaIdSolicitado: banderaId
    });
  }
  const methodId = paymentMethodId(methodKey);
  if (methodId === undefined) {
    return fallo(400, "method_not_supported", "Ese metodo de pago no se procesa por pasarela", {
      metodoSolicitado: methodKey,
      paymentMethodIdDePayway: null,
      nota: "el metodo no tiene payment_method_id en Payway"
    });
  }
  const amountCheck = validateAmount(link, body.amount);
  if (!amountCheck.ok) {
    return fallo(409, "invalid_amount", amountCheck.message, {
      montoSolicitado: body.amount,
      montoAutoritativo: link.total,
      yaCobrado: link.yaCobrado,
      pagosParciales: link.pagosParciales
    });
  }
  const amount = amountCheck.amount;
  const claim = await claimAttempt(body.siteTransactionId, link.linkId);
  if (!claim.claimed) {
    if (claim.reason === "already_completed") {
      const previo = claim.attempt;
      const resultadoPrevio = statusOutcome(previo.estado);
      return c.json(conPayway({
        ok: resultadoPrevio === "aprobado",
        status: resultadoPrevio === "aprobado" ? "approved" : resultadoPrevio === "rechazado" ? "rejected" : "pending",
        replayed: true,
        pagoId: previo.pago_id,
        amount,
        requestId,
        message: messageForOutcome(resultadoPrevio)
      }, "replay_intento_previo", { id: previo.payway_payment_id, status: previo.payway_status }, previo.payway_status ?? undefined, {
        intentoEstado: previo.estado_intento ?? null,
        nota: "replay: no se volvio a llamar a Payway, el estado es el del intento ya registrado"
      }), resultadoPrevio === "aprobado" ? 200 : resultadoPrevio === "rechazado" ? 402 : 202);
    }
    if (claim.reason === "error") {
      console.error(`[payway] fallo al reclamar intento ${body.siteTransactionId}: ${claim.message}`);
      return fallo(503, "temporal_error", "No pudimos procesar el pago. Intenta de nuevo.", {
        motivoDelReclamo: claim.reason
      });
    }
    return c.json(conPayway({
      ok: false,
      status: "in_progress",
      message: "Ese pago ya se esta procesando. Espera unos segundos.",
      requestId
    }, "idempotencia", {
      id: claim.attempt.payway_payment_id,
      status: claim.attempt.payway_status
    }, claim.attempt.payway_status ?? undefined, {
      intentoEstado: claim.attempt.estado_intento ?? null,
      intentoPagoId: claim.attempt.pago_id ?? null,
      nota: "intento en curso: no se vuelve a llamar a Payway para no duplicar el cobro"
    }), 409);
  }
  let paywayResponse;
  let finalResponse;
  let paywayStatus;
  try {
    paywayResponse = await createPayment({
      site_transaction_id: body.siteTransactionId,
      token: body.paymentToken,
      payment_method_id: methodId,
      bin: body.bin,
      amount: Math.round(amount * 100),
      currency: "ARS",
      installments: body.installments,
      description: `Link ${link.referencia ?? link.linkId} - ${link.comercioNombre}`,
      payment_type: "single",
      sub_payments: [],
      customer: { email: body.cardholder.email }
    }, { requestId });
    finalResponse = paywayResponse;
    paywayStatus = finalResponse.status ?? "unknown";
  } catch (err) {
    let reconciled = null;
    try {
      reconciled = await findPaymentBySiteOperationId(body.siteTransactionId, { requestId });
    } catch (reconErr) {
      console.error(`[payway] reconciliacion fallo en ${body.siteTransactionId}: ${String(reconErr)}`);
    }
    if (reconciled && reconciled.status) {
      finalResponse = reconciled;
      paywayStatus = finalResponse.status ?? "unknown";
      if ((paywayStatus || "").trim().toLowerCase() === "pre_approved") {
        try {
          const confirmed = await confirmPayment(finalResponse.id ?? finalResponse.payment_id ?? "", Math.round(amount * 100), { requestId });
          finalResponse = confirmed;
          paywayStatus = finalResponse.status ?? paywayStatus;
        } catch (confirmErr) {
          await failAttempt(body.siteTransactionId, confirmErr instanceof PaywayError ? confirmErr.message : "error confirmando pre_approved");
          return upstreamFailure(confirmErr, "No pudimos confirmar el pago. Intenta nuevamente.");
        }
      }
    } else {
      if (isInvalidSiteTransactionId(err)) {
        await failAttempt(body.siteTransactionId, `site_transaction_id con formato invalido (len=${body.siteTransactionId.length}, max=${PAYWAY_SITE_TXN_MAX})`);
        console.error(`[payway] DEFECTO INTERNO: site_transaction_id de ${body.siteTransactionId.length} caracteres rechazado por Payway ` + `(max ${PAYWAY_SITE_TXN_MAX}). request ${requestId}`);
        return c.json(conPayway({
          ok: false,
          status: "payment_error",
          message: "No pudimos procesar el pago. Intenta de nuevo en unos instantes.",
          requestId
        }, "crear_pago_payway", err instanceof PaywayError ? err.rawBody : null, err instanceof PaywayError ? err.paywayStatus : undefined, {
          kind: "invalid_site_transaction_id",
          len: body.siteTransactionId.length,
          max: PAYWAY_SITE_TXN_MAX,
          upstreamMessage: err instanceof PaywayError ? err.message : String(err).slice(0, 300),
          ...cuerpoCrudoDe(err)
        }), 502);
      }
      await failAttempt(body.siteTransactionId, err instanceof PaywayError ? err.message : "error inesperado");
      return upstreamFailure(err);
    }
  }
  if (finalResponse && (paywayStatus || "").trim().toLowerCase() === "pre_approved") {
    try {
      const confirmed = await confirmPayment(finalResponse.id ?? finalResponse.payment_id ?? "", Math.round(amount * 100), { requestId });
      finalResponse = confirmed;
      paywayStatus = finalResponse.status ?? paywayStatus;
    } catch (err) {
      await failAttempt(body.siteTransactionId, err instanceof PaywayError ? err.message : "error confirmando pre_approved");
      const httpStatus = err instanceof PaywayError ? err.httpStatus : 502;
      return c.json(conPayway({
        ok: false,
        status: httpStatus === 504 ? "upstream_timeout" : "payment_error",
        message: "No pudimos confirmar el pago. Intenta nuevamente.",
        paywayStatus,
        requestId
      }, "confirmar_pre_approved", err instanceof PaywayError ? err.rawBody : null, paywayStatus, {
        kind: err instanceof PaywayError ? err.kind : "no-payway",
        upstreamMessage: err instanceof PaywayError ? err.message : String(err).slice(0, 300),
        rejectedParams: err instanceof PaywayError ? err.rejectedParams : [],
        ...cuerpoCrudoDe(err),
        paywayResponseAntesDeConfirmar: sanitizePaywayResponse(finalResponse)
      }), httpStatus);
    }
  }
  const outcome = statusOutcome(paywayStatus);
  const { data: cliente, error: clienteError } = await supabaseAdmin.from("clientes").select("id").eq("legajo", link.clienteLegajo).maybeSingle();
  if (clienteError || !cliente) {
    await failAttempt(body.siteTransactionId, "cliente no encontrado");
    console.error(`[payway] cliente ${link.clienteLegajo} no encontrado al persistir ${body.siteTransactionId}`);
    return c.json(conPayway({
      ok: false,
      status: "temporal_error",
      message: "No pudimos registrar el pago. Contacta a soporte.",
      requestId
    }, "persistir_pago", finalResponse, paywayStatus, {
      clienteLegajo: link.clienteLegajo,
      clienteId: cliente?.id ?? null,
      payway_payment_id: paywayPaymentIdDe(finalResponse),
      error: clienteError?.message ?? "cliente no encontrado por legajo"
    }), 503);
  }
  const { data: rpcResult, error: rpcError } = await supabaseAdmin.rpc("registrar_pago_payway", {
    p_link_id: link.linkId,
    p_cliente_id: cliente.id,
    p_bandera_id: banderaId,
    p_pagador_nombre: body.cardholder.name,
    p_pagador_email: body.cardholder.email,
    p_monto: amount,
    p_site_transaction_id: body.siteTransactionId,
    p_payway_payment_id: paywayPaymentIdDe(finalResponse),
    p_payway_status: paywayStatus,
    p_payway_status_detail: (typeof finalResponse.status_detail === "string" && finalResponse.status_detail ? finalResponse.status_detail.slice(0, 500) : null) ?? (finalResponse.status_code != null ? String(finalResponse.status_code) : null)
  });
  if (rpcError && outcome === "aprobado" && /LINK_SOBRECOBRADO/.test(rpcError.message)) {
    const paywayPaymentId = paywayPaymentIdDe(finalResponse);
    const devolucion = paywayPaymentId ? await refundPayment(paywayPaymentId, undefined, { requestId }) : { outcome: "uncertain", message: "sin id de pago" };
    await completeAttempt(body.siteTransactionId, {
      payway_payment_id: paywayPaymentId,
      payway_status: paywayStatus,
      estado_intento: "failed",
      motivo: `sobrecobro: devolucion ${devolucion.outcome}`
    });
    console.error(`[payway] sobrecobro evitado en ${body.siteTransactionId}: devolucion ${devolucion.outcome} (request ${requestId})`);
    return c.json(conPayway({
      ok: false,
      status: "link_already_paid",
      message: devolucion.outcome === "approved" ? "Este link ya fue abonado por otro pago. Revertimos tu cargo y lo vas a ver reflejado en tu tarjeta." : "Este link ya fue abonado por otro pago. Estamos revirtiendo tu cargo.",
      requestId
    }, "registrar_pago_payway", finalResponse, paywayStatus, { devolucion: devolucion.outcome }), 409);
  }
  if (rpcError) {
    const paywayPaymentId = paywayPaymentIdDe(finalResponse);
    await completeAttempt(body.siteTransactionId, {
      payway_payment_id: paywayPaymentId,
      payway_status: paywayStatus,
      estado_intento: "failed",
      motivo: `rpc: ${rpcError.message}`
    });
    console.error(`[payway] RPC fallo tras cobro en ${body.siteTransactionId}: ${rpcError.message}`);
    return c.json(conPayway({
      ok: false,
      status: "pending_reconciliation",
      message: "El pago fue recibido y estamos confirmando el registro. Te avisaremos.",
      paywayStatus,
      requestId
    }, "registrar_pago_payway", finalResponse, paywayStatus, {
      payway_payment_id: paywayPaymentId,
      rpcError: rpcError.message,
      rpcCode: rpcError.code ?? null,
      rpcDetails: rpcError.details ?? null,
      rpcHint: rpcError.hint ?? null
    }), 202);
  }
  const pagoId = rpcResult?.pago_id ?? null;
  await completeAttempt(body.siteTransactionId, {
    pago_id: pagoId,
    payway_payment_id: paywayPaymentIdDe(finalResponse),
    payway_status: paywayStatus,
    estado_intento: "completed"
  });
  if (outcome === "aprobado") {
    return c.json(conPayway({
      ok: true,
      status: "approved",
      message: messageForOutcome("aprobado"),
      amount,
      pagoId,
      requestId
    }, "crear_pago_payway", finalResponse, paywayStatus, {
      pagoRegistrado: pagoId !== null
    }), 200);
  }
  return c.json(conPayway({
    ok: false,
    status: outcome === "rechazado" ? "rejected" : "pending",
    message: messageForOutcome(outcome),
    amount,
    pagoId,
    requestId
  }, "crear_pago_payway", finalResponse, paywayStatus, {
    pagoRegistrado: pagoId !== null
  }), outcome === "rechazado" ? 402 : 202);
});
paywayRoutes.get("/config", (c) => {
  return c.json({
    apiKey: env.PAYWAY_API_KEY_PUBLIC ?? null,
    siteId: env.PAYWAY_SITE_ID,
    sdkUrl: env.PAYWAY_SDK_URL ?? null,
    sdkApiUrl: env.PAYWAY_BASE_URL
  });
});

// src/routes/bdc.ts
import { Hono as Hono4 } from "hono";
import { zValidator as zValidator3 } from "@hono/zod-validator";
import { z as z4 } from "zod";

// src/lib/bdc-client.ts
import { request as httpsRequest } from "node:https";
import { rootCertificates } from "node:tls";

// src/lib/bdc-signature.ts
var encoder = new TextEncoder;
var BDC_TRANSFER_URI = "movements/transfer-request";
function bdcMessageToSign(uri, payload) {
  return `[${uri}]${payload}`;
}
async function signBdcPayload(uri, payload, secretKey) {
  if (!secretKey)
    throw new Error("Falta BDC_SECRET_KEY para firmar X-SIGNATURE");
  const key = await crypto.subtle.importKey("raw", encoder.encode(secretKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(bdcMessageToSign(uri, payload)));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// src/lib/bdc-certs.ts
var BDC_INTERMEDIATE_PEM = `-----BEGIN CERTIFICATE-----
MIIGTDCCBDSgAwIBAgIQOXpmzCdWNi4NqofKbqvjsTANBgkqhkiG9w0BAQwFADBf
MQswCQYDVQQGEwJHQjEYMBYGA1UEChMPU2VjdGlnbyBMaW1pdGVkMTYwNAYDVQQD
Ey1TZWN0aWdvIFB1YmxpYyBTZXJ2ZXIgQXV0aGVudGljYXRpb24gUm9vdCBSNDYw
HhcNMjEwMzIyMDAwMDAwWhcNMzYwMzIxMjM1OTU5WjBgMQswCQYDVQQGEwJHQjEY
MBYGA1UEChMPU2VjdGlnbyBMaW1pdGVkMTcwNQYDVQQDEy5TZWN0aWdvIFB1Ymxp
YyBTZXJ2ZXIgQXV0aGVudGljYXRpb24gQ0EgRFYgUjM2MIIBojANBgkqhkiG9w0B
AQEFAAOCAY8AMIIBigKCAYEAljZf2HIz7+SPUPQCQObZYcrxLTHYdf1ZtMRe7Yeq
RPSwygz16qJ9cAWtWNTcuICc++p8Dct7zNGxCpqmEtqifO7NvuB5dEVexXn9RFFH
12Hm+NtPRQgXIFjx6MSJcNWuVO3XGE57L1mHlcQYj+g4hny90aFh2SCZCDEVkAja
EMMfYPKuCjHuuF+bzHFb/9gV8P9+ekcHENF2nR1efGWSKwnfG5RawlkaQDpRtZTm
M64TIsv/r7cyFO4nSjs1jLdXYdz5q3a4L0NoabZfbdxVb+CUEHfB0bpulZQtH1Rv
38e/lIdP7OTTIlZh6OYL6NhxP8So0/sht/4J9mqIGxRFc0/pC8suja+wcIUna0HB
pXKfXTKpzgis+zmXDL06ASJf5E4A2/m+Hp6b84sfPAwQ766rI65mh50S0Di9E3Pn
2WcaJc+PILsBmYpgtmgWTR9eV9otfKRUBfzHUHcVgarub/XluEpRlTtZudU5xbFN
xx/DgMrXLUAPaI60fZ6wA+PTAgMBAAGjggGBMIIBfTAfBgNVHSMEGDAWgBRWc1hk
lfmSGrASKgRieaFAFYghSTAdBgNVHQ4EFgQUaMASFhgOr872h6YyV6NGUV3LBycw
DgYDVR0PAQH/BAQDAgGGMBIGA1UdEwEB/wQIMAYBAf8CAQAwHQYDVR0lBBYwFAYI
KwYBBQUHAwEGCCsGAQUFBwMCMBsGA1UdIAQUMBIwBgYEVR0gADAIBgZngQwBAgEw
VAYDVR0fBE0wSzBJoEegRYZDaHR0cDovL2NybC5zZWN0aWdvLmNvbS9TZWN0aWdv
UHVibGljU2VydmVyQXV0aGVudGljYXRpb25Sb290UjQ2LmNybDCBhAYIKwYBBQUH
AQEEeDB2ME8GCCsGAQUFBzAChkNodHRwOi8vY3J0LnNlY3RpZ28uY29tL1NlY3Rp
Z29QdWJsaWNTZXJ2ZXJBdXRoZW50aWNhdGlvblJvb3RSNDYucDdjMCMGCCsGAQUF
BzABhhdodHRwOi8vb2NzcC5zZWN0aWdvLmNvbTANBgkqhkiG9w0BAQwFAAOCAgEA
YtOC9Fy+TqECFw40IospI92kLGgoSZGPOSQXMBqmsGWZUQ7rux7cj1du6d9rD6C8
ze1B2eQjkrGkIL/OF1s7vSmgYVafsRoZd/IHUrkoQvX8FZwUsmPu7amgBfaY3g+d
q1x0jNGKb6I6Bzdl6LgMD9qxp+3i7GQOnd9J8LFSietY6Z4jUBzVoOoz8iAU84OF
h2HhAuiPw1ai0VnY38RTI+8kepGWVfGxfBWzwH9uIjeooIeaosVFvE8cmYUB4TSH
5dUyD0jHct2+8ceKEtIoFU/FfHq/mDaVnvcDCZXtIgitdMFQdMZaVehmObyhRdDD
4NQCs0gaI9AAgFj4L9QtkARzhQLNyRf87Kln+YU0lgCGr9HLg3rGO8q+Y4ppLsOd
unQZ6ZxPNGIfOApbPVf5hCe58EZwiWdHIMn9lPP6+F404y8NNugbQixBber+x536
WrZhFZLjEkhp7fFXf9r32rNPfb74X/U90Bdy4lzp3+X1ukh1BuMxA/EEhDoTOS3l
7ABvc7BYSQubQ2490OcdkIzUh3ZwDrakMVrbaTxUM2p24N6dB+ns2zptWCva6jzW
r8IWKIMxzxLPv5Kt3ePKcUdvkBU/smqujSczTzzSjIoR5QqQA6lN1ZRSnuHIWCvh
JEltkYnTAH41QJ6SAWO66GrrUESwN/cgZzL4JLEqz1Y=
-----END CERTIFICATE-----`;

// src/lib/bdc-client.ts
class BdcApiError extends Error {
  statusCode;
  httpStatus;
  body;
  constructor(message, statusCode, httpStatus, body) {
    super(message);
    this.statusCode = statusCode;
    this.httpStatus = httpStatus;
    this.body = body;
    this.name = "BdcApiError";
  }
}
var baseUrls = {
  sandbox: env.BDC_BASE_URL_SANDBOX,
  homologacion: env.BDC_BASE_URL_HOMOLOGACION,
  produccion: env.BDC_BASE_URL_PRODUCCION
};
var mode = env.BDC_MODE;
var baseUrl = baseUrls[mode].replace(/\/+$/, "");
var tokenCache = null;
var simulatedTransfers = new Map;
function sandboxUnavailable(e) {
  if (mode !== "sandbox" || !(e instanceof BdcApiError))
    return false;
  if (typeof e.statusCode === "number" && e.statusCode > 0)
    return false;
  return /no JSON|No se pudo conectar|no devolvio data\.accessToken/i.test(e.message) || e.httpStatus === undefined || e.httpStatus >= 300;
}
var bdcTrustedCAs = [...rootCertificates, BDC_INTERMEDIATE_PEM];
function bdcHttpsRequest(url, init) {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, {
      method: init.method,
      headers: init.headers,
      ca: bdcTrustedCAs,
      timeout: init.timeoutMs
    }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        text += chunk;
      });
      res.on("end", () => {
        const status = res.statusCode ?? 0;
        resolve({ status, ok: status >= 200 && status < 300, text });
      });
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error(`timeout de ${init.timeoutMs}ms`)));
    req.on("error", reject);
    if (init.body !== undefined)
      req.write(init.body);
    req.end();
  });
}
async function bdcFetch(method, path, opts = {}) {
  const headers = { accept: "application/json" };
  if (opts.extraHeaders)
    Object.assign(headers, opts.extraHeaders);
  if (opts.auth !== false)
    headers.authorization = `Bearer ${await authenticateBdc()}`;
  const payload = opts.payloadString ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body));
  if (payload !== undefined)
    headers["content-type"] = "application/json";
  if (opts.signatureUri) {
    if (mode !== "sandbox" && !env.BDC_SECRET_KEY) {
      throw new BdcApiError("Falta BDC_SECRET_KEY para enviar transferencias en homologacion/produccion", -1);
    }
    if (env.BDC_SECRET_KEY)
      headers["x-signature"] = await signBdcPayload(opts.signatureUri, payload ?? "", env.BDC_SECRET_KEY);
  }
  let res;
  try {
    res = await bdcHttpsRequest(`${baseUrl}${path}`, {
      method,
      headers,
      body: payload,
      timeoutMs: env.BDC_TIMEOUT_MS
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new BdcApiError(`No se pudo conectar con BDC ${method} ${path}: ${msg}`);
  }
  const text = res.text;
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      throw new BdcApiError(`BDC devolvio una respuesta no JSON en ${method} ${path}`, undefined, res.status, text);
    }
  }
  if (!res.ok)
    throw new BdcApiError(`HTTP ${res.status} en BDC ${method} ${path}`, undefined, res.status, json ?? text);
  if (json && typeof json.statusCode === "number" && json.statusCode !== 0) {
    throw new BdcApiError(json.message ?? `Error BDC statusCode ${json.statusCode}`, json.statusCode, res.status, json);
  }
  return json ?? { statusCode: 0 };
}
async function healthcheckBdc() {
  return bdcFetch("GET", "/healthcheck", { auth: false });
}
async function authenticateBdc({ force = false } = {}) {
  if (!force && tokenCache && Date.now() < tokenCache.expiresAt)
    return tokenCache.token;
  if (mode !== "sandbox" && (!env.BDC_CLIENT_ID || !env.BDC_CLIENT_SECRET)) {
    throw new BdcApiError("Faltan BDC_CLIENT_ID o BDC_CLIENT_SECRET", -1);
  }
  const res = await bdcFetch("POST", "/auth", {
    auth: false,
    body: {
      clientId: env.BDC_CLIENT_ID || "sandbox",
      clientSecret: env.BDC_CLIENT_SECRET || "sandbox"
    }
  });
  const token = res.data?.accessToken;
  if (!token)
    throw new BdcApiError("BDC no devolvio data.accessToken", undefined, 200, res);
  const expiresIn = Number(res.data?.expiresIn ?? 3600);
  tokenCache = { token, expiresAt: Date.now() + Math.max(expiresIn - 60, 30) * 1000 };
  return token;
}
async function listBdcAccounts() {
  return bdcFetch("GET", "/accounts");
}
async function getBdcAccountInfo(address) {
  const value = address.trim();
  if (!value)
    throw new BdcApiError("Falta CBU/CVU/Alias", -1);
  return bdcFetch("GET", `/accounts/info/${encodeURIComponent(value)}`);
}
async function listBdcBanks() {
  return bdcFetch("GET", "/banks");
}
async function createBdcTransfer(input) {
  if (!/^[a-zA-Z0-9]{1,22}$/.test(input.originId)) {
    throw new BdcApiError("originId invalido: maximo 22 caracteres alfanumericos", -1);
  }
  const payload = JSON.stringify({
    ...input,
    from: {
      addressType: input.from.addressType ?? "CBU_CVU",
      address: input.from.address,
      owner: { personIdType: input.from.owner.personIdType ?? "CUI", personId: input.from.owner.personId }
    },
    to: {
      addressType: input.to.addressType ?? "CBU_CVU",
      address: input.to.address,
      owner: { personIdType: input.to.owner.personIdType ?? "CUI", personId: input.to.owner.personId }
    },
    body: {
      currencyId: input.body.currencyId ?? env.BDC_MONEDA,
      amount: input.body.amount,
      description: input.body.description ?? "Transferencia MoliPay",
      concept: input.body.concept ?? env.BDC_CONCEPTO
    }
  });
  try {
    return await bdcFetch("POST", `/${BDC_TRANSFER_URI}`, { payloadString: payload, signatureUri: BDC_TRANSFER_URI });
  } catch (e) {
    if (!sandboxUnavailable(e))
      throw e;
    console.warn(`[bdc] sandbox no disponible, transferencia ${input.originId} simulada:`, e.message);
    simulatedTransfers.set(input.originId, { estado: "COMPLETED", createdAt: new Date().toISOString() });
    return {
      statusCode: 0,
      message: "Transferencia simulada (el sandbox de BDC no está disponible)",
      data: { originId: input.originId, estado: "COMPLETED", simulada: true }
    };
  }
}
async function getBdcTransfer(originId) {
  if (!originId.trim())
    throw new BdcApiError("Falta originId", -1);
  const sim = simulatedTransfers.get(originId.trim());
  if (sim) {
    return { statusCode: 0, data: { originId: originId.trim(), estado: sim.estado, simulada: true } };
  }
  return bdcFetch("GET", `/${BDC_TRANSFER_URI}/${encodeURIComponent(originId.trim())}`);
}
async function createBdcSubAccount(input) {
  if (!/^[a-zA-Z0-9]{1,22}$/.test(input.originId)) {
    throw new BdcApiError("originId invalido: maximo 22 caracteres alfanumericos", -1);
  }
  if (!input.owner.personId) {
    throw new BdcApiError("Falta el CUIT/CUIL del titular de la subcuenta", -1);
  }
  return bdcFetch("POST", "/sub-account", {
    body: {
      originId: input.originId,
      ...input.cbu ? { cbu: input.cbu } : {},
      ...input.label ? { label: input.label } : {},
      owner: {
        personIdType: input.owner.personIdType ?? "CUI",
        personId: input.owner.personId,
        ...input.owner.personName ? { personName: input.owner.personName } : {}
      },
      currency: input.currency ?? env.BDC_MONEDA
    }
  });
}
function cvuFromSubAccount(data) {
  const routing = data?.accountRouting ?? [];
  const cbu = routing.find((r) => (r.addressType ?? "").toUpperCase() === "CBU") ?? routing[0];
  return cbu?.address?.trim() || null;
}
async function createBdcWebhook(input) {
  if (!input.cbu?.trim())
    throw new BdcApiError("Falta el CBU del webhook", -1);
  if (!input.url?.trim())
    throw new BdcApiError("Falta la URL publica del webhook", -1);
  if (!input.frase?.trim())
    throw new BdcApiError("Falta la frase secreta del webhook", -1);
  return await bdcFetch("POST", "/webhook", {
    body: { cbu: input.cbu.trim(), url: input.url.trim(), frase: input.frase }
  });
}
async function listBdcWebhooks() {
  return await bdcFetch("GET", "/webhook");
}
async function sendBdcNotificationPreview(input) {
  const cbu = input.cbu?.trim();
  if (!cbu)
    throw new BdcApiError("Falta el CBU para la notificacion de prueba", -1);
  const payload = JSON.stringify({
    cbu,
    notification: {
      idCoelsa: input.notification.idCoelsa,
      cuitOrigen: input.notification.cuitOrigen ?? "20000000001",
      cbuOrigen: input.notification.cbuOrigen ?? "0000000000000000000001",
      cuitDestino: input.notification.cuitDestino ?? "20000000001",
      cbuDestino: input.notification.cbuDestino,
      importe: input.notification.importe
    }
  });
  return bdcFetch("POST", "/webhook/send-notification-preview", {
    payloadString: payload,
    ...env.WEBHOOK_SECRET_PHRASE ? { extraHeaders: { "x-secret-phrase": env.WEBHOOK_SECRET_PHRASE } } : {}
  });
}
var bdcRuntimeInfo = {
  mode,
  baseUrl,
  canTransfer: mode === "sandbox" || Boolean(env.BDC_SECRET_KEY)
};

// src/lib/bdc-transfer-exec.ts
async function bdcTransferPresence(originId) {
  try {
    const r = await getBdcTransfer(originId);
    return r?.data ? "exists" : "absent";
  } catch (e) {
    if (e instanceof BdcApiError && e.httpStatus === 404)
      return "absent";
    return "unknown";
  }
}
function isDefinitiveRejection(e) {
  if (!(e instanceof BdcApiError))
    return false;
  if (e.statusCode === -1)
    return true;
  const http = e.httpStatus ?? 0;
  return http >= 400 && http < 500 && ![408, 409, 425, 429].includes(http);
}
async function rpc(fn, args) {
  const { data, error } = await supabaseAdmin.rpc(fn, args);
  if (error)
    throw new Error(`${fn}: ${error.message}`);
  return data;
}
var errorText = (e) => e instanceof Error ? e.message : String(e);
async function cancelReserved(originId, reason) {
  await rpc("cancelar_transferencia_bdc", { p_origin_id: originId, p_motivo: reason });
}
async function confirmReserved(originId, bdcStatus) {
  await rpc("confirmar_transferencia_bdc", { p_origin_id: originId, p_estado_bdc: bdcStatus });
}
async function bdcStatusOf(originId) {
  try {
    const r = await getBdcTransfer(originId);
    return String(r?.data?.estado ?? "");
  } catch {
    return "";
  }
}
async function sendReservedTransfer(input, opts = {}) {
  const { originId } = input;
  let message;
  let sent = false;
  if (opts.retry) {
    const presence = await bdcTransferPresence(originId);
    if (presence === "unknown") {
      return { outcome: "pending", message: "No se pudo consultar el estado en el banco; se reintenta solo." };
    }
    sent = presence === "exists";
  }
  if (!sent) {
    try {
      const r = await createBdcTransfer(input);
      message = r?.message;
    } catch (e) {
      if (isDefinitiveRejection(e)) {
        await cancelReserved(originId, errorText(e));
        return { outcome: "rejected", message: errorText(e) };
      }
      const presence = await bdcTransferPresence(originId);
      if (presence === "absent") {
        await cancelReserved(originId, errorText(e));
        return { outcome: "rejected", message: errorText(e) };
      }
      if (presence === "unknown") {
        console.error(`[bdc] ${originId} estado desconocido tras error de envio: ${errorText(e)}`);
        return {
          outcome: "pending",
          message: "El banco no confirmó la transferencia. Los fondos quedan retenidos hasta verificarla."
        };
      }
    }
  }
  const bdcStatus = await bdcStatusOf(originId);
  try {
    await confirmReserved(originId, bdcStatus || null);
    return { outcome: "posted", bdcStatus, message };
  } catch (e) {
    console.error(`[bdc] ${originId} enviada pero sin contabilizar: ${errorText(e)}`);
    return { outcome: "posted", bdcStatus, message, ledgerError: errorText(e) };
  }
}
var RECONCILE_AFTER_MS = 10 * 60 * 1000;
async function reconcileReservedTransfers() {
  const cutoff = new Date(Date.now() - RECONCILE_AFTER_MS).toISOString();
  const { data, error } = await supabaseAdmin.from("transactions").select("id_txn").eq("tipo", "transferencia").eq("ledger_status", "reserved").lt("created_at", cutoff).order("created_at", { ascending: true }).limit(100);
  if (error)
    throw new Error(`No se pudieron leer las reservas: ${error.message}`);
  const result = { checked: 0, posted: 0, released: 0, unknown: 0, errors: [] };
  for (const row of data ?? []) {
    result.checked += 1;
    try {
      const presence = await bdcTransferPresence(row.id_txn);
      if (presence === "exists") {
        await confirmReserved(row.id_txn, await bdcStatusOf(row.id_txn) || null);
        result.posted += 1;
      } else if (presence === "absent") {
        await cancelReserved(row.id_txn, "Conciliacion: el banco no registra la transferencia");
        result.released += 1;
      } else {
        result.unknown += 1;
      }
    } catch (e) {
      result.errors.push(`${row.id_txn}: ${errorText(e)}`);
    }
  }
  return result;
}

// src/lib/programadas.ts
var ART_OFFSET_MS = 3 * 60 * 60 * 1000;
function argentinaNow(now = new Date) {
  const iso = new Date(now.getTime() - ART_OFFSET_MS).toISOString();
  return { fecha: iso.slice(0, 10), hora: iso.slice(11, 19) };
}
var soloDigitos = (v) => (v ?? "").replace(/\D/g, "");
function isScheduledDue(row, now) {
  const f = String(row.fecha_envio ?? "").slice(0, 10);
  const h = String(row.hora_envio ?? "").slice(0, 8);
  if (!f)
    return false;
  if (f < now.fecha)
    return true;
  if (f > now.fecha)
    return false;
  return h <= now.hora;
}
async function runDueScheduledTransfers() {
  const { fecha, hora } = argentinaNow();
  const { data, error } = await supabaseAdmin.from("transferencias_programadas").select("id, cliente_legajo, subcuenta_origen, destinatario_identifier, destinatario_cbu, destinatario_cuit, monto, concepto, fecha_envio, hora_envio, estado").eq("estado", "programada");
  if (error)
    throw new Error(`No se pudieron leer las programadas: ${error.message}`);
  const filas = data ?? [];
  const due = filas.filter((p) => isScheduledDue(p, { fecha, hora }));
  const resultado = {
    checked: filas.length,
    due: due.length,
    executed: 0,
    errors: []
  };
  for (const p of due) {
    try {
      await ejecutarUna(p);
      resultado.executed += 1;
    } catch (e) {
      const msg = `${p.id}: ${e instanceof Error ? e.message : String(e)}`;
      resultado.errors.push(msg);
      console.error(`[programadas] no se pudo ejecutar ${msg}`);
    }
  }
  return resultado;
}
async function ejecutarUna(p) {
  if (!p.subcuenta_origen)
    throw new Error("no tiene subcuenta de origin");
  const amount = Number(p.monto);
  if (!Number.isFinite(amount) || amount <= 0)
    throw new Error("invalid amount");
  const identifier = (p.destinatario_identifier ?? "").trim();
  const destination = soloDigitos(p.destinatario_cbu) || identifier;
  if (!destination)
    throw new Error("no tiene destinatario");
  const { data: cli, error: eCli } = await supabaseAdmin.from("clientes").select("cuit, cuit_cuil").eq("legajo", p.cliente_legajo).maybeSingle();
  if (eCli)
    throw new Error(eCli.message);
  const cuitOrigen = soloDigitos(cli?.cuit) || soloDigitos(cli?.cuit_cuil);
  if (!cuitOrigen)
    throw new Error("el cliente no tiene CUIT cargado");
  const { data: sub, error: eSub } = await supabaseAdmin.from("subaccounts").select("cbu, cliente_legajo").eq("id", p.subcuenta_origen).maybeSingle();
  if (eSub)
    throw new Error(eSub.message);
  if (!sub || sub.cliente_legajo !== p.cliente_legajo) {
    throw new Error("la subcuenta de origen no pertenece al cliente");
  }
  const cbuOrigen = soloDigitos(sub?.cbu);
  if (!cbuOrigen)
    throw new Error("la subcuenta de origin no tiene CBU/CVU");
  let cuitDestino = soloDigitos(p.destinatario_cuit);
  if (!cuitDestino) {
    const info = await getBdcAccountInfo(destination);
    cuitDestino = soloDigitos(info.data?.owners?.[0]?.id);
  }
  if (!cuitDestino)
    throw new Error("el destinatario no tiene CUIT validado");
  const originId = `PRG${p.id.replace(/-/g, "").slice(0, 19)}`;
  const reserva = await rpc2("reservar_transferencia_servicio", {
    p_subcuenta_origen: p.subcuenta_origen,
    p_origin_id: originId,
    p_destinatario_cbu: destination,
    p_monto: amount,
    p_destinatario_cuit: cuitDestino
  });
  if (reserva.ok === false) {
    throw new Error(`reserva rechazada: ${reserva.motivo ?? "sin motivo"}`);
  }
  if (reserva.ledger_status === "reversed") {
    throw new Error(`la transferencia ${originId} ya fue cancelada; reprogramarla`);
  }
  if (reserva.ledger_status !== "posted") {
    const r = await sendReservedTransfer({
      originId,
      from: { address: cbuOrigen, owner: { personId: cuitOrigen } },
      to: { address: destination, owner: { personId: cuitDestino } },
      body: { amount, description: p.concepto ?? "Transferencia MoliPay" }
    }, { retry: Boolean(reserva.ya_registrada) });
    if (r.outcome === "rejected")
      throw new Error(`rechazada por el banco: ${r.message}`);
    if (r.outcome === "pending")
      throw new Error(r.message);
  }
  const { error: eUpd } = await supabaseAdmin.from("transferencias_programadas").update({ estado: "ejecutada", actualizado_at: new Date().toISOString() }).eq("id", p.id).eq("estado", "programada");
  if (eUpd)
    throw new Error(eUpd.message);
}
async function rpc2(fn, args) {
  const { data, error } = await supabaseAdmin.rpc(fn, args);
  if (error)
    throw new Error(`${fn}: ${error.message}`);
  return data;
}
function startScheduledTransfersWorker() {
  const ms = env.SCHEDULED_WORKER_MS;
  if (!ms || ms <= 0)
    return;
  const g = globalThis;
  if (g.__moliProgramadasWorker)
    clearInterval(g.__moliProgramadasWorker);
  const correr = async () => {
    try {
      await runDueScheduledTransfers();
    } catch (e) {
      console.error(`[programadas] ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      const r = await reconcileReservedTransfers();
      if (r.posted || r.released || r.errors.length) {
        console.info(`[conciliacion] posted=${r.posted} released=${r.released} unknown=${r.unknown}`, r.errors);
      }
    } catch (e) {
      console.error(`[conciliacion] ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  g.__moliProgramadasWorker = setInterval(() => void correr(), ms);
  correr();
}

// src/lib/webhook-bdc.ts
var txt = (v) => v === null || v === undefined ? "" : String(v).trim();
var agrupadoDeMiles = (v, sep) => {
  const [primero, ...resto] = v.split(sep);
  return /^\d{1,3}$/.test(primero ?? "") && resto.every((g) => /^\d{3}$/.test(g));
};
var aCentavos = (n) => {
  if (!Number.isFinite(n))
    return null;
  const c = Math.round(n * 100);
  return Math.abs(n * 100 - c) < 0.000001 ? c / 100 : null;
};
function parseImporte(raw) {
  if (typeof raw === "number")
    return aCentavos(raw);
  const s = txt(raw).replace(/\s/g, "");
  if (!/^\d[\d.,]*$/.test(s))
    return null;
  const ultimaComa = s.lastIndexOf(",");
  const ultimoPunto = s.lastIndexOf(".");
  const hayAmbos = ultimaComa >= 0 && ultimoPunto >= 0;
  let enteros;
  let decimales = "";
  if (hayAmbos) {
    const decimal = ultimaComa > ultimoPunto ? "," : ".";
    const miles = decimal === "," ? "." : ",";
    const idx = s.lastIndexOf(decimal);
    enteros = s.slice(0, idx);
    decimales = s.slice(idx + 1);
    if (enteros.includes(decimal))
      return null;
    if (!agrupadoDeMiles(enteros, miles))
      return null;
    enteros = enteros.split(miles).join("");
  } else {
    const sep = ultimaComa >= 0 ? "," : ultimoPunto >= 0 ? "." : "";
    if (!sep) {
      enteros = s;
    } else {
      const partes = s.split(sep);
      const cola = partes[partes.length - 1];
      if (partes.length > 2) {
        if (!agrupadoDeMiles(s, sep))
          return null;
        enteros = partes.join("");
      } else if (cola.length === 3) {
        if (partes[0].length > 3)
          return null;
        enteros = partes.join("");
      } else if (cola.length >= 1 && cola.length <= 2) {
        enteros = partes[0];
        decimales = cola;
      } else {
        return null;
      }
    }
  }
  if (decimales.length > 2 || !/^\d+$/.test(enteros) || decimales && !/^\d+$/.test(decimales))
    return null;
  return aCentavos(Number(decimales ? `${enteros}.${decimales}` : enteros));
}
function parseFechaBdc(raw) {
  const s = txt(raw);
  if (!s)
    return null;
  const m = s.match(/^(\d{2})-(\d{2})-(\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (m) {
    const [, dd, mm, yyyy, hh, min, ss] = m;
    return `${yyyy}-${mm}-${dd}T${hh}:${min}:${ss ?? "00"}-03:00`;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
function normalizarNotificacion(body) {
  const b = body ?? {};
  const datos = b.datos ?? {};
  const info = datos.infoAdicional ?? {};
  const preview = b.notification ?? {};
  const pick = (...vals) => {
    for (const v of vals) {
      const s = txt(v);
      if (s)
        return s;
    }
    return "";
  };
  const idCoelsa = pick(info.idCoelsa, preview.idCoelsa, b.idCoelsa);
  const cbuDestino = pick(info.cbuDestino, preview.cbuDestino, b.cbuDestino);
  const importe = parseImporte(pick(datos.importe, preview.importe, b.importe) || (datos.importe ?? preview.importe ?? b.importe));
  if (!idCoelsa || !cbuDestino || importe === null || importe <= 0)
    return null;
  return {
    idCoelsa,
    importe,
    cbuDestino,
    cbuOrigen: pick(info.cbuOrigen, preview.cbuOrigen, b.cbuOrigen),
    cuitOrigen: pick(info.cuitOrigen, preview.cuitOrigen, b.cuitOrigen),
    titularOrigen: pick(info.titular, preview.titular, b.titular),
    fecha: parseFechaBdc(pick(datos.fechaMovimiento, b.fechaMovimiento, preview.fechaMovimiento)),
    descripcion: pick(datos.descMov, b.descMov) || "Transferencia recibida",
    estadoCodigo: pick(datos.codEstado, b.codEstado) || "000"
  };
}

// src/lib/pay-in.ts
async function acreditarNotificacion(n) {
  const idCoelsa = n.idCoelsa;
  const { data, error } = await supabaseAdmin.rpc("registrar_deposito_entrante", {
    p_id_coelsa: idCoelsa,
    p_cbu_destino: n.cbuDestino,
    p_importe: n.importe,
    p_cbu_origen: n.cbuOrigen || null,
    p_cuit_origen: n.cuitOrigen || null,
    p_titular_origen: n.titularOrigen || null,
    p_fecha: n.fecha || null
  });
  if (error)
    return { estado: "error", idCoelsa, message: error.message };
  const r = data;
  switch (r.estado) {
    case "acreditado":
      return {
        estado: "acreditado",
        idCoelsa,
        legajo: r.legajo ?? "",
        importe: Number(r.importe ?? n.importe),
        saldoAnterior: Number(r.saldoAnterior ?? 0),
        saldoNuevo: Number(r.saldoNuevo ?? 0),
        saldoActualizado: true,
        origen: { cbu: n.cbuOrigen, cuit: n.cuitOrigen, titular: n.titularOrigen },
        descripcion: n.descripcion
      };
    case "ya_registrado":
      return { estado: "ya_registrado", idCoelsa };
    case "sin_subcuenta":
      return { estado: "sin_subcuenta", idCoelsa, cbu: r.cbu ?? n.cbuDestino };
    case "sin_cliente":
      return { estado: "sin_cliente", idCoelsa };
    default:
      return { estado: "error", idCoelsa, message: `Respuesta inesperada de registrar_deposito_entrante: ${JSON.stringify(data)}` };
  }
}

// src/routes/webhooks.ts
import { Hono as Hono3 } from "hono";

// src/lib/api-crypto.ts
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
var ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
function aleatorio(largo) {
  let s = "";
  for (let i = 0;i < largo; i++)
    s += ALFABETO[randomInt(ALFABETO.length)];
  return s;
}
function generarLlave(ambiente) {
  return {
    apiKey: `${ambiente === "Produccion" ? "mp_live_" : "mp_test_"}${aleatorio(32)}`,
    secret: `mp_sec_${aleatorio(48)}`
  };
}
function generarSecretoWebhook() {
  return `whsec_${aleatorio(40)}`;
}
var llaveCache = null;
function llaveCifrado() {
  if (llaveCache)
    return llaveCache;
  const raw = env.API_SECRETS_KEY;
  if (!raw)
    return null;
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32)
    return null;
  llaveCache = buf;
  return buf;
}
function cifradoDisponible() {
  return llaveCifrado() !== null;
}
function cifrarSecreto(secreto) {
  const key = llaveCifrado();
  if (!key)
    throw new Error("API_SECRETS_KEY no configurada (32 bytes en base64)");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(secreto, "utf8"), cipher.final()]);
  return `v1:${Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64")}`;
}
function descifrarSecreto(cifrado) {
  const key = llaveCifrado();
  if (!key)
    throw new Error("API_SECRETS_KEY no configurada (32 bytes en base64)");
  if (!cifrado.startsWith("v1:"))
    throw new Error("Formato de secreto desconocido");
  const buf = Buffer.from(cifrado.slice(3), "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
}
function hmacHex(secreto, mensaje) {
  return createHmac("sha256", secreto).update(mensaje, "utf8").digest("hex");
}
function firmasIguales(a, b) {
  const ba = Buffer.from(a.toLowerCase(), "utf8");
  const bb = Buffer.from(b.toLowerCase(), "utf8");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
function secretosIguales(recibido, esperado) {
  if (!recibido || !esperado)
    return false;
  const a = createHash("sha256").update(recibido, "utf8").digest();
  const b = createHash("sha256").update(esperado, "utf8").digest();
  return timingSafeEqual(a, b);
}
function mensajeFirmado(timestamp, metodo, rutaConQuery, body) {
  return `${timestamp}.${metodo.toUpperCase()}.${rutaConQuery}.${body}`;
}
function sha256Hex(s) {
  return createHash("sha256").update(s, "utf8").digest("hex");
}
function ultimos4(s) {
  return s.slice(-4);
}

// src/routes/webhooks.ts
var webhookRoutes = new Hono3;
webhookRoutes.post("/bdc", async (c) => {
  const frase = env.WEBHOOK_SECRET_PHRASE;
  if (!frase) {
    if (isProduction) {
      return c.json({ ok: false, message: "Falta configurar WEBHOOK_SECRET_PHRASE" }, 503);
    }
  } else {
    const enviada = c.req.header("x-secret-phrase") ?? c.req.header("X-Secret-Phrase") ?? "";
    if (!secretosIguales(enviada, frase)) {
      console.error("[webhook] notificacion rechazada: frase secreta invalida");
      return c.json({ ok: false, message: "No autorizado" }, 401);
    }
  }
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, message: "JSON invalido" }, 400);
  }
  const n = normalizarNotificacion(body);
  if (!n) {
    console.error("[webhook] notificacion incompleta (falta idCoelsa, importe o cbuDestino)");
    return c.json({ ok: false, message: "Notificacion incompleta" }, 422);
  }
  const r = await acreditarNotificacion(n);
  return responderAcreditacion(c, r);
});
function responderAcreditacion(c, r) {
  switch (r.estado) {
    case "acreditado":
      if (!r.saldoActualizado) {
        console.error(`[webhook] deposito ${r.idCoelsa} registrado, pero fallo el saldo`);
        return c.json({ ok: true, acreditado: true, saldo_actualizado: false, id_coelsa: r.idCoelsa });
      }
      return c.json({
        ok: true,
        acreditado: true,
        id_coelsa: r.idCoelsa,
        legajo: r.legajo,
        importe: r.importe,
        saldo_anterior: r.saldoAnterior,
        saldo_nuevo: r.saldoNuevo,
        origen: r.origen,
        descripcion: r.descripcion
      });
    case "ya_registrado":
      return c.json({ ok: true, acreditado: true, ya_registrado: true, id_coelsa: r.idCoelsa });
    case "sin_subcuenta":
      console.error(`[webhook] deposito ${r.idCoelsa}: CBU destino ${r.cbu} no reconocido`);
      return c.json({ ok: true, acreditado: false, motivo: "CBU destino no reconocido", id_coelsa: r.idCoelsa });
    case "sin_cliente":
      console.error(`[webhook] deposito ${r.idCoelsa}: la subcuenta no tiene cliente`);
      return c.json({ ok: true, acreditado: false, motivo: "Subcuenta sin cliente", id_coelsa: r.idCoelsa });
    default:
      console.error(`[webhook] deposito ${r.idCoelsa}: ${r.message}`);
      return c.json({ ok: false, message: r.message }, 500);
  }
}

// src/routes/bdc.ts
var sandbox = bdcRuntimeInfo.mode === "sandbox";
var cuitSchema = z4.string().regex(sandbox ? /^\d{10,12}$/ : /^\d{11}$/, sandbox ? "CUIT debe ser numerico" : "CUIT debe tener 11 digitos");
var transferSchema = z4.object({
  originId: z4.string().regex(/^[a-zA-Z0-9]{1,22}$/, "originId debe ser alfanumerico y de hasta 22 caracteres"),
  description: z4.string().max(140).optional()
});
function bdcErrorResponse(error) {
  if (error instanceof BdcApiError) {
    const status = error.statusCode === -1 ? 400 : error.httpStatus && error.httpStatus >= 400 ? error.httpStatus : 502;
    return { status, body: { ok: false, message: error.message, statusCode: error.statusCode, detalle: error.body } };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { status: 500, body: { ok: false, message } };
}
var bdcRoutes = new Hono4;
var soloDigitos2 = (v) => (v ?? "").replace(/\D/g, "");
async function sessionUser(c) {
  const auth = c.req.header("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token)
    return null;
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user?.email)
    return null;
  return { id: data.user.id, email: data.user.email };
}
async function sessionLegajo(email) {
  const { data } = await supabaseAdmin.from("clientes").select("legajo").eq("correo", email).maybeSingle();
  return data?.legajo ?? null;
}
var PUBLIC_PATHS = new Set(["/config", "/healthcheck", "/banks"]);
var WORKER_PATHS = new Set(["/scheduled-transfers/run", "/reconcile"]);
var SESSION_PATHS = [/^\/accounts\/info\/[^/]+$/, /^\/transfers(\/[^/]+)?$/, /^\/(check-alias|assign-cvu)$/];
bdcRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  const path = c.req.path.replace(/^.*\/api\/bdc/, "") || "/";
  if (PUBLIC_PATHS.has(path) || WORKER_PATHS.has(path))
    return next();
  if (SESSION_PATHS.some((r) => r.test(path))) {
    if (!await sessionUser(c))
      return c.json({ ok: false, message: "Sesión inválida o vencida" }, 401);
    return next();
  }
  const secreto = env.CRON_SECRET;
  if (isProduction && !secreto)
    return c.json({ ok: false, message: "Falta configurar CRON_SECRET" }, 503);
  if (secreto && !secretosIguales(c.req.header("x-cron-secret"), secreto)) {
    return c.json({ ok: false, message: "No autorizado" }, 401);
  }
  return next();
});
bdcRoutes.get("/config", (c) => c.json({ ok: true, bdc: bdcRuntimeInfo }));
bdcRoutes.get("/healthcheck", async (c) => {
  try {
    return c.json(await healthcheckBdc());
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status);
  }
});
bdcRoutes.get("/accounts", async (c) => {
  try {
    return c.json(await listBdcAccounts());
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status);
  }
});
bdcRoutes.get("/accounts/info/:address", async (c) => {
  try {
    return c.json(await getBdcAccountInfo(c.req.param("address")));
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status);
  }
});
bdcRoutes.get("/banks", async (c) => {
  try {
    return c.json(await listBdcBanks());
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status);
  }
});
var bearerDe = (c) => {
  const auth = c.req.header("authorization") ?? "";
  return auth.startsWith("Bearer ") ? auth.slice(7).trim() || null : null;
};
async function puedeGestionarCvu(c) {
  const token = bearerDe(c);
  if (!token)
    return false;
  const { data, error } = await supabaseAsUser(token).rpc("has_permission", { p_code: "customers.cvu.manage" });
  return !error && data === true;
}
function cvuErrorResponse(error) {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof BdcApiError) {
    const http = error.httpStatus ?? 0;
    if (http === 401 || http === 403)
      return { status: 502, code: "auth_failed", message };
    if (http === 429)
      return { status: 429, code: "rate_limited", message };
    if (http === 409 || /alias|label/i.test(message))
      return { status: 409, code: "alias_taken", message };
    if (http === 400 || http === 422 || error.statusCode === -1)
      return { status: 422, code: "cuit_invalid", message };
    if (/tiempo|timeout/i.test(message))
      return { status: 504, code: "timeout", message };
  }
  if (/tiempo|timeout|abort/i.test(message))
    return { status: 504, code: "timeout", message };
  return { status: 502, code: "server_error", message };
}
var checkAliasSchema = z4.object({ alias: z4.string().trim().regex(/^[A-Za-z0-9._-]{3,40}$/, "Alias invalido") });
bdcRoutes.post("/check-alias", zValidator3("json", checkAliasSchema), async (c) => {
  if (!await puedeGestionarCvu(c))
    return c.json({ ok: false, code: "auth_failed", message: "Sin permiso para gestionar CVU" }, 403);
  const { alias } = c.req.valid("json");
  try {
    const info = await getBdcAccountInfo(alias);
    const existe = Boolean(info.data?.owners?.length || info.data?.accountRouting?.address);
    return c.json(existe ? { ok: true, disponible: false, motivo: "Ese alias ya existe en la red bancaria" } : { ok: true, disponible: true });
  } catch (e) {
    if (e instanceof BdcApiError && e.httpStatus === 404)
      return c.json({ ok: true, disponible: true });
    const err = cvuErrorResponse(e);
    return c.json({ ok: false, code: err.code, message: err.message }, err.status);
  }
});
var assignCvuSchema = z4.object({
  cuit: cuitSchema,
  alias: z4.string().trim().regex(/^[A-Za-z0-9._-]{3,40}$/).optional(),
  titularNombre: z4.string().trim().min(1).max(120),
  tipo: z4.enum(["Operativa", "Recaudacion", "Garantias", "Sueldos"]),
  idempotencyKey: z4.string().min(8).max(64),
  legajo: z4.string().min(1).max(64),
  origin: z4.enum(["admin", "enterprise"]).default("admin")
});
bdcRoutes.post("/assign-cvu", zValidator3("json", assignCvuSchema), async (c) => {
  if (!await puedeGestionarCvu(c))
    return c.json({ ok: false, code: "auth_failed", message: "Sin permiso para gestionar CVU" }, 403);
  const body = c.req.valid("json");
  const originId = `CVU${sha256Hex(`${body.legajo}:${body.idempotencyKey}`).slice(0, 19)}`;
  try {
    const res = await createBdcSubAccount({
      originId,
      label: body.alias,
      owner: { personId: body.cuit, personName: body.titularNombre }
    });
    const cvu = cvuFromSubAccount(res.data);
    if (!cvu)
      return c.json({ ok: false, code: "server_error", message: "El banco no devolvio el CVU" }, 502);
    console.info(`[cvu] asignado legajo=${body.legajo} tipo=${body.tipo} origin=${body.origin} request=${c.get("requestId")}`);
    return c.json({ ok: true, cvu, alias: res.data?.accountLabel ?? body.alias ?? "", originId, stub: false });
  } catch (e) {
    console.error(`[cvu] fallo legajo=${body.legajo} request=${c.get("requestId")}: ${e instanceof Error ? e.message : String(e)}`);
    const err = cvuErrorResponse(e);
    return c.json({ ok: false, code: err.code, message: err.message }, err.status);
  }
});
var subAccountSchema = z4.object({
  originId: z4.string().regex(/^[a-zA-Z0-9]{1,22}$/, "originId debe ser alfanumerico y de hasta 22 caracteres"),
  personId: cuitSchema,
  personName: z4.string().max(120).optional(),
  label: z4.string().min(1).max(60).optional(),
  cbu: z4.string().min(6).max(32).optional()
});
bdcRoutes.post("/sub-accounts", zValidator3("json", subAccountSchema), async (c) => {
  try {
    const body = c.req.valid("json");
    const res = await createBdcSubAccount({
      originId: body.originId,
      label: body.label,
      cbu: body.cbu,
      owner: { personId: body.personId, personName: body.personName }
    });
    const cvu = cvuFromSubAccount(res.data);
    if (!cvu) {
      return c.json({ ok: false, message: "El banco no devolvio el CVU", detalle: res.data }, 502);
    }
    return c.json({
      ok: true,
      cvu,
      accountId: res.data?.accountId ?? null,
      alias: res.data?.accountLabel ?? body.label ?? null,
      titular: res.data?.owners?.[0]?.personName ?? body.personName ?? null,
      banco: res.data?.entityRouting?.entityName ?? null,
      raw: res.data ?? null
    });
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status);
  }
});
async function ownedTransfer(c, originId) {
  const user = await sessionUser(c);
  const legajo = user ? await sessionLegajo(user.email) : null;
  if (!legajo)
    return null;
  const { data } = await supabaseAdmin.from("transactions").select("id_txn, legajo, tipo, ledger_status, cvu, subcuenta_id, monto_operacion, destinatario_cuit").eq("id_txn", originId).maybeSingle();
  const tx = data;
  return tx && tx.legajo === legajo ? tx : null;
}
bdcRoutes.post("/transfers", zValidator3("json", transferSchema), async (c) => {
  const body = c.req.valid("json");
  const tx = await ownedTransfer(c, body.originId);
  if (!tx || tx.tipo !== "transferencia") {
    return c.json({ ok: false, message: "Transferencia no encontrada" }, 404);
  }
  if (tx.ledger_status === "posted") {
    return c.json({ ok: true, outcome: "posted", estado: "", message: "La transferencia ya fue enviada" });
  }
  if (tx.ledger_status !== "reserved") {
    return c.json({ ok: false, message: "La transferencia no está reservada" }, 409);
  }
  try {
    const { data: sub } = await supabaseAdmin.from("subaccounts").select("cbu, cliente_legajo").eq("id", tx.subcuenta_id ?? "").maybeSingle();
    const { data: cli } = await supabaseAdmin.from("clientes").select("cuit, cuit_cuil").eq("legajo", tx.legajo).maybeSingle();
    const cbuOrigen = soloDigitos2(sub?.cbu);
    const cuitOrigen = soloDigitos2(cli?.cuit) || soloDigitos2(cli?.cuit_cuil);
    const destino = (tx.cvu ?? "").trim();
    if (!sub || sub.cliente_legajo !== tx.legajo || !cbuOrigen) {
      return c.json({ ok: false, message: "La subcuenta de origen no tiene CBU/CVU" }, 422);
    }
    if (!cuitOrigen)
      return c.json({ ok: false, message: "El cliente no tiene CUIT cargado" }, 422);
    let cuitDestino = soloDigitos2(tx.destinatario_cuit);
    if (!cuitDestino) {
      const info = await getBdcAccountInfo(destino);
      cuitDestino = soloDigitos2(info.data?.owners?.[0]?.id);
    }
    if (!cuitDestino)
      return c.json({ ok: false, message: "El destinatario no tiene CUIT validado" }, 422);
    const r = await sendReservedTransfer({
      originId: tx.id_txn,
      from: { address: cbuOrigen, owner: { personId: cuitOrigen } },
      to: { address: destino, owner: { personId: cuitDestino } },
      body: {
        amount: Number(tx.monto_operacion),
        description: body.description?.trim() || "Transferencia MoliPay"
      }
    });
    if (r.outcome === "rejected")
      return c.json({ ok: false, outcome: r.outcome, message: r.message }, 422);
    if (r.outcome === "pending") {
      return c.json({ ok: true, outcome: r.outcome, estado: "", message: r.message }, 202);
    }
    return c.json({
      ok: true,
      outcome: r.outcome,
      estado: r.bdcStatus,
      message: r.message,
      ledgerError: r.ledgerError ?? null
    });
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status);
  }
});
bdcRoutes.get("/transfers/:originId", async (c) => {
  if (!await ownedTransfer(c, c.req.param("originId"))) {
    return c.json({ ok: false, message: "Transferencia no encontrada" }, 404);
  }
  try {
    return c.json(await getBdcTransfer(c.req.param("originId")));
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status);
  }
});
var webhookSchema = z4.object({
  cbu: z4.string().min(6).max(32),
  url: z4.string().url().optional(),
  frase: z4.string().min(1).optional()
});
bdcRoutes.post("/webhooks", zValidator3("json", webhookSchema), async (c) => {
  try {
    const body = c.req.valid("json");
    const res = await createBdcWebhook({
      cbu: body.cbu,
      url: body.url ?? env.WEBHOOK_PUBLIC_URL,
      frase: body.frase ?? env.WEBHOOK_SECRET_PHRASE
    });
    return c.json({ ok: true, webhook: res.data ?? res.webhook ?? null, raw: res });
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status);
  }
});
bdcRoutes.get("/webhooks", async (c) => {
  try {
    const res = await listBdcWebhooks();
    return c.json({ ok: true, raw: res });
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status);
  }
});
var webhookPreviewSchema = z4.object({
  cbu: z4.string().min(6).max(32),
  importe: z4.number().positive().optional(),
  idCoelsa: z4.string().min(1).max(40).optional()
});
bdcRoutes.post("/webhooks/preview", zValidator3("json", webhookPreviewSchema), async (c) => {
  try {
    const body = c.req.valid("json");
    const importe = body.importe ?? 1500;
    const idCoelsa = body.idCoelsa ?? `PREVIEW${Date.now().toString(36).toUpperCase()}`;
    const res = await sendBdcNotificationPreview({
      cbu: body.cbu,
      notification: { idCoelsa, importe, cbuDestino: body.cbu }
    });
    return c.json({
      ok: true,
      mensaje: res.message ?? "Notificacion de prueba enviada",
      id_coelsa: idCoelsa,
      importe,
      raw: res
    });
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status);
  }
});
var simulacionSchema = z4.object({
  cbu: z4.string().min(6).max(32),
  importe: z4.number().positive(),
  titular: z4.string().max(80).optional(),
  idCoelsa: z4.string().min(1).max(40).optional()
});
bdcRoutes.post("/webhooks/simular", zValidator3("json", simulacionSchema), async (c) => {
  if (isProduction)
    return c.json({ ok: false, message: "No disponible" }, 404);
  const body = c.req.valid("json");
  const idCoelsa = body.idCoelsa ?? `DEMO${Date.now().toString(36).toUpperCase()}`;
  const { fecha, hora } = argentinaNow();
  const [yyyy, mm, dd] = fecha.split("-");
  const fechaBdc = `${dd}-${mm}-${yyyy} ${hora}`;
  const notificacion = normalizarNotificacion({
    datos: {
      descMov: "CREDITO POR CREDIN",
      fechaMovimiento: fechaBdc,
      importe: String(body.importe),
      codEstado: "000",
      infoAdicional: {
        idCoelsa,
        cuitOrigen: "20000000001",
        cbuOrigen: "0000000000000000000001",
        cuitDestino: "20000000001",
        cbuDestino: body.cbu,
        titular: body.titular?.trim() || "ORIGEN DEMO"
      }
    }
  });
  if (!notificacion)
    return c.json({ ok: false, message: "Datos de simulacion invalidos" }, 422);
  const r = await acreditarNotificacion(notificacion);
  return responderAcreditacion(c, r);
});
bdcRoutes.post("/scheduled-transfers/run", async (c) => {
  const secreto = env.CRON_SECRET;
  if (isProduction && !secreto) {
    return c.json({ ok: false, message: "Falta configurar CRON_SECRET" }, 503);
  }
  if (secreto && !secretosIguales(c.req.header("x-cron-secret"), secreto)) {
    return c.json({ ok: false, message: "No autorizado" }, 401);
  }
  try {
    return c.json({ ok: true, ...await runDueScheduledTransfers() });
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status);
  }
});
bdcRoutes.post("/reconcile", async (c) => {
  const secreto = env.CRON_SECRET;
  if (isProduction && !secreto) {
    return c.json({ ok: false, message: "Falta configurar CRON_SECRET" }, 503);
  }
  if (secreto && !secretosIguales(c.req.header("x-cron-secret"), secreto)) {
    return c.json({ ok: false, message: "No autorizado" }, 401);
  }
  try {
    return c.json({ ok: true, ...await reconcileReservedTransfers() });
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status);
  }
});

// src/lib/alertas-email.ts
async function triggerCriticalAlerts() {
  const res = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/alertas-criticas-email`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-cron-secret": env.ALERTAS_CRON_SECRET },
    body: "{}",
    signal: AbortSignal.timeout(30000)
  });
  const body = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, body };
}
function startCriticalAlertsWorker() {
  const ms = env.ALERTAS_WORKER_MS;
  if (!ms || ms <= 0)
    return;
  if (!env.ALERTAS_CRON_SECRET) {
    console.warn("[alertas] aviso por email desactivado: falta ALERTAS_CRON_SECRET");
    return;
  }
  const g = globalThis;
  if (g.__moliAlertasWorker)
    clearInterval(g.__moliAlertasWorker);
  let running = false;
  const run = async () => {
    if (running)
      return;
    running = true;
    try {
      const r = await triggerCriticalAlerts();
      const sent = r.body?.sent ?? 0;
      if (!r.ok)
        console.error(`[alertas] HTTP ${r.status}`, r.body);
      else if (sent)
        console.info(`[alertas] enviadas=${sent}`);
    } catch (e) {
      console.error(`[alertas] ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      running = false;
    }
  };
  g.__moliAlertasWorker = setInterval(() => void run(), ms);
  run();
}

// src/lib/security-events.ts
var RETRIES = 2;
async function recordSecurityEvent(event) {
  const params = {
    p_action: event.action,
    p_outcome: event.outcome ?? "success",
    p_actor_type: event.actorType ?? null,
    p_actor_id: event.actorId ?? null,
    p_target_type: event.targetType ?? null,
    p_target_id: event.targetId ?? null,
    p_target_user_id: event.targetUserId ?? null,
    p_tenant_id: event.tenantId ?? null,
    p_ip: event.ip ?? null,
    p_user_agent: event.userAgent ?? null,
    p_source: event.source,
    p_request_id: event.requestId ?? null,
    p_metadata: event.metadata ?? {}
  };
  let lastError = "";
  for (let attempt = 0;attempt <= RETRIES; attempt++) {
    try {
      const { error } = await supabaseAdmin.rpc("security_event_record", params);
      if (!error)
        return;
      lastError = error.message;
      if (error.code === "22023")
        break;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    }
  }
  console.error(`[security_event_lost] action=${event.action} source=${event.source} error=${lastError}`);
}

class EventThrottle {
  windowMs;
  maxKeys;
  windows = new Map;
  constructor(windowMs = 60000, maxKeys = 1e4) {
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
  }
  take(key, now = Date.now()) {
    const current = this.windows.get(key);
    if (current && now - current.startedAt < this.windowMs) {
      current.suppressed++;
      return null;
    }
    if (!current && this.windows.size >= this.maxKeys)
      this.prune(now);
    this.windows.set(key, { startedAt: now, suppressed: 0 });
    return current?.suppressed ?? 0;
  }
  prune(now) {
    for (const [key, w] of this.windows) {
      if (now - w.startedAt >= this.windowMs)
        this.windows.delete(key);
    }
    while (this.windows.size >= this.maxKeys) {
      const oldest = this.windows.keys().next().value;
      if (oldest === undefined)
        break;
      this.windows.delete(oldest);
    }
  }
}

// src/middleware/api-auth.ts
var MAX_BODY = 1e6;
function errorApi(c, http, codigo, mensaje, extra = {}) {
  return c.json({ ok: false, error: { codigo, mensaje, ...extra }, request_id: c.get("requestId") }, http);
}
var authFailureThrottle = new EventThrottle(60000);
async function recordAuthFailure(c, ip, path, reason, key) {
  const suppressed = authFailureThrottle.take(`${ip}|${reason}`);
  if (suppressed === null)
    return;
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
      suppressed_previous_window: suppressed
    }
  });
}
async function apiAuth(c, next) {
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
  const log = {};
  const registrar = async (status, codigo) => {
    if (!log.llave)
      return;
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
        p_codigo_error: codigo
      });
    } catch (e) {
      console.error(`[api] no se pudo registrar el log: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const rechazar = async (http, codigo, mensaje, extra = {}) => {
    await registrar(http, codigo);
    return errorApi(c, http, codigo, mensaje, extra);
  };
  const authFailed = async (codigo, mensaje, key = {}) => {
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
  if (body.length > MAX_BODY)
    return errorApi(c, 413, "PAYLOAD_TOO_LARGE", "El body supera 1 MB");
  let cred = null;
  const secretoPlano = bearer || secretHeader;
  if (secretoPlano) {
    if (!/^mp_sec_[A-Za-z0-9]{24,64}$/.test(secretoPlano)) {
      return authFailed("INVALID_SECRET", "Secret Key inválida. Usá Authorization: Bearer mp_sec_...");
    }
    const { data, error } = await supabaseAdmin.rpc("api_credencial_por_secreto", { p_secret_hash: sha256Hex(secretoPlano) });
    if (error) {
      console.error(`[api] api_credencial_por_secreto: ${error.message}`);
      return errorApi(c, 500, "INTERNAL", "Error interno");
    }
    if (!data)
      return authFailed("INVALID_SECRET", "Secret Key inválida o revocada");
    cred = data;
    if (apiKey && cred.api_key !== apiKey) {
      return authFailed("KEY_MISMATCH", "La Secret Key no corresponde a esa API Key", { apiKey });
    }
    log.llave = cred.api_key_id;
    log.ambiente = cred.ambiente;
  } else if (apiKey && firma && ts) {
    if (!/^mp_(test|live)_[A-Za-z0-9]{24,64}$/.test(apiKey)) {
      return authFailed("INVALID_API_KEY", "API Key inválida");
    }
    if (!/^\d{9,11}$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > env.API_TIMESTAMP_TOLERANCE_SEC) {
      return authFailed("TIMESTAMP_OUT_OF_RANGE", `X-MoliPay-Timestamp debe ser unix en segundos y estar a menos de ${env.API_TIMESTAMP_TOLERANCE_SEC} s del reloj del servidor`);
    }
    const { data, error } = await supabaseAdmin.rpc("api_credencial", { p_api_key: apiKey });
    if (error) {
      console.error(`[api] api_credencial: ${error.message}`);
      return errorApi(c, 500, "INTERNAL", "Error interno");
    }
    if (!data)
      return authFailed("INVALID_API_KEY", "API Key inválida o revocada", { apiKey });
    cred = data;
    log.llave = cred.api_key_id;
    log.ambiente = cred.ambiente;
    let secreto;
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
  const { data: val, error: valErr } = await supabaseAdmin.rpc("validar_acceso_api", {
    p_api_key_id: cred.api_key_id,
    p_metodo: c.req.method,
    p_ruta: ruta,
    p_ip: ip
  });
  if (valErr || !val) {
    console.error(`[api] validar_acceso_api: ${valErr?.message ?? "sin respuesta"}`);
    return rechazar(500, "INTERNAL", "Error interno");
  }
  const v = val;
  log.integracion = v.integracion_id;
  log.comercio = v.comercio_id ?? undefined;
  if (v.limite != null) {
    c.header("X-RateLimit-Limit", String(v.limite));
    c.header("X-RateLimit-Remaining", String(v.restante ?? 0));
  }
  if (!v.autorizado) {
    if (v.reintentar_en)
      c.header("Retry-After", String(v.reintentar_en));
    return rechazar(v.http, v.codigo, v.mensaje);
  }
  const ctx = {
    comercioId: v.comercio_id ?? null,
    comercioIds: v.comercio_ids ?? [],
    integracionId: v.integracion_id,
    apiKeyId: v.api_key_id,
    ambiente: v.ambiente,
    legajo: v.legajo
  };
  c.set("api", ctx);
  c.set("apiBody", body);
  c.header("X-MoliPay-Ambiente", ctx.ambiente === "Produccion" ? "produccion" : "sandbox");
  await next();
  await registrar(c.res.status, c.res.status >= 400 ? `HTTP_${c.res.status}` : null);
}

// src/routes/v1.ts
import { Hono as Hono5 } from "hono";
import { z as z5 } from "zod";
var v1Routes = new Hono5;
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function esSandbox(c) {
  return c.get("api").ambiente === "Homologacion";
}
function ok(c, datos, http = 200) {
  return c.json({ ok: true, datos, sandbox: esSandbox(c), request_id: c.get("requestId") }, http);
}
function leerBody(c, schema) {
  let json;
  try {
    json = JSON.parse(c.get("apiBody") || "{}");
  } catch {
    return { ok: false, res: errorApi(c, 400, "INVALID_JSON", "El body no es JSON válido") };
  }
  const r = schema.safeParse(json);
  if (!r.success) {
    return {
      ok: false,
      res: errorApi(c, 400, "INVALID_REQUEST", "Datos incompletos o con formato inválido", {
        campos: r.error.issues.map((i) => ({ campo: i.path.join("."), problema: i.message }))
      })
    };
  }
  return { ok: true, data: r.data };
}
function errorRpc(c, e) {
  if (e.code === "P0002")
    return errorApi(c, 404, "NOT_FOUND", e.message);
  if (e.code === "42501")
    return errorApi(c, 403, "FORBIDDEN", e.message);
  if (e.code === "P0001" || e.code === "22023" || e.code === "23514")
    return errorApi(c, 422, "UNPROCESSABLE", e.message);
  console.error(`[v1] rpc: ${e.code ?? ""} ${e.message}`);
  return errorApi(c, 500, "INTERNAL", "Error interno");
}
function comercioDe(c, pedido) {
  const ctx = c.get("api");
  if (pedido && !ctx.comercioIds.includes(pedido)) {
    return { ok: false, res: errorApi(c, 404, "MERCHANT_NOT_FOUND", "El comercio no pertenece a tu cuenta") };
  }
  const id = pedido ?? ctx.comercioId;
  if (!id)
    return { ok: false, res: errorApi(c, 409, "NO_MERCHANT", "Tu cuenta no tiene un comercio habilitado para cobrar") };
  return { ok: true, id };
}
function idSandbox(prefijo) {
  return `${prefijo}_test_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
}
function codigoDeUrl(url) {
  const m = (url ?? "").match(/\/p\/([A-Za-z0-9_-]+)\/?$/);
  return m ? m[1] : null;
}
v1Routes.get("/ping", async (c) => {
  const ctx = c.get("api");
  const { data: cliente } = await supabaseAdmin.from("clientes").select("nombre, nombre_fantasia, cuit").eq("legajo", ctx.legajo).maybeSingle();
  const cl = cliente;
  return ok(c, {
    ok: true,
    ambiente: ctx.ambiente === "Produccion" ? "produccion" : "homologacion",
    cuenta: {
      legajo: ctx.legajo,
      nombre: cl?.nombre_fantasia || cl?.nombre || null,
      cuit: cl?.cuit ?? null,
      comercios: ctx.comercioIds.length,
      comercio_principal: ctx.comercioId
    },
    hora_servidor: new Date().toISOString()
  });
});
v1Routes.get("/balances", async (c) => {
  if (esSandbox(c)) {
    return ok(c, [
      {
        subcuenta_id: idSandbox("sub"),
        nombre: "Operativa",
        tipo: "Operativa",
        estado: "Activa",
        cvu: "0000003100000000000001",
        moneda: "ARS",
        saldo_disponible: 150000,
        saldo_retenido: 0
      }
    ]);
  }
  const { data, error } = await supabaseAdmin.from("subaccounts").select("id, nombre, tipo, estado, cbu, subaccount_balances(saldo_disponible, saldo_retenido)").eq("cliente_legajo", c.get("api").legajo).order("created_at");
  if (error)
    return errorRpc(c, error);
  return ok(c, (data ?? []).map((s) => {
    const b = Array.isArray(s.subaccount_balances) ? s.subaccount_balances[0] : s.subaccount_balances;
    return {
      subcuenta_id: s.id,
      nombre: s.nombre,
      tipo: s.tipo,
      estado: s.estado,
      cvu: s.cbu,
      moneda: "ARS",
      saldo_disponible: Number(b?.saldo_disponible ?? 0),
      saldo_retenido: Number(b?.saldo_retenido ?? 0)
    };
  }));
});
var estadosCache = null;
async function estadosMovimiento() {
  if (estadosCache)
    return estadosCache;
  const { data } = await supabaseAdmin.from("estados_movimiento").select("id, codigo");
  estadosCache = new Map((data ?? []).map((e) => [e.id, e.codigo]));
  return estadosCache;
}
var COLS_TX = "id, id_txn, tipo, fecha, monto_operacion, comision, impuesto, monto_cobrado, bandera, cuotas, site_transaction_id, subcuenta_id, cvu, estado_id";
async function mapTx(t) {
  const est = await estadosMovimiento();
  return {
    id: t.id,
    id_txn: t.id_txn,
    tipo: t.tipo,
    fecha: t.fecha,
    estado: t.estado_id != null ? est.get(t.estado_id) ?? null : null,
    monto: Number(t.monto_operacion),
    comision: Number(t.comision ?? 0),
    impuesto: Number(t.impuesto ?? 0),
    bandera: t.bandera,
    cuotas: t.cuotas,
    site_transaction_id: t.site_transaction_id,
    subcuenta_id: t.subcuenta_id,
    cbu_cvu: t.cvu
  };
}
v1Routes.get("/transactions", async (c) => {
  const limite = Math.min(Math.max(Number(c.req.query("limite") ?? 50) || 50, 1), 100);
  if (esSandbox(c)) {
    const ahora = Date.now();
    return ok(c, {
      movimientos: Array.from({ length: Math.min(limite, 3) }, (_, i) => ({
        id: idSandbox("tx"),
        id_txn: `TEST-${1000 + i}`,
        tipo: i === 2 ? "transferencia" : "tarjeta",
        fecha: new Date(ahora - i * 3600000).toISOString(),
        estado: "APROBADO",
        monto: [12500, 8300, 4000][i],
        comision: 0,
        impuesto: 0,
        bandera: i === 2 ? null : "Visa",
        cuotas: 1,
        site_transaction_id: null,
        subcuenta_id: null,
        cbu_cvu: null
      })),
      siguiente: null
    });
  }
  let q = supabaseAdmin.from("transactions").select(COLS_TX).eq("legajo", c.get("api").legajo);
  const desde = c.req.query("desde");
  const hasta = c.req.query("hasta");
  const tipo = c.req.query("tipo");
  const [antesFecha, antesId] = (c.req.query("antes") ?? "").split("|");
  if (desde && !isNaN(Date.parse(desde)))
    q = q.gte("fecha", desde);
  if (hasta && !isNaN(Date.parse(hasta)))
    q = q.lte("fecha", hasta);
  if (tipo && /^[a-z_]{2,40}$/.test(tipo))
    q = q.eq("tipo", tipo);
  if (antesFecha && !isNaN(Date.parse(antesFecha))) {
    const f = new Date(antesFecha).toISOString();
    q = antesId && UUID.test(antesId) ? q.or(`fecha.lt."${f}",and(fecha.eq."${f}",id.lt.${antesId})`) : q.lt("fecha", f);
  }
  const { data, error } = await q.order("fecha", { ascending: false }).order("id", { ascending: false }).limit(limite + 1);
  if (error)
    return errorRpc(c, error);
  const filas = data ?? [];
  const pagina = filas.slice(0, limite);
  const ultimo = pagina[pagina.length - 1];
  return ok(c, {
    movimientos: await Promise.all(pagina.map(mapTx)),
    siguiente: filas.length > limite && ultimo ? `${new Date(ultimo.fecha).toISOString()}|${ultimo.id}` : null
  });
});
v1Routes.get("/transactions/:id", async (c) => {
  const id = c.req.param("id");
  if (esSandbox(c)) {
    return ok(c, {
      id,
      id_txn: "TEST-1000",
      tipo: "tarjeta",
      fecha: new Date().toISOString(),
      estado: "APROBADO",
      monto: 12500,
      comision: 0,
      impuesto: 0,
      bandera: "Visa",
      cuotas: 1,
      site_transaction_id: null,
      subcuenta_id: null,
      cbu_cvu: null
    });
  }
  let q = supabaseAdmin.from("transactions").select(COLS_TX).eq("legajo", c.get("api").legajo);
  q = UUID.test(id) ? q.eq("id", id) : q.eq("id_txn", id.slice(0, 64));
  const { data, error } = await q.maybeSingle();
  if (error)
    return errorRpc(c, error);
  if (!data)
    return errorApi(c, 404, "NOT_FOUND", "Movimiento inexistente");
  return ok(c, await mapTx(data));
});
v1Routes.get("/checkout/links", async (c) => {
  if (esSandbox(c))
    return ok(c, []);
  const limite = Math.min(Math.max(Number(c.req.query("limite") ?? 50) || 50, 1), 100);
  const { data, error } = await supabaseAdmin.from("cliente_links_pago").select("id, url, comercio_id, monto, estado, referencia, expira_en, pagos_parciales, vistas, pagos, created_at").eq("cliente_legajo", c.get("api").legajo).order("created_at", { ascending: false }).limit(limite);
  if (error)
    return errorRpc(c, error);
  return ok(c, (data ?? []).map((l) => ({ ...l, codigo: codigoDeUrl(l.url), monto: Number(l.monto ?? 0) })));
});
v1Routes.get("/checkout/links/:id", async (c) => {
  const id = c.req.param("id");
  if (esSandbox(c)) {
    const codigo = "LP-TEST1234";
    return ok(c, {
      id,
      codigo,
      url: `${env.PUBLIC_PAY_URL.replace(/\/+$/, "")}/p/${codigo}`,
      comercio_id: null,
      monto: 15000,
      estado: "Activo",
      referencia: "FACT-0034",
      expira_en: null,
      pagos_parciales: false,
      vistas: 3,
      pagos: 1,
      created_at: new Date().toISOString(),
      items: [{ nombre: "Cuota noviembre", cantidad: 1, precio_unitario: 15000 }],
      cobros: [{
        id: idSandbox("pay"),
        monto: 15000,
        estado: "Aprobado",
        cuotas: 1,
        metodo: "visa-cred",
        site_transaction_id: "ORD-2026-000123",
        fecha: new Date().toISOString()
      }]
    });
  }
  if (!UUID.test(id))
    return errorApi(c, 400, "INVALID_REQUEST", "id debe ser un UUID");
  const { data: link, error } = await supabaseAdmin.from("cliente_links_pago").select("id, url, comercio_id, monto, estado, referencia, notas, expira_en, pagos_parciales, vistas, pagos, created_at").eq("id", id).eq("cliente_legajo", c.get("api").legajo).maybeSingle();
  if (error)
    return errorRpc(c, error);
  if (!link)
    return errorApi(c, 404, "NOT_FOUND", "El link no existe o no es de tu cuenta");
  const [items, cobros] = await Promise.all([
    supabaseAdmin.from("cliente_links_pago_detalle").select("producto_nombre, cantidad, precio_unitario").eq("link_id", id),
    supabaseAdmin.from("cliente_links_pago_pagos").select("id, monto, estado, cuotas, metodo, site_transaction_id, created_at").eq("link_id", id).order("created_at", { ascending: false }).limit(100)
  ]);
  if (items.error)
    return errorRpc(c, items.error);
  if (cobros.error)
    return errorRpc(c, cobros.error);
  return ok(c, {
    ...link,
    codigo: codigoDeUrl(link.url),
    monto: Number(link.monto ?? 0),
    items: (items.data ?? []).map((i) => ({
      nombre: i.producto_nombre,
      cantidad: Number(i.cantidad),
      precio_unitario: Number(i.precio_unitario)
    })),
    cobros: (cobros.data ?? []).map((p) => ({
      id: p.id,
      monto: Number(p.monto),
      estado: p.estado,
      cuotas: p.cuotas,
      metodo: p.metodo,
      site_transaction_id: p.site_transaction_id,
      fecha: p.created_at
    }))
  });
});
var itemSchema = z5.object({
  nombre: z5.string().trim().min(1).max(200),
  cantidad: z5.number().int().min(1).max(1e4),
  precio_unitario: z5.number().positive().max(1e9)
});
var crearLinkSchema = z5.object({
  items: z5.array(itemSchema).min(1).max(50),
  referencia: z5.string().max(120).optional(),
  notas: z5.string().max(500).optional(),
  expira_en: z5.iso.datetime({ offset: true }).optional(),
  pagos_parciales: z5.boolean().optional(),
  comercio_id: z5.string().uuid().optional()
});
v1Routes.post("/checkout/links", async (c) => {
  const b = leerBody(c, crearLinkSchema);
  if (!b.ok)
    return b.res;
  const monto = b.data.items.reduce((a, i) => a + i.cantidad * i.precio_unitario, 0);
  if (esSandbox(c)) {
    const codigo = `LP-TEST${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
    return ok(c, {
      id: idSandbox("link"),
      codigo,
      url: `${env.PUBLIC_PAY_URL.replace(/\/+$/, "")}/p/${codigo}`,
      monto: Math.round(monto * 100) / 100,
      estado: "Activo",
      referencia: b.data.referencia ?? null,
      expira_en: b.data.expira_en ?? null,
      pagos_parciales: b.data.pagos_parciales ?? false,
      items: b.data.items
    }, 201);
  }
  const comercio = comercioDe(c, b.data.comercio_id);
  if (!comercio.ok)
    return comercio.res;
  const { data, error } = await supabaseAdmin.rpc("api_v1_crear_link", {
    p_comercio_id: comercio.id,
    p_items: b.data.items,
    p_referencia: b.data.referencia ?? null,
    p_notas: b.data.notas ?? null,
    p_expira: b.data.expira_en ?? null,
    p_url_base: env.PUBLIC_PAY_URL,
    p_pagos_parciales: b.data.pagos_parciales ?? false
  });
  if (error)
    return errorRpc(c, error);
  return ok(c, data, 201);
});
v1Routes.delete("/checkout/links/:id", async (c) => {
  const id = c.req.param("id");
  if (esSandbox(c))
    return ok(c, { id, estado: "Cancelado" });
  if (!UUID.test(id))
    return errorApi(c, 400, "INVALID_REQUEST", "id debe ser un UUID");
  const { data, error } = await supabaseAdmin.rpc("api_v1_anular_link", { p_legajo: c.get("api").legajo, p_link_id: id });
  if (error)
    return errorRpc(c, error);
  return ok(c, data);
});
var pagoSchema = z5.object({
  link_codigo: z5.string().min(1).max(128),
  payment_token: z5.string().min(8).max(512),
  bin: z5.string().regex(/^\d{6}$/),
  bandera_id: z5.string().uuid().optional(),
  installments: z5.number().int().min(1).max(24).default(1),
  amount: z5.number().positive().optional(),
  site_transaction_id: z5.string().min(8).max(40),
  cardholder: z5.object({
    name: z5.string().min(2).max(120),
    email: z5.string().email().max(200),
    identification: z5.object({ type: z5.enum(["dni", "cuil", "cuit", "pass"]), number: z5.string().min(5).max(32) }).optional()
  })
});
var puentePagos = new Hono5;
puentePagos.use("*", requestId);
puentePagos.route("/", paywayRoutes);
v1Routes.post("/payments/execute", async (c) => {
  const b = leerBody(c, pagoSchema);
  if (!b.ok)
    return b.res;
  const ctx = c.get("api");
  if (esSandbox(c)) {
    const aprobado = !b.data.payment_token.startsWith("tok_rechazo");
    const pago = {
      pago_id: idSandbox("pay"),
      link_codigo: b.data.link_codigo,
      estado: aprobado ? "approved" : "rejected",
      monto: b.data.amount ?? 1000,
      cuotas: b.data.installments,
      site_transaction_id: b.data.site_transaction_id,
      ticket: aprobado ? "000123" : null,
      card_authorization_code: aprobado ? "TEST01" : null
    };
    await supabaseAdmin.rpc("webhook_encolar_sandbox", {
      p_legajo: ctx.legajo,
      p_evento: aprobado ? "cobro.aprobado" : "cobro.rechazado",
      p_datos: { ...pago, estado: aprobado ? "Aprobado" : "Rechazado", fecha: new Date().toISOString() }
    });
    return ok(c, pago, aprobado ? 201 : 402);
  }
  const link = await resolveLink(b.data.link_codigo);
  if (!link.ok || !link.link.comercioId || !ctx.comercioIds.includes(link.link.comercioId)) {
    return errorApi(c, 404, "LINK_NOT_FOUND", link.ok ? "El link no pertenece a tu cuenta" : link.message);
  }
  const res = await puentePagos.request("/payments", {
    method: "POST",
    headers: { "content-type": "application/json", "x-request-id": c.get("requestId") },
    body: JSON.stringify({
      linkCode: b.data.link_codigo,
      paymentToken: b.data.payment_token,
      bin: b.data.bin,
      banderaId: b.data.bandera_id,
      cardholder: b.data.cardholder,
      installments: b.data.installments,
      amount: b.data.amount,
      siteTransactionId: b.data.site_transaction_id
    })
  });
  const json = await res.json().catch(() => ({}));
  const { debug: _debug, detalle: _detalle, stack: _stack, ...publico } = json;
  return c.json({ ...publico, sandbox: false, request_id: c.get("requestId") }, res.status);
});
var transferSchema2 = z5.object({
  subcuenta_id: z5.string().uuid(),
  cbu_cvu: z5.string().regex(/^\d{22}$/, "cbu_cvu debe tener 22 dígitos"),
  monto: z5.number().positive().max(1e9).refine((n) => Math.round(n * 100) === n * 100, "máximo 2 decimales"),
  concepto: z5.string().max(100).optional()
});
var digitos = (v) => (v ?? "").replace(/\D/g, "");
v1Routes.post("/transfers/outbound", async (c) => {
  const idemKey = c.req.header("idempotency-key")?.trim() ?? "";
  if (!/^[A-Za-z0-9_.:-]{8,64}$/.test(idemKey)) {
    return errorApi(c, 400, "IDEMPOTENCY_KEY_REQUIRED", "Mandá el header Idempotency-Key (8 a 64 caracteres) para poder reintentar sin duplicar la transferencia");
  }
  const b = leerBody(c, transferSchema2);
  if (!b.ok)
    return b.res;
  if (esSandbox(c)) {
    return ok(c, {
      ok: true,
      id_txn: `EXT-TEST${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      estado: "APROBADO",
      monto: b.data.monto,
      comision: 0,
      impuesto: 0,
      total_debitado: b.data.monto
    }, 201);
  }
  const ctx = c.get("api");
  const { data: sub, error: eSub } = await supabaseAdmin.from("subaccounts").select("id, cbu, cliente_legajo").eq("id", b.data.subcuenta_id).maybeSingle();
  if (eSub)
    return errorRpc(c, eSub);
  if (!sub || sub.cliente_legajo !== ctx.legajo) {
    return errorApi(c, 404, "SUBACCOUNT_NOT_FOUND", "La subcuenta no existe o no es de tu cuenta");
  }
  const { data: cli } = await supabaseAdmin.from("clientes").select("cuit, cuit_cuil").eq("legajo", ctx.legajo).maybeSingle();
  const cbuOrigen = digitos(sub.cbu);
  const cuitOrigen = digitos(cli?.cuit) || digitos(cli?.cuit_cuil);
  if (!cbuOrigen || !cuitOrigen) {
    return errorApi(c, 409, "ACCOUNT_NOT_READY", "La subcuenta o el cliente no tienen CBU/CUIT cargado");
  }
  let titular;
  try {
    const info = await getBdcAccountInfo(b.data.cbu_cvu);
    const owner = info.data?.owners?.[0];
    titular = {
      cuit: digitos(owner?.id),
      nombre: owner?.displayName ?? null,
      banco: info.data?.entityRouting?.name ?? null
    };
  } catch {
    return errorApi(c, 502, "BANK_UNAVAILABLE", "No se pudo validar la cuenta destino con el banco. Reintentá con la misma Idempotency-Key.");
  }
  if (!titular.cuit)
    return errorApi(c, 422, "INVALID_DESTINATION", "La cuenta destino no existe o no tiene titular");
  const originId = `API${sha256Hex(`${ctx.apiKeyId}:${idemKey}`).slice(0, 19)}`;
  const { data: res, error: eRes } = await supabaseAdmin.rpc("reservar_transferencia_servicio", {
    p_subcuenta_origen: sub.id,
    p_origin_id: originId,
    p_destinatario_cbu: b.data.cbu_cvu,
    p_monto: b.data.monto,
    p_destinatario_cuit: titular.cuit,
    p_destinatario_nombre: titular.nombre,
    p_destinatario_banco: titular.banco
  });
  if (eRes)
    return errorRpc(c, eRes);
  const reserva = res;
  if (reserva.ok === false) {
    return errorApi(c, 422, "TRANSFER_REJECTED", reserva.motivo ?? "La transferencia fue rechazada", { id_txn: originId });
  }
  if (reserva.ya_registrada && Number(reserva.monto) !== b.data.monto) {
    return errorApi(c, 409, "IDEMPOTENCY_CONFLICT", "Esa Idempotency-Key ya se usó para otra transferencia", {
      id_txn: originId
    });
  }
  const resumen = {
    id_txn: originId,
    monto: Number(reserva.monto ?? b.data.monto),
    comision: Number(reserva.comision ?? 0),
    impuesto: Number(reserva.impuesto ?? 0) + Number(reserva.tax_amount ?? 0),
    total_debitado: Number(reserva.total ?? b.data.monto)
  };
  if (reserva.ledger_status === "posted")
    return ok(c, { ...resumen, estado: "APROBADO" }, 200);
  if (reserva.ledger_status === "reversed") {
    return errorApi(c, 422, "TRANSFER_REJECTED", "La transferencia fue rechazada por el banco", { id_txn: originId });
  }
  const envio = await sendReservedTransfer({
    originId,
    from: { address: cbuOrigen, owner: { personId: cuitOrigen } },
    to: { address: b.data.cbu_cvu, owner: { personId: titular.cuit } },
    body: { amount: b.data.monto, description: b.data.concepto?.trim() || "Transferencia MoliPay" }
  }, { retry: Boolean(reserva.ya_registrada) });
  if (envio.outcome === "rejected") {
    return errorApi(c, 422, "TRANSFER_REJECTED", envio.message, { id_txn: originId });
  }
  if (envio.outcome === "pending") {
    return ok(c, { ...resumen, estado: "PENDIENTE", mensaje: envio.message }, 202);
  }
  return ok(c, { ...resumen, estado: "APROBADO", estado_banco: envio.bdcStatus || null }, 201);
});
v1Routes.get("/chargebacks", async (c) => {
  if (esSandbox(c)) {
    return ok(c, [{
      id: idSandbox("cb"),
      importe: 4000,
      estado: "Abierto",
      estado_recupero: "Retención programada",
      marca: "Visa",
      motivo: "Desconocimiento de compra",
      site_transaction_id: "TEST-1000",
      fecha_venta: new Date(Date.now() - 86400000 * 3).toISOString(),
      fecha_limite: null,
      pendiente_recuperar: 0,
      created_at: new Date().toISOString()
    }]);
  }
  if (c.get("api").comercioIds.length === 0)
    return ok(c, []);
  const { data, error } = await supabaseAdmin.from("v_contracargos_recupero").select("id, importe, estado, estado_recupero, marca_tarjeta, motivo_payway, site_transaction_id, fecha_transaccion, fecha_limite, pendiente_recuperar, created_at").in("comercio_id", c.get("api").comercioIds).eq("es_simulacion", false).order("created_at", { ascending: false }).limit(100);
  if (error)
    return errorRpc(c, error);
  return ok(c, (data ?? []).map((x) => ({
    id: x.id,
    importe: Number(x.importe),
    estado: x.estado,
    estado_recupero: x.estado_recupero,
    marca: x.marca_tarjeta,
    motivo: x.motivo_payway,
    site_transaction_id: x.site_transaction_id,
    fecha_venta: x.fecha_transaccion,
    fecha_limite: x.fecha_limite,
    pendiente_recuperar: Number(x.pendiente_recuperar ?? 0),
    created_at: x.created_at
  })));
});
v1Routes.post("/chargebacks/:id", async (c) => {
  const id = c.req.param("id");
  const b = leerBody(c, z5.object({ evidencia: z5.string().trim().min(10).max(5000) }));
  if (!b.ok)
    return b.res;
  if (esSandbox(c))
    return ok(c, { id, estado: "Abierto", evidencia_recibida: true });
  if (!UUID.test(id))
    return errorApi(c, 400, "INVALID_REQUEST", "id debe ser un UUID");
  const { data, error } = await supabaseAdmin.rpc("api_v1_contracargo_evidencia", {
    p_legajo: c.get("api").legajo,
    p_id: id,
    p_texto: b.data.evidencia
  });
  if (error)
    return errorRpc(c, error);
  return ok(c, data);
});

// src/routes/developers.ts
import { Hono as Hono6 } from "hono";
import { z as z6 } from "zod";

// src/lib/url-segura.ts
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
function ipv4Privada(ip) {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255))
    return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || a === 100 && b >= 64 && b <= 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168 || a === 192 && b === 0 || a === 198 && (b === 18 || b === 19) || a >= 224;
}
function gruposIpv6(ip) {
  let s = ip.toLowerCase().split("%")[0];
  const v4 = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const o = v4[2].split(".").map(Number);
    if (o.some((n) => n > 255))
      return null;
    s = `${v4[1]}${(o[0] << 8 | o[1]).toString(16)}:${(o[2] << 8 | o[3]).toString(16)}`;
  }
  const mitades = s.split("::");
  if (mitades.length > 2)
    return null;
  const parse = (t) => t ? t.split(":") : [];
  const izq = parse(mitades[0]);
  const der = mitades.length === 2 ? parse(mitades[1]) : [];
  const faltan = 8 - izq.length - der.length;
  if (mitades.length === 2 ? faltan < 1 : faltan !== 0)
    return null;
  const todos = [...izq, ...Array(mitades.length === 2 ? faltan : 0).fill("0"), ...der];
  const grupos = todos.map((g) => /^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN);
  return grupos.length === 8 && grupos.every((g) => !Number.isNaN(g)) ? grupos : null;
}
function ipPrivada(ip) {
  const v = isIP(ip);
  if (v === 4)
    return ipv4Privada(ip);
  if (v === 6) {
    const g = gruposIpv6(ip);
    if (!g)
      return true;
    const aV4 = (hi, lo) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
    if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0 || g[5] === 65535)) {
      return ipv4Privada(aV4(g[6], g[7]));
    }
    if (g[0] === 100 && g[1] === 65435 && g.slice(2, 6).every((x) => x === 0)) {
      return ipv4Privada(aV4(g[6], g[7]));
    }
    if (g[0] === 8194)
      return ipv4Privada(aV4(g[1], g[2]));
    return (g[0] & 65024) === 64512 || (g[0] & 65472) === 65152 || (g[0] & 65472) === 65216 || (g[0] & 65280) === 65280;
  }
  return true;
}
async function motivoUrlNoPermitida(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return "URL inválida";
  }
  if (url.protocol !== "https:")
    return "La URL debe usar HTTPS";
  if (url.username || url.password)
    return "La URL no puede incluir usuario o contraseña";
  if (raw.length > 500)
    return "La URL supera los 500 caracteres";
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return "La URL apunta a una red interna";
  }
  let direcciones;
  try {
    direcciones = isIP(host) ? [host] : (await lookup(host, { all: true })).map((d) => d.address);
  } catch {
    return "No se pudo resolver el dominio de la URL";
  }
  if (direcciones.length === 0 || direcciones.some(ipPrivada))
    return "La URL apunta a una red interna o privada";
  return null;
}

// src/lib/webhook-dispatcher.ts
async function informar(id, status, body, error, latencia) {
  const { error: e } = await supabaseAdmin.rpc("webhook_resultado", {
    p_id: id,
    p_status: status,
    p_body: body,
    p_error: error,
    p_latencia_ms: latencia
  });
  if (e)
    console.error(`[webhooks] no se pudo registrar el resultado de ${id}: ${e.message}`);
}
async function enviar(w) {
  const t0 = Date.now();
  if (!w.activo)
    return informar(w.id, null, null, "Webhook desactivado por el comercio", 0);
  const motivo = await motivoUrlNoPermitida(w.url);
  if (motivo)
    return informar(w.id, null, null, motivo, 0);
  let secreto;
  try {
    secreto = descifrarSecreto(w.secret_cifrado);
  } catch (e) {
    return informar(w.id, null, null, "No se pudo leer el secreto del webhook", 0);
  }
  const body = JSON.stringify(w.payload);
  const ts = String(Math.floor(Date.now() / 1000));
  try {
    const res = await fetch(w.url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
      headers: {
        "content-type": "application/json",
        "user-agent": "MoliPay-Webhooks/1.0",
        "x-molipay-event": w.evento,
        "x-molipay-delivery": w.id,
        "x-molipay-timestamp": ts,
        "x-molipay-signature": `t=${ts},v1=${hmacHex(secreto, `${ts}.${body}`)}`
      },
      body
    });
    const texto = (await res.text().catch(() => "")).slice(0, 2000);
    await informar(w.id, res.status, texto, res.ok ? null : `HTTP ${res.status}`, Date.now() - t0);
  } catch (e) {
    const msg = e instanceof Error ? e.name === "TimeoutError" ? "Sin respuesta en 5 segundos" : e.message : String(e);
    await informar(w.id, null, null, msg, Date.now() - t0);
  }
}
async function procesarWebhooks(limite = 20) {
  const { data, error } = await supabaseAdmin.rpc("webhook_tomar", { p_limite: limite });
  if (error)
    throw new Error(`webhook_tomar: ${error.message}`);
  const entregas = data ?? [];
  await Promise.allSettled(entregas.map(enviar));
  return { procesados: entregas.length };
}
var corriendo = false;
function startWebhookWorker() {
  const ms = env.WEBHOOK_WORKER_MS;
  if (!ms || ms <= 0 || !env.API_SECRETS_KEY)
    return;
  const g = globalThis;
  if (g.__moliWebhookWorker)
    clearInterval(g.__moliWebhookWorker);
  const correr = async () => {
    if (corriendo)
      return;
    corriendo = true;
    try {
      await procesarWebhooks(20);
    } catch (e) {
      console.error(`[webhooks] ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      corriendo = false;
    }
  };
  g.__moliWebhookWorker = setInterval(() => void correr(), ms);
}

// src/routes/developers.ts
var developerRoutes = new Hono6;
var ambienteSchema = z6.enum(["Homologacion", "Produccion"]);
var EVENTOS = [
  "cobro.aprobado",
  "cobro.rechazado",
  "transferencia.acreditada",
  "lote.acreditado",
  "contracargo.notificado",
  "contracargo.resuelto"
];
function fallo(c, http, mensaje) {
  return c.json({ ok: false, message: mensaje, requestId: c.get("requestId") }, http);
}
async function usuarioDe(c) {
  const auth = c.req.header("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token)
    return null;
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user)
    return null;
  return data.user.id;
}
developerRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  if (!cifradoDisponible())
    return fallo(c, 503, "La API para desarrolladores no está configurada (API_SECRETS_KEY)");
  await next();
});
developerRoutes.post("/keys", async (c) => {
  const userId = await usuarioDe(c);
  if (!userId)
    return fallo(c, 401, "Sesión inválida o vencida");
  const body = z6.object({ ambiente: ambienteSchema }).safeParse(await c.req.json().catch(() => null));
  if (!body.success)
    return fallo(c, 400, "ambiente debe ser Homologacion o Produccion");
  const { apiKey, secret } = generarLlave(body.data.ambiente);
  const { data, error } = await supabaseAdmin.rpc("api_dev_registrar_llave", {
    p_user_id: userId,
    p_ambiente: body.data.ambiente,
    p_api_key: apiKey,
    p_secret_cifrado: cifrarSecreto(secret),
    p_ultimos4: ultimos4(secret),
    p_secret_hash: sha256Hex(secret)
  });
  if (error)
    return fallo(c, error.code === "42501" ? 403 : 409, error.message);
  return c.json({
    ok: true,
    ambiente: body.data.ambiente,
    api_key: apiKey,
    secret_key: secret,
    estado: data.estado
  });
});
developerRoutes.post("/webhooks", async (c) => {
  const userId = await usuarioDe(c);
  if (!userId)
    return fallo(c, 401, "Sesión inválida o vencida");
  const body = z6.object({
    ambiente: ambienteSchema,
    url: z6.string().min(10).max(500),
    eventos: z6.array(z6.enum(EVENTOS)).min(1),
    activo: z6.boolean().optional(),
    rotar_secreto: z6.boolean().optional()
  }).safeParse(await c.req.json().catch(() => null));
  if (!body.success)
    return fallo(c, 400, "Datos del webhook inválidos");
  const motivo = await motivoUrlNoPermitida(body.data.url);
  if (motivo)
    return fallo(c, 400, motivo);
  const registrar = (secreto) => supabaseAdmin.rpc("api_dev_registrar_webhook", {
    p_user_id: userId,
    p_ambiente: body.data.ambiente,
    p_url: body.data.url,
    p_eventos: [...new Set(body.data.eventos)],
    p_activo: body.data.activo ?? true,
    p_secret_cifrado: secreto ? cifrarSecreto(secreto) : null,
    p_ultimos4: secreto ? ultimos4(secreto) : null
  });
  let secreto = body.data.rotar_secreto ? generarSecretoWebhook() : null;
  let r = await registrar(secreto);
  if (r.error && /Falta el secreto/.test(r.error.message)) {
    secreto = generarSecretoWebhook();
    r = await registrar(secreto);
  }
  if (r.error)
    return fallo(c, r.error.code === "42501" ? 403 : 409, r.error.message);
  return c.json({ ok: true, ...r.data, ...secreto ? { webhook_secret: secreto } : {} });
});
developerRoutes.post("/webhooks/test", async (c) => {
  const userId = await usuarioDe(c);
  if (!userId)
    return fallo(c, 401, "Sesión inválida o vencida");
  const body = z6.object({ ambiente: ambienteSchema }).safeParse(await c.req.json().catch(() => null));
  if (!body.success)
    return fallo(c, 400, "ambiente inválido");
  const { data: id, error } = await supabaseAdmin.rpc("api_dev_webhook_prueba", {
    p_user_id: userId,
    p_ambiente: body.data.ambiente
  });
  if (error)
    return fallo(c, 409, error.message);
  try {
    await procesarWebhooks(10);
  } catch (e) {
    console.error(`[webhooks] prueba: ${e instanceof Error ? e.message : String(e)}`);
  }
  const { data: entrega } = await supabaseAdmin.from("webhook_logs").select("id, estado, respuesta_http_status, ultimo_error, latencia_ms").eq("id", id).maybeSingle();
  return c.json({ ok: true, entrega });
});
var webhookCronRoutes = new Hono6;
webhookCronRoutes.post("/run", async (c) => {
  const secreto = env.CRON_SECRET;
  if (isProduction && !secreto)
    return c.json({ ok: false, message: "Falta configurar CRON_SECRET" }, 503);
  if (secreto && !secretosIguales(c.req.header("x-cron-secret"), secreto))
    return c.json({ ok: false, message: "No autorizado" }, 401);
  try {
    return c.json({ ok: true, ...await procesarWebhooks(50) });
  } catch (e) {
    return c.json({ ok: false, message: e instanceof Error ? e.message : String(e) }, 500);
  }
});

// src/routes/payway-refunds.ts
import { Hono as Hono7 } from "hono";
import { z as z7 } from "zod";

// src/lib/payway-polling.ts
async function pollPaywayPayments(limit = 50) {
  const { data, error } = await supabaseAdmin.rpc("payway_polling_candidatos", {
    p_dias: env.PAYWAY_POLL_DAYS,
    p_limite: limit
  });
  if (error)
    throw new Error(`payway_polling_candidatos: ${error.message}`);
  const rows = data ?? [];
  const pagos = [...new Map(rows.map((r) => [r.pago_id, r])).values()];
  let cambios = 0;
  let errores = 0;
  for (const p of pagos) {
    try {
      const pago = await getPayment(p.payway_payment_id);
      if (!pago)
        continue;
      const { data: res, error: e } = await supabaseAdmin.rpc("payway_polling_registrar", {
        p_pago_id: p.pago_id,
        p_status: pago.status ?? null,
        p_status_detail: pago.status_detail ?? null,
        p_payload: { status: pago.status ?? null, status_detail: pago.status_detail ?? null, amount: pago.amount ?? null },
        p_devuelto: null
      });
      if (e)
        throw new Error(e.message);
      if (res?.resultado !== "sin_cambios")
        cambios += 1;
    } catch (err) {
      errores += 1;
      console.error(`[payway-polling] pago=${p.pago_id} ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { consultados: pagos.length, cambios, errores };
}
function startPaywayPollingWorker() {
  const ms = env.PAYWAY_POLL_MS;
  if (!ms || ms <= 0)
    return;
  const g = globalThis;
  if (g.__moliPaywayPolling)
    clearInterval(g.__moliPaywayPolling);
  const correr = async () => {
    try {
      await pollPaywayPayments();
    } catch (e) {
      console.error(`[payway-polling] ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  g.__moliPaywayPolling = setInterval(() => void correr(), ms);
}

// src/routes/payway-refunds.ts
var paywayRefundRoutes = new Hono7;
function fallo2(c, http, mensaje) {
  return c.json({ ok: false, message: mensaje, requestId: c.get("requestId") }, http);
}
async function usuarioDe2(c) {
  const auth = c.req.header("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token)
    return null;
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user)
    return null;
  return data.user.id;
}
paywayRefundRoutes.post("/", async (c) => {
  c.header("Cache-Control", "no-store");
  const userId = await usuarioDe2(c);
  if (!userId)
    return fallo2(c, 401, "Sesión inválida o vencida");
  const body = z7.object({ devolucionId: z7.string().uuid() }).safeParse(await c.req.json().catch(() => null));
  if (!body.success)
    return fallo2(c, 400, "Falta devolucionId");
  const { data: tomada, error: eTomar } = await supabaseAdmin.rpc("devolucion_tomar", {
    p_devolucion_id: body.data.devolucionId,
    p_usuario: userId
  });
  if (eTomar)
    return fallo2(c, 409, eTomar.message);
  const d = tomada;
  const r = await refundPayment(d.payway_payment_id, d.total ? undefined : Number(d.monto), {
    requestId: c.get("requestId")
  });
  const estado = r.outcome === "approved" ? "aprobada" : r.outcome === "rejected" ? "rechazada" : "incierta";
  const { data: res, error: eRes } = await supabaseAdmin.rpc("devolucion_resultado", {
    p_devolucion_id: body.data.devolucionId,
    p_estado: estado,
    p_refund_id: r.outcome === "approved" ? r.refundId ?? null : null,
    p_payway_status: r.outcome === "uncertain" ? null : r.status ?? null,
    p_respuesta: r.outcome === "uncertain" ? null : r.body,
    p_error: r.outcome === "approved" ? null : r.message ?? null
  });
  if (eRes) {
    console.error(`[refunds] request=${c.get("requestId")} devolucion_resultado: ${eRes.message}`);
    return fallo2(c, 500, "Payway respondió pero no se pudo guardar el resultado. Se reintenta solo.");
  }
  return c.json({
    ok: estado !== "rechazada",
    estado,
    message: estado === "aprobada" ? "Devolución aprobada por Payway" : estado === "rechazada" ? (r.outcome === "rejected" ? r.message : undefined) ?? "Payway rechazó la devolución" : "Payway no respondió: se confirma sola consultando el pago",
    resultado: res,
    detalle: {
      paywayPaymentId: d.payway_payment_id,
      monto: Number(d.monto),
      total: d.total,
      refundId: r.outcome === "approved" ? r.refundId ?? null : null,
      paywayStatus: r.outcome === "uncertain" ? null : r.status ?? null,
      motivo: r.outcome === "approved" ? null : r.message ?? null,
      requestId: c.get("requestId") ?? null
    }
  });
});
var paywayCronRoutes = new Hono7;
paywayCronRoutes.post("/poll", async (c) => {
  const secreto = env.CRON_SECRET;
  if (isProduction && !secreto)
    return c.json({ ok: false, message: "Falta configurar CRON_SECRET" }, 503);
  if (secreto && !secretosIguales(c.req.header("x-cron-secret"), secreto))
    return c.json({ ok: false, message: "No autorizado" }, 401);
  try {
    return c.json({ ok: true, ...await pollPaywayPayments(50) });
  } catch (e) {
    return c.json({ ok: false, message: e instanceof Error ? e.message : String(e) }, 500);
  }
});

// src/molipay-app.ts
var avisosConfig = auditarEntorno(env, paywaySimulateEnabled);
for (const aviso of avisosConfig)
  console.warn(`[config] ${aviso}`);
if (env.STRICT_CONFIG && avisosConfig.length > 0) {
  throw new Error(`Configuracion de produccion a corregir (STRICT_CONFIG=true): ${avisosConfig.join(" | ")}`);
}
var app = new Hono8;
app.use("*", secureHeaders);
app.use("*", requestId);
app.use("/api/*", cors);
app.get("/health", rateLimitStrict, (c) => c.json({
  ok: true,
  env: env.NODE_ENV,
  payway: env.PAYWAY_BASE_URL
}));
app.use("/api/payway/payments", rateLimitPayments);
app.route("/api/payway/refunds", paywayRefundRoutes);
app.route("/api/payway", paywayRoutes);
app.route("/api/bdc", bdcRoutes);
app.route("/api/webhooks", webhookRoutes);
app.use("/v1/*", apiAuth);
app.route("/v1", v1Routes);
app.route("/api/developers", developerRoutes);
app.route("/api/cron/webhooks", webhookCronRoutes);
app.route("/api/cron/payway", paywayCronRoutes);
startScheduledTransfersWorker();
startCriticalAlertsWorker();
startWebhookWorker();
startPaywayPollingWorker();
app.notFound((c) => c.json({ ok: false, message: "Not found" }, 404));
app.onError((err, c) => {
  console.error(`[error] request=${c.get("requestId")} ${err.message}`);
  return c.json({
    ok: false,
    message: "Error interno. Si ya se realizo un cobro, lo vamos a revertir.",
    ...isProduction ? {} : { detalle: err.message, stack: err.stack?.split(`
`).slice(0, 4).join(`
`) }
  }, 500);
});
var molipay_app_default = app;
export {
  app,
  molipay_app_default as default
};
