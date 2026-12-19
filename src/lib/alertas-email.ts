/**
 * Scheduler for the critical-alert emails.
 *
 * The backend does not send email: it only triggers the Edge Function
 * `alertas-criticas-email` every `ALERTAS_WORKER_MS`. The function reads the
 * critical alerts from the database, emails them (Resend) and records each
 * send. This stays here only because the project has no pg_cron; with pg_cron
 * the database can call the function directly and this worker can be disabled.
 */
import { env } from "../env";

export type AlertsRunResult = { ok: boolean; status: number; body: unknown };

export async function triggerCriticalAlerts(): Promise<AlertsRunResult> {
  const res = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/alertas-criticas-email`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-cron-secret": env.ALERTAS_CRON_SECRET },
    body: "{}",
    signal: AbortSignal.timeout(30_000),
  });
  const body = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, body };
}

/** Starts the trigger. With `ALERTAS_WORKER_MS=0` or no secret it does not run. */
export function startCriticalAlertsWorker(): void {
  const ms = env.ALERTAS_WORKER_MS;
  if (!ms || ms <= 0) return;
  if (!env.ALERTAS_CRON_SECRET) {
    console.warn("[alertas] aviso por email desactivado: falta ALERTAS_CRON_SECRET");
    return;
  }

  const g = globalThis as { __moliAlertasWorker?: ReturnType<typeof setInterval> };
  if (g.__moliAlertasWorker) clearInterval(g.__moliAlertasWorker);

  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const r = await triggerCriticalAlerts();
      const sent = (r.body as { sent?: number } | null)?.sent ?? 0;
      if (!r.ok) console.error(`[alertas] HTTP ${r.status}`, r.body);
      else if (sent) console.info(`[alertas] enviadas=${sent}`);
    } catch (e) {
      console.error(`[alertas] ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      running = false;
    }
  };

  g.__moliAlertasWorker = setInterval(() => void run(), ms);
  void run();
}
