import { Hono, type Context } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { env, isProduction } from "../env";
import { supabaseAdmin } from "../supabase";
import {
  cifradoDisponible,
  cifrarSecreto,
  generarLlave,
  generarSecretoWebhook,
  secretosIguales,
  sha256Hex,
  ultimos4,
} from "../lib/api-crypto";
import { motivoUrlNoPermitida } from "../lib/url-segura";
import { procesarWebhooks } from "../lib/webhook-dispatcher";

/**
 * Acciones del portal de la empresa que necesitan el cifrado del backend:
 * generar o rotar llaves y configurar webhooks (el secreto se devuelve UNA
 * sola vez y se guarda cifrado).
 *
 * Identidad: el JWT de Supabase de la sesion del portal
 * (`Authorization: Bearer <access_token>`), verificado aca con
 * `auth.getUser`. La base resuelve el cliente desde ese usuario (titular o
 * equipo); nunca se acepta un legajo enviado por el navegador. Las llaves solo
 * se generan con el acceso ya aprobado por MoliPay.
 */

export const developerRoutes = new Hono<AppEnv>();

const ambienteSchema = z.enum(["Homologacion", "Produccion"]);
const EVENTOS = ["cobro.aprobado", "cobro.rechazado", "transferencia.acreditada", "lote.acreditado",
  "contracargo.notificado", "contracargo.resuelto"] as const;

function fallo(c: Context<AppEnv>, http: number, mensaje: string) {
  return c.json({ ok: false, message: mensaje, requestId: c.get("requestId") }, http as 400);
}

async function usuarioDe(c: Context<AppEnv>): Promise<string | null> {
  const auth = c.req.header("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user.id;
}

developerRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  if (!cifradoDisponible()) return fallo(c, 503, "La API para desarrolladores no está configurada (API_SECRETS_KEY)");
  await next();
});

/** Genera (o rota) la llave de un ambiente. Requiere el acceso aprobado. */
developerRoutes.post("/keys", async (c) => {
  const userId = await usuarioDe(c);
  if (!userId) return fallo(c, 401, "Sesión inválida o vencida");
  const body = z.object({ ambiente: ambienteSchema }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return fallo(c, 400, "ambiente debe ser Homologacion o Produccion");

  const { apiKey, secret } = generarLlave(body.data.ambiente);
  const { data, error } = await supabaseAdmin.rpc("api_dev_registrar_llave", {
    p_user_id: userId,
    p_ambiente: body.data.ambiente,
    p_api_key: apiKey,
    p_secret_cifrado: cifrarSecreto(secret),
    p_ultimos4: ultimos4(secret),
    p_secret_hash: sha256Hex(secret),
  });
  if (error) return fallo(c, error.code === "42501" ? 403 : 409, error.message);
  return c.json({
    ok: true,
    ambiente: body.data.ambiente,
    api_key: apiKey,
    // Unica vez que se muestra: en la base queda cifrado.
    secret_key: secret,
    estado: (data as { estado: string }).estado,
  });
});

/** Crea o actualiza el webhook de un ambiente. `rotar_secreto` genera uno nuevo. */
developerRoutes.post("/webhooks", async (c) => {
  const userId = await usuarioDe(c);
  if (!userId) return fallo(c, 401, "Sesión inválida o vencida");
  const body = z
    .object({
      ambiente: ambienteSchema,
      url: z.string().min(10).max(500),
      eventos: z.array(z.enum(EVENTOS)).min(1),
      activo: z.boolean().optional(),
      rotar_secreto: z.boolean().optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return fallo(c, 400, "Datos del webhook inválidos");
  const motivo = await motivoUrlNoPermitida(body.data.url);
  if (motivo) return fallo(c, 400, motivo);

  const registrar = (secreto: string | null) =>
    supabaseAdmin.rpc("api_dev_registrar_webhook", {
      p_user_id: userId,
      p_ambiente: body.data.ambiente,
      p_url: body.data.url,
      p_eventos: [...new Set(body.data.eventos)],
      p_activo: body.data.activo ?? true,
      p_secret_cifrado: secreto ? cifrarSecreto(secreto) : null,
      p_ultimos4: secreto ? ultimos4(secreto) : null,
    });

  let secreto: string | null = body.data.rotar_secreto ? generarSecretoWebhook() : null;
  let r = await registrar(secreto);
  if (r.error && /Falta el secreto/.test(r.error.message)) {
    secreto = generarSecretoWebhook();
    r = await registrar(secreto);
  }
  if (r.error) return fallo(c, r.error.code === "42501" ? 403 : 409, r.error.message);
  return c.json({ ok: true, ...(r.data as object), ...(secreto ? { webhook_secret: secreto } : {}) });
});

/** Encola un evento de prueba y lo envia en el momento. */
developerRoutes.post("/webhooks/test", async (c) => {
  const userId = await usuarioDe(c);
  if (!userId) return fallo(c, 401, "Sesión inválida o vencida");
  const body = z.object({ ambiente: ambienteSchema }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return fallo(c, 400, "ambiente inválido");
  const { data: id, error } = await supabaseAdmin.rpc("api_dev_webhook_prueba", {
    p_user_id: userId, p_ambiente: body.data.ambiente,
  });
  if (error) return fallo(c, 409, error.message);
  try {
    await procesarWebhooks(10);
  } catch (e) {
    console.error(`[webhooks] prueba: ${e instanceof Error ? e.message : String(e)}`);
  }
  const { data: entrega } = await supabaseAdmin
    .from("webhook_logs")
    .select("id, estado, respuesta_http_status, ultimo_error, latencia_ms")
    .eq("id", id as string)
    .maybeSingle();
  return c.json({ ok: true, entrega });
});

/** Cron (Vercel / pg_cron): envia webhooks pendientes. Requiere x-cron-secret. */
export const webhookCronRoutes = new Hono<AppEnv>();
webhookCronRoutes.post("/run", async (c) => {
  const secreto = env.CRON_SECRET;
  if (isProduction && !secreto) return c.json({ ok: false, message: "Falta configurar CRON_SECRET" }, 503);
  if (secreto && !secretosIguales(c.req.header("x-cron-secret"), secreto)) return c.json({ ok: false, message: "No autorizado" }, 401);
  try {
    return c.json({ ok: true, ...(await procesarWebhooks(50)) });
  } catch (e) {
    return c.json({ ok: false, message: e instanceof Error ? e.message : String(e) }, 500);
  }
});
