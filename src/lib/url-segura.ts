import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Control anti-SSRF de las URLs de webhook que registra el comercio.
 *
 * Solo HTTPS, sin credenciales en la URL, y el host tiene que resolver a IPs
 * publicas: nada de localhost, redes privadas, link-local ni metadata de la
 * nube (169.254.169.254). Se vuelve a controlar en cada envio, porque el DNS
 * puede cambiar despues de registrarla.
 */

function ipv4Privada(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** Expande una IPv6 a sus 8 grupos de 16 bits, o null si no es valida. */
function gruposIpv6(ip: string): number[] | null {
  let s = ip.toLowerCase().split("%")[0]!;
  // Forma con IPv4 al final (::ffff:1.2.3.4): se convierte a dos grupos hex.
  const v4 = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const o = v4[2]!.split(".").map(Number);
    if (o.some((n) => n > 255)) return null;
    s = `${v4[1]}${((o[0]! << 8) | o[1]!).toString(16)}:${((o[2]! << 8) | o[3]!).toString(16)}`;
  }
  const mitades = s.split("::");
  if (mitades.length > 2) return null;
  const parse = (t: string) => (t ? t.split(":") : []);
  const izq = parse(mitades[0]!);
  const der = mitades.length === 2 ? parse(mitades[1]!) : [];
  const faltan = 8 - izq.length - der.length;
  if (mitades.length === 2 ? faltan < 1 : faltan !== 0) return null;
  const todos = [...izq, ...Array(mitades.length === 2 ? faltan : 0).fill("0"), ...der];
  const grupos = todos.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return grupos.length === 8 && grupos.every((g) => !Number.isNaN(g)) ? grupos : null;
}

function ipPrivada(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return ipv4Privada(ip);
  if (v === 6) {
    // `new URL` normaliza ::ffff:10.0.0.1 a ::ffff:a00:1, asi que se comparan
    // los grupos y no el texto.
    const g = gruposIpv6(ip);
    if (!g) return true;
    const aV4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
    // ::/96 (compatible) y ::ffff:0:0/96 (mapeada): decide la IPv4 embebida.
    if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0 || g[5] === 0xffff)) {
      return ipv4Privada(aV4(g[6]!, g[7]!));
    }
    // 64:ff9b::/96 (NAT64): traduce a una IPv4 arbitraria.
    if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
      return ipv4Privada(aV4(g[6]!, g[7]!));
    }
    // 2002::/16 (6to4) lleva la IPv4 en los grupos 1 y 2.
    if (g[0] === 0x2002) return ipv4Privada(aV4(g[1]!, g[2]!));
    return (
      (g[0]! & 0xfe00) === 0xfc00 || // fc00::/7 unique local
      (g[0]! & 0xffc0) === 0xfe80 || // fe80::/10 link-local
      (g[0]! & 0xffc0) === 0xfec0 || // fec0::/10 site-local (obsoleto)
      (g[0]! & 0xff00) === 0xff00 // multicast
    );
  }
  return true;
}

/** Devuelve un motivo si la URL no se puede usar, o null si esta bien. */
export async function motivoUrlNoPermitida(raw: string): Promise<string | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "URL inválida";
  }
  if (url.protocol !== "https:") return "La URL debe usar HTTPS";
  if (url.username || url.password) return "La URL no puede incluir usuario o contraseña";
  if (raw.length > 500) return "La URL supera los 500 caracteres";
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return "La URL apunta a una red interna";
  }
  let direcciones: string[];
  try {
    direcciones = isIP(host) ? [host] : (await lookup(host, { all: true })).map((d) => d.address);
  } catch {
    return "No se pudo resolver el dominio de la URL";
  }
  if (direcciones.length === 0 || direcciones.some(ipPrivada)) return "La URL apunta a una red interna o privada";
  return null;
}
