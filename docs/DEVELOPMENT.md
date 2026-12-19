# Desarrollo, operación y despliegue de molipay-back

## 1. Requisitos

- [Bun](https://bun.sh) 1.4 o superior (instalación, servidor local y tests).
- Node.js (el entorno de producción en Vercel ejecuta el bundle en Node.js).
- Un proyecto Supabase con las migraciones de `molipay-admin/supabase/migrations` aplicadas: el backend invoca RPC y lee tablas que se definen allí.

## 2. Ejecución local

```sh
bun install            # el postinstall genera build/app.mjs
cp .env.example .env   # y completar los valores
bun run dev            # http://localhost:3000 (PORT configurable)
```

`scripts/dev.ts` arranca `Bun.serve` con `--use-system-ca` (necesario para validar la cadena TLS de BDC). `scripts/simular-deposito.ts` simula una notificación PAY-IN contra el backend local.

El backend arranca incluso sin `.env`, porque `src/config/env.defaults.ts` aporta valores de desarrollo; cualquier variable real del entorno los reemplaza.

## 3. Variables de entorno

La validación (`src/env.ts`) es *fail-fast*: si falta o es inválida una variable obligatoria, el proceso no inicia.

### Obligatorias para cobrar

| Variable | Descripción |
|---|---|
| `PAYWAY_BASE_URL` | HTTPS, sin barra final. Sandbox SDK: `https://developers.decidir.com/api/v2`. Las claves de un entorno no valen en el otro. |
| `PAYWAY_API_KEY_PCI` | Clave privada. Solo la usa este servicio. |
| `PAYWAY_API_KEY_PUBLIC` | Clave pública que el checkout usa para tokenizar. |
| `PAYWAY_SITE_ID` | Identificador del comercio MoliPay en Payway. |
| `SUPABASE_URL` | HTTPS. |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave `service_role`. Se define en `.env` y en el despliegue; nunca llega a un frontend ni a logs. |
| `CORS_ALLOWED_ORIGINS` | Lista separada por comas. |

### Opcionales

| Variable | Por defecto | Descripción |
|---|---|---|
| `NODE_ENV` | `development` | `production` activa HSTS, oculta detalles de error y exige secretos de cron y webhook. |
| `CORS_ALLOW_ANY` | `true` | `false` restringe CORS a `CORS_ALLOWED_ORIGINS`. |
| `PAYWAY_SIMULATE_ENABLED` | según entorno | Habilita `/api/payway/simulate`. Sin definir: activo fuera de producción, inactivo en producción. |
| `PAYWAY_TOKENS_BASE_URL`, `PAYWAY_SDK_URL` | — | Host de tokenización y URL del SDK del mismo entorno que las claves. |
| `PAYWAY_TIMEOUT_MS` | 15 000 | Máx. 60 000. |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_PAYMENTS` | 60 000 / 20 | Ventana y tope de intentos de pago por IP. |
| `IDEMPOTENCY_STALE_MS` | 300 000 | Antigüedad a partir de la cual un intento abandonado puede retomarse. Debe superar el peor caso de la llamada a Payway. |
| `BDC_MODE` | `sandbox` | `sandbox`, `homologacion` o `produccion`. |
| `BDC_BASE_URL_SANDBOX/HOMOLOGACION/PRODUCCION` | URLs oficiales | Anulables por entorno. |
| `BDC_CLIENT_ID`, `BDC_CLIENT_SECRET`, `BDC_SECRET_KEY` | — (requeridas para operar con BDC) | Credenciales de BDC Conecta y clave de firma `X-SIGNATURE`. Se definen en `.env` o en el despliegue. |
| `BDC_MONEDA`, `BDC_CONCEPTO`, `BDC_TIMEOUT_MS` | `032`, `VAR`, 20 000 | Parámetros de transferencia. |
| `BDC_STUB_MODE`, `BDC_API_KEY`, `BDC_SIGNING_SECRET`, `BDC_BASE_URL`, `BDC_CA_FILE` | — | Cliente de asignación de CVU (`lib/bdc.ts`), hoy no conectado a ninguna ruta. `BDC_CA_FILE` no tiene efecto: la CA se resuelve con `--use-system-ca`. |
| `CRON_SECRET` | vacío | Obligatorio en producción para crons y rutas operativas. |
| `WEBHOOK_SECRET_PHRASE` | vacío | Frase que BDC envía en `X-Secret-Phrase`; obligatoria en producción. |
| `WEBHOOK_PUBLIC_URL` | vacío | URL pública (HTTPS) que se registra en BDC para PAY-IN. |
| `SCHEDULED_WORKER_MS` | 60 000 | 0 desactiva el worker de programadas y conciliación. |
| `ALERTAS_CRON_SECRET`, `ALERTAS_WORKER_MS` | vacío / 120 000 | Disparo de alertas críticas; mismo valor que `ALERTAS_CRON_SECRET` de la Edge Function. |
| `STRICT_CONFIG` | `false` | Con `true` y `NODE_ENV=production`, el arranque falla si la revisión de configuración detecta algo a corregir. Recomendado en producción. |
| `API_SECRETS_KEY` | vacío | 32 bytes en base64 (`openssl rand -base64 32`). Sin ella no funcionan `/v1`, llaves ni webhooks salientes. |
| `API_TIMESTAMP_TOLERANCE_SEC` | 300 | Ventana anti-replay de la firma (30–3600). |
| `PUBLIC_PAY_URL` | vacío | Base pública de los links creados por API. |
| `WEBHOOK_WORKER_MS` | 30 000 | 0 desactiva el worker de webhooks salientes (usar cron). |
| `PAYWAY_POLL_MS`, `PAYWAY_POLL_DAYS` | 0 / 120 | Polling de Payway; 0 lo deja solo por cron. |

## 4. Pruebas y calidad

```sh
bun run typecheck   # tsc --noEmit
bun test            # 11 archivos · 199 pruebas
```

| Archivo | Cubre |
|---|---|
| `security.test.ts` | Resolución de links, validación de montos, mapeo de estados y cliente de Payway. |
| `payway-errors.test.ts`, `payway-diagnostics.test.ts` | Parseo de errores de la pasarela, detección de `site_transaction_id` inválido, payload de `createPayment` y sanitización de diagnósticos. |
| `webhooks.test.ts` | Parseo de importes y fechas y normalización de notificaciones PAY-IN. |
| `bdc-dinero.test.ts` | Firma `X-SIGNATURE` y extracción del CVU de la respuesta de BDC. |
| `programadas.test.ts` | Regla de vencimiento de transferencias programadas. |
| `cors-production.test.ts` | Comportamiento de CORS en producción. |
| `security-events.test.ts` | Estrangulamiento (`EventThrottle`) de eventos de seguridad. |
| `secrets.test.ts` | Comparación en tiempo constante de secretos. |
| `flows.test.ts` | Rutas reales de cobro, dinero entrante, transferencias y CVU sobre dobles de base y proveedores (ver [TESTING](TESTING.md)). |
| `hardening.test.ts` | Idempotencia de intentos (`claimAttempt`, con cliente Supabase simulado), cifrado AES-GCM y firmas de `api-crypto`, anti-SSRF (IPv4, IPv6, mapeadas, NAT64, 6to4), límite de tasa y validación de montos en centavos. |

Las pruebas no requieren Supabase ni los proveedores: inyectan variables falsas antes de importar y ejercitan funciones puras. Las RPC de base se verifican con los scripts SQL de `molipay-admin/supabase/verifications`.

## 5. Integración continua

`.github/workflows/ci.yml` ejecuta en cada push y pull request: `bun install --frozen-lockfile`, `bun run typecheck`, `bun test`, `bun run build` y una comprobación de que `build/app.mjs` coincide con el código fuente (si cambiaste código, ejecuta `bun run build` y confirma el bundle).

## 6. Construcción y despliegue

```sh
bun run build   # bun build src/molipay-app.ts → build/app.mjs (Node, ESM, dependencias externas)
```

- **Producción**: Vercel con el preset Hono. El entrypoint `src/index.mjs` solo reexporta `build/app.mjs`; por eso el bundle está versionado y debe regenerarse y confirmarse tras cada cambio de código. `postinstall` también lo regenera.
- **Reglas del código de `src/`**: no usar `Bun.*` (el runtime de producción es Node.js) y mantener `.mjs` como entrypoint para que Vercel no compile TypeScript.
- **Crons**: el repositorio no incluye `vercel.json`. Como Vercel no mantiene procesos, la programación debe llamar con `x-cron-secret` a `POST /api/bdc/scheduled-transfers/run`, `POST /api/bdc/reconcile`, `POST /api/cron/webhooks/run` y `POST /api/cron/payway/poll`, y desactivar los workers locales (`*_WORKER_MS=0`, `PAYWAY_POLL_MS=0`).
- **Checklist de un entorno productivo**:
  1. `NODE_ENV=production`.
  2. Credenciales reales de Payway, Supabase y BDC definidas en el entorno de la plataforma.
  3. `CRON_SECRET`, `WEBHOOK_SECRET_PHRASE` y `API_SECRETS_KEY` configurados.
  4. `CORS_ALLOW_ANY=false` con la lista de orígenes del checkout, si el dominio es fijo.
  5. `PAYWAY_SIMULATE_ENABLED` sin definir (o `false`) salvo en un entorno de demo.
  6. `BDC_MODE` acorde al entorno del banco y `WEBHOOK_PUBLIC_URL` registrada en BDC.
