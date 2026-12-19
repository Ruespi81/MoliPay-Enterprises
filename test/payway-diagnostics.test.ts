import { describe, expect, test } from "bun:test";

import {
  cuerpoCrudoDe,
  sanitizePaywayResponse,
} from "../src/lib/payway-diagnostics";

// Este archivo cubre el saneado de las respuestas crudas de Payway antes de
// devolverlas en `debug`.
//
// Contexto del bug que estos tests fijan: `extractUpstreamError` aplana el
// cuerpo de un error a un mensaje mas una lista de campos, y el resto se
// descartaba. Cuando se decidio exponer la respuesta cruda completa para poder
// depurar un rechazo, aparecio el riesgo opuesto: que un PAN o un CVV viajaran
// a un log o a un devtools. Estos tests son la unica garantia de que eso no
// pase, asi que cubren las formas en que la pasarela anida la tarjeta: no solo
// `card` de primer nivel.

describe("sanitizePaywayResponse", () => {
  test("oculta los datos de tarjeta de primer nivel", () => {
    const sucio = {
      id: 16128118,
      status: "approved",
      card: {
        number: "4509955555551111",
        security_code: "123",
        first_name: "JUAN",
        bin: "450995",
        last_four: "1111",
      },
    };

    const limpio = sanitizePaywayResponse(sucio) as Record<string, any>;

    expect(limpio.id).toBe(16128118);
    expect(limpio.status).toBe("approved");
    expect(limpio.card.number).toBe("[oculto]");
    expect(limpio.card.security_code).toBe("[oculto]");
  });

  test("conserva bin y last_four: son los datos que hacen falta para depurar", () => {
    // Sin el BIN, un rechazo por tarjeta no se puede atribuir a una marca. El
    // BIN son 6 de al menos 16 digitos y no identifica una cuenta.
    const limpio = sanitizePaywayResponse({
      card: { bin: "450995", last_four: "1111" },
    }) as Record<string, any>;

    expect(limpio.card.bin).toBe("450995");
    expect(limpio.card.last_four).toBe("1111");
  });

  test("oculta la tarjeta anidada dentro de sub_payments", () => {
    // El anidado es el caso que un filtro por ruta se deja pasar: la tarjeta no
    // esta en `card` sino en `sub_payments[0].card`.
    const limpio = sanitizePaywayResponse({
      payment_type: "distributed",
      sub_payments: [
        { site_id: "s1", amount: 15000, card: { number: "4509955555551111", cvv: "123" } },
      ],
    }) as Record<string, any>;

    expect(limpio.sub_payments[0].card.number).toBe("[oculto]");
    expect(limpio.sub_payments[0].card.cvv).toBe("[oculto]");
    expect(limpio.sub_payments[0].site_id).toBe("s1");
  });

  test("oculta un token con cualquier capitalizacion y separadores", () => {
    // El token es lo que permitiria reusar la tarjeta contra la pasarela, asi
    // que es tan sensible como el PAN. Y la comparacion no puede depender de que
    // el otro nombre las claves siempre igual: `cardToken` y `card_token` tienen
    // que caer las dos.
    //
    // La coincidencia es por nombre normalizado EXACTO, no por prefijo: un
    // filtro por prefijo tendria que adivinar cuanto de un nombre es sensible, y
    // se rompe en las dos direcciones.
    const limpio = sanitizePaywayResponse({
      token: "tok_secreto",
      card_token: "otro",
      cardToken: "tercero",
      CARD_TOKEN: "cuarto",
    }) as Record<string, any>;

    expect(limpio.token).toBe("[oculto]");
    expect(limpio.card_token).toBe("[oculto]");
    expect(limpio.cardToken).toBe("[oculto]");
    expect(limpio.CARD_TOKEN).toBe("[oculto]");
  });

  test("deja pasar el titular, que es dato nuestro y no un secreto de la pasarela", () => {
    // Ocultar el documento del titular haria que un rechazo por "documento
    // invalido" fuera imposible de explicar, y no protege nada: el numero vino
    // de nuestro propio request.
    const limpio = sanitizePaywayResponse({
      card_holder: { name: "JUAN PEREZ", identification: { type: "dni", number: "30111222" } },
    }) as Record<string, any>;

    expect(limpio.card_holder.name).toBe("JUAN PEREZ");
    expect(limpio.card_holder.identification.number).toBe("30111222");
  });

  test("no filtra el PAN a traves de una clave con otro nombre", () => {
    // El criterio es el nombre del campo, no un allowlist: cualquier clave que
    // parezca un numero completo queda oculta.
    const limpio = sanitizePaywayResponse({ card: { pan: "4509955555551111" } }) as Record<
      string,
      any
    >;
    expect(limpio.card.pan).toBe("[oculto]");
  });

  test("marca el recorte en vez de omitirlo en silencio", () => {
    // Si se recorta por profundidad, el diagnostico tiene que avisar. Omitirlo
    // deja creer que la pasarela no mando ese dato.
    let anidado: any = { valor: "fin" };
    for (let i = 0; i < 20; i++) anidado = { anidado };

    const texto = JSON.stringify(sanitizePaywayResponse(anidado));
    expect(texto).toContain("[recortado por profundidad]");
  });

  test("no rompe con valores primitivos, nulos ni vacios", () => {
    expect(sanitizePaywayResponse(null)).toBeNull();
    expect(sanitizePaywayResponse(undefined)).toBeUndefined();
    expect(sanitizePaywayResponse("texto")).toBe("texto");
    expect(sanitizePaywayResponse(42)).toBe(42);
    expect(sanitizePaywayResponse([])).toEqual([]);
  });

  test("no muta el objeto original", () => {
    // El objeto recibido es la respuesta de Payway que se sigue usando para
    // persistir. Sanitizar in-place dejaria el pago sin id en la base.
    const original = { id: 1, card: { number: "4509955555551111" } };
    sanitizePaywayResponse(original);
    expect(original.card.number).toBe("4509955555551111");
  });
});

describe("cuerpoCrudoDe", () => {
  test("devuelve el cuerpo parseado cuando la pasarela contesto JSON", () => {
    const err = { rawBody: { error_type: "invalid_request" }, rawText: null };
    expect(cuerpoCrudoDe(err)).toEqual({ paywayResponse: { error_type: "invalid_request" } });
  });

  test("devuelve el texto cuando la respuesta no era JSON", () => {
    // Un 502 de un proxy devuelve HTML. Sin esto, era indistinguible de un 502
    // de Payway y ambos llegaban como un error vacio.
    const err = { rawBody: null, rawText: "<html>502 Bad Gateway</html>" };
    expect(cuerpoCrudoDe(err)).toEqual({
      paywayResponseTexto: "<html>502 Bad Gateway</html>",
    });
  });

  test("prefiere el JSON parseado sobre el texto crudo", () => {
    // Ambos estan disponibles cuando Payway contesta JSON: manda el parseado,
    // que ya es estructurable.
    const err = { rawBody: { status: "rejected" }, rawText: '{"status":"rejected"}' };
    expect(cuerpoCrudoDe(err)).toEqual({ paywayResponse: { status: "rejected" } });
  });

  test("devuelve vacio si no habia cuerpo", () => {
    expect(cuerpoCrudoDe({ rawBody: null, rawText: "   " })).toEqual({});
  });

  test("devuelve vacio ante un error que no es de la pasarela", () => {
    expect(cuerpoCrudoDe(new Error("fallo propio"))).toEqual({});
    expect(cuerpoCrudoDe(null)).toEqual({});
  });

  test("trunca el texto crudo para que un HTML gigante no inunde la respuesta", () => {
    const err = { rawBody: null, rawText: "x".repeat(9000) };
    const texto = cuerpoCrudoDe(err).paywayResponseTexto as string;
    expect(texto.length).toBe(2000);
  });
});
