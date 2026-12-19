/*
 * Documentacion tecnica de la arquitectura de MoliPay (solo /dev).
 * Contenido como datos: la vista (architecture-doc.tsx) solo lo dibuja.
 */

export type Flow = {
  title: string;
  summary: string;
  steps: { actor: string; text: string }[];
  notes?: string[];
};
export type Row = string[];
export type Section =
  | { id: string; title: string; lead: string; kind: "systems" }
  | { id: string; title: string; lead: string; kind: "flows"; flows: Flow[] }
  | {
      id: string;
      title: string;
      lead: string;
      kind: "table";
      head: string[];
      rows: Row[];
      notes?: string[];
    }
  | {
      id: string;
      title: string;
      lead: string;
      kind: "list";
      items: { title: string; text: string }[];
    };

export type System = {
  id: string;
  name: string;
  stack: string;
  role: string;
  tone: "portal" | "admin" | "back" | "db" | "ext";
};

export const SYSTEMS: System[] = [
  {
    id: "portal",
    name: "MoliPay-Enterprises",
    stack: "React · TanStack · :8080",
    role: "Portal del cliente: cuentas, transferencias, cobros, links de pago, movimientos, API keys.",
    tone: "portal",
  },
  {
    id: "admin",
    name: "molipay-admin",
    stack: "React · :8081",
    role: "Backoffice: clientes, compliance, alertas, liquidaciones, reportes. Dueño de las migraciones SQL.",
    tone: "admin",
  },
  {
    id: "back",
    name: "molipay-back",
    stack: "Hono · Node · :3000",
    role: "Integraciones con secretos: BDC (transferencias, CVU, pay-in), Payway, API pública /v1, webhooks, workers.",
    tone: "back",
  },
  {
    id: "db",
    name: "Supabase",
    stack: "Postgres · Auth · Storage · Edge Functions",
    role: "Fuente de verdad: ledger, saldos, reglas de compliance, RLS y RPCs SECURITY DEFINER.",
    tone: "db",
  },
  {
    id: "bdc",
    name: "Banco de Comercio",
    stack: "API bancaria",
    role: "CVUs, transferencias salientes y notificaciones de dinero entrante.",
    tone: "ext",
  },
  {
    id: "payway",
    name: "Payway",
    stack: "Pasarela de tarjetas",
    role: "Tokenización en el navegador y cobro; archivos de liquidación.",
    tone: "ext",
  },
  {
    id: "resend",
    name: "Resend",
    stack: "Email",
    role: "OTP de transferencias, onboarding y alertas críticas (solo desde edge functions).",
    tone: "ext",
  },
];

export const SECTIONS: Section[] = [
  {
    id: "sistemas",
    title: "Sistemas",
    lead: "Tres aplicaciones y un único proyecto Supabase. La base decide: el frontend muestra y el backend integra, pero saldos, permisos y controles viven en SQL.",
    kind: "systems",
  },
  {
    id: "principios",
    title: "Principios",
    lead: "Reglas que no se rompen en ningún módulo.",
    kind: "list",
    items: [
      {
        title: "La base es la frontera",
        text: "Todo movimiento de dinero pasa por una RPC `SECURITY DEFINER` que valida sesión, dueño y reglas. El navegador nunca calcula ni decide un saldo.",
      },
      {
        title: "Ledger de partida doble",
        text: "Los saldos solo cambian dentro de `ledger_post`: debe = haber, asientos inmutables, idempotente por etapa. `subaccount_balances` tiene un guard que rechaza cualquier otro cambio.",
      },
      {
        title: "Solo el backend liquida",
        text: "Confirmar o liberar una transferencia (`confirmar_/cancelar_transferencia_bdc`) es exclusivo de `service_role`. El cliente solo puede reservar.",
      },
      {
        title: "Idempotencia en cada salida",
        text: "TXID único por operación: reintentos de red, de workers o de la API devuelven la misma operación y nunca envían dos veces.",
      },
      {
        title: "Una sola regla para las métricas",
        text: "Dashboards, reportes y exports usan `_met_operaciones`: estados completados, fecha operativa argentina, monto absoluto.",
      },
      {
        title: "Fallar cerrado",
        text: "Estado desconocido = fondos retenidos, nunca liberados. Un error del monitoreo nunca rompe un cobro, pero queda registrado.",
      },
    ],
  },
  {
    id: "flujos",
    title: "Flujos de dinero",
    lead: "Quién hace cada paso. Cada flujo termina en asientos del ledger.",
    kind: "flows",
    flows: [
      {
        title: "Transferencia saliente (portal)",
        summary: "Reserva en la base, envío y contabilización en el backend.",
        steps: [
          {
            actor: "Portal",
            text: "Pide OTP por email (`enviar-otp-transferencia`) y lo verifica (`verificar-otp-transferencia`).",
          },
          {
            actor: "Base",
            text: "`reservar_transferencia_bdc`: OTP vigente, límite mensual, bloqueos, reglas de compliance, comisión + IVA + impuestos; disponible → retenido.",
          },
          {
            actor: "Back",
            text: "`POST /api/bdc/transfers` con el TXID: lee origen, destino y monto de la reserva y envía a BDC.",
          },
          {
            actor: "Back",
            text: "Banco OK → `confirmar_transferencia_bdc` (retenido → banco + comisión + IVA). Rechazo definitivo → `cancelar_*`. Desconocido → queda retenido.",
          },
          {
            actor: "Worker",
            text: "Conciliación cada minuto: reservas de más de 10 min se confirman o liberan según BDC.",
          },
        ],
      },
      {
        title: "Transferencia por API (/v1/transfers/outbound)",
        summary: "Mismo circuito, autenticado con la Secret Key.",
        steps: [
          { actor: "Comercio", text: "`Authorization: Bearer mp_sec_…` + `Idempotency-Key`." },
          {
            actor: "Back",
            text: "`validar_acceso_api` (estado, ambiente, IP, endpoint, cupo) y dueño de la subcuenta.",
          },
          {
            actor: "Base",
            text: "`reservar_transferencia_servicio` con TXID = API + hash(llave, Idempotency-Key).",
          },
          {
            actor: "Back",
            text: "Envío a BDC y contabilización (igual que el portal). 202 si el banco no confirmó.",
          },
        ],
      },
      {
        title: "Transferencia programada",
        summary: "El worker ejecuta las vencidas (hora argentina).",
        steps: [
          { actor: "Portal", text: "Inserta en `transferencias_programadas` (RLS por legajo)." },
          {
            actor: "Worker",
            text: "Valida que la subcuenta sea del cliente, reserva con `reservar_transferencia_servicio` (TXID `PRG…`).",
          },
          {
            actor: "Back",
            text: "Envía, confirma y marca `ejecutada` solo si seguía `programada`.",
          },
        ],
      },
      {
        title: "Dinero entrante (PAY-IN)",
        summary: "BDC avisa por webhook.",
        steps: [
          { actor: "BDC", text: "`POST /api/webhooks/bdc` con la frase secreta." },
          {
            actor: "Base",
            text: "`registrar_deposito_entrante`: reglas de depósitos; si corresponde retener, va a saldo retenido atado a un bloqueo.",
          },
          {
            actor: "Base",
            text: "Asiento BANCO_BDC → subcuenta y webhook `transferencia.acreditada` al comercio.",
          },
        ],
      },
      {
        title: "Cobro con tarjeta (link de pago / e-commerce)",
        summary: "La tarjeta nunca toca nuestros servidores.",
        steps: [
          {
            actor: "Checkout",
            text: "SDK de Payway tokeniza en el navegador; `site_transaction_id` persistido por intento.",
          },
          {
            actor: "Back",
            text: "`POST /api/payway/payments`: valida el link y el monto contra la base, cobra en Payway, registra el pago.",
          },
          {
            actor: "Base",
            text: "Al quedar aprobado, el cobro pasa por el motor de reglas (`collection`).",
          },
          {
            actor: "Admin",
            text: "El archivo de liquidación de Payway crea los lotes; la acreditación mueve recaudación → operativa.",
          },
        ],
      },
    ],
  },
  {
    id: "ledger",
    title: "Ledger y estados",
    lead: "`transactions` es la operación de negocio; `ledger_entries` son sus asientos. El saldo de cada subcuenta es la suma de sus asientos.",
    kind: "table",
    head: ["ledger_status", "Significa", "Lo produce"],
    rows: [
      [
        "unposted",
        "Registrada sin asientos (rechazada antes de mover saldo)",
        "Rechazos por saldo, bloqueo o regla",
      ],
      ["reserved", "Fondos movidos de disponible a retenido", "reservar_transferencia_*"],
      [
        "posted",
        "Contabilizada: el dinero salió o entró",
        "confirmar_*, depósitos, lotes, ajustes",
      ],
      ["reversed", "Reserva liberada o asiento revertido", "cancelar_*, reversos"],
    ],
    notes: [
      "`auditoria_ledger()` (backoffice) verifica: operaciones completadas sin asiento, asientos desbalanceados, saldos que el libro no explica, reservas colgadas y rechazadas que movieron dinero.",
      "`resumen_cliente` compara cada subcuenta con su libro; un descuadre aparece en el dashboard del cliente y como alerta crítica.",
    ],
  },
  {
    id: "seguridad",
    title: "Seguridad",
    lead: "Cada canal tiene su credencial y la base vuelve a validar.",
    kind: "table",
    head: ["Canal", "Autenticación", "Notas"],
    rows: [
      [
        "Portal → Supabase",
        "JWT de Supabase Auth + RLS",
        "Escrituras de dinero solo por RPC; RLS por `cliente_legajo`.",
      ],
      [
        "Portal → Back (/api/bdc)",
        "Bearer JWT de la sesión",
        "El back resuelve el cliente desde el JWT; nunca acepta un legajo del body.",
      ],
      [
        "Comercio → /v1",
        "Secret Key (Bearer) o API Key + HMAC + timestamp",
        "Permisos por endpoint, IP, ambiente y cupo en `validar_acceso_api`; fallos en `security_events`.",
      ],
      ["BDC → /api/webhooks", "Frase secreta en header", "Idempotente por idCoelsa."],
      ["Workers / cron", "`x-cron-secret`", "Operativas de BDC, conciliación, webhooks, alertas."],
      [
        "Transferencias",
        "OTP por email (hash sha-256, 10 min, un uso)",
        "Lo exige un trigger en `transactions`; no se puede saltear llamando a la RPC.",
      ],
    ],
  },
  {
    id: "compliance",
    title: "Compliance",
    lead: "Motor de reglas en SQL (`evaluar_reglas_operacion`), configurable desde el backoffice.",
    kind: "list",
    items: [
      {
        title: "Operaciones evaluadas",
        text: "Depósitos (PAY-IN), transferencias y retiros, y cobros con tarjeta/QR (`collection`). Las reglas comunes aplican a todas; las de depósito o retiro, solo a su operación.",
      },
      {
        title: "Decisiones",
        text: "`allow`, `alert` o `block`. En transferencias el bloqueo rechaza la operación; en depósitos retiene los fondos; en cobros crea un bloqueo preventivo de la cuenta.",
      },
      {
        title: "Límite mensual",
        text: "`clientes.limite_transferencia` se exige en la base en cada salida, con lock por cliente. El consumo que ven portal y admin es la misma función.",
      },
      {
        title: "PLAFT",
        text: "Listas restrictivas en `plaft_lista_entradas` (carga desde Alertas). Cruce por documento y similitud de nombre (pg_trgm) al alta, al cambiar datos y al cargar una lista.",
      },
      {
        title: "Alertas críticas",
        text: "Una sola definición (`_alertas_centro_items`) para la campana y el email. La edge function `alertas-criticas-email` envía cada alerta una vez y lo registra en `alertas_email_envios`.",
      },
    ],
  },
  {
    id: "workers",
    title: "Workers y tareas",
    lead: "Procesos periódicos del backend (no hay pg_cron).",
    kind: "table",
    head: ["Proceso", "Frecuencia", "Variable", "Qué hace"],
    rows: [
      [
        "Programadas + conciliación",
        "60 s",
        "SCHEDULED_WORKER_MS",
        "Ejecuta transferencias vencidas y resuelve reservas colgadas.",
      ],
      [
        "Webhooks a comercios",
        "WEBHOOK_WORKER_MS",
        "WEBHOOK_WORKER_MS",
        "Entrega firmada con reintentos (1 min → 24 h).",
      ],
      ["Polling de Payway", "configurable", "—", "Resuelve cobros con resultado incierto."],
      [
        "Alertas críticas",
        "120 s",
        "ALERTAS_WORKER_MS",
        "Dispara la edge function que envía los emails (el back no envía correo).",
      ],
    ],
  },
  {
    id: "despliegue",
    title: "Despliegue",
    lead: "Orden y piezas para poner un cambio en producción.",
    kind: "list",
    items: [
      {
        title: "Migraciones",
        text: "Viven en `molipay-admin/supabase/migrations` y se aplican en orden de versión. Una migración por cambio; nunca editar una ya aplicada.",
      },
      {
        title: "Edge functions",
        text: "Portal: `enviar-otp-transferencia`, `verificar-otp-transferencia`, onboarding. Admin: `alertas-criticas-email` (sin verificación de JWT, protegida por secreto).",
      },
      {
        title: "Secrets",
        text: "Supabase: RESEND_API_KEY, ALERTAS_EMAIL_TO, ALERTAS_CRON_SECRET, BACKOFFICE_URL. Back: credenciales BDC y Payway, CRON_SECRET, API_SECRETS_KEY, ALERTAS_CRON_SECRET.",
      },
      {
        title: "Grafo de código",
        text: "`graphify-out/` en la raíz cruza los tres repos y Supabase; `python graphify-tools/molipay_graph.py status` indica qué está desactualizado.",
      },
    ],
  },
];
