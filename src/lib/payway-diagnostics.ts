/**
 * Saneado de respuestas de la pasarela para diagnostico.
 *
 * Vive en su propio modulo, y no en `routes/payway.ts`, por dos razones. Una:
 * es una funcion pura sin dependencias, y como tal se puede testear sin montar
 * la app ni cargar configuracion -- que es la unica forma de garantizar que no
 * filtre un dato de tarjeta, porque un filtro de seguridad sin test es una
 * plegaria. Dos: `payway.ts` dice en su encabezado que aca "solo se orquesta", y
 * la logica de lavado es lo contrario.
 */

/**
 * Campos que nunca pueden salir del backend, en forma comparable.
 *
 * Se lavan por nombre en lugar de por ruta de respuesta porque la pasarela
 * anida la tarjeta en `card`, en `sub_payments[].card` y en otros niveles que
 * cambian segun la version de la API. Una lista de rutas se queda corta en
 * cuanto Payway agrega un nivel, y el fallo de esa lista es terminar
 * filtrando un PAN a un log o a un devtools.
 *
 * Se guardan ya normalizados (`securitycode`, no `security_code`) porque la
 * comparacion se hace con `claveComparable`.
 */
const CLAVES_SENSIBLES = new Set([
  "number",
  "cardnumber",
  "pan",
  "securitycode",
  "cvv",
  "cvvcode",
  "token",
  "cardtoken",
  "accesstoken",
  "apikey",
]);

/**
 * Rutas que SI se exponen aunque su nombre sea sensible.
 *
 * Se comparan por ruta completa y no por nombre de campo porque el conflicto es
 * real y no se resuelve con una blacklist: `card.number` es un PAN y hay que
 * ocultarlo, mientras que `card_holder.identification.number` es el documento
 * del titular -- que lo mandamos nosotros en el request, no la pasarela -- y
 * ocultarlo deja sin explicacion posible cualquier rechazo por documento
 * invalido. Con una regla solo por nombre, una de las dos dos cosas se rompe.
 */
const EXENTOS = new Set([
  "cardholderidentificationnumber",
  "cardholderidentification",
  "cardholdername",
]);

/** Cuanto se recorta antes de marcar el contenido como no inspeccionado. */
const PROFUNDIDAD_MAXIMA = 8;

/** Techo del texto crudo de una respuesta que no era JSON. */
const TEXTO_MAXIMO = 2000;

/**
 * Reduce una clave a su forma comparable: sin mayusculas y sin separadores.
 *
 * Sin esto, `card_token` y `cardToken` son dos entradas distintas y solo una
 * quedaria cubierta. Un filtro que depende de que el otro nombre las claves
 * exactamente igual es un filtro que falla en cuanto el otro cambia de estilo,
 * que es el caso normal.
 */
function claveComparable(k: string): string {
  return k.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Sanitiza la respuesta cruda de Payway antes de devolverla en `debug`.
 *
 * Se conservan `bin` y los ultimos 4 digitos a proposito: son los unicos datos
 * de tarjeta que el propio SDK de Payway publica, no identifican una cuenta
 * (6 de 16 como minimo), y son los que hacen diagnosticable un rechazo sin
 * exponer nada sensible. Lo que se oculta es lo que si identifica la tarjeta o
 * lo que permitiria reconstruir el cobro.
 *
 * El limite de profundidad existe para que un cuerpo anidado raro no produzca
 * una estructura enorme. Lo que se descarta a partir de ahi se marca como tal,
 * en vez de omitirlo en silencio: asi se nota que se recorto en lugar de creer
 * que la pasarela no lo mando.
 */
export function sanitizePaywayResponse(value: unknown): unknown {
  return sanear(value, "", 0);
}

/**
 * Recorrida recursiva. Lleva la ruta acumulada porque hay decisiones que
 * dependen de DONDE esta el campo, no solo de como se llama (ver `EXENTOS`).
 *
 * Los indices de un array no entran en la ruta: en una lista de sub-pagos todos
 * los elementos comparten estructura, asi que agregar `0`, `1`, ... solo
 * multiplicaria las rutas que hay que mantener sin cambiar ninguna decision.
 */
function sanear(value: unknown, ruta: string, depth: number): unknown {
  if (depth > PROFUNDIDAD_MAXIMA) return "[recortado por profundidad]";
  if (Array.isArray(value)) return value.map((v) => sanear(v, ruta, depth + 1));
  if (!value || typeof value !== "object") return value;

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const norm = claveComparable(k);
    const rutaHija = `${ruta}${norm}`;

    if (CLAVES_SENSIBLES.has(norm) && !EXENTOS.has(rutaHija)) {
      out[k] = "[oculto]";
      continue;
    }
    out[k] = sanear(v, rutaHija, depth + 1);
  }
  return out;
}

/**
 * Cuerpo crudo de un error de pasarela, listo para el diagnostico.
 *
 * Se separa del resto porque hay dos casos que no son el mismo y no conviene
 * mezclarlos: cuando Payway contesto con JSON, el cuerpo parseado es el dato;
 * cuando contesto con HTML o texto plano --tipico de un proxy o un WAF-- lo
 * relevante es el texto. Sin `rawText`, un 502 de un proxy y un 502 de Payway
 * producen el mismo error vacio.
 */
export function cuerpoCrudoDe(err: unknown): Record<string, unknown> {
  const paywayErr = err as { rawBody?: unknown; rawText?: string | null } | null;
  if (!paywayErr || typeof paywayErr !== "object") return {};

  if (paywayErr.rawBody != null) {
    return { paywayResponse: sanitizePaywayResponse(paywayErr.rawBody) };
  }

  const texto = (paywayErr.rawText ?? "").trim();
  return texto ? { paywayResponseTexto: texto.slice(0, TEXTO_MAXIMO) } : {};
}
