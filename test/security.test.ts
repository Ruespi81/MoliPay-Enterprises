import { describe, expect, test } from "bun:test";

// `link-resolver` importa `supabaseAdmin`, que a su vez lee `env`. Para poder
// probar las funciones puras sin una base real ni credenciales, se inyectan
// variables falsas ANTES del import. Bun evalua los imports en orden, asi que
// el import dinamico de abajo corre despues de este bloque.
process.env.NODE_ENV = "test";
process.env.PAYWAY_BASE_URL = "https://api-sandbox.payway.com.ar/api/v2";
process.env.PAYWAY_API_KEY_PCI = "test_pci_key_0123456789";
process.env.PAYWAY_API_KEY_PUBLIC = "test_public_key";
process.env.PAYWAY_SITE_ID = "test-site";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test_service_role_key_0123456789";
process.env.CORS_ALLOWED_ORIGINS = "http://localhost:3000";

const { validateAmount, normalizeToMethodId, sanitizeCode } = await import(
  "../src/lib/link-resolver"
);
const {
  statusOutcome,
  isApproved,
  OUTCOME_TO_ESTADO_CODIGO,
  paymentMethodId,
} = await import("../src/lib/payway-mappings");

const { createPayment, PaywayError } = await import("../src/lib/payway-client");

function link(overrides: Partial<{
  total: number;
  yaCobrado: number;
  pagosParciales: boolean;
  linkId: string;
  clienteLegajo: string;
  comercioId: string;
  comercioNombre: string;
  metodosHabilitados: string[];
  referencia: string | null;
}> = {}) {
  return {
    linkId: "link-1",
    clienteLegajo: "L001",
    comercioId: "com-1",
    comercioNombre: "Comercio Test",
    total: 1000,
    pagosParciales: false,
    referencia: "REF-1",
    metodosHabilitados: ["visa-cred"],
    yaCobrado: 0,
    ...overrides,
  };
}

describe("validateAmount — el cliente no puede decidir cuanto se cobra", () => {
  test("sin pagos parciales, ignora el monto del request y cobra el total", () => {
    const r = validateAmount(link(), 1);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.amount).toBe(1000);
  });

  test("sin pagos parciales, ignora un monto inflado por el atacante", () => {
    const r = validateAmount(link(), 0.01);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.amount).toBe(1000);
  });

  test("con pagos parciales, acepta un monto menor", () => {
    const r = validateAmount(link({ pagosParciales: true }), 400);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.amount).toBe(400);
  });

  test("con pagos parciales, rechaza un monto mayor al saldo", () => {
    const r = validateAmount(link({ pagosParciales: true }), 99999);
    expect(r.ok).toBe(false);
  });

  test("con pagos parciales, rechaza monto cero o negativo", () => {
    expect(validateAmount(link({ pagosParciales: true }), 0).ok).toBe(false);
    expect(validateAmount(link({ pagosParciales: true }), -50).ok).toBe(false);
    expect(validateAmount(link({ pagosParciales: true }), NaN).ok).toBe(false);
  });

  test("descuenta lo ya cobrado para impedir el doble cobro del mismo link", () => {
    const r = validateAmount(link({ yaCobrado: 600 }), undefined);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.amount).toBe(400);
  });

  test("bloquea el link si ya esta abonado por completo", () => {
    const r = validateAmount(link({ yaCobrado: 1000 }), undefined);
    expect(r.ok).toBe(false);
  });

  test("bloquea pagos parciales cuando el saldo ya se consumio", () => {
    const r = validateAmount(
      link({ pagosParciales: true, yaCobrado: 1000 }),
      1,
    );
    expect(r.ok).toBe(false);
  });

  test("no hay flotacion entre moneda y centavos", () => {
    // 0.1 + 0.2 clasico: sin pasar por centavos, daria 300.00000000000006.
    const r = validateAmount(
      link({ pagosParciales: true, total: 0.3, yaCobrado: 0.1 }),
      undefined,
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.amount).toBe(0.2);
  });
});

describe("sanitizeCode — un codigo no puede inyectar comodines de LIKE", () => {
  test("rechaza comodines y separadores de filtro de PostgREST", () => {
    // `%` y `_` son comodines de LIKE. `,` `.` `(` `)` son separadores de la
    // sintaxis de filtro. Todos se rechazan antes de tocar la base.
    for (const code of ["%", "%%", "a%b", "a b", "'; DROP TABLE--", "", "   "]) {
      expect(sanitizeCode(code)).toBeNull();
    }
  });

  test("acepta un codigo legitimo con guion bajo", () => {
    // El guion bajo aparece en codigos reales, asi que no se puede vetar. Lo que
    // lo hace seguro es que se escapa antes de armar el LIKE.
    expect(sanitizeCode("ABC_123")).toBe("ABC_123");
  });

  test("rechaza longitud absurda", () => {
    expect(sanitizeCode("A".repeat(129))).toBeNull();
  });

  test("un codigo con comillas no rompe la consulta", async () => {
    // Pasa por el early-return de sanitizeCode: no hay query que ejecutar.
    const { resolveLink } = await import("../src/lib/link-resolver");
    const r = await resolveLink("'; DROP TABLE cliente_links_pago; --");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("not_found");
  });
});

describe("statusOutcome — solo approved acredita", () => {
  test("approved es el unico resultado aprobado", () => {
    expect(isApproved("approved")).toBe(true);
    expect(statusOutcome("approved")).toBe("aprobado");
  });

  test("los estados en review no acreditan", () => {
    for (const s of [
      "pending",
      "pending_review_manual",
      "in_review",
      "requires_action",
      "processing",
    ]) {
      expect(isApproved(s)).toBe(false);
      expect(statusOutcome(s)).toBe("pendiente");
    }
  });

  test("pre_approved no acredita por si solo", () => {
    // Payway puede devolver pre_approved cuando el pago fue autorizado pero
    // todavia no capturado. El backend confirma con PUT /payments/{id}; si la
    // confirmacion falla, el intento queda pendiente y NO genera lote. Jamas
    // debe interpretarse pre_approved como dinero cobrado.
    expect(isApproved("pre_approved")).toBe(false);
    expect(statusOutcome("pre_approved")).toBe("pendiente");
  });

  test("los rechazos no acreditan", () => {
    for (const s of ["rejected", "declined", "cancelled", "error"]) {
      expect(isApproved(s)).toBe(false);
      expect(statusOutcome(s)).toBe("rechazado");
    }
  });

  test("un status desconocido NO se asume aprobado", () => {
    // Postura segura para dinero: lo no reconocido cuelga, no acredita.
    expect(statusOutcome("algo_nuevo_2026")).toBe("desconocido");
    expect(isApproved("algo_nuevo_2026")).toBe(false);
  });

  test("es case-insensitive y tolera espacios", () => {
    expect(isApproved("  APPROVED ")).toBe(true);
  });

  test("status null o vacio no acredita", () => {
    expect(isApproved(null)).toBe(false);
    expect(isApproved(undefined)).toBe(false);
    expect(isApproved("")).toBe(false);
  });

  test("los codigos de estado resuelven siempre a algo auditable", () => {
    // Nunca debe quedar un resultado sin codigo de catalogo.
    for (const outcome of ["aprobado", "rechazado", "pendiente", "desconocido"] as const) {
      expect(OUTCOME_TO_ESTADO_CODIGO[outcome]).toBeTruthy();
    }
    // Y 'desconocido' cuelga en vez de acreditar.
    expect(OUTCOME_TO_ESTADO_CODIGO.desconocido).toBe("PENDIENTE");
  });
});

describe("paymentMethodId — el metodo debe existir en el mapeo", () => {
  test("resuelve los metodos de tarjeta comunes", () => {
    for (const m of ["visa-cred", "visa-deb", "mc-cred", "mc-deb", "amex"]) {
      expect(paymentMethodId(m)).toBeTypeOf("number");
    }
  });

  test("un metodo desconocido no produce id (se rechaza antes de llamar a Payway)", () => {
    expect(paymentMethodId("bitcoin")).toBeUndefined();
    expect(paymentMethodId("")).toBeUndefined();
  });
});

describe("normalizeToMethodId — reconcilia banderas historicas con metodo_key", () => {
  test("normaliza variantes de nombre de bandera", () => {
    expect(normalizeToMethodId("visa")).toBe("visa-cred");
    expect(normalizeToMethodId("Mastercard")).toBe("mc-cred");
    expect(normalizeToMethodId("Visa Crédito")).toBe("visa-cred");
    expect(normalizeToMethodId("mastercard_debito")).toBe("mc-deb");
  });

  test("deja intacto un metodo_key ya canonico", () => {
    expect(normalizeToMethodId("visa-cred")).toBe("visa-cred");
    expect(normalizeToMethodId("mc-deb")).toBe("mc-deb");
  });

  test("no inventa metodos: lo desconocido pasa tal cual", () => {
    // Asi el chequeo de habilitado en el link decide, en vez de adivinar.
    expect(normalizeToMethodId("transferencia")).toBe("transferencia");
  });
});