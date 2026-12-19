import {
  getEcommerceKeys,
  listEcommerceIntegrations,
  upsertEcommerceIntegration,
} from "@/features/payment-links/payment-links.supabase";
import { userMessage } from "@/shared/lib/errors";
import { useCurrentCustomer } from "@/features/session/session.hooks";
import { Modal } from "@/shared/ui/modal";
import { useState, useMemo, useEffect } from "react";
import {
  RefreshCw,
  Pause,
  Play,
  Key,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Server,
  Webhook,
  ShieldCheck,
  Globe,
  X,
} from "lucide-react";
import { Card } from "@/shared/ui/card";
import { Badge } from "@/shared/ui/badge";
import { BtnOutline } from "@/shared/ui/button";
import { Input, Label } from "@/shared/ui/form-controls";
import { PageHeader } from "@/shared/ui/page-header";
import { toast } from "sonner";

type Ecom = {
  id: string;
  name: string;
  estado: "Habilitado" | "Deshabilitado";
  created: string;
};

const ecoms: Ecom[] = [
  { id: "shopify", name: "Shopify", estado: "Habilitado", created: "12 ago 2025, 11:52" },
  { id: "woocommerce", name: "WooCommerce", estado: "Habilitado", created: "10 jun 2025, 09:14" },
  { id: "magento", name: "Magento", estado: "Deshabilitado", created: "03 mar 2025, 16:30" },
  { id: "prestashop", name: "PrestaShop", estado: "Habilitado", created: "20 ene 2025, 08:45" },
  { id: "vtiger", name: "VTiger", estado: "Deshabilitado", created: "15 dic 2024, 14:00" },
  { id: "tiendanube", name: "Tiendanube", estado: "Habilitado", created: "05 nov 2024, 10:30" },
  {
    id: "mercadoshops",
    name: "Mercado Shops",
    estado: "Habilitado",
    created: "22 oct 2024, 11:20",
  },
  { id: "sellix", name: "Sellix", estado: "Deshabilitado", created: "08 sep 2024, 09:00" },
  { id: "bigcommerce", name: "BigCommerce", estado: "Habilitado", created: "01 ago 2024, 15:10" },
  { id: "opencart", name: "OpenCart", estado: "Deshabilitado", created: "14 jul 2024, 12:25" },
  { id: "wixstores", name: "Wix Stores", estado: "Habilitado", created: "30 jun 2024, 18:00" },
  { id: "ecwid", name: "Ecwid", estado: "Habilitado", created: "12 may 2024, 07:35" },
];

const PAGE_SIZES = [10, 20, 50];

export function EcommerceLinksPage() {
  const customer = useCurrentCustomer();
  const [legajo, setLegajo] = useState("");
  const [list, setList] = useState<Ecom[]>(ecoms);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [keyModal, setKeyModal] = useState<{ id: string; name: string } | null>(null);
  const [keyApi, setKeyApi] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const totalPages = Math.ceil(list.length / pageSize);
  const paginated = useMemo(
    () => list.slice(page * pageSize, (page + 1) * pageSize),
    [list, page, pageSize],
  );

  useEffect(() => {
    const lg = customer.data?.legajo;
    if (!lg) return;
    setLegajo(lg);
    void refreshFromDB(lg).catch((e) =>
      toast.error(userMessage(e, "No se pudieron cargar las integraciones.")),
    );
  }, [customer.data?.legajo]);

  const refreshFromDB = async (lg: string) => {
    const data = await listEcommerceIntegrations(lg);
    const map = new Map<string, any>(data.map((r: any) => [r.plataforma, r]));
    setList(
      ecoms.map((e) => {
        const r = map.get(e.id);
        if (!r) return e;
        return {
          ...e,
          estado: (r.estado ?? e.estado) as Ecom["estado"],
          created: r.created_at ? new Date(r.created_at).toLocaleString("es-AR") : e.created,
        };
      }),
    );
  };

  const upsert = async (plataforma: string, patch: Record<string, any>) => {
    if (!legajo) return;
    await upsertEcommerceIntegration(legajo, plataforma, patch);
  };

  const toggleStatus = (id: string) => {
    const e = list.find((x) => x.id === id);
    if (!e) return;
    const nuevo = e.estado === "Habilitado" ? "Deshabilitado" : "Habilitado";
    setList((prev) =>
      prev.map((x) => (x.id === id ? { ...x, estado: nuevo as Ecom["estado"] } : x)),
    );
    upsert(id, { estado: nuevo });
    toast.success(`${e.name} ${nuevo === "Habilitado" ? "habilitada" : "deshabilitada"}`);
  };

  const refreshList = () => {
    setRefreshing(true);
    setTimeout(async () => {
      if (legajo) await refreshFromDB(legajo);
      setRefreshing(false);
      toast.success("Catalogo de integraciones actualizado");
    }, 600);
  };

  const openKeyModal = (id: string, name: string) => {
    const e = list.find((x) => x.id === id);
    if (legajo) {
      (async () => {
        const data = await getEcommerceKeys(legajo, id);
        setKeyApi(data?.api_key ?? "");
        setWebhookUrl(data?.webhook_url ?? "");
        setKeyModal({ id, name });
      })();
    } else {
      setKeyApi("");
      setWebhookUrl("");
      setKeyModal({ id, name });
    }
  };

  const connectIntegration = async (id: string, name: string, apiKey: string, webhook: string) => {
    if (!apiKey.trim()) {
      toast.error("La API Key es requerida");
      return;
    }
    await upsert(id, { estado: "Habilitado", api_key: apiKey, webhook_url: webhook });
    setList((prev) =>
      prev.map((x) => (x.id === id ? { ...x, estado: "Habilitado" as Ecom["estado"] } : x)),
    );
    setKeyModal(null);
    toast.success(`${name} conectada correctamente`);
  };

  return (
    <>
      <PageHeader
        title="E-commerce"
        description="Gestiona las integraciones de pago para tu tienda online"
      />

      {/* Resumen de capacidades */}
      <Card className="mb-4">
        <h2 className="text-sm font-medium mb-4">Capacidades de integracion</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="flex items-start gap-3 p-3 rounded-lg bg-muted/30">
            <Server size={18} className="text-muted-foreground shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-medium">API RESTful</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                Documentada y facil de implementar.
              </div>
            </div>
          </div>
          <div className="flex items-start gap-3 p-3 rounded-lg bg-muted/30">
            <Webhook size={18} className="text-muted-foreground shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-medium">Webhooks</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                Notificaciones instantaneas de eventos.
              </div>
            </div>
          </div>
          <div className="flex items-start gap-3 p-3 rounded-lg bg-muted/30">
            <ShieldCheck size={18} className="text-muted-foreground shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-medium">Seguridad</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                Claves (API keys) y validacion por IP.
              </div>
            </div>
          </div>
          <div className="flex items-start gap-3 p-3 rounded-lg bg-muted/30">
            <Globe size={18} className="text-muted-foreground shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-medium">Compatibilidad</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                Marketplaces, carritos externos y plataformas propias.
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Lista de integraciones */}
      <Card className="p-0 overflow-hidden">
        <div className="px-5 py-4 border-b flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium">Integraciones de E-commerce</h2>
          <BtnOutline className="h-8 px-3 text-[11px]" onClick={refreshList} disabled={refreshing}>
            <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} /> ACTUALIZAR
          </BtnOutline>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] border-b bg-muted/30">
                <th className="text-left px-5 py-2.5">E-commerce</th>
                <th className="text-left px-5 py-2.5">Estado</th>
                <th className="text-left px-5 py-2.5">Fecha de Creacion</th>
                <th className="text-right px-5 py-2.5">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {paginated.map((e) => (
                <tr key={e.id} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-5 py-3 font-medium">{e.name}</td>
                  <td className="px-5 py-3">
                    <Badge tone={e.estado === "Habilitado" ? "success" : "neutral"}>
                      {e.estado}
                    </Badge>
                  </td>
                  <td className="px-5 py-3 text-sm text-muted-foreground">{e.created}</td>
                  <td className="px-5 py-3 text-right">
                    <div className="flex gap-1 justify-end">
                      <button
                        onClick={() => toggleStatus(e.id)}
                        className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border bg-card transition text-xs font-medium text-muted-foreground ${
                          e.estado === "Habilitado"
                            ? "hover:bg-red-50 hover:text-red-600"
                            : "hover:bg-emerald-50 hover:text-emerald-600"
                        }`}
                      >
                        {e.estado === "Habilitado" ? <Pause size={12} /> : <Play size={12} />}
                        {e.estado === "Habilitado" ? "DESHABILITAR" : "HABILITAR"}
                      </button>
                      <button
                        onClick={() => openKeyModal(e.id, e.name)}
                        className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border bg-card hover:bg-orange-50 hover:text-orange-600 transition text-xs font-medium text-muted-foreground"
                      >
                        <Key size={12} /> ACTUALIZAR CLAVE
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-5 py-3 border-t flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Items per page:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(0);
              }}
              className="h-8 px-2 rounded border bg-card text-xs"
            >
              {PAGE_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <span>
              {list.length === 0 ? "0" : page * pageSize + 1}–
              {Math.min((page + 1) * pageSize, list.length)} of {list.length}
            </span>
          </div>
          <div className="flex gap-1">
            <button
              onClick={() => setPage(0)}
              disabled={page === 0}
              className="h-8 w-8 inline-flex items-center justify-center rounded border bg-card hover:bg-muted transition disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <ChevronsLeft size={14} />
            </button>
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="h-8 w-8 inline-flex items-center justify-center rounded border bg-card hover:bg-muted transition disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <ChevronLeft size={14} />
            </button>
            <button
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              className="h-8 w-8 inline-flex items-center justify-center rounded border bg-card hover:bg-muted transition disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <ChevronRight size={14} />
            </button>
            <button
              onClick={() => setPage(totalPages - 1)}
              disabled={page >= totalPages - 1}
              className="h-8 w-8 inline-flex items-center justify-center rounded border bg-card hover:bg-muted transition disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <ChevronsRight size={14} />
            </button>
          </div>
        </div>
      </Card>

      {/* Modal: Actualizar clave / Conectar */}
      {keyModal && (
        <Modal open onClose={() => setKeyModal(null)} size="custom" className="max-w-md">
          <div className="min-h-0 flex-1 overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-medium">Conectar {keyModal.name}</h3>
              <button
                onClick={() => setKeyModal(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <Label>API Key</Label>
                <Input
                  value={keyApi}
                  onChange={(e) => setKeyApi(e.target.value)}
                  placeholder={`Ingresa la API key de ${keyModal.name}`}
                  className="mt-1"
                />
              </div>
              <div>
                <Label>Webhook URL (opcional)</Label>
                <Input
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://"
                  className="mt-1"
                />
              </div>
              <div className="text-xs text-muted-foreground pt-1 leading-relaxed">
                Las credenciales se cifran y almacenan de forma segura. Podes actualizarlas en
                cualquier momento.
              </div>
              <BtnOutline
                className="w-full mt-2"
                onClick={() => {
                  if (!keyModal) return;
                  connectIntegration(keyModal.id, keyModal.name, keyApi, webhookUrl);
                }}
              >
                <Key size={14} /> Conectar
              </BtnOutline>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
