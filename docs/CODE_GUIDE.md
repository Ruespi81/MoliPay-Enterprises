# 🧭 Guía del código de molipay-back

Un recorrido pensado para que, en menos de una hora, puedas leer, ejecutar y extender el servicio con confianza.

## 1. Por dónde empezar

| Orden | Archivo | Qué vas a aprender |
|---|---|---|
| 1️⃣ | `src/molipay-app.ts` | Cómo se arma la app: el orden de los middlewares, qué rutas se montan y qué procesos arrancan. |
| 2️⃣ | `src/env.ts` | Qué variables existen, cuáles son obligatorias y cómo se validan. |
| 3️⃣ | `src/routes/payway.ts` | El flujo principal de cobro, paso a paso (está numerado y comentado). |
| 4️⃣ | `src/middleware/idempotency.ts` | Cómo se garantiza que un cobro nunca se duplique. |
| 5️⃣ | `src/lib/bdc-transfer-exec.ts` | Cómo se envía una transferencia y se concilia sin perder fondos. |
| 6️⃣ | `src/routes/v1.ts` + `src/middleware/api-auth.ts` | La API pública y su autenticación. |

## 2. Cómo viaja un request

```text
request ─► secureHeaders ─► requestId ─► cors (/api/*) ─► [rate limit] ─► ruta ─► lib/* ─► Supabase / Payway / BDC
                                                                           │
                                                          Zod valida la entrada, la ruta orquesta
```

- **`secureHeaders`** envuelve todo: ninguna respuesta, ni siquiera un error, sale sin cabeceras de seguridad.
- **`requestId`** genera (o acepta) un identificador que aparece en logs y respuestas: es el hilo para seguir un caso de punta a punta.
- **Las rutas** solo orquestan: validan con Zod, autentican y delegan. La lógica reutilizable vive en `src/lib`.

## 3. Cuatro ideas que explican el diseño

### 🔁 3.1 Idempotencia: "el mismo pedido, el mismo resultado"
Cada operación con efecto económico tiene una clave estable. En cobros es el `site_transaction_id`:

```ts
// src/middleware/idempotency.ts
const claim = await claimAttempt(body.siteTransactionId, link.linkId);
if (!claim.claimed) { /* replay del resultado, o "en curso" */ }
```

`claimAttempt` inserta una fila con índice único: de dos requests simultáneos, uno gana y el otro recibe el resultado. Si un intento queda abandonado, se retoma con un `UPDATE` condicional que renueva su plazo.

### 🔒 3.2 Reservar antes de enviar
Para transferencias, los fondos pasan de *disponible* a *retenido* **antes** de llamar al banco (`reservar_transferencia_*`). Después:

- el banco acepta → `confirmar_transferencia_bdc` (contabiliza);
- el banco rechaza o no la tiene → `cancelar_transferencia_bdc` (libera);
- no se sabe → los fondos quedan retenidos y el conciliador lo resuelve.

Está en `sendReservedTransfer` y `reconcileReservedTransfers`.

### 🧮 3.3 La base es la autoridad del dinero
El backend no calcula comisiones ni saldos: invoca funciones SQL (`registrar_pago_payway`, `registrar_deposito_entrante`…) que registran la operación, los asientos y el saldo en **una sola transacción**. Por eso el código del servicio es corto y fácil de auditar.

### 🔑 3.4 Un solo lugar para los permisos
Cuando una acción del backoffice necesita autorización, el backend consulta a la base **como el usuario** (`supabaseAsUser(token)` + `has_permission`). El RBAC vive en un único sitio.

## 4. Mapa de `src/lib`

| Módulo | Úsalo cuando… |
|---|---|
| `link-resolver.ts` | necesites el link, su total, lo ya cobrado y los métodos habilitados |
| `payway-client.ts` | haya que crear, confirmar, consultar o devolver un pago |
| `payway-mappings.ts` | traduzcas un estado de Payway a un resultado interno |
| `bdc-client.ts` | hables con el banco (token, firma, cuentas, transferencias, sub-cuentas) |
| `bdc-transfer-exec.ts` | envíes una transferencia ya reservada |
| `programadas.ts` | toques el worker de transferencias programadas |
| `webhook-bdc.ts` | normalices una notificación de dinero entrante (`parseImporte`, `parseFechaBdc`) |
| `pay-in.ts` | acredites dinero entrante |
| `webhook-dispatcher.ts` | envíes webhooks a comercios |
| `url-segura.ts` | valides una URL externa (anti-SSRF) |
| `api-crypto.ts` | generes llaves, cifres secretos o compares firmas |

## 5. Recetas

### ➕ Agregar un endpoint
1. Define el esquema Zod de la entrada.
2. Elige la autenticación: JWT (`sessionUser`), secreto de cron (`secretosIguales`) o llave de API (`/v1`).
3. Escribe la ruta en `src/routes/…` y delega la lógica en `src/lib/…`.
4. Documenta el contrato en `docs/API.md` y agrega pruebas en `test/`.

### ⚙️ Agregar una variable de entorno
1. Declárala en el esquema de `src/env.ts` (con su valor por defecto si no es secreta).
2. Úsala desde `env`, nunca desde `process.env`.
3. Agrégala a la tabla de `docs/DEVELOPMENT.md`.

### 🧪 Probar sin servicios externos
Importa `test/helpers/fake-db.ts` antes que los módulos de `src/`: ofrece una base, un banco y una pasarela simulados (`db`, `bank`, `payway`) y permite ejecutar las rutas reales de punta a punta en milisegundos y sin red. Guía completa en [TESTING](TESTING.md).

### 🐞 Seguir un caso en producción
Toma el `requestId` de la respuesta y búscalo en los logs: cada línea relevante (`[payway]`, `[bdc]`, `[cvu]`) lo incluye. Para cobros, la respuesta trae además `paywayPaymentId` y `siteTransactionId`, los dos datos que permiten cruzar con Payway.

## 6. Convenciones

- Importes siempre en **pesos con dos decimales** hacia afuera y **centavos enteros** para comparar.
- Los errores al cliente son genéricos; el detalle va a logs con el `requestId`.
- Nada de `Bun.*` en `src/`: producción corre en Node.js. Bun solo se usa en `scripts/` y en los tests.
- Tras cambiar código, `bun run build` actualiza `build/app.mjs`, que es lo que ejecuta Vercel.
