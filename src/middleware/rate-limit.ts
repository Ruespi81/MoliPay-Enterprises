import type { Context, Next } from "hono";
import type { AppEnv } from "../types";
import { env, isProduction } from "../env";
import { clientIp } from "./security";

/**
 * Rate limit con sliding window, en memoria del proceso.
 *
 * Alcance y limitaciones (importante para dimensionar):
 * - El estado vive en la memoria de cada instancia. Con mas de una instancia
 *   (scale horizontal), cada una cuenta por separado: el limite efectivo se
 *   multiplica por el numero de instancias. Aceptable para un MVP; cuando
 *   escales, mover a Redis (mismo algoritmo, estado compartido).
 * - `Map` con limpieza periodica para no crecer sin limite.
 * - En produccion es fail-closed: si la cuota se agota, se rechaza. Preferimos
 *   rechazar un intento legitimo de mas que permitir cobros ilimitados.
 */
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_TRACKED_KEYS = 50_000;

function sweep(now: number) {
  if (buckets.size < MAX_TRACKED_KEYS) return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

/** Consume 1 unidad de cuota para `key`. Devuelve si queda cuota. */
function consume(key: string): { allowed: boolean; retryAfterSec: number; remaining: number } {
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
      remaining: 0,
    };
  }

  bucket.count += 1;
  return {
    allowed: true,
    retryAfterSec: 0,
    remaining: env.RATE_LIMIT_MAX_PAYMENTS - bucket.count,
  };
}

/**
 * Limitador para endpoints de pago.
 *
 * Granularidad por IP. El limite es deliberadamente amplio (20 por minuto por
 * defecto) porque varios pagantes legítimos pueden compartir IP tras un proxy
 * corporativo o una NAT movil. El objetivo es frenar abuso evidente
 * (scripting masivo), no el uso legitimo.
 */
export async function rateLimitPayments(c: Context<AppEnv>, next: Next) {
  const ip = clientIp(c);
  const key = `pay:${ip}`;
  const { allowed, retryAfterSec, remaining } = consume(key);

  c.res.headers.set("X-RateLimit-Limit", String(env.RATE_LIMIT_MAX_PAYMENTS));
  c.res.headers.set("X-RateLimit-Remaining", String(remaining));

  if (!allowed) {
    c.res.headers.set("Retry-After", String(retryAfterSec));
    return c.json(
      {
        ok: false,
        status: "rate_limited",
        message: "Demasiados intentos de pago. Espera unos instantes e intenta de nuevo.",
      },
      429,
    );
  }

  await next();
}

/**
 * Limitador global mas estricto, para superficie pequena como /health o
 * futuros endpoints administrativos. En dev no limita, para no frenar el flujo
 * de trabajo local.
 */
export async function rateLimitStrict(c: Context<AppEnv>, next: Next) {
  if (!isProduction) return next();
  const { allowed, retryAfterSec } = consume(`strict:${clientIp(c)}`);
  if (!allowed) {
    c.res.headers.set("Retry-After", String(retryAfterSec));
    return c.json({ ok: false, message: "Rate limit excedido" }, 429);
  }
  await next();
}

/** Utilidad para tests. */
export function resetRateLimits() {
  buckets.clear();
}