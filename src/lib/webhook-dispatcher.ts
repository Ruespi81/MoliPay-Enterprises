import { env } from "../env";
import { supabaseAdmin } from "../supabase";
import { descifrarSecreto, hmacHex } from "./api-crypto";
import { motivoUrlNoPermitida } from "./url-segura";

/**
 * Envio de webhooks a los comercios.
 *
 * La base arma la cola (`webhook_logs`): los eventos los encolan triggers de
 * cobros, lotes, contracargos y depositos. Aca se toma lo vencido con un
 * lease (`webhook_tomar`, varias instancias no lo duplican), se firma, se
 * envia con 5 s de timeout y se informa el resultado (`webhook_resultado`),
 * que agenda los reintentos: 1 min, 5 min, 15 min, 1 h y 24 h; despues Fallido.
 *
 * Headers que recibe el comercio:
 *   X-MoliPay-Event, X-MoliPay-Delivery (id de la entrega, para deduplicar),
 *   X-MoliPay-Timestamp y X-MoliPay-Signature = `t=<ts>,v1=<hex>` con
 *   hex = HMAC-SHA256(webhook_secret, `${ts}.${body}`).
 */

type Entrega = {
  id: string;
  evento: string;
  payload: unknown;
  intento: number;
  es_prueba: boolean;
  ambiente: string;
  url: string;
  secret_cifrado: string;
  activo: boolean;
};

async function informar(id: string, status: number | null, body: string | null, error: string | null, latencia: number) {
  const { error: e } = await supabaseAdmin.rpc("webhook_resultado", {
    p_id: id, p_status: status, p_body: body, p_error: error, p_latencia_ms: latencia,
  });
  if (e) console.error(`[webhooks] no se pudo registrar el resultado de ${id}: ${e.message}`);
}

async function enviar(w: Entrega): Promise<void> {
  const t0 = Date.now();
  if (!w.activo) return informar(w.id, null, null, "Webhook desactivado por el comercio", 0);
  const motivo = await motivoUrlNoPermitida(w.url);
  if (motivo) return informar(w.id, null, null, motivo, 0);

  let secreto: string;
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
        "x-molipay-signature": `t=${ts},v1=${hmacHex(secreto, `${ts}.${body}`)}`,
      },
      body,
    });
    const texto = (await res.text().catch(() => "")).slice(0, 2000);
    await informar(w.id, res.status, texto, res.ok ? null : `HTTP ${res.status}`, Date.now() - t0);
  } catch (e) {
    const msg = e instanceof Error ? (e.name === "TimeoutError" ? "Sin respuesta en 5 segundos" : e.message) : String(e);
    await informar(w.id, null, null, msg, Date.now() - t0);
  }
}

/** Envia las entregas vencidas. Devuelve cuantas se procesaron. */
export async function procesarWebhooks(limite = 20): Promise<{ procesados: number }> {
  const { data, error } = await supabaseAdmin.rpc("webhook_tomar", { p_limite: limite });
  if (error) throw new Error(`webhook_tomar: ${error.message}`);
  const entregas = (data ?? []) as Entrega[];
  await Promise.allSettled(entregas.map(enviar));
  return { procesados: entregas.length };
}

let corriendo = false;

/** Worker local. Con WEBHOOK_WORKER_MS=0 no corre (en Vercel se usa el cron). */
export function startWebhookWorker(): void {
  const ms = env.WEBHOOK_WORKER_MS;
  if (!ms || ms <= 0 || !env.API_SECRETS_KEY) return;
  const g = globalThis as { __moliWebhookWorker?: ReturnType<typeof setInterval> };
  if (g.__moliWebhookWorker) clearInterval(g.__moliWebhookWorker);
  const correr = async () => {
    if (corriendo) return;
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
