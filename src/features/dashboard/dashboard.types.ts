import type { Money } from "@/shared/lib/money";

export type DateRange = { start: Date; end: Date };

/** Total of one operation type (amount always positive). */
export type KindTotal = { amount: Money; count: number };

/**
 * `resumen_cliente`: KPIs, chart and ledger of the period, all computed in the
 * database with the same rule as the back-office reports (completed statuses,
 * Argentine operation date, absolute amount).
 */
export type ClientSummary = {
  /** transactions.tipo -> total. */
  byKind: Record<string, KindTotal>;
  /** One row per Argentine day (`YYYY-MM-DD`) and type. */
  daily: Array<{ day: string; kind: string; amount: Money; count: number }>;
  /** Operations still in progress: shown apart, never added to the totals. */
  pending: KindTotal;
  /** Ledger lines of the period (the same ones Movimientos lists). */
  ledger: {
    income: Money;
    expense: Money;
    fees: Money;
    taxes: Money;
    interest: Money;
    reversals: Money;
    net: Money;
    lines: number;
  };
  /** Operational balance vs ledger balance per subaccount. */
  balances: Array<{
    subaccountId: string;
    name: string;
    cbu: string | null;
    available: Money;
    held: Money;
    ledger: Money;
    difference: Money;
  }>;
};

/** Completed operation of the period (dashboard export detail). */
export type DashboardOperation = {
  txid: string;
  kind: string;
  amount: Money;
  /** Argentine operation day, `YYYY-MM-DD`. */
  day: string;
  occurredAt: string;
};

export type DashboardSummary = {
  deposits: Money;
  depositCount: number;
  withdrawals: Money;
  withdrawalCount: number;
  cardCollections: Money;
  cardCollectionCount: number;
  qrCollections: Money;
  qrCollectionCount: number;
  qrPayments: Money;
  qrPaymentCount: number;
  /** Completed operations outside the volume (lot credits, refunds, ...). */
  others: Array<{ kind: string; amount: Money; count: number }>;
};

/** Punto diario del grafico (pesos, solo para dibujar). */
export type DailyPoint = {
  date: string;
  depositos: number;
  cobrosQR: number;
  linkPago: number;
  /** Salidas del dia (retiros y transferencias enviadas). */
  retiros: number;
  total: number;
};

export type PeriodKey = "today" | "15d" | "30d" | "60d" | "90d" | "day" | "range";
