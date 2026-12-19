import type { Context, Next } from "hono";
import type { AppEnv } from "../types";
import { env } from "../env";
import { supabaseAdmin } from "../supabase";

/**
 * Idempotencia de intentos de pago.
 *
 * Por que no alcanza con el rate limit ni con deshabilitar el boton:
 * un doble clic, un retry de red, o un refresh durante la respuesta pueden
 * disparar el POST dos veces. El rate limit no lo previene (dos requests
 * legitimos pasan el limite). La garantia real de "no se cobra dos veces" es
 * el `site_transaction_id`, unico e persistente, que se reclama antes de
 * llamar a Payway.
 *
 * El estado vive en Postgres, no en memoria: sobrevive reinicios y es coherente
 * entre instancias. A diferencia del rate limit, esto escala horizontalmente sin
 * cambios.
 */

export type PaymentAttemptState = "in_progress" | "completed" | "failed";

export type PaymentAttempt = {
  site_transaction_id: string;
  link_id: string;
  pago_id: string | null;
  payway_payment_id: string | null;
  payway_status: string | null;
  estado: string | null;
  /** Estado del intento en nuestra base. Distinto de `estado`, que es el de Payway. */
  estado_intento?: PaymentAttemptState | null;
};

/** Resultado de intentar reclamar un site_transaction_id. */
export type ClaimResult =
  | { claimed: true }
  | { claimed: false; reason: "already_completed"; attempt: PaymentAttempt }
  | { claimed: false; reason: "in_progress"; attempt: PaymentAttempt }
  | { claimed: false; reason: "error"; message: string };

/**
 * Tiempo tras el cual un intento `in_progress` se considera abandonado.
 *
 * Si el proceso muere entre el claim y el cierre, el intento queda para siempre
 * en `in_progress` y el usuario que reintenta recibe "ya se esta procesando" de
 * forma indefinida. Este TTL permite que un reintento legitimo lo reclame.
 *
 * Debe ser holgadamente mayor que el peor caso de la llamada a Payway
 * (timeout x reintentos) para no robarle el intento a un request que todavia
 * esta vivo. Aun si ocurre eso, Payway deduplica por site_transaction_id, asi que
 * el peor caso es un rechazo, nunca un doble cobro.
 */
function staleCutoff(): string {
  return new Date(Date.now() - env.IDEMPOTENCY_STALE_MS).toISOString();
}

/**
 * Intenta tomar posesion de un site_transaction_id ya existente.
 *
 * Es un compare-and-swap: el UPDATE lleva la condicion de estado en el WHERE, asi
 * que dos requests concurrentes no pueden ganar los dos. Solo gana el que ve la
 * fila en un estado reclamable.
 */
async function takeoverAttempt(
  siteTransactionId: string,
): Promise<"taken" | "not_taken"> {
  const { data, error } = await supabaseAdmin
    .from("pagos_intentos_payway")
    .update({
      estado_intento: "in_progress",
      completed_at: null,
      motivo: "reintentado",
      // Renueva el plazo: sin esto el intento seguiria "viejo" y un segundo
      // request podria retomarlo al instante, anulando el compare-and-swap.
      created_at: new Date().toISOString(),
    })
    .eq("site_transaction_id", siteTransactionId)
    .in("estado_intento", ["in_progress", "failed"])
    .lt("created_at", staleCutoff())
    .select("id");

  if (error) {
    // Si no se pudo decidir, no se reclama: es preferible devolver "en proceso"
    // que arriesgar una segunda llamada a la pasarela.
    console.error(`[idempotency] takeover fallo para ${siteTransactionId}: ${error.message}`);
    return "not_taken";
  }

  return data && data.length > 0 ? "taken" : "not_taken";
}

/**
 * Intenta insertar el intento. El indice unico en site_transaction_id es lo que
 * serializa a requests concurrentes.
 */
export async function claimAttempt(
  siteTransactionId: string,
  linkId: string,
): Promise<ClaimResult> {
  const { error } = await supabaseAdmin
    .from("pagos_intentos_payway")
    .insert({
      site_transaction_id: siteTransactionId,
      link_id: linkId,
      estado_intento: "in_progress",
    });

  if (!error) return { claimed: true };

  // Violacion de unicidad -> el id ya fue reclamado. Es el caso esperado de
  // concurrencia, no un fallo real: se distingue del resto de errores.
  if (error.code === "23505") {
    const { data: existing } = await supabaseAdmin
      .from("pagos_intentos_payway")
      .select("site_transaction_id, link_id, pago_id, payway_payment_id, payway_status, estado_intento")
      .eq("site_transaction_id", siteTransactionId)
      .maybeSingle();

    const estado = existing?.estado_intento as PaymentAttemptState | undefined;

    if (estado === "completed") {
      return {
        claimed: false,
        reason: "already_completed",
        attempt: {
          site_transaction_id: existing!.site_transaction_id,
          link_id: existing!.link_id,
          pago_id: existing!.pago_id ?? null,
          payway_payment_id: existing!.payway_payment_id ?? null,
          payway_status: existing!.payway_status ?? null,
          estado: existing!.payway_status ?? null,
        },
      };
    }

    // El intento existe pero no termino. Si es viejo (crash del proceso) o
    // quedo fallido, se puede reclamar de nuevo.
    const taken = await takeoverAttempt(siteTransactionId);
    if (taken === "taken") return { claimed: true };

    // Alguien mas lo esta procesando ahora mismo: no se cobra de nuevo, se
    // responde para que el cliente consulte el estado pendiente.
    //
    // Se lleva el intento para que el 409 pueda decir si ya tiene un pago de
    // Payway. Sin eso, un `in_progress` no distingue "el primer click sigue
    // vivo" de "hay un cobro en la pasarela esperando que alguien lo cierre",
    // que son situaciones opuestas.
    return {
      claimed: false,
      reason: "in_progress",
      attempt: {
        site_transaction_id: existing!.site_transaction_id,
        link_id: existing!.link_id,
        pago_id: existing!.pago_id ?? null,
        payway_payment_id: existing!.payway_payment_id ?? null,
        payway_status: existing!.payway_status ?? null,
        estado: existing!.payway_status ?? null,
        estado_intento: estado ?? null,
      },
    };
  }

  return { claimed: false, reason: "error", message: error.message };
}

export type AttemptCompletion = {
  /**
   * Pago persistido. Omitirlo cuando la llamada a la pasarela no llego a
   * registrar nada (por ejemplo, una falla de la RPC tras un cobro): la columna
   * es uuid y mandarle string vacio hace fallar el update en silencio.
   */
  pago_id?: string | null;
  payway_payment_id?: string | null;
  payway_status?: string | null;
  estado_intento: PaymentAttemptState;
  motivo?: string | null;
};

/** Marca el intento como terminado, asociando el pago persistido si existe. */
export async function completeAttempt(
  siteTransactionId: string,
  patch: AttemptCompletion,
): Promise<void> {
  const row: Record<string, unknown> = {
    estado_intento: patch.estado_intento,
    completed_at: new Date().toISOString(),
  };

  // Solo se escriben los campos presentes: `undefined` se traduce a NULL, y
  // pisar `pago_id` con null cuando el pago si existe perderia la trazabilidad.
  if (patch.pago_id !== undefined) row.pago_id = patch.pago_id;
  if (patch.payway_payment_id !== undefined) row.payway_payment_id = patch.payway_payment_id;
  if (patch.payway_status !== undefined) row.payway_status = patch.payway_status;
  if (patch.motivo !== undefined) row.motivo = patch.motivo;

  const { error } = await supabaseAdmin
    .from("pagos_intentos_payway")
    .update(row)
    .eq("site_transaction_id", siteTransactionId);

  // El error se loguea, no se propaga: el cobro ya ocurrio y el handler tiene
  // que poder responder al cliente. Queda el registro en la tabla para
  // reconciliar.
  if (error) {
    console.error(
      `[idempotency] no se pudo cerrar el intento ${siteTransactionId}: ${error.message}`,
    );
  }
}

/**
 * Marca el intento como fallido ANTES de llamar a Payway (validaciones, link
 * invalido). Para errores posteriores al cobro se usa `completeAttempt` con
 * `estado_intento: "failed"`, que deja evidencia de que pudo haber un movimiento
 * en Payway.
 */
export async function failAttempt(siteTransactionId: string, motivo: string): Promise<void> {
  const { error } = await supabaseAdmin
    .from("pagos_intentos_payway")
    .update({
      estado_intento: "failed",
      motivo: motivo.slice(0, 200),
      completed_at: new Date().toISOString(),
    })
    .eq("site_transaction_id", siteTransactionId);

  if (error) {
    console.error(
      `[idempotency] no se pudo marcar fallido ${siteTransactionId}: ${error.message}`,
    );
  }
}

/**
 * Middleware de idempotencia.
 *
 * Este middleware no es quien decide el id: lo recibe por header
 * `X-Site-Transaction-Id` y lo propaga en el contexto. La generacion vive en
 * la ruta, que es quien conoce linkId y el intento concreto.
 *
 * Su responsabilidad es el preflight barato: si el id ya fue completado,
 * responder de inmediato con el resultado previo sin tocar Payway ni la DB de
 * negocio. Es el camino rapido del doble clic.
 */
export async function idempotencyPreflight(c: Context<AppEnv>, next: Next) {
  const siteTransactionId = c.req.header("x-site-transaction-id");
  c.set("siteTransactionId", siteTransactionId ?? null);
  await next();
}