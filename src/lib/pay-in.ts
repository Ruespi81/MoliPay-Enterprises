/**
 * Acreditacion de un PAY-IN: lo que pasa cuando el banco avisa que entro plata
 * a un CBU/CVU nuestro.
 *
 * Se usa desde dos lugares, con el MISMO codigo:
 *  - el webhook publico que llama Banco de Comercio (`POST /api/webhooks/bdc`);
 *  - el simulador de demo, para poder mostrar el circuito sin depender del banco.
 *
 * Toda la acreditacion la hace la RPC `registrar_deposito_entrante` en UNA
 * transaccion SQL: registra la operacion en `transactions`, contabiliza los
 * asientos del ledger (D BANCO_BDC / C subcuenta) y suma el saldo. Es
 * idempotente por `idCoelsa` (el banco reintenta las notificaciones), asi que no
 * hay forma de dejar el deposito registrado sin saldo ni el saldo sin asiento.
 */
import { supabaseAdmin } from "../supabase";
import type { DepositNotification } from "./webhook-bdc";

export type OrigenDeposito = {
  cbu: string;
  cuit: string;
  titular: string;
};

export type AcreditacionResult =
  | { estado: "acreditado"; idCoelsa: string; legajo: string; importe: number; saldoAnterior: number; saldoNuevo: number; saldoActualizado: boolean; origen: OrigenDeposito; descripcion: string }
  | { estado: "ya_registrado"; idCoelsa: string }
  | { estado: "sin_subcuenta"; idCoelsa: string; cbu: string }
  | { estado: "sin_cliente"; idCoelsa: string }
  | { estado: "error"; idCoelsa: string; message: string };

type DepositoRpc = {
  estado: "acreditado" | "ya_registrado" | "sin_subcuenta" | "sin_cliente";
  legajo?: string;
  importe?: number;
  saldoAnterior?: number;
  saldoNuevo?: number;
  cbu?: string;
};

/** Acredita la notificacion: registra el deposito y suma el saldo de la subcuenta. */
export async function acreditarNotificacion(n: DepositNotification): Promise<AcreditacionResult> {
  const idCoelsa = n.idCoelsa;

  const { data, error } = await supabaseAdmin.rpc("registrar_deposito_entrante", {
    p_id_coelsa: idCoelsa,
    p_cbu_destino: n.cbuDestino,
    p_importe: n.importe,
    // El origen (quien transfirio) es la contraparte que muestra el historial.
    p_cbu_origen: n.cbuOrigen || null,
    p_cuit_origen: n.cuitOrigen || null,
    p_titular_origen: n.titularOrigen || null,
    p_fecha: n.fecha || null,
  });
  if (error) return { estado: "error", idCoelsa, message: error.message };

  const r = data as DepositoRpc;
  switch (r.estado) {
    case "acreditado":
      return {
        estado: "acreditado",
        idCoelsa,
        legajo: r.legajo ?? "",
        importe: Number(r.importe ?? n.importe),
        saldoAnterior: Number(r.saldoAnterior ?? 0),
        saldoNuevo: Number(r.saldoNuevo ?? 0),
        // Saldo y asiento van en la misma transaccion: si se acredito, se actualizo.
        saldoActualizado: true,
        origen: { cbu: n.cbuOrigen, cuit: n.cuitOrigen, titular: n.titularOrigen },
        descripcion: n.descripcion,
      };
    case "ya_registrado":
      return { estado: "ya_registrado", idCoelsa };
    case "sin_subcuenta":
      return { estado: "sin_subcuenta", idCoelsa, cbu: r.cbu ?? n.cbuDestino };
    case "sin_cliente":
      return { estado: "sin_cliente", idCoelsa };
    default:
      return { estado: "error", idCoelsa, message: `Respuesta inesperada de registrar_deposito_entrante: ${JSON.stringify(data)}` };
  }
}
