import { type PeriodKey } from "./dashboard.types";
import { moneyFromCents, sumMoney } from "@/shared/lib/money";
import type { ClientSummary, DailyPoint, DashboardSummary, DateRange } from "./dashboard.types";

/*
 * Mapeo del resumen que calcula la base (`resumen_cliente`). Aca no se filtra
 * ni se decide que cuenta: eso lo define la base con la misma regla que los
 * reportes del backoffice. Sumas en centavos (sin floats).
 */

/** Tipos que forman el volumen operado (los mismos que `_met_tipos_volumen`). */
export const VOLUME_KINDS = [
  "deposito",
  "tarjeta",
  "cobro_pct",
  "transferencia",
  "retiro",
  "pago_pct",
];

/** Salidas de plata: retiros y transferencias enviadas. */
const isWithdrawal = (kind: string) => kind === "retiro" || kind === "transferencia";

const zero = { amount: moneyFromCents(0), count: 0 };

export function summarize(byKind: ClientSummary["byKind"]): DashboardSummary {
  const of = (kind: string) => byKind[kind] ?? zero;
  const out = [of("retiro"), of("transferencia")];
  return {
    deposits: of("deposito").amount,
    depositCount: of("deposito").count,
    withdrawals: sumMoney(out.map((t) => t.amount)),
    withdrawalCount: out.reduce((n, t) => n + t.count, 0),
    cardCollections: of("tarjeta").amount,
    cardCollectionCount: of("tarjeta").count,
    qrCollections: of("cobro_pct").amount,
    qrCollectionCount: of("cobro_pct").count,
    qrPayments: of("pago_pct").amount,
    qrPaymentCount: of("pago_pct").count,
    others: Object.entries(byKind)
      .filter(([kind]) => !VOLUME_KINDS.includes(kind))
      .map(([kind, t]) => ({ kind, amount: t.amount, count: t.count }))
      .sort((a, b) => b.amount.cents - a.amount.cents),
  };
}

/** `YYYY-MM-DD` del dia local (el portal opera en hora argentina, igual que la base). */
export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayLabel = (d: Date) =>
  `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;

/** Dias del rango (como maximo 366). */
export function eachDay(start: Date, end: Date): Date[] {
  const out: Date[] = [];
  const cursor = new Date(start);
  cursor.setHours(0, 0, 0, 0);
  const last = new Date(end);
  last.setHours(0, 0, 0, 0);
  while (cursor <= last && out.length < 366) {
    out.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

/**
 * Serie diaria del grafico: depositos, cobros QR, link de pago y retiros.
 * Sale de las mismas filas que los KPIs, asi que la suma del grafico es el KPI.
 */
export function dailySeries(daily: ClientSummary["daily"], range: DateRange): DailyPoint[] {
  const cents = new Map<
    string,
    { label: string; deposits: number; qr: number; card: number; out: number }
  >();
  for (const d of eachDay(range.start, range.end))
    cents.set(dayKey(d), { label: dayLabel(d), deposits: 0, qr: 0, card: 0, out: 0 });
  for (const p of daily) {
    const bucket = cents.get(p.day);
    if (!bucket) continue;
    if (p.kind === "deposito") bucket.deposits += p.amount.cents;
    else if (p.kind === "cobro_pct") bucket.qr += p.amount.cents;
    else if (p.kind === "tarjeta") bucket.card += p.amount.cents;
    else if (isWithdrawal(p.kind)) bucket.out += p.amount.cents;
  }
  // A pesos solo al final, para dibujar.
  const pesos = (c: number) => moneyFromCents(c).cents / 100;
  return Array.from(cents.values()).map((b) => ({
    date: b.label,
    depositos: pesos(b.deposits),
    cobrosQR: pesos(b.qr),
    linkPago: pesos(b.card),
    retiros: pesos(b.out),
    total: pesos(b.deposits + b.qr + b.card),
  }));
}

/** Etiqueta legible del tipo de operacion (export y "otras operaciones"). */
export const KIND_LABEL: Record<string, string> = {
  deposito: "Depósito",
  tarjeta: "Link de pago / tarjeta",
  cobro_pct: "Cobro con QR",
  pago_pct: "Pago con QR",
  transferencia: "Transferencia enviada",
  retiro: "Retiro",
  acreditacion_lote: "Acreditación de lote",
  liquidacion_lote: "Liquidación de lote",
  adelanto: "Adelanto",
  devolucion: "Devolución",
  contracargo: "Contracargo",
  ajuste_manual: "Ajuste de saldo",
};

export const kindLabel = (kind: string) => KIND_LABEL[kind] ?? kind;

export const QUICK: Array<{ k: PeriodKey; l: string; days: number }> = [
  { k: "today", l: "Hoy", days: 1 },
  { k: "15d", l: "15 días", days: 15 },
  { k: "30d", l: "30 días", days: 30 },
  { k: "60d", l: "60 días", days: 60 },
  { k: "90d", l: "90 días", days: 90 },
];
