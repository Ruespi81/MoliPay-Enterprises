import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { env } from "../env";

/**
 * Llaves de la API publica y sus secretos.
 *
 * - API Key (`mp_test_...` / `mp_live_...`): identificador publico; el prefijo
 *   define el ambiente.
 * - Secret (`mp_sec_...`): firma HMAC-SHA256 de cada request. Para verificar
 *   una firma hace falta el secreto en claro, por eso NO se guarda un hash: se
 *   guarda cifrado con AES-256-GCM y la llave `API_SECRETS_KEY` (32 bytes en
 *   base64) que solo tiene este backend. Se muestra una sola vez al generarlo.
 * - Webhook secret (`whsec_...`): firma de los webhooks salientes.
 */

const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function aleatorio(largo: number): string {
  let s = "";
  for (let i = 0; i < largo; i++) s += ALFABETO[randomInt(ALFABETO.length)];
  return s;
}

export type Ambiente = "Homologacion" | "Produccion";

export function generarLlave(ambiente: Ambiente): { apiKey: string; secret: string } {
  return {
    apiKey: `${ambiente === "Produccion" ? "mp_live_" : "mp_test_"}${aleatorio(32)}`,
    secret: `mp_sec_${aleatorio(48)}`,
  };
}

export function generarSecretoWebhook(): string {
  return `whsec_${aleatorio(40)}`;
}

let llaveCache: Buffer | null = null;

/** Llave de cifrado, o null si `API_SECRETS_KEY` no esta configurada o es invalida. */
function llaveCifrado(): Buffer | null {
  if (llaveCache) return llaveCache;
  const raw = env.API_SECRETS_KEY;
  if (!raw) return null;
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32) return null;
  llaveCache = buf;
  return buf;
}

export function cifradoDisponible(): boolean {
  return llaveCifrado() !== null;
}

/** `v1:` + base64(iv[12] | tag[16] | ciphertext). */
export function cifrarSecreto(secreto: string): string {
  const key = llaveCifrado();
  if (!key) throw new Error("API_SECRETS_KEY no configurada (32 bytes en base64)");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(secreto, "utf8"), cipher.final()]);
  return `v1:${Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64")}`;
}

export function descifrarSecreto(cifrado: string): string {
  const key = llaveCifrado();
  if (!key) throw new Error("API_SECRETS_KEY no configurada (32 bytes en base64)");
  if (!cifrado.startsWith("v1:")) throw new Error("Formato de secreto desconocido");
  const buf = Buffer.from(cifrado.slice(3), "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
}

export function hmacHex(secreto: string, mensaje: string): string {
  return createHmac("sha256", secreto).update(mensaje, "utf8").digest("hex");
}

/** Comparacion en tiempo constante de dos firmas hex. */
export function firmasIguales(a: string, b: string): boolean {
  const ba = Buffer.from(a.toLowerCase(), "utf8");
  const bb = Buffer.from(b.toLowerCase(), "utf8");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/**
 * Comparacion en tiempo constante de dos secretos compartidos (frase del webhook,
 * `x-cron-secret`). Se comparan los SHA-256 para que el largo no se filtre y
 * `timingSafeEqual` reciba siempre buffers de igual tamano.
 */
export function secretosIguales(recibido: string | undefined | null, esperado: string): boolean {
  if (!recibido || !esperado) return false;
  const a = createHash("sha256").update(recibido, "utf8").digest();
  const b = createHash("sha256").update(esperado, "utf8").digest();
  return timingSafeEqual(a, b);
}

/**
 * Mensaje que firma el comercio:
 *   `${timestamp}.${METODO}.${ruta_con_query}.${body_crudo}`
 * El timestamp va dentro de la firma: si no, la ventana anti-replay no sirve.
 */
export function mensajeFirmado(timestamp: string, metodo: string, rutaConQuery: string, body: string): string {
  return `${timestamp}.${metodo.toUpperCase()}.${rutaConQuery}.${body}`;
}

/** SHA-256 hex: permite encontrar la llave a partir de la Secret Key (Bearer). */
export function sha256Hex(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

export function ultimos4(s: string): string {
  return s.slice(-4);
}
