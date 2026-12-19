import { describe, expect, test } from "bun:test";

// `security-events` importa `supabaseAdmin`, que lee `env`: variables falsas
// ANTES del import dinamico (no se conecta a ninguna base).
process.env.NODE_ENV = "test";
process.env.PAYWAY_BASE_URL = "https://api-sandbox.payway.com.ar/api/v2";
process.env.PAYWAY_API_KEY_PCI = "test_pci_key_0123456789";
process.env.PAYWAY_API_KEY_PUBLIC = "test_public_key";
process.env.PAYWAY_SITE_ID = "test-site";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test_service_role_key_0123456789";
process.env.CORS_ALLOWED_ORIGINS = "http://localhost:3000";

const { EventThrottle } = await import("../src/lib/security-events");

describe("EventThrottle", () => {
  test("deja pasar el primero de la ventana y suprime los repetidos", () => {
    const t = new EventThrottle(60_000);
    expect(t.take("1.1.1.1|INVALID_SECRET", 0)).toBe(0);
    expect(t.take("1.1.1.1|INVALID_SECRET", 1_000)).toBeNull();
    expect(t.take("1.1.1.1|INVALID_SECRET", 59_999)).toBeNull();
  });

  test("al abrir la ventana siguiente informa cuantos se suprimieron", () => {
    const t = new EventThrottle(60_000);
    t.take("k", 0);
    t.take("k", 10);
    t.take("k", 20);
    expect(t.take("k", 60_000)).toBe(2);
    expect(t.take("k", 60_001)).toBeNull();
  });

  test("claves distintas no se afectan", () => {
    const t = new EventThrottle(60_000);
    expect(t.take("a", 0)).toBe(0);
    expect(t.take("b", 0)).toBe(0);
  });

  test("con el tope de claves descarta las vencidas y luego las mas viejas", () => {
    const t = new EventThrottle(60_000, 2);
    t.take("a", 0);
    t.take("b", 70_000);
    // "a" esta vencida: se libera lugar para "c".
    expect(t.take("c", 70_001)).toBe(0);
    // Sin vencidas: se descarta la mas vieja ("b") y entra "d".
    expect(t.take("d", 70_002)).toBe(0);
    expect(t.take("b", 70_003)).toBe(0);
  });
});
