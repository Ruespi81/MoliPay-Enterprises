import { describe, expect, it } from "vitest";
import { moneyFromDecimal } from "@/shared/lib/money";
import { dailySeries, eachDay, summarize } from "./dashboard.rules";
import type { ClientSummary } from "./dashboard.types";

const total = (amount: string, count: number) => ({ amount: moneyFromDecimal(amount), count });
const point = (day: string, kind: string, amount: string) => ({
  day,
  kind,
  amount: moneyFromDecimal(amount),
  count: 1,
});

describe("summarize", () => {
  it("toma los totales de la base y separa lo que no es volumen", () => {
    const byKind: ClientSummary["byKind"] = {
      deposito: total("0.30", 2),
      tarjeta: total("1500.50", 1),
      retiro: total("100", 1),
      transferencia: total("50", 2),
      acreditacion_lote: total("1400", 1),
    };
    const s = summarize(byKind);
    expect(s.deposits.cents).toBe(30);
    expect(s.depositCount).toBe(2);
    expect(s.cardCollections.cents).toBe(150050);
    expect(s.withdrawals.cents).toBe(15000);
    expect(s.withdrawalCount).toBe(3);
    expect(s.qrPaymentCount).toBe(0);
    expect(s.others).toEqual([{ kind: "acreditacion_lote", amount: { cents: 140000 }, count: 1 }]);
  });
});

describe("dailySeries", () => {
  it("un punto por dia del rango, agrupado por el dia argentino de la base", () => {
    const range = { start: new Date(2026, 10, 1), end: new Date(2026, 10, 3, 23, 59) };
    const points = dailySeries(
      [
        point("2026-11-01", "deposito", "10.50"),
        point("2026-11-01", "cobro_pct", "5"),
        point("2026-11-01", "retiro", "99"),
      ],
      range,
    );
    expect(points).toHaveLength(3);
    expect(points[0]).toMatchObject({
      depositos: 10.5,
      cobrosQR: 5,
      linkPago: 0,
      retiros: 99,
      total: 15.5,
    });
  });

  it("eachDay corta en 366 dias", () => {
    expect(eachDay(new Date(2020, 0, 1), new Date(2026, 0, 1))).toHaveLength(366);
  });
});
