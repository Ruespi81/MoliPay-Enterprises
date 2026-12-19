import { createClient } from "jsr:@supabase/supabase-js@2";

Deno.serve(async (req) => {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const headers = { ...cors, "content-type": "application/json" };

  const auth = req.headers.get("Authorization")?.replace("Bearer ", "");
  if (!auth) return new Response(JSON.stringify({ error: "no auth" }), { status: 401, headers });

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const userSb = createClient(url, anon, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: u } = await userSb.auth.getUser(auth);
  const email = u.user?.email;
  if (!email) return new Response(JSON.stringify({ error: "invalid" }), { status: 401, headers });

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    /* ignore */
  }
  const paths: unknown = Array.isArray(body?.paths) ? body.paths : body?.path ? [body.path] : null;
  if (!Array.isArray(paths)) {
    return new Response(JSON.stringify({ error: "missing paths" }), { status: 400, headers });
  }

  const admin = createClient(url, service, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  // Lo decide la base con el JWT del usuario: dueño del documento o permiso de backoffice.
  const callerSb = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${auth}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const strPaths = (paths as unknown[]).filter((p): p is string => typeof p === "string");
  const out: Record<string, string | null> = {};
  const toSign: string[] = [];
  await Promise.all(
    strPaths.map(async (p) => {
      const { data: allowed } = await callerSb.rpc("document_can_read", { p_path: p });
      if (allowed === true) toSign.push(p);
      else out[p] = null;
    }),
  );
  // Firmar en paralelo
  const signed = await Promise.all(
    toSign.map(async (p) => {
      const { data: s } = await admin.storage.from("kyc").createSignedUrl(p, 3600);
      return [p, s?.signedUrl ?? null] as const;
    }),
  );
  for (const [p, url] of signed) out[p] = url;

  return new Response(JSON.stringify({ urls: out }), { headers });
});
