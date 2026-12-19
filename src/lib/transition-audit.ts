/**
 * Auditoria de asignaciones de CVU contra BDC/COELSA en
 * `public.cliente_transiciones`.
 *
 * Por que se reuso cliente_transiciones (no se creo una tabla nueva):
 *   - Ya existe, es append-only, ya es la fuente de verdad para BCRA/UIF.
 *   - Ya tiene RLS admin-only y un trigger de logging.
 *   - Ya tiene FK a clientes.legajo y un campo admin_user_id.
 *   - El CHECK del campo `origen` se amplio en la migracion
 *     20261010000004_extend_cliente_transiciones_origen_check.sql para
 *     aceptar los nuevos valores.
 *
 * Forma de la fila:
 *   - cliente_id:    FK del cliente (lookup por legajo, una sola query).
 *   - legajo:        legajo denormalizado (la tabla lo guarda tambien)
 *   - estado_anterior: null (no es una transicion de estado del cliente)
 *   - estado_nuevo:    null (idem)
 *   - origen:        'asignacion_cvu_exito' | 'asignacion_cvu_fallo'
 *   - admin_user_id: del caller (si lo paso)
 *   - comentario:    JSON-stringified con detalle:
 *                     { cuit, alias_solicitado, alias_asignado,
 *                       cvu_recibido, http_status, error_body,
 *                       idempotency_key, stub, attempt_number }
 *
 * En errores la fila SE REGISTRA IGUAL con origen='asignacion_cvu_fallo'.
 * Esto es lo que distingue una auditoria util de una "logica": en la DB
 * queda el rastro del intento. Si el INSERT falla por la DB, NO caemos
 * el flujo principal.
 */

import { supabaseAdmin } from "../supabase";
import type { BdcError } from "./bdc";

export type AttemptOrigen = "asignacion_cvu_exito" | "asignacion_cvu_fallo";

export interface CvuAttemptAudit {
  legajo: string;
  idempotencyKey: string;
  cuit: string;
  aliasSolicitado: string;
  tipo: "Operativa" | "Recaudacion" | "Garantias" | "Sueldos";
  adminUserId?: string | null;
  cvuRecibido?: string | null;
  aliasAsignado?: string | null;
  originIdBdc?: string | null;
  httpStatus?: number | null;
  stub?: boolean;
  errorBody?: unknown;
}

/**
 * Resuelve el cliente_id por legajo (la tabla `cliente_transiciones` lo
 * tiene como uuid y la PK de `clientes` no es el legajo).
 *
 * Cache por proceso: la mayoria de los intentos van a ser el mismo legajo
 * seguido. Esto evita 1 query de lookup extra por intento.
 */
const clienteIdCache = new Map<string, string | null>();
async function resolveClienteId(legajo: string): Promise<string | null> {
  const cached = clienteIdCache.get(legajo);
  if (cached !== undefined) return cached;
  const { data } = await supabaseAdmin
    .from("clientes")
    .select("id")
    .eq("legajo", legajo)
    .maybeSingle();
  const id = data?.id ?? null;
  clienteIdCache.set(legajo, id);
  return id;
}

/**
 * Inserta una fila en `cliente_transiciones` con origen
 * 'asignacion_cvu_exito' o 'asignacion_cvu_fallo'.
 *
 * Si el INSERT falla, loguea y devuelve sin tirar: la operacion principal
 * (generar el CVU) no debe caer por culpa del log de auditoria.
 */
export async function logCvuAttempt(
  origen: AttemptOrigen,
  audit: CvuAttemptAudit,
): Promise<{ id: string | null }> {
  const clienteId = await resolveClienteId(audit.legajo);

  const detalle = {
    cuit: audit.cuit,
    alias_solicitado: audit.aliasSolicitado,
    alias_asignado: audit.aliasAsignado ?? null,
    cvu_recibido: audit.cvuRecibido ?? null,
    http_status: audit.httpStatus ?? null,
    error_body: audit.errorBody ?? null,
    idempotency_key: audit.idempotencyKey,
    stub: audit.stub ?? false,
    tipo: audit.tipo,
  };

  const { data, error } = await supabaseAdmin
    .from("cliente_transiciones")
    .insert({
      cliente_id: clienteId,
      legajo: audit.legajo,
      estado_anterior: null,
      estado_nuevo: null,
      origen,
      admin_user_id: audit.adminUserId ?? null,
      comentario: JSON.stringify(detalle),
    })
    .select("id")
    .maybeSingle();

  if (error) {
    console.warn(
      `[transition-audit] No se pudo registrar intento de CVU para ${audit.legajo} (origen=${origen}): ${error.message}`,
    );
    return { id: null };
  }

  return { id: data?.id ?? null };
}

/**
 * Helper para mapear un `BdcError` a una entrada de auditoria.
 * Firma: (error, audit) -> encaja con `catch (e) { logBdcAuditError(e, base) }`.
 */
export function logBdcAuditError(e: BdcError, audit: CvuAttemptAudit) {
  return logCvuAttempt("asignacion_cvu_fallo", {
    ...audit,
    httpStatus: e.httpStatus ?? null,
    errorBody: e.body ?? null,
  });
}
