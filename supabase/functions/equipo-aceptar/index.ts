// Edge Function publica: muestra y acepta una invitacion al equipo.
// El enlace del correo prueba la propiedad del correo. Nunca se toca un usuario
// existente: cambiarle la contrasena permitiria tomar su cuenta con una invitacion.

import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const INVALID = "Esta invitación no es válida o ya venció. Pedile a la empresa que te envíe otra.";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !service) return json({ error: "Falta configuración del servidor" }, 500);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Body inválido" }, 400);
  }
  const { token, password } = body ?? {};
  if (typeof token !== "string" || token.length < 32) return json({ error: INVALID }, 400);

  const sb = createClient(url, service, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: rows, error } = await sb.rpc("team_invite_lookup", {
    p_token_hash: await sha256(token),
  });
  const invite = rows?.[0];
  if (error || !invite || invite.expired) return json({ error: INVALID }, 400);

  if (password === undefined) {
    return json({ email: invite.email, name: invite.full_name, company: invite.company });
  }
  if (typeof password !== "string" || password.length < 12) {
    return json({ error: "La contraseña debe tener al menos 12 caracteres." }, 400);
  }

  const { data: created, error: createError } = await sb.auth.admin.createUser({
    email: invite.email,
    password,
    email_confirm: true,
    user_metadata: { nombre: invite.full_name, team_invite: true },
  });
  if (createError || !created.user) {
    return json({ error: "No pudimos crear tu acceso. Contactá a soporte." }, 409);
  }

  const { error: acceptError } = await sb.rpc("team_invite_accept", {
    p_member: invite.id,
    p_user: created.user.id,
  });
  if (acceptError) {
    await sb.auth.admin.deleteUser(created.user.id);
    return json({ error: INVALID }, 400);
  }
  return json({ ok: true, email: invite.email });
});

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
