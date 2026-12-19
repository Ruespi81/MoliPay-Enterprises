import { describe, expect, test } from "bun:test";
import {
  normalizarNotificacion,
  parseFechaBdc,
  parseImporte,
} from "../src/lib/webhook-bdc";

/**
 * PAY-IN: parseo de la notificacion que manda Banco de Comercio por webhook.
 * Si esto se interpreta mal, se acredita un importe equivocado o dos veces.
 */

describe("parseImporte", () => {
  test("acepta el formato de la doc (punto decimal)", () => {
    expect(parseImporte("126433.46")).toBe(126433.46);
    expect(parseImporte("1000")).toBe(1000);
  });

  test("acepta numero", () => {
    expect(parseImporte(5000)).toBe(5000);
    expect(parseImporte(1234.56)).toBe(1234.56);
  });

  test("acepta formato argentino (miles con punto y decimal con coma)", () => {
    expect(parseImporte("1.234,56")).toBe(1234.56);
    expect(parseImporte("126.433,46")).toBe(126433.46);
  });

  test("un separador con tres digitos es de miles, no decimal", () => {
    expect(parseImporte("1,234")).toBe(1234);
    expect(parseImporte("1.234")).toBe(1234);
    expect(parseImporte("12.345")).toBe(12345);
    expect(parseImporte("1.234.567")).toBe(1234567);
    expect(parseImporte("1,234,567.89")).toBe(1234567.89);
    expect(parseImporte("1,5")).toBe(1.5);
    expect(parseImporte("1500,5")).toBe(1500.5);
  });

  test("ambiguo o con mas de dos decimales -> null (no se acredita un monto distinto)", () => {
    expect(parseImporte("1000.123")).toBeNull();
    expect(parseImporte("1234,567")).toBeNull();
    expect(parseImporte("10.5.5")).toBeNull();
    expect(parseImporte("1.23,4.56")).toBeNull();
    expect(parseImporte("12,34,56")).toBeNull();
    expect(parseImporte("-5")).toBeNull();
    expect(parseImporte("1e3")).toBeNull();
    expect(parseImporte(10.123)).toBeNull();
    expect(parseImporte("$ 10")).toBeNull();
  });

  test("valores invalidos -> null", () => {
    expect(parseImporte("")).toBeNull();
    expect(parseImporte("abc")).toBeNull();
    expect(parseImporte(null)).toBeNull();
    expect(parseImporte(undefined)).toBeNull();
    expect(parseImporte(Number.NaN)).toBeNull();
  });
});

describe("parseFechaBdc", () => {
  test("dd-mm-yyyy hh:mm:ss -> ISO en hora argentina (-03:00)", () => {
    expect(parseFechaBdc("25-12-2025 12:10:10")).toBe("2025-12-25T12:10:10-03:00");
  });

  test("sin segundos -> agrega :00", () => {
    expect(parseFechaBdc("25-12-2025 12:10")).toBe("2025-12-25T12:10:00-03:00");
  });

  test("si ya viene en ISO lo respeta", () => {
    expect(parseFechaBdc("2025-12-25T12:10:10.000Z")).toBe("2025-12-25T12:10:10.000Z");
  });

  test("vacio o basura -> null (no inventa fecha)", () => {
    expect(parseFechaBdc("")).toBeNull();
    expect(parseFechaBdc(null)).toBeNull();
    expect(parseFechaBdc("no es fecha")).toBeNull();
  });
});

const NOTIFICACION_BDC = {
  idEstado: 0,
  mensaje: "OK",
  datos: {
    descMov: "CREDITO POR CREDIN",
    nroMensaje: "1234567",
    fechaMovimiento: "25-12-2025 12:10:10",
    signoOperacion: "+",
    importe: "126433.46",
    TMovimiento: "D",
    codEstado: "000",
    desEstado: "Procesado Correctamente",
    infoAdicional: {
      idCoelsa: "0EWRWEREWRQWERQWERWEQ",
      cuitOrigen: "20111111112",
      cbuOrigen: "0000000000000000000001",
      cuitDestino: "20000000001",
      cbuDestino: "0000003149436000708811",
      titular: "JUAN PEREZ",
    },
  },
};

describe("normalizarNotificacion (formato real de BDC)", () => {
  test("extrae idCoelsa, importe, CBU destino y datos del origen", () => {
    const n = normalizarNotificacion(NOTIFICACION_BDC);
    expect(n).not.toBeNull();
    expect(n!.idCoelsa).toBe("0EWRWEREWRQWERQWERWEQ");
    expect(n!.importe).toBe(126433.46);
    expect(n!.cbuDestino).toBe("0000003149436000708811");
    expect(n!.cbuOrigen).toBe("0000000000000000000001");
    expect(n!.cuitOrigen).toBe("20111111112");
    expect(n!.titularOrigen).toBe("JUAN PEREZ");
    expect(n!.fecha).toBe("2025-12-25T12:10:10-03:00");
    expect(n!.descripcion).toBe("CREDITO POR CREDIN");
    expect(n!.estadoCodigo).toBe("000");
  });

  test("acepta el formato del preview (notification plano)", () => {
    const n = normalizarNotificacion({
      cbu: "0000003149436000708811",
      notification: {
        idCoelsa: "KLOEJWV9JGK6D789QMD0GZ",
        cuitOrigen: "3000000000001",
        cbuOrigen: "0000000000000000000001",
        cuitDestino: "3000000000001",
        cbuDestino: "0000003149436000708811",
        importe: 1000,
      },
    });
    expect(n).not.toBeNull();
    expect(n!.idCoelsa).toBe("KLOEJWV9JGK6D789QMD0GZ");
    expect(n!.importe).toBe(1000);
    expect(n!.descripcion).toBe("Transferencia recibida"); // default
    expect(n!.estadoCodigo).toBe("000"); // default
  });

  test("sin idCoelsa -> null (no se puede deduplicar)", () => {
    const body = structuredClone(NOTIFICACION_BDC);
    body.datos.infoAdicional.idCoelsa = "";
    expect(normalizarNotificacion(body)).toBeNull();
  });

  test("sin CBU destino -> null (no se sabe de quien es)", () => {
    const body = structuredClone(NOTIFICACION_BDC);
    body.datos.infoAdicional.cbuDestino = "";
    expect(normalizarNotificacion(body)).toBeNull();
  });

  test("importe 0, negativo o invalido -> null (nunca acredita)", () => {
    for (const malo of ["0", "-100", "abc", ""]) {
      const body = structuredClone(NOTIFICACION_BDC);
      body.datos.importe = malo;
      expect(normalizarNotificacion(body)).toBeNull();
    }
  });

  test("cuerpo vacio -> null", () => {
    expect(normalizarNotificacion({})).toBeNull();
    expect(normalizarNotificacion(null)).toBeNull();
    expect(normalizarNotificacion(undefined)).toBeNull();
  });
});
