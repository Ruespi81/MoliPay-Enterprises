import { Link } from "@tanstack/react-router";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { useState } from "react";
import { BookOpen } from "lucide-react";
import { userMessage } from "@/shared/lib/errors";
import { Badge } from "@/shared/ui/badge";
import { BtnPrimary } from "@/shared/ui/button";
import { Card, Stat } from "@/shared/ui/card";
import { PageHeader } from "@/shared/ui/page-header";
import { useDeveloperPortal } from "../developers.hooks";
import {
  ENVIRONMENT_LABEL,
  STATUS_DESCRIPTION,
  STATUS_LABEL,
  isApiModuleEnabled,
  WEBHOOK_EVENT_LABEL,
  environmentAccess,
  statusTone,
} from "../developers.rules";
import type { ApiEnvironment, IntegrationStatus } from "../developers.types";
import { CredentialsCard } from "./credentials-card";
import { EndpointsCard } from "./endpoints-card";
import { IntegrationStatusCard } from "./integration-status-card";
import { ProductionRequestDialog } from "./production-request-dialog";
import { RequestLogsCard } from "./request-logs-card";
import { SecretRevealModal, type RevealedSecret } from "./secret-reveal-modal";
import { WebhookCard } from "./webhook-card";

const ENVIRONMENT_TABS: [ApiEnvironment, string][] = [
  ["sandbox", "Homologación (pruebas)"],
  ["production", "Producción"],
];

/** Que puede hacer la empresa en cada estado, en palabras simples. */
const STATUS_GUIDE: Partial<Record<IntegrationStatus, { title: string; text: string }>> = {
  sandbox: {
    title: "Estás en Homologación: probá sin mover dinero",
    text: "1) Generá tus llaves de Homologación. 2) Probá con tu sistema: las respuestas son de ejemplo. 3) Cuando funcione, pedí el pase a Producción.",
  },
  pending_production: {
    title: "MoliPay está revisando tu pase a Producción",
    text: "Podés seguir probando en Homologación. Cuando lo aprueben, generás tus llaves de Producción y operás con dinero real.",
  },
  production: {
    title: "Estás en Producción: operás con dinero real",
    text: "Usá tus llaves de Producción solo desde tu servidor. Para probar cambios, seguí usando las de Homologación.",
  },
};

export function DevelopersPage() {
  const query = useDeveloperPortal({ live: true });
  const [environment, setEnvironment] = useState<ApiEnvironment>("sandbox");
  const [secret, setSecret] = useState<RevealedSecret | null>(null);
  const [productionDialogOpen, setProductionDialogOpen] = useState(false);

  const portal = query.data;
  const integration = portal?.integration ?? null;
  const status = integration?.status;
  const access = environmentAccess(status, environment);
  const apiKey = portal?.keys.find((k) => k.environment === environment) ?? null;
  const stats = portal?.stats[environment];
  const webhook = portal?.webhooks.find((w) => w.environment === environment) ?? null;
  const logs = (portal?.logs ?? []).filter((l) => l.environment === environment).slice(0, 10);
  const deliveries = (portal?.deliveries ?? [])
    .filter((d) => d.environment === environment)
    .slice(0, 6);

  // Sin acceso aprobado no hay nada que operar aca: el flujo arranca en Configuración.
  if (query.isSuccess && !isApiModuleEnabled(status)) {
    return (
      <>
        <PageHeader
          title="API e integraciones"
          description="Tus llaves, avisos automáticos y pruebas de la API"
        />
        <Card className="max-w-xl">
          <h2 className="text-sm font-medium">El módulo de APIs no está habilitado</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {status ? STATUS_DESCRIPTION[status] : "Primero solicitá la habilitación."} Cuando
            MoliPay apruebe tu acceso vas a poder generar tus llaves desde acá.
          </p>
          <Link
            to="/app/api-config"
            className="mt-4 inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            Ir a Configuración de APIs
          </Link>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="API e integraciones"
        description="Conectá tu sistema con MoliPay: tus llaves, los avisos automáticos y el registro de llamadas"
        action={
          <Link
            to="/app/api-docs"
            className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            <BookOpen size={14} /> Ver documentación
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {ENVIRONMENT_TABS.map(([env, label]) => (
          <button
            key={env}
            type="button"
            onClick={() => setEnvironment(env)}
            className={`h-9 rounded-md border px-4 text-sm font-medium ${
              environment === env
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-card hover:bg-muted"
            }`}
          >
            {label}
          </button>
        ))}
        {status && <Badge tone={statusTone(status)}>{STATUS_LABEL[status]}</Badge>}
      </div>

      {status && STATUS_GUIDE[status] && (
        <div className="mb-4 rounded-xl border bg-card px-4 py-3">
          <div className="text-sm font-semibold">{STATUS_GUIDE[status]!.title}</div>
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
            {STATUS_GUIDE[status]!.text}
          </p>
        </div>
      )}

      {query.isError && (
        <ErrorNotice className="mb-4" icon={false}>
          {userMessage(query.error)}
        </ErrorNotice>
      )}
      {access.suspended && (
        <ErrorNotice className="mb-4">
          <span>
            Tu integración está suspendida: {integration?.suspensionReason ?? "consultá a soporte"}.
            Mientras tanto, todas las llamadas de tu sistema se rechazan. Escribinos a soporte si
            necesitás ayuda.
          </span>
        </ErrorNotice>
      )}
      {status === "revoked" && (
        <ErrorNotice className="mb-4" icon={false}>
          Tu integración fue revocada
          {integration?.revocationReason ? `: ${integration.revocationReason}` : ""}. Podés volver a
          solicitar el acceso desde Configuración de APIs.
        </ErrorNotice>
      )}

      <div className="mb-6 grid gap-4 md:grid-cols-4">
        <Stat
          label="Llamadas del último mes"
          value={(stats?.requests ?? 0).toLocaleString("es-AR")}
          sub={ENVIRONMENT_LABEL[environment]}
        />
        <Stat
          label="Salieron bien"
          value={
            stats?.successRate != null ? `${String(stats.successRate).replace(".", ",")}%` : "—"
          }
          sub="últimos 30 días"
        />
        <Stat
          label="Tiempo de respuesta"
          value={stats?.averageLatencyMs != null ? `${stats.averageLatencyMs} ms` : "—"}
          sub={stats?.averageLatencyMs != null ? "promedio por llamada" : "sin datos"}
        />
        <Stat
          label="Avisos automáticos activos"
          value={String((portal?.webhooks ?? []).filter((w) => w.active).length)}
          sub={`${deliveries.filter((d) => d.status === "succeeded").length} entregados · ${deliveries.filter((d) => d.status === "retrying").length} reintentando`}
        />
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-[1fr_1fr]">
        <CredentialsCard
          environment={environment}
          status={status}
          apiKey={apiKey}
          isLoading={query.isPending}
          onSecret={setSecret}
          onRequestProduction={() => setProductionDialogOpen(true)}
        />
        <IntegrationStatusCard
          integration={integration}
          environment={environment}
          hasWebhook={!!webhook}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <EndpointsCard endpoints={portal?.endpoints ?? []} environment={environment} />
        <div className="space-y-6">
          <WebhookCard
            key={`${environment}-${webhook?.id ?? "new"}`}
            environment={environment}
            webhook={webhook}
            events={
              portal?.availableEvents.length
                ? portal.availableEvents
                : Object.keys(WEBHOOK_EVENT_LABEL)
            }
            deliveries={deliveries}
            enabled={access.canConfigureWebhooks}
            onSecret={(value) =>
              setSecret({ title: "Secreto del webhook", rows: [["Webhook secret", value]] })
            }
          />
          <RequestLogsCard logs={logs} />
        </div>
      </div>

      <SecretRevealModal secret={secret} onClose={() => setSecret(null)} />
      <ProductionRequestDialog
        open={productionDialogOpen}
        onClose={() => setProductionDialogOpen(false)}
      />
    </>
  );
}
