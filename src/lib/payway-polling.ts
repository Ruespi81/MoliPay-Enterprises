import { env } from "../env";
import { supabaseAdmin } from "../supabase";
import { getPayment } from "./payway-client";

/**
 * Polling de Payway (sin webhook): consulta GET /payments/{id} de los pagos
 * recientes y le pasa el estado a la base (payway_polling_registrar), que:
 *   - confirma las devoluciones nuestras que quedaron sin respuesta,
 *   - registra y cobra las devoluciones hechas fuera de MoliPay,
 *   - da de alta un contracargo si el estado del pago lo informa.
 * La regla de negocio vive en la base; aca solo se consulta y se reporta.
 */
export async function pollPaywayPayments(limit = 50): Promise<{ consultados: number; cambios: number; errores: number }> {
  const { data, error } = await supabaseAdmin.rpc("payway_polling_candidatos", {
    p_dias: env.PAYWAY_POLL_DAYS,
    p_limite: limit,
  });
  if (error) throw new Error(`payway_polling_candidatos: ${error.message}`);

  const rows = (data ?? []) as { pago_id: string; payway_payment_id: string }[];
  // Un pago puede venir dos veces (devolucion abierta + pago reciente).
  const pagos = [...new Map(rows.map((r) => [r.pago_id, r])).values()];
  let cambios = 0;
  let errores = 0;

  for (const p of pagos) {
    try {
      const pago = await getPayment(p.payway_payment_id);
      if (!pago) continue;
      const { data: res, error: e } = await supabaseAdmin.rpc("payway_polling_registrar", {
        p_pago_id: p.pago_id,
        p_status: pago.status ?? null,
        p_status_detail: pago.status_detail ?? null,
        p_payload: { status: pago.status ?? null, status_detail: pago.status_detail ?? null, amount: pago.amount ?? null },
        p_devuelto: null,
      });
      if (e) throw new Error(e.message);
      if ((res as { resultado?: string } | null)?.resultado !== "sin_cambios") cambios += 1;
    } catch (err) {
      errores += 1;
      console.error(`[payway-polling] pago=${p.pago_id} ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { consultados: pagos.length, cambios, errores };
}

/** Worker local. Con PAYWAY_POLL_MS=0 no corre (en Vercel se usa el cron). */
export function startPaywayPollingWorker(): void {
  const ms = env.PAYWAY_POLL_MS;
  if (!ms || ms <= 0) return;

  const g = globalThis as { __moliPaywayPolling?: ReturnType<typeof setInterval> };
  if (g.__moliPaywayPolling) clearInterval(g.__moliPaywayPolling);

  const correr = async () => {
    try {
      await pollPaywayPayments();
    } catch (e) {
      console.error(`[payway-polling] ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  g.__moliPaywayPolling = setInterval(() => void correr(), ms);
}
