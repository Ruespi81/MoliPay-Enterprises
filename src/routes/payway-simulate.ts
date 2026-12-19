import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";

import { paywaySimulateEnabled } from "../env";
import type { AppEnv } from "../types";
import { supabaseAdmin } from "../supabase";
import { resolveLink, validateAmount } from "../lib/link-resolver";
import { resolverMetodoDeCobro } from "../lib/checkout-method";
import { PAYWAY_SITE_TXN_MAX } from "../lib/payway-client";
import { messageForOutcome } from "../lib/payway-mappings";
import { requestIdDe } from "../lib/http-helpers";
import { claimAttempt, completeAttempt, failAttempt } from "../middleware/idempotency";

export const paywaySimulateRoutes = new Hono<AppEnv>();

/**
 * POST /api/payway/simulate — pago SIMULADO.
 *
 * Camino identico a /payments menos la llamada a Payway: resuelve el link,
 * valida metodo y monto contra la base, reclama el intento y llama a la MISMA
 * RPC `registrar_pago_payway` con status `approved`, asi que el pago queda
 * registrado, se acredita el movimiento y se generan los lotes igual que un
 * cobro real. La unica diferencia visible es el `payway_payment_id`, que lleva
 * prefijo `SIM-`, y el flag `simulated` en la respuesta.
 *
 * Es un endpoint anonimo que genera ventas aprobadas sin dinero real, por eso
 * en produccion responde 404 salvo que `PAYWAY_SIMULATE_ENABLED=true` (entornos
 * de demo y pruebas end-to-end). Fuera de produccion esta habilitado por defecto.
 */
const simulateSchema = z.object({
  linkCode: z.string().min(1).max(128),
  banderaId: z.string().uuid().optional(),
  method: z.string().min(1).max(64).optional(),
  cardholder: z.object({
    name: z.string().min(2).max(120),
    email: z.string().email().max(200),
    identification: z
      .object({
        type: z.enum(["dni", "cuil", "cuit", "pass"]),
        number: z.string().min(5).max(32),
      })
      .optional(),
  }),
  installments: z.number().int().min(1).max(24).default(1),
  amount: z.number().positive().optional(),
  siteTransactionId: z.string().min(8).max(PAYWAY_SITE_TXN_MAX),
});

paywaySimulateRoutes.post(
  "/simulate",
  zValidator("json", simulateSchema, (result, c) => {
    if (!result.success) {
      return c.json(
        {
          ok: false,
          status: "invalid_request",
          message: "Datos de la simulacion invalidos",
          requestId: requestIdDe(c),
          fields: result.error.issues.map((i) => ({
            campo: i.path.join("."),
            problema: i.message,
          })),
        },
        400,
      );
    }
  }),
  async (c) => {
    if (!paywaySimulateEnabled) return c.json({ ok: false, message: "Not found" }, 404);

    const body = c.req.valid("json");
    const requestId = c.get("requestId");

    // -- 1. Resolucion del link (monto autoritativo) ----------------------
    const resolution = await resolveLink(body.linkCode);
    if (!resolution.ok) {
      const httpStatus =
        resolution.code === "not_found" ? 404 : resolution.code === "expired" ? 410 : 409;
      return c.json(
        { ok: false, status: resolution.code, message: resolution.message, requestId, simulated: true },
        httpStatus,
      );
    }
    const link = resolution.link;

    // -- 2. Metodo habilitado para el link (mismo chequeo que /payments) --
    const metodo = await resolverMetodoDeCobro(link, { banderaId: body.banderaId, method: body.method });
    if (!metodo.ok) {
      return c.json(
        { ok: false, status: metodo.status, message: metodo.message, requestId, simulated: true },
        metodo.httpStatus,
      );
    }
    const banderaId = metodo.banderaId;

    // -- 3. Monto validado contra la base --------------------------------
    const amountCheck = validateAmount(link, body.amount);
    if (!amountCheck.ok) {
      return c.json(
        { ok: false, status: "invalid_amount", message: amountCheck.message, requestId, simulated: true },
        409,
      );
    }
    const amount = amountCheck.amount;

    // -- 4. Idempotencia ---------------------------------------------------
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
          requestId,
        });
      }
      if (claim.reason === "error") {
        console.error(`[payway] simulate: fallo al reclamar intento ${body.siteTransactionId}: ${claim.message}`);
        return c.json(
          { ok: false, status: "temporal_error", message: "No pudimos procesar la simulacion. Intenta de nuevo.", requestId },
          503,
        );
      }
      return c.json(
        { ok: false, status: "in_progress", message: "Ese pago ya se esta procesando. Espera unos segundos.", requestId, simulated: true },
        409,
      );
    }

    // -- 5. Cliente por legajo del link ------------------------------------
    const { data: cliente, error: clienteError } = await supabaseAdmin
      .from("clientes")
      .select("id")
      .eq("legajo", link.clienteLegajo)
      .maybeSingle();

    if (clienteError || !cliente) {
      await failAttempt(body.siteTransactionId, "cliente no encontrado");
      console.error(`[payway] simulate: cliente ${link.clienteLegajo} no encontrado`);
      return c.json(
        { ok: false, status: "temporal_error", message: "No pudimos registrar el pago. Contacta a soporte.", requestId },
        503,
      );
    }

    // -- 6. Misma RPC que un cobro real, con status approved ---------------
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
      p_payway_status_detail: "simulacion",
    });

    if (rpcError) {
      await failAttempt(body.siteTransactionId, `rpc: ${rpcError.message}`);
      console.error(`[payway] simulate: RPC fallo en ${body.siteTransactionId}: ${rpcError.message}`);
      return c.json(
        { ok: false, status: "temporal_error", message: "No pudimos registrar la simulacion. Intenta de nuevo.", requestId },
        503,
      );
    }

    const pagoId = (rpcResult as { pago_id?: string } | null)?.pago_id ?? null;

    // -- 7. Cierre del intento --------------------------------------------
    await completeAttempt(body.siteTransactionId, {
      pago_id: pagoId,
      payway_payment_id: simId,
      payway_status: "approved",
      estado_intento: "completed",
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
      requestId,
    });
  },
);

