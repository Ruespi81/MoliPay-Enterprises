# API de molipay-back

Todas las respuestas son JSON y llevan la cabecera `X-Request-Id` (se acepta uno entrante con formato `[A-Za-z0-9_-]{8,128}`; si no, se genera). Las rutas bajo `/api/*` pasan por CORS; `/v1/*` es server-to-server y no lo usa.

## Modos de autenticación

| Modo | Cómo se presenta | Rutas |
|---|---|---|
| **Pública** | Sin credencial. | Checkout (`/api/payway/payments`, `/config`), `/health`, `/api/bdc/{config,healthcheck,banks}` |
| **Sesión del portal** | `Authorization: Bearer <access_token de Supabase>`; se valida con `auth.getUser`. | `/api/developers/*`, `/api/payway/refunds`, parte de `/api/bdc` |
| **Secreto compartido** | Cabecera `x-cron-secret` (valor de `CRON_SECRET`). | Crons y rutas operativas de `/api/bdc` |
| **Frase del banco** | Cabecera `x-secret-phrase` (valor de `WEBHOOK_SECRET_PHRASE`). | `/api/webhooks/bdc` |
| **Llave de API** | `Authorization: Bearer mp_sec_…` o firma HMAC. Ver [§ /v1](#v1--api-pública-para-comercios). | `/v1/*` |

En producción, si falta `CRON_SECRET` o `WEBHOOK_SECRET_PHRASE`, las rutas que lo exigen responden `503` y no quedan abiertas. Fuera de producción, sin el secreto configurado, no se exige.

## Convención de errores

- `/api/*`: `{ "ok": false, "message": "…", "requestId": "…" }` (los cobros añaden `status`, `paywayPaymentId`, `siteTransactionId`).
- `/v1/*`: `{ "ok": false, "error": { "codigo": "…", "mensaje": "…" }, "request_id": "…" }`.
- Error no controlado: `500` con mensaje genérico; el detalle (`detalle`, `stack`) solo se incluye fuera de producción.

## Sistema

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `/health` | Pública (límite estricto en producción) | `{ ok, env, payway }` con el host de Payway configurado. |

## Payway — `/api/payway`

### `POST /api/payway/payments`

Cobra un link de pago. Límite de tasa por IP (por defecto 20 por minuto).

| Campo | Tipo | Notas |
|---|---|---|
| `linkCode` | string 1–128 | Código del link; único identificador aceptado del cliente. |
| `paymentToken` | string 8–512 | Token de Payway; nunca el PAN. |
| `bin` | string `^\d{6}$` | Primeros 6 dígitos, exigido por Payway. |
| `banderaId` | uuid (opcional) | `comercio_banderas.id`. |
| `method` | string (opcional) | Clave de método legada; se usa si no viene `banderaId`. |
| `cardholder` | `{ name, email, identification? }` | `identification.type` ∈ `dni`, `cuil`, `cuit`, `pass`. |
| `installments` | int 1–24 (def. 1) | |
| `amount` | number > 0 (opcional) | Solo se considera si el link admite pagos parciales. |
| `siteTransactionId` | string 8–40 | Estable por intento; es la clave de idempotencia. |

| HTTP | `status` | Significado |
|---|---|---|
| 200 | `approved` | Cobro aprobado y registrado. `replayed: true` si es repetición de un intento completado. |
| 202 | `pending` / `pending_reconciliation` | Pendiente en la pasarela, o cobrado pero con registro por confirmar. |
| 402 | `rejected` | Rechazado por la pasarela. |
| 400 | `invalid_request`, `missing_method`, `method_not_supported`, `card_method_mismatch` | Entrada inválida (incluye `fields[]`). |
| 404 / 409 / 410 | `not_found`, `inactive`, `method_not_enabled`, `invalid_amount`, `in_progress`, `link_already_paid`, `expired` | Link o intento no cobrable. `link_already_paid`: otro pago completó el link en simultáneo; el cargo se revierte automáticamente en Payway. |
| 429 | `rate_limited` | Límite de tasa. |
| 502 / 503 / 504 | `payment_error`, `temporal_error`, `upstream_timeout` | Fallo de pasarela o de registro. |

Repetir un `siteTransactionId` ya completado devuelve el desenlace original (`200` aprobado, `402` rechazado o `202` pendiente) con `replayed: true`.

La respuesta incluye siempre `requestId`, `paywayPaymentId` y `siteTransactionId`. El detalle crudo de la pasarela (`debug`) solo se devuelve fuera de producción.

### `POST /api/payway/simulate`

Registra un pago aprobado sin pasar por Payway (`payway_payment_id` con prefijo `SIM-`, `simulated: true`). Mismo cuerpo que `/payments` sin `paymentToken` ni `bin`. **Disponible por defecto solo fuera de producción**; en producción responde `404` salvo que `PAYWAY_SIMULATE_ENABLED=true`.

### `GET /api/payway/config`

Configuración pública del checkout: `apiKey` pública, `siteId`, `sdkUrl`, `sdkApiUrl`.

### `POST /api/payway/refunds` — sesión del portal

Cuerpo `{ "devolucionId": "<uuid>" }`. La devolución debe haberse creado antes en la base (`devolucion_solicitar`). El servicio la toma (`devolucion_tomar`, una sola vez), la envía a Payway y registra el resultado (`devolucion_resultado`). Respuesta: `estado` ∈ `aprobada` | `rechazada` | `incierta`, más `detalle` para el operador.

### `POST /api/cron/payway/poll` — `x-cron-secret`

Consulta hasta 50 pagos recientes en Payway. Devuelve `{ consultados, cambios, errores }`.

## BDC — `/api/bdc`

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `/config` | Pública | Entorno BDC activo y si puede transferir. |
| GET | `/healthcheck` | Pública | Estado del banco. |
| GET | `/banks` | Pública | Catálogo de bancos. |
| GET | `/accounts` | `x-cron-secret` | Cuentas de MoliPay en BDC. |
| GET | `/accounts/info/:address` | Sesión | Titular de un CBU/CVU/alias (validación de destinatario). |
| POST | `/check-alias` | Sesión + permiso `customers.cvu.manage` | Cuerpo `{ alias }`. Responde `{ ok, disponible, motivo? }` consultando al banco. |
| POST | `/assign-cvu` | Sesión + permiso `customers.cvu.manage` | Crea la sub-cuenta (CVU) real en BDC. Cuerpo: `cuit`, `alias?`, `titularNombre`, `tipo` (`Operativa`, `Recaudacion`, `Garantias`, `Sueldos`), `idempotencyKey` (8–64), `legajo`, `origin`. Responde `{ ok, cvu, alias, originId, stub: false }`; errores con `code` ∈ `alias_taken`, `cuit_invalid`, `auth_failed`, `rate_limited`, `timeout`, `server_error`. Reintentar con la misma `idempotencyKey` devuelve la misma cuenta. |
| POST | `/sub-accounts` | `x-cron-secret` | Crea una sub-cuenta (CVU) en el banco. |
| POST | `/transfers` | Sesión | Envía una transferencia **ya reservada**. Cuerpo `{ originId, description? }`; origen, destino e importe salen de la reserva y solo funciona si pertenece al cliente de la sesión. Resultado `posted`, `pending` (202) o rechazo (422). |
| GET | `/transfers/:originId` | Sesión | Estado en el banco de una transferencia propia. |
| POST / GET | `/webhooks` | `x-cron-secret` | Registra / lista webhooks PAY-IN en BDC. |
| POST | `/webhooks/preview` | `x-cron-secret` | Pide al banco una notificación de prueba. |
| POST | `/webhooks/simular` | `x-cron-secret`, solo fuera de producción | Simula un PAY-IN por el mismo camino del webhook real. |
| POST | `/scheduled-transfers/run` | `x-cron-secret` | Ejecuta las transferencias programadas vencidas. |
| POST | `/reconcile` | `x-cron-secret` | Resuelve reservas sin cerrar. |

## PAY-IN — `POST /api/webhooks/bdc`

Llamado por el banco. Requiere `x-secret-phrase`. Acepta el formato de BDC (`datos.infoAdicional`) o un formato plano. Campos mínimos: `idCoelsa`, `cbuDestino`, `importe > 0`.

| HTTP | Cuándo |
|---|---|
| 200 `acreditado: true` | Acreditado (o `ya_registrado: true` si el banco reintenta). |
| 200 `acreditado: false` | CBU no reconocido o subcuenta sin cliente: se responde 200 para que el banco no reintente indefinidamente. |
| 401 | Frase inválida. |
| 422 / 400 | Notificación incompleta / JSON inválido. |
| 500 | Error de base: el banco reintenta. |

## Portal de desarrolladores — `/api/developers` (sesión del portal)

Requiere `API_SECRETS_KEY`; si no, `503`. Todas las respuestas llevan `Cache-Control: no-store`.

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/keys` | `{ ambiente: "Homologacion" \| "Produccion" }`. Genera o rota la llave; devuelve `api_key` y `secret_key` **una sola vez**. Exige acceso aprobado (lo decide la base). |
| POST | `/webhooks` | `{ ambiente, url, eventos[], activo?, rotar_secreto? }`. Valida la URL (anti-SSRF) y guarda el secreto cifrado. |
| POST | `/webhooks/test` | Encola un evento de prueba y lo envía en el momento. |
| POST | `/api/cron/webhooks/run` | `x-cron-secret`. Envía hasta 50 webhooks pendientes. |

Eventos disponibles: `cobro.aprobado`, `cobro.rechazado`, `transferencia.acreditada`, `lote.acreditado`, `contracargo.notificado`, `contracargo.resuelto`.

## `/v1` — API pública para comercios

### Autenticación

1. **Normal**: `Authorization: Bearer mp_sec_…` (o `X-MoliPay-Secret`). El ambiente (Sandbox/Producción) lo define la llave. `X-MoliPay-ApiKey` es opcional y, si se manda, debe corresponder al secreto.
2. **Firmada (opcional)**: `X-MoliPay-ApiKey`, `X-MoliPay-Timestamp` (unix en segundos, tolerancia `API_TIMESTAMP_TOLERANCE_SEC`) y `X-MoliPay-Signature` = HMAC-SHA256(secret, `${ts}.${MÉTODO}.${ruta?query}.${body}`).

Tras identificar la llave, la base (`validar_acceso_api`) controla estado, ambiente, IP permitida, endpoint, permiso y cupo, y devuelve `429` con `Retry-After` si corresponde. Cuerpo máximo: 1 MB.

### Respuesta

Éxito: `{ ok: true, datos, sandbox, request_id }`. Con llaves de Sandbox (`mp_test_`) las operaciones se simulan: no tocan saldos, ledger ni Payway, y los cobros simulados disparan webhooks de Sandbox.

### Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/v1/ping` | Valida la credencial y muestra cuenta y ambiente. |
| GET | `/v1/balances` | Saldos disponible y retenido por subcuenta. |
| GET | `/v1/transactions` | Movimientos. Filtros `desde`, `hasta`, `tipo`, `limite` (1–100) y cursor `antes` (`fecha|id`). |
| GET | `/v1/transactions/:id` | Un movimiento por UUID o `id_txn`. |
| GET | `/v1/checkout/links` | Links del cliente. |
| GET | `/v1/checkout/links/:id` | Detalle con ítems y cobros. |
| POST | `/v1/checkout/links` | Crea un link: `items[]` (hasta 50), `referencia`, `notas`, `expira_en`, `pagos_parciales`, `comercio_id`. |
| DELETE | `/v1/checkout/links/:id` | Anula un link. |
| POST | `/v1/payments/execute` | Cobra un link con un token generado en el navegador. Reutiliza el flujo de `/api/payway/payments`. El link debe ser de un comercio de la cuenta. |
| POST | `/v1/transfers/outbound` | Transferencia saliente. **Exige `Idempotency-Key`** (8–64 caracteres). Cuerpo: `subcuenta_id`, `cbu_cvu` (22 dígitos), `monto` (hasta 2 decimales), `concepto?`. |
| GET | `/v1/chargebacks` | Contracargos de los comercios de la cuenta. |
| POST | `/v1/chargebacks/:id` | Envía evidencia (`evidencia`, 10–5000 caracteres). |

`/v1/transfers/outbound` deriva el `originId` de `sha256(apiKeyId:Idempotency-Key)`: repetir la misma clave devuelve la misma transferencia (`409 IDEMPOTENCY_CONFLICT` si el monto cambia). Resultados: `200`/`201` aprobada, `202` pendiente (fondos retenidos hasta conciliar), `422` rechazada.

### Webhooks salientes

Se envían por `POST` con `Content-Type: application/json` y estas cabeceras:

| Cabecera | Contenido |
|---|---|
| `X-MoliPay-Event` | Nombre del evento. |
| `X-MoliPay-Delivery` | Id de la entrega (para deduplicar). |
| `X-MoliPay-Timestamp` | Unix en segundos. |
| `X-MoliPay-Signature` | `t=<ts>,v1=<hex>`, con `hex = HMAC-SHA256(webhook_secret, "<ts>.<body>")`. |

Timeout de 5 s, sin seguir redirecciones. Reintentos a 1 min, 5 min, 15 min, 1 h y 24 h; después queda `Fallido`.
