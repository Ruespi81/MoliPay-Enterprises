/**
 * PAY-IN (cobros): notificaciones que manda Banco de Comercio por WEBHOOK cuando
 * entra una transferencia a un CBU/CVU nuestro.
 *
 * Formato real (docs BDC, "Envio de Notificación"):
 * {
 *   "idEstado": 0, "mensaje": "OK",
 *   "datos": {
 *     "descMov": "CREDITO POR CREDIN",
 *     "fechaMovimiento": "25-12-2025 12:10:10",
 *     "signoOperacion": "+",
 *     "importe": "126433.46",
 *     "codEstado": "000", "desEstado": "Procesado Correctamente",
 *     "infoAdicional": {
 *       "idCoelsa": "0EWRWEREWRQWERQWERWEQ",
 *       "cbuOrigen": "000...001", "cuitOrigen": "...",
 *       "cbuDestino": "000...002", "cuitDestino": "...",
 *       "titular": "NOMBRE DEL ORIGEN"
 *     }
 *   }
 * }
 *
 * Aca viven el parseo y la normalizacion (funciones puras, con tests), para que
 * la ruta solo se ocupe de la base de datos.
 */

export type DepositNotification = {
  /** id unico del movimiento en COELSA: es la clave de idempotencia. */
  idCoelsa: string;
  /** Importe acreditado (positivo). */
  importe: number;
  /** CBU/CVU que RECIBIO la plata (el nuestro). */
  cbuDestino: string;
  /** Quien transfirio. */
  cbuOrigen: string;
  cuitOrigen: string;
  titularOrigen: string;
  /** Fecha del movimiento en ISO (o null si no vino/vino mal). */
  fecha: string | null;
  descripcion: string;
  estadoCodigo: string;
};

const txt = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());

/** `1.234.567` con sep `.`: primer grupo de 1 a 3 digitos y el resto de exactamente 3. */
const agrupadoDeMiles = (v: string, sep: string): boolean => {
  const [primero, ...resto] = v.split(sep);
  return /^\d{1,3}$/.test(primero ?? "") && resto.every((g) => /^\d{3}$/.test(g));
};

const aCentavos = (n: number): number | null => {
  if (!Number.isFinite(n)) return null;
  const c = Math.round(n * 100);
  return Math.abs(n * 100 - c) < 1e-6 ? c / 100 : null;
};

/**
 * Importe de una notificacion a pesos con, como maximo, dos decimales.
 *
 * Acepta el formato de la doc de BDC (`"126433.46"`), el local (`"126.433,46"`),
 * el anglosajon (`"126,433.46"`) y numeros. Devuelve `null` cuando el valor es
 * ambiguo o no es un importe valido (mas de dos decimales, letras, agrupacion
 * rota): preferimos rechazar la notificacion antes que acreditar un monto
 * distinto del que envio el banco.
 *
 * Un unico separador seguido de exactamente tres digitos se lee como separador
 * de miles (`"1,234"` y `"1.234"` son 1234), porque un importe en pesos no tiene
 * tres decimales.
 */
export function parseImporte(raw: unknown): number | null {
  if (typeof raw === "number") return aCentavos(raw);

  const s = txt(raw).replace(/\s/g, "");
  if (!/^\d[\d.,]*$/.test(s)) return null;

  const ultimaComa = s.lastIndexOf(",");
  const ultimoPunto = s.lastIndexOf(".");
  const hayAmbos = ultimaComa >= 0 && ultimoPunto >= 0;

  let enteros: string;
  let decimales = "";
  if (hayAmbos) {
    const decimal = ultimaComa > ultimoPunto ? "," : ".";
    const miles = decimal === "," ? "." : ",";
    const idx = s.lastIndexOf(decimal);
    enteros = s.slice(0, idx);
    decimales = s.slice(idx + 1);
    // El separador decimal no puede aparecer antes, y el de miles agrupa de a 3.
    if (enteros.includes(decimal)) return null;
    if (!agrupadoDeMiles(enteros, miles)) return null;
    enteros = enteros.split(miles).join("");
  } else {
    const sep = ultimaComa >= 0 ? "," : ultimoPunto >= 0 ? "." : "";
    if (!sep) {
      enteros = s;
    } else {
      const partes = s.split(sep);
      const cola = partes[partes.length - 1]!;
      if (partes.length > 2) {
        // Varias apariciones: solo es valido como agrupacion de miles.
        if (!agrupadoDeMiles(s, sep)) return null;
        enteros = partes.join("");
      } else if (cola.length === 3) {
        // "1,234" / "1.234": miles (un importe no tiene tres decimales).
        if (partes[0]!.length > 3) return null;
        enteros = partes.join("");
      } else if (cola.length >= 1 && cola.length <= 2) {
        enteros = partes[0]!;
        decimales = cola;
      } else {
        return null;
      }
    }
  }

  if (decimales.length > 2 || !/^\d+$/.test(enteros) || (decimales && !/^\d+$/.test(decimales))) return null;
  return aCentavos(Number(decimales ? `${enteros}.${decimales}` : enteros));
}

/**
 * "25-12-2025 12:10:10" -> "2025-12-25T12:10:10-03:00" (ISO).
 * BDC manda la hora LOCAL argentina, asi que se le agrega el offset -03:00 para
 * que la base guarde el instante correcto (si no, quedaria 3 horas corrido).
 * null si no se puede interpretar (no inventa fecha).
 */
export function parseFechaBdc(raw: unknown): string | null {
  const s = txt(raw);
  if (!s) return null;

  // dd-mm-yyyy hh:mm[:ss]
  const m = s.match(/^(\d{2})-(\d{2})-(\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (m) {
    const [, dd, mm, yyyy, hh, min, ss] = m;
    return `${yyyy}-${mm}-${dd}T${hh}:${min}:${ss ?? "00"}-03:00`;
  }

  // Ya viene en ISO (con su propio offset/Z): se respeta tal cual.
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Normaliza la notificacion al shape interno. Acepta:
 *  - el formato real de BDC (`datos.infoAdicional`)
 *  - el formato del preview / plano (`notification` o campos sueltos)
 * Devuelve null si falta lo minimo para poder acreditar (idCoelsa, importe > 0, cbuDestino).
 */
export function normalizarNotificacion(body: unknown): DepositNotification | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const datos = (b.datos ?? {}) as Record<string, unknown>;
  const info = (datos.infoAdicional ?? {}) as Record<string, unknown>;
  const preview = (b.notification ?? {}) as Record<string, unknown>;

  const pick = (...vals: unknown[]): string => {
    for (const v of vals) {
      const s = txt(v);
      if (s) return s;
    }
    return "";
  };

  const idCoelsa = pick(info.idCoelsa, preview.idCoelsa, b.idCoelsa);
  const cbuDestino = pick(info.cbuDestino, preview.cbuDestino, b.cbuDestino);
  const importe = parseImporte(
    pick(datos.importe, preview.importe, b.importe) || (datos.importe ?? preview.importe ?? b.importe),
  );

  if (!idCoelsa || !cbuDestino || importe === null || importe <= 0) return null;

  return {
    idCoelsa,
    importe,
    cbuDestino,
    cbuOrigen: pick(info.cbuOrigen, preview.cbuOrigen, b.cbuOrigen),
    cuitOrigen: pick(info.cuitOrigen, preview.cuitOrigen, b.cuitOrigen),
    titularOrigen: pick(info.titular, preview.titular, b.titular),
    fecha: parseFechaBdc(pick(datos.fechaMovimiento, b.fechaMovimiento, preview.fechaMovimiento)),
    descripcion: pick(datos.descMov, b.descMov) || "Transferencia recibida",
    estadoCodigo: pick(datos.codEstado, b.codEstado) || "000",
  };
}
