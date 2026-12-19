import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";

/**
 * Cliente Supabase de backend con service role.
 *
 * Se usa service_role porque el checkout es anonimo: el pagador final no tiene
 * sesion en Supabase, asi que la anon key + RLS lo impedirian. Esto deja la
 * autorizacion en manos de este backend, que debe validar cada caso de negocio
 * (link activo, monto autoritativo, metodo habilitado) en lugar de confiar en
 * lo que envia el navegador.
 *
 * Nunca instanciar con la anon key para escribir.
 */
export const supabaseAdmin: SupabaseClient = createClient(
  env.SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      // El backend no gestiona sesiones de usuario.
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  },
);

/**
 * Cliente que actua COMO el usuario del token: la base ve su `auth.uid()`, asi
 * que funciones como `has_permission` evaluan sus permisos reales. Se usa para
 * autorizar acciones del backoffice sin duplicar el RBAC en este servicio.
 */
export function supabaseAsUser(accessToken: string): SupabaseClient {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}
