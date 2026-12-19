import { beforeEach, describe, expect, test } from "bun:test";
import { BdcApiError, bank, db, payway, resetAll } from "./helpers/fake-db";
import { Hono } from "hono";

const { requestId } = await import("../src/middleware/security");
const { paywayRoutes } = await import("../src/routes/payway");
const { bdcRoutes } = await import("../src/routes/bdc");
const { webhookRoutes } = await import("../src/routes/webhooks");
const { env } = await import("../src/env");
const { resetRateLimits } = await import("../src/middleware/rate-limit");

const app = new Hono();
app.use("*", requestId);
app.route("/api/payway", paywayRoutes);
app.route("/api/bdc", bdcRoutes);
app.route("/api/webhooks", webhookRoutes);

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

// ---------------------------------------------------------------------------
// Escenario base de un link cobrable de $100 con un metodo habilitado.
// ---------------------------------------------------------------------------
const BANDERA = "11111111-1111-4111-8111-111111111111";

function linkCobrable(opts: { total?: number; parcial?: boolean; yaCobrado?: number } = {}) {
  db.select.cliente_links_pago = () => ({
    data: [
      {
        id: "link-1",
        url: "https://pay.test/p/CODE1",
        cliente_legajo: "LPF-1",
        comercio_id: "com-1",
        comercio_nombre: "Comercio",
        monto: opts.total ?? 100,
        estado: "Activo",
        referencia: "REF",
        expira_en: null,
        pagos_parciales: opts.parcial ?? false,
      },
    ],
  });
  db.select.cliente_links_pago_detalle = () => ({ data: [] });
  db.select.cliente_links_pago_pagos = () => ({
    data: opts.yaCobrado ? [{ monto: opts.yaCobrado, estado: "Aprobado" }] : [],
  });
  db.select.comercio_banderas = (f) =>
    f.id
      ? { data: { metodo_key: "visa-cred", bandera: "Visa" } }
      : { data: [{ id: BANDERA, metodo_key: "visa-cred", estado: "Activo" }] };
  db.select.clientes = () => ({ data: { id: "cli-1" } });
  db.rpc.registrar_pago_payway = () => ({ data: { pago_id: "pago-1" } });
}

const pagoBody = (extra: Record<string, unknown> = {}) => ({
  linkCode: "CODE1",
  paymentToken: "tok_12345678",
  bin: "450799",
  banderaId: BANDERA,
  cardholder: { name: "Ana Perez", email: "ana@example.com" },
  siteTransactionId: "site-txn-0001",
  ...extra,
});

let ipN = 0;
const pagar = (body: Record<string, unknown> = pagoBody()) =>
  post("/api/payway/payments", body, { "x-forwarded-for": `10.9.${++ipN}.1` });

beforeEach(() => {
  resetAll();
  resetRateLimits();
});

// ===========================================================================
describe("cobro con tarjeta: POST /api/payway/payments", () => {
  test("aprobado: cobra el monto del link en centavos y registra la venta", async () => {
    linkCobrable();
    const res = await pagar();
    const json = (await res.json()) as Record<string, unknown>;

    expect(res.status).toBe(200);
    expect(json).toMatchObject({ ok: true, status: "approved", pagoId: "pago-1", amount: 100 });
    expect(json.requestId).toBeTruthy();
    expect(json.paywayPaymentId).toBe("555");

    const enviado = payway.paymentsPosted();
    expect(enviado).toHaveLength(1);
    expect(enviado[0]!.body).toMatchObject({ amount: 10000, currency: "ARS", site_transaction_id: "site-txn-0001" });

    const rpc = db.called("rpc", "registrar_pago_payway")[0]!.payload as Record<string, unknown>;
    expect(rpc).toMatchObject({ p_monto: 100, p_payway_status: "approved", p_cliente_id: "cli-1" });
    // El intento queda cerrado como completado.
    const cierre = db.called("update", "pagos_intentos_payway").pop()!.payload as { row: Record<string, unknown> };
    expect(cierre.row.estado_intento).toBe("completed");
  });

  test("el monto del cliente se ignora si el link no admite pagos parciales", async () => {
    linkCobrable({ total: 100 });
    await pagar(pagoBody({ amount: 1 }));
    expect(payway.paymentsPosted()[0]!.body!.amount).toBe(10000);
  });

  test("un pago parcial se acepta dentro del saldo y se rechaza por encima", async () => {
    linkCobrable({ total: 100, parcial: true, yaCobrado: 60 });
    const ok = await pagar(pagoBody({ amount: 40 }));
    expect(ok.status).toBe(200);
    expect(payway.paymentsPosted()[0]!.body!.amount).toBe(4000);

    resetAll();
    linkCobrable({ total: 100, parcial: true, yaCobrado: 60 });
    const exceso = await pagar(pagoBody({ amount: 40.01, siteTransactionId: "site-txn-0002" }));
    expect(exceso.status).toBe(409);
    expect(payway.calls).toHaveLength(0);
  });

  test("un link ya abonado por completo no vuelve a cobrarse", async () => {
    linkCobrable({ total: 100, yaCobrado: 100 });
    const res = await pagar();
    expect(res.status).toBe(409);
    expect(payway.calls).toHaveLength(0);
  });

  test("rechazado por la pasarela: 402, queda registrado y no acredita", async () => {
    linkCobrable();
    payway.payment = () => ({ status: 200, json: { id: 556, status: "rejected" } });
    const res = await pagar();
    expect(res.status).toBe(402);
    expect(((await res.json()) as { status: string }).status).toBe("rejected");
    expect(db.called("rpc", "registrar_pago_payway")[0]!.payload).toMatchObject({ p_payway_status: "rejected" });
  });

  test("pre_approved se confirma por el mismo monto", async () => {
    linkCobrable();
    payway.payment = () => ({ status: 200, json: { id: 700, status: "pre_approved" } });
    payway.confirm = () => ({ status: 200, json: { id: 700, status: "approved" } });
    const res = await pagar();
    expect(res.status).toBe(200);
    const confirmacion = payway.calls.find((c) => c.method === "PUT" && /\/payments\/700$/.test(c.url));
    expect(confirmacion?.body).toMatchObject({ amount: 10000 });
  });

  test("repetir un intento rechazado devuelve 402 sin volver a la pasarela", async () => {
    linkCobrable();
    db.insert.pagos_intentos_payway = () => ({ error: { code: "23505", message: "dup" } });
    db.select.pagos_intentos_payway = () => ({
      data: {
        site_transaction_id: "site-txn-0001",
        link_id: "link-1",
        pago_id: "pago-9",
        payway_payment_id: "555",
        payway_status: "rejected",
        estado_intento: "completed",
      },
    });
    const res = await pagar();
    const json = (await res.json()) as Record<string, unknown>;
    expect(res.status).toBe(402);
    expect(json).toMatchObject({ ok: false, status: "rejected", replayed: true });
    expect(payway.calls).toHaveLength(0);
  });

  test("repetir un intento aprobado devuelve el mismo resultado sin cobrar de nuevo", async () => {
    linkCobrable();
    db.insert.pagos_intentos_payway = () => ({ error: { code: "23505", message: "dup" } });
    db.select.pagos_intentos_payway = () => ({
      data: {
        site_transaction_id: "site-txn-0001",
        link_id: "link-1",
        pago_id: "pago-9",
        payway_payment_id: "555",
        payway_status: "approved",
        estado_intento: "completed",
      },
    });
    const res = await pagar();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, status: "approved", replayed: true, pagoId: "pago-9" });
    expect(payway.calls).toHaveLength(0);
  });

  test("un intento en curso responde 409 y no toca la pasarela", async () => {
    linkCobrable();
    db.insert.pagos_intentos_payway = () => ({ error: { code: "23505", message: "dup" } });
    db.select.pagos_intentos_payway = () => ({
      data: { site_transaction_id: "site-txn-0001", link_id: "link-1", estado_intento: "in_progress" },
    });
    db.update.pagos_intentos_payway = () => ({ data: [] });
    const res = await pagar();
    expect(res.status).toBe(409);
    expect(((await res.json()) as { status: string }).status).toBe("in_progress");
    expect(payway.calls).toHaveLength(0);
  });

  test("si el registro falla tras cobrar: 202 y queda todo para conciliar", async () => {
    linkCobrable();
    db.rpc.registrar_pago_payway = () => ({ error: { code: "XX000", message: "boom" } });
    const res = await pagar();
    expect(res.status).toBe(202);
    expect(((await res.json()) as { status: string }).status).toBe("pending_reconciliation");
    expect(payway.paymentsPosted()).toHaveLength(1);
    const cierre = db.called("update", "pagos_intentos_payway").pop()!.payload as { row: Record<string, unknown> };
    expect(cierre.row).toMatchObject({ estado_intento: "failed", payway_payment_id: "555" });
  });

  test("sobrecobro: si otro cobro completo el link, se revierte el cargo", async () => {
    linkCobrable();
    db.rpc.registrar_pago_payway = () => ({
      error: { code: "P0001", message: "LINK_SOBRECOBRADO: el link ya tiene 100 aprobado de 100" },
    });
    const res = await pagar();
    const json = (await res.json()) as Record<string, unknown>;
    expect(res.status).toBe(409);
    expect(json.status).toBe("link_already_paid");
    // Devolucion TOTAL del pago creado (sin monto).
    const dev = payway.refunds();
    expect(dev).toHaveLength(1);
    expect(dev[0]!.url).toContain("/payments/555/refunds");
    expect(dev[0]!.body).toEqual({});
    const cierre = db.called("update", "pagos_intentos_payway").pop()!.payload as { row: Record<string, unknown> };
    expect(cierre.row.motivo).toContain("sobrecobro");
  });

  test("fail-closed: si no se puede leer lo ya cobrado, no se cobra", async () => {
    linkCobrable();
    db.select.cliente_links_pago_pagos = () => ({ error: { message: "timeout" } });
    const res = await pagar();
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(payway.calls).toHaveLength(0);
  });

  test("un metodo no habilitado para el link no llega a la pasarela", async () => {
    linkCobrable();
    const res = await pagar(pagoBody({ banderaId: "22222222-2222-4222-8222-222222222222" }));
    expect(res.status).toBe(409);
    expect(payway.calls).toHaveLength(0);
  });

  test("un cuerpo hostil se rechaza con el detalle de los campos", async () => {
    const res = await pagar({ linkCode: "x", bin: "12", siteTransactionId: "s" } as never);
    const json = (await res.json()) as { fields: unknown[] };
    expect(res.status).toBe(400);
    expect(json.fields.length).toBeGreaterThan(0);
  });
});

// ===========================================================================
describe("pago simulado: POST /api/payway/simulate", () => {
  const simBody = (extra: Record<string, unknown> = {}) => ({
    linkCode: "CODE1",
    banderaId: BANDERA,
    cardholder: { name: "Ana Perez", email: "ana@example.com" },
    siteTransactionId: "sim-txn-0001",
    ...extra,
  });
  const simular = (body: Record<string, unknown> = simBody()) => post("/api/payway/simulate", body);

  test("registra la venta aprobada con el monto del link y sin llamar a Payway", async () => {
    linkCobrable();
    const res = await simular(simBody({ amount: 1 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      status: "approved",
      simulated: true,
      amount: 100,
      paywayPaymentId: "SIM-sim-txn-0001",
    });
    expect(payway.calls).toHaveLength(0);
    expect(db.called("rpc", "registrar_pago_payway")[0]!.payload).toMatchObject({
      p_monto: 100,
      p_payway_payment_id: "SIM-sim-txn-0001",
      p_payway_status: "approved",
    });
  });

  test("un metodo no habilitado se rechaza igual que en el cobro real", async () => {
    linkCobrable();
    const res = await simular(simBody({ banderaId: "22222222-2222-4222-8222-222222222222" }));
    expect(res.status).toBe(409);
    expect(db.called("rpc", "registrar_pago_payway")).toHaveLength(0);
  });

  test("un link ya abonado no se simula de nuevo", async () => {
    linkCobrable({ total: 100, yaCobrado: 100 });
    const res = await simular();
    expect(res.status).toBe(409);
  });

  test("repetir el mismo intento devuelve el resultado guardado", async () => {
    linkCobrable();
    db.insert.pagos_intentos_payway = () => ({ error: { code: "23505", message: "dup" } });
    db.select.pagos_intentos_payway = () => ({
      data: { site_transaction_id: "sim-txn-0001", link_id: "link-1", pago_id: "pago-7", payway_payment_id: "SIM-sim-txn-0001", payway_status: "approved", estado_intento: "completed" },
    });
    const res = await simular();
    expect(await res.json()).toMatchObject({ ok: true, replayed: true, pagoId: "pago-7" });
    expect(db.called("rpc", "registrar_pago_payway")).toHaveLength(0);
  });
});

// ===========================================================================
describe("dinero entrante: POST /api/webhooks/bdc", () => {
  const notificacion = (importe: unknown) => ({
    datos: {
      importe,
      fechaMovimiento: "25-12-2025 12:10:10",
      infoAdicional: { idCoelsa: "COELSA-1", cbuDestino: "0000003100000000000001", titular: "ORIGEN SA" },
    },
  });

  beforeEach(() => {
    env.WEBHOOK_SECRET_PHRASE = "frase-del-banco";
  });

  test("sin la frase correcta responde 401 y no acredita", async () => {
    const res = await post("/api/webhooks/bdc", notificacion("100.00"), { "x-secret-phrase": "otra" });
    expect(res.status).toBe(401);
    expect(db.called("rpc", "registrar_deposito_entrante")).toHaveLength(0);
  });

  test("acredita con el importe exacto del banco", async () => {
    db.rpc.registrar_deposito_entrante = () => ({
      data: { estado: "acreditado", legajo: "LPF-1", importe: 126433.46, saldoAnterior: 0, saldoNuevo: 126433.46 },
    });
    const res = await post("/api/webhooks/bdc", notificacion("126.433,46"), { "x-secret-phrase": "frase-del-banco" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, acreditado: true, id_coelsa: "COELSA-1" });
    expect(db.called("rpc", "registrar_deposito_entrante")[0]!.payload).toMatchObject({
      p_id_coelsa: "COELSA-1",
      p_importe: 126433.46,
      p_fecha: "2025-12-25T12:10:10-03:00",
    });
  });

  test("un reintento del banco no vuelve a acreditar", async () => {
    db.rpc.registrar_deposito_entrante = () => ({ data: { estado: "ya_registrado" } });
    const res = await post("/api/webhooks/bdc", notificacion("100"), { "x-secret-phrase": "frase-del-banco" });
    expect(await res.json()).toMatchObject({ ok: true, ya_registrado: true });
  });

  test("un importe ambiguo se rechaza sin acreditar", async () => {
    const res = await post("/api/webhooks/bdc", notificacion("1000.123"), { "x-secret-phrase": "frase-del-banco" });
    expect(res.status).toBe(422);
    expect(db.called("rpc", "registrar_deposito_entrante")).toHaveLength(0);
  });

  test("un error de base responde 500 para que el banco reintente", async () => {
    db.rpc.registrar_deposito_entrante = () => ({ error: { message: "db caida" } });
    const res = await post("/api/webhooks/bdc", notificacion("100"), { "x-secret-phrase": "frase-del-banco" });
    expect(res.status).toBe(500);
  });
});

// ===========================================================================
describe("transferencia saliente: POST /api/bdc/transfers", () => {
  const TOKEN = "jwt-cliente-1";
  const auth = { authorization: `Bearer ${TOKEN}` };

  function reserva(over: Record<string, unknown> = {}) {
    db.users[TOKEN] = { id: "user-1", email: "empresa@example.com" };
    db.select.clientes = (f) =>
      f.correo ? { data: { legajo: "LPF-1" } } : { data: { cuit: "30123456781", cuit_cuil: null } };
    db.select.transactions = () => ({
      data: {
        id_txn: "MOLI0001",
        legajo: "LPF-1",
        tipo: "transferencia",
        ledger_status: "reserved",
        cvu: "0000003100000000000009",
        subcuenta_id: "sub-1",
        monto_operacion: 2500.5,
        destinatario_cuit: "20111111112",
        ...over,
      },
    });
    db.select.subaccounts = () => ({ data: { cbu: "0000003100000000000001", cliente_legajo: "LPF-1" } });
    db.rpc.confirmar_transferencia_bdc = () => ({ data: { ok: true } });
    db.rpc.cancelar_transferencia_bdc = () => ({ data: { ok: true } });
  }

  const enviar = (body: Record<string, unknown> = { originId: "MOLI0001" }) =>
    post("/api/bdc/transfers", body, auth);

  test("sin sesion responde 401", async () => {
    const res = await post("/api/bdc/transfers", { originId: "MOLI0001" });
    expect(res.status).toBe(401);
  });

  test("una transferencia ajena no existe para quien la pide", async () => {
    reserva({ legajo: "LPF-OTRO" });
    const res = await enviar();
    expect(res.status).toBe(404);
    expect(bank.calls).toHaveLength(0);
  });

  test("envia lo reservado (importe y cuentas de la reserva) y contabiliza", async () => {
    reserva();
    bank.createTransfer = async () => ({ statusCode: 0, message: "ok" });
    bank.getTransfer = async () => ({ data: { estado: "COMPLETED" } });
    // El cuerpo intenta imponer otro monto y otro destino: se ignoran.
    const res = await enviar({ originId: "MOLI0001", amount: 999999, to: "otro" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, outcome: "posted" });

    const envio = bank.calls.find((c) => c.fn === "createTransfer")!.arg as {
      originId: string;
      from: { address: string };
      to: { address: string };
      body: { amount: number };
    };
    expect(envio.originId).toBe("MOLI0001");
    expect(envio.body.amount).toBe(2500.5);
    expect(envio.from.address).toBe("0000003100000000000001");
    expect(envio.to.address).toBe("0000003100000000000009");
    expect(db.called("rpc", "confirmar_transferencia_bdc")).toHaveLength(1);
    expect(db.called("rpc", "cancelar_transferencia_bdc")).toHaveLength(0);
  });

  test("una transferencia ya contabilizada no se envia otra vez", async () => {
    reserva({ ledger_status: "posted" });
    const res = await enviar();
    expect(await res.json()).toMatchObject({ ok: true, outcome: "posted" });
    expect(bank.calls).toHaveLength(0);
  });

  test("rechazo definitivo del banco: libera los fondos", async () => {
    reserva();
    bank.createTransfer = async () => {
      throw new BdcApiError("CBU inexistente", 422, 422);
    };
    const res = await enviar();
    expect(res.status).toBe(422);
    expect(db.called("rpc", "cancelar_transferencia_bdc")).toHaveLength(1);
    expect(db.called("rpc", "confirmar_transferencia_bdc")).toHaveLength(0);
  });

  test("error ambiguo y el banco no la tiene: libera los fondos", async () => {
    reserva();
    bank.createTransfer = async () => {
      throw new BdcApiError("timeout", undefined, 504);
    };
    bank.getTransfer = async () => {
      throw new BdcApiError("no existe", undefined, 404);
    };
    const res = await enviar();
    expect(res.status).toBe(422);
    expect(db.called("rpc", "cancelar_transferencia_bdc")).toHaveLength(1);
  });

  test("error ambiguo y no se puede consultar al banco: los fondos quedan retenidos", async () => {
    reserva();
    bank.createTransfer = async () => {
      throw new BdcApiError("timeout", undefined, 504);
    };
    bank.getTransfer = async () => {
      throw new BdcApiError("caido", undefined, 503);
    };
    const res = await enviar();
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ ok: true, outcome: "pending" });
    expect(db.called("rpc", "cancelar_transferencia_bdc")).toHaveLength(0);
    expect(db.called("rpc", "confirmar_transferencia_bdc")).toHaveLength(0);
  });

  test("error ambiguo pero el banco SI la tiene: se contabiliza sin reenviar", async () => {
    reserva();
    bank.createTransfer = async () => {
      throw new BdcApiError("respuesta perdida", undefined, 504);
    };
    bank.getTransfer = async () => ({ data: { estado: "COMPLETED" } });
    const res = await enviar();
    expect(res.status).toBe(200);
    expect(bank.calls.filter((c) => c.fn === "createTransfer")).toHaveLength(1);
    expect(db.called("rpc", "confirmar_transferencia_bdc")).toHaveLength(1);
  });

  test("si el dinero salio pero falla la contabilidad, nunca se liberan los fondos", async () => {
    reserva();
    bank.createTransfer = async () => ({ statusCode: 0 });
    bank.getTransfer = async () => ({ data: { estado: "COMPLETED" } });
    db.rpc.confirmar_transferencia_bdc = () => ({ error: { message: "db caida" } });
    const res = await enviar();
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.outcome).toBe("posted");
    expect(json.ledgerError).toBeTruthy();
    expect(db.called("rpc", "cancelar_transferencia_bdc")).toHaveLength(0);
  });
});

// ===========================================================================
describe("CVU real: /api/bdc/check-alias y /api/bdc/assign-cvu", () => {
  const TOKEN = "jwt-operador";
  const auth = { authorization: `Bearer ${TOKEN}` };
  const asignar = {
    cuit: "30123456781",
    alias: "mi.empresa.cvu",
    titularNombre: "Mi Empresa SA",
    tipo: "Operativa",
    idempotencyKey: "clave-idempotente-1",
    legajo: "LPJ-30123456781",
  };

  beforeEach(() => {
    db.users[TOKEN] = { id: "op-1", email: "op@molipay.com" };
    db.users["jwt-sin-permiso"] = { id: "op-2", email: "x@molipay.com" };
    db.userRpc.has_permission = () => ({ data: true });
  });

  const cuenta = {
    data: { accountId: "acc-1", accountLabel: "mi.empresa.cvu", accountRouting: [{ addressType: "CBU", address: "0000003100000000000077" }] },
  };

  test("sin sesion o sin permiso no se crea nada", async () => {
    expect((await post("/api/bdc/assign-cvu", asignar)).status).toBe(401);

    db.userRpc.has_permission = () => ({ data: false });
    const res = await post("/api/bdc/assign-cvu", asignar, auth);
    expect(res.status).toBe(403);
    expect(bank.calls).toHaveLength(0);
  });

  test("crea la sub-cuenta en el banco y devuelve el CVU emitido", async () => {
    bank.createSubAccount = async () => cuenta;
    const res = await post("/api/bdc/assign-cvu", asignar, auth);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, cvu: "0000003100000000000077", alias: "mi.empresa.cvu", stub: false });
    const enviado = bank.calls[0]!.arg as { originId: string; owner: { personId: string }; label: string };
    expect(enviado.originId).toMatch(/^CVU[0-9a-f]{19}$/);
    expect(enviado.owner.personId).toBe("30123456781");
    expect(enviado.label).toBe("mi.empresa.cvu");
  });

  test("la misma clave de idempotencia produce el mismo originId (no duplica cuentas)", async () => {
    bank.createSubAccount = async () => cuenta;
    await post("/api/bdc/assign-cvu", asignar, auth);
    await post("/api/bdc/assign-cvu", asignar, auth);
    await post("/api/bdc/assign-cvu", { ...asignar, idempotencyKey: "otra-clave-distinta" }, auth);
    const ids = bank.calls.map((c) => (c.arg as { originId: string }).originId);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  test("traduce los errores del banco a codigos del backoffice", async () => {
    bank.createSubAccount = async () => {
      throw new BdcApiError("el alias ya existe", undefined, 409);
    };
    const res = await post("/api/bdc/assign-cvu", asignar, auth);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, code: "alias_taken" });
  });

  test("si el banco no devuelve CVU no se informa exito", async () => {
    bank.createSubAccount = async () => ({ data: {} });
    const res = await post("/api/bdc/assign-cvu", asignar, auth);
    expect(res.status).toBe(502);
  });

  test("check-alias: libre si el banco responde 404, ocupado si resuelve una cuenta", async () => {
    bank.accountInfo = async () => {
      throw new BdcApiError("no existe", undefined, 404);
    };
    expect(await (await post("/api/bdc/check-alias", { alias: "alias.libre" }, auth)).json()).toEqual({ ok: true, disponible: true });

    bank.accountInfo = async () => ({ data: { owners: [{ id: "30111111112" }] } });
    expect(await (await post("/api/bdc/check-alias", { alias: "alias.tomado" }, auth)).json()).toMatchObject({
      ok: true,
      disponible: false,
    });
  });

  test("un alias con formato invalido se rechaza antes de consultar al banco", async () => {
    const res = await post("/api/bdc/check-alias", { alias: "no valido!" }, auth);
    expect(res.status).toBe(400);
    expect(bank.calls).toHaveLength(0);
  });
});
