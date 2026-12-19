# Arquitectura de MoliPay-Enterprises

## 1. Rol

Aplicación web para dos audiencias: **empresas clientes de MoliPay** (portal autenticado bajo `/app`) y **pagadores anónimos** (checkout público bajo `/p/$code`). No tiene backend propio: habla con tres destinos.

```mermaid
flowchart LR
  subgraph Navegador
    UI[Rutas y componentes]
    F[Features\nqueries · supabase · rules]
    I[Infraestructura\nclient · rpc · backend-client]
  end
  SB[(Supabase\nAuth · Postgres · Storage)]
  EF[Edge Functions\nsupabase/functions]
  BK[molipay-back\nPayway · BDC · API pública]
  UI --> F --> I
  I -->|anon key + JWT · RLS| SB
  I -->|invoke| EF
  I -->|Bearer JWT| BK
  EF --> SB
  BK -->|service_role| SB
```

Criterio de reparto:

| Destino | Se usa para |
|---|---|
| Supabase directo (RLS) | Lecturas de datos del propio cliente y operaciones de bajo riesgo sobre sus datos (links, destinatarios, plantillas, borradores). |
| RPC `SECURITY DEFINER` | Operaciones que deben ser atómicas o validar reglas en la base (cotizar, reservar transferencia, lotes, equipo, sesiones). |
| Edge Functions | Acciones que requieren `service_role` o enviar correo: alta de clientes, OTP, invitaciones, documentos. |
| `molipay-back` | Cobros con tarjeta, envío de transferencias al banco, llaves y webhooks de la API pública. |

## 2. Estructura

```
src/
├── app/                 Shell del portal, providers, query client, caché de sesión, modo demo
├── routes/              Rutas por archivo (TanStack Router); `routeTree.gen.ts` se genera
├── features/            Módulos de negocio (un directorio por dominio, ver §3)
├── infrastructure/      Adaptadores a Supabase, backend HTTP, auth y storage
├── shared/              Utilidades sin dominio: dinero, errores, formato, UI, formularios, validación
├── router.tsx · server.ts · start.ts
supabase/
├── functions/           Edge Functions (Deno)
└── migrations/          20 migraciones del lado de Enterprises
docs/architecture/       Decisiones de diseño y reglas de lint
```

### Convención de cada feature

| Archivo | Responsabilidad |
|---|---|
| `*.supabase.ts` | Acceso a datos (tablas, RPC, backend). Único lugar con llamadas externas. |
| `*.queries.ts` / `*.hooks.ts` | Hooks de TanStack Query sobre el acceso a datos. |
| `*.rules.ts` | Reglas puras (validaciones, cálculos, decisiones), fáciles de probar. |
| `components/` | UI y *view-models* (`use-*-page.tsx`). |

Esta separación mantiene la lógica de negocio testeable sin renderizar y concentra los puntos de contacto con el exterior. Los límites entre capas se hacen cumplir con ESLint (`docs/architecture/eslint-rules.md`).

## 3. Módulos de dominio (`src/features`)

| Feature | Responsabilidad |
|---|---|
| `auth`, `session`, `onboarding` | Login, registro, recuperación, sesión, estado del cliente y alta KYC. |
| `account`, `accounts` | Perfil y subcuentas (CVU/CBU, saldos). |
| `transfers` | Transferencias, destinatarios, plantillas, programadas y cliente de BDC (`transfers/bdc`). |
| `payment-links` | Links de pago, productos, checkout público e integración con Payway. |
| `collections` | Lotes de cobranza masiva. |
| `settlements` | Liquidaciones y acreditaciones. |
| `history`, `dashboard` | Historial de movimientos y resumen. |
| `developers` | Llaves de API, webhooks y documentación de la API pública. |
| `security` | Sesiones, 2FA y equipo (invitaciones y roles). |
| `services`, `legal`, `landing` | Servicios, páginas legales y sitio público. |
| `dev-hub` | Herramientas solo para desarrollo (`/dev` responde 404 fuera de `DEV`). |

## 4. Rutas

| Área | Rutas |
|---|---|
| Públicas | `/`, `/login`, `/recuperar`, `/reset-password`, `/verificar-correo`, `/registro/*`, `/equipo/aceptar`, `/legales/*` |
| Checkout | `/p/$code` |
| Onboarding | `/onboarding/{datos-personales,datos-empresa,integrantes,kyc,en-proceso}` |
| Portal (`/app`) | índice (dashboard), `historial`, `transferencias`, `subcuentas`, `destinatarios`, `servicios`, `liquidaciones`, `cuenta`, `seguridad`, `api-config`, `api`, `api-docs`, `cobros/*`, `link-pago/*`, `ecommerce/*` |

`routes/app.tsx` es el layout del portal: redirige a `/login` sin sesión, bloquea con una pantalla de carga mientras resuelve el 2FA y muestra el desafío si corresponde.

## 5. Acceso a datos

- **Cliente Supabase único** (`infrastructure/supabase/client.ts`) con la anon key; la sesión del usuario aporta el JWT. `requireSupabase()` falla con un error claro si falta configuración.
- **Identidad de negocio**: el *legajo* del cliente se resuelve en la base (`legajo_de_sesion()`); las políticas RLS filtran por él. El frontend no envía un legajo como autoridad.
- **TanStack Query**: claves con prefijo por usuario (`privateScope(userId)`) para que dos sesiones no compartan caché; `queryClient.clear()` al cerrar sesión o cambiar de usuario. Frescura por niveles (15 s, 60 s y 10 min) y reintento solo para errores `network` y `unknown`; las mutaciones nunca se reintentan.
- **Errores**: `AppError` con tipo (`permission`, `not_found`, `validation`, `conflict`, `contract`, `network`, `unknown`). Un 5xx del backend se reemplaza por un mensaje genérico en español.
- **Dinero**: `shared/lib/money.ts` trabaja en centavos enteros (`Number.isSafeInteger`), con redondeo *half-up* y conversión a cadena decimal para las APIs. La base es la autoridad del importe final.
- **Backend HTTP**: `postToBackend` agrega `Authorization: Bearer <access_token>`. La URL sale de `VITE_PAYMENTS_API_URL`; el cliente de BDC usa `VITE_BDC_BACKEND_URL` y, si falta, el mismo host con `/api/bdc`.

## 6. Comunicación con molipay-back

| Origen | Endpoint | Auth |
|---|---|---|
| Checkout | `GET /api/payway/config`, `POST /api/payway/payments` | Pública |
| Transferencias | `GET /api/bdc/healthcheck`, `GET /api/bdc/accounts/info/:address`, `POST /api/bdc/transfers`, `GET /api/bdc/transfers/:originId` | Sesión (salvo `healthcheck`) |
| Desarrolladores | `POST /api/developers/keys`, `/webhooks`, `/webhooks/test` | Sesión |
| Documentación | URL base de `/v1` para los ejemplos | — |

Contrato completo: `molipay-back/docs/API.md`.

## 7. Edge Functions (`supabase/functions`)

| Función | Auth | Responsabilidad |
|---|---|---|
| `registrar-cliente` | Sin JWT | Crea el usuario de auth y el cliente, y envía el correo de verificación. |
| `verificar-correo` | Sin JWT | Consume el token de verificación. |
| `reenviar-verificacion` | Sin JWT | Reenvía el correo de verificación. |
| `crear-cliente` | JWT | Crea el cliente; el correo del JWT debe coincidir con el del cuerpo. |
| `enviar-otp-transferencia`, `verificar-otp-transferencia` | JWT | Emite y verifica el código de un solo uso para transferir. |
| `equipo-invitar` | JWT | Invita a un integrante al equipo. |
| `equipo-aceptar` | Sin JWT | Acepta la invitación con un token (se guarda su SHA-256) y define contraseña (mínimo 12 caracteres). |
| `subir-documento`, `doc-url` | JWT | Subida de documentos KYC y URLs firmadas. |

## 8. Decisiones de diseño

| Decisión | Motivo |
|---|---|
| Lógica de dinero en la base y en `molipay-back` | El navegador no es confiable; un importe o un saldo calculados allí no pueden ser autoridad. |
| Features con capas separadas y reglas puras | Permite probar la lógica sin UI y detectar violaciones de límites con lint. |
| Caché por usuario | Evita mostrar datos de una sesión anterior tras cambiar de cuenta. |
| Importes en centavos enteros | Elimina errores de coma flotante en cálculos y comparaciones. |
| SSR con TanStack Start | Páginas públicas (landing, checkout) renderizadas en servidor. |
