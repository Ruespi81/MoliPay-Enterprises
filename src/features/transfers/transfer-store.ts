// ============================================================================
// transfer-store.ts
// Persistence for the /app/transferencias screen. Everything lives in Supabase
// with RLS by `cliente_legajo`:
//   Drafts               -> transferencias_borrador       (1012)
//   Scheduled transfers  -> transferencias_programadas    (1012)
//   Frequent recipients  -> destinatarios_frecuentes      (1012)
//   Templates            -> plantillas_transferencia      (1016)
//   Single transfer      -> movimientos via RPC           (1010/1015)
// ============================================================================
import { requireSupabase } from "@/infrastructure/supabase/client";
import { toDataError } from "@/infrastructure/supabase/errors";
import {
  detectIdentifierKind,
  type IdentifierKind,
} from "@/features/transfers/recipient-validation";

/** UI row for a draft. */
export type Draft = {
  id: string;
  destinatario: string;
  alias: string;
  monto: string;
  concepto: string;
  ref: string;
  fecha: string;
  cbu?: string;
  cuit?: string;
  banco?: string;
  subcuentaOrigen?: string;
  montoNum?: number;
};

/** UI row for a scheduled transfer. */
export type Scheduled = {
  id: string;
  destinatario: string;
  alias: string;
  monto: string;
  fecha: string;
  /** Raw `YYYY-MM-DD` date, so it can prefill an <input type="date">. */
  fechaISO?: string;
  hora: string;
  estado: string;
  concepto: string;
  cbu?: string;
  cuit?: string;
  banco?: string;
  subcuentaOrigen?: string;
  montoNum?: number;
};

/** UI row for a frequent recipient. */
export type FrequentRecipient = {
  id: string;
  nombre: string;
  cuit: string;
  cbu: string;
  alias: string;
  banco: string;
};

export type RecipientInput = {
  nombre: string;
  alias?: string;
  cbu: string;
  cuit?: string;
  banco?: string;
};

export const formatAmount = (n: number) =>
  `$ ${(Number(n) || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const formatDate = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(String(iso).length <= 10 ? `${iso}T12:00:00` : iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString("es-AR");
};

/**
 * `destinatarios_frecuentes.identifier_kind` is CHECKed against
 * ('CBU','CVU','ALIAS') but `detectIdentifierKind` may return UNKNOWN.
 * It is normalized so the insert does not fail.
 */
export function kindForDb(identifier: string): IdentifierKind {
  const kind = detectIdentifierKind(identifier);
  if (kind === "UNKNOWN") return /^\d{22}$/.test(identifier) ? "CBU" : "ALIAS";
  return kind;
}

/** Legajo cached per user id + email: every create used to cost 2 extra round trips. */
let cachedClientCode: { key: string; legajo: string } | null = null;

/**
 * Client code (legajo) of the logged-in user. Throws when there is no session/client.
 * The local session is enough here: the RLS `WITH CHECK` on every table still
 * validates `cliente_legajo` against the JWT, and an email change changes the key.
 */
async function sessionClientCode(): Promise<string> {
  const sb = requireSupabase();
  const { data: sessionData } = await sb.auth.getSession();
  const user = sessionData.session?.user;
  const email = user?.email;
  if (!user || !email) throw new Error("Sesion expirada. Volve a iniciar sesion.");

  const key = `${user.id}|${email}`;
  if (cachedClientCode?.key === key) return cachedClientCode.legajo;

  const { data: cli, error } = await sb
    .from("clientes")
    .select("legajo")
    .eq("correo", email)
    .maybeSingle();
  if (error) throw new Error(toDataError(error).message);
  if (!cli?.legajo) throw new Error("No encontramos el cliente asociado a tu usuario.");
  cachedClientCode = { key, legajo: cli.legajo as string };
  return cachedClientCode.legajo;
}

const PAGE_SIZE = 500;

/**
 * Reads every row in pages. The lists had a fixed `limit(100/200)` and anything
 * past it silently disappeared from the screen.
 */
async function fetchAllRows(
  build: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>,
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await build(from, from + PAGE_SIZE - 1);
    if (error) fail(error);
    const page = (data ?? []) as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

/**
 * Turns a PostgREST error into something actionable.
 * PGRST204 = unknown column -> usually means a migration was not applied.
 */
function errorMessage(e: unknown): string {
  const raw = toDataError(e).message ?? String(e);
  const faltaMigracion =
    (e as { code?: string } | null)?.code === "PGRST204" ||
    /Could not find the|column .* does not exist|PGRST204/i.test(raw);
  if (faltaMigracion) {
    return "No se pudo guardar: falta actualizar la base de datos. Contacta a soporte.";
  }
  return raw;
}

function fail(e: unknown): never {
  throw new Error(errorMessage(e));
}

// ============================================================================
// Drafts
// ============================================================================

export function mapDraft(r: Record<string, unknown>): Draft {
  const amountNum = Number(r.monto) || 0;
  const identifier = String(r.destinatario_identifier ?? "");
  return {
    id: String(r.id),
    destinatario: String(r.destinatario_nombre ?? "") || identifier,
    alias: String(r.destinatario_alias ?? ""),
    cbu: String(r.destinatario_cbu ?? identifier),
    cuit: r.destinatario_cuit ? String(r.destinatario_cuit) : undefined,
    banco: r.destinatario_banco ? String(r.destinatario_banco) : undefined,
    subcuentaOrigen: r.subcuenta_origen ? String(r.subcuenta_origen) : undefined,
    montoNum: amountNum,
    monto: formatAmount(amountNum),
    concepto: String(r.concepto ?? ""),
    ref: "",
    fecha: formatDate(String(r.created_at ?? "")),
  };
}

export async function listDrafts(): Promise<Draft[]> {
  const sb = requireSupabase();
  const rows = await fetchAllRows((from, to) =>
    sb
      .from("transferencias_borrador")
      .select("*")
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
  return rows.map(mapDraft);
}

export async function createDraft(input: {
  destinatario: RecipientInput;
  subcuentaOrigen?: string;
  monto: number;
  concepto: string;
}): Promise<Draft> {
  const sb = requireSupabase();
  const customer_legajo = await sessionClientCode();

  const { data, error } = await sb
    .from("transferencias_borrador")
    .insert({
      cliente_legajo: customer_legajo,
      subcuenta_origen: input.subcuentaOrigen || null,
      destinatario_identifier: input.destinatario.cbu,
      destinatario_kind: kindForDb(input.destinatario.cbu),
      destinatario_nombre: input.destinatario.nombre || input.destinatario.cbu,
      destinatario_alias: input.destinatario.alias ?? null,
      destinatario_cbu: input.destinatario.cbu,
      destinatario_cuit: input.destinatario.cuit ?? null,
      destinatario_banco: input.destinatario.banco ?? null,
      monto: input.monto,
      concepto: input.concepto || null,
    })
    .select()
    .single();

  if (error) fail(error);
  return mapDraft(data as Record<string, unknown>);
}

export async function deleteDraft(id: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from("transferencias_borrador").delete().eq("id", id);
  if (error) fail(error);
}

// ============================================================================
// Scheduled transfers
// ============================================================================

export const STATUS_LABELS: Record<string, string> = {
  programada: "Programada",
  ejecutada: "Ejecutada",
  cancelada: "Cancelada",
  error: "Error",
};

export function mapScheduled(r: Record<string, unknown>): Scheduled {
  const amountNum = Number(r.monto) || 0;
  const identifier = String(r.destinatario_identifier ?? "");
  const statusDb = String(r.estado ?? "programada");
  return {
    id: String(r.id),
    destinatario: String(r.destinatario_nombre ?? "") || identifier,
    alias: String(r.destinatario_alias ?? ""),
    cbu: String(r.destinatario_cbu ?? identifier),
    cuit: r.destinatario_cuit ? String(r.destinatario_cuit) : undefined,
    banco: r.destinatario_banco ? String(r.destinatario_banco) : undefined,
    subcuentaOrigen: r.subcuenta_origen ? String(r.subcuenta_origen) : undefined,
    montoNum: amountNum,
    monto: formatAmount(amountNum),
    fecha: formatDate(String(r.fecha_envio ?? "")),
    fechaISO: String(r.fecha_envio ?? "").slice(0, 10),
    hora: String(r.hora_envio ?? "").slice(0, 5),
    estado: STATUS_LABELS[statusDb] ?? statusDb,
    concepto: String(r.concepto ?? ""),
  };
}

export async function listScheduledTransfers(): Promise<Scheduled[]> {
  const sb = requireSupabase();
  const rows = await fetchAllRows((from, to) =>
    sb
      .from("transferencias_programadas")
      .select("*")
      .order("fecha_envio", { ascending: true })
      .order("hora_envio", { ascending: true })
      .order("id")
      .range(from, to),
  );
  return rows.map(mapScheduled);
}

export async function createScheduledTransfer(input: {
  destinatario: RecipientInput;
  subcuentaOrigen?: string;
  monto: number;
  concepto: string;
  fechaEnvio: string;
  horaEnvio: string;
}): Promise<Scheduled> {
  const sb = requireSupabase();
  const customer_legajo = await sessionClientCode();

  const { data, error } = await sb
    .from("transferencias_programadas")
    .insert({
      cliente_legajo: customer_legajo,
      subcuenta_origen: input.subcuentaOrigen || null,
      destinatario_identifier: input.destinatario.cbu,
      destinatario_kind: kindForDb(input.destinatario.cbu),
      destinatario_nombre: input.destinatario.nombre || input.destinatario.cbu,
      destinatario_alias: input.destinatario.alias ?? null,
      destinatario_cbu: input.destinatario.cbu,
      destinatario_cuit: input.destinatario.cuit ?? null,
      destinatario_banco: input.destinatario.banco ?? null,
      monto: input.monto,
      concepto: input.concepto || null,
      fecha_envio: input.fechaEnvio,
      hora_envio: input.horaEnvio,
      estado: "programada",
    })
    .select()
    .single();

  if (error) fail(error);
  return mapScheduled(data as Record<string, unknown>);
}

/**
 * Cancels the row (it is not deleted: it stays `cancelada` for audit). Only when
 * it is still `programada`, so an already-sent transfer cannot be touched.
 */
export async function cancelScheduledTransfer(id: string): Promise<void> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from("transferencias_programadas")
    .update({ estado: "cancelada", actualizado_at: new Date().toISOString() })
    .eq("id", id)
    .eq("estado", "programada")
    .select("id");
  if (error) fail(error);
  if (!data || data.length === 0) {
    throw new Error("Esta transferencia ya se ejecuto o cancelo: no se puede cancelar.");
  }
}

export async function markScheduledExecuted(id: string): Promise<void> {
  const sb = requireSupabase();
  // Filtering by status avoids overwriting a transfer that already ran
  // (for example from another tab).
  const { error } = await sb
    .from("transferencias_programadas")
    .update({ estado: "ejecutada", actualizado_at: new Date().toISOString() })
    .eq("id", id)
    .eq("estado", "programada");
  if (error) fail(error);
}

/**
 * Updates a scheduled transfer that has not run yet (the recipient arrives already
 * validated from the form).
 */
export async function updateScheduledTransfer(
  id: string,
  input: {
    destinatario: RecipientInput;
    subcuentaOrigen?: string;
    monto: number;
    concepto: string;
    fechaEnvio: string;
    horaEnvio: string;
  },
): Promise<Scheduled> {
  const sb = requireSupabase();

  const { data, error } = await sb
    .from("transferencias_programadas")
    .update({
      subcuenta_origen: input.subcuentaOrigen || null,
      destinatario_identifier: input.destinatario.cbu,
      destinatario_kind: kindForDb(input.destinatario.cbu),
      destinatario_nombre: input.destinatario.nombre || input.destinatario.cbu,
      destinatario_alias: input.destinatario.alias ?? null,
      destinatario_cbu: input.destinatario.cbu,
      destinatario_cuit: input.destinatario.cuit ?? null,
      destinatario_banco: input.destinatario.banco ?? null,
      monto: input.monto,
      concepto: input.concepto || null,
      fecha_envio: input.fechaEnvio,
      hora_envio: input.horaEnvio,
      actualizado_at: new Date().toISOString(),
    })
    .eq("id", id)
    // Only update while it is still `programada`: from a stale screen it was
    // possible to edit one the worker had already executed.
    .eq("estado", "programada")
    .select()
    .maybeSingle();

  if (error) fail(error);
  if (!data) {
    throw new Error("Esta transferencia ya se ejecuto o cancelo: no se puede editar.");
  }
  return mapScheduled(data as Record<string, unknown>);
}

// ============================================================================
// Frequent recipients
// ============================================================================

export function mapFrequentRecipient(r: Record<string, unknown>): FrequentRecipient {
  const identifier = String(r.identifier ?? "");
  return {
    id: String(r.id),
    nombre: String(r.nombre ?? "") || identifier,
    cuit: String(r.cuit ?? ""),
    cbu: String(r.cbu ?? identifier),
    alias: String(r.alias ?? ""),
    banco: String(r.banco ?? ""),
  };
}

export async function listFrequentRecipients(): Promise<FrequentRecipient[]> {
  const sb = requireSupabase();
  const rows = await fetchAllRows((from, to) =>
    sb
      .from("destinatarios_frecuentes")
      .select("*")
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
  return rows.map(mapFrequentRecipient);
}

export async function createFrequentRecipient(input: {
  identifier: string;
  nombre: string;
  alias?: string;
  cbu?: string;
  cuit?: string;
  banco?: string;
}): Promise<FrequentRecipient> {
  const sb = requireSupabase();
  const customer_legajo = await sessionClientCode();

  const { data, error } = await sb
    .from("destinatarios_frecuentes")
    .insert({
      cliente_legajo: customer_legajo,
      identifier: input.identifier,
      identifier_kind: kindForDb(input.identifier),
      nombre: input.nombre || input.identifier,
      alias: input.alias ?? null,
      cbu: input.cbu ?? null,
      cuit: input.cuit ?? null,
      banco: input.banco ?? null,
    })
    .select()
    .single();

  if (error) fail(error);
  return mapFrequentRecipient(data as Record<string, unknown>);
}

export async function deleteFrequentRecipient(id: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from("destinatarios_frecuentes").delete().eq("id", id);
  if (error) fail(error);
}

// ============================================================================
// Transfer templates (migration 1016)
// Name + optional amount, fees origin account and concept. Applying one prefills
// the transfer form; the recipient is chosen at that moment.
// ============================================================================

export type TemplateType = "unica" | "programar";

export type Template = {
  id: string;
  nombre: string;
  tipo: TemplateType;
  subcuentaOrigen?: string;
  /**
   * Already validated recipient. Empty for GENERIC templates (e.g. "Sueldos"):
   * the CBU/CVU/alias is chosen when the template is applied.
   */
  destinatario?: RecipientInput;
  monto?: number;
  concepto?: string;
};

export function mapTemplate(r: Record<string, unknown>): Template {
  const identifier = String(r.destinatario_identifier ?? "");
  const cbu = String(r.destinatario_cbu ?? identifier);
  const tieneRecipient = Boolean(identifier || cbu);
  return {
    id: String(r.id),
    nombre: String(r.nombre ?? ""),
    tipo: r.tipo === "programar" ? "programar" : "unica",
    subcuentaOrigen: r.subcuenta_origen ? String(r.subcuenta_origen) : undefined,
    destinatario: tieneRecipient
      ? {
          nombre: String(r.destinatario_nombre ?? "") || identifier,
          alias: r.destinatario_alias ? String(r.destinatario_alias) : undefined,
          cbu,
          cuit: r.destinatario_cuit ? String(r.destinatario_cuit) : undefined,
          banco: r.destinatario_banco ? String(r.destinatario_banco) : undefined,
        }
      : undefined,
    monto: r.monto === null || r.monto === undefined ? undefined : Number(r.monto),
    concepto: r.concepto ? String(r.concepto) : undefined,
  };
}

export async function listTemplates(): Promise<Template[]> {
  const sb = requireSupabase();
  const rows = await fetchAllRows((from, to) =>
    sb
      .from("plantillas_transferencia")
      .select("*")
      .order("nombre", { ascending: true })
      .order("id")
      .range(from, to),
  );
  return rows.map(mapTemplate);
}

export async function createTemplate(input: {
  nombre: string;
  tipo: TemplateType;
  /** CBU/CVU/alias (with its kind). Empty = generic template. */
  identifier?: string;
  destinatario?: RecipientInput;
  subcuentaOrigen?: string;
  monto?: number;
  concepto?: string;
}): Promise<Template> {
  const sb = requireSupabase();
  const customer_legajo = await sessionClientCode();
  const name = input.nombre.trim();
  if (!name) throw new Error("La plantilla necesita un nombre");

  // Generic template (no recipient): "Sueldos", "Rent", etc. The recipient is
  // chosen when it is applied. When one is provided, it is stored validated.
  const identifier = input.identifier?.trim() || "";
  const dest = identifier ? input.destinatario : undefined;

  const { data, error } = await sb
    .from("plantillas_transferencia")
    .insert({
      cliente_legajo: customer_legajo,
      nombre: name,
      tipo: input.tipo,
      subcuenta_origen: input.subcuentaOrigen || null,
      // "" instead of NULL for generic templates: the column ended up NOT NULL in
      // this project (the script ran before it was fixed). NULL also works; the UI
      // treats "" the same as NULL (no recipient).
      destinatario_identifier: identifier || "",
      destinatario_kind: identifier ? kindForDb(identifier) : "ALIAS",
      destinatario_nombre: dest ? dest.nombre || identifier || null : null,
      destinatario_alias: dest?.alias ?? null,
      destinatario_cbu: dest?.cbu ?? null,
      destinatario_cuit: dest?.cuit ?? null,
      destinatario_banco: dest?.banco ?? null,
      monto: input.monto != null && input.monto > 0 ? input.monto : null,
      concepto: input.concepto?.trim() || null,
    })
    .select()
    .single();

  if (error) fail(error);
  return mapTemplate(data as Record<string, unknown>);
}

export async function deleteTemplate(id: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from("plantillas_transferencia").delete().eq("id", id);
  if (error) fail(error);
}

/** Edita nombre, monto, origen de fondos y concepto de una plantilla. */
export async function updateTemplate(
  id: string,
  input: { nombre: string; monto?: number; subcuentaOrigen?: string; concepto?: string },
): Promise<Template> {
  const sb = requireSupabase();
  const name = input.nombre.trim();
  if (!name) throw new Error("La plantilla necesita un nombre");

  const { data, error } = await sb
    .from("plantillas_transferencia")
    .update({
      nombre: name,
      monto: input.monto != null && input.monto > 0 ? input.monto : null,
      subcuenta_origen: input.subcuentaOrigen || null,
      concepto: input.concepto?.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select()
    .single();

  if (error) fail(error);
  return mapTemplate(data as Record<string, unknown>);
}

// ============================================================================
// Transferencia unica por BDC (ledger): reservar -> enviar -> confirmar/cancelar
// ============================================================================

/**
 * Impuesto asignado al comercio que se cobra en la operación (DyC, IIBB...).
 * Lo calcula la base según Comercios › Impuestos › Usuarios.
 */
export type TaxAplicado = {
  impuestoId: string;
  codigo: string;
  nombre: string;
  /** Alícuota usada: IN_06 / OUT_06, PADRON o CUSTOM. */
  alicuotaCodigo: string | null;
  tipoCalculo: "Porcentaje" | "Monto fijo";
  alicuota: number;
  base: number;
  monto: number;
};

/** `taxes` de las RPC (cotizar / reservar / registrar) -> ImpuestoAplicado[]. */
export function parseTaxes(raw: unknown): TaxAplicado[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Record<string, unknown>[])
    .map((t) => ({
      impuestoId: String(t.tax_id ?? ""),
      codigo: String(t.tax_code ?? ""),
      nombre: String(t.tax_name ?? t.tax_code ?? ""),
      alicuotaCodigo: t.rate_code == null ? null : String(t.rate_code),
      tipoCalculo:
        t.calculation_type === "fixed_amount" ? ("Monto fijo" as const) : ("Porcentaje" as const),
      alicuota: Number(t.rate ?? 0),
      base: Number(t.taxable_base ?? 0),
      monto: Number(t.amount ?? 0),
    }))
    .filter((t) => t.monto > 0);
}

export type BdcReserve = {
  ok: boolean;
  id_txn: string;
  ya_registrada: boolean;
  ledger_status: "reserved" | "posted" | "reversed" | "unposted";
  /** Lo que recibe el destinatario. */
  monto: number;
  /** Comisión + IVA (los calcula la base según el CVU de origen). */
  comision: number;
  impuesto: number;
  /** Impuestos asignados (DyC, IIBB...): total y detalle crudo de la base. */
  tax_amount?: number;
  taxes?: unknown;
  total: number;
};

/**
 * Paso 1, ANTES de pedirle la transferencia al banco: reserva monto + comisión
 * + IVA (disponible -> retenido). Falla con "Saldo insuficiente" si no alcanza,
 * así nunca se envía plata que la subcuenta no tiene. Idempotente por TXID.
 */
export async function reserveBdcTransfer(input: {
  subcuentaOrigen: string;
  originId: string;
  destinatarioCbu: string;
  destinatarioNombre?: string | null;
  destinatarioCuit?: string | null;
  destinatarioBanco?: string | null;
  monto: number;
  concepto?: string | null;
}): Promise<BdcReserve> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc("reservar_transferencia_bdc", {
    p_subcuenta_origen: input.subcuentaOrigen,
    p_origin_id: input.originId,
    p_destinatario_cbu: input.destinatarioCbu,
    p_monto: input.monto,
    p_concepto: input.concepto ?? null,
    p_destinatario_nombre: input.destinatarioNombre ?? null,
    p_destinatario_cuit: input.destinatarioCuit ?? null,
    p_destinatario_banco: input.destinatarioBanco ?? null,
  });
  if (error) fail(error);
  const r = data as BdcReserve & { motivo?: string };
  // Rechazo de negocio (bloqueo, saldo o controles): la base la registra como
  // RECHAZADA y devuelve el motivo; nunca se envía al banco.
  if (r.ok === false) throw new Error(r.motivo || "La transferencia fue rechazada");
  return r;
}

/**
 * TXID for BDC: up to 22 chars, only [a-zA-Z0-9]. `MOLI${Date.now()}` collided
 * when two clients (or a double click) hit the same millisecond, and the
 * idempotent reservation then returned someone else's TXID.
 * Confirming / releasing the reservation is backend-only (POST /api/bdc/transfers).
 */
export function createOriginId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let rand = "";
  for (const b of bytes) rand += alphabet[b % alphabet.length];
  return `MOLI${Date.now().toString(36)}${rand}`.slice(0, 22);
}
// ============================================================================
// Cotizacion (solo lectura): el destinatario recibe el monto; comision, IVA e
// impuestos se suman y el total se debita del disponible.
// La calcula la base con la misma regla que cobra al enviar.
// ============================================================================

/** Comisión configurada en backoffice ("Carga de comisiones") que se aplica. */
export type FeeConfig = {
  modalidad: "Porcentaje" | "Fijo";
  porcentaje: number | null;
  montoFijo: number | null;
  /** % de IVA sobre la comisión, el cargado para esa comisión. */
  porcentajeImpuesto: number;
  /** Si es la del CVU de origen o la de toda la cuenta (respaldo). */
  alcance: "cvu" | "cuenta";
};

export type Quote = {
  monto: number;
  comision: number;
  impuesto: number;
  /** Impuestos asignados al comercio (vacío si no tiene ninguno que aplique). */
  impuestos: TaxAplicado[];
  impuestosTotal: number;
  /** Lo que se debita del disponible: monto + comisión + IVA + impuestos. */
  total: number;
  disponible: number;
  alcanza: boolean;
  faltante: number;
  /** Transferencia a otro CVU propio: no cobra comisión ni IVA. */
  interna: boolean;
  /** null = el cliente no tiene comisión de Retiro configurada. */
  config: FeeConfig | null;
};

export async function cotizarTransfer(input: {
  subcuentaOrigen: string;
  monto: number;
  destino?: string | null;
}): Promise<Quote> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc("cotizar_transferencia", {
    p_subcuenta_origen: input.subcuentaOrigen,
    p_monto: input.monto,
    p_destino: input.destino ?? null,
  });
  if (error) fail(error);
  const r = data as Record<string, unknown>;
  const c = r.config as Record<string, unknown> | null | undefined;
  return {
    monto: Number(r.monto),
    comision: Number(r.comision),
    impuesto: Number(r.impuesto),
    impuestos: parseTaxes(r.taxes),
    impuestosTotal: Number(r.tax_amount ?? 0),
    total: Number(r.total),
    disponible: Number(r.disponible),
    alcanza: Boolean(r.alcanza),
    faltante: Number(r.faltante),
    interna: Boolean(r.interna),
    config: c
      ? {
          modalidad: c.modalidad === "Fijo" ? "Fijo" : "Porcentaje",
          porcentaje: c.porcentaje == null ? null : Number(c.porcentaje),
          montoFijo: c.monto_fijo == null ? null : Number(c.monto_fijo),
          porcentajeImpuesto: Number(c.porcentaje_impuesto ?? 21),
          alcance: c.alcance === "cvu" ? "cvu" : "cuenta",
        }
      : null,
  };
}
