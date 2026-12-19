// Edge Function: sube un documento del onboarding de empresa al bucket privado 'kyc'.
// La autorizacion la decide document_register con el JWT del usuario: la cuenta sale
// de la sesion, y la base rechaza una declaracion que no sea de esa cuenta.

import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !service || !anon) return json({ error: "Falta configuración del servidor" }, 500);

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
  const { tipo, submissionId = null, file } = body ?? {};
  if (!tipo || !file?.data || !file?.name)
    return json({ error: "Faltan datos del documento" }, 400);
  if (!ALLOWED_TYPES.includes(file.type))
    return json({ error: "Formato de archivo no permitido" }, 400);
  const bytes = decode(file.data);
  if (bytes.length === 0 || bytes.length > MAX_BYTES) {
    return json({ error: "El archivo debe pesar hasta 8 MB" }, 400);
  }

  const admin = createClient(url, service, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: customer } = await admin
    .from("clientes")
    .select("legajo")
    .eq("auth_user_id", auth.user.id)
    .maybeSingle();
  if (!customer) return json({ error: "No encontramos tu cuenta" }, 403);

  const ext = (String(file.name).split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
  const path = `${customer.legajo}/${crypto.randomUUID()}.${ext}`;
  const { error: uploadError } = await admin.storage
    .from("kyc")
    .upload(path, bytes, { contentType: file.type, upsert: false });
  if (uploadError) return json({ error: "No se pudo guardar el archivo" }, 400);

  const hash = await sha256(bytes);
  const { data: id, error } = await userSb.rpc("document_register", {
    p_tipo: tipo,
    p_submission: submissionId,
    p_path: path,
    p_label: file.name,
    p_mime: file.type,
    p_size: bytes.length,
    p_hash: hash,
    p_expires: null,
  });
  if (error) {
    await admin.storage.from("kyc").remove([path]);
    return json({ error: "No se pudo registrar el documento" }, 400);
  }
  return json({ id });
});

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS, "content-type": "application/json" },
  });
}

function decode(b64: string): Uint8Array {
  const clean = b64.includes(",") ? b64.split(",")[1] : b64;
  return Uint8Array.from(atob(clean), (c) => c.charCodeAt(0));
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
