<div align="center">

# 💳 molipay-back

**El motor de pagos y movimiento de fondos de MoliPay**

Cobros con tarjeta · Transferencias bancarias · Dinero entrante · API pública para comercios

![Hono](https://img.shields.io/badge/Hono-4.13-E36002?logo=hono&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?logo=typescript&logoColor=white)
![Bun](https://img.shields.io/badge/Bun-1.4-000000?logo=bun&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-4.6-3E67B1)
![Supabase](https://img.shields.io/badge/Supabase-2.117-3FCF8E?logo=supabase&logoColor=white)
![Tests](https://img.shields.io/badge/tests-199%20✓-success)

</div>

---

## 📚 Índice

- [✨ Qué es](#-qué-es)
- [🧰 Stack y versiones](#-stack-y-versiones)
- [🚀 Puesta en marcha local](#-puesta-en-marcha-local)
- [🗺️ Mapa del código](#️-mapa-del-código)
- [🔌 Qué expone](#-qué-expone)
- [🛡️ Pensado para el dinero](#️-pensado-para-el-dinero)
- [🧪 Pruebas y calidad](#-pruebas-y-calidad)
- [📖 Documentación](#-documentación)

---

## ✨ Qué es

`molipay-back` es el servicio donde ocurre todo lo que necesita **secretos o confianza**: hablar con **Payway** (tarjetas) y **Banco de Comercio / BDC Conecta** (CVU y transferencias), recibir avisos del banco, exponer la **API pública `/v1`** para comercios y ejecutar los procesos en segundo plano.

Es la pieza que une al resto del ecosistema:

```text
 🛒 Checkout / Portal (MoliPay-Enterprises) ─┐
 🏢 Backoffice (molipay-admin) ──────────────┼──►  💳 molipay-back  ──►  🗄️ Supabase (Postgres)
 🔌 Sistemas de comercios (/v1) ─────────────┤                      ├──►  💠 Payway
 🏦 Banco (webhook PAY-IN) ──────────────────┘                      └──►  🏦 BDC Conecta
```

Las reglas contables viven en la base como funciones SQL; este servicio decide **cuándo** invocarlas, valida identidad y entrada, y coordina a los proveedores. Así cada operación de dinero es atómica y auditable.

## 🧰 Stack y versiones

| Capa | Tecnología | Versión |
|---|---|---|
| 🌐 Framework HTTP | [Hono](https://hono.dev) | `^4.13` |
| 🟦 Lenguaje | TypeScript | `^7.0` |
| ⚡ Runtime local / tests | [Bun](https://bun.sh) | `1.4` |
| 🟢 Runtime de producción | Node.js (Vercel, preset Hono) | — |
| ✅ Validación | [Zod](https://zod.dev) + `@hono/zod-validator` | `^4.6` / `^0.9` |
| 🗄️ Datos | `@supabase/supabase-js` (`service_role`) | `^2.117` |
| 💠 Proveedores | Payway · BDC Conecta | API v2 · REST firmada |

## 🚀 Puesta en marcha local

**Requisitos:** [Bun](https://bun.sh) y un proyecto Supabase con el esquema aplicado (viene en `molipay-admin/supabase/migrations`).

```bash
# 1️⃣ Instalar dependencias (también genera build/app.mjs)
bun install

# 2️⃣ Crear tu archivo de entorno
cp .env.example .env

# 3️⃣ Completar las variables obligatorias en .env (ver tabla)

# 4️⃣ Levantar el servidor con recarga en caliente
bun run dev
```

✅ Servidor en **http://localhost:3000** · prueba rápida: `curl http://localhost:3000/health`

Variables mínimas para arrancar:

| Variable | Para qué |
|---|---|
| `SUPABASE_URL` · `SUPABASE_SERVICE_ROLE_KEY` | Conexión a la base |
| `PAYWAY_BASE_URL` · `PAYWAY_API_KEY_PCI` · `PAYWAY_API_KEY_PUBLIC` · `PAYWAY_SITE_ID` | Cobros con tarjeta |
| `CORS_ALLOWED_ORIGINS` | Orígenes del checkout |
| `BDC_CLIENT_ID` · `BDC_CLIENT_SECRET` · `BDC_SECRET_KEY` | Banco (modo `sandbox` por defecto) |
| `API_SECRETS_KEY` | Habilita la API pública y los webhooks (`openssl rand -base64 32`) |
| `STRICT_CONFIG` | `true` en producción: el arranque se detiene si la revisión de configuración detecta algo a corregir |

> 💡 El servidor valida el entorno al iniciar y, si falta algo, te dice exactamente qué variable completar. La lista completa está en [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

### Comandos

| Comando | Descripción |
|---|---|
| `bun run dev` | 🔥 Servidor local con recarga (`scripts/dev.ts`) |
| `bun test` | 🧪 Suite de pruebas |
| `bun run typecheck` | 🔎 Chequeo de tipos (`tsc --noEmit`) |
| `bun run build` | 📦 Genera `build/app.mjs`, el bundle que carga Vercel |
| `bun scripts/simular-deposito.ts` | 💸 Simula un aviso de dinero entrante |

## 🗺️ Mapa del código

```text
src/
├── molipay-app.ts      🚪 Punto de entrada: middlewares, rutas y workers
├── env.ts              ⚙️  Entorno validado con Zod (falla rápido y claro)
├── supabase.ts         🗄️  Clientes de Supabase (service_role / como el usuario)
├── middleware/         🛡️  Seguridad, CORS, rate limit, idempotencia, auth de /v1
├── routes/             🧭 payway · bdc · webhooks · v1 · developers · payway-refunds
└── lib/                🧠 Dominio e integraciones (clientes de Payway y BDC, workers…)
test/                   🧪 199 pruebas con bun test (unidades, seguridad y flujos)
```

👉 Recorrido guiado archivo por archivo en [docs/CODE_GUIDE.md](docs/CODE_GUIDE.md).

## 🔌 Qué expone

| Área | Prefijo | Para quién |
|---|---|---|
| 💳 Cobros con tarjeta | `/api/payway` | Checkout público |
| 🏦 Transferencias y CVU | `/api/bdc` | Portal y backoffice (con sesión) |
| 📥 Dinero entrante | `/api/webhooks/bdc` | El banco |
| 🔌 API para comercios | `/v1` | Integraciones server-to-server |
| 🧑‍💻 Llaves y webhooks | `/api/developers` | Portal de desarrolladores |
| ⏱️ Crons | `/api/cron/*` | Planificadores |

Detalle completo en [docs/API.md](docs/API.md).

## 🛡️ Pensado para el dinero

- 🔁 **Idempotencia en cada frontera**: `site_transaction_id` (cobros), `idCoelsa` (depósitos), `originId` determinístico (transferencias), `Idempotency-Key` (API).
- 🔒 **Reserva antes de enviar**: los fondos se retienen antes de hablar con el banco; solo se liberan si el banco confirma que no tiene la operación.
- 🧮 **Centavos enteros** en todas las comparaciones de montos.
- 🚫 **Sin sobrecobro**: la base serializa los cobros de un mismo link y el backend revierte el que sobra.
- 🔐 **Secretos cifrados** (AES-256-GCM) y comparaciones en tiempo constante.
- 🌐 **Webhooks salientes protegidos** contra SSRF, validados en cada envío.

## 🧪 Pruebas y calidad

> ♻️ **Integración continua:** `.github/workflows/ci.yml` ejecuta tipos, pruebas y build en cada cambio, y verifica que `build/app.mjs` esté al día.

```bash
bun test            # 199 pruebas · 11 archivos
bun run typecheck   # tipos estrictos
```

Tres niveles: unidades puras, controles de seguridad y **flujos de punta a punta** (cobro, dinero entrante, transferencias y CVU) que ejecutan las rutas reales con una base y proveedores simulados. Detalle en [docs/TESTING.md](docs/TESTING.md).

## 📖 Documentación

| 📄 Documento | Contenido |
|---|---|
| [🧭 CODE_GUIDE](docs/CODE_GUIDE.md) | Recorrido por el código y recetas para extenderlo |
| [🏛️ ARCHITECTURE](docs/ARCHITECTURE.md) | Capas, módulos y decisiones de diseño |
| [🔌 API](docs/API.md) | Todos los endpoints con sus contratos |
| [🔄 FLOWS](docs/FLOWS.md) | Cobro, devolución, transferencia, dinero entrante, CVU |
| [🛡️ SECURITY](docs/SECURITY.md) | Autenticación, autorización e integridad financiera |
| [🛠️ DEVELOPMENT](docs/DEVELOPMENT.md) | Variables de entorno, pruebas, build y despliegue |
| [🧪 TESTING](docs/TESTING.md) | Estrategia de pruebas y cómo agregar flujos |
| [🛰️ OPERATIONS](docs/OPERATIONS.md) | Puesta en marcha, seguimiento de casos y circuito de verificación |

🌍 Visión del ecosistema completo: [`../docs/ecosistema/`](../docs/ecosistema/README.md)
