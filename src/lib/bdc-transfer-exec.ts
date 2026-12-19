/**
 * Sends an already reserved transfer to BDC and settles the ledger.
 *
 * Only the backend calls `confirmar_transferencia_bdc` / `cancelar_transferencia_bdc`
 * (service_role). The browser used to drive both, which let a client send money
 * and then release the reservation instead of posting it.
 *
 * Funds are released ONLY when the bank definitively does not have the transfer.
 * When the bank state is unknown (timeout, 5xx, lookup failure) the reservation
 * stays `reserved` and `reconcileReservedTransfers` resolves it later.
 */
import { supabaseAdmin } from "../supabase";
import { BdcApiError, createBdcTransfer, getBdcTransfer, type BdcTransferInput } from "./bdc-client";

export type BdcPresence = "exists" | "absent" | "unknown";

/** Whether BDC has the transfer. A failed lookup is `unknown`, never `absent`. */
export async function bdcTransferPresence(originId: string): Promise<BdcPresence> {
  try {
    const r = await getBdcTransfer(originId);
    return r?.data ? "exists" : "absent";
  } catch (e) {
    if (e instanceof BdcApiError && e.httpStatus === 404) return "absent";
    return "unknown";
  }
}

/** The bank answered that it did not create the transfer (validation or business rejection). */
function isDefinitiveRejection(e: unknown): boolean {
  if (!(e instanceof BdcApiError)) return false;
  if (e.statusCode === -1) return true;
  const http = e.httpStatus ?? 0;
  return http >= 400 && http < 500 && ![408, 409, 425, 429].includes(http);
}

export type SendOutcome =
  | { outcome: "posted"; bdcStatus: string; message?: string; ledgerError?: string }
  | { outcome: "pending"; message: string }
  | { outcome: "rejected"; message: string };

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabaseAdmin.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function cancelReserved(originId: string, reason: string): Promise<void> {
  await rpc("cancelar_transferencia_bdc", { p_origin_id: originId, p_motivo: reason });
}

export async function confirmReserved(originId: string, bdcStatus: string | null): Promise<void> {
  await rpc("confirmar_transferencia_bdc", { p_origin_id: originId, p_estado_bdc: bdcStatus });
}

async function bdcStatusOf(originId: string): Promise<string> {
  try {
    const r = await getBdcTransfer(originId);
    return String((r?.data as { estado?: string } | undefined)?.estado ?? "");
  } catch {
    return "";
  }
}

/**
 * Reserved -> BDC -> posted. `retry` = the reservation already existed, so the
 * bank may already have it: it is looked up before sending again.
 */
export async function sendReservedTransfer(
  input: BdcTransferInput,
  opts: { retry?: boolean } = {},
): Promise<SendOutcome> {
  const { originId } = input;
  let message: string | undefined;
  let sent = false;

  if (opts.retry) {
    const presence = await bdcTransferPresence(originId);
    if (presence === "unknown") {
      return { outcome: "pending", message: "No se pudo consultar el estado en el banco; se reintenta solo." };
    }
    sent = presence === "exists";
  }

  if (!sent) {
    try {
      const r = await createBdcTransfer(input);
      message = (r as { message?: string } | undefined)?.message;
    } catch (e) {
      if (isDefinitiveRejection(e)) {
        await cancelReserved(originId, errorText(e));
        return { outcome: "rejected", message: errorText(e) };
      }
      const presence = await bdcTransferPresence(originId);
      if (presence === "absent") {
        await cancelReserved(originId, errorText(e));
        return { outcome: "rejected", message: errorText(e) };
      }
      if (presence === "unknown") {
        console.error(`[bdc] ${originId} estado desconocido tras error de envio: ${errorText(e)}`);
        return {
          outcome: "pending",
          message: "El banco no confirmó la transferencia. Los fondos quedan retenidos hasta verificarla.",
        };
      }
    }
  }

  const bdcStatus = await bdcStatusOf(originId);
  try {
    await confirmReserved(originId, bdcStatus || null);
    return { outcome: "posted", bdcStatus, message };
  } catch (e) {
    // The money already left: never release it. The reconciler posts it later.
    console.error(`[bdc] ${originId} enviada pero sin contabilizar: ${errorText(e)}`);
    return { outcome: "posted", bdcStatus, message, ledgerError: errorText(e) };
  }
}

export type ReconcileResult = { checked: number; posted: number; released: number; unknown: number; errors: string[] };

/** Reservations older than this are looked up in BDC and settled. */
const RECONCILE_AFTER_MS = 10 * 60 * 1000;

/**
 * Settles transfers stuck in `reserved` (tab closed, network cut, bank timeout):
 * posts them if BDC has them, releases them if BDC definitively does not.
 */
export async function reconcileReservedTransfers(): Promise<ReconcileResult> {
  const cutoff = new Date(Date.now() - RECONCILE_AFTER_MS).toISOString();
  const { data, error } = await supabaseAdmin
    .from("transactions")
    .select("id_txn")
    .eq("tipo", "transferencia")
    .eq("ledger_status", "reserved")
    .lt("created_at", cutoff)
    .order("created_at", { ascending: true })
    .limit(100);
  if (error) throw new Error(`No se pudieron leer las reservas: ${error.message}`);

  const result: ReconcileResult = { checked: 0, posted: 0, released: 0, unknown: 0, errors: [] };
  for (const row of (data ?? []) as { id_txn: string }[]) {
    result.checked += 1;
    try {
      const presence = await bdcTransferPresence(row.id_txn);
      if (presence === "exists") {
        await confirmReserved(row.id_txn, (await bdcStatusOf(row.id_txn)) || null);
        result.posted += 1;
      } else if (presence === "absent") {
        await cancelReserved(row.id_txn, "Conciliacion: el banco no registra la transferencia");
        result.released += 1;
      } else {
        result.unknown += 1;
      }
    } catch (e) {
      result.errors.push(`${row.id_txn}: ${errorText(e)}`);
    }
  }
  return result;
}
