# 🧭 Guía del código de MoliPay-Enterprises

Un recorrido para leer, ejecutar y extender el portal con confianza.

## 1. Por dónde empezar

| Orden | Archivo | Qué vas a aprender |
|---|---|---|
| 1️⃣ | `src/routes/app.tsx` | El layout del portal: sesión, 2FA y navegación. |
| 2️⃣ | `src/infrastructure/supabase/client.ts` y `rpc.ts` | Cómo se habla con Supabase. |
| 3️⃣ | `src/features/transfers/` | Un *feature* completo: datos, hooks, reglas y UI. |
| 4️⃣ | `src/features/payment-links/payment-processor.ts` | Cómo el checkout cobra con tarjeta. |
| 5️⃣ | `src/shared/lib/money.ts` | Cómo se manejan los importes. |
| 6️⃣ | `src/app/query-client.ts` y `session-cache.ts` | Estrategia de caché por usuario. |

## 2. Anatomía de un feature

```text
features/transfers/
├── transfer-store.ts          🔌 acceso a datos (Supabase y RPC)
├── transfers.supabase.ts      🔌 consultas y mapeos de datos
├── transfers.hooks.ts         🔄 hooks de TanStack Query
├── transfer-orchestrator.ts   🎼 flujos de varios pasos
├── transfers.rules.ts         🧠 reglas puras: validar, calcular, decidir
├── bdc/                       🏦 cliente del banco (vía molipay-back)
└── components/                🖼️ páginas y view-models (use-*-page.tsx)
```

La regla de oro: **los componentes no hablan con Supabase**; piden datos a un hook, y el hook usa el archivo `*.supabase.ts`. Las reglas puras no importan React, por eso se prueban con Vitest en milisegundos.

## 3. Ideas clave

### 🔌 3.1 Una sola puerta a Supabase
`infrastructure/supabase/client.ts` crea el cliente con la anon key; la sesión del usuario aporta el JWT y **RLS decide qué filas se ven**. Las operaciones atómicas pasan por RPC (`reservar_transferencia_bdc`, `crear_lote`, `team_*`…).

### 🧮 3.2 Dinero en centavos
`shared/lib/money.ts` convierte entre texto de formulario, centavos enteros y cadenas decimales para las APIs:

```ts
const monto = parseMoneyInput("1.234,56"); // → { cents: 123456 } (o null si no es válido)
toDecimalString(monto!);                   // → "1234.56"
```

Todas las sumas y comparaciones se hacen sobre enteros; la base decide el importe final.

### 🔄 3.3 Caché por usuario
Las claves de consulta incluyen al usuario (`privateScope(userId)`) y `queryClient.clear()` se ejecuta al cerrar sesión o cambiar de cuenta: dos sesiones nunca comparten datos en pantalla.

### 💳 3.4 Cobro con un id por intento
`PaywayProcessor` (exportado como `paymentProcessor`) genera un `siteTransactionId` **antes** de tokenizar y lo conserva si hay un corte de red. Si el usuario reintenta, el backend reconoce el mismo intento y devuelve el resultado en lugar de cobrar otra vez.

### 🏦 3.5 Transferencias: reservar, enviar, confirmar
`use-transfers-page.tsx` ejecuta: validar destinatario → cotizar → OTP → **reservar** (`reservar_transferencia_bdc`) → pedir a `molipay-back` que **envíe** (`POST /api/bdc/transfers`). El navegador solo nombra la transferencia; el backend lee origen, destino e importe de la reserva.

## 4. Recetas

### ➕ Agregar una pantalla
1. Crea el archivo en `src/routes/app.<nombre>.tsx`.
2. Crea (o reutiliza) un feature con `*.supabase.ts`, `*.queries.ts` y `components/`.
3. Si la pantalla mueve dinero, el cálculo va en la base o en `molipay-back`, no en el componente.
4. Agrega pruebas de las reglas puras en `*.rules.test.ts`.

### 🔗 Llamar a molipay-back
Usa `postToBackend` (`infrastructure/http/backend-client.ts`): agrega el `Authorization: Bearer` de la sesión y traduce errores a mensajes en español.

### ⚙️ Agregar una variable de entorno
Solo las `VITE_*` llegan al navegador. Léela una vez en un módulo de `infrastructure/` o `app/` y documéntala en `docs/DEVELOPMENT.md`.

### 🧪 Probar
`bun run test` ejecuta Vitest en entorno `node`. Las reglas puras y los *mappers* de datos son los mejores candidatos: no necesitan red ni DOM.

## 5. Convenciones

- Importaciones directas (sin *barrels*) y límites entre capas verificados por ESLint.
- Mensajes al usuario en español, errores tipados con `AppError`.
- Las páginas de `routes/` son delgadas: componen un feature.
- `routeTree.gen.ts` lo genera TanStack Router; no se edita a mano.
