import { Hono, type Context } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { env, isProduction } from "../env";
import { supabaseAdmin } from "../supabase";
import { refundPayment } from "../lib/payway-client";
import { pollPaywayPayments } from "../lib/payway-polling";
import { secretosIguales } from "../lib/api-crypto";

/**
 * Devolucion al comprador por la API de Payway, pedida desde el backoffice.
 *
 * El permiso lo valida la base: el backoffice crea la devolucion con su sesion
 * (devolucion_solicitar) y aca solo se manda la que pidio ese mismo usuario
 * (devolucion_tomar la marca 'enviada' una sola vez). El resultado lo aplica
 * la base (devolucion_resultado): cobra al comercio y marca la venta.
 *
 * Identidad: `Authorization: Bearer <access_token>` de la sesion del backoffice.
 */
export const paywayRefundRoutes = new Hono<AppEnv>();

function fallo(c: Context<AppEnv>, http: number, mensaje: string) {
  return c.json({ ok: false, message: mensaje, requestId: c.get("requestId") }, http as 400);
}

async function usuarioDe(c: Context<AppEnv>): Promise<string | null> {
  const auth = c.req.header("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user.id;
}

paywayRefundRoutes.post("/", async (c) => {
  c.header("Cache-Control", "no-store");
  const userId = await usuarioDe(c);
  if (!userId) return fallo(c, 401, "Sesión inválida o vencida");
  const body = z.object({ devolucionId: z.string().uuid() }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return fallo(c, 400, "Falta devolucionId");

  const { data: tomada, error: eTomar } = await supabaseAdmin.rpc("devolucion_tomar", {
    p_devolucion_id: body.data.devolucionId,
    p_usuario: userId,
  });
  if (eTomar) return fallo(c, 409, eTomar.message);
  const d = tomada as { payway_payment_id: string; monto: number; total: boolean };

  const r = await refundPayment(d.payway_payment_id, d.total ? undefined : Number(d.monto), {
    requestId: c.get("requestId"),
  });
  const estado = r.outcome === "approved" ? "aprobada" : r.outcome === "rejected" ? "rechazada" : "incierta";
  const { data: res, error: eRes } = await supabaseAdmin.rpc("devolucion_resultado", {
    p_devolucion_id: body.data.devolucionId,
    p_estado: estado,
    p_refund_id: r.outcome === "approved" ? (r.refundId ?? null) : null,
    p_payway_status: r.outcome === "uncertain" ? null : (r.status ?? null),
    p_respuesta: r.outcome === "uncertain" ? null : (r.body as object | null),
    p_error: r.outcome === "approved" ? null : (r.message ?? null),
  });
  if (eRes) {
    // Payway ya contesto: si la base falla, el polling la vuelve a resolver.
    console.error(`[refunds] request=${c.get("requestId")} devolucion_resultado: ${eRes.message}`);
    return fallo(c, 500, "Payway respondió pero no se pudo guardar el resultado. Se reintenta solo.");
  }
  return c.json({
    ok: estado !== "rechazada",
    estado,
    message:
      estado === "aprobada"
        ? "Devolución aprobada por Payway"
        : estado === "rechazada"
          ? (r.outcome === "rejected" ? r.message : undefined) ?? "Payway rechazó la devolución"
          : "Payway no respondió: se confirma sola consultando el pago",
    resultado: res,
    // Detalle para el operador: lo que contesto Payway.
    detalle: {
      paywayPaymentId: d.payway_payment_id,
      monto: Number(d.monto),
      total: d.total,
      refundId: r.outcome === "approved" ? (r.refundId ?? null) : null,
      paywayStatus: r.outcome === "uncertain" ? null : (r.status ?? null),
      motivo: r.outcome === "approved" ? null : (r.message ?? null),
      requestId: c.get("requestId") ?? null,
    },
  });
});

/** Cron (Vercel / pg_cron): polling de pagos de Payway. Requiere x-cron-secret. */
export const paywayCronRoutes = new Hono<AppEnv>();
paywayCronRoutes.post("/poll", async (c) => {
  const secreto = env.CRON_SECRET;
  if (isProduction && !secreto) return c.json({ ok: false, message: "Falta configurar CRON_SECRET" }, 503);
  if (secreto && !secretosIguales(c.req.header("x-cron-secret"), secreto)) return c.json({ ok: false, message: "No autorizado" }, 401);
  try {
    return c.json({ ok: true, ...(await pollPaywayPayments(50)) });
  } catch (e) {
    return c.json({ ok: false, message: e instanceof Error ? e.message : String(e) }, 500);
  }
});
