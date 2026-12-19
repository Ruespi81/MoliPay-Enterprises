/**
 * Base de datos y proveedores simulados para las pruebas de flujo.
 *
 * Reemplaza `src/supabase` (y las funciones de red de `bdc-client`) por dobles
 * controlables, de modo que las rutas reales se ejecutan de punta a punta sin
 * red ni credenciales. Importar este modulo ANTES que cualquier modulo de `src`.
 *
 * `mock.module` es global al proceso de `bun test`: por eso hay un unico doble
 * compartido (`db`) y cada prueba lo reconfigura con `db.reset()`.
 */
import { mock } from "bun:test";

process.env.NODE_ENV = "test";
process.env.PAYWAY_BASE_URL = "https://api-sandbox.payway.com.ar/api/v2";
process.env.PAYWAY_API_KEY_PCI = "test_pci_key_0123456789";
process.env.PAYWAY_API_KEY_PUBLIC = "test_public_key";
process.env.PAYWAY_SITE_ID = "test-site";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test_service_role_key_0123456789";
process.env.CORS_ALLOWED_ORIGINS = "http://localhost:3000";
process.env.API_SECRETS_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.SCHEDULED_WORKER_MS = "0";
process.env.ALERTAS_WORKER_MS = "0";
process.env.WEBHOOK_WORKER_MS = "0";

export type DbError = { code?: string; message: string } | null;
export type Result = { data?: unknown; error?: DbError };
export type Filters = Record<string, unknown>;

type Call = { kind: "insert" | "update" | "rpc"; name: string; payload: unknown };

export const db = {
  select: {} as Record<string, (f: Filters) => Result>,
  insert: {} as Record<string, (row: Record<string, unknown>) => Result>,
  update: {} as Record<string, (row: Record<string, unknown>, f: Filters) => Result>,
  rpc: {} as Record<string, (args: Record<string, unknown>) => Result>,
  /** RPC ejecutadas "como el usuario" (supabaseAsUser). */
  userRpc: {} as Record<string, (args: Record<string, unknown>) => Result>,
  users: {} as Record<string, { id: string; email: string }>,
  calls: [] as Call[],
  reset() {
    this.select = {};
    this.insert = {};
    this.update = {};
    this.rpc = {};
    this.userRpc = {};
    this.users = {};
    this.calls = [];
  },
  called(kind: Call["kind"], name: string): Call[] {
    return this.calls.filter((c) => c.kind === kind && c.name === name);
  },
};

function query(table: string) {
  const filters: Filters = {};
  const q: Record<string, unknown> = {};
  const resolve = (): Result => (db.select[table] ?? (() => ({ data: null })))(filters);
  const self = () => q;
  q.select = self;
  q.order = self;
  q.limit = self;
  q.eq = (k: string, v: unknown) => ((filters[k] = v), q);
  q.in = (k: string, v: unknown) => ((filters[`${k}:in`] = v), q);
  q.lt = (k: string, v: unknown) => ((filters[`${k}:lt`] = v), q);
  q.or = (v: string) => ((filters.$or = v), q);
  q.maybeSingle = async () => resolve();
  q.single = async () => resolve();
  q.then = (ok: (v: Result) => unknown, ko?: (e: unknown) => unknown) =>
    Promise.resolve(resolve()).then(ok, ko);
  return q;
}

function mutation(table: string, row: Record<string, unknown>) {
  const filters: Filters = {};
  const run = (): Result => {
    db.calls.push({ kind: "update", name: table, payload: { row, filters } });
    return (db.update[table] ?? (() => ({ data: [{ id: "x" }] })))(row, filters);
  };
  const q: Record<string, unknown> = {};
  const self = () => q;
  q.select = self;
  q.eq = (k: string, v: unknown) => ((filters[k] = v), q);
  q.in = (k: string, v: unknown) => ((filters[`${k}:in`] = v), q);
  q.lt = (k: string, v: unknown) => ((filters[`${k}:lt`] = v), q);
  q.then = (ok: (v: Result) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, ko);
  return q;
}

const rpcImpl = (table: Record<string, (a: Record<string, unknown>) => Result>, kind: "rpc") =>
  async (name: string, args: Record<string, unknown> = {}): Promise<Result> => {
    db.calls.push({ kind, name, payload: args });
    return (table[name] ?? (() => ({ data: null, error: null })))(args);
  };

mock.module("../../src/supabase", () => ({
  supabaseAdmin: {
    from: (table: string) => ({
      select: () => query(table),
      insert: async (row: Record<string, unknown>) => {
        db.calls.push({ kind: "insert", name: table, payload: row });
        return (db.insert[table] ?? (() => ({ error: null })))(row);
      },
      update: (row: Record<string, unknown>) => mutation(table, row),
    }),
    rpc: (name: string, args?: Record<string, unknown>) => rpcImpl(db.rpc, "rpc")(name, args),
    auth: {
      getUser: async (token: string) => {
        const user = db.users[token];
        return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: "invalid" } };
      },
    },
  },
  supabaseAsUser: (token: string) => ({
    rpc: (name: string, args?: Record<string, unknown>) =>
      db.users[token] ? rpcImpl(db.userRpc, "rpc")(name, args) : Promise.resolve({ data: false, error: null }),
  }),
}));

// ---------------------------------------------------------------------------
// Banco simulado: solo se reemplazan las funciones que salen a la red.
// ---------------------------------------------------------------------------
const realBdc = await import("../../src/lib/bdc-client");

export const bank = {
  createTransfer: (async () => {
    throw new Error("createBdcTransfer sin configurar");
  }) as (input: unknown) => Promise<unknown>,
  getTransfer: (async () => {
    throw new Error("getBdcTransfer sin configurar");
  }) as (id: string) => Promise<unknown>,
  accountInfo: (async () => {
    throw new Error("getBdcAccountInfo sin configurar");
  }) as (address: string) => Promise<unknown>,
  createSubAccount: (async () => {
    throw new Error("createBdcSubAccount sin configurar");
  }) as (input: unknown) => Promise<unknown>,
  calls: [] as { fn: string; arg: unknown }[],
  reset() {
    this.calls = [];
    this.createTransfer = async () => {
      throw new Error("createBdcTransfer sin configurar");
    };
    this.getTransfer = async () => {
      throw new Error("getBdcTransfer sin configurar");
    };
    this.accountInfo = async () => {
      throw new Error("getBdcAccountInfo sin configurar");
    };
    this.createSubAccount = async () => {
      throw new Error("createBdcSubAccount sin configurar");
    };
  },
};

mock.module("../../src/lib/bdc-client", () => ({
  ...realBdc,
  createBdcTransfer: (input: unknown) => (bank.calls.push({ fn: "createTransfer", arg: input }), bank.createTransfer(input)),
  getBdcTransfer: (id: string) => (bank.calls.push({ fn: "getTransfer", arg: id }), bank.getTransfer(id)),
  getBdcAccountInfo: (a: string) => (bank.calls.push({ fn: "accountInfo", arg: a }), bank.accountInfo(a)),
  createBdcSubAccount: (i: unknown) => (bank.calls.push({ fn: "createSubAccount", arg: i }), bank.createSubAccount(i)),
}));

export const { BdcApiError } = realBdc;

// ---------------------------------------------------------------------------
// Payway simulado: se intercepta `fetch`.
// ---------------------------------------------------------------------------
export type PaywayCall = { method: string; url: string; body: Record<string, unknown> | null };

export const payway = {
  calls: [] as PaywayCall[],
  /** Respuesta de POST /payments. */
  payment: () => ({ status: 200, json: { id: 555, status: "approved" } as unknown }),
  /** Respuesta de GET /payments?siteOperationId=. */
  lookup: () => ({ status: 404, json: {} as unknown }),
  /** Respuesta de PUT /payments/{id} (confirmacion de un pre_approved). */
  confirm: () => ({ status: 200, json: { id: 555, status: "approved" } as unknown }),
  /** Respuesta de POST /payments/{id}/refunds. */
  refund: () => ({ status: 200, json: { id: 9001, status: "approved" } as unknown }),
  reset() {
    this.calls = [];
    this.payment = () => ({ status: 200, json: { id: 555, status: "approved" } });
    this.lookup = () => ({ status: 404, json: {} });
    this.confirm = () => ({ status: 200, json: { id: 555, status: "approved" } });
    this.refund = () => ({ status: 200, json: { id: 9001, status: "approved" } });
  },
  paymentsPosted: () => payway.calls.filter((c) => c.method === "POST" && /\/payments$/.test(c.url)),
  refunds: () => payway.calls.filter((c) => /\/refunds$/.test(c.url)),
};

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (!url.startsWith(process.env.PAYWAY_BASE_URL!)) return realFetch(input, init);
  const method = (init?.method ?? "GET").toUpperCase();
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
  payway.calls.push({ method, url, body });
  const r = /\/refunds$/.test(url)
    ? payway.refund()
    : method === "PUT"
      ? payway.confirm()
      : method === "POST"
        ? payway.payment()
        : payway.lookup();
  return new Response(JSON.stringify(r.json), { status: r.status, headers: { "content-type": "application/json" } });
}) as typeof fetch;

export function resetAll() {
  db.reset();
  bank.reset();
  payway.reset();
}
