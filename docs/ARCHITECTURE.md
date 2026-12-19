# Arquitectura de molipay-back

## 1. Rol dentro del ecosistema

`molipay-back` concentra todo lo que **no puede ejecutarse en el navegador**: llamadas autenticadas a Payway y BDC, secretos de la plataforma, escritura con `service_role` y procesos periódicos. Las reglas de negocio de dinero (cálculo de comisiones, impuestos, asientos del ledger, máquinas de estado) **viven en la base de datos** como funciones SQL; este servicio decide *cuándo* invocarlas, valida identidad y entrada, y coordina a los proveedores.

```mermaid
flowchart LR
  subgraph Clientes
    CK[Checkout público\nMoliPay-Enterprises]
    PE[Portal empresa\nMoliPay-Enterprises]
    AD[Backoffice\nmolipay-admin]
    API[Integraciones de comercios\nserver-to-server]
  end
  subgraph Back[molipay-back · Hono]
    R[Rutas]
    M[Middlewares]
    L[Librerías de dominio]
    W[Workers]
  end
  DB[(Supabase\nPostgres + Auth)]
  PW[Payway]
  BDC[BDC Conecta\nBanco de Comercio]
  EF[Edge Function\nalertas-criticas-email]

  CK -->|/api/payway| R
  PE -->|JWT · /api/bdc, /api/developers| R
  AD -->|JWT · /api/payway/refunds| R
  API -->|/v1 · Bearer o HMAC| R
  BDC -->|webhook PAY-IN| R
  R --> M --> L
  W --> L
  L -->|service_role| DB
  L --> PW
  L --> BDC
  W --> EF
```

## 2. Estructura del código

```
src/
├── molipay-app.ts        Definición de la app Hono y montaje de rutas y workers
├── index.mjs             Entrypoint de Vercel: reexporta build/app.mjs
├── env.ts                Validación fail-fast del entorno (Zod) y flags derivados
├── supabase.ts           Cliente único `supabaseAdmin` (service_role)
├── types.ts              Variables tipadas del contexto Hono (AppEnv)
├── config/env.defaults.ts  Valores por defecto de desarrollo (process.env los pisa)
├── middleware/
│   ├── security.ts       Cabeceras seguras, CORS, request id, IP del cliente
│   ├── rate-limit.ts     Ventana deslizante en memoria
│   ├── idempotency.ts    Reclamo de `site_transaction_id` (compare-and-swap en Postgres)
│   └── api-auth.ts       Autenticación de /v1 (Bearer o firma HMAC)
├── routes/
│   ├── payway.ts         Cobro con tarjeta y configuración pública
│   ├── payway-simulate.ts Pago simulado (demo y pruebas)
│   ├── payway-refunds.ts Devoluciones desde el backoffice y cron de polling
│   ├── bdc.ts            Cuentas, sub-cuentas, transferencias, webhooks, workers manuales
│   ├── webhooks.ts       PAY-IN: notificación entrante de BDC
│   ├── v1.ts             API pública para comercios
│   └── developers.ts     Llaves y webhooks del portal de desarrolladores
├── lib/                  Lógica de dominio e integraciones (ver §4)
scripts/
├── dev.ts                Servidor Bun para desarrollo local
└── simular-deposito.ts   Simula una notificación PAY-IN
test/                     Pruebas con `bun test`
build/app.mjs             Bundle generado (lo que ejecuta Vercel)
```

## 3. Capas y responsabilidades

| Capa | Responsabilidad | No debe |
|---|---|---|
| **Rutas** (`routes/`) | Validar la forma del request (Zod), autenticar, orquestar y traducir resultados a HTTP. | Contener cálculos de dinero ni SQL de negocio. |
| **Middlewares** | Preocupaciones transversales: cabeceras, CORS, límite de tasa, idempotencia, autenticación de la API pública. | Conocer reglas de negocio. |
| **Librerías** (`lib/`) | Integración con Payway/BDC, resolución de links, normalización de notificaciones, ejecución de transferencias, workers. | Leer `Request`/`Response` de Hono. |
| **Base de datos** | Reglas de dinero atómicas (RPC `SECURITY DEFINER`): registrar venta, reservar/confirmar/cancelar transferencia, acreditar depósito, devolución, validar acceso a la API. | Delegar atomicidad al backend. |

Decisión central: **el backend nunca confía en importes, propietarios ni estados enviados por el cliente**. El monto sale del link en la base; el origen, destino e importe de una transferencia salen de la reserva; el cliente (`legajo`) de una llave sale de la credencial validada.

## 4. Módulos de dominio (`src/lib`)

| Módulo | Responsabilidad | Interactúa con |
|---|---|---|
| `checkout-method` | Resuelve el método de pago de un cobro (`banderaId` o `method` legado), compartido por el cobro real y el simulado. |
| `entorno-audit` | Revisión de la configuración de producción al arrancar (avisos, o error con `STRICT_CONFIG=true`). |
| `link-resolver` | Resuelve un código de link: estado, vencimiento, total autoritativo, ya cobrado y métodos habilitados. `validateAmount` aplica la regla de pagos parciales en centavos enteros. | `cliente_links_pago*`, `comercio_banderas` |
| `payway-client` | Cliente HTTP de Payway: timeout, reintentos solo ante 429/5xx con backoff y jitter, creación, confirmación (`pre_approved`), consulta por `site_transaction_id`, devolución, consulta de pago. | Payway |
| `payway-mappings` | Traduce estados de Payway a resultado interno (`aprobado`/`rechazado`/`pendiente`), mensajes y `payment_method_id`. | `routes/payway` |
| `payway-diagnostics` | Sanitiza y recorta respuestas crudas para depuración. | `routes/payway` |
| `payway-polling` | Consulta pagos recientes y entrega su estado a la base (devoluciones inciertas, contracargos). | Payway, RPC `payway_polling_*` |
| `bdc-client` | Cliente de BDC Conecta: token (`POST /auth`) con caché, firma `X-SIGNATURE`, cuentas, sub-cuentas, bancos, transferencias, webhooks. Simula transferencias solo en modo `sandbox` si el sandbox del banco no responde. | BDC |
| `bdc-signature` | Firma HMAC-SHA256 de `[uri]payload`. | `bdc-client` |
| `bdc-transfer-exec` | Envía una transferencia ya reservada y la contabiliza; libera fondos solo si el banco no la tiene; concilia reservas viejas. | BDC, RPC `confirmar/cancelar_transferencia_bdc` |
| `bdc` | Cliente de asignación de CVU/alias con modo *stub*. Hoy no está conectado a ninguna ruta. | — |
| `programadas` | Worker de transferencias programadas (hora Argentina, UTC-3). | `bdc-transfer-exec`, RPC `reservar_transferencia_servicio` |
| `webhook-bdc` | Normaliza la notificación de PAY-IN (formato BDC y formato plano); parseo de importes y fechas. | `routes/webhooks` |
| `pay-in` | Acredita una notificación con la RPC `registrar_deposito_entrante`. | Base |
| `webhook-dispatcher` | Toma entregas vencidas (`webhook_tomar`), firma y envía webhooks a comercios, informa resultado. | Base, comercios |
| `url-segura` | Control anti-SSRF: HTTPS, sin credenciales, host resuelto a IP pública. | `developers`, `webhook-dispatcher` |
| `api-crypto` | Generación de llaves, AES-256-GCM para secretos, HMAC, comparaciones en tiempo constante. | `api-auth`, `developers` |
| `security-events` | Registro de eventos de seguridad vía RPC, sin interrumpir el request. | `api-auth` |
| `transition-audit` | Auditoría de asignaciones de CVU en `cliente_transiciones`. Hoy solo lo referencia `bdc`; ninguna ruta lo invoca. | Base |
| `alertas-email` | Dispara la Edge Function `alertas-criticas-email`. | Supabase Functions |

## 5. Ciclo de vida de un request

```mermaid
sequenceDiagram
  participant C as Cliente
  participant S as secureHeaders
  participant Q as requestId
  participant O as cors (/api/*)
  participant T as Ruta
  C->>S: request
  S->>Q: next
  Q->>O: next (X-Request-Id)
  O->>T: next (preflight responde aquí)
  T-->>S: respuesta
  S-->>C: respuesta + cabeceras de seguridad
```

`secureHeaders` envuelve todo para que ninguna salida, ni siquiera un error, carezca de cabeceras. `app.onError` registra el `requestId` y devuelve un mensaje genérico; fuera de producción añade `detalle` y pila abreviada.

## 6. Procesos en segundo plano

Se inician al importar `molipay-app.ts`. El intervalo se guarda en `globalThis` para que la recarga en caliente de Bun no deje temporizadores duplicados.

| Worker | Variable | Por defecto | Función |
|---|---|---|---|
| Transferencias programadas + conciliación | `SCHEDULED_WORKER_MS` | 60 000 ms | Ejecuta las vencidas y resuelve reservas con más de 10 minutos. |
| Webhooks salientes | `WEBHOOK_WORKER_MS` | 30 000 ms | Envía entregas pendientes (requiere `API_SECRETS_KEY`). |
| Polling de Payway | `PAYWAY_POLL_MS` | 0 (desactivado) | Estado de pagos recientes. |
| Alertas críticas | `ALERTAS_WORKER_MS` | 120 000 ms | Dispara el email de alertas (requiere `ALERTAS_CRON_SECRET`). |

En Vercel, donde no hay procesos persistentes, las mismas tareas se ejecutan por cron mediante `POST /api/cron/webhooks/run`, `POST /api/cron/payway/poll`, `POST /api/bdc/scheduled-transfers/run` y `POST /api/bdc/reconcile`, protegidos con `x-cron-secret`.

## 7. Estado y concurrencia

- **Sin estado local relevante.** El único estado en memoria es el límite de tasa (por instancia) y cachés de token BDC y de catálogo de estados.
- **Idempotencia y exclusión mutua en Postgres**: `pagos_intentos_payway` (índice único en `site_transaction_id`), `webhook_tomar` (lease), `transactions.id_txn` único para PAY-IN, `originId` determinístico para transferencias.
- Varias instancias pueden ejecutar los workers a la vez: la seguridad la dan los identificadores determinísticos y las RPC, no un candado en el proceso.

## 8. Decisiones de diseño

| Decisión | Motivo |
|---|---|
| Hono sin framework de frontend | Superficie mínima en un proceso que maneja la API Key PCI; el flujo de checkout es anónimo y solo necesita un `POST`. |
| Núcleo sin APIs de Bun | En Vercel corre en Node.js; Bun solo se usa en `scripts/dev.ts`. |
| Entrypoint `.mjs` sobre un bundle | Evita que el builder de Vercel compile TypeScript y rompa el despliegue; por eso `build/app.mjs` se versiona y se regenera con `bun run build`. |
| `service_role` en el backend | El pagador no tiene sesión; la autorización pasa a este servicio, que valida cada caso de negocio. |
| Reglas de dinero en SQL | Una transacción SQL por operación garantiza que registro, asientos y saldo no se desincronicen. |
| Reserva antes de enviar al banco | El saldo no puede quedar negativo y un fallo de red no pierde dinero: los fondos solo se liberan si el banco confirma que no tiene la operación. |
| Validación de entorno al arranque | Un deploy mal configurado falla de inmediato y no a mitad de un cobro. |
