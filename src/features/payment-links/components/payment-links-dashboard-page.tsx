import {
  loadLinksDashboard,
  type SalesChannel,
} from "@/features/payment-links/payment-links.supabase";
import { toast } from "sonner";
import { userMessage } from "@/shared/lib/errors";
import { useCurrentCustomer } from "@/features/session/session.hooks";
import { useState, useMemo, useEffect } from "react";
import {
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Download, FileSpreadsheet } from "lucide-react";
import { Card } from "@/shared/ui/card";
import { BtnOutline } from "@/shared/ui/button";
import { PageHeader } from "@/shared/ui/page-header";
import { formatARS } from "@/features/payment-links/payment-links.data";
import jsPDF from "jspdf";
import "jspdf-autotable";
import { downloadXlsx } from "@/shared/lib/download";

const presets = [
  { label: "Hoy", days: 0 },
  { label: "15 dias", days: 15 },
  { label: "30 dias", days: 30 },
  { label: "60 dias", days: 60 },
  { label: "90 dias", days: 90 },
];

const COLORS: Record<string, string> = {
  Aprobado: "#22c55e",
  Pendiente: "#f59e0b",
  Rechazado: "#ef4444",
  Reembolsado: "#a855f7",
};
const METHOD_COLORS = [
  "#2563eb",
  "#7c3aed",
  "#059669",
  "#dc2626",
  "#d97706",
  "#0891b2",
  "#4f46e5",
  "#9333ea",
  "#16a34a",
  "#ca8a04",
];

const CHANNEL_COPY: Record<SalesChannel, { title: string; description: string; file: string }> = {
  link_pago: {
    title: "Link de pago",
    description: "Cobros hechos con tus links de pago",
    file: "links-pago",
  },
  ecommerce: {
    title: "E-commerce",
    description: "Ventas de tu tienda online integrada con MoliPay",
    file: "ecommerce",
  },
};

/** Dashboard de un producto: solo cuenta las ventas de su canal. */
export function PaymentLinksDashboardPage({ channel }: { channel: SalesChannel }) {
  const copy = CHANNEL_COPY[channel];
  const customer = useCurrentCustomer();
  const [days, setDays] = useState(30);
  const [movs, setMovs] = useState<any[]>([]);
  const [links, setLinks] = useState<any[]>([]);

  useEffect(() => {
    const lg = customer.data?.legajo;
    if (!lg) return;
    let cancelled = false;
    void loadLinksDashboard(lg, days, channel)
      .then((r) => {
        if (cancelled) return;
        setMovs(r.movs);
        setLinks(r.links);
      })
      .catch((e) => toast.error(userMessage(e, "No se pudo cargar el resumen.")));
    return () => {
      cancelled = true;
    };
  }, [days, customer.data?.legajo, channel]);

  const metrics = useMemo(() => {
    const total = movs.length;
    const approveds = movs.filter((x) => x.estado === "Aprobado");
    const totalApproved = approveds.reduce((a, x) => a + x.monto, 0);
    const pending = movs.filter((x) => x.estado === "Pendiente").length;
    const rejected = movs.filter((x) => x.estado === "Rechazado").length;
    const refunds = movs.filter((x) => x.estado === "Reembolsado").length;
    return {
      totalApproved,
      totalTx: total,
      pending,
      rejected,
      refunds,
      conversionRate: total > 0 ? Math.round((approveds.length / total) * 100) : 0,
      avgTicket: approveds.length > 0 ? Math.round(totalApproved / approveds.length) : 0,
    };
  }, [movs]);

  const statusData = [
    { name: "Aprobado", value: movs.filter((x) => x.estado === "Aprobado").length },
    { name: "Pendiente", value: metrics.pending },
    { name: "Rechazado", value: metrics.rejected },
    { name: "Reembolsado", value: metrics.refunds },
  ];

  const linkData = links.map((l: any) => ({
    name: (l.url ?? "").split("/").pop() || String(l.id).slice(0, 8).toUpperCase(),
    amount: Number(l.monto ?? 0),
  }));
  const volData = linkData.map((d) => ({ ...d, vol: +(d.amount / 1_000_000).toFixed(1) }));
  // Volumen aprobado por dia (lo usa E-commerce, que no tiene links).
  const dailyData = useMemo(() => {
    const byDay = new Map<string, number>();
    for (const m of movs) {
      if (m.estado !== "Aprobado") continue;
      const d = String(m.fecha).slice(0, 10);
      byDay.set(d, (byDay.get(d) ?? 0) + m.monto);
    }
    return [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([d, amount]) => ({ name: d.slice(8, 10) + "/" + d.slice(5, 7), amount }));
  }, [movs]);

  const kpis = [
    { label: "Total aprobado", value: formatARS(metrics.totalApproved) },
    { label: "Transacciones totales", value: metrics.totalTx.toString() },
    { label: "Pendientes", value: metrics.pending.toString() },
    { label: "Rechazadas", value: metrics.rejected.toString() },
    { label: "Reembolsos", value: metrics.refunds.toString() },
    { label: "Tasa de conversion", value: metrics.conversionRate + "%" },
    { label: "Ticket promedio", value: formatARS(metrics.avgTicket) },
  ];

  const label = presets.find((p) => p.days === days)?.label ?? `${days} dias`;

  const exportExcel = () => {
    downloadXlsx(
      copy.file + "-dashboard-" + label + ".xlsx",
      [
        { Metrica: "Total aprobado", Valor: metrics.totalApproved },
        { Metrica: "Transacciones totales", Valor: metrics.totalTx },
        { Metrica: "Pendientes", Valor: metrics.pending },
        { Metrica: "Rechazadas", Valor: metrics.rejected },
        { Metrica: "Reembolsos", Valor: metrics.refunds },
        { Metrica: "Tasa de conversión (%)", Valor: Number(metrics.conversionRate) },
        { Metrica: "Ticket promedio", Valor: metrics.avgTicket },
        ...linkData.map((d) => ({ Metrica: "Monto " + d.name, Valor: d.amount })),
      ],
      { sheetName: copy.title },
    );
    toast.success("Excel descargado");
  };

  const exportPDF = () => {
    const doc = new jsPDF();
    doc.text("Dashboard " + copy.title, 14, 20);
    doc.text("Periodo: " + label, 14, 30);
    const body = kpis.map((k) => [k.label, k.value]);
    (doc as any).autoTable({ startY: 38, head: [["Metrica", "Valor"]], body });
    doc.save(copy.file + "-dashboard-" + label + ".pdf");
    toast.success("PDF descargado");
  };

  return (
    <div>
      <PageHeader title={`Dashboard · ${copy.title}`} description={copy.description} />
      <div className="flex flex-wrap gap-2 mb-6">
        {presets.map((p) => (
          <button
            key={p.days}
            onClick={() => setDays(p.days)}
            className={
              "px-4 py-2 rounded-lg text-xs font-medium border transition " +
              (days === p.days
                ? "bg-[color:var(--brand-soft)] text-[color:var(--brand-dark)] border-transparent"
                : "bg-card hover:bg-muted")
            }
          >
            {p.label}
          </button>
        ))}
        <div className="flex-1" />
        <BtnOutline className="h-9 px-3 text-xs" onClick={exportExcel}>
          <FileSpreadsheet size={14} /> Excel
        </BtnOutline>
        <BtnOutline className="h-9 px-3 text-xs" onClick={exportPDF}>
          <Download size={14} /> PDF
        </BtnOutline>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3 mb-6">
        {kpis.map((k) => (
          <div key={k.label} className="bg-card border rounded-lg p-3">
            <div className="text-[11px] text-muted-foreground">{k.label}</div>
            <div className="font-display tabular-nums text-sm md:text-base font-medium mt-0.5">
              {k.value}
            </div>
          </div>
        ))}
      </div>

      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4 mb-4">
        <Card>
          <h4 className="font-display text-sm font-medium text-foreground mb-3">
            Estado de transacciones
          </h4>
          <ResponsiveContainer width="100%" height={240}>
            <PieChart>
              <Pie
                data={statusData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                outerRadius={80}
                label={({ name, value }: any) => name + " " + value}
              >
                {statusData.map((e) => (
                  <Cell key={e.name} fill={COLORS[e.name] || "#666"} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </Card>

        {channel === "ecommerce" ? (
          <Card className="md:col-span-1 xl:col-span-2">
            <h4 className="font-display text-sm font-medium text-foreground mb-3">
              Ventas aprobadas por día
            </h4>
            {dailyData.length === 0 ? (
              <div className="flex h-[240px] items-center justify-center text-center text-sm text-muted-foreground">
                Todavía no hay ventas de tu tienda online en este período.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={dailyData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(v: number) => formatARS(v)} />
                  <Bar dataKey="amount" radius={[4, 4, 0, 0]} fill={METHOD_COLORS[0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Card>
        ) : (
          <>
            <Card>
              <h4 className="font-display text-sm font-medium text-foreground mb-3">
                Montos por link de pago
              </h4>
              <ResponsiveContainer width="100%" height={240}>
                <PieChart>
                  <Pie
                    data={linkData}
                    dataKey="amount"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={80}
                    label={({ name }: any) => name}
                  >
                    {linkData.map((_, i) => (
                      <Cell key={i} fill={METHOD_COLORS[i % METHOD_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: number) => formatARS(v)} />
                </PieChart>
              </ResponsiveContainer>
            </Card>

            <Card className="md:col-span-2 xl:col-span-1">
              <h4 className="font-display text-sm font-medium text-foreground mb-3">
                Volumen por link (millones ARS)
              </h4>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={volData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(v: number) => v + "M"} />
                  <Bar dataKey="vol" radius={[4, 4, 0, 0]}>
                    {volData.map((_, i) => (
                      <Cell key={i} fill={METHOD_COLORS[i % METHOD_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
