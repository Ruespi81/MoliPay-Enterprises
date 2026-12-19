/**
 * Automatic execution of scheduled transfers: the worker runs every
 * `SCHEDULED_WORKER_MS` and executes the ones that are due (Argentina time, UTC-3).
 *
 * Double-send protection: `originId` is derived from the scheduled row id (a retry
 * reuses the same TXID, which is idempotent) and the row is marked `ejecutada` only
 * if it was still `programada`.
 *
 * Money: the ledger RPCs do all the accounting (commission + IVA included):
 *   reservar_transferencia_servicio -> send to BDC -> confirmar_transferencia_bdc,
 * or cancelar_transferencia_bdc if the bank never got it. The balance is reserved
 * before sending, so it can never go negative.
 */
import { env } from "../env";
import { supabaseAdmin } from "../supabase";
import { getBdcAccountInfo } from "./bdc-client";
import { reconcileReservedTransfers, sendReservedTransfer } from "./bdc-transfer-exec";

/** Argentina = UTC-3 (no DST since 2009). */
const ART_OFFSET_MS = 3 * 60 * 60 * 1000;

export function argentinaNow(now: Date = new Date()): { fecha: string; hora: string } {
  const iso = new Date(now.getTime() - ART_OFFSET_MS).toISOString();
  return { fecha: iso.slice(0, 10), hora: iso.slice(11, 19) };
}

const soloDigitos = (v?: string | null) => (v ?? "").replace(/\D/g, "");

/**
 * A scheduled transfer is due when its Argentine date/time is not in the future.
 *
 * Extracted (and exported) so the rule can be unit tested: it decides WHETHER a
 * transfer is sent, so a bug here would move money at the wrong time.
 */
export function isScheduledDue(
  row: { fecha_envio?: string | null; hora_envio?: string | null },
  now: { fecha: string; hora: string },
): boolean {
  const f = String(row.fecha_envio ?? "").slice(0, 10);
  const h = String(row.hora_envio ?? "").slice(0, 8);
  if (!f) return false;
  if (f < now.fecha) return true; // left pending from an earlier day
  if (f > now.fecha) return false;
  return h <= now.hora;
}

type ScheduledRow = {
  id: string;
  cliente_legajo: string;
  subcuenta_origen: string | null;
  destinatario_identifier: string | null;
  destinatario_cbu: string | null;
  destinatario_cuit: string | null;
  monto: number | null;
  concepto: string | null;
  fecha_envio: string | null;
  hora_envio: string | null;
  estado: string;
};

export type WorkerRunResult = {
  checked: number;
  due: number;
  executed: number;
  errors: string[];
};

/** Runs every scheduled transfer that is due. */
export async function runDueScheduledTransfers(): Promise<WorkerRunResult> {
  const { fecha, hora } = argentinaNow();

  const { data, error } = await supabaseAdmin
    .from("transferencias_programadas")
    .select(
      "id, cliente_legajo, subcuenta_origen, destinatario_identifier, destinatario_cbu, destinatario_cuit, monto, concepto, fecha_envio, hora_envio, estado",
    )
    .eq("estado", "programada");

  if (error) throw new Error(`No se pudieron leer las programadas: ${error.message}`);

  const filas = (data ?? []) as ScheduledRow[];
  const due = filas.filter((p) => isScheduledDue(p, { fecha, hora }));

  const resultado: WorkerRunResult = {
    checked: filas.length,
    due: due.length,
    executed: 0,
    errors: [],
  };

  for (const p of due) {
    try {
      await ejecutarUna(p);
      resultado.executed += 1;
    } catch (e) {
      const msg = `${p.id}: ${e instanceof Error ? e.message : String(e)}`;
      resultado.errors.push(msg);
      console.error(`[programadas] no se pudo ejecutar ${msg}`);
    }
  }

  return resultado;
}

async function ejecutarUna(p: ScheduledRow): Promise<void> {
  if (!p.subcuenta_origen) throw new Error("no tiene subcuenta de origin");
  const amount = Number(p.monto);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("invalid amount");

  // The identifier can be a CBU/CVU (22 digits) or an alias.
  const identifier = (p.destinatario_identifier ?? "").trim();
  const destination = soloDigitos(p.destinatario_cbu) || identifier;
  if (!destination) throw new Error("no tiene destinatario");

  // Origin account: client (CUIT) + subaccount (CBU/CVU).
  const { data: cli, error: eCli } = await supabaseAdmin
    .from("clientes")
    .select("cuit, cuit_cuil")
    .eq("legajo", p.cliente_legajo)
    .maybeSingle();
  if (eCli) throw new Error(eCli.message);

  const cuitOrigen = soloDigitos(cli?.cuit) || soloDigitos(cli?.cuit_cuil);
  if (!cuitOrigen) throw new Error("el cliente no tiene CUIT cargado");

  const { data: sub, error: eSub } = await supabaseAdmin
    .from("subaccounts")
    .select("cbu, cliente_legajo")
    .eq("id", p.subcuenta_origen)
    .maybeSingle();
  if (eSub) throw new Error(eSub.message);
  // The row's RLS only checks `cliente_legajo`: without this, a client could
  // schedule a transfer that debits another client's subaccount.
  if (!sub || sub.cliente_legajo !== p.cliente_legajo) {
    throw new Error("la subcuenta de origen no pertenece al cliente");
  }

  const cbuOrigen = soloDigitos(sub?.cbu);
  if (!cbuOrigen) throw new Error("la subcuenta de origin no tiene CBU/CVU");

  // Recipient CUIT: stored when scheduling; if missing, it is fetched from BDC.
  let cuitDestino = soloDigitos(p.destinatario_cuit);
  if (!cuitDestino) {
    const info = await getBdcAccountInfo(destination);
    cuitDestino = soloDigitos(info.data?.owners?.[0]?.id);
  }
  if (!cuitDestino) throw new Error("el destinatario no tiene CUIT validado");

  // Deterministic: a retry reuses the same TXID (idempotent).
  const originId = `PRG${p.id.replace(/-/g, "").slice(0, 19)}`;

  // 1) Reserve the funds BEFORE asking the bank (balance can never go negative).
  //    The DB computes commission + IVA and moves disponible -> retenido. A retry
  //    returns the existing reservation for the same TXID.
  const reserva = await rpc<Reserva>("reservar_transferencia_servicio", {
    p_subcuenta_origen: p.subcuenta_origen,
    p_origin_id: originId,
    p_destinatario_cbu: destination,
    p_monto: amount,
    p_destinatario_cuit: cuitDestino,
  });

  // Rechazada por bloqueo, saldo o controles: queda RECHAZADA y no se envía.
  if (reserva.ok === false) {
    throw new Error(`reserva rechazada: ${reserva.motivo ?? "sin motivo"}`);
  }
  if (reserva.ledger_status === "reversed") {
    throw new Error(`la transferencia ${originId} ya fue cancelada; reprogramarla`);
  }

  if (reserva.ledger_status !== "posted") {
    // 2) Send it and post it. Funds are released only when the bank definitively
    //    does not have it; an unknown state stays reserved for the reconciler.
    const r = await sendReservedTransfer(
      {
        originId,
        from: { address: cbuOrigen, owner: { personId: cuitOrigen } },
        to: { address: destination, owner: { personId: cuitDestino } },
        body: { amount: amount, description: p.concepto ?? "Transferencia MoliPay" },
      },
      { retry: Boolean(reserva.ya_registrada) },
    );
    if (r.outcome === "rejected") throw new Error(`rechazada por el banco: ${r.message}`);
    if (r.outcome === "pending") throw new Error(r.message);
  }

  const { error: eUpd } = await supabaseAdmin
    .from("transferencias_programadas")
    .update({ estado: "ejecutada", actualizado_at: new Date().toISOString() })
    .eq("id", p.id)
    .eq("estado", "programada");
  if (eUpd) throw new Error(eUpd.message);
}

type Reserva = {
  ok: boolean;
  ya_registrada?: boolean;
  id_txn: string;
  ledger_status?: "reserved" | "posted" | "reversed" | "unposted";
  motivo?: string;
};

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabaseAdmin.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

/**
 * Starts the worker. With `SCHEDULED_WORKER_MS=0` it does not run (tests).
 * The interval is stored in globalThis so Bun hot-reload does not leave a stale one.
 */
export function startScheduledTransfersWorker(): void {
  const ms = env.SCHEDULED_WORKER_MS;
  if (!ms || ms <= 0) return;

  const g = globalThis as { __moliProgramadasWorker?: ReturnType<typeof setInterval> };
  if (g.__moliProgramadasWorker) clearInterval(g.__moliProgramadasWorker);

  const correr = async () => {
    try {
      await runDueScheduledTransfers();
    } catch (e) {
      console.error(`[programadas] ${e instanceof Error ? e.message : String(e)}`);
    }
    // Same tick: settle transfers left `reserved` (tab closed, bank timeout).
    try {
      const r = await reconcileReservedTransfers();
      if (r.posted || r.released || r.errors.length) {
        console.info(`[conciliacion] posted=${r.posted} released=${r.released} unknown=${r.unknown}`, r.errors);
      }
    } catch (e) {
      console.error(`[conciliacion] ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  g.__moliProgramadasWorker = setInterval(() => void correr(), ms);
  void correr(); // una pasada al arrancar
}
