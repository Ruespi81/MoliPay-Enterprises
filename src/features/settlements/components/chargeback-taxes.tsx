import { formatARS } from "@/features/collections/collections.data";
import { useBatchChargebacks } from "@/features/settlements/settlements.hooks";
import { type ChargebackTaxes } from "@/features/settlements/settlements.types";

const STATE_TXT: Record<ChargebackTaxes["estado"], string> = {
  cobrado: "Impuestos cobrados",
  devuelto: "Impuestos devueltos",
  estimado: "Impuestos a cobrar al retener",
  sin_impuestos: "Sin impuestos",
};

const rateTxt = (l: ChargebackTaxes["lineas"][number]) =>
  l.tipo_calculo === "fixed_amount"
    ? formatARS(l.alicuota)
    : `${Number(l.alicuota).toLocaleString("es-AR")}%`;

/** Impuestos de un contracargo (como en una transferencia): renglones y total. */
export function ChargebackTaxLines({ taxes }: { taxes: ChargebackTaxes }) {
  if (taxes.lineas.length === 0) return null;
  return (
    <div className="space-y-1 text-xs">
      <div className="text-[11px] text-muted-foreground">{STATE_TXT[taxes.estado]}</div>
      {taxes.lineas.map((l) => (
        <div key={l.codigo} className="flex justify-between gap-3">
          <span className="text-muted-foreground">
            {l.nombre} ({rateTxt(l)} s/ {formatARS(l.base)})
          </span>
          <span className="font-mono tabular-nums text-red-600">- {formatARS(l.monto)}</span>
        </div>
      ))}
      <div className="flex justify-between gap-3 border-t pt-1 font-medium">
        <span>Total impuestos</span>
        <span
          className={`font-mono tabular-nums ${taxes.estado === "devuelto" ? "line-through text-muted-foreground" : "text-red-600"}`}
        >
          - {formatARS(taxes.total)}
        </span>
      </div>
    </div>
  );
}

/** Desglose del lote: sus contracargos y los impuestos de cada uno. */
export function BatchChargebacksTaxes({ batchId }: { batchId: string }) {
  const q = useBatchChargebacks(batchId);
  const items = q.data ?? [];
  if (items.length === 0) return null;
  return (
    <div className="rounded-md border p-3 space-y-3 text-sm">
      <div className="font-medium">Contracargos del lote</div>
      {items.map((c) => (
        <div
          key={c.id}
          className="space-y-1.5 border-t pt-2 first-of-type:border-0 first-of-type:pt-0"
        >
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">
              {c.venta ?? "Contracargo"}
              {c.estado === "Cerrado_retenido" && " · Contracargo definitivo"}
            </span>
            <span className="font-mono tabular-nums text-red-600">- {formatARS(c.importe)}</span>
          </div>
          <ChargebackTaxLines taxes={c.impuestos} />
        </div>
      ))}
    </div>
  );
}
