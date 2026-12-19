# 🛰️ Guía de operación de molipay-back

Todo lo necesario para poner en marcha, observar y resolver casos del servicio.

## 1. 🚦 Puesta en marcha en un entorno nuevo

| Paso | Qué hacer | Cómo comprobarlo |
|---|---|---|
| 1️⃣ | Definir las variables obligatorias y los secretos (ver [DEVELOPMENT](DEVELOPMENT.md)) | El servidor arranca; si falta una, el error la nombra |
| 2️⃣ | `NODE_ENV=production` | Aparecen cabeceras HSTS y los errores no traen detalle |
| 3️⃣ | Revisar los avisos `[config]` del arranque | Cada aviso nombra la variable a revisar |
| 4️⃣ | Registrar el webhook de dinero entrante en BDC (`POST /api/bdc/webhooks`) | `GET /api/bdc/webhooks` lo lista |
| 5️⃣ | Recorrer el circuito en homologación: cobro, devolución, transferencia, dinero entrante, CVU | Ver §4 |

Avisos `[config]` que puede emitir el arranque en producción: `CORS_ALLOW_ANY`, `CRON_SECRET`, `WEBHOOK_SECRET_PHRASE`, `API_SECRETS_KEY`, `BDC_MODE`, `PAYWAY_BASE_URL` y `PAYWAY_SIMULATE_ENABLED`.

## 2. 🔎 Cómo seguir un caso

1. Toma el **`requestId`** de la respuesta (cabecera `X-Request-Id`).
2. Búscalo en los logs: las líneas `[payway]`, `[bdc]`, `[cvu]` y `[webhook]` lo incluyen.
3. Para cobros, la respuesta trae además `paywayPaymentId` y `siteTransactionId`: son los datos que se cruzan con el panel de Payway y con `pagos_intentos_payway`.

## 3. 🧭 Estados que conviene vigilar

| Señal | Qué significa | Qué hacer |
|---|---|---|
| Respuesta `202 pending_reconciliation` / intento `failed` con `payway_payment_id` | Payway cobró y el registro en la base no se completó | Reintentar el registro con los datos del intento, o devolver el pago desde el backoffice |
| `[payway] sobrecobro evitado … devolucion approved` | Dos cobros compitieron por un link; el sobrante se devolvió | Informativo. Con `devolucion uncertain` o `rejected`, devolver ese `payway_payment_id` desde el backoffice |
| Transferencia en `ledger_status = reserved` | Fondos retenidos a la espera de confirmación del banco | El conciliador la resuelve (`POST /api/bdc/reconcile` o el worker); revisar las que superen los 10 minutos |
| `[bdc] … enviada pero sin contabilizar` | El banco aceptó y la contabilidad no se completó | Nunca se liberan los fondos; el conciliador la contabiliza |
| `[webhook] deposito … CBU destino no reconocido` | Llegó dinero a un CBU que no está en `subaccounts` | Revisar el CBU y acreditar manualmente si corresponde |
| Entregas de webhook `Fallido` | El comercio no respondió tras los reintentos | Avisar al comercio; las entregas están en `webhook_logs` |
| `[config]` en el arranque | Configuración a revisar | Ver §1 |

## 4. ✅ Circuito de verificación en homologación

| # | Prueba | Resultado esperado |
|---|---|---|
| 1 | Pagar un link con tarjeta de prueba | `200 approved`, venta y lote `Programado` en la base |
| 2 | Repetir el mismo `siteTransactionId` | Mismo resultado con `replayed: true`, sin segundo cobro |
| 3 | Pagar con una tarjeta rechazada y repetir el intento | `402` las dos veces |
| 4 | Dos pagos simultáneos al mismo link | Uno aprobado; el otro `409 link_already_paid` con devolución |
| 5 | Transferencia a un CBU válido | `posted` y saldo descontado |
| 6 | Transferencia con el banco caído | `pending` con fondos retenidos; luego conciliada |
| 7 | Aviso de dinero entrante (`/api/bdc/webhooks/preview`) repetido | Acreditación única |
| 8 | Alta de CVU desde el backoffice | CVU real y misma cuenta al reintentar con la misma clave |
| 9 | `/v1` con llave de Sandbox y de Producción | Respuestas simuladas / reales según el ambiente |

## 5. 🔐 Rutinas recomendadas

- Rotar `CRON_SECRET`, `WEBHOOK_SECRET_PHRASE` y las credenciales de BDC con la misma disciplina que cualquier credencial.
- Revisar periódicamente intentos `in_progress` antiguos y transferencias `reserved`.
- Tras cada cambio de código: `bun test`, `bun run typecheck` y `bun run build` (el bundle `build/app.mjs` es lo que ejecuta Vercel).
