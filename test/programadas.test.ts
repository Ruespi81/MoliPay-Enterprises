import { describe, expect, test } from "bun:test";

process.env.NODE_ENV = "test";
process.env.PAYWAY_BASE_URL = "https://api-sandbox.payway.com.ar/api/v2";
process.env.PAYWAY_API_KEY_PCI = "test_pci_key_0123456789";
process.env.PAYWAY_API_KEY_PUBLIC = "test_public_key";
process.env.PAYWAY_SITE_ID = "test-site";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test_service_role_key_0123456789";
process.env.CORS_ALLOWED_ORIGINS = "http://localhost:3000";

const { argentinaNow, isScheduledDue } = await import(
  "../src/lib/programadas"
);

// ---------------------------------------------------------------------------
// Zona horaria: si esto esta mal, la transferencia sale el dia/hora equivocado.
// ---------------------------------------------------------------------------
describe("argentinaNow (UTC-3, sin horario de verano)", () => {
  test("12:00 UTC -> 09:00 del mismo dia en Argentina", () => {
    expect(argentinaNow(new Date("2026-10-14T12:00:00Z"))).toEqual({
      fecha: "2026-10-14",
      hora: "09:00:00",
    });
  });

  test("02:30 UTC -> 23:30 del dia ANTERIOR en Argentina", () => {
    expect(argentinaNow(new Date("2026-10-14T02:30:00Z"))).toEqual({
      fecha: "2026-10-13",
      hora: "23:30:00",
    });
  });

  test("03:00 UTC -> 00:00 del mismo dia (borde de medianoche)", () => {
    expect(argentinaNow(new Date("2026-10-14T03:00:00Z"))).toEqual({
      fecha: "2026-10-14",
      hora: "00:00:00",
    });
  });

  test("23:59:59 UTC -> 20:59:59 del mismo dia", () => {
    expect(argentinaNow(new Date("2026-10-14T23:59:59Z"))).toEqual({
      fecha: "2026-10-14",
      hora: "20:59:59",
    });
  });
});

// ---------------------------------------------------------------------------
// Regla de "vencida": decide SI se manda la plata.
// ---------------------------------------------------------------------------
describe("isScheduledDue", () => {
  const ahora = { fecha: "2026-10-14", hora: "10:00:00" };

  test("misma fecha, hora anterior -> vencida", () => {
    expect(isScheduledDue({ fecha_envio: "2026-10-14", hora_envio: "09:55:00" }, ahora)).toBe(true);
  });

  test("misma fecha, misma hora exacta -> vencida (se manda)", () => {
    expect(isScheduledDue({ fecha_envio: "2026-10-14", hora_envio: "10:00:00" }, ahora)).toBe(true);
  });

  test("misma fecha, un segundo antes -> vencida", () => {
    expect(isScheduledDue({ fecha_envio: "2026-10-14", hora_envio: "09:59:59" }, ahora)).toBe(true);
  });

  test("misma fecha, un segundo despues -> NO vencida todavia", () => {
    expect(isScheduledDue({ fecha_envio: "2026-10-14", hora_envio: "10:00:01" }, ahora)).toBe(false);
  });

  test("fecha de ayer (quedo pendiente) -> vencida", () => {
    expect(isScheduledDue({ fecha_envio: "2026-10-13", hora_envio: "23:00:00" }, ahora)).toBe(true);
  });

  test("fecha de mañana -> NO vencida", () => {
    expect(isScheduledDue({ fecha_envio: "2026-10-15", hora_envio: "00:01:00" }, ahora)).toBe(false);
  });

  test("sin fecha -> no se manda", () => {
    expect(isScheduledDue({ fecha_envio: null, hora_envio: "10:00:00" }, ahora)).toBe(false);
  });

  test("soporta hora con milisegundos/segundos crudos de la base", () => {
    expect(isScheduledDue({ fecha_envio: "2026-10-14", hora_envio: "09:55:00.123" }, ahora)).toBe(true);
  });
});
