/**
 * PAY-IN: endpoint PUBLICO que llama Banco de Comercio (no un usuario) para
 * avisarnos que entro plata a un CBU/CVU nuestro.
 *
 * Pasos:
 *   1) valida la frase secreta (que sea el banco);
 *   2) normaliza la notificacion (parseo en `lib/webhook-bdc.ts`, con tests);
 *   3) acredita (registra el deposito + suma el saldo) en `lib/pay-in.ts`.
 */
import { Hono } from "hono";
import { env, isProduction } from "../env";
import type { AppEnv } from "../types";
import { normalizarNotificacion } from "../lib/webhook-bdc";
import { acreditarNotificacion } from "../lib/pay-in";
import { secretosIguales } from "../lib/api-crypto";

export const webhookRoutes = new Hono<AppEnv>();

webhookRoutes.post("/bdc", async (c) => {
  // 1) Frase secreta compartida con el banco.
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

  let body: unknown;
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

/**
 * Traduce el resultado de la acreditacion a HTTP. Siempre se responde 200 cuando
 * la notificacion se proceso (aunque no se haya podido atribuir): si devolvieramos
 * error, el banco reintentaria para siempre. Los errores reales (base caida) si van
 * como 500 para que reintente.
 */
export function responderAcreditacion(
  c: { json: (body: unknown, status?: number) => Response },
  r: Awaited<ReturnType<typeof acreditarNotificacion>>,
): Response {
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
        descripcion: r.descripcion,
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
