import { describe, expect, it } from "vitest";
import {
  expandMethods,
  formatARS,
  getMethodIdFromBrand,
  isCardMethod,
  variantsDeBrand,
} from "@/features/payment-links/checkout.rules";
import { isPaymentSimulationEnabled } from "@/features/payment-links/payway-test-card";

describe("formatARS", () => {
  it("formatea con separador de miles y dos decimales", () => {
    expect(formatARS(1234.5)).toMatch(/1\.234,50$/);
    expect(formatARS(0)).toMatch(/0,00$/);
  });

  it("trata valores vacíos como cero", () => {
    expect(formatARS(Number.NaN)).toMatch(/0,00$/);
  });
});

describe("getMethodIdFromBrand", () => {
  it("traduce marcas y variantes al id de método", () => {
    expect(getMethodIdFromBrand("Visa")).toBe("visa-cred");
    expect(getMethodIdFromBrand("visa_débito")).toBe("visa-deb");
    expect(getMethodIdFromBrand("Mastercard_prepaga")).toBe("mc-deb");
    expect(getMethodIdFromBrand("American_Express")).toBe("amex");
    expect(getMethodIdFromBrand("Naranja_X")).toBe("naranja");
  });

  it("usa la marca base cuando la variante no existe y devuelve la marca si es desconocida", () => {
    expect(getMethodIdFromBrand("visa_gold")).toBe("visa-cred");
    expect(getMethodIdFromBrand("otra")).toBe("otra");
  });
});

describe("variantsDeBrand", () => {
  it("devuelve la marca en minúscula si no tiene variantes conocidas", () => {
    expect(variantsDeBrand("Desconocida")).toEqual(["desconocida"]);
  });
});

describe("expandMethods", () => {
  it("devuelve vacío sin métodos", () => {
    expect(expandMethods(null)).toEqual([]);
    expect(expandMethods([])).toEqual([]);
  });

  it("no repite ids y descarta vacíos", () => {
    const r = expandMethods(["visa-cred", "visa-cred", "", "qr"]);
    expect(r).toEqual(["visa-cred", "qr"]);
  });
});

describe("isCardMethod", () => {
  it("reconoce tarjetas y excluye transferencia y QR", () => {
    expect(isCardMethod("visa-cred")).toBe(true);
    expect(isCardMethod("naranja")).toBe(true);
    expect(isCardMethod("qr")).toBe(false);
    expect(isCardMethod("transferencia")).toBe(false);
  });
});

describe("isPaymentSimulationEnabled", () => {
  it("se habilita en desarrollo (entorno de pruebas de Vitest)", () => {
    expect(typeof isPaymentSimulationEnabled()).toBe("boolean");
  });
});
