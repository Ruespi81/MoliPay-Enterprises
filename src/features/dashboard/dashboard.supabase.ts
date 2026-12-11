import { requireSupabase } from "@/infrastructure/supabase/client";
import { toAppError } from "@/infrastructure/supabase/errors";
import { moneyFromDecimal } from "@/shared/lib/money";
import { dayKey } from "./dashboard.rules";
import type { ClientSummary, DashboardOperation, DateRange } from "./dashboard.types";

/* Feature sin contrato: lo usa solo dashboard.queries.ts. */

type Num = number | string | null;

type SummaryRow = {
  por_tipo: Record<string, { monto: Num; ops: number }> | null;
  serie: Array<{ dia: string; tipo: string; monto: Num; ops: number }> | null;
  pendientes: { monto: Num; ops: number } | null;
  libro: Record<string, Num> | null;
  saldos: Array<{
    subcuenta_id: string;
    nombre: string | null;
    cbu: string | null;
    disponible: Num;
    retenido: Num;
    libro: Num;
    diferencia: Num;
  }> | null;
};

/** The period as Argentine days: the database groups by that same day. */
const rangeArgs = (range: DateRange) => ({
  p_desde: dayKey(range.start),
  p_hasta: dayKey(range.end),
});

export function toClientSummary(r: SummaryRow): ClientSummary {
  const libro = r.libro ?? {};
  return {
    byKind: Object.fromEntries(
      Object.entries(r.por_tipo ?? {}).map(([kind, t]) => [
        kind,
        { amount: moneyFromDecimal(t.monto), count: Number(t.ops) || 0 },
      ]),
    ),
    daily: (r.serie ?? []).map((p) => ({
      day: String(p.dia).slice(0, 10),
      kind: p.tipo,
      amount: moneyFromDecimal(p.monto),
      count: Number(p.ops) || 0,
    })),
    pending: {
      amount: moneyFromDecimal(r.pendientes?.monto ?? 0),
      count: Number(r.pendientes?.ops) || 0,
    },
    ledger: {
      income: moneyFromDecimal(libro.ingresos),
      expense: moneyFromDecimal(libro.egresos),
      fees: moneyFromDecimal(libro.comisiones),
      taxes: moneyFromDecimal(libro.impuestos),
      interest: moneyFromDecimal(libro.intereses),
      reversals: moneyFromDecimal(libro.reversos),
      net: moneyFromDecimal(libro.neto),
      lines: Number(libro.lineas) || 0,
    },
    balances: (r.saldos ?? []).map((s) => ({
      subaccountId: s.subcuenta_id,
      name: s.nombre ?? "",
      cbu: s.cbu,
      available: moneyFromDecimal(s.disponible),
      held: moneyFromDecimal(s.retenido),
      ledger: moneyFromDecimal(s.libro),
      difference: moneyFromDecimal(s.diferencia),
    })),
  };
}

export async function getClientSummary(
  range: DateRange,
  { signal }: { signal?: AbortSignal } = {},
): Promise<ClientSummary> {
  let query = requireSupabase().rpc("resumen_cliente", rangeArgs(range));
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query;
  if (error) throw toAppError(error, { feature: "dashboard", operation: "summary" });
  return toClientSummary((data ?? {}) as SummaryRow);
}

type OperationRow = { id_txn: string; tipo: string; monto: Num; dia: string; fecha: string };

const PAGE = 1000;

/** Every completed operation of the period (paged: PostgREST caps each response). */
export async function listClientOperations(range: DateRange): Promise<DashboardOperation[]> {
  const out: DashboardOperation[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await requireSupabase()
      .rpc("operaciones_cliente", rangeArgs(range))
      .range(from, from + PAGE - 1);
    if (error) throw toAppError(error, { feature: "dashboard", operation: "operations" });
    const rows = (data ?? []) as OperationRow[];
    for (const r of rows) {
      out.push({
        txid: r.id_txn,
        kind: r.tipo,
        amount: moneyFromDecimal(r.monto),
        day: String(r.dia).slice(0, 10),
        occurredAt: r.fecha,
      });
    }
    if (rows.length < PAGE) return out;
  }
}
