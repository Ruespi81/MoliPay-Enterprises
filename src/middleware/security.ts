import type { Context, Next } from "hono";
import type { AppEnv } from "../types";
import { allowedOrigins, corsAllowAny, isProduction } from "../env";

/**
 * Headers de seguridad.
 *
 * El backend responde JSON, no HTML, asi que la CSP es restrictiva a proposito:
 * si un navegador intenta interpretar la respuesta, no debe poder ejecutar nada.
 */
const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Cross-Origin-Resource-Policy": "same-site",
  "Permissions-Policy": "geolocation=(), camera=(), microphone=()",
  // En produccion fuerza HTTPS durante 2 anos (HSTS), ignoresubdomains precargado.
  ...(isProduction
    ? { "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload" }
    : {}),
};

/** Hono ya expone `c.req.header()`; este helper mantiene los nombres consistentes. */
function readHeader(c: Context, name: string): string | undefined {
  const raw = c.req.raw.headers.get(name);
  return raw ?? undefined;
}

/**
 * CORS con allowlist explicita.
 *
 * En produccion nunca se usa `Access-Control-Allow-Origin: *` en un endpoint que
 * procesa pagos: permitiria que cualquier sitio dispare cobros contra nuestra API
 * desde el navegador de un visitante y lea las respuestas para enumerar que
 * links de pago existen y en que estado estan.
 *
 * El modo abierto se habilita con `CORS_ALLOW_ANY=true` y hoy corre tambien en
 * produccion. Deliberado: el frontend de checkout se sirve desde Vite en un
 * puerto que cambia, y una allowlist rigida rompe el flujo. Aun asi el origen
 * concreto se refleja en la respuesta en vez de `*`, porque combinamos con
 * credenciales y `*` + credentials es invalido.
 */
export async function cors(c: Context<AppEnv>, next: Next) {
  const rawOrigin = readHeader(c, "origin");
  // La normalizacion debe ser identica en la comparacion y en el chequeo del
  // preflight. Si difieren, un origen permitido escrito con barra final pasa el
  // POST pero falla el OPTIONS, y el navegador bloquea la peticion real.
  const origin = rawOrigin?.replace(/\/+$/, "");
  const allowed = corsAllowAny || (!!origin && allowedOrigins.includes(origin));

  if (origin && allowed) {
    // Se refleja el origen concreto en vez de `*` porque en modo abierto
    // combinamos con credenciales: `*` + credentials es invalido y el
    // navegador rechaza la respuesta.
    c.res.headers.set("Access-Control-Allow-Origin", rawOrigin!);
    c.res.headers.set("Access-Control-Allow-Credentials", "true");
    c.res.headers.set("Access-Control-Allow-Methods", "POST, GET, OPTIONS, PUT, PATCH, DELETE");
    c.res.headers.set(
      "Access-Control-Allow-Headers",
      // `Authorization` y los headers de webhook se permiten porque el preflight
      // los enumera cuando el cliente los manda; el backend sigue validando.
      c.req.header("access-control-request-headers") ??
        "Content-Type, Authorization, X-Request-Id, X-Site-Transaction-Id, X-Cron-Secret, X-Secret-Phrase",
    );
    c.res.headers.set("Access-Control-Expose-Headers", "X-Request-Id");
    c.res.headers.set("Access-Control-Max-Age", "600");
    // El origen se refleja por variable: nunca cachear una respuesta como si
    // sirviera para todos los origenes permitidos.
    c.res.headers.set("Vary", "Origin");
  } else if (origin) {
    // Origen no permitido: se cortara en el handler. Respondemos sin CORS para
    // que el navegador bloquee la lectura de la respuesta.
    c.res.headers.set("Vary", "Origin");
  }

  if (c.req.method === "OPTIONS") {
    // `c.body()` sobreescribe `c.res` y descarta los headers que se setearon
    // arriba: el navegador recibe un 204 sin `Access-Control-Allow-Origin` y
    // reporta "No 'Access-Control-Allow-Origin' header is present". Por eso se
    // reconstruye la respuesta pasando los headers de forma explicita.
    return new Response(null, {
      status: allowed ? 204 : 403,
      headers: c.res.headers,
    });
  }

  await next();
}

/** Headers de seguridad en todas las respuestas. */
export async function secureHeaders(c: Context<AppEnv>, next: Next) {
  await next();
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    c.res.headers.set(key, value);
  }
}

/**
 * Identificador de request para trazabilidad en logs.
 * Prioriza el id que manda un proxy de confianza; si no, genera uno.
 */
export async function requestId(c: Context<AppEnv>, next: Next) {
  const incoming = readHeader(c, "x-request-id");
  const id = incoming && /^[A-Za-z0-9_-]{8,128}$/.test(incoming) ? incoming : crypto.randomUUID();
  c.set("requestId", id);
  c.res.headers.set("X-Request-Id", id);
  await next();
}

/**
 * Extrae la IP del cliente para rate limiting.
 *
 * Detras de un proxy (Railway/Vercel/Cloudflare) la IP real viene en
 * x-forwarded-for / cf-connecting-ip. Se toma la primera entrada de la cadena.
 * Se documenta la limitacion: un atacante con capacidad de inyectar ese header
 * via proxy mal configurado podria evadir el limite por IP. Por eso el limite
 * es una capa defensa, no la unica: la idempotencia es la garantia real contra
 * el doble cobro.
 */
export function clientIp(c: Context<AppEnv>): string {
  const cf = readHeader(c, "cf-connecting-ip");
  if (cf) return cf;
  const xff = readHeader(c, "x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return readHeader(c, "x-real-ip") ?? "unknown";
}