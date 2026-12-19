const encoder = new TextEncoder();

export const BDC_TRANSFER_URI = "movements/transfer-request";

export function bdcMessageToSign(uri: string, payload: string): string {
  return `[${uri}]${payload}`;
}

export async function signBdcPayload(uri: string, payload: string, secretKey: string): Promise<string> {
  if (!secretKey) throw new Error("Falta BDC_SECRET_KEY para firmar X-SIGNATURE");

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secretKey),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(bdcMessageToSign(uri, payload)));

  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
