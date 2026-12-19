import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";

import { env, isProduction } from "../env";
import type { AppEnv } from "../types";
import { supabaseAdmin } from "../supabase";
import { resolveLink, validateAmount } from "../lib/link-resolver";
import { resolverMetodoDeCobro } from "../lib/checkout-method";
import { requestIdDe } from "../lib/http-helpers";
import { paywaySimulateRoutes } from "./payway-simulate";
import {
  confirmPayment,
  createPayment,
  findPaymentBySiteOperationId,
  refundPayment,
  isInvalidSiteTransactionId,
  PaywayError,
  PAYWAY_SITE_TXN_MAX,
  type PaywayPaymentResponse,
} from "../lib/payway-client";
import {
  isApproved,
  messageForOutcome,
  paymentMethodId,
  statusOutcome,
} from "../lib/payway-mappings";
import { cuerpoCrudoDe, sanitizePaywayResponse } from "../lib/payway-diagnostics";
import { claimAttempt, completeAttempt, failAttempt } from "../middleware/idempotency";

/**
 * POST /api/payway/payments
 *
 * Flujo de un cobro, en orden. Cada paso esta justificado en el modulo que lo
 * implementa; aca solo se orquesta.
 *
 *   1. Validar forma del request (zod). Sin esto, un body hostil llega al resto.
 *   2. Resolver el link y obtener el monto autoritativo. El monto del cliente
 *      NUNCA se usa como autoritativo; solo se acepta cuando el link admite
 *      pagos parciales, y aun asi se acota contra el saldo pendiente.
 *   3. Verificar que el metodo este habilitado para ese comercio.
 *   4. Reclamar el site_transaction_id (idempotencia). Este es el punto donde se
 *      cortan los dobles clics y los reintentos concurrentes.
 *   5. Llamar a Payway con la API Key PCI.
 *   6. Registrar el resultado con la RPC, que decide si acredita.
 *   7. Cerrar el intento.
 *
 * Lo que este endpoint deliberadamente NO hace: recibir un flag `aprobado`
 * desde el frontend, ni aceptar un `comercio_id`, ni un `monto` de confianza.
 * Eso es lo que permitia que la RPC de 0035 fuera explotable.
 */

const requestSchema = z.object({
  /** Codigo del link de pago. Es el unico identificador que acepta el cliente. */
  linkCode: z.string().min(1).max(128),

  /** Token opaco devuelto por Payway al tokenizar. Nunca es el numero de tarjeta. */
  paymentToken: z.string().min(8).max(512),

  /**
   * BIN: los 6 primeros digitos de la tarjeta, tal como los devuelve el SDK
   * oficial al tokenizar. Payway lo exige en `POST /payments` y lo valida
   * contra el `payment_method_id`, asi que no es opcional ni inventable.
   *
   * No requiere el mismo cuidado que el PAN completo: sin el resto de los
   * digitos no identifica una cuenta, y es el dato que el propio SDK publica
   * para poder cobrar.
   */
  bin: z.string().regex(/^\d{6}$/, "bin debe tener 6 digitos"),

  /**
   * ID de comercio_banderas (bandera_id / UUID).
   * Nuevo: el checkout envía este valor en vez de `method`.
   * Para backward compat, si no viene se usa `method` (metodo_key legacy).
   */
  banderaId: z.string().uuid().optional(),

  /** Metodo de MOLIPAY (legacy, usar banderaId). */
  method: z.string().min(1).max(64).optional(),

  /** Datos del titular de la tarjeta, requeridos por la pasarela. */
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

  /**
   * Cuotas. Solo 1 o valores que la pasarela acepte. Se limita arriba para que
   * un `cuotas: 999` no quede esperando un resultado imposible.
   */
  installments: z.number().int().min(1).max(24).default(1),

  /**
   * Monto a cobrar. Ignorado salvo que el link tenga pagos parciales habilitados.
   * El campo esta aqui por compatibilidad con el checkout, no como autoridad.
   */
  amount: z.number().positive().optional(),

  /**
   * Id estable del intento, generado por el checkout antes de tokenizar.
   * Debe persistir entre reintentos del mismo intento: es lo que evita el doble
   * cobro cuando el primer request se quedo sin respuesta.
   *
   * El maximo no es arbitrario: Payway acepta hasta 40 caracteres y responde
   * 400 `site_transaction_id (invalid_param)` al siguiente. Se valida aca para
   * que un id largo falle con un error atribuible a este endpoint, en vez de
   * rebotar como un rechazo de la pasarela que no dice de donde viene.
   */
  siteTransactionId: z
    .string()
    .min(8)
    .max(PAYWAY_SITE_TXN_MAX, `siteTransactionId supera los ${PAYWAY_SITE_TXN_MAX} caracteres de Payway`),
});


/**
 * Id del pago en Payway, sea `id` o `payment_id`.
 *
 * La API devuelve `id`; algunas respuestas (y los paths de error) usan
 * `payment_id`. Vive en un solo lugar porque la diferencia entre "no guarde el
 * id" y "guarde null" es justamente lo que deja un cobro sin reconciliar: sin
 * este id no hay forma de encontrar el pago despues.
 */
function paywayPaymentIdDe(resp: unknown): string | null {
  const r = (resp ?? {}) as Record<string, unknown>;
  if (r.id != null) return String(r.id);
  if (r.payment_id != null) return String(r.payment_id);
  return null;
}

/**
 * Cuerpo crudo de un error de pasarela, listo para el diagnostico.
 *
 * Se separa del `debug` porque hay dos casos distintos y no son el mismo:
 * cuando Payway contesto con JSON, el cuerpo parseado es el dato; cuando
 * contesto con HTML o texto, lo relevante es el texto. Sin `rawText`, un 502 de
 * un proxy y un 502 de Payway son el mismo error vacio.
 */

export const paywayRoutes = new Hono<AppEnv>();

// Pago simulado (entornos de demo y pruebas): vive en su propio modulo.
paywayRoutes.route("/", paywaySimulateRoutes);

paywayRoutes.post(
  "/payments",
  zValidator("json", requestSchema, (result, c) => {
    if (!result.success) {
      return c.json(
        {
          ok: false,
          status: "invalid_request",
          message: "Datos del pago incompletos o con formato invalido",
          requestId: requestIdDe(c),
          // El detalle por campo va siempre, no solo en desarrollo: son errores
          // de forma del request, no datos de la pasarela, y no dicen nada
          // sensible. Sin esto, un `siteTransactionId` de 41 caracteres
          // llegaba al backend como un rechazo de Payway sin explicar.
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
    const body = c.req.valid("json");
    const requestId = c.get("requestId");

    /**
     * Enriquece una respuesta con lo que dijo la pasarela.
     *
     * `requestId` va SIEMPRE, en todos los caminos, incluidos los de exito: es lo
     * unico que permite correlacionar lo que se ve en pantalla con el log del
     * servidor. Antes el camino de exito era el unico sin identificador, y eso
     * hacia que un cobro aprobado no se pudiera cruzar con la respuesta que lo
     * provoco sin abrir los logs.
     *
     * El detalle crudo estaba antes solo en los caminos de error, y no en los de
     * exito: al reves de como se lee un problema. Cuando el cobro sale bien y
     * algo despues no cuadra (se asienta dos veces, queda colgado, el id no
     * aparece en la conciliacion), el dato que hace falta es la respuesta de
     * Payway, y sin ella hay que ir a los logs a buscarla. Con un `site_transaction_id`
     * de un solo uso, reproducir el cobro para averiguarlo no es opcion.
     *
     * `paywayPaymentId` y `siteTransactionId` son seguros y van en todos los
     * entornos: son los dos identificadores que permiten cruzar un cobro de la
     * pasarela con nuestro registro, y sin ellos no hay reconciliacion posible.
     * `paywayResponse` solo fuera de produccion y siempre sanitizada.
     */
    const conPayway = (
      base: Record<string, unknown>,
      etapa: string,
      response: unknown,
      paywayStatus: string | undefined,
      extraDebug: Record<string, unknown> = {},
    ) => ({
      ...base,
      paywayPaymentId: paywayPaymentIdDe(response),
      siteTransactionId: body.siteTransactionId,
      ...(isProduction
        ? {}
        : {
            debug: {
              etapa,
              paywayStatus: paywayStatus ?? null,
              paywayResponse: response ? sanitizePaywayResponse(response) : null,
              ...extraDebug,
            },
          }),
    });

    /**
     * Error de un chequeo que ocurre ANTES de llamar a Payway.
     *
     * Estos caminos antes devolvian solo `message`: ni `requestId`, ni que se
     * habia pedido, ni contra que se estaba comparando. Un 409
     * `method_not_enabled` era un dead end total, porque la unica forma de
     * saber que metodos habilita el link era abrir la base a mano.
     *
     * `debug` va solo fuera de produccion. Acá no hay upstream, asi que no
     * invento campos de pasarela: va `que se comparo contra que`, mas
     * `paywayResponse: null` para que quede explicito que en este punto la
     * pasarela todavia no intervino.
     */
    const fallo = (
      httpStatus: 400 | 404 | 409 | 410 | 503,
      status: string,
      message: string,
      debug: Record<string, unknown> = {},
    ) =>
      c.json(
        {
          ok: false,
          status,
          message,
          requestId,
          paywayPaymentId: null,
          siteTransactionId: body.siteTransactionId,
          ...(isProduction
            ? {}
            : {
                debug: {
                  etapa: "validacion_previa",
                  motivo: status,
                  linkCode: body.linkCode,
                  paywayResponse: null,
                  paywayStatus: null,
                  ...debug,
                },
              }),
        },
        httpStatus,
      );

    /**
     * Respuesta de fallo de la pasarela.
     *
     * El `message` que ve el pagador es siempre generico a proposito: el detalle
     * crudo de Payway puede incluir codigos del switch y datos de la tarjeta, y
     * no corresponde que lleguen a pantalla. El detalle va en `debug`.
     */
    const upstreamFailure = (
      err: unknown,
      fallbackMessage = "No pudimos confirmar el pago. Si se realizo un cargo, lo vamos a revertir.",
    ) => {
      const paywayErr = err instanceof PaywayError ? err : null;
      const httpStatus = paywayErr ? paywayErr.httpStatus : 502;
      const rejected = paywayErr?.kind === "rejected";
      // Payway rechaza el `bin` cuando los primeros digitos de la tarjeta no son
      // de la marca del payment_method_id elegido (ej. una Visa pagando como
      // Mastercard). Es un 400 de validacion: el pago no se creo, asi que se
      // responde como error definitivo y con un mensaje que el pagador entienda.
      const binInvalido = httpStatus === 400 && (paywayErr?.rejectedParams ?? []).includes("bin");

      console.error(
        `[payway] error de pasarela en ${body.siteTransactionId} (request ${requestId}): ` +
          `${String(err)} | kind=${paywayErr?.kind ?? "no-payway"} http=${httpStatus}`,
      );

      return c.json(
        conPayway(
          {
            ok: false,
            status: binInvalido ? "card_method_mismatch" : httpStatus === 504 ? "upstream_timeout" : "payment_error",
            message: binInvalido
              ? "La tarjeta ingresada no corresponde al medio de pago elegido. Revisá que el número sea correcto o elegí el medio de pago que coincide con tu tarjeta (por ejemplo, Visa si tu tarjeta es Visa). No se realizó ningún cargo."
              : rejected
                ? messageForOutcome("rechazado")
                : fallbackMessage,
            requestId,
          },
          "crear_pago_payway",
          paywayErr?.rawBody ?? null,
          paywayErr?.paywayStatus,
          {
            kind: paywayErr?.kind ?? "no-payway",
            http: paywayErr?.httpStatus ?? null,
            upstreamMessage: paywayErr?.message ?? String(err).slice(0, 300),
            rejectedParams: paywayErr?.rejectedParams ?? [],
            ...cuerpoCrudoDe(err),
          },
        ),
        httpStatus as 502,
      );
    };

    // -- 1. Resolucion del link (monto autoritativo) ----------------------
    const resolution = await resolveLink(body.linkCode);
    if (!resolution.ok) {
      const httpStatus =
        resolution.code === "not_found" ? 404 : resolution.code === "expired" ? 410 : 409;
      // Pasa por `fallo` y no por un `c.json` propio: un link que no existe o
      // expiro es un fallo mas, y hadlo aparte era justo lo que dejaba a estos
      // casos sin `requestId` ni detalle.
      return fallo(httpStatus, resolution.code, resolution.message, {
        linkResolucion: resolution.code,
      });
    }
    const link = resolution.link;

    // -- 2. Resolución del método de pago ---------------------------------
    const metodo = await resolverMetodoDeCobro(link, { banderaId: body.banderaId, method: body.method });
    if (!metodo.ok) return fallo(metodo.httpStatus, metodo.status, metodo.message, metodo.debug);
    const { banderaId, methodKey } = metodo;

    // Obtener el payment_method_id de Payway para el método
    if (!methodKey) {
      return fallo(400, "method_not_supported", "El metodo no tiene metodo_key configurado", {
        banderaIdSolicitado: banderaId,
      });
    }
    const methodId = paymentMethodId(methodKey);
    if (methodId === undefined) {
      return fallo(400, "method_not_supported", "Ese metodo de pago no se procesa por pasarela", {
        metodoSolicitado: methodKey,
        paymentMethodIdDePayway: null,
        nota: "el metodo no tiene payment_method_id en Payway",
      });
    }

    // -- 3. Monto validado contra la base --------------------------------
    const amountCheck = validateAmount(link, body.amount);
    if (!amountCheck.ok) {
      return fallo(409, "invalid_amount", amountCheck.message, {
        montoSolicitado: body.amount,
        montoAutoritativo: link.total,
        yaCobrado: link.yaCobrado,
        pagosParciales: link.pagosParciales,
      });
    }
    const amount = amountCheck.amount;

    // -- 4. Idempotencia ---------------------------------------------------
    const claim = await claimAttempt(body.siteTransactionId, link.linkId);
    if (!claim.claimed) {
      if (claim.reason === "already_completed") {
        const previo = claim.attempt;
        // El replay es justamente el camino donde NO se vuelve a tocar Payway:
        // lo que se devuelve es lo que quedo registrado del intento anterior.
        // Por eso el `debug` no trae una respuesta de la pasarela (no existe una
        // nueva) sino el estado persistido, que es lo unico disponible y alcanza
        // para reconciliar. La `nota` lo deja explicito para que no se lea como
        // que se consulto la pasarela.
        // El replay conserva el desenlace original: repetir un intento rechazado
        // o pendiente no puede responder como si hubiera sido aprobado.
        const resultadoPrevio = statusOutcome(previo.estado);
        return c.json(
          conPayway(
            {
              ok: resultadoPrevio === "aprobado",
              status:
                resultadoPrevio === "aprobado"
                  ? "approved"
                  : resultadoPrevio === "rechazado"
                    ? "rejected"
                    : "pending",
              replayed: true,
              pagoId: previo.pago_id,
              amount,
              requestId,
              message: messageForOutcome(resultadoPrevio),
            },
            "replay_intento_previo",
            { id: previo.payway_payment_id, status: previo.payway_status },
            previo.payway_status ?? undefined,
            {
              intentoEstado: previo.estado_intento ?? null,
              nota: "replay: no se volvio a llamar a Payway, el estado es el del intento ya registrado",
            },
          ),
          resultadoPrevio === "aprobado" ? 200 : resultadoPrevio === "rechazado" ? 402 : 202,
        );
      }
      if (claim.reason === "error") {
        // No se distingue el mensaje al cliente: no se expone detalle de base.
        console.error(`[payway] fallo al reclamar intento ${body.siteTransactionId}: ${claim.message}`);
        return fallo(503, "temporal_error", "No pudimos procesar el pago. Intenta de nuevo.", {
          motivoDelReclamo: claim.reason,
        });
      }
      // Va por `conPayway` y no por `fallo` porque aca la pasarela SI puede haber
      // intervenido: el intento en curso ya tiene un `payway_payment_id`, y verlo
      // es lo que distingue "tu click sigue vivo" de "hay un cobro esperando que
      // alguien lo cierre". Con `paywayPaymentId: null` fijo, un 409 asi parecia
      // siempre el primer caso.
      return c.json(
        conPayway(
          {
            ok: false,
            status: "in_progress",
            message: "Ese pago ya se esta procesando. Espera unos segundos.",
            requestId,
          },
          "idempotencia",
          {
            id: claim.attempt.payway_payment_id,
            status: claim.attempt.payway_status,
          },
          claim.attempt.payway_status ?? undefined,
          {
            intentoEstado: claim.attempt.estado_intento ?? null,
            intentoPagoId: claim.attempt.pago_id ?? null,
            nota: "intento en curso: no se vuelve a llamar a Payway para no duplicar el cobro",
          },
        ),
        409,
      );
    }

    // A partir de aqui el intento esta reclamado: si algo falla, se marca como
    // fallido y se libera el id para un reintento limpio.

    // -- 5. Llamada a la pasarela -----------------------------------------
    let paywayResponse: PaywayPaymentResponse;
    let finalResponse: PaywayPaymentResponse;
    let paywayStatus: string | undefined;
    try {
      paywayResponse = await createPayment(
        {
          site_transaction_id: body.siteTransactionId,
          token: body.paymentToken,
          payment_method_id: methodId,
          // Obligatorio en Payway. Payway valida que coincida con la marca del
          // token, asi que no se puede deducir ni mandar un valor fijo.
          bin: body.bin,
          // Payway opera en la unidad minima.
          amount: Math.round(amount * 100),
          currency: "ARS",
          installments: body.installments,
          description: `Link ${link.referencia ?? link.linkId} - ${link.comercioNombre}`,
          // Obligatorios en Payway aunque el cobro sea simple: sin ninguno de
          // los dos responde 400 param_required.
          payment_type: "single",
          sub_payments: [],
          // Solo el email. La identificacion del titular ya viajo en la
          // tokenizacion (`card_holder_identification`); mandarla tambien aca
          // hace que Payway la parsee como enum numerico y devuelva 500.
          customer: { email: body.cardholder.email },
        },
        { requestId },
      );
      finalResponse = paywayResponse;
      paywayStatus = finalResponse.status ?? "unknown";
    } catch (err) {
      // El cobro pudo haberse procesado y perderse la respuesta. Intentar
      // reconciliación por siteOperationId para recuperar el resultado real.
      let reconciled: Awaited<ReturnType<typeof findPaymentBySiteOperationId>> = null;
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
            const confirmed = await confirmPayment(
              finalResponse.id ?? finalResponse.payment_id ?? "",
              Math.round(amount * 100),
              { requestId },
            );
            finalResponse = confirmed;
            paywayStatus = finalResponse.status ?? paywayStatus;
          } catch (confirmErr) {
            await failAttempt(
              body.siteTransactionId,
              confirmErr instanceof PaywayError ? confirmErr.message : "error confirmando pre_approved",
            );
            return upstreamFailure(confirmErr, "No pudimos confirmar el pago. Intenta nuevamente.");
          }
        }
      } else {
        /**
         * Payway rechazo el `site_transaction_id` por formato (en la practica,
         * por longitud: el limite verificado es 40 caracteres).
         *
         * Esto es un defecto NUESTRO de integracion, no un problema del
         * pagador: el id lo genera el checkout. Decirle "recargue la pagina"
         * seria mentir, porque el reintento regenera el id con el mismo defecto
         * y vuelve a fallar igual. Por eso se responde con el mensaje generico
         * y el log queda marcado como error interno.
         *
         * Lo que SI sabemos: no se cobro nada. Un id que Payway rechazo en
         * validacion no llego a crear un pago, y la reconciliacion de arriba no
         * encontro ninguno con este id.
         *
         * `PAYWAY_SITE_TXN_MAX` en el schema de zod deberia hacer este caso
         * imposible; si aparece, el generador de ids del checkout se rompio.
         */
        if (isInvalidSiteTransactionId(err)) {
          await failAttempt(
            body.siteTransactionId,
            `site_transaction_id con formato invalido (len=${body.siteTransactionId.length}, max=${PAYWAY_SITE_TXN_MAX})`,
          );
          console.error(
            `[payway] DEFECTO INTERNO: site_transaction_id de ${body.siteTransactionId.length} caracteres rechazado por Payway ` +
              `(max ${PAYWAY_SITE_TXN_MAX}). request ${requestId}`,
          );
          return c.json(
            conPayway(
              {
                ok: false,
                status: "payment_error",
                message:
                  "No pudimos procesar el pago. Intenta de nuevo en unos instantes.",
                requestId,
              },
              "crear_pago_payway",
              err instanceof PaywayError ? err.rawBody : null,
              err instanceof PaywayError ? err.paywayStatus : undefined,
              {
                kind: "invalid_site_transaction_id",
                len: body.siteTransactionId.length,
                max: PAYWAY_SITE_TXN_MAX,
                upstreamMessage:
                  err instanceof PaywayError ? err.message : String(err).slice(0, 300),
                ...cuerpoCrudoDe(err),
              },
            ),
            502 as never,
          );
        }

        await failAttempt(
          body.siteTransactionId,
          err instanceof PaywayError ? err.message : "error inesperado",
        );

        return upstreamFailure(err);
      }
    }

    // -- 6. Manejo pre_approved -------------------------------------------
    if (finalResponse && (paywayStatus || "").trim().toLowerCase() === "pre_approved") {
      try {
        const confirmed = await confirmPayment(
          finalResponse.id ?? finalResponse.payment_id ?? "",
          Math.round(amount * 100),
          { requestId },
        );
        finalResponse = confirmed;
        paywayStatus = finalResponse.status ?? paywayStatus;
      } catch (err) {
        await failAttempt(
          body.siteTransactionId,
          err instanceof PaywayError ? err.message : "error confirmando pre_approved",
        );
        const httpStatus = err instanceof PaywayError ? err.httpStatus : 502;
        return c.json(
          conPayway(
            {
              ok: false,
              status: httpStatus === 504 ? "upstream_timeout" : "payment_error",
              message: "No pudimos confirmar el pago. Intenta nuevamente.",
              /**
               * `pre_approved` esta EN MEDIO de una operacion: Payway autorizo y
               * todavia no se cobro. Por eso se devuelven los dos estados, el que
               * se creo (`pre_approved`) y el de la confirmacion que fallo.
               */
              paywayStatus,
              requestId,
            },
            "confirmar_pre_approved",
            err instanceof PaywayError ? err.rawBody : null,
            paywayStatus,
            {
              kind: err instanceof PaywayError ? err.kind : "no-payway",
              upstreamMessage: err instanceof PaywayError ? err.message : String(err).slice(0, 300),
              rejectedParams: err instanceof PaywayError ? err.rejectedParams : [],
              ...cuerpoCrudoDe(err),
              /** Como estaba el pago antes de la confirmacion fallida. */
              paywayResponseAntesDeConfirmar: sanitizePaywayResponse(finalResponse),
            },
          ),
          httpStatus as 502,
        );
      }
    }

    const outcome = statusOutcome(paywayStatus);

    // El cliente_id sale del legajo del link. No se acepta del request.
    const { data: cliente, error: clienteError } = await supabaseAdmin
      .from("clientes")
      .select("id")
      .eq("legajo", link.clienteLegajo)
      .maybeSingle();

    if (clienteError || !cliente) {
      await failAttempt(body.siteTransactionId, "cliente no encontrado");
      console.error(
        `[payway] cliente ${link.clienteLegajo} no encontrado al persistir ${body.siteTransactionId}`,
      );
      return c.json(
        conPayway(
          {
            ok: false,
            status: "temporal_error",
            message: "No pudimos registrar el pago. Contacta a soporte.",
            requestId,
          },
          "persistir_pago",
          finalResponse,
          paywayStatus,
          {
            clienteLegajo: link.clienteLegajo,
            clienteId: cliente?.id ?? null,
            payway_payment_id: paywayPaymentIdDe(finalResponse),
            error: clienteError?.message ?? "cliente no encontrado por legajo",
          },
        ),
        503,
      );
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
      /**
       * `status_detail` primero, `status_code` como respaldo.
       *
       * Antes estaba escrito como `detail ?? (code != null) ? code : null`, que
       * por precedencia de `??` sobre `?:` evalua como
       * `(detail ?? (code != null)) ? code : null`: siempre devolvia el
       * `status_code` o null, y el texto del estado de la pasarela -- que es
       * justo lo que explica un rechazo -- nunca se guardaba.
       */
      p_payway_status_detail:
        (typeof finalResponse.status_detail === "string" && finalResponse.status_detail
          ? finalResponse.status_detail.slice(0, 500)
          : null) ?? (finalResponse.status_code != null ? String(finalResponse.status_code) : null),
    });

    if (rpcError && outcome === "aprobado" && /LINK_SOBRECOBRADO/.test(rpcError.message)) {
      // Otro cobro concurrente ya completo el link: la base lo detecta al
      // registrar (con el link bloqueado) y este cargo se revierte entero.
      const paywayPaymentId = paywayPaymentIdDe(finalResponse);
      const devolucion = paywayPaymentId
        ? await refundPayment(paywayPaymentId, undefined, { requestId })
        : ({ outcome: "uncertain", message: "sin id de pago" } as const);
      await completeAttempt(body.siteTransactionId, {
        payway_payment_id: paywayPaymentId,
        payway_status: paywayStatus,
        estado_intento: "failed",
        motivo: `sobrecobro: devolucion ${devolucion.outcome}`,
      });
      console.error(
        `[payway] sobrecobro evitado en ${body.siteTransactionId}: devolucion ${devolucion.outcome} (request ${requestId})`,
      );
      return c.json(
        conPayway(
          {
            ok: false,
            status: "link_already_paid",
            message:
              devolucion.outcome === "approved"
                ? "Este link ya fue abonado por otro pago. Revertimos tu cargo y lo vas a ver reflejado en tu tarjeta."
                : "Este link ya fue abonado por otro pago. Estamos revirtiendo tu cargo.",
            requestId,
          },
          "registrar_pago_payway",
          finalResponse,
          paywayStatus,
          { devolucion: devolucion.outcome },
        ),
        409,
      );
    }

    if (rpcError) {
        // El cobro ocurrio pero no se pudo registrar. Se deja el intento con el
      // payway_payment_id para reconciliar. NO se manda `pago_id`: no existe, y
      // la columna es uuid, asi que mandarlo vacio haria fallar el update.
      const paywayPaymentId = paywayPaymentIdDe(finalResponse);

      await completeAttempt(body.siteTransactionId, {
        payway_payment_id: paywayPaymentId,
        payway_status: paywayStatus,
        estado_intento: "failed",
        motivo: `rpc: ${rpcError.message}`,
      });
      console.error(`[payway] RPC fallo tras cobro en ${body.siteTransactionId}: ${rpcError.message}`);
      return c.json(
        conPayway(
          {
            ok: false,
            status: "pending_reconciliation",
            message: "El pago fue recibido y estamos confirmando el registro. Te avisaremos.",
            /**
             * El estado real de la pasarela, y no un "algo fallo" generico.
             *
             * Este camino es el peor de todos: la plata SI salio, y lo unico que
             * falta es el asiento. Sin `paywayStatus` no hay forma de distinguir
             * "Payway aprobo y no pudimos asentar" de "Payway rechazo", que son
             * problemas opuestos y con acciones opuestas.
             */
            paywayStatus,
            requestId,
          },
          "registrar_pago_payway",
          finalResponse,
          paywayStatus,
          {
            payway_payment_id: paywayPaymentId,
            rpcError: rpcError.message,
            rpcCode: rpcError.code ?? null,
            rpcDetails: rpcError.details ?? null,
            rpcHint: rpcError.hint ?? null,
          },
        ),
        202 as never,
      );
    }

    const pagoId = (rpcResult as { pago_id?: string } | null)?.pago_id ?? null;

    // -- 7. Cierre del intento --------------------------------------------
    await completeAttempt(body.siteTransactionId, {
      pago_id: pagoId,
      payway_payment_id: paywayPaymentIdDe(finalResponse),
      payway_status: paywayStatus,
      estado_intento: "completed",
    });

    // La respuesta lleva SIEMPRE `requestId`, `paywayPaymentId` y
    // `siteTransactionId`, tambien en exito. Antes el camino de exito era el
    // unico sin ningun identificador, y eso hacia que un cobro aprobado no
    // se pudiera cruzar con la respuesta que lo provoco sin abrir los logs.
    //
    // Lo que NO se expone en exito es el resto de la respuesta de Payway: aca si
    // va en `debug` y solo fuera de produccion, porque el pagador no necesita
    // saber como respondio la pasarela y ese cuerpo puede traer datos de la
    // tarjeta.
    if (outcome === "aprobado") {
      return c.json(
        conPayway(
          {
            ok: true,
            status: "approved",
            message: messageForOutcome("aprobado"),
            amount,
            pagoId,
            requestId,
          },
          "crear_pago_payway",
          finalResponse,
          paywayStatus,
          {
            /** El asiento existe: la RPC devolvio un pago_id. */
            pagoRegistrado: pagoId !== null,
          },
        ),
        200,
      );
    }

    return c.json(
      conPayway(
        {
          ok: false,
          status: outcome === "rechazado" ? "rejected" : "pending",
          message: messageForOutcome(outcome),
          amount,
          pagoId,
          requestId,
        },
        "crear_pago_payway",
        finalResponse,
        paywayStatus,
        {
          /**
           * Un rechazo que si se asento queda persistido igual: el pago existe
           * con estado Rechazado y no acredita, pero ocupa el lugar en el link.
           * Por eso `pagoRegistrado` importa tambien aca.
           */
          pagoRegistrado: pagoId !== null,
        },
      ),
      outcome === "rechazado" ? 402 : 202,
    );
  },
);

/** GET /api/payway/config — configuracion publica para el checkout. */
paywayRoutes.get("/config", (c) => {
  return c.json({
    // Solo datos publicos: la API Key publica viaja al navegador a proposito
    // para tokenizar con el SDK. La PCI nunca sale del backend.
    apiKey: env.PAYWAY_API_KEY_PUBLIC ?? null,
    siteId: env.PAYWAY_SITE_ID,

    // El SDK oficial corre contra el host del MISMO entorno que las claves.
    // Mezclar hosts es la causa del 401 APIM-401: las claves de un entorno no
    // valen en el otro. Por eso el script y la base de API salen de aca y no
    // de una constante en el frontend.
    sdkUrl: env.PAYWAY_SDK_URL ?? null,
    sdkApiUrl: env.PAYWAY_BASE_URL,
  });
});