/**
 * Mapeos entre el dominio de MOLIPAY y el de Payway.
 *
 * Estos mapeos son el punto donde el vocabulario externo (status de Payway,
 * payment_method_id) se traduce al interno (codigo de estados_movimiento,
 * metodo_key de comercio_banderas). Se mantienen en un solo archivo para que
 * un cambio de contrato de Payway tenga un unico lugar de impacto.
 */

/**
 * Metodo de MOLIPAY (metodo_key en comercio_banderas, y el `method` que usa el
 * checkout) -> payment_method_id de Payway.
 *
 * Payway exige el medio de pago como id numerico, no como marca. La validacion
 * de que un id este efectivamente habilitado para el comercio la hace Payway:
 * si el comercio no lo tiene dado de alta, responde 403 y el backend lo
 * traduce a un mensaje util.
 *
 * Nota: la tabla se valida contra el catalogo real en sandbox. Si Payway
 * difiere en algun id, se corrige aqui y en ningun otro lado.
 */
export const PAYMENT_METHOD_IDS: Record<string, number> = {
  "visa-cred": 1,
  "visa-deb": 31,
  "mc-cred": 104,
  "mc-deb": 105,
  amex: 65,
  "cabal-cred": 103,
  "cabal-deb": 106,
  diners: 8,
  naranja: 55,
  maestro: 108,
};

/** Metodos que procesan contra una tarjeta (y por lo tanto requieren token). */
export const CARD_METHODS = new Set(Object.keys(PAYMENT_METHOD_IDS));

export function isCardMethod(methodo: string): boolean {
  return CARD_METHODS.has(methodo);
}

export function paymentMethodId(methodo: string): number | undefined {
  return PAYMENT_METHOD_IDS[methodo];
}

/**
 * Status de Payway -> codigo de estados_movimiento de MOLIPAY.
 *
 * Se mapea al CODIGO (texto) y no al id numerico: los ids son tinyint y pueden
 * diferir entre entornos, mientras que el codigo es el contrato estable. La
 * resolucion codigo -> id ocurre en SQL con fallback.
 *
 * `pending` se trata explicitamente: un pago en review no es un pago aprobado,
 * y no debe generar lote de acreditacion.
 */
export type PaywayStatusOutcome = "aprobado" | "rechazado" | "pendiente" | "desconocido";

const STATUS_OUTCOME: Record<string, PaywayStatusOutcome> = {
  approved: "aprobado",
  // Estados finales negativos. `pending_review_manual` se trata aparte.
  rejected: "rechazado",
  declined: "rechazado",
  error: "rechazado",
  cancelled: "rechazado",
  canceled: "rechazado",
  // Estados no finales positivos o en curso.
  pending: "pendiente",
  pending_review_manual: "pendiente",
  in_review: "pendiente",
  requires_action: "pendiente",
  pre_approved: "pendiente",
  processing: "pendiente",
  // Payway puede devolver estados propios; sin mapeo explicito no se inventa
  // un resultado: se resuelve por defecto a desconocido y el backend lo trata
  // como NO aprobado, que es la postura segura para dinero.
};

export function statusOutcome(status: string | null | undefined): PaywayStatusOutcome {
  if (!status) return "desconocido";
  return STATUS_OUTCOME[status.trim().toLowerCase()] ?? "desconocido";
}

/**
 * Codigo de estados_movimiento a usar para cada resultado.
 *
 * Estos codigos deben existir en la tabla estados_movimiento. `APROBADO` esta
 * confirmado (lo usa registrar_pago_link_completo). Los demas se resuelven en
 * SQL con `coalesce` hacia APROBADO/PENDIENTE para que una migracion de la
 * tabla de estados no rompa el flujo de pagos.
 */
export const OUTCOME_TO_ESTADO_CODIGO: Record<PaywayStatusOutcome, string> = {
  aprobado: "APROBADO",
  rechazado: "RECHAZADO",
  pendiente: "PENDIENTE",
  desconocido: "PENDIENTE",
};

/** Un pago solo genera movimiento y lote si el resultado es inequivocamente aprobado. */
export function isApproved(status: string | null | undefined): boolean {
  return statusOutcome(status) === "aprobado";
}

/**
 * Mensajes aptos para mostrar al pagador.
 *
 * Se traducen desde los status_detail de Payway para no filtrar al cliente
 * final los strings crudos de la pasarela, que pueden incluir detalle interno
 * (motivos de rechazo con codigos de switch, identificadores, etc).
 */
export function messageForOutcome(outcome: PaywayStatusOutcome): string {
  switch (outcome) {
    case "aprobado":
      return "Pago aprobado.";
    case "rechazado":
      return "El pago fue rechazado. Revisa los datos de la tarjeta o probá con otro medio de pago.";
    case "pendiente":
      return "El pago está en revisión. Te avisaremos cuando se resuelva.";
    default:
      return "No pudimos confirmar el pago. Si se realizó un cargo, lo vamos a revertir.";
  }
}