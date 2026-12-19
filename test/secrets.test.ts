import { describe, expect, test } from "bun:test";

process.env.NODE_ENV = "test";
process.env.PAYWAY_BASE_URL = "https://api-sandbox.payway.com.ar/api/v2";
process.env.PAYWAY_API_KEY_PCI = "test_pci_key_0123456789";
process.env.PAYWAY_API_KEY_PUBLIC = "test_public_key";
process.env.PAYWAY_SITE_ID = "test-site";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test_service_role_key_0123456789";
process.env.CORS_ALLOWED_ORIGINS = "http://localhost:3000";

const { secretosIguales } = await import("../src/lib/api-crypto");

describe("secretosIguales", () => {
  test("acepta el mismo secreto", () => {
    expect(secretosIguales("frase-compartida", "frase-compartida")).toBe(true);
  });

  test("rechaza un secreto distinto, de otro largo o con otra capitalizacion", () => {
    expect(secretosIguales("frase-compartidX", "frase-compartida")).toBe(false);
    expect(secretosIguales("frase", "frase-compartida")).toBe(false);
    expect(secretosIguales("FRASE-COMPARTIDA", "frase-compartida")).toBe(false);
  });

  test("rechaza vacio o ausente aunque el esperado tambien este vacio", () => {
    expect(secretosIguales(undefined, "frase-compartida")).toBe(false);
    expect(secretosIguales("", "frase-compartida")).toBe(false);
    expect(secretosIguales("", "")).toBe(false);
  });
});
