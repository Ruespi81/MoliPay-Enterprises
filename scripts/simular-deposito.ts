/**
 * SIMULADOR de pay-in: manda al backend la misma notificacion que BDC enviaria
 * por webhook cuando entra una transferencia a un CBU/CVU nuestro.
 *
 * Sirve para probar/mostrar el circuito completo (acreditacion + movimiento en
 * el historial) sin depender del banco ni de que alguien transfiera de verdad.
 *
 * Uso (desde Molipay-backend):
 *   bun scripts/simular-deposito.ts                                   # usa el CBU del .env o el de ejemplo
 *   bun scripts/simular-deposito.ts --cbu 0000003149436000708811 --importe 5000
 *   bun scripts/simular-deposito.ts --importe 1234.56 --id MI-TXID-1  # repetilo y probá la idempotencia
 *
 * Flags:
 *   --cbu      CBU/CVU destino (default: WEBHOOK_CBU del .env o el de ejemplo)
 *   --importe  monto a acreditar (default 5000)
 *   --id       idCoelsa (si no se pasa, se genera uno nuevo)
 *   --titular  nombre del que transfiere (default "JUAN PEREZ")
 *   --frase    frase secreta (default: WEBHOOK_SECRET_PHRASE del .env)
 *   --url      base del backend (default http://localhost:3000)
 */

type Args = Record<string, string>;

function parseArgs(argv: string[]): Args {
  const out: Args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const val = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : "1";
    out[key] = val;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));

const base = (args.url ?? "http://localhost:3000").replace(/\/+$/, "");
const cbu = args.cbu ?? process.env.WEBHOOK_CBU ?? "0000003149436000708811";
const importe = Number(args.importe ?? 5000);
const frase = args.frase ?? process.env.WEBHOOK_SECRET_PHRASE ?? "";
const idCoelsa = args.id ?? `SIM${Date.now().toString(36).toUpperCase()}`;
const titular = args.titular ?? "JUAN PEREZ";
const cbuOrigen = args.cbuOrigen ?? "0000000000000000000001";

/** Mismo formato que documenta BDC en "Envio de Notificación". */
const notificacion = {
  idEstado: 0,
  mensaje: "OK",
  datos: {
    descMov: "CREDITO POR CREDIN",
    nroMensaje: idCoelsa,
    fechaMovimiento: new Date().toISOString().slice(0, 19).replace("T", " "),
    signoOperacion: "+",
    importe: String(importe),
    TMovimiento: "D",
    codEstado: "000",
    desEstado: "Procesado Correctamente",
    infoAdicional: {
      idCoelsa,
      cuitOrigen: "20111111112",
      cbuOrigen,
      cuitDestino: "20000000001",
      cbuDestino: cbu,
      titular,
    },
  },
};

console.log(`\n📥 Simulando deposito de $${importe} al CBU ${cbu}`);
console.log(`   idCoelsa: ${idCoelsa}`);
console.log(`   POST ${base}/api/webhooks/bdc\n`);

const res = await fetch(`${base}/api/webhooks/bdc`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    ...(frase ? { "x-secret-phrase": frase } : {}),
  },
  body: JSON.stringify(notificacion),
});

const texto = await res.text();
let json: unknown = texto;
try {
  json = JSON.parse(texto);
} catch {
  /* se muestra el texto crudo */
}

console.log(`HTTP ${res.status}`);
console.log(JSON.stringify(json, null, 2));

const r = json as { acreditado?: boolean; saldo_anterior?: number; saldo_nuevo?: number; motivo?: string };
if (r?.acreditado && typeof r.saldo_nuevo === "number") {
  console.log(`\n✅ ACREDITADO: saldo ${r.saldo_anterior} -> ${r.saldo_nuevo}`);
} else if (r?.motivo) {
  console.log(`\n⚠️  No acreditado: ${r.motivo}`);
}
console.log("   Revisá: admin → Movimientos (tipo Depósito) y el portal → Historial.\n");
