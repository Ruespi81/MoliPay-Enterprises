import { beforeEach, describe, expect, mock, test } from "bun:test";
import { Hono } from "hono";

process.env.NODE_ENV = "test";
process.env.PAYWAY_BASE_URL = "https://api-sandbox.payway.com.ar/api/v2";
process.env.PAYWAY_API_KEY_PCI = "test_pci_key_0123456789";
process.env.PAYWAY_API_KEY_PUBLIC = "test_public_key";
process.env.PAYWAY_SITE_ID = "test-site";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test_service_role_key_0123456789";
process.env.CORS_ALLOWED_ORIGINS = "http://localhost:3000";
// 32 bytes en base64 (solo para tests).
process.env.API_SECRETS_KEY = Buffer.alloc(32, 7).toString("base64");

// ---------------------------------------------------------------------------
// Cliente Supabase falso: cada tabla responde con lo que el test configure.
// ---------------------------------------------------------------------------
type Resp = { data?: unknown; error?: { code?: string; message: string } | null };
const plan: { insert: Resp; selectOne: Resp; update: Resp } = {
  insert: { error: null },
  selectOne: { data: null },
  update: { data: [] },
};

function chain(resolve: () => Resp) {
  const c: Record<string, unknown> = {};
  const self = () => c;
  for (const m of ["select", "eq", "in", "lt", "order", "limit"]) c[m] = self;
  c.maybeSingle = async () => resolve();
  c.then = (ok: (v: Resp) => unknown) => Promise.resolve(resolve()).then(ok);
  return c;
}

const updates: Record<string, unknown>[] = [];
mock.module("../src/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      insert: async () => plan.insert,
      select: () => chain(() => plan.selectOne),
      update: (row: Record<string, unknown>) => {
        updates.push(row);
        return chain(() => plan.update);
      },
    }),
    rpc: async () => ({ data: null, error: null }),
  },
  supabaseAsUser: () => ({ rpc: async () => ({ data: true, error: null }) }),
}));

const { claimAttempt } = await import("../src/middleware/idempotency");
const crypto = await import("../src/lib/api-crypto");
const { motivoUrlNoPermitida } = await import("../src/lib/url-segura");
const { rateLimitPayments, resetRateLimits } = await import("../src/middleware/rate-limit");
const { validateAmount } = await import("../src/lib/link-resolver");
const { env } = await import("../src/env");
const { auditarEntorno } = await import("../src/lib/entorno-audit");
const { cvuErrorResponse } = await import("../src/routes/bdc");
const { BdcApiError } = await import("../src/lib/bdc-client");
const { parseImporte } = await import("../src/lib/webhook-bdc");

// ---------------------------------------------------------------------------
describe("idempotencia: claimAttempt", () => {
  beforeEach(() => {
    updates.length = 0;
    plan.insert = { error: null };
    plan.selectOne = { data: null };
    plan.update = { data: [] };
  });

  const intento = (estado: string) => ({
    site_transaction_id: "sx-00000001",
    link_id: "link-1",
    pago_id: "pago-1",
    payway_payment_id: "pw-1",
    payway_status: "approved",
    estado_intento: estado,
  });

  test("un id nuevo se reclama", async () => {
    expect(await claimAttempt("sx-00000001", "link-1")).toEqual({ claimed: true });
  });

  test("un intento completado se responde sin reclamar de nuevo", async () => {
    plan.insert = { error: { code: "23505", message: "dup" } };
    plan.selectOne = { data: intento("completed") };
    const r = await claimAttempt("sx-00000001", "link-1");
    expect(r.claimed).toBe(false);
    expect(r.claimed === false && r.reason).toBe("already_completed");
  });

  test("un intento en curso y reciente no se retoma", async () => {
    plan.insert = { error: { code: "23505", message: "dup" } };
    plan.selectOne = { data: intento("in_progress") };
    plan.update = { data: [] };
    const r = await claimAttempt("sx-00000001", "link-1");
    expect(r.claimed === false && r.reason).toBe("in_progress");
  });

  test("un intento abandonado se retoma y renueva su plazo", async () => {
    plan.insert = { error: { code: "23505", message: "dup" } };
    plan.selectOne = { data: intento("in_progress") };
    plan.update = { data: [{ id: "x" }] };
    expect(await claimAttempt("sx-00000001", "link-1")).toEqual({ claimed: true });
    // Sin renovar created_at, un segundo request lo retomaria al instante.
    expect(updates[0]).toHaveProperty("created_at");
  });

  test("un error distinto de unicidad no reclama", async () => {
    plan.insert = { error: { code: "XX000", message: "boom" } };
    const r = await claimAttempt("sx-00000001", "link-1");
    expect(r.claimed === false && r.reason).toBe("error");
  });
});

// ---------------------------------------------------------------------------
describe("api-crypto", () => {
  test("cifra y descifra un secreto", () => {
    const cifrado = crypto.cifrarSecreto("mp_sec_ejemplo");
    expect(cifrado.startsWith("v1:")).toBe(true);
    expect(cifrado).not.toContain("mp_sec_ejemplo");
    expect(crypto.descifrarSecreto(cifrado)).toBe("mp_sec_ejemplo");
  });

  test("dos cifrados del mismo secreto difieren (IV aleatorio)", () => {
    expect(crypto.cifrarSecreto("igual")).not.toBe(crypto.cifrarSecreto("igual"));
  });

  test("un cifrado alterado no se descifra", () => {
    const buf = Buffer.from(crypto.cifrarSecreto("secreto").slice(3), "base64");
    buf[buf.length - 1] ^= 1;
    expect(() => crypto.descifrarSecreto(`v1:${buf.toString("base64")}`)).toThrow();
  });

  test("rechaza formatos desconocidos", () => {
    expect(() => crypto.descifrarSecreto("v2:abc")).toThrow();
  });

  test("las llaves generadas respetan el formato esperado por apiAuth", () => {
    const test = crypto.generarLlave("Homologacion");
    const live = crypto.generarLlave("Produccion");
    expect(test.apiKey).toMatch(/^mp_test_[A-Za-z0-9]{32}$/);
    expect(live.apiKey).toMatch(/^mp_live_[A-Za-z0-9]{32}$/);
    expect(test.secret).toMatch(/^mp_sec_[A-Za-z0-9]{48}$/);
    expect(crypto.generarSecretoWebhook()).toMatch(/^whsec_[A-Za-z0-9]{40}$/);
  });

  test("la firma depende del timestamp, metodo, ruta y body", () => {
    const base = crypto.hmacHex("s", crypto.mensajeFirmado("1700000000", "post", "/v1/x?a=1", "{}"));
    expect(crypto.mensajeFirmado("1", "post", "/r", "b")).toBe("1.POST./r.b");
    for (const [ts, m, r, b] of [
      ["1700000001", "post", "/v1/x?a=1", "{}"],
      ["1700000000", "get", "/v1/x?a=1", "{}"],
      ["1700000000", "post", "/v1/x?a=2", "{}"],
      ["1700000000", "post", "/v1/x?a=1", "{ }"],
    ] as const) {
      expect(crypto.hmacHex("s", crypto.mensajeFirmado(ts, m, r, b))).not.toBe(base);
    }
    expect(crypto.firmasIguales(base, base.toUpperCase())).toBe(true);
    expect(crypto.firmasIguales(base, base.slice(1))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe("anti-SSRF de webhooks", () => {
  test.each([
    ["http://example.com/hook", "HTTPS"],
    ["https://user:pass@example.com/hook", "usuario"],
    ["https://localhost/hook", "interna"],
    ["https://127.0.0.1/hook", "privada"],
    ["https://10.0.0.5/hook", "privada"],
    ["https://172.16.0.1/hook", "privada"],
    ["https://192.168.1.1/hook", "privada"],
    ["https://169.254.169.254/latest/meta-data", "privada"],
    ["https://100.64.0.1/hook", "privada"],
    ["https://[::1]/hook", "privada"],
    ["https://[::ffff:10.0.0.1]/hook", "privada"],
    ["https://[fd00::1]/hook", "privada"],
    ["https://[::ffff:a9fe:a9fe]/hook", "privada"],
    ["https://[::ffff:7f00:1]/hook", "privada"],
    ["https://[64:ff9b::a00:1]/hook", "privada"],
    ["https://[2002:a00:1::1]/hook", "privada"],
    ["https://[fe80::1]/hook", "privada"],
    ["https://[::]/hook", "privada"],
    ["https://interno.internal/hook", "interna"],
    ["no es una url", "inválida"],
  ])("rechaza %s", async (url, parte) => {
    const motivo = await motivoUrlNoPermitida(url);
    expect(motivo).not.toBeNull();
    expect(motivo!.toLowerCase()).toContain(parte.toLowerCase());
  });

  test("acepta una IP publica por HTTPS", async () => {
    expect(await motivoUrlNoPermitida("https://8.8.8.8/hook")).toBeNull();
    expect(await motivoUrlNoPermitida("https://[2606:4700:4700::1111]/hook")).toBeNull();
    expect(await motivoUrlNoPermitida("https://[::ffff:808:808]/hook")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
describe("rate limit de pagos", () => {
  test("rechaza al superar el tope por IP y aisla a cada IP", async () => {
    resetRateLimits();
    const app = new Hono();
    app.use("*", rateLimitPayments);
    app.post("/", (c) => c.json({ ok: true }));
    const llamar = (ip: string) =>
      app.request("/", { method: "POST", headers: { "x-forwarded-for": ip } });

    for (let i = 0; i < env.RATE_LIMIT_MAX_PAYMENTS; i++) expect((await llamar("1.1.1.1")).status).toBe(200);
    const bloqueada = await llamar("1.1.1.1");
    expect(bloqueada.status).toBe(429);
    expect(Number(bloqueada.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await llamar("2.2.2.2")).status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
describe("montos en centavos", () => {
  const link = (o: Partial<Parameters<typeof validateAmount>[0]> = {}) => ({
    linkId: "l",
    clienteLegajo: "L",
    comercioId: "c",
    comercioNombre: "C",
    total: 100,
    pagosParciales: false,
    referencia: null,
    metodosHabilitados: [],
    yaCobrado: 0,
    ...o,
  });

  test("0.1 + 0.2 no genera un centavo fantasma", () => {
    // 0.1 + 0.2 = 0.30000000000000004 en coma flotante.
    const r = validateAmount(link({ total: 0.1 + 0.2, pagosParciales: true }), 0.3);
    expect(r).toEqual({ ok: true, amount: 0.3 });
  });

  test("un link ya abonado por completo no se cobra de nuevo", () => {
    const r = validateAmount(link({ total: 100, yaCobrado: 100 }), undefined);
    expect(r.ok).toBe(false);
  });

  test("un parcial no puede superar el saldo pendiente", () => {
    const r = validateAmount(link({ pagosParciales: true, yaCobrado: 60 }), 40.01);
    expect(r.ok).toBe(false);
    expect(validateAmount(link({ pagosParciales: true, yaCobrado: 60 }), 40)).toEqual({
      ok: true,
      amount: 40,
    });
  });

  test("sin parciales se ignora el monto pedido", () => {
    expect(validateAmount(link({ total: 100, yaCobrado: 30 }), 1)).toEqual({ ok: true, amount: 70 });
  });
});

describe("importes de PAY-IN", () => {
  test("formato de BDC y formato local", () => {
    expect(parseImporte("126433.46")).toBe(126433.46);
    expect(parseImporte("126.433,46")).toBe(126433.46);
    expect(parseImporte("abc")).toBeNull();
    expect(parseImporte("")).toBeNull();
  });
});

describe("errores de BDC al asignar un CVU", () => {
  test.each([
    [new BdcApiError("no autorizado", undefined, 401), "auth_failed", 502],
    [new BdcApiError("demasiadas", undefined, 429), "rate_limited", 429],
    [new BdcApiError("conflicto", undefined, 409), "alias_taken", 409],
    [new BdcApiError("el label ya existe", undefined, 400), "alias_taken", 409],
    [new BdcApiError("CUIT invalido", undefined, 422), "cuit_invalid", 422],
    [new BdcApiError("Falta el CUIT", -1), "cuit_invalid", 422],
    [new Error("timeout de red"), "timeout", 504],
    [new BdcApiError("boom", undefined, 500), "server_error", 502],
  ] as [Error, string, number][])("%p -> %s", (error, code, status) => {
    const r = cvuErrorResponse(error);
    expect<string>(r.code).toBe(code);
    expect<number>(r.status).toBe(status);
  });
});

describe("revision de la configuracion de produccion", () => {
  const sana = {
    NODE_ENV: "production",
    CORS_ALLOW_ANY: false,
    CRON_SECRET: "c",
    WEBHOOK_SECRET_PHRASE: "w",
    API_SECRETS_KEY: "k",
    BDC_MODE: "produccion",
    PAYWAY_BASE_URL: "https://ventasonline.payway.com.ar/api/v2",
  };

  test("una configuracion completa no genera avisos", () => {
    expect(auditarEntorno(sana, false)).toEqual([]);
  });

  test("fuera de produccion nunca avisa", () => {
    expect(auditarEntorno({ ...sana, NODE_ENV: "development", CORS_ALLOW_ANY: true }, true)).toEqual([]);
  });

  test("senala cada variable a revisar por su nombre", () => {
    const avisos = auditarEntorno(
      { ...sana, CORS_ALLOW_ANY: true, CRON_SECRET: "", BDC_MODE: "sandbox", PAYWAY_BASE_URL: "https://developers.decidir.com/api/v2" },
      true,
    ).join(" | ");
    for (const v of ["CORS_ALLOW_ANY", "CRON_SECRET", "BDC_MODE", "PAYWAY_BASE_URL", "PAYWAY_SIMULATE_ENABLED"]) {
      expect(avisos).toContain(v);
    }
  });
});
