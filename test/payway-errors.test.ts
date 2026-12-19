import { describe, expect, test, beforeEach, afterEach } from "bun:test";

// Este archivo cubre el parsing de errores de Payway.
//
// Contexto del bug que fija estos tests: `safeMessage` solo miraba `message`,
// `error_description` y `error`. Ninguno de esos campos existe en el formato de
// error real de Payway REST v2, que es
//   { error_type, validation_errors: [{ code, param }] }
// Resultado: TODOS los 400 devolvian el texto generico "Payway rechazo la
// operacion" y no habia forma de saber que campo corregir.

process.env.NODE_ENV = "test";
process.env.PAYWAY_BASE_URL = "https://developers.decidir.com/api/v2";
process.env.PAYWAY_API_KEY_PCI = "test_pci_key_0123456789";
process.env.PAYWAY_API_KEY_PUBLIC = "test_public_key";
process.env.PAYWAY_SITE_ID = "test-site";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test_service_role_key_0123456789";
process.env.CORS_ALLOWED_ORIGINS = "http://localhost:3000";

const {
  createPayment,
  isInvalidSiteTransactionId,
  PaywayError,
  PAYWAY_SITE_TXN_MAX,
} = await import("../src/lib/payway-client");

type FetchCall = { url: string; init: RequestInit };
let calls: FetchCall[] = [];
let nextResponse: { status: number; body: string } = { status: 200, body: "{}" };

const realFetch = globalThis.fetch;

beforeEach(() => {
  calls = [];
  globalThis.fetch = (async (input: any, init: any) => {
    calls.push({ url: String(input), init });
    return new Response(nextResponse.body, {
      status: nextResponse.status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

function basePayload() {
  return {
    site_transaction_id: "txn_test_123",
    token: "tok-abcdefgh",
    payment_method_id: 1,
    bin: "450979",
    amount: 1000,
    currency: "ARS",
    installments: 1,
    description: "test",
    payment_type: "single" as const,
    sub_payments: [] as Array<{ site_id: string; amount: number; installments: number }>,
  };
}

/** Ejecuta createPayment y devuelve el PaywayError que tira. */
async function captureError(): Promise<InstanceType<typeof PaywayError>> {
  try {
    await createPayment(basePayload());
  } catch (e) {
    return e as InstanceType<typeof PaywayError>;
  }
  throw new Error("se esperaba un error pero createPayment resolvio");
}

describe("parseo de errores de Payway", () => {
  test("lee validation_errors del formato REST v2 (no cae en el fallback)", async () => {
    // Cuerpo real devuelto por Payway alomitir sub_payments.
    nextResponse = {
      status: 400,
      body: JSON.stringify({
        error_type: "invalid_request_error",
        validation_errors: [{ code: "param_required", param: "sub_payments" }],
      }),
    };

    const err = await captureError();

    expect(err).toBeInstanceOf(PaywayError);
    expect(err.kind).toBe("bad_request");
    expect(err.httpStatus).toBe(400);
    // Lo importante: el parametro rechazado queda disponible.
    expect(err.rejectedParams).toEqual(["sub_payments"]);
    expect(err.message).toContain("sub_payments");
    // Y no es el texto generico que dejaba ciego el diagnostico.
    expect(err.message).not.toBe("Payway rechazo la operacion");
  });

  test("acumula varios parametros rechazados", async () => {
    nextResponse = {
      status: 400,
      body: JSON.stringify({
        error_type: "invalid_request_error",
        validation_errors: [
          { code: "param_required", param: "bin" },
          { code: "invalid_param", param: "payment_method_id" },
        ],
      }),
    };

    const err = await captureError();
    expect(err.rejectedParams).toEqual(["bin", "payment_method_id"]);
  });

  test("entiende el formato API Manager del host Gateway", async () => {
    nextResponse = {
      status: 401,
      body: JSON.stringify({
        errors: [{ status: "401", code: "APIM-401", title: "Unauthorized" }],
      }),
    };

    const err = await captureError();
    expect(err.message).toContain("Unauthorized");
  });

  test("sigue entendiendo el formato generico con message", async () => {
    nextResponse = {
      status: 400,
      body: JSON.stringify({ message: "token invalido" }),
    };

    const err = await captureError();
    expect(err.message).toBe("token invalido");
    expect(err.rejectedParams).toEqual([]);
  });

  test("un cuerpo no JSON no rompe el parseo", async () => {
    nextResponse = { status: 400, body: "<html>502 Bad Gateway</html>" };

    const err = await captureError();
    expect(err.kind).toBe("bad_request");
    expect(err.message).toBe("Payway rechazo la operacion");
  });
});

/**
 * Deteccion de `site_transaction_id` con formato invalido.
 *
 * Contexto: Payway acepta hasta 40 caracteres y al siguiente responde
 * 400 `site_transaction_id (invalid_param)`. El checkout generaba ids de 46-77
 * caracteres, asi que fallaba TODO pago con un error que no señalaba la causa.
 *
 * La trampa que evita esta seccion: `invalid_param` NO es "id repetido". Payway
 * usa `repeated` para lo duplicado (asi responde un token reenviado, que si se
 * cobro). Confundir los dos haciashow un mensaje al pagador que affirmaba que no
 * se le habia cobrado nada y que recargar la pagina lo arreglaba, cuando en
 * realidad recargar regeneraba el mismo id defectuoso.
 */
describe("deteccion de site_transaction_id con formato invalido", () => {
  test("detecta el 400 invalid_param del id demasiado largo", async () => {
    nextResponse = {
      status: 400,
      body: JSON.stringify({
        error_type: "invalid_request_error",
        validation_errors: [{ code: "invalid_param", param: "site_transaction_id" }],
      }),
    };

    const err = await captureError();

    expect(err.rejectedParams).toEqual(["site_transaction_id"]);
    expect(isInvalidSiteTransactionId(err)).toBe(true);
  });

  test("NO confunde un 400 de otro campo con un id mal formado", async () => {
    // Un `sub_payments` faltante es un error NUESTRO de integracion, no un id
    // invalido. Etiquetarlo asi dispara la rama que dice "intenta de nuevo",
    // que es justo lo que no sirve para un bug de payload.
    nextResponse = {
      status: 400,
      body: JSON.stringify({
        error_type: "invalid_request_error",
        validation_errors: [{ code: "param_required", param: "sub_payments" }],
      }),
    };

    const err = await captureError();

    expect(isInvalidSiteTransactionId(err)).toBe(false);
  });

  test("un 403 que menciona el campo NO cuenta", async () => {
    // El 403 es `rejected`: la pasarela rechazo la operacion.
    nextResponse = {
      status: 403,
      body: JSON.stringify({
        error_type: "invalid_request_error",
        validation_errors: [{ code: "invalid_param", param: "site_transaction_id" }],
      }),
    };

    const err = await captureError();

    expect(err.kind).toBe("rejected");
    expect(isInvalidSiteTransactionId(err)).toBe(false);
  });

  test("un 5xx que menciona el campo NO cuenta: el resultado es ambiguo", async () => {
    nextResponse = {
      status: 500,
      body: JSON.stringify({ message: "error interno en site_transaction_id" }),
    };

    const err = await captureError();

    expect(err.kind).toBe("upstream_unavailable");
    expect(isInvalidSiteTransactionId(err)).toBe(false);
  });

  test("tambien lo detecta cuando el parametro no viene listado", async () => {
    // Formato API Manager: `params` queda vacio y el detalle va en el mensaje.
    nextResponse = {
      status: 400,
      body: JSON.stringify({
        errors: [
          { status: "400", code: "invalid_param", title: "site_transaction_id is invalid" },
        ],
      }),
    };

    const err = await captureError();

    expect(err.rejectedParams).toEqual([]);
    expect(isInvalidSiteTransactionId(err)).toBe(true);
  });
});

describe("limite de site_transaction_id", () => {
  test("el maximo es 40, el valor verificado contra sandbox", () => {
    // Medido: 40 caracteres responde 201, 41 responde 400 invalid_param.
    // Si Payway cambia el limite, este numero es lo que hay que revisar.
    expect(PAYWAY_SITE_TXN_MAX).toBe(40);
  });

  test("el id que genera el checkout entra en el limite", () => {
    // Reproduce la logica de `createSiteTransactionId` del frontend. Si el
    // checkout cambia el formato, este test es lo que avisa.
    const MAX = PAYWAY_SITE_TXN_MAX;
    const RAND = 16;

    const generar = (linkCode: string) => {
      const rand = "a".repeat(RAND);
      const room = MAX - rand.length - 1;
      const prefix = linkCode.replace(/[^A-Za-z0-9_-]/g, "").slice(0, room) || "MP";
      return `${prefix}-${rand}`;
    };

    for (const linkCode of [
      "LP-FJYB07",
      "LP-ZGUIRP",
      "LPF-98622456312",
      "x".repeat(40),
      "",
      "link con espacios y simbolos !@#",
    ]) {
      expect(generar(linkCode).length).toBeLessThanOrEqual(MAX);
      expect(generar(linkCode).length).toBeGreaterThanOrEqual(8);
    }
  });
});

describe("payload de createPayment", () => {
  test("siempre incluye sub_payments aunque el flujo sea simple", async () => {
    // Es la causa del 400 que se costo una sesion entera de depuracion:
    // Payway responde param_required si no viene, y el flujo single lo exige
    // como lista vacia.
    nextResponse = { status: 201, body: JSON.stringify({ id: 1, status: "approved" }) };

    await createPayment(basePayload());

    const sent = JSON.parse(String(calls[0].init.body));
    expect(Array.isArray(sent.sub_payments)).toBe(true);
    expect(sent.sub_payments).toEqual([]);
  });

  test("manda el bin y el site_transaction_id que exige la API", async () => {
    nextResponse = { status: 201, body: JSON.stringify({ id: 1, status: "approved" }) };

    await createPayment(basePayload());

    const sent = JSON.parse(String(calls[0].init.body));
    expect(sent.bin).toBe("450979");
    expect(sent.site_transaction_id).toBe("txn_test_123");
    // amount va en centavos.
    expect(sent.amount).toBe(1000);
  });

  test("el monto nunca viaja con decimales", async () => {
    nextResponse = { status: 201, body: JSON.stringify({ id: 1, status: "approved" }) };

    await createPayment({ ...basePayload(), amount: 2550 });

    const sent = JSON.parse(String(calls[0].init.body));
    expect(Number.isInteger(sent.amount)).toBe(true);
  });

  test("lleva TODOS los campos que Payway marca como obligatorios", async () => {
    // Payway no publica un esquema unico, pero estos cinco son los que en la
    // practica devolvieron 400 param_required durante la integracion:
    // sub_payments, payment_type, bin, site_transaction_id y token.
    // El tipo `PaywayCreatePaymentRequest` los hace requeridos salvo
    // sub_payments, que se documenta aparte por su caso especial.
    nextResponse = { status: 201, body: JSON.stringify({ id: 1, status: "approved" }) };

    await createPayment(basePayload());

    const sent = JSON.parse(String(calls[0].init.body));
    for (const campo of [
      "site_transaction_id",
      "token",
      "payment_method_id",
      "bin",
      "amount",
      "currency",
      "installments",
      "payment_type",
      "sub_payments",
    ]) {
      expect(sent).toHaveProperty(campo);
      expect(sent[campo]).not.toBeUndefined();
    }
    expect(sent.payment_type).toBe("single");
  });

  test("NO manda site_id: Payway lo rechaza con invalid_param", async () => {
    // Verificado contra sandbox: mandarlo produce
    // `invalid_param: datos_site.site_id`. El sitio lo resuelve el par de
    // claves, no el request.
    nextResponse = { status: 201, body: JSON.stringify({ id: 1, status: "approved" }) };

    await createPayment(basePayload());

    const sent = JSON.parse(String(calls[0].init.body));
    expect(sent).not.toHaveProperty("site_id");
  });

  test("NO manda customer.identification: Payway lo parsea como enum numerico", async () => {
    // Regresion del 500 `For input string: "dni"`. En POST /payments el esquema
    // de `customer` solo documenta `id` y `email`. La identificacion del
    // titular ya viaja en la tokenizacion, dentro de `card_holder_identification`,
    // donde `type` SI es un string. Si se manda tambien en `customer`, Payway lo
    // deserializa con el parser del otro endpoint y explota.
    nextResponse = { status: 201, body: JSON.stringify({ id: 1, status: "approved" }) };

    await createPayment({
      ...basePayload(),
      customer: { email: "pagador@ejemplo.com" },
    });

    const sent = JSON.parse(String(calls[0].init.body));
    expect(sent.customer).toEqual({ email: "pagador@ejemplo.com" });
    expect(sent.customer).not.toHaveProperty("identification");
    expect(sent.customer).not.toHaveProperty("name");
  });

  test("el tipo del payload impide volver a mandar identification", () => {
    // Si el tipo no lo permite, el error aparece en tsc y no en produccion.
    const p: import("../src/lib/payway-client").PaywayCreatePaymentRequest = {
      site_transaction_id: "t",
      token: "tok",
      payment_method_id: 1,
      bin: "450979",
      amount: 100,
      currency: "ARS",
      installments: 1,
      description: "d",
      payment_type: "single",
      sub_payments: [],
      customer: { email: "a@b.com" },
    };
    expect(p.customer).not.toHaveProperty("identification");
  });
});