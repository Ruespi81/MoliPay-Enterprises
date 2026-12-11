/**
 * Frontend BDC client.
 *
 * This file never calls Banco de Comercio directly. It always calls
 * `Molipay-backend` (`VITE_BDC_BACKEND_URL`), where the credentials, the token
 * and the X-SIGNATURE live.
 */
import { getBdcConfig, type BdcConfig } from "@/features/transfers/bdc/config";
import { requireSupabase } from "@/infrastructure/supabase/client";

export class BdcError extends Error {
  readonly statusCode: number | null;
  readonly status: number | null;
  readonly body: unknown;

  constructor(
    message: string,
    opts: { statusCode?: number | null; status?: number | null; body?: unknown } = {},
  ) {
    super(message);
    this.name = "BdcError";
    this.statusCode = opts.statusCode ?? null;
    this.status = opts.status ?? null;
    this.body = opts.body ?? null;
  }
}

export type BdcEnvelope<T = unknown> = {
  statusCode: number;
  message?: string;
  data?: T;
  time?: string;
};

export type BdcOwner = {
  id?: string;
  displayName?: string;
  idType?: string;
  isPhysicalPerson?: boolean;
};

export type BdcAccountInfoData = {
  owners?: BdcOwner[];
  type?: string;
  isActive?: boolean;
  currency?: string;
  label?: string;
  accountRouting?: { scheme?: string; address?: string };
  entityRouting?: { type?: string; name?: string; code?: string };
};

export type BdcResult = BdcEnvelope;

/** Result of sending a reserved transfer (POST /transfers). */
export type BdcSendResult = {
  ok: boolean;
  /** posted = sent and booked; pending = bank state unknown, funds stay retained. */
  outcome: "posted" | "pending";
  estado?: string;
  message?: string;
  /** Sent to the bank but the ledger could not book it (funds stay retained). */
  ledgerError?: string | null;
};

export type BdcTransferStatus = {
  statusCode: number;
  data?: { request?: unknown; response?: unknown; error?: unknown; estado?: string };
  time?: string;
};

const TIMEOUT_MS = 20_000;

export class BdcClient {
  private readonly cfg: BdcConfig;

  constructor(cfg: BdcConfig = getBdcConfig()) {
    this.cfg = cfg;
  }

  get config(): BdcConfig {
    return this.cfg;
  }

  private async callBackend<T = unknown>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
  ): Promise<BdcEnvelope<T>> {
    if (!this.cfg.backendUrl) {
      throw new BdcError("Falta VITE_BDC_BACKEND_URL. El frontend no puede llamar directo a BDC.", {
        statusCode: -1,
      });
    }

    const url = `${this.cfg.backendUrl}${path}`;
    const headers: Record<string, string> = { accept: "application/json" };
    // The backend requires the portal session on /accounts/info and /transfers.
    const { data: session } = await requireSupabase().auth.getSession();
    const token = session.session?.access_token;
    if (token) headers.authorization = `Bearer ${token}`;
    const serializado = body === undefined ? undefined : JSON.stringify(body);
    if (serializado !== undefined) headers["content-type"] = "application/json";

    let res: Response;
    try {
      res = await fetch(url, {
        method: method,
        headers,
        body: serializado,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new BdcError(`No se pudo conectar con el backend BDC ${url}: ${message}`, {
        status: null,
      });
    }

    const text = await res.text();
    let json: BdcEnvelope<T> | null = null;
    if (text) {
      try {
        json = JSON.parse(text) as BdcEnvelope<T>;
      } catch {
        throw new BdcError(`El backend BDC devolvio una respuesta no JSON en ${method} ${path}`, {
          status: res.status,
          body: text,
        });
      }
    }

    if (!res.ok) {
      throw new BdcError(json?.message ?? `HTTP ${res.status} en backend BDC ${method} ${path}`, {
        status: res.status,
        statusCode: json?.statusCode,
        body: json ?? text,
      });
    }

    return json ?? { statusCode: 0 };
  }

  // 1) GET /healthcheck
  async healthcheck(): Promise<{ statusCode: number; time?: string }> {
    return this.callBackend("GET", "/healthcheck");
  }

  // 2) POST /auth
  async autenticar({ forzar = false }: { forzar?: boolean } = {}): Promise<string> {
    void forzar;
    return "backend";
  }

  // 3) GET /accounts/info/{CBU_CVU_ALIAS} — account holder
  async infoCuenta(address: string): Promise<BdcEnvelope<BdcAccountInfoData>> {
    const d = (address ?? "").trim();
    if (!d) throw new BdcError("Falta el CBU/CVU/Alias a consultar.", { statusCode: -1 });
    return this.callBackend<BdcAccountInfoData>("GET", `/accounts/info/${encodeURIComponent(d)}`);
  }

  // 4) POST /movements/transfer-request — the backend sends a transfer already
  //    reserved with `reservar_transferencia_bdc`; origin, destination and amount
  //    come from that reservation, not from the browser.
  async enviarReservada(originId: string, descripcion?: string): Promise<BdcSendResult> {
    if (!originId || originId.length > 22 || !/^[a-zA-Z0-9]+$/.test(originId)) {
      throw new BdcError(`originId inválido: "${originId}".`, { statusCode: -1 });
    }
    return this.callBackend("POST", "/transfers", {
      originId,
      description: descripcion?.slice(0, 140),
    }) as unknown as Promise<BdcSendResult>;
  }

  // 5) GET /movements/transfer-request/{originId}
  async consultarTransferencia(originId: string): Promise<BdcTransferStatus> {
    if (!originId) throw new BdcError("Falta originId para consultar.", { statusCode: -1 });
    return this.callBackend(
      "GET",
      `/transfers/${encodeURIComponent(String(originId))}`,
    ) as Promise<BdcTransferStatus>;
  }
}

export function createBdcClient(cfg?: BdcConfig): BdcClient {
  return new BdcClient(cfg ?? getBdcConfig());
}
