import { describe, expect, it } from "vitest";
import { receiptDe } from "@/features/transfers/transfers.rules";
import type { TransferSuccess } from "@/features/transfers/transfers.types";

const exito = {
  txid: "MOLI0001",
  monto: 2500.5,
  concepto: "Alquiler",
  comision: 12.5,
  impuesto: 2.63,
  estado: "COMPLETED",
  fecha: "2026-12-01T10:00:00.000Z",
  origenCbu: "0000003100000000000001",
  destino: "0000003100000000000009",
} as unknown as TransferSuccess;

describe("receiptDe", () => {
  it("no genera comprobante si no hay transferencia enviada", () => {
    expect(receiptDe(null, null, "Empresa", "30123456781")).toBeNull();
    expect(
      receiptDe({ ...exito, monto: undefined } as never, null, "Empresa", "30123456781"),
    ).toBeNull();
  });

  it("arma el comprobante con los datos del envío y del destinatario validado", () => {
    const r = receiptDe(
      exito,
      {
        nombre: "Ana",
        cuit: "20111111112",
        cbu: "0000003100000000000009",
        banco: "BDC",
        alias: "ana.cvu",
      } as never,
      "Mi Empresa",
      "30123456781",
    )!;
    expect(r).toMatchObject({
      monto: 2500.5,
      txid: "MOLI0001",
      estado: "COMPLETED",
      desde: { nombre: "Mi Empresa", cuit: "30123456781", cbu: "0000003100000000000001" },
      hacia: { nombre: "Ana", cuit: "20111111112", banco: "BDC", alias: "ana.cvu" },
    });
  });

  it("usa el destino del envío cuando no hay titular validado", () => {
    const r = receiptDe(exito, null, "Mi Empresa", "30123456781")!;
    expect(r.hacia).toMatchObject({ nombre: "", cuit: "", cbu: "0000003100000000000009" });
  });
});
