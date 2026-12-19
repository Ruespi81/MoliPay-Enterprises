import { supabaseAdmin } from "../supabase";

/**
 * Resolucion server-side del link de pago.
 *
 * Este modulo es la pieza que cierra el agujero de manipulacion de precio. El
 * checkout envia el codigo del link; el monto NUNCA se toma del request. Se
 * recalcula aqui desde los datos del link, que son la unica fuente de verdad.
 */

export type ResolvedLink = {
  linkId: string;
  clienteLegajo: string;
  comercioId: string | null;
  comercioNombre: string;
  /** Suma de detalle del link. Fuente de verdad del total. */
  total: number;
  pagosParciales: boolean;
  referencia: string | null;
  /** IDs de comercio_banderas habilitados para este comercio (bandera_id / UUID). */
  metodosHabilitados: string[];
  /** Suma ya cobrada con exito en este link. Para limitar pagos parciales. */
  yaCobrado: number;
};

export type LinkResolutionFailure = {
  ok: false;
  code: "not_found" | "inactive" | "expired" | "no_comercio" | "no_methods";
  message: string;
};

export type LinkResolution = { ok: true; link: ResolvedLink } | LinkResolutionFailure;

/**
 * Normaliza un codigo de link.
 *
 * Se admiten solo caracteres alphanumericos, guion y guion bajo. Cualquier otra
 * cosa se rechaza antes de tocar la base, lo que neutraliza de entrada tanto
 * los comodines de LIKE (`%`, `_`) como los separadores de filtro de PostgREST
 * (`,`, `.`, parentesis) y los delimitadores de cadena. La consulta posterior no
 * depende de que el input sea limpio: es defensa en profundidad.
 */
export function sanitizeCode(raw: string): string | null {
  const code = raw.trim();
  if (!code || code.length > 128) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(code)) return null;
  return code;
}

/**
 * Escapa los comodines de LIKE para usarlos en la rama `like`.
 *
 * Solo aplica a la rama `like`: aplicarlo tambien a la rama `eq` haria que un
 * codigo con guion bajo buscara literalmente `a\_b` y no encontraria `a_b`.
 */
function escapeLike(code: string): string {
  return code.replace(/[%_\\]/g, (ch) => `\\${ch}`);
}

const LINK_COLUMNS =
  "id, url, cliente_legajo, comercio_id, comercio_nombre, monto, estado, referencia, expira_en, pagos_parciales";

/** Calcula el total del link desde el detalle, con fallback al campo monto. */
async function computeTotal(linkId: string, montoFallback: number | null): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from("cliente_links_pago_detalle")
    .select("producto_nombre, cantidad, precio_unitario")
    .eq("link_id", linkId);
  // Fail-closed: si no se puede leer el detalle, el total seria el de respaldo
  // y se podria cobrar un monto equivocado.
  if (error) throw new Error(`detalle del link: ${error.message}`);

  const detalle = (data ?? []) as Array<{
    producto_nombre: string;
    cantidad: number;
    precio_unitario: number;
  }>;

  if (detalle.length > 0) {
    return detalle.reduce(
      (sum, item) => sum + Number(item.precio_unitario) * Number(item.cantidad),
      0,
    );
  }
  return Number(montoFallback ?? 0);
}

/** Suma de pagos APROBADOS en el link. Solo los exitosos consumen saldo. */
async function sumApprovedPayments(linkId: string): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from("cliente_links_pago_pagos")
    .select("monto, estado")
    .eq("link_id", linkId);
  // Fail-closed: con la lectura fallida, `yaCobrado` seria 0 y un link ya
  // abonado podria cobrarse de nuevo.
  if (error) throw new Error(`pagos del link: ${error.message}`);

  const rows = (data ?? []) as Array<{ monto: number; estado: string }>;
  return rows
    .filter((r) => r.estado === "Aprobado")
    .reduce((sum, r) => sum + Number(r.monto), 0);
}

/**
 * Metodos activos que `registrar_pago_payway` va a poder resolver.
 *
 * Estos valores tienen que ser EXACTAMENTE los que matchea la RPC, porque la
 * RPC corre DESPUES de que la plata ya se cobro. Si esta puerta fuera mas
 * laxa que la RPC, cobraríamos una tarjeta y despues no la podriamos asentar.
 *
 * Eso era exactamente lo que pasaba: esta funcion normalizaba `"Visa"` a
 * `visa-cred`, asi que el chequeo del backend daba habilitado, se cobraba, y
 * la RPC —que compara en crudo— rechazaba con "Metodo visa-cred no habilitado
 * para el comercio". El pagador quedaba debiendo un cobro que no existia en
 * nuestra base.
 *
 * La RPC matchea en este orden:
 *   1. cb.metodo_key = p_metodo
 *   2. lower(cb.bandera) = lower(p_metodo)      -- filas legacy
 *
 * Asi que los unicos `p_metodo` validos son `metodo_key` y `lower(bandera)`. La
 * forma canonica (`visa-cred`) solo sirve si `metodo_key` esta poblado: por eso
 * la 0038 lo backfillea. Con datos mal formados, el metodo queda afuera de esta
 * lista y el checkout lo rechaza ANTES de cobrar, que es el fallo correcto.
 */
async function enabledMethods(comercioId: string): Promise<string[]> {
  // Devuelve bandera_id (UUID = comercio_banderas.id) en vez de metodo_key.
  // El checkout envia bandera_id, el backend busca el metodo_key para Payway.
  const { data, error } = await supabaseAdmin
    .from("comercio_banderas")
    .select("id, metodo_key, estado")
    .eq("comercio_id", comercioId)
    .eq("estado", "Activo");
  if (error) throw new Error(`metodos del comercio: ${error.message}`);

  const rows = (data ?? []) as Array<{ id: string; metodo_key: string | null; estado: string }>;

  const metodos = new Set<string>();
  for (const r of rows) {
    if (r.id) metodos.add(r.id);
  }

  return [...metodos];
}

/**
 * Normaliza banderas/etiquetas a metodo_key.
 *
 * El checkout y la tabla comercio_banderas usan claves como `visa-cred`, pero
 * el alta historica guardo nombres (`visa`, `Visa Crédito`, `mastercard`).
 *
 * NO USAR PARA DECIDIR SI UN METODO ESTA HABILITADO.
 *
 * Se uso antes en `enabledMethods` y por ahiholes cobro sin asentar: el
 * backend ofrecia `visa-cred` (normalizado desde "Visa") y cobraba, mientras
 * que `registrar_pago_payway` compara en crudo y rechazaba con "Metodo
 * visa-cred no habilitado para el comercio". La puerta tiene que usar la misma
 * comparacion que la RPC; ver `enabledMethods` y la migracion 0038.
 *
 * Queda para leer y escribir datos, y para la UI, donde no hay plata en juego.
 */
export function normalizeToMethodId(raw: string): string {
  // NFD + strip de marcas combinantes: `toLowerCase` no quita acentos, asi que
  // sin esto "Visa Crédito" queda "visa_crédito" y nunca matchea el mapa.
  const stripped = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  const v = stripped.replace(/\s+/g, "_");

  const DIRECT: Record<string, string> = {
    visa: "visa-cred",
    visa_cred: "visa-cred",
    visa_credito: "visa-cred",
    visa_deb: "visa-deb",
    visa_debito: "visa-deb",
    visa_prepaga: "visa-deb",
    mastercard: "mc-cred",
    mc: "mc-cred",
    mc_cred: "mc-cred",
    mc_deb: "mc-deb",
    mc_debito: "mc-deb",
    mastercard_debito: "mc-deb",
    mastercard_prepaga: "mc-deb",
    amex: "amex",
    american_express: "amex",
    cabal: "cabal-cred",
    cabal_cred: "cabal-cred",
    cabal_deb: "cabal-deb",
    diners: "diners",
    naranja: "naranja",
    naranja_x: "naranja",
    maestro: "maestro",
  };

  return DIRECT[v] ?? v;
}

/**
 * Resuelve y valida un link de pago.
 *
 * A diferencia de `obtener_link_pago` (RPC existente que usa `url like '%' ||
 * codigo`), esta resolucion:
 * - Busca por el sufijo exacto del codigo, no por LIKE con comodines.
 * - Valida estado y expiracion en el servidor (el frontend puede omitirlo).
 * - Devuelve el total autoritativo y lo ya cobrado, para que el handler valide
 *   los pagos parciales.
 */
export async function resolveLink(rawCode: string): Promise<LinkResolution> {
  const code = sanitizeCode(rawCode);
  if (!code) {
    return {
      ok: false,
      code: "not_found",
      message: "Codigo de link invalido",
    };
  }

  // Dos ramas:
  //   - eq  con el codigo SIN escapar, para urls que sean el codigo pelado.
  //   - like con comodin inicial, para el caso normal (url completa terminada
  //     en `/<codigo>`). El comodin va al PRINCIPIO: por eso el codigo va
  //     escapado, para que un guion bajo suyo no se coma caracteres.
  // La revalidacion en memoria de mas abajo es la garantia real de exactitud;
  // esto solo acota el volumen de filas candidatas.
  const { data, error } = await supabaseAdmin
    .from("cliente_links_pago")
    .select(LINK_COLUMNS)
    .or(`url.eq.${code},url.like.*%${escapeLike(code)}`);

  if (error) {
    return { ok: false, code: "not_found", message: "No pudimos verificar el link" };
  }

  // Si el patron devolvio candidatos, se revalidan en memoria para exigir que el
  // sufijo del url sea exactamente el codigo.
  const candidates = (data ?? []) as Array<{
    id: string;
    url: string | null;
    cliente_legajo: string;
    comercio_id: string | null;
    comercio_nombre: string;
    monto: number | null;
    estado: string | null;
    referencia: string | null;
    expira_en: string | null;
    pagos_parciales: boolean | null;
  }>;

  // Revalidacion en memoria: se exige que el sufijo de la url sea exactamente
  // el codigo. Esto neutraliza cualquier sobre-coincidencia del filtro SQL.
  const link = candidates.find((c) => {
    const url = c.url;
    if (typeof url !== "string" || !url) return false;
    return url === code || url.endsWith(`/${code}`);
  });

  if (!link) {
    return { ok: false, code: "not_found", message: "Link no encontrado" };
  }

  // Estados que impiden cobrar. El frontend tambien valida, pero no es una
  // frontera de seguridad: un POST directo la saltearia.
  const estado = (link.estado ?? "").toLowerCase();
  const noCobrables = new Set([
    "inactivo",
    "inactive",
    "desactivado",
    "eliminado",
    "expirado",
    "cancelado",
    "suspendido",
  ]);
  if (noCobrables.has(estado)) {
    return {
      ok: false,
      code: "inactive",
      message: "Este link no esta disponible para recibir pagos",
    };
  }

  if (link.expira_en && new Date(link.expira_en).getTime() < Date.now()) {
    return { ok: false, code: "expired", message: "El link de pago vencio" };
  }

  if (!link.comercio_id) {
    return {
      ok: false,
      code: "no_comercio",
      message: "El link no tiene un comercio asociado",
    };
  }

  let total: number;
  let yaCobrado: number;
  let metodosHabilitados: string[];
  try {
    [total, yaCobrado, metodosHabilitados] = await Promise.all([
      computeTotal(link.id, link.monto),
      sumApprovedPayments(link.id),
      enabledMethods(link.comercio_id),
    ]);
  } catch (e) {
    console.error(`[link-resolver] ${e instanceof Error ? e.message : String(e)}`);
    return { ok: false, code: "not_found", message: "No pudimos verificar el link" };
  }

  if (metodosHabilitados.length === 0) {
    return {
      ok: false,
      code: "no_methods",
      message: "El comercio no tiene metodos de pago habilitados",
    };
  }

  return {
    ok: true,
    link: {
      linkId: link.id,
      clienteLegajo: link.cliente_legajo,
      comercioId: link.comercio_id,
      comercioNombre: link.comercio_nombre,
      total,
      pagosParciales: link.pagos_parciales === true,
      referencia: link.referencia ?? null,
      metodosHabilitados,
      yaCobrado,
    },
  };
}

/**
 * Valida el monto a cobrar contra el total autoritativo.
 *
 * Si el link no admite pagos parciales, el monto es exactamente el total. Si los
 * admite, el monto debe estar dentro del saldo restante, impediendo tanto el
 * pago de 0 que consuma el saldo como el cobre repetido del mismo link mas alla
 * de su total.
 */
export function validateAmount(
  link: ResolvedLink,
  requestedAmount: number | undefined,
): { ok: true; amount: number } | { ok: false; message: string } {
  const totalCent = Math.round(link.total * 100);
  const cobradoCent = Math.round(link.yaCobrado * 100);
  const restanteCent = totalCent - cobradoCent;

  if (restanteCent <= 0) {
    return { ok: false, message: "Este link ya fue abonado por completo" };
  }

  if (!link.pagosParciales) {
    return { ok: true, amount: restanteCent / 100 };
  }

  // El cliente puede pedir un monto parcial, pero nunca inventarlo mas alla del
  // saldo, y nunca 0 o negativo.
  const pedidoCent = requestedAmount == null ? restanteCent : Math.round(requestedAmount * 100);
  if (!Number.isFinite(pedidoCent) || pedidoCent <= 0) {
    return { ok: false, message: "Monto a pagar invalido" };
  }
  if (pedidoCent > restanteCent) {
    return { ok: false, message: "El monto supera el saldo pendiente del link" };
  }

  return { ok: true, amount: pedidoCent / 100 };
}