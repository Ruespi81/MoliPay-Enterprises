// Edge Function: invita a un usuario al equipo de una empresa y envia el correo.
// La autorizacion la decide la base con el JWT de quien invita. El token solo viaja
// en el correo: en la base queda su hash.

import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anon) return json({ error: "Falta configuración del servidor" }, 500);

  const token = req.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
  const userSb = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: auth } = await userSb.auth.getUser(token);
  if (!auth.user) return json({ error: "Tu sesión venció. Volvé a iniciar sesión." }, 401);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Body inválido" }, 400);
  }

  const inviteToken = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
  const hash = await sha256(inviteToken);
  let email: string;
  let name: string;

  if (body?.memberId) {
    const { data, error } = await userSb.rpc("team_invite_renew", {
      p_member: body.memberId,
      p_token_hash: hash,
    });
    if (error) return json({ error: error.message }, 400);
    email = data as string;
    name = "";
  } else {
    if (!body?.name || !body?.email || !body?.role) return json({ error: "Faltan datos" }, 400);
    const { error } = await userSb.rpc("team_invite", {
      p_name: body.name,
      p_email: body.email,
      p_role: body.role,
      p_token_hash: hash,
    });
    if (error) return json({ error: error.message }, 400);
    email = String(body.email).trim().toLowerCase();
    name = String(body.name);
  }

  try {
    await sendInvitation(email, name, inviteToken);
  } catch (e) {
    console.error("equipo-invitar", (e as Error).message);
    return json(
      {
        error:
          "La invitación quedó guardada, pero no se pudo enviar el correo. Reenviala desde la lista.",
      },
      502,
    );
  }
  return json({ ok: true });
});

async function sendInvitation(email: string, name: string, token: string) {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  const appUrl = Deno.env.get("APP_URL") || "http://localhost:5173";
  const from = Deno.env.get("RESEND_FROM") || "Molipay <altas@molipay.com.ar>";
  if (!apiKey) throw new Error("Falta RESEND_API_KEY");

  const link = `${appUrl}/equipo/aceptar?token=${token}`;
  const greeting = name ? `Hola ${escapeHtml(name)},` : "Hola,";
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [email],
      subject: "Te invitaron al equipo de una empresa en Molipay",
      html: `<p>${greeting}</p><p>Te invitaron a usar la cuenta de una empresa en Molipay. Para aceptar, creá tu contraseña con este enlace. Vence en 7 días.</p><p><a href="${link}">Aceptar invitación</a></p><p>Si no esperabas este correo, ignoralo.</p>`,
      text: `${name ? `Hola ${name},` : "Hola,"} te invitaron a usar la cuenta de una empresa en Molipay. Aceptá la invitación en ${link} (vence en 7 días). Si no esperabas este correo, ignoralo.`,
    }),
  });
  if (!res.ok) throw new Error(await res.text());
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS, "content-type": "application/json" },
  });
}
