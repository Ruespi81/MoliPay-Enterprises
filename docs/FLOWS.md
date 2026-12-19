# Flujos de negocio de molipay-back

Convención: los importes viajan en pesos con hasta dos decimales y se comparan en **centavos enteros** (`Math.round(x * 100)`). A Payway se envían en la unidad mínima (centavos). Los nombres `rpc:` son funciones SQL de la base; sus reglas internas se documentan en la base de datos del ecosistema (`docs/ecosistema/DATA_MODEL.md`).

## 1. Cobro con tarjeta (`POST /api/payway/payments`)

```mermaid
sequenceDiagram
  participant P as Pagador
  participant B as molipay-back
  participant DB as Supabase
  participant PW as Payway
  P->>B: linkCode, paymentToken, bin, siteTransactionId…
  B->>DB: resolveLink (link, total, ya cobrado, métodos)
  B->>B: método habilitado + payment_method_id
  B->>B: validateAmount (centavos, parcial acotado al saldo)
  B->>DB: claimAttempt (INSERT único en pagos_intentos_payway)
  alt id ya completado
    B-->>P: replay del resultado guardado
  else en curso
    B-->>P: 409 in_progress
  else reclamado
    B->>PW: POST /payments (amount en centavos)
    alt error de red o 5xx
      B->>PW: GET por site_transaction_id (reconciliación)
    end
    opt status pre_approved
      B->>PW: confirmación por el mismo monto
    end
    B->>DB: rpc registrar_pago_payway
    B->>DB: completeAttempt (completed / failed)
    B-->>P: approved · rejected · pending
  end
```

Reglas:

1. **El monto lo decide la base** y la lectura es *fail-closed*: si falla la consulta del detalle, de los pagos previos o de los métodos, el link se trata como no verificable y no se cobra. `total` sale de `cliente_links_pago` (o de la suma del detalle) y `yaCobrado` de los pagos aprobados. Con links no parciales se cobra exactamente el saldo restante; con parciales, el monto pedido debe ser `> 0` y `≤` saldo.
2. **El cliente se resuelve por el `legajo` del link**, nunca por el request.
3. **Idempotencia por `site_transaction_id`.** `claimAttempt` inserta el intento; la violación de unicidad (`23505`) distingue repetición (`completed` → replay), concurrencia (`in_progress` → 409) y abandono (un intento `in_progress` o `failed` con más de `IDEMPOTENCY_STALE_MS` se retoma con un `UPDATE` condicional, compare-and-swap).
4. **Un replay conserva el desenlace original.** Repetir un `site_transaction_id` ya completado responde con el resultado guardado: `200 approved`, `402 rejected` o `202 pending`; nunca presenta como aprobado un pago rechazado. Al retomar un intento abandonado se renueva su plazo (`created_at`), de modo que dos requests no puedan retomarlo a la vez.
5. **Reintentos solo ante 429 y 5xx**, hasta 3 intentos con backoff exponencial y jitter. Un 4xx es un rechazo de negocio y no se repite. Si la respuesta se perdió, se consulta a Payway por `site_transaction_id` antes de declarar fallo.
6. **`pre_approved`** se confirma con el mismo monto; si la confirmación falla se marca el intento como fallido y se informa `payment_error`/`upstream_timeout`.
7. **Si la RPC de registro falla después de cobrar**, el intento queda `failed` con `payway_payment_id` y `motivo`, y la respuesta es `202 pending_reconciliation`. El dato necesario para conciliar queda guardado.
8. **Sin sobrecobro.** La base bloquea el link durante el registro y verifica que la suma de pagos aprobados no supere su total (`LINK_SOBRECOBRADO`). Si dos cobros simultáneos compiten por el mismo link, el segundo se revierte de inmediato con `refundPayment` y responde `409 link_already_paid`.
9. Un **rechazo se registra igual** (estado `Rechazado`, sin acreditar) para dejar rastro; `registrar_pago_payway` solo contabiliza si el estado es `approved`.

Estados de Payway → resultado interno: `approved` → aprobado; `pending`, `in_review`, `requires_action`, `pending_review_manual` → pendiente; cualquier otro → rechazado (`payway-mappings`).

## 2. Devolución (`POST /api/payway/refunds`)

```mermaid
sequenceDiagram
  participant A as Backoffice
  participant B as molipay-back
  participant DB as Supabase
  participant PW as Payway
  A->>DB: rpc devolucion_solicitar (sesión del operador)
  A->>B: POST /refunds {devolucionId} + JWT
  B->>DB: auth.getUser(JWT)
  B->>DB: rpc devolucion_tomar (marca 'enviada' una sola vez)
  B->>PW: refund (total o parcial)
  B->>DB: rpc devolucion_resultado (aprobada · rechazada · incierta)
  B-->>A: estado + detalle
```

- El permiso lo valida la base: solo se envía la devolución que pidió el mismo usuario y solo una vez.
- Si Payway no responde, el resultado es `incierta`; el **polling** (`payway_polling_registrar`) la confirma consultando el pago.
- Si la respuesta de Payway llegó pero la base falla al guardar, se devuelve `500` y el polling la resuelve después.

## 3. Transferencia saliente (`POST /api/bdc/transfers`)

Principio: **reservar antes de enviar**. Los fondos pasan de disponible a retenido en la base antes de hablar con el banco, de modo que el saldo no puede quedar negativo.

```mermaid
stateDiagram-v2
  [*] --> reserved: reservar_transferencia_* (saldo, comisión, impuestos, límites, compliance)
  reserved --> posted: banco acepta → confirmar_transferencia_bdc
  reserved --> reversed: banco rechaza definitivamente o no la tiene → cancelar_transferencia_bdc
  reserved --> reserved: estado desconocido (timeout, 5xx) → se concilia después
  posted --> [*]
  reversed --> [*]
```

```mermaid
sequenceDiagram
  participant C as Portal
  participant B as molipay-back
  participant DB as Supabase
  participant BDC as BDC
  C->>DB: rpc reservar_transferencia_bdc (con la sesión del cliente)
  C->>B: POST /transfers {originId} + JWT
  B->>DB: transacción propia del cliente de la sesión, ledger_status = reserved
  B->>BDC: createTransfer (origen, destino e importe desde la reserva)
  alt rechazo definitivo (4xx salvo 408/409/425/429)
    B->>DB: cancelar_transferencia_bdc
  else error ambiguo
    B->>BDC: getTransfer(originId)
    Note over B,BDC: existe → contabiliza · no existe → cancela · no se sabe → queda reservada
  end
  B->>DB: confirmar_transferencia_bdc
```

Reglas:

- El navegador solo nombra la transferencia (`originId`); **origen, destino e importe se leen de la reserva** y se verifica que pertenezca al `legajo` de la sesión.
- Los fondos **se liberan solo si el banco definitivamente no tiene la operación**. Ante un estado desconocido permanecen retenidos.
- Si el dinero salió pero la contabilización falla, la respuesta es `posted` con `ledgerError`; el conciliador la contabiliza después.
- `reconcileReservedTransfers` revisa reservas con más de 10 minutos (hasta 100 por pasada): `exists` → confirma, `absent` → libera, `unknown` → la deja.
- `originId` alfanumérico de hasta 22 caracteres. Para programadas es `PRG` + 19 caracteres del id; para la API pública es `API` + 19 hexadecimales de `sha256(apiKeyId:Idempotency-Key)`. Ser determinístico es lo que permite reintentar sin duplicar el envío.

### 3.1 Transferencias programadas

El worker (`SCHEDULED_WORKER_MS`) lee `transferencias_programadas` en estado `programada` y ejecuta las vencidas según hora de Argentina (UTC-3). Por cada una: verifica que la subcuenta pertenezca al cliente, obtiene el CUIT del destinatario (guardado o consultado a BDC), **reserva**, **envía** y marca `ejecutada` con `UPDATE … WHERE estado = 'programada'`. Si el resultado es pendiente la fila no se marca y se reintenta con el mismo `originId`.

### 3.2 Transferencia desde la API pública (`POST /v1/transfers/outbound`)

Mismo circuito con `reservar_transferencia_servicio`. Además valida que la subcuenta sea del cliente de la llave y consulta el titular del destino en BDC (`INVALID_DESTINATION` si no tiene). Si la reserva ya existía (`ya_registrada`), `sendReservedTransfer` consulta primero al banco para no enviarla dos veces.

## 4. PAY-IN: dinero entrante (`POST /api/webhooks/bdc`)

```mermaid
sequenceDiagram
  participant BDC as BDC
  participant B as molipay-back
  participant DB as Supabase
  BDC->>B: notificación + x-secret-phrase
  B->>B: validar frase (tiempo constante)
  B->>B: normalizarNotificacion (idCoelsa, cbuDestino, importe > 0)
  B->>DB: rpc registrar_deposito_entrante
  Note over DB: una transacción: operación en transactions + asientos del ledger + saldo
  DB-->>B: acreditado · ya_registrado · sin_subcuenta · sin_cliente
  B-->>BDC: 200 (500 solo ante error de base para que reintente)
```

- `idCoelsa` es la clave de idempotencia: el banco puede reintentar sin duplicar el crédito.
- Los importes se interpretan de forma estricta (`parseImporte`): aceptan `126433.46`, `126.433,46`, `126,433.46` y números, siempre con hasta dos decimales. Un único separador seguido de tres dígitos es de miles (`1,234` = 1234), y todo valor ambiguo o con más de dos decimales se rechaza con `422` para que nunca se acredite un monto distinto del enviado por el banco. Las fechas `dd-mm-aaaa hh:mm:ss` se interpretan como hora de Argentina (`-03:00`).
- Una notificación que no se puede atribuir (CBU desconocido, subcuenta sin cliente) responde 200 y queda registrada en el log, para no generar reintentos infinitos.

## 5. Webhooks salientes a comercios

```mermaid
sequenceDiagram
  participant T as Triggers en la base
  participant Q as webhook_logs
  participant W as webhook-dispatcher
  participant M as Comercio
  T->>Q: encolan eventos (cobro, lote, contracargo, depósito)
  W->>Q: rpc webhook_tomar (lease)
  W->>W: motivoUrlNoPermitida(url) + descifrar secreto
  W->>M: POST firmado (5 s, sin redirecciones)
  W->>Q: rpc webhook_resultado (agenda reintento 1m·5m·15m·1h·24h)
```

El estado de cada entrega y su siguiente intento los lleva la base; el servicio solo envía y reporta.

## 6. Asignación de CVU (`/api/bdc/assign-cvu`)

```mermaid
sequenceDiagram
  participant A as Backoffice
  participant B as molipay-back
  participant DB as Supabase
  participant BDC as BDC
  A->>B: POST /check-alias {alias} + JWT
  B->>DB: has_permission('customers.cvu.manage') con el JWT del operador
  B->>BDC: consulta del alias
  B-->>A: disponible o no
  A->>B: POST /assign-cvu {cuit, alias, titular, idempotencyKey…}
  B->>BDC: crea la sub-cuenta (originId = CVU + hash de legajo e idempotencyKey)
  BDC-->>B: CVU emitido
  B-->>A: {cvu, alias, originId}
```

El permiso se evalúa en la base **como el operador** (`supabaseAsUser`), de modo que el RBAC sigue en un único lugar. El `originId` determinístico hace idempotente el alta.

## 7. Alta de llaves y autenticación de la API pública

1. El portal pide `POST /api/developers/keys` con su sesión; la base valida que el cliente tenga el acceso aprobado.
2. El backend genera `mp_test_`/`mp_live_` + 32 caracteres y `mp_sec_` + 48 (aleatoriedad criptográfica), guarda el secreto **cifrado con AES-256-GCM** y su **SHA-256** para localizarlo, y devuelve el secreto una sola vez.
3. En cada request `/v1`, `apiAuth` identifica la llave (por hash del secreto o por firma), y `validar_acceso_api` aplica estado, ambiente, IP, endpoint, permiso y cupo. Cada request autenticado se registra con `api_registrar_log`.
4. Las credenciales inválidas generan un evento `api_key.auth_failed` (uno por IP y motivo por minuto).
