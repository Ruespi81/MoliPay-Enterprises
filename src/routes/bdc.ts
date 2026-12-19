import { Hono, type Context } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";

import { env, isProduction } from "../env";
import type { AppEnv } from "../types";
import { runDueScheduledTransfers, argentinaNow } from "../lib/programadas";
import { normalizarNotificacion } from "../lib/webhook-bdc";
import { acreditarNotificacion } from "../lib/pay-in";
import { responderAcreditacion } from "./webhooks";
import { supabaseAdmin, supabaseAsUser } from "../supabase";
import { secretosIguales, sha256Hex } from "../lib/api-crypto";
import { reconcileReservedTransfers, sendReservedTransfer } from "../lib/bdc-transfer-exec";
import {
  BdcApiError,
  bdcRuntimeInfo,
  createBdcSubAccount,
  createBdcWebhook,
  cvuFromSubAccount,
  getBdcAccountInfo,
  getBdcTransfer,
  healthcheckBdc,
  listBdcAccounts,
  listBdcBanks,
  listBdcWebhooks,
  sendBdcNotificationPreview,
} from "../lib/bdc-client";

/**
 * A real Argentine CUIT has 11 digits.
 *
 * NOTE: the BDC sandbox returns fake data with broken lengths (10 digits in
 * /accounts, 12 in /accounts/info), so the rule is relaxed there to be able to
 * test the flow. In homologacion and produccion the real format is required.
 */
const sandbox = bdcRuntimeInfo.mode === "sandbox";
const cuitSchema = z
  .string()
  .regex(sandbox ? /^\d{10,12}$/ : /^\d{11}$/, sandbox ? "CUIT debe ser numerico" : "CUIT debe tener 11 digitos");

/**
 * The browser only names the reserved transfer: origin, destination and amount
 * come from the reservation (`reservar_transferencia_bdc`), never from the body.
 */
const transferSchema = z.object({
  originId: z.string().regex(/^[a-zA-Z0-9]{1,22}$/, "originId debe ser alfanumerico y de hasta 22 caracteres"),
  description: z.string().max(140).optional(),
});

function bdcErrorResponse(error: unknown) {
  if (error instanceof BdcApiError) {
    const status = error.statusCode === -1 ? 400 : error.httpStatus && error.httpStatus >= 400 ? error.httpStatus : 502;
    return { status, body: { ok: false, message: error.message, statusCode: error.statusCode, detalle: error.body } };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { status: 500, body: { ok: false, message } };
}

export const bdcRoutes = new Hono<AppEnv>();

const soloDigitos = (v?: string | null) => (v ?? "").replace(/\D/g, "");

/** Session user of the portal (`Authorization: Bearer <access_token>`). */
async function sessionUser(c: Context<AppEnv>): Promise<{ id: string; email: string } | null> {
  const auth = c.req.header("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user?.email) return null;
  return { id: data.user.id, email: data.user.email };
}

/** Client (legajo) of the session, resolved like the ledger RPCs do (by email). */
async function sessionLegajo(email: string): Promise<string | null> {
  const { data } = await supabaseAdmin.from("clientes").select("legajo").eq("correo", email).maybeSingle();
  return (data?.legajo as string | undefined) ?? null;
}

/** Routes anyone may call (no money, no account data). */
const PUBLIC_PATHS = new Set(["/config", "/healthcheck", "/banks"]);
/** Routes with their own `x-cron-secret` check. */
const WORKER_PATHS = new Set(["/scheduled-transfers/run", "/reconcile"]);
/** Routes the portal calls with the session JWT. */
const SESSION_PATHS = [/^\/accounts\/info\/[^/]+$/, /^\/transfers(\/[^/]+)?$/, /^\/(check-alias|assign-cvu)$/];

/**
 * Access control for every BDC route. Before this, `/api/bdc/*` was open: anyone
 * could POST /transfers with any origin CBU. Operational routes (accounts,
 * sub-accounts, webhooks) require `x-cron-secret`.
 */
bdcRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  const path = c.req.path.replace(/^.*\/api\/bdc/, "") || "/";
  if (PUBLIC_PATHS.has(path) || WORKER_PATHS.has(path)) return next();
  if (SESSION_PATHS.some((r) => r.test(path))) {
    if (!(await sessionUser(c))) return c.json({ ok: false, message: "Sesión inválida o vencida" }, 401);
    return next();
  }
  const secreto = env.CRON_SECRET;
  if (isProduction && !secreto) return c.json({ ok: false, message: "Falta configurar CRON_SECRET" }, 503);
  if (secreto && !secretosIguales(c.req.header("x-cron-secret"), secreto)) {
    return c.json({ ok: false, message: "No autorizado" }, 401);
  }
  return next();
});

/**
 * BDC backend status: which environment is active and whether it can transfer.
 * Diagnostic only — the environment comes from the backend `.env` (`BDC_MODE`).
 */
bdcRoutes.get("/config", (c) => c.json({ ok: true, bdc: bdcRuntimeInfo }));

bdcRoutes.get("/healthcheck", async (c) => {
  try {
    return c.json(await healthcheckBdc());
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status as 400 | 500 | 502);
  }
});

bdcRoutes.get("/accounts", async (c) => {
  try {
    return c.json(await listBdcAccounts());
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status as 400 | 500 | 502);
  }
});

bdcRoutes.get("/accounts/info/:address", async (c) => {
  try {
    return c.json(await getBdcAccountInfo(c.req.param("address")));
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status as 400 | 500 | 502);
  }
});

bdcRoutes.get("/banks", async (c) => {
  try {
    return c.json(await listBdcBanks());
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status as 400 | 500 | 502);
  }
});

/** Token Bearer de la sesion, o null. */
const bearerDe = (c: Context<AppEnv>): string | null => {
  const auth = c.req.header("authorization") ?? "";
  return auth.startsWith("Bearer ") ? auth.slice(7).trim() || null : null;
};

/** El operador del backoffice tiene permiso para gestionar CVU (lo decide la base). */
async function puedeGestionarCvu(c: Context<AppEnv>): Promise<boolean> {
  const token = bearerDe(c);
  if (!token) return false;
  const { data, error } = await supabaseAsUser(token).rpc("has_permission", { p_code: "customers.cvu.manage" });
  return !error && data === true;
}

type CvuErrorCode = "alias_taken" | "cuit_invalid" | "auth_failed" | "rate_limited" | "timeout" | "server_error";

/** Error de BDC -> codigo semantico que entiende el backoffice. */
export function cvuErrorResponse(error: unknown): { status: 400 | 401 | 409 | 422 | 429 | 502 | 504; code: CvuErrorCode; message: string } {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof BdcApiError) {
    const http = error.httpStatus ?? 0;
    if (http === 401 || http === 403) return { status: 502, code: "auth_failed", message };
    if (http === 429) return { status: 429, code: "rate_limited", message };
    if (http === 409 || /alias|label/i.test(message)) return { status: 409, code: "alias_taken", message };
    if (http === 400 || http === 422 || error.statusCode === -1) return { status: 422, code: "cuit_invalid", message };
    if (/tiempo|timeout/i.test(message)) return { status: 504, code: "timeout", message };
  }
  if (/tiempo|timeout|abort/i.test(message)) return { status: 504, code: "timeout", message };
  return { status: 502, code: "server_error", message };
}

/**
 * Disponibilidad de un alias para una sub-cuenta nueva. BDC no expone un
 * endpoint de disponibilidad: si el banco resuelve el alias a una cuenta, esta
 * tomado; si responde 404, esta libre.
 */
const checkAliasSchema = z.object({ alias: z.string().trim().regex(/^[A-Za-z0-9._-]{3,40}$/, "Alias invalido") });

bdcRoutes.post("/check-alias", zValidator("json", checkAliasSchema), async (c) => {
  if (!(await puedeGestionarCvu(c))) return c.json({ ok: false, code: "auth_failed", message: "Sin permiso para gestionar CVU" }, 403);
  const { alias } = c.req.valid("json");
  try {
    const info = await getBdcAccountInfo(alias);
    const existe = Boolean(info.data?.owners?.length || info.data?.accountRouting?.address);
    return c.json(existe ? { ok: true, disponible: false, motivo: "Ese alias ya existe en la red bancaria" } : { ok: true, disponible: true });
  } catch (e) {
    if (e instanceof BdcApiError && e.httpStatus === 404) return c.json({ ok: true, disponible: true });
    const err = cvuErrorResponse(e);
    return c.json({ ok: false, code: err.code, message: err.message }, err.status);
  }
});

/**
 * Crea la sub-cuenta (CVU) real en BDC para un cliente. El `originId` se deriva
 * de la `idempotencyKey`: reintentar con la misma clave devuelve la misma cuenta
 * y nunca crea una segunda.
 */
const assignCvuSchema = z.object({
  cuit: cuitSchema,
  alias: z.string().trim().regex(/^[A-Za-z0-9._-]{3,40}$/).optional(),
  titularNombre: z.string().trim().min(1).max(120),
  tipo: z.enum(["Operativa", "Recaudacion", "Garantias", "Sueldos"]),
  idempotencyKey: z.string().min(8).max(64),
  legajo: z.string().min(1).max(64),
  origin: z.enum(["admin", "enterprise"]).default("admin"),
});

bdcRoutes.post("/assign-cvu", zValidator("json", assignCvuSchema), async (c) => {
  if (!(await puedeGestionarCvu(c))) return c.json({ ok: false, code: "auth_failed", message: "Sin permiso para gestionar CVU" }, 403);
  const body = c.req.valid("json");
  const originId = `CVU${sha256Hex(`${body.legajo}:${body.idempotencyKey}`).slice(0, 19)}`;
  try {
    const res = await createBdcSubAccount({
      originId,
      label: body.alias,
      owner: { personId: body.cuit, personName: body.titularNombre },
    });
    const cvu = cvuFromSubAccount(res.data);
    if (!cvu) return c.json({ ok: false, code: "server_error", message: "El banco no devolvio el CVU" }, 502);
    console.info(`[cvu] asignado legajo=${body.legajo} tipo=${body.tipo} origin=${body.origin} request=${c.get("requestId")}`);
    return c.json({ ok: true, cvu, alias: res.data?.accountLabel ?? body.alias ?? "", originId, stub: false });
  } catch (e) {
    console.error(`[cvu] fallo legajo=${body.legajo} request=${c.get("requestId")}: ${e instanceof Error ? e.message : String(e)}`);
    const err = cvuErrorResponse(e);
    return c.json({ ok: false, code: err.code, message: err.message }, err.status);
  }
});

/**
 * Creates a sub-account (CVU) in BDC. The bank generates the CVU; the admin
 * stores it in `subcuentas.cbu` instead of inventing one.
 */
const subAccountSchema = z.object({
  originId: z.string().regex(/^[a-zA-Z0-9]{1,22}$/, "originId debe ser alfanumerico y de hasta 22 caracteres"),
  personId: cuitSchema,
  personName: z.string().max(120).optional(),
  label: z.string().min(1).max(60).optional(),
  cbu: z.string().min(6).max(32).optional(),
});

bdcRoutes.post("/sub-accounts", zValidator("json", subAccountSchema), async (c) => {
  try {
    const body = c.req.valid("json");
    const res = await createBdcSubAccount({
      originId: body.originId,
      label: body.label,
      cbu: body.cbu,
      owner: { personId: body.personId, personName: body.personName },
    });

    const cvu = cvuFromSubAccount(res.data);
    if (!cvu) {
      return c.json({ ok: false, message: "El banco no devolvio el CVU", detalle: res.data }, 502);
    }

    return c.json({
      ok: true,
      cvu,
      accountId: res.data?.accountId ?? null,
      alias: res.data?.accountLabel ?? body.label ?? null,
      titular: res.data?.owners?.[0]?.personName ?? body.personName ?? null,
      banco: res.data?.entityRouting?.entityName ?? null,
      raw: res.data ?? null,
    });
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status as 400 | 500 | 502);
  }
});

type ReservedTx = {
  id_txn: string;
  legajo: string;
  tipo: string;
  ledger_status: string;
  cvu: string | null;
  subcuenta_id: string | null;
  monto_operacion: number | string;
  destinatario_cuit: string | null;
};

/** Transfer of the session's client, or null if it does not exist / is someone else's. */
async function ownedTransfer(c: Context<AppEnv>, originId: string): Promise<ReservedTx | null> {
  const user = await sessionUser(c);
  const legajo = user ? await sessionLegajo(user.email) : null;
  if (!legajo) return null;
  const { data } = await supabaseAdmin
    .from("transactions")
    .select("id_txn, legajo, tipo, ledger_status, cvu, subcuenta_id, monto_operacion, destinatario_cuit")
    .eq("id_txn", originId)
    .maybeSingle();
  const tx = data as ReservedTx | null;
  return tx && tx.legajo === legajo ? tx : null;
}

/**
 * Sends a transfer the client already reserved and posts it in the ledger.
 * Origin, destination and amount are read from the reservation, so the body
 * cannot move money from an account the client does not own.
 */
bdcRoutes.post("/transfers", zValidator("json", transferSchema), async (c) => {
  const body = c.req.valid("json");
  const tx = await ownedTransfer(c, body.originId);
  if (!tx || tx.tipo !== "transferencia") {
    return c.json({ ok: false, message: "Transferencia no encontrada" }, 404);
  }
  if (tx.ledger_status === "posted") {
    return c.json({ ok: true, outcome: "posted", estado: "", message: "La transferencia ya fue enviada" });
  }
  if (tx.ledger_status !== "reserved") {
    return c.json({ ok: false, message: "La transferencia no está reservada" }, 409);
  }

  try {
    const { data: sub } = await supabaseAdmin
      .from("subaccounts")
      .select("cbu, cliente_legajo")
      .eq("id", tx.subcuenta_id ?? "")
      .maybeSingle();
    const { data: cli } = await supabaseAdmin
      .from("clientes")
      .select("cuit, cuit_cuil")
      .eq("legajo", tx.legajo)
      .maybeSingle();
    const cbuOrigen = soloDigitos(sub?.cbu);
    const cuitOrigen = soloDigitos(cli?.cuit) || soloDigitos(cli?.cuit_cuil);
    const destino = (tx.cvu ?? "").trim();
    if (!sub || sub.cliente_legajo !== tx.legajo || !cbuOrigen) {
      return c.json({ ok: false, message: "La subcuenta de origen no tiene CBU/CVU" }, 422);
    }
    if (!cuitOrigen) return c.json({ ok: false, message: "El cliente no tiene CUIT cargado" }, 422);

    let cuitDestino = soloDigitos(tx.destinatario_cuit);
    if (!cuitDestino) {
      const info = await getBdcAccountInfo(destino);
      cuitDestino = soloDigitos(info.data?.owners?.[0]?.id);
    }
    if (!cuitDestino) return c.json({ ok: false, message: "El destinatario no tiene CUIT validado" }, 422);

    const r = await sendReservedTransfer({
      originId: tx.id_txn,
      from: { address: cbuOrigen, owner: { personId: cuitOrigen } },
      to: { address: destino, owner: { personId: cuitDestino } },
      body: {
        amount: Number(tx.monto_operacion),
        description: body.description?.trim() || "Transferencia MoliPay",
      },
    });

    if (r.outcome === "rejected") return c.json({ ok: false, outcome: r.outcome, message: r.message }, 422);
    if (r.outcome === "pending") {
      return c.json({ ok: true, outcome: r.outcome, estado: "", message: r.message }, 202);
    }
    return c.json({
      ok: true,
      outcome: r.outcome,
      estado: r.bdcStatus,
      message: r.message,
      ledgerError: r.ledgerError ?? null,
    });
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status as 400 | 500 | 502);
  }
});

bdcRoutes.get("/transfers/:originId", async (c) => {
  if (!(await ownedTransfer(c, c.req.param("originId")))) {
    return c.json({ ok: false, message: "Transferencia no encontrada" }, 404);
  }
  try {
    return c.json(await getBdcTransfer(c.req.param("originId")));
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status as 400 | 500 | 502);
  }
});

/**
 * Registers the PAY-IN webhook in BDC: BDC will POST to `url` on every incoming
 * transfer to `cbu`. If url/frase are omitted, the ones from the .env are used.
 */
const webhookSchema = z.object({
  cbu: z.string().min(6).max(32),
  url: z.string().url().optional(),
  frase: z.string().min(1).optional(),
});

bdcRoutes.post("/webhooks", zValidator("json", webhookSchema), async (c) => {
  try {
    const body = c.req.valid("json");
    const res = await createBdcWebhook({
      cbu: body.cbu,
      url: body.url ?? env.WEBHOOK_PUBLIC_URL,
      frase: body.frase ?? env.WEBHOOK_SECRET_PHRASE,
    });
    return c.json({ ok: true, webhook: res.data ?? res.webhook ?? null, raw: res });
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status as 400 | 500 | 502);
  }
});

/** Lists the webhooks registered in BDC. */
bdcRoutes.get("/webhooks", async (c) => {
  try {
    const res = await listBdcWebhooks();
    return c.json({ ok: true, raw: res });
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status as 400 | 500 | 502);
  }
});

/**
 * Le pide a BDC que mande una notificacion de PRUEBA a nuestro webhook
 * (endpoint real del banco). Sirve para validar el circuito en homologacion sin
 * esperar una transferencia real: el banco pega en /api/webhooks/bdc y ahi se
 * acredita igual que con una transferencia de verdad.
 */
const webhookPreviewSchema = z.object({
  cbu: z.string().min(6).max(32),
  importe: z.number().positive().optional(),
  idCoelsa: z.string().min(1).max(40).optional(),
});

bdcRoutes.post("/webhooks/preview", zValidator("json", webhookPreviewSchema), async (c) => {
  try {
    const body = c.req.valid("json");
    const importe = body.importe ?? 1500;
    const idCoelsa = body.idCoelsa ?? `PREVIEW${Date.now().toString(36).toUpperCase()}`;
    const res = await sendBdcNotificationPreview({
      cbu: body.cbu,
      notification: { idCoelsa, importe, cbuDestino: body.cbu },
    });
    return c.json({
      ok: true,
      mensaje: res.message ?? "Notificacion de prueba enviada",
      id_coelsa: idCoelsa,
      importe,
      raw: res,
    });
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status as 400 | 500 | 502);
  }
});

/**
 * [SOLO DEMO] Simula la notificacion que manda BDC cuando entra plata: entra por
 * el MISMO camino que el webhook real (normalizar + acreditar), asi el boton del
 * panel muestra el circuito completo sin esperar una transferencia real.
 *
 * Existe unicamente fuera de produccion; se puede borrar sin tocar nada mas.
 */
const simulacionSchema = z.object({
  cbu: z.string().min(6).max(32),
  importe: z.number().positive(),
  titular: z.string().max(80).optional(),
  idCoelsa: z.string().min(1).max(40).optional(),
});

bdcRoutes.post("/webhooks/simular", zValidator("json", simulacionSchema), async (c) => {
  if (isProduction) return c.json({ ok: false, message: "No disponible" }, 404);

  const body = c.req.valid("json");
  const idCoelsa = body.idCoelsa ?? `DEMO${Date.now().toString(36).toUpperCase()}`;

  // La notificacion del banco trae la hora ARGENTINA: se genera igual (no la del
  // reloj del servidor, que puede estar en otra zona) para que la fecha quede bien.
  const { fecha, hora } = argentinaNow();
  const [yyyy, mm, dd] = fecha.split("-");
  const fechaBdc = `${dd}-${mm}-${yyyy} ${hora}`;

  // Mismo formato de notificacion que documenta BDC ("Envio de Notificación").
  const notificacion = normalizarNotificacion({
    datos: {
      descMov: "CREDITO POR CREDIN",
      fechaMovimiento: fechaBdc,
      importe: String(body.importe),
      codEstado: "000",
      infoAdicional: {
        idCoelsa,
        cuitOrigen: "20000000001",
        cbuOrigen: "0000000000000000000001",
        cuitDestino: "20000000001",
        cbuDestino: body.cbu,
        titular: body.titular?.trim() || "ORIGEN DEMO",
      },
    },
  });
  if (!notificacion) return c.json({ ok: false, message: "Datos de simulacion invalidos" }, 422);

  const r = await acreditarNotificacion(notificacion);
  return responderAcreditacion(c, r);
});

/** Runs the scheduled-transfers worker now. When `CRON_SECRET` is set it requires
 * the `x-cron-secret` header.
 */
bdcRoutes.post("/scheduled-transfers/run", async (c) => {
  const secreto = env.CRON_SECRET;
  if (isProduction && !secreto) {
    return c.json({ ok: false, message: "Falta configurar CRON_SECRET" }, 503);
  }
  if (secreto && !secretosIguales(c.req.header("x-cron-secret"), secreto)) {
    return c.json({ ok: false, message: "No autorizado" }, 401);
  }
  try {
    return c.json({ ok: true, ...(await runDueScheduledTransfers()) });
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status as 400 | 500 | 502);
  }
});

/** Settles transfers stuck in `reserved`. Same protection as the scheduled worker. */
bdcRoutes.post("/reconcile", async (c) => {
  const secreto = env.CRON_SECRET;
  if (isProduction && !secreto) {
    return c.json({ ok: false, message: "Falta configurar CRON_SECRET" }, 503);
  }
  if (secreto && !secretosIguales(c.req.header("x-cron-secret"), secreto)) {
    return c.json({ ok: false, message: "No autorizado" }, 401);
  }
  try {
    return c.json({ ok: true, ...(await reconcileReservedTransfers()) });
  } catch (e) {
    const err = bdcErrorResponse(e);
    return c.json(err.body, err.status as 400 | 500 | 502);
  }
});
