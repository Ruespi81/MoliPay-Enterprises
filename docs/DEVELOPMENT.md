# Desarrollo, pruebas y despliegue de MoliPay-Enterprises

## 1. Requisitos

- [Bun](https://bun.sh) (el repositorio versiona `bun.lock`; también existe `package-lock.json`).
- Un proyecto Supabase con las migraciones del ecosistema aplicadas (la fuente de verdad del esquema está en `molipay-admin/supabase/migrations`) y las Edge Functions de `supabase/functions` desplegadas.
- `molipay-back` accesible para cobros, transferencias y API de desarrolladores.

## 2. Ejecución local

```sh
bun install
cp .env.example .env
bun run dev
```

## 3. Variables de entorno

Solo se exponen al navegador las que empiezan con `VITE_`.

| Variable | Obligatoria | Uso |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Sí | Cliente de Supabase (`infrastructure/supabase/client.ts`). |
| `VITE_PAYMENTS_API_URL` | Sí en la práctica | Base de `molipay-back` para cobros y API de desarrolladores. Si falta, el código usa el host de producción por defecto (`infrastructure/http/backend-url.ts`). |
| `VITE_BDC_BACKEND_URL` | No | Base del proxy BDC. Si falta, usa el host por defecto y agrega `/api/bdc`. No figura en `.env.example`. |
| `VITE_APP_URL` | No | Origen del portal, para construir enlaces. |
| `VITE_PAY_URL` | No | Origen del checkout público, para construir los enlaces de pago. |
| `VITE_PAYWAY_SIMULATE` | No | `true` muestra el botón "Simular pago" del checkout. Solo para entornos de demo. |

Variables de las Edge Functions (se configuran en Supabase, no en `.env` del frontend): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `RESEND_FROM` y `APP_URL`.

## 4. Calidad y pruebas

```sh
bun run lint     # ESLint + reglas de límites entre capas
bun run test     # Vitest (node)
bun run format   # Prettier --write .
bun run typecheck   # chequeo de tipos (tsc --noEmit)
bun run format:check # Prettier en modo verificación
```

- Vitest ejecuta `src/**/*.test.{ts,tsx}` en entorno `node`: 18 archivos y 84 casos sobre reglas puras (onboarding, checkout, comprobantes de transferencia), mappers de datos, caché de sesión, helpers de dinero, formato y errores.
- Los flujos de punta a punta (transferencias, cobros masivos, liquidaciones) se recorren con el listado manual `docs/architecture/manual-test-checklist.md`; la lógica de dinero que ejecutan está cubierta por las pruebas del backend (`molipay-back/docs/TESTING.md`) y por los scripts SQL de `molipay-admin/supabase/verifications`.
- La integración continua (`.github/workflows/ci.yml`) ejecuta tipos, lint, formato, pruebas y build en cada cambio.

## 5. Build y despliegue

```sh
bun run build    # vite build → .output/
bun run preview
```

- El build lo gestiona `@lovable.dev/vite-tanstack-config` sobre TanStack Start y Nitro, con entrada de servidor `src/server.ts`. Las rutas de archivos que empiezan con `admin` se ignoran.
- El destino por defecto de Nitro en esta configuración es Cloudflare (existe `.wrangler/`, ignorado por Git, y no hay `wrangler.jsonc` en la raíz). El repositorio no declara un pipeline de despliegue; el destino efectivo se define en la plataforma que sirve `.output/`.
- Edge Functions: se despliegan con la CLI de Supabase desde `supabase/functions`. Las migraciones de este repositorio (`supabase/migrations`, 20 archivos) son complementarias; el esquema consolidado vive en `molipay-admin`.

## 6. Convenciones de código

- Un directorio por feature con `*.supabase.ts` (acceso a datos), `*.queries.ts` (hooks), `*.rules.ts` (reglas puras) y `components/`.
- Importación directa de archivos, sin *barrels* como regla general (`docs/architecture/decisions.md`).
- Importes en centavos enteros mediante `shared/lib/money.ts`; nunca aritmética de `number` sobre pesos con decimales.
- Errores del servidor convertidos con `toAppError`/`AppError` y mensajes en español para el usuario.
