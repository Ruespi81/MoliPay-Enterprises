# Arquitectura frontend

Rige para **molipay-admin** y **MoliPay-Enterprises**. Este documento define hacia
dónde va el código. La migración es por fases (ver el final); el código viejo sigue
funcionando mientras tanto.

## Principios

1. **Dependencias en un solo sentido.** Un módulo de nivel bajo nunca conoce a uno de nivel más alto.
2. **Imports explícitos.** Sin barrels (`index.ts`) ni reexports: se importa el archivo real.
3. **Alta cohesión.** Todo lo de una funcionalidad vive en su feature.
4. **`shared` chico.** Solo lo genérico, y recién cuando **dos o más** features lo necesitan
   por una responsabilidad común real. Código parecido no es lo mismo que el mismo concepto.
5. **Proveedores aislados.** Supabase solo aparece en `infrastructure/`, `*.supabase.ts` y `app/dependencies.ts`.
6. **Una fuente de verdad.** TanStack Query para datos remotos; Zustand solo para estado de interfaz (wizards).
7. **Seguridad en el servidor.** RLS, RPC y Edge Functions autorizan; los permisos en la UI solo muestran u ocultan.
8. **Dinero preciso.** Sin floats en cálculos monetarios (centavos enteros, ver más abajo).
9. **Tests de comportamiento.** Reglas financieras, mappers, caché, permisos y flujos críticos.
10. **Abstracciones justificadas.** Cada capa, contrato o componente compartido resuelve un problema concreto.

## Capas

```
routes/            URLs (convención de TanStack Router, no se renombran). Componen páginas.
   ↓
features/<x>/      funcionalidad y reglas de negocio
   ↓
infrastructure/    Supabase, HTTP, storage
   ↓
proveedores externos

shared/            lo usan todas las capas de arriba; no importa a nadie de arriba
app/               raíz de composición (dependencies.ts) y configuración (query-client.ts)
```

| Desde | Puede importar | Nunca importa |
|---|---|---|
| `routes/` | páginas, hooks y tipos de features; `shared` | `infrastructure`, `*.supabase.ts`, `*.repository.ts` |
| `features/x` | sus archivos (imports relativos); `*.hooks.ts` y `*.types.ts` de otras features (y la superficie pública de `rbac`); `shared`; `infrastructure` solo desde `*.supabase.ts`; `app/dependencies` desde `*.hooks.ts`; su propio `*.supabase.ts` desde `*.queries.ts` si no tiene contrato | páginas, componentes e internos de otra feature |
| `infrastructure/` | `shared`, SDKs | features, rutas, app |
| `shared/` | `shared`, librerías | features, infrastructure, app, código legacy |

Las carpetas `lib/`, `hooks/`, `components/`, `contexts/` y `data/` son **legacy**: se vacían a
medida que cada dominio pasa a `features/`.

## Estructura

```
src/
├── routes/                 delgadas: validan search params y renderizan la página de la feature
├── app/                    query-client.ts · dependencies.ts
├── features/
│   ├── customers/          grande → subcarpetas
│   │   ├── model/          customer.types.ts · customer.schema.ts · customer.rules.ts (+ .test.ts)
│   │   ├── api/            customers.repository.ts · customers.supabase.ts · customers.queries.ts · customers.hooks.ts
│   │   └── components/     customers-page.tsx · customer-detail/…
│   └── activity/           chica → plana, mismos sufijos
├── infrastructure/
│   ├── supabase/           client · database.types.ts (generado) · rpc · edge-functions · realtime · query-helpers
│   ├── auth/  file-storage/  browser-storage/  http/  errors/
└── shared/
    ├── ui/                 componentes repetidos de verdad (StatusMessage, …)
    ├── forms/              useZodForm + campos chicos (sin "UniversalForm")
    ├── validation/         solo universales (email, cuit, cvu, alias, password, dateRange, decimalString)
    └── lib/                format · download · text · money · errors …
```

- Una feature empieza **plana** y se divide en subcarpetas cuando crece. No se crean carpetas vacías.
- Lo de un dominio queda en su feature aunque use `shared` (`calculateTransferFee` va en `transfer.rules.ts`).
- Los tests van al lado del archivo que prueban.
- ~600 líneas es una **señal para revisar**, no un límite: se divide cuando hay responsabilidades distintas.

## Datos

- **Repository solo cuando suma**: varias operaciones, reglas, aislamiento de proveedor o tests propios
  (customers, accounts, transfers, settlements). Una feature chica con una consulta no crea contrato.
  El contrato expresa casos reales (p. ej. `subscribe(filters: { legajo?: string }, onChange)` solo si usa realtime).
- **Mappers que validan**: la base sigue en español; el código usa tipos en inglés. Valores desconocidos →
  `parseEnum` lanza un error `contract` (nunca `as`, nunca arrays vacíos ante un fallo).
- RPC y Edge Functions solo dentro de `*.supabase.ts`; molipay-back solo por `infrastructure/http`.
- Datos autenticados se piden **en el cliente** porque hoy la sesión vive en el navegador (decisión de la
  configuración actual, no una limitación: con sesión en cookies se podría consultar desde el servidor).

## TanStack Query

- **Toda variable que cambia el resultado va en la key**: usuario, cliente activo, filtros, página, orden.
  `[...privateScope(userId), clientId, "customers", "list", filters]`. Datos públicos bajo `publicScope`.
- `enabled` hasta tener `userId` / `clientId`: nunca consultar con identidades indefinidas.
- Invalidación jerárquica: solo lo afectado.
- `staleTime` según el tipo de dato (saldos corto; catálogos largo; permisos por `permissions_version`).
- `AbortSignal` hasta el transporte cuando lo soporta.
- Reintentos centralizados por clase de error (nunca `validation`, `permission`, `not_found`, `contract`).
  Mutations sin reintento automático; operaciones financieras nunca sin idempotencia del servidor; sin optimistic en dinero.
- Al cerrar sesión o cambiar de usuario la caché se vacía (`src/lib/session-cache.ts`).

## Realtime

Solo **invalida** la caché. Un gestor compartido reutiliza canales equivalentes, cuenta suscriptores,
cierra el canal sin suscriptores, se desuscribe al desmontar y reconcilia (invalida) al reconectar.

## Errores

`AppError { kind, message (español), field?, context: { feature, operation, requestId } }`. El mensaje técnico
de Supabase nunca llega crudo a un toast. `retryable` se deriva de `kind`. Antes de reportar se sanitiza
(sin tokens, secretos ni datos financieros innecesarios).

## Dinero

Centavos enteros (`Number.isSafeInteger`), parseo desde el string decimal (nunca `x * 100`), `bigint` en
intermedios, redondeo explícito por cálculo alineado con la base, string decimal hacia las APIs.
**El frontend no es la autoridad**: saldos, liquidaciones e impuestos definitivos los calcula la base.

## Formularios

React Hook Form + zod. Campos chicos y reutilizables en `shared/forms`; cada feature arma su formulario.
Reglas de dominio en el `*.schema.ts` de la feature. `XFormValues = z.input<…>` (lo que maneja el
formulario) y `XInput = z.output<…>` (lo que recibe la api).

## Nombres

- Archivos `kebab-case` con sufijo de rol: `.repository.ts` `.supabase.ts` `.queries.ts` `.hooks.ts`
  `.types.ts` `.schema.ts` `.rules.ts` `.store.ts` `-page.tsx` `.test.ts`. `routes/` queda exento.
- Código en inglés; todo lo visible en español. `PascalCase` componentes y tipos, `camelCase` funciones,
  `UPPER_SNAKE` constantes. `listX/getX/setX`, `xKeys`, `createXQueries`, `useX`, `XRow`, `toX`.
- Tablas, columnas y RPC quedan como en la base y solo aparecen en `*.supabase.ts`.

## Lo que no se usa

Microfrontends, Clean Architecture completa por feature, CQRS, event bus, contenedor DI,
`BaseRepository`/`BaseService`/`UniversalForm`, estado remoto en Zustand, monorepo,
capa de servicios entre hook y consulta, design system anticipado.

## Fases

| Fase | Contenido | Estado |
|---|---|---|
| 0–5a | Vitest, `shared`, `infrastructure`, pilotos, UI común | hecha |
| Mudanza | Todo en `features/`, rutas delgadas, nombres en inglés (por script) | hecha |
| Lote | `AppError`, `userMessage`, `useConfirm`, `Modal` común | hecha |
| Dinero | Parser único de importes; capa de datos sin Supabase en pantallas | hecha |
| División | Páginas grandes por responsabilidad (por AST) | hecha; quedan páginas de 800+ líneas con mucho JSX |
| Cierre | Prettier, ESLint con reglas de arquitectura, sin imports sin uso | hecha |

**Pendiente a propósito** (ver `PENDIENTES.md` en la raíz): propiedades en español de los tipos legacy
(`infrastructure/supabase/legacy/`), formularios viejos sin RHF + zod, keys viejas de TanStack sin `privateScope`, y
~45 imports entre features.

## Agregar una feature

1. `x.types.ts`.
2. Si hace falta contrato: `x.repository.ts` + `x.supabase.ts` + una línea en `app/dependencies.ts`.
   Si es una consulta simple: `x.supabase.ts` y listo.
3. `x.queries.ts` (keys + queryOptions) y `x.hooks.ts`.
4. Componentes, página y la ruta delgada que la importa.

Lo que la feature no necesita (schema, rules, realtime) no se crea.

## Generar los tipos de la base

Se generan contra el proyecto (solo lee el esquema). Lo corre quien tenga acceso, desde la carpeta del repo:

```bash
npx supabase login
npx supabase gen types typescript --project-id doqghevvrfufsynwkzxj --schema public > src/infrastructure/supabase/database.types.ts
```

En PowerShell, `>` guarda en UTF-16 y TypeScript no lo lee bien: correrlo desde Git Bash, o usar
`| Out-File -Encoding utf8 src/infrastructure/supabase/database.types.ts`.

Se regenera después de cada migración y se copia igual a los dos repos. Los tipos `XRow` de cada
`*.supabase.ts` se derivan de ahí (`Tables<"clientes">`).
