// Edge Function: completa el alta del cliente (paso final del onboarding).
// El usuario de Auth ya fue creado en el registro (registrar-cliente); aquí
// sólo se inserta la fila en clientes (legajo auto-derivado), se sube el KYC
// al bucket privado 'kyc', se registran documentos y la validación inicial.
// Rollback coordinado: si falla algo post-inserción de clientes, se borra la fila.
// La identidad sale de la sesión: el correo del body debe ser el del usuario logueado.

import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !service || !anon) return json({ error: "Falta configuración del servidor" }, 500);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Body inválido" }, 400);
  }

  const { email, tipoCuenta, nombre, cuit, perfil = {}, kyc = {} } = body ?? {};
  if (!email || !tipoCuenta || !nombre || !cuit) {
    return json({ error: "Faltan email, tipoCuenta, nombre o cuit" }, 400);
  }
  if (!/^[0-9]{11}$/.test(String(cuit).replace(/\D/g, ""))) {
    return json({ error: "El CUIT debe tener 11 dígitos" }, 400);
  }
  const tipoPersona = tipoCuenta === "juridica" ? "juridica" : "fisica";

  // Archivos del KYC: tipo y tamaño se controlan antes de escribir nada.
  for (const [key, f] of Object.entries(kyc as Record<string, any>)) {
    if (!f || !f.data) continue;
    const problema = archivoInvalido(f);
    if (problema) return json({ error: `${DOC_LABEL[key] ?? key}: ${problema}` }, 400);
  }

  const token = req.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
  const userSb = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: session } = await userSb.auth.getUser(token);
  const sessionUser = session.user;
  if (!sessionUser?.email || sessionUser.email.toLowerCase() !== String(email).toLowerCase()) {
    return json({ error: "Tu sesión venció. Volvé a iniciar sesión." }, 401);
  }

  const sb = createClient(url, service, { auth: { autoRefreshToken: false } });

  // Si el usuario ya tiene fila en pendiente_verificacion/registrado (creada por registrar-cliente), hacer UPDATE en lugar de INSERT
  const cuitNorm = String(cuit).replace(/\D/g, "");
  let legajo: string;
  let clienteId: string | null = null;
  const { data: existente } = await sb
    .from("clientes")
    .select("legajo, cuit, estado, id, fecha_nacimiento")
    .eq("correo", email)
    .maybeSingle();

  // Persona fisica: mayor de edad. La fecha viene del alta (registrar-cliente la guarda).
  const fechaNacimiento: string | null =
    perfil.fechaNacimiento ?? existente?.fecha_nacimiento ?? null;
  if (tipoPersona === "fisica") {
    const edadError = validarMayorDeEdad(fechaNacimiento);
    if (edadError) return json({ error: edadError }, 400);
  }

  if (existente) {
    const isPlaceholder = existente.cuit.startsWith("99");
    // Si el registro previo es placeholder, permitimos actualizar CUIT/legajo al real
    const { data: upd, error: updErr } = await sb
      .from("clientes")
      .update({
        tipo_persona: tipoPersona,
        nombre,
        cuit: cuitNorm,
        genero: perfil.genero ?? null,
        cuit_cuil: perfil.cuitCuil ?? null,
        fecha_nacimiento: fechaNacimiento,
        ocupacion: perfil.ocupacion ?? null,
        origen_fondos: perfil.origenFondos ?? null,
        es_pep: !!perfil.esPEP,
        tipo_sociedad: perfil.tipoSociedad ?? null,
        nombre_legal: perfil.nombreLegal ?? null,
        nombre_fantasia: perfil.nombreFantasia ?? null,
        fecha_inscripcion: perfil.fechaInscripcion ?? null,
        direccion: perfil.direccion ?? null,
        direccion2: perfil.direccion2 ?? null,
        ciudad: perfil.ciudad ?? null,
        provincia: perfil.provincia ?? null,
        cp: perfil.cp ?? null,
        estado_onboarding: "pendiente",
        email_verificado: true,
      })
      .eq("correo", email)
      .select("legajo, id")
      .single();
    if (updErr || !upd) {
      const msg = updErr?.message ?? "";
      const dupLegajo = msg.includes("clientes_legajo_key") || msg.includes("clientes_cuit_key");
      if (dupLegajo && !isPlaceholder) {
        return json({ error: "Ya existe una cuenta con ese CUIT" }, 400);
      }
      if (dupLegajo) {
        return json({ error: "Ya existe una cuenta con ese CUIT" }, 400);
      }
      return json({ error: msg || "No se pudo actualizar el cliente" }, 400);
    }
    legajo = upd.legajo;
    clienteId = upd.id;
  } else {
    const { data: cli, error: cliErr } = await sb
      .from("clientes")
      .insert({
        tipo_persona: tipoPersona,
        correo: email,
        nombre,
        cuit: cuitNorm,
        genero: perfil.genero ?? null,
        cuit_cuil: perfil.cuitCuil ?? null,
        fecha_nacimiento: fechaNacimiento,
        ocupacion: perfil.ocupacion ?? null,
        origen_fondos: perfil.origenFondos ?? null,
        es_pep: !!perfil.esPEP,
        tipo_sociedad: perfil.tipoSociedad ?? null,
        nombre_legal: perfil.nombreLegal ?? null,
        nombre_fantasia: perfil.nombreFantasia ?? null,
        fecha_inscripcion: perfil.fechaInscripcion ?? null,
        direccion: perfil.direccion ?? null,
        direccion2: perfil.direccion2 ?? null,
        ciudad: perfil.ciudad ?? null,
        provincia: perfil.provincia ?? null,
        cp: perfil.cp ?? null,
        estado_onboarding: "pendiente",
        estado: "registrado",
        email_verificado: true,
        onboarding_completo: false,
      })
      .select("legajo, id")
      .single();

    if (cliErr || !cli) {
      const msg = cliErr?.message ?? "";
      const dupCorreo = msg.includes("clientes_correo_key");
      const dupLegajo = msg.includes("clientes_legajo_key") || msg.includes("clientes_cuit_key");
      return json(
        {
          error: dupCorreo
            ? "Ya existe una cuenta con ese correo"
            : dupLegajo
              ? "Ya existe una cuenta con ese CUIT"
              : msg || "No se pudo crear el cliente",
        },
        400,
      );
    }
    legajo = cli.legajo;
    clienteId = (cli as any).id;
  }

  try {
    await sb
      .from("clientes")
      .update({
        auth_user_id: sessionUser.id,
        auth_linked_at: new Date().toISOString(),
        auth_link_method: "signup",
      })
      .eq("legajo", legajo)
      .is("auth_user_id", null);

    // Empresa: se valida y registra antes de subir archivos. Si algo falla, no queda nada a medias.
    let submissionId: string | null = null;
    if (tipoPersona === "juridica") {
      const { data, error: startErr } = await userSb.rpc("company_onboarding_start", {
        p_profile: perfil.empresa ?? {},
        p_representative: perfil.representante ?? {},
      });
      if (startErr) throw startErr;
      submissionId = data as string;
    }

    const docTipos: Record<string, string> = {
      dniFrente: "id_frente",
      dniDorso: "id_dorso",
      servicio: "servicio",
      selfie: "selfie",
    };
    for (const [key, tipo] of Object.entries(docTipos)) {
      const f = kyc[key];
      if (!f || !f.data) continue;
      const ext = (f.name.split(".").pop() || "bin").toLowerCase();
      const path = `${legajo}/${tipo}-${crypto.randomUUID()}.${ext}`;
      const bytes = decode(f.data);
      const { error: upErr } = await sb.storage
        .from("kyc")
        .upload(path, bytes, { contentType: f.type || "application/octet-stream", upsert: false });
      if (upErr) throw upErr;
      // Un documento reenviado es una versión nueva: la anterior se conserva.
      const { data: previous } = await sb
        .from("documentos")
        .select("id")
        .eq("cliente_legajo", legajo)
        .eq("tipo", tipo)
        .neq("status", "superseded")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const { error: docErr } = await sb.from("documentos").insert({
        cliente_legajo: legajo,
        tipo,
        url: path,
        label: f.name,
        mime_type: f.type || null,
        size_bytes: bytes.length,
        uploaded_by: sessionUser.id,
        supersedes_id: previous?.id ?? null,
      });
      if (docErr) throw docErr;
    }

    // Un reintento no duplica la validacion pendiente.
    const { data: valPrevia } = await sb
      .from("validaciones")
      .select("id")
      .eq("cliente_legajo", legajo)
      .eq("proveedor", "Alta de cliente")
      .eq("estado", "Pendiente")
      .limit(1)
      .maybeSingle();
    if (!valPrevia) {
      const { error: valErr } = await sb.from("validaciones").insert({
        cliente_legajo: legajo,
        proveedor: "Alta de cliente",
        estado: "Pendiente",
      });
      if (valErr) throw valErr;
    }

    if (tipoPersona === "juridica") {
      // Los documentos cargados en este paso son del representante legal.
      const { error: linkErr } = await sb
        .from("documentos")
        .update({ submission_id: submissionId })
        .eq("cliente_legajo", legajo)
        .is("submission_id", null)
        .neq("status", "superseded")
        .in("tipo", Object.values(docTipos));
      if (linkErr) throw linkErr;
    } else if (perfil.persona) {
      // El alta PF no depende de esto: un error queda registrado para revisarlo.
      const { error: personErr } = await userSb.rpc("individual_onboarding_start", {
        p_declared: perfil.persona,
      });
      if (personErr) console.error("individual_onboarding_start", personErr.message);
    }

    // Recien ahora el alta queda completa: si algo fallo antes, el usuario reintenta desde el ultimo paso.
    const { error: doneErr } = await sb
      .from("clientes")
      .update({
        onboarding_completo: true,
        estado:
          existente?.estado === "pendiente_verificacion"
            ? "registrado"
            : (existente?.estado ?? "registrado"),
      })
      .eq("legajo", legajo);
    if (doneErr) throw doneErr;

    return json({ ok: true, legajo, email });
  } catch (e: any) {
    // No se borra la fila del cliente: su borrado elimina tambien el usuario de acceso
    // (trigger handle_cliente_deleted_cleanup) y no podria reintentar. Queda incompleta.
    return json({ error: e?.message ?? "Error al completar el alta" }, 400);
  }
});

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS, "content-type": "application/json" },
  });
}

const MAX_BYTES = 8 * 1024 * 1024;
// Los mismos que subir-documento.
const TIPOS_PERMITIDOS = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const DOC_LABEL: Record<string, string> = {
  dniFrente: "DNI (frente)",
  dniDorso: "DNI (dorso)",
  servicio: "Comprobante de domicilio",
  selfie: "Selfie",
};

/** Motivo por el que el archivo no se acepta, o null. */
function archivoInvalido(f: { data: string; type?: string }): string | null {
  const tipo = (f.type || "").toLowerCase();
  if (!TIPOS_PERMITIDOS.includes(tipo)) return "formato no admitido (usá JPG, PNG, WEBP o PDF)";
  const clean = f.data.includes(",") ? f.data.split(",")[1] : f.data;
  const bytes = Math.floor((clean.length * 3) / 4);
  if (bytes > MAX_BYTES) return "supera los 8 MB";
  return null;
}

/** Mayor de 18 a la fecha de hoy en Argentina. null si esta bien. */
function validarMayorDeEdad(iso: string | null): string | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "Falta la fecha de nacimiento";
  const hoy = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
  });
  const [y, m, d] = hoy.split("-").map(Number);
  const limite = `${y - 18}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return iso > limite ? "Tenés que ser mayor de 18 años para abrir una cuenta" : null;
}

function decode(b64: string): Uint8Array {
  const clean = b64.includes(",") ? b64.split(",")[1] : b64;
  return Uint8Array.from(atob(clean), (c) => c.charCodeAt(0));
}
