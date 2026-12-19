import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";

/**
 * Piezas de dinero del cliente BDC:
 *   - la FIRMA X-SIGNATURE (si esta mal, el banco rechaza TODAS las transferencias);
 *   - la extraccion del CVU de la respuesta (si toma el campo equivocado, se
 *     guardaria una cuenta incorrecta en la subcuenta).
 *
 * `bdc-client` importa `env`, asi que se inyectan variables falsas antes del import.
 */
process.env.NODE_ENV = "test";
process.env.PAYWAY_BASE_URL = "https://api-sandbox.payway.com.ar/api/v2";
process.env.PAYWAY_API_KEY_PCI = "test_pci_key_0123456789";
process.env.PAYWAY_API_KEY_PUBLIC = "test_public_key";
process.env.PAYWAY_SITE_ID = "test-site";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test_service_role_key_0123456789";
process.env.CORS_ALLOWED_ORIGINS = "http://localhost:3000";
process.env.BDC_SECRET_KEY = "test_secret_key";

const { bdcMessageToSign, signBdcPayload } = await import("../src/lib/bdc-signature");
const { cvuFromSubAccount } = await import("../src/lib/bdc-client");

const URI = "movements/transfer-request";
const PAYLOAD = JSON.stringify({
  originId: "MOLI123",
  from: { addressType: "CBU_CVU", address: "4320001010003138730019", owner: { personIdType: "CUI", personId: "99700000123" } },
  to: { addressType: "CBU_CVU", address: "0000115701000013224000", owner: { personIdType: "CUI", personId: "20123456789" } },
  body: { currencyId: "032", amount: 1, description: "prueba", concept: "VAR" },
});

// ---------------------------------------------------------------------------
// X-SIGNATURE = HmacSHA256("[uri]" + payload, SECRET_KEY) en hex.
// ---------------------------------------------------------------------------
describe("firma X-SIGNATURE", () => {
  test("el mensaje a firmar es [uri]json", () => {
    expect(bdcMessageToSign(URI, PAYLOAD)).toBe(`[${URI}]${PAYLOAD}`);
  });

  test("coincide con el HMAC-SHA256 calculado aparte (hex)", async () => {
    const esperado = createHmac("sha256", "test_secret_key").update(`[${URI}]${PAYLOAD}`).digest("hex");
    expect(await signBdcPayload(URI, PAYLOAD, "test_secret_key")).toBe(esperado);
  });

  test("la firma es deterministica (mismo input -> misma firma)", async () => {
    const a = await signBdcPayload(URI, PAYLOAD, "test_secret_key");
    const b = await signBdcPayload(URI, PAYLOAD, "test_secret_key");
    expect(a).toBe(b);
  });

  test("cambia la clave -> cambia la firma", async () => {
    const a = await signBdcPayload(URI, PAYLOAD, "test_secret_key");
    const b = await signBdcPayload(URI, PAYLOAD, "otra_clave");
    expect(a).not.toBe(b);
  });

  test("cambia el payload (aunque sea un digito) -> cambia la firma", async () => {
    const a = await signBdcPayload(URI, PAYLOAD, "test_secret_key");
    const b = await signBdcPayload(URI, PAYLOAD.replace('"amount":1', '"amount":2'), "test_secret_key");
    expect(a).not.toBe(b);
  });

  test("sin SECRET_KEY -> lanza (no se puede firmar a ciegas)", async () => {
    await expect(signBdcPayload(URI, PAYLOAD, "")).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// CVU: sale de data.accountRouting[].address.
// ---------------------------------------------------------------------------
describe("cvuFromSubAccount", () => {
  test("toma el address del ejemplo de la doc (CBU_CVU)", () => {
    const data = {
      accountId: "ARG-00432-00100325154",
      accountRouting: [{ addressType: "CBU_CVU", address: "0000115701000013224000" }],
    };
    expect(cvuFromSubAccount(data)).toBe("0000115701000013224000");
  });

  test("toma el address del sandbox (CBU)", () => {
    const data = { accountRouting: [{ addressType: "CBU", address: "4320001010003138730019" }] };
    expect(cvuFromSubAccount(data)).toBe("4320001010003138730019");
  });

  test("con varias rutas, prefiere la de tipo CBU", () => {
    const data = {
      accountRouting: [
        { addressType: "OTRO", address: "111" },
        { addressType: "CBU", address: "222" },
      ],
    };
    expect(cvuFromSubAccount(data)).toBe("222");
  });

  test("sin datos -> null", () => {
    expect(cvuFromSubAccount(undefined)).toBeNull();
    expect(cvuFromSubAccount({})).toBeNull();
    expect(cvuFromSubAccount({ accountRouting: [] })).toBeNull();
  });

  test("address vacio o solo espacios -> null (no guarda basura)", () => {
    expect(cvuFromSubAccount({ accountRouting: [{ addressType: "CBU", address: "" }] })).toBeNull();
    expect(cvuFromSubAccount({ accountRouting: [{ addressType: "CBU", address: "   " }] })).toBeNull();
  });

  test("recorta espacios", () => {
    expect(cvuFromSubAccount({ accountRouting: [{ addressType: "CBU", address: " 432 " }] })).toBe("432");
  });
});
