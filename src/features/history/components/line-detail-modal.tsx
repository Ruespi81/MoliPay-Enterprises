import { Badge } from "@/shared/ui/badge";
import { BtnOutline, BtnPrimary } from "@/shared/ui/button";
import { Modal, ModalBody, ModalFooter, ModalHeader, useModalTitleId } from "@/shared/ui/modal";
import {
  STATUS_LABEL,
  STATUS_TONE,
  formatSignedMoney,
  lineLabel,
  operationLabel,
} from "../history.rules";
import type { TransactionLine } from "../history.types";

const formatDateTime = (iso: string) => {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

/**
 * Detalle de una linea suelta de la operacion (comision, IVA, Debitos y
 * Creditos, IIBB...). La linea principal abre el comprobante completo (y el
 * lote, si es una acreditacion); estas muestran solo su propio importe.
 */
export function LineDetailModal({
  line,
  onClose,
  onViewOperation,
}: {
  line: TransactionLine | null;
  onClose: () => void;
  onViewOperation: (l: TransactionLine) => void;
}) {
  const titleId = useModalTitleId();
  if (!line) return null;
  const negative = line.amount.cents < 0;
  const rows: [string, string][] = [
    ["Operación", operationLabel(line.operationKind)],
    ["TXID", line.txid],
    ["Fecha", formatDateTime(line.occurredAt)],
    ...(line.cvu ? ([["Cuenta", line.cvu]] as [string, string][]) : []),
  ];
  return (
    <Modal open onClose={onClose} size="md" labelledBy={titleId}>
      <ModalHeader title={lineLabel(line)} titleId={titleId} onClose={onClose} />
      <ModalBody className="space-y-4">
        <div className="text-center">
          <div
            className={`font-mono text-2xl font-semibold tabular-nums ${negative ? "text-red-600" : "text-emerald-700"}`}
          >
            {formatSignedMoney(line.amount)}
          </div>
          {line.detail ? (
            <div className="mt-1 text-sm text-muted-foreground">{line.detail}</div>
          ) : null}
          <div className="mt-2">
            <Badge tone={STATUS_TONE[line.status]}>{STATUS_LABEL[line.status]}</Badge>
          </div>
        </div>
        <dl className="rounded-md border border-border divide-y divide-border text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 px-3 py-2">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="font-mono text-xs truncate">{v}</dd>
            </div>
          ))}
        </dl>
      </ModalBody>
      <ModalFooter>
        <BtnOutline onClick={onClose}>Cerrar</BtnOutline>
        <BtnPrimary onClick={() => onViewOperation(line)}>
          {line.operationKind === "acreditacion_lote" ? "Ver el lote completo" : "Ver la operación"}
        </BtnPrimary>
      </ModalFooter>
    </Modal>
  );
}
