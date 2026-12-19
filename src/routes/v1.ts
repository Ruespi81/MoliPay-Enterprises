import { Hono, type Context } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { env } from "../env";
import { supabaseAdmin } from "../supabase";
import { errorApi } from "../middleware/api-auth";
import { requestId } from "../middleware/security";
import { resolveLink } from "../lib/link-resolver";
import { paywayRoutes } from "./payway";
import { sha256Hex } from "../lib/api-crypto";
import { getBdcAccountInfo } from "../lib/bdc-client";
import { sendReservedTransfer } from "../lib/bdc-transfer-exec";

/**
 * API publica /v1 para clientes. Llega ya autenticada por `apiAuth`: el
 * cliente y el ambiente salen de la llave validada, nunca del request. Las
 * operaciones de cobro usan un comercio del cliente: el que se indique en
 * `comercio_id` (si es suyo) o el principal.
 *
 * Sandbox (mp_test_): respuestas simuladas. No toca saldos, ledger ni Payway.
 * Los cobros simulados disparan los webhooks de Sandbox para probar la
 * integracion de punta a punta.
 *
 * Produccion (mp_live_): datos y operaciones reales, con las mismas reglas que
 * el portal (las RPCs de la base son la frontera).
 */

export const v1Routes = new Hono<AppEnv>();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function esSandbox(c: Context<AppEnv>) {
  return c.get("api").ambiente === "Homologacion";
}

function ok(c: Context<AppEnv>, datos: unknown, http = 200) {
  return c.json({ ok: true, datos, sandbox: esSandbox(c), request_id: c.get("requestId") }, http as 200);
}

/** Body JSON validado con zod (el body crudo ya lo leyo `apiAuth` para la firma). */
function leerBody<T extends z.ZodType>(c: Context<AppEnv>, schema: T):
  { ok: true; data: z.output<T> } | { ok: false; res: Response } {
  let json: unknown;
  try {
    json = JSON.parse(c.get("apiBody") || "{}");
  } catch {
    return { ok: false, res: errorApi(c, 400, "INVALID_JSON", "El body no es JSON válido") };
  }
  const r = schema.safeParse(json);
  if (!r.success) {
    return {
      ok: false,
      res: errorApi(c, 400, "INVALID_REQUEST", "Datos incompletos o con formato inválido", {
        campos: r.error.issues.map((i) => ({ campo: i.path.join("."), problema: i.message })),
      }),
    };
  }
  return { ok: true, data: r.data };
}

/** Error de una RPC de negocio -> respuesta de la API. */
function errorRpc(c: Context<AppEnv>, e: { message: string; code?: string }) {
  if (e.code === "P0002") return errorApi(c, 404, "NOT_FOUND", e.message);
  if (e.code === "42501") return errorApi(c, 403, "FORBIDDEN", e.message);
  if (e.code === "P0001" || e.code === "22023" || e.code === "23514") return errorApi(c, 422, "UNPROCESSABLE", e.message);
  console.error(`[v1] rpc: ${e.code ?? ""} ${e.message}`);
  return errorApi(c, 500, "INTERNAL", "Error interno");
}

/** Comercio para operar: el pedido (si es del cliente) o el principal. */
function comercioDe(c: Context<AppEnv>, pedido?: string):
  { ok: true; id: string } | { ok: false; res: Response } {
  const ctx = c.get("api");
  if (pedido && !ctx.comercioIds.includes(pedido)) {
    return { ok: false, res: errorApi(c, 404, "MERCHANT_NOT_FOUND", "El comercio no pertenece a tu cuenta") };
  }
  const id = pedido ?? ctx.comercioId;
  if (!id) return { ok: false, res: errorApi(c, 409, "NO_MERCHANT", "Tu cuenta no tiene un comercio habilitado para cobrar") };
  return { ok: true, id };
}

function idSandbox(prefijo: string) {
  return `${prefijo}_test_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
}

function codigoDeUrl(url: string | null): string | null {
  const m = (url ?? "").match(/\/p\/([A-Za-z0-9_-]+)\/?$/);
  return m ? m[1]! : null;
}

// ---------------------------------------------------------------------------
// Conexion: verifica la credencial y muestra a que cuenta y ambiente pertenece.
// ---------------------------------------------------------------------------
v1Routes.get("/ping", async (c) => {
  const ctx = c.get("api");
  const { data: cliente } = await supabaseAdmin
    .from("clientes")
    .select("nombre, nombre_fantasia, cuit")
    .eq("legajo", ctx.legajo)
    .maybeSingle();
  const cl = cliente as { nombre: string | null; nombre_fantasia: string | null; cuit: string | null } | null;
  return ok(c, {
    ok: true,
    ambiente: ctx.ambiente === "Produccion" ? "produccion" : "homologacion",
    cuenta: {
      legajo: ctx.legajo,
      nombre: cl?.nombre_fantasia || cl?.nombre || null,
      cuit: cl?.cuit ?? null,
      comercios: ctx.comercioIds.length,
      comercio_principal: ctx.comercioId,
    },
    hora_servidor: new Date().toISOString(),
  });
});

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------
v1Routes.get("/balances", async (c) => {
  if (esSandbox(c)) {
    return ok(c, [
      { subcuenta_id: idSandbox("sub"), nombre: "Operativa", tipo: "Operativa", estado: "Activa", cvu: "0000003100000000000001",
        moneda: "ARS", saldo_disponible: 150000, saldo_retenido: 0 },
    ]);
  }
  const { data, error } = await supabaseAdmin
    .from("subaccounts")
    .select("id, nombre, tipo, estado, cbu, subaccount_balances(saldo_disponible, saldo_retenido)")
    .eq("cliente_legajo", c.get("api").legajo)
    .order("created_at");
  if (error) return errorRpc(c, error);
  return ok(c, (data ?? []).map((s) => {
    const b = (Array.isArray(s.subaccount_balances) ? s.subaccount_balances[0] : s.subaccount_balances) as
      { saldo_disponible: number; saldo_retenido: number } | null;
    return {
      subcuenta_id: s.id, nombre: s.nombre, tipo: s.tipo, estado: s.estado, cvu: s.cbu, moneda: "ARS",
      saldo_disponible: Number(b?.saldo_disponible ?? 0), saldo_retenido: Number(b?.saldo_retenido ?? 0),
    };
  }));
});

let estadosCache: Map<number, string> | null = null;
async function estadosMovimiento(): Promise<Map<number, string>> {
  if (estadosCache) return estadosCache;
  const { data } = await supabaseAdmin.from("estados_movimiento").select("id, codigo");
  estadosCache = new Map((data ?? []).map((e: { id: number; codigo: string }) => [e.id, e.codigo]));
  return estadosCache;
}

const COLS_TX = "id, id_txn, tipo, fecha, monto_operacion, comision, impuesto, monto_cobrado, bandera, cuotas, site_transaction_id, subcuenta_id, cvu, estado_id";

type FilaTx = {
  id: string; id_txn: string; tipo: string; fecha: string; monto_operacion: number; comision: number;
  impuesto: number; monto_cobrado: number; bandera: string | null; cuotas: number | null;
  site_transaction_id: string | null; subcuenta_id: string | null; cvu: string | null; estado_id: number | null;
};

async function mapTx(t: FilaTx) {
  const est = await estadosMovimiento();
  return {
    id: t.id, id_txn: t.id_txn, tipo: t.tipo, fecha: t.fecha, estado: t.estado_id != null ? est.get(t.estado_id) ?? null : null,
    monto: Number(t.monto_operacion), comision: Number(t.comision ?? 0), impuesto: Number(t.impuesto ?? 0),
    bandera: t.bandera, cuotas: t.cuotas, site_transaction_id: t.site_transaction_id,
    subcuenta_id: t.subcuenta_id, cbu_cvu: t.cvu,
  };
}

v1Routes.get("/transactions", async (c) => {
  const limite = Math.min(Math.max(Number(c.req.query("limite") ?? 50) || 50, 1), 100);
  if (esSandbox(c)) {
    const ahora = Date.now();
    return ok(c, {
      movimientos: Array.from({ length: Math.min(limite, 3) }, (_, i) => ({
        id: idSandbox("tx"), id_txn: `TEST-${1000 + i}`, tipo: i === 2 ? "transferencia" : "tarjeta",
        fecha: new Date(ahora - i * 3_600_000).toISOString(), estado: "APROBADO",
        monto: [12500, 8300, 4000][i], comision: 0, impuesto: 0, bandera: i === 2 ? null : "Visa", cuotas: 1,
        site_transaction_id: null, subcuenta_id: null, cbu_cvu: null,
      })),
      siguiente: null,
    });
  }
  let q = supabaseAdmin.from("transactions").select(COLS_TX).eq("legajo", c.get("api").legajo);
  const desde = c.req.query("desde");
  const hasta = c.req.query("hasta");
  const tipo = c.req.query("tipo");
  // Cursor `fecha|id`: con solo la fecha se perdian los movimientos que
  // compartian el mismo instante que el ultimo de la pagina.
  const [antesFecha, antesId] = (c.req.query("antes") ?? "").split("|");
  if (desde && !isNaN(Date.parse(desde))) q = q.gte("fecha", desde);
  if (hasta && !isNaN(Date.parse(hasta))) q = q.lte("fecha", hasta);
  if (tipo && /^[a-z_]{2,40}$/.test(tipo)) q = q.eq("tipo", tipo);
  if (antesFecha && !isNaN(Date.parse(antesFecha))) {
    const f = new Date(antesFecha).toISOString();
    q = antesId && UUID.test(antesId)
      ? q.or(`fecha.lt."${f}",and(fecha.eq."${f}",id.lt.${antesId})`)
      : q.lt("fecha", f);
  }
  const { data, error } = await q
    .order("fecha", { ascending: false })
    .order("id", { ascending: false })
    .limit(limite + 1);
  if (error) return errorRpc(c, error);
  const filas = (data ?? []) as FilaTx[];
  const pagina = filas.slice(0, limite);
  const ultimo = pagina[pagina.length - 1];
  return ok(c, {
    movimientos: await Promise.all(pagina.map(mapTx)),
    siguiente: filas.length > limite && ultimo ? `${new Date(ultimo.fecha).toISOString()}|${ultimo.id}` : null,
  });
});

v1Routes.get("/transactions/:id", async (c) => {
  const id = c.req.param("id");
  if (esSandbox(c)) {
    return ok(c, { id, id_txn: "TEST-1000", tipo: "tarjeta", fecha: new Date().toISOString(), estado: "APROBADO",
      monto: 12500, comision: 0, impuesto: 0, bandera: "Visa", cuotas: 1, site_transaction_id: null,
      subcuenta_id: null, cbu_cvu: null });
  }
  let q = supabaseAdmin.from("transactions").select(COLS_TX).eq("legajo", c.get("api").legajo);
  q = UUID.test(id) ? q.eq("id", id) : q.eq("id_txn", id.slice(0, 64));
  const { data, error } = await q.maybeSingle();
  if (error) return errorRpc(c, error);
  if (!data) return errorApi(c, 404, "NOT_FOUND", "Movimiento inexistente");
  return ok(c, await mapTx(data as FilaTx));
});

// ---------------------------------------------------------------------------
// Links de pago
// ---------------------------------------------------------------------------
v1Routes.get("/checkout/links", async (c) => {
  if (esSandbox(c)) return ok(c, []);
  const limite = Math.min(Math.max(Number(c.req.query("limite") ?? 50) || 50, 1), 100);
  const { data, error } = await supabaseAdmin
    .from("cliente_links_pago")
    .select("id, url, comercio_id, monto, estado, referencia, expira_en, pagos_parciales, vistas, pagos, created_at")
    .eq("cliente_legajo", c.get("api").legajo)
    .order("created_at", { ascending: false })
    .limit(limite);
  if (error) return errorRpc(c, error);
  return ok(c, (data ?? []).map((l) => ({ ...l, codigo: codigoDeUrl(l.url), monto: Number(l.monto ?? 0) })));
});

v1Routes.get("/checkout/links/:id", async (c) => {
  const id = c.req.param("id");
  if (esSandbox(c)) {
    const codigo = "LP-TEST1234";
    return ok(c, { id, codigo, url: `${env.PUBLIC_PAY_URL.replace(/\/+$/, "")}/p/${codigo}`, comercio_id: null,
      monto: 15000, estado: "Activo", referencia: "FACT-0034", expira_en: null, pagos_parciales: false,
      vistas: 3, pagos: 1, created_at: new Date().toISOString(),
      items: [{ nombre: "Cuota noviembre", cantidad: 1, precio_unitario: 15000 }],
      cobros: [{ id: idSandbox("pay"), monto: 15000, estado: "Aprobado", cuotas: 1, metodo: "visa-cred",
        site_transaction_id: "ORD-2026-000123", fecha: new Date().toISOString() }] });
  }
  if (!UUID.test(id)) return errorApi(c, 400, "INVALID_REQUEST", "id debe ser un UUID");
  const { data: link, error } = await supabaseAdmin
    .from("cliente_links_pago")
    .select("id, url, comercio_id, monto, estado, referencia, notas, expira_en, pagos_parciales, vistas, pagos, created_at")
    .eq("id", id)
    .eq("cliente_legajo", c.get("api").legajo)
    .maybeSingle();
  if (error) return errorRpc(c, error);
  if (!link) return errorApi(c, 404, "NOT_FOUND", "El link no existe o no es de tu cuenta");
  const [items, cobros] = await Promise.all([
    supabaseAdmin
      .from("cliente_links_pago_detalle")
      .select("producto_nombre, cantidad, precio_unitario")
      .eq("link_id", id),
    supabaseAdmin
      .from("cliente_links_pago_pagos")
      .select("id, monto, estado, cuotas, metodo, site_transaction_id, created_at")
      .eq("link_id", id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  if (items.error) return errorRpc(c, items.error);
  if (cobros.error) return errorRpc(c, cobros.error);
  return ok(c, {
    ...link,
    codigo: codigoDeUrl(link.url),
    monto: Number(link.monto ?? 0),
    items: (items.data ?? []).map((i) => ({
      nombre: i.producto_nombre, cantidad: Number(i.cantidad), precio_unitario: Number(i.precio_unitario),
    })),
    cobros: (cobros.data ?? []).map((p) => ({
      id: p.id, monto: Number(p.monto), estado: p.estado, cuotas: p.cuotas, metodo: p.metodo,
      site_transaction_id: p.site_transaction_id, fecha: p.created_at,
    })),
  });
});

const itemSchema = z.object({
  nombre: z.string().trim().min(1).max(200),
  cantidad: z.number().int().min(1).max(10000),
  precio_unitario: z.number().positive().max(1_000_000_000),
});
const crearLinkSchema = z.object({
  items: z.array(itemSchema).min(1).max(50),
  referencia: z.string().max(120).optional(),
  notas: z.string().max(500).optional(),
  expira_en: z.iso.datetime({ offset: true }).optional(),
  pagos_parciales: z.boolean().optional(),
  comercio_id: z.string().uuid().optional(),
});

v1Routes.post("/checkout/links", async (c) => {
  const b = leerBody(c, crearLinkSchema);
  if (!b.ok) return b.res;
  const monto = b.data.items.reduce((a, i) => a + i.cantidad * i.precio_unitario, 0);
  if (esSandbox(c)) {
    const codigo = `LP-TEST${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
    return ok(c, { id: idSandbox("link"), codigo, url: `${env.PUBLIC_PAY_URL.replace(/\/+$/, "")}/p/${codigo}`,
      monto: Math.round(monto * 100) / 100, estado: "Activo", referencia: b.data.referencia ?? null,
      expira_en: b.data.expira_en ?? null, pagos_parciales: b.data.pagos_parciales ?? false, items: b.data.items }, 201);
  }
  const comercio = comercioDe(c, b.data.comercio_id);
  if (!comercio.ok) return comercio.res;
  const { data, error } = await supabaseAdmin.rpc("api_v1_crear_link", {
    p_comercio_id: comercio.id,
    p_items: b.data.items,
    p_referencia: b.data.referencia ?? null,
    p_notas: b.data.notas ?? null,
    p_expira: b.data.expira_en ?? null,
    p_url_base: env.PUBLIC_PAY_URL,
    p_pagos_parciales: b.data.pagos_parciales ?? false,
  });
  if (error) return errorRpc(c, error);
  return ok(c, data, 201);
});

v1Routes.delete("/checkout/links/:id", async (c) => {
  const id = c.req.param("id");
  if (esSandbox(c)) return ok(c, { id, estado: "Cancelado" });
  if (!UUID.test(id)) return errorApi(c, 400, "INVALID_REQUEST", "id debe ser un UUID");
  const { data, error } = await supabaseAdmin.rpc("api_v1_anular_link", { p_legajo: c.get("api").legajo, p_link_id: id });
  if (error) return errorRpc(c, error);
  return ok(c, data);
});

// ---------------------------------------------------------------------------
// Pagos: cobra un link con un token de tarjeta generado en el navegador con el
// SDK de Payway (la tarjeta nunca pasa por este backend).
// ---------------------------------------------------------------------------
const pagoSchema = z.object({
  link_codigo: z.string().min(1).max(128),
  payment_token: z.string().min(8).max(512),
  bin: z.string().regex(/^\d{6}$/),
  bandera_id: z.string().uuid().optional(),
  installments: z.number().int().min(1).max(24).default(1),
  amount: z.number().positive().optional(),
  site_transaction_id: z.string().min(8).max(40),
  cardholder: z.object({
    name: z.string().min(2).max(120),
    email: z.string().email().max(200),
    identification: z.object({ type: z.enum(["dni", "cuil", "cuit", "pass"]), number: z.string().min(5).max(32) }).optional(),
  }),
});

// Puente al flujo de cobro existente (/api/payway/payments), con request id.
const puentePagos = new Hono<AppEnv>();
puentePagos.use("*", requestId);
puentePagos.route("/", paywayRoutes);

v1Routes.post("/payments/execute", async (c) => {
  const b = leerBody(c, pagoSchema);
  if (!b.ok) return b.res;
  const ctx = c.get("api");

  if (esSandbox(c)) {
    // Token que empieza con "tok_rechazo" simula un rechazo; cualquier otro, aprobado.
    const aprobado = !b.data.payment_token.startsWith("tok_rechazo");
    const pago = {
      pago_id: idSandbox("pay"), link_codigo: b.data.link_codigo, estado: aprobado ? "approved" : "rejected",
      monto: b.data.amount ?? 1000, cuotas: b.data.installments, site_transaction_id: b.data.site_transaction_id,
      ticket: aprobado ? "000123" : null, card_authorization_code: aprobado ? "TEST01" : null,
    };
    await supabaseAdmin.rpc("webhook_encolar_sandbox", {
      p_legajo: ctx.legajo,
      p_evento: aprobado ? "cobro.aprobado" : "cobro.rechazado",
      p_datos: { ...pago, estado: aprobado ? "Aprobado" : "Rechazado", fecha: new Date().toISOString() },
    });
    return ok(c, pago, aprobado ? 201 : 402);
  }

  const link = await resolveLink(b.data.link_codigo);
  if (!link.ok || !link.link.comercioId || !ctx.comercioIds.includes(link.link.comercioId)) {
    return errorApi(c, 404, "LINK_NOT_FOUND", link.ok ? "El link no pertenece a tu cuenta" : link.message);
  }
  const res = await puentePagos.request("/payments", {
    method: "POST",
    headers: { "content-type": "application/json", "x-request-id": c.get("requestId") },
    body: JSON.stringify({
      linkCode: b.data.link_codigo,
      paymentToken: b.data.payment_token,
      bin: b.data.bin,
      banderaId: b.data.bandera_id,
      cardholder: b.data.cardholder,
      installments: b.data.installments,
      amount: b.data.amount,
      siteTransactionId: b.data.site_transaction_id,
    }),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  // Se devuelve lo que decidio el flujo de cobro, sin el detalle crudo de la pasarela.
  const { debug: _debug, detalle: _detalle, stack: _stack, ...publico } = json;
  return c.json({ ...publico, sandbox: false, request_id: c.get("requestId") }, res.status as 200);
});

// ---------------------------------------------------------------------------
// Transferencias salientes (deshabilitadas por defecto en Produccion)
//
// Mismo circuito que el portal: reservar (saldo, comision, impuestos, limite
// mensual y reglas de compliance en la base) -> enviar a BDC -> contabilizar.
// Antes se usaba registrar_transferencia_externa, que debitaba el saldo y
// marcaba la operacion aprobada sin pedirle nada al banco.
//
// Exige `Idempotency-Key`: el TXID sale de la llave + esa clave, asi un
// reintento (timeout, red) devuelve la misma transferencia y nunca envia dos.
// ---------------------------------------------------------------------------
const transferSchema = z.object({
  subcuenta_id: z.string().uuid(),
  cbu_cvu: z.string().regex(/^\d{22}$/, "cbu_cvu debe tener 22 dígitos"),
  monto: z.number().positive().max(1_000_000_000).refine((n) => Math.round(n * 100) === n * 100, "máximo 2 decimales"),
  concepto: z.string().max(100).optional(),
});

type ReservaApi = {
  ok: boolean;
  motivo?: string;
  ya_registrada?: boolean;
  id_txn: string;
  ledger_status?: string;
  monto?: number;
  comision?: number;
  impuesto?: number;
  tax_amount?: number;
  total?: number;
};

const digitos = (v?: string | null) => (v ?? "").replace(/\D/g, "");

v1Routes.post("/transfers/outbound", async (c) => {
  const idemKey = c.req.header("idempotency-key")?.trim() ?? "";
  if (!/^[A-Za-z0-9_.:-]{8,64}$/.test(idemKey)) {
    return errorApi(c, 400, "IDEMPOTENCY_KEY_REQUIRED",
      "Mandá el header Idempotency-Key (8 a 64 caracteres) para poder reintentar sin duplicar la transferencia");
  }
  const b = leerBody(c, transferSchema);
  if (!b.ok) return b.res;
  if (esSandbox(c)) {
    return ok(c, { ok: true, id_txn: `EXT-TEST${crypto.randomUUID().slice(0, 8).toUpperCase()}`, estado: "APROBADO",
      monto: b.data.monto, comision: 0, impuesto: 0, total_debitado: b.data.monto }, 201);
  }
  const ctx = c.get("api");

  // La subcuenta tiene que ser del cliente de la llave (nunca se confia en el body).
  const { data: sub, error: eSub } = await supabaseAdmin
    .from("subaccounts")
    .select("id, cbu, cliente_legajo")
    .eq("id", b.data.subcuenta_id)
    .maybeSingle();
  if (eSub) return errorRpc(c, eSub);
  if (!sub || sub.cliente_legajo !== ctx.legajo) {
    return errorApi(c, 404, "SUBACCOUNT_NOT_FOUND", "La subcuenta no existe o no es de tu cuenta");
  }
  const { data: cli } = await supabaseAdmin
    .from("clientes")
    .select("cuit, cuit_cuil")
    .eq("legajo", ctx.legajo)
    .maybeSingle();
  const cbuOrigen = digitos(sub.cbu);
  const cuitOrigen = digitos(cli?.cuit) || digitos(cli?.cuit_cuil);
  if (!cbuOrigen || !cuitOrigen) {
    return errorApi(c, 409, "ACCOUNT_NOT_READY", "La subcuenta o el cliente no tienen CBU/CUIT cargado");
  }

  let titular: { cuit: string; nombre: string | null; banco: string | null };
  try {
    const info = await getBdcAccountInfo(b.data.cbu_cvu);
    const owner = info.data?.owners?.[0];
    titular = {
      cuit: digitos(owner?.id),
      nombre: owner?.displayName ?? null,
      banco: (info.data as { entityRouting?: { name?: string } } | undefined)?.entityRouting?.name ?? null,
    };
  } catch {
    return errorApi(c, 502, "BANK_UNAVAILABLE",
      "No se pudo validar la cuenta destino con el banco. Reintentá con la misma Idempotency-Key.");
  }
  if (!titular.cuit) return errorApi(c, 422, "INVALID_DESTINATION", "La cuenta destino no existe o no tiene titular");

  const originId = `API${sha256Hex(`${ctx.apiKeyId}:${idemKey}`).slice(0, 19)}`;
  const { data: res, error: eRes } = await supabaseAdmin.rpc("reservar_transferencia_servicio", {
    p_subcuenta_origen: sub.id,
    p_origin_id: originId,
    p_destinatario_cbu: b.data.cbu_cvu,
    p_monto: b.data.monto,
    p_destinatario_cuit: titular.cuit,
    p_destinatario_nombre: titular.nombre,
    p_destinatario_banco: titular.banco,
  });
  if (eRes) return errorRpc(c, eRes);
  const reserva = res as ReservaApi;
  if (reserva.ok === false) {
    return errorApi(c, 422, "TRANSFER_REJECTED", reserva.motivo ?? "La transferencia fue rechazada", { id_txn: originId });
  }
  if (reserva.ya_registrada && Number(reserva.monto) !== b.data.monto) {
    return errorApi(c, 409, "IDEMPOTENCY_CONFLICT", "Esa Idempotency-Key ya se usó para otra transferencia", {
      id_txn: originId,
    });
  }
  const resumen = {
    id_txn: originId,
    monto: Number(reserva.monto ?? b.data.monto),
    comision: Number(reserva.comision ?? 0),
    impuesto: Number(reserva.impuesto ?? 0) + Number(reserva.tax_amount ?? 0),
    total_debitado: Number(reserva.total ?? b.data.monto),
  };
  if (reserva.ledger_status === "posted") return ok(c, { ...resumen, estado: "APROBADO" }, 200);
  if (reserva.ledger_status === "reversed") {
    return errorApi(c, 422, "TRANSFER_REJECTED", "La transferencia fue rechazada por el banco", { id_txn: originId });
  }

  const envio = await sendReservedTransfer(
    {
      originId,
      from: { address: cbuOrigen, owner: { personId: cuitOrigen } },
      to: { address: b.data.cbu_cvu, owner: { personId: titular.cuit } },
      body: { amount: b.data.monto, description: b.data.concepto?.trim() || "Transferencia MoliPay" },
    },
    { retry: Boolean(reserva.ya_registrada) },
  );
  if (envio.outcome === "rejected") {
    return errorApi(c, 422, "TRANSFER_REJECTED", envio.message, { id_txn: originId });
  }
  if (envio.outcome === "pending") {
    // Fondos retenidos: la conciliacion la resuelve sola. Consultar con GET /v1/transactions/:id_txn.
    return ok(c, { ...resumen, estado: "PENDIENTE", mensaje: envio.message }, 202);
  }
  return ok(c, { ...resumen, estado: "APROBADO", estado_banco: envio.bdcStatus || null }, 201);
});

// ---------------------------------------------------------------------------
// Contracargos
// ---------------------------------------------------------------------------
v1Routes.get("/chargebacks", async (c) => {
  if (esSandbox(c)) {
    return ok(c, [{ id: idSandbox("cb"), importe: 4000, estado: "Abierto", estado_recupero: "Retención programada",
      marca: "Visa", motivo: "Desconocimiento de compra", site_transaction_id: "TEST-1000",
      fecha_venta: new Date(Date.now() - 86_400_000 * 3).toISOString(), fecha_limite: null,
      pendiente_recuperar: 0, created_at: new Date().toISOString() }]);
  }
  // Sin comercios no hay contracargos (y un filtro IN vacio no es valido en PostgREST).
  if (c.get("api").comercioIds.length === 0) return ok(c, []);
  const { data, error } = await supabaseAdmin
    .from("v_contracargos_recupero")
    .select("id, importe, estado, estado_recupero, marca_tarjeta, motivo_payway, site_transaction_id, fecha_transaccion, fecha_limite, pendiente_recuperar, created_at")
    .in("comercio_id", c.get("api").comercioIds)
    .eq("es_simulacion", false)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return errorRpc(c, error);
  return ok(c, (data ?? []).map((x) => ({
    id: x.id, importe: Number(x.importe), estado: x.estado, estado_recupero: x.estado_recupero,
    marca: x.marca_tarjeta, motivo: x.motivo_payway, site_transaction_id: x.site_transaction_id,
    fecha_venta: x.fecha_transaccion, fecha_limite: x.fecha_limite,
    pendiente_recuperar: Number(x.pendiente_recuperar ?? 0), created_at: x.created_at,
  })));
});

v1Routes.post("/chargebacks/:id", async (c) => {
  const id = c.req.param("id");
  const b = leerBody(c, z.object({ evidencia: z.string().trim().min(10).max(5000) }));
  if (!b.ok) return b.res;
  if (esSandbox(c)) return ok(c, { id, estado: "Abierto", evidencia_recibida: true });
  if (!UUID.test(id)) return errorApi(c, 400, "INVALID_REQUEST", "id debe ser un UUID");
  const { data, error } = await supabaseAdmin.rpc("api_v1_contracargo_evidencia", {
    p_legajo: c.get("api").legajo, p_id: id, p_texto: b.data.evidencia,
  });
  if (error) return errorRpc(c, error);
  return ok(c, data);
});
