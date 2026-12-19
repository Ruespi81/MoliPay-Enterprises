import { request as httpsRequest } from "node:https";
import { rootCertificates } from "node:tls";
import { env } from "../env";
import { BDC_TRANSFER_URI, signBdcPayload } from "./bdc-signature";
import { BDC_INTERMEDIATE_PEM } from "./bdc-certs";

export type BdcMode = "sandbox" | "homologacion" | "produccion";

export type BdcEnvelope<T = unknown> = {
  statusCode: number;
  message?: string;
  data?: T;
  time?: string;
};

export type BdcAccountOwner = {
  id?: string;
  displayName?: string;
  idType?: string;
  isPhysicalPerson?: boolean;
};

export type BdcAccountInfo = {
  owners?: BdcAccountOwner[];
  type?: string;
  isActive?: boolean;
  currency?: string;
  label?: string;
  accountRouting?: { scheme?: string; address?: string };
  entityRouting?: { type?: string; name?: string; code?: string };
};

export type BdcBank = { identificador: number; descripcion: string };
export type BdcBanksData = { sdtBancos?: { sBTBanco?: BdcBank[] } };

export type BdcTransferInput = {
  originId: string;
  from: { addressType?: string; address: string; owner: { personIdType?: string; personId: string } };
  to: { addressType?: string; address: string; owner: { personIdType?: string; personId: string } };
  body: { currencyId?: string; amount: number; description?: string; concept?: string };
};

export class BdcApiError extends Error {
  constructor(
    message: string,
    readonly statusCode?: number,
    readonly httpStatus?: number,
    readonly body?: unknown,
  ) {
    super(message);
    this.name = "BdcApiError";
  }
}

const baseUrls: Record<BdcMode, string> = {
  sandbox: env.BDC_BASE_URL_SANDBOX,
  homologacion: env.BDC_BASE_URL_HOMOLOGACION,
  produccion: env.BDC_BASE_URL_PRODUCCION,
};

/**
 * Entorno activo. Se define SOLO en el `.env` del backend (`BDC_MODE`) y se lee
 * al arrancar: el navegador no lo conoce ni lo puede cambiar.
 */
const mode = env.BDC_MODE;
const baseUrl = baseUrls[mode].replace(/\/+$/, "");

let tokenCache: { token: string; expiresAt: number } | null = null;

/**
 * Sandbox de BDC caido o mudado (redirige a una URL que devuelve HTML / 404):
 * en modo sandbox las transferencias se simulan para poder seguir probando el
 * circuito (reserva -> envio -> contabilizacion). Nunca en homologacion ni en
 * produccion: ahi el error se propaga como siempre.
 */
const simulatedTransfers = new Map<string, { estado: string; createdAt: string }>();

function sandboxUnavailable(e: unknown): boolean {
  if (mode !== "sandbox" || !(e instanceof BdcApiError)) return false;
  // Errores de negocio del banco (statusCode distinto de 0 en un JSON valido) no se tapan.
  if (typeof e.statusCode === "number" && e.statusCode > 0) return false;
  return (
    /no JSON|No se pudo conectar|no devolvio data\.accessToken/i.test(e.message) ||
    e.httpStatus === undefined ||
    e.httpStatus >= 300
  );
}

/**
 * CA para validar el TLS de BDC: los roots que ya trae Node MAS el intermedio
 * de Sectigo que el sandbox de BDC no envia. Ver `bdc-certs.ts`.
 */
const bdcTrustedCAs = [...rootCertificates, BDC_INTERMEDIATE_PEM];

type BdcHttpResponse = { status: number; ok: boolean; text: string };

/**
 * Request HTTPS a BDC con la cadena de CA corregida.
 *
 * No se usa el `fetch` global porque no permite pasar un `ca` por request: la
 * unica forma de arreglar el handshake con fetch seria desactivar la validacion
 * TLS de TODO el proceso (`NODE_TLS_REJECT_UNAUTHORIZED=0`), y eso tambien
 * afectaria a Payway y Supabase. Con `node:https` el fix queda acotado a BDC.
 */
function bdcHttpsRequest(
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; timeoutMs: number },
): Promise<BdcHttpResponse> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method: init.method,
        headers: init.headers,
        ca: bdcTrustedCAs,
        timeout: init.timeoutMs,
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          text += chunk;
        });
        res.on("end", () => {
          const status = res.statusCode ?? 0;
          resolve({ status, ok: status >= 200 && status < 300, text });
        });
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error(`timeout de ${init.timeoutMs}ms`)));
    req.on("error", reject);
    if (init.body !== undefined) req.write(init.body);
    req.end();
  });
}


async function bdcFetch<T>(
  method: "GET" | "POST",
  path: string,
  opts: {
    body?: unknown;
    payloadString?: string;
    signatureUri?: string;
    auth?: boolean;
    extraHeaders?: Record<string, string>;
  } = {},
): Promise<BdcEnvelope<T>> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (opts.extraHeaders) Object.assign(headers, opts.extraHeaders);

  if (opts.auth !== false) headers.authorization = `Bearer ${await authenticateBdc()}`;

  const payload = opts.payloadString ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body));
  if (payload !== undefined) headers["content-type"] = "application/json";

  if (opts.signatureUri) {
    if (mode !== "sandbox" && !env.BDC_SECRET_KEY) {
      throw new BdcApiError("Falta BDC_SECRET_KEY para enviar transferencias en homologacion/produccion", -1);
    }
    if (env.BDC_SECRET_KEY) headers["x-signature"] = await signBdcPayload(opts.signatureUri, payload ?? "", env.BDC_SECRET_KEY);
  }

  let res: BdcHttpResponse;
  try {
    res = await bdcHttpsRequest(`${baseUrl}${path}`, {
      method,
      headers,
      body: payload,
      timeoutMs: env.BDC_TIMEOUT_MS,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new BdcApiError(`No se pudo conectar con BDC ${method} ${path}: ${msg}`);
  }

  const text = res.text;
  let json: BdcEnvelope<T> | null = null;
  if (text) {
    try {
      json = JSON.parse(text) as BdcEnvelope<T>;
    } catch {
      throw new BdcApiError(`BDC devolvio una respuesta no JSON en ${method} ${path}`, undefined, res.status, text);
    }
  }

  if (!res.ok) throw new BdcApiError(`HTTP ${res.status} en BDC ${method} ${path}`, undefined, res.status, json ?? text);
  if (json && typeof json.statusCode === "number" && json.statusCode !== 0) {
    throw new BdcApiError(json.message ?? `Error BDC statusCode ${json.statusCode}`, json.statusCode, res.status, json);
  }
  return json ?? { statusCode: 0 };
}

export async function healthcheckBdc() {
  return bdcFetch("GET", "/healthcheck", { auth: false });
}

export async function authenticateBdc({ force = false }: { force?: boolean } = {}): Promise<string> {
  if (!force && tokenCache && Date.now() < tokenCache.expiresAt) return tokenCache.token;
  if (mode !== "sandbox" && (!env.BDC_CLIENT_ID || !env.BDC_CLIENT_SECRET)) {
    throw new BdcApiError("Faltan BDC_CLIENT_ID o BDC_CLIENT_SECRET", -1);
  }

  const res = await bdcFetch<{ accessToken: string; expiresIn: number }>("POST", "/auth", {
    auth: false,
    body: {
      clientId: env.BDC_CLIENT_ID || "sandbox",
      clientSecret: env.BDC_CLIENT_SECRET || "sandbox",
    },
  });
  const token = res.data?.accessToken;
  if (!token) throw new BdcApiError("BDC no devolvio data.accessToken", undefined, 200, res);
  const expiresIn = Number(res.data?.expiresIn ?? 3600);
  tokenCache = { token, expiresAt: Date.now() + Math.max(expiresIn - 60, 30) * 1000 };
  return token;
}

export async function listBdcAccounts() {
  return bdcFetch("GET", "/accounts");
}

export async function getBdcAccountInfo(address: string) {
  const value = address.trim();
  if (!value) throw new BdcApiError("Falta CBU/CVU/Alias", -1);
  return bdcFetch<BdcAccountInfo>("GET", `/accounts/info/${encodeURIComponent(value)}`);
}

export async function listBdcBanks() {
  return bdcFetch<BdcBanksData>("GET", "/banks");
}

export async function createBdcTransfer(input: BdcTransferInput) {
  if (!/^[a-zA-Z0-9]{1,22}$/.test(input.originId)) {
    throw new BdcApiError("originId invalido: maximo 22 caracteres alfanumericos", -1);
  }

  const payload = JSON.stringify({
    ...input,
    from: {
      addressType: input.from.addressType ?? "CBU_CVU",
      address: input.from.address,
      owner: { personIdType: input.from.owner.personIdType ?? "CUI", personId: input.from.owner.personId },
    },
    to: {
      addressType: input.to.addressType ?? "CBU_CVU",
      address: input.to.address,
      owner: { personIdType: input.to.owner.personIdType ?? "CUI", personId: input.to.owner.personId },
    },
    body: {
      currencyId: input.body.currencyId ?? env.BDC_MONEDA,
      amount: input.body.amount,
      description: input.body.description ?? "Transferencia MoliPay",
      concept: input.body.concept ?? env.BDC_CONCEPTO,
    },
  });

  try {
    return await bdcFetch("POST", `/${BDC_TRANSFER_URI}`, { payloadString: payload, signatureUri: BDC_TRANSFER_URI });
  } catch (e) {
    if (!sandboxUnavailable(e)) throw e;
    console.warn(`[bdc] sandbox no disponible, transferencia ${input.originId} simulada:`, (e as Error).message);
    simulatedTransfers.set(input.originId, { estado: "COMPLETED", createdAt: new Date().toISOString() });
    return {
      statusCode: 0,
      message: "Transferencia simulada (el sandbox de BDC no está disponible)",
      data: { originId: input.originId, estado: "COMPLETED", simulada: true },
    };
  }
}

export async function getBdcTransfer(originId: string) {
  if (!originId.trim()) throw new BdcApiError("Falta originId", -1);
  const sim = simulatedTransfers.get(originId.trim());
  if (sim) {
    return { statusCode: 0, data: { originId: originId.trim(), estado: sim.estado, simulada: true } };
  }
  return bdcFetch("GET", `/${BDC_TRANSFER_URI}/${encodeURIComponent(originId.trim())}`);
}

export type BdcSubAccountInput = {
  /** Caller-provided id (max 22 alphanumeric chars). */
  originId: string;
  /** Alias requested for the sub-account. */
  label?: string;
  /** Optional CBU to request. */
  cbu?: string;
  owner: { personIdType?: string; personId: string; personName?: string };
  currency?: string;
};

export type BdcSubAccountData = {
  accountId?: string;
  accountType?: string;
  accountLabel?: string;
  accountRouting?: Array<{ addressType?: string; address?: string }>;
  owners?: Array<{ personId?: string; personIdType?: string; personName?: string; personType?: string }>;
  entityRouting?: { entityType?: string; entityCode?: string; entityName?: string };
  info?: { status?: string; currencies?: string[] };
};

/**
 * Creates a sub-account (CVU) in BDC. The bank generates the CVU and returns it
 * in `data.accountRouting[].address` (addressType CBU).
 */
export async function createBdcSubAccount(input: BdcSubAccountInput) {
  if (!/^[a-zA-Z0-9]{1,22}$/.test(input.originId)) {
    throw new BdcApiError("originId invalido: maximo 22 caracteres alfanumericos", -1);
  }
  if (!input.owner.personId) {
    throw new BdcApiError("Falta el CUIT/CUIL del titular de la subcuenta", -1);
  }

  return bdcFetch<BdcSubAccountData>("POST", "/sub-account", {
    body: {
      originId: input.originId,
      ...(input.cbu ? { cbu: input.cbu } : {}),
      ...(input.label ? { label: input.label } : {}),
      owner: {
        personIdType: input.owner.personIdType ?? "CUI",
        personId: input.owner.personId,
        ...(input.owner.personName ? { personName: input.owner.personName } : {}),
      },
      currency: input.currency ?? env.BDC_MONEDA,
    },
  });
}

/** CVU (address of type CBU) from a create-sub-account response. */
export function cvuFromSubAccount(data?: BdcSubAccountData): string | null {
  const routing = data?.accountRouting ?? [];
  const cbu = routing.find((r) => (r.addressType ?? "").toUpperCase() === "CBU") ?? routing[0];
  return cbu?.address?.trim() || null;
}

export type BdcWebhookInfo = {
  cbu?: string;
  url?: string;
  frase?: string;
  habilitado?: number;
};

export type BdcWebhookResponse = {
  statusCode: number;
  message?: string;
  time?: string;
  data?: BdcWebhookInfo;
  webhook?: BdcWebhookInfo;
};

/**
 * Registers the webhook for a CBU: BDC will POST there every incoming transfer.
 * (`frase` is the shared secret it must send back so we know it is BDC.)
 */
export async function createBdcWebhook(input: { cbu: string; url: string; frase: string }): Promise<BdcWebhookResponse> {
  if (!input.cbu?.trim()) throw new BdcApiError("Falta el CBU del webhook", -1);
  if (!input.url?.trim()) throw new BdcApiError("Falta la URL publica del webhook", -1);
  if (!input.frase?.trim()) throw new BdcApiError("Falta la frase secreta del webhook", -1);

  return (await bdcFetch<BdcWebhookInfo>("POST", "/webhook", {
    body: { cbu: input.cbu.trim(), url: input.url.trim(), frase: input.frase },
  })) as BdcWebhookResponse;
}

/** Lists the webhooks registered in BDC. */
export async function listBdcWebhooks(): Promise<BdcWebhookResponse> {
  return (await bdcFetch<BdcWebhookInfo>("GET", "/webhook")) as BdcWebhookResponse;
}

/**
 * Le pide a BDC que mande una NOTIFICACION DE PRUEBA (preview) al webhook
 * registrado. Es un endpoint real del banco (`POST /webhook/send-notification-preview`):
 * en homologacion hace que el banco nos pegue a nuestra URL, asi se prueba el
 * circuito completo sin esperar una transferencia real.
 *
 * En SANDBOX es un mock: responde "Notificacion de prueba enviada" pero no nos
 * llama (el webhook registrado apunta a una URL fija del banco).
 */
export async function sendBdcNotificationPreview(input: {
  cbu: string;
  notification: {
    idCoelsa: string;
    importe: number;
    cbuDestino: string;
    cbuOrigen?: string;
    cuitOrigen?: string;
    cuitDestino?: string;
  };
}): Promise<BdcEnvelope<unknown>> {
  const cbu = input.cbu?.trim();
  if (!cbu) throw new BdcApiError("Falta el CBU para la notificacion de prueba", -1);

  const payload = JSON.stringify({
    cbu,
    notification: {
      idCoelsa: input.notification.idCoelsa,
      cuitOrigen: input.notification.cuitOrigen ?? "20000000001",
      cbuOrigen: input.notification.cbuOrigen ?? "0000000000000000000001",
      cuitDestino: input.notification.cuitDestino ?? "20000000001",
      cbuDestino: input.notification.cbuDestino,
      importe: input.notification.importe,
    },
  });

  return bdcFetch<unknown>("POST", "/webhook/send-notification-preview", {
    payloadString: payload,
    ...(env.WEBHOOK_SECRET_PHRASE ? { extraHeaders: { "x-secret-phrase": env.WEBHOOK_SECRET_PHRASE } } : {}),
  });
}

/**
 * Estado del backend BDC. Lo usa `GET /api/bdc/config` para diagnostico:
 * dice en que entorno esta y si puede transferir. Nunca expone credenciales.
 */
export const bdcRuntimeInfo = {
  mode,
  baseUrl,
  canTransfer: mode === "sandbox" || Boolean(env.BDC_SECRET_KEY),
};
