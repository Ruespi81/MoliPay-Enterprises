# Flujos de negocio de MoliPay-Enterprises

Los flujos se describen desde el portal. Las reglas de dinero (comisiones, impuestos, asientos, saldos) las aplica la base de datos; ver `../../docs/ecosistema/DATA_MODEL.md` y `../../molipay-back/docs/FLOWS.md`.

## 1. Checkout público de un link de pago (`/p/$code`)

```mermaid
sequenceDiagram
  participant P as Pagador
  participant W as Checkout (navegador)
  participant DB as Supabase
  participant B as molipay-back
  participant SDK as SDK de Payway
  P->>W: abre /p/<código>
  W->>DB: rpc obtener_link_pago(código), incrementar_vistas_link
  W->>B: GET /api/payway/config
  B-->>W: apiKey pública, siteId, URL del SDK
  P->>W: datos de tarjeta + método
  W->>SDK: tokeniza (el PAN no pasa por MoliPay)
  SDK-->>W: token + BIN
  W->>B: POST /api/payway/payments {linkCode, token, bin, método, siteTransactionId…}
  B-->>W: approved · rejected · pending
  W-->>P: comprobante o mensaje
```

Reglas del cliente:

- El **monto lo decide el servidor**: el checkout puede enviar un `amount`, pero el backend solo lo considera si el link admite pagos parciales y lo acota al saldo pendiente.
- El `siteTransactionId` se genera **antes de tokenizar** y se conserva entre reintentos del mismo intento, de modo que un doble clic o un reintento de red no cobre dos veces.
- El botón "Simular pago" solo aparece en desarrollo o con `VITE_PAYWAY_SIMULATE=true`, y el backend solo lo acepta fuera de producción o con `PAYWAY_SIMULATE_ENABLED=true`.

## 2. Transferencia saliente

```mermaid
sequenceDiagram
  participant U as Usuario
  participant W as Portal
  participant EF as Edge Function OTP
  participant DB as Supabase
  participant B as molipay-back
  participant BDC as Banco
  U->>W: destinatario, monto, concepto
  W->>B: GET /api/bdc/accounts/info/:alias|cbu (validar titular)
  W->>DB: rpc cotizar_transferencia (comisión e impuestos)
  U->>W: confirma
  W->>EF: enviar-otp-transferencia / verificar-otp-transferencia
  W->>DB: rpc reservar_transferencia_bdc (saldo → retenido)
  W->>B: POST /api/bdc/transfers {originId}
  B->>BDC: transferencia (datos tomados de la reserva)
  B->>DB: confirmar (posted) o cancelar (libera fondos)
  B-->>W: posted · pending · rechazada
```

- Se **reserva antes de enviar**: si el saldo no alcanza (monto + comisión + IVA + impuestos) falla en la reserva y el banco nunca recibe el pedido.
- El navegador solo identifica la transferencia por su `originId`; origen, destino e importe se leen de la reserva en el backend.
- Un resultado `pending` significa que el banco no confirmó: los fondos quedan retenidos y la conciliación del backend los resuelve. La pantalla informa el TXID para consultar con soporte.
- Si el banco no está habilitado en el entorno (`canTransferBdc()` falso), el portal usa el camino alternativo `executeTransfer`: valida el destinatario y registra el retiro con `registrar_transferencia_externa`, sin enviar al banco.
- **Programadas**: se guardan en `transferencias_programadas` y las ejecuta el worker de `molipay-back` en el horario de Argentina. **Plantillas** y **destinatarios frecuentes** son datos del cliente con RLS.

## 3. Cobros masivos (`/app/cobros`)

Un lote agrupa registros de cobranza (por ejemplo, expensas desde un Excel). El portal crea el lote y sus registros con RPC (`crear_lote`, `agregar_registros_lote`) y cambia su estado con `actualizar_estado_lote`; `eliminar_lote` lo borra. `lotes` y `lote_registros` están protegidos por RLS según el legajo de la sesión.

## 4. Alta y verificación de clientes

```mermaid
flowchart LR
  A[/registro/] -->|registrar-cliente| B[correo de verificación]
  B -->|/verificar-correo → verificar-correo| C[correo verificado]
  C --> D[/onboarding/datos-personales/]
  D --> E[/onboarding/datos-empresa/]
  E --> F[/onboarding/integrantes/]
  F --> G[/onboarding/kyc/ · subir-documento/]
  G --> H[/onboarding/en-proceso/]
  H -->|revisión en molipay-admin| I[cliente habilitado]
```

El destino tras iniciar sesión depende de `clientes.estado` (`postLoginDestination`): quien no terminó el alta vuelve al paso correspondiente. La revisión y aprobación las hace el backoffice.

## 5. Equipo y seguridad de la cuenta

- **Invitación**: el titular invita con `equipo-invitar`; la persona acepta en `/equipo/aceptar` con un token de un solo uso (se almacena su SHA-256) y define una contraseña de al menos 12 caracteres.
- **Roles**: `my_team_role` informa el rol del usuario; `OwnerOnly` oculta las pantallas de dinero a quienes no son titulares, y la base aplica el control real (`team_update_role`, `team_revoke`).
- **Sesiones y eventos**: `my_sessions`, `my_session_revoke` y `my_security_events` alimentan la pantalla de seguridad.
- **2FA**: el layout `/app` espera el estado de MFA y presenta el desafío antes de mostrar contenido; ante un error falla cerrado.

## 6. API para desarrolladores (`/app/api`, `/app/api-config`, `/app/api-docs`)

1. El titular pide una llave por ambiente (Homologación o Producción) a `POST /api/developers/keys`. El secreto se muestra **una sola vez**.
2. Configura la URL de webhook y los eventos (`POST /api/developers/webhooks`); el secreto del webhook también se muestra una vez, y se puede rotar.
3. `POST /api/developers/webhooks/test` envía un evento de prueba y devuelve el resultado de la entrega.
4. La documentación embebida usa `MOLIPAY_SECRET` como marcador y toma la URL base del entorno.
