<div align="center">

# 🏢 MoliPay-Enterprises

**El portal de las empresas y el checkout público de MoliPay**

Saldos · Transferencias · Links de pago · Cobros masivos · API para desarrolladores

![React](https://img.shields.io/badge/React-19.2-61DAFB?logo=react&logoColor=black)
![TanStack Start](https://img.shields.io/badge/TanStack%20Start-1.168-FF4154)
![Vite](https://img.shields.io/badge/Vite-7.3-646CFF?logo=vite&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-4.2-06B6D4?logo=tailwindcss&logoColor=white)
![Tests](https://img.shields.io/badge/tests-84%20✓-success)

</div>

---

## 📚 Índice

- [✨ Qué es](#-qué-es)
- [🧰 Stack y versiones](#-stack-y-versiones)
- [🚀 Puesta en marcha local](#-puesta-en-marcha-local)
- [🧱 Cómo está organizado](#-cómo-está-organizado)
- [🧭 Qué puede hacer la empresa](#-qué-puede-hacer-la-empresa)
- [🛡️ Seguridad por diseño](#️-seguridad-por-diseño)
- [🧪 Pruebas y calidad](#-pruebas-y-calidad)
- [📖 Documentación](#-documentación)

---

## ✨ Qué es

Una aplicación web con renderizado en servidor que sirve a **dos audiencias**:

- 🏢 **Empresas clientes** — portal autenticado bajo `/app`.
- 🛒 **Pagadores** — checkout público bajo `/p/<código>`, sin cuenta.

Consume **Supabase directamente** con la sesión del usuario (cada fila queda protegida por RLS) y delega en [`molipay-back`](../molipay-back/README.md) todo lo que mueve dinero: cobros con tarjeta, envío de transferencias al banco y llaves de la API pública.

```text
 👤 Empresa / Pagador ─► 🏢 MoliPay-Enterprises ─┬─► 🗄️ Supabase  (datos propios con RLS · Edge Functions)
                                                 └─► 💳 molipay-back (cobros · transferencias · API)
```

## 🧰 Stack y versiones

| Capa | Tecnología | Versión |
|---|---|---|
| ⚛️ UI | React | `^19.2` |
| 🧭 Framework / Router | TanStack Start · Router | `1.168` · `1.170` |
| 🔄 Estado de servidor | TanStack Query | `^5.83` |
| 🏗️ Build | Vite · Nitro | `^7.3` · `3.0 beta` |
| 🟦 Lenguaje | TypeScript | `^5.8` |
| 🎨 Estilos | Tailwind CSS · Radix UI · lucide | `^4.2` |
| 📝 Formularios | React Hook Form · Zod | `^7.71` · `^3.24` |
| 🧠 Estado local | Zustand | `^5.0` |
| 🗄️ Datos | `@supabase/supabase-js` | `^2.112` |
| 🧪 Tests | Vitest | `^5.0` |

## 🚀 Puesta en marcha local

**Requisitos:** [Bun](https://bun.sh), un proyecto Supabase con el esquema aplicado y, para cobros y transferencias, [`molipay-back`](../molipay-back/README.md) corriendo.

```bash
# 1️⃣ Instalar dependencias
bun install

# 2️⃣ Crear el archivo de entorno
cp .env.example .env

# 3️⃣ Completar VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY y VITE_PAYMENTS_API_URL

# 4️⃣ Levantar el entorno de desarrollo
bun run dev
```

✅ Abre la URL que muestra Vite (normalmente **http://localhost:5173**).

| Comando | Descripción |
|---|---|
| `bun run dev` | 🔥 Servidor de desarrollo |
| `bun run build` | 📦 Build de producción en `.output/` |
| `bun run preview` | 👀 Previsualiza el build |
| `bun run lint` | 🔎 ESLint + reglas de límites entre capas |
| `bun run test` | 🧪 Vitest |
| `bun run format` | 🎨 Prettier |
| `bun run typecheck` | 🟦 Chequeo de tipos |
| `bun run format:check` | 🎨 Verifica el formato |

> 💡 En local, el botón **"Simular pago"** del checkout está disponible automáticamente (modo desarrollo) y la tarjeta de pruebas de Payway viene prellenada, así que puedes recorrer el flujo completo sin tarjeta real.

## 🧱 Cómo está organizado

```text
src/
├── 🚪 routes/           Rutas por archivo (TanStack Router)
├── 🧩 features/         Un directorio por dominio: transfers, payment-links, collections…
│     └─ *.supabase.ts · *.queries.ts · *.rules.ts · components/
├── 🔌 infrastructure/   Clientes de Supabase, backend HTTP, auth y storage
├── 🧰 shared/           Dinero, errores, formato, UI y formularios
└── 🏠 app/              Shell del portal, providers y caché de sesión
supabase/functions/      ⚡ Edge Functions (OTP, alta de clientes, documentos…)
```

Cada *feature* separa **acceso a datos** (`*.supabase.ts`), **hooks** (`*.queries.ts`), **reglas puras** (`*.rules.ts`) y **componentes**. Resultado: la lógica de negocio se prueba sin renderizar nada.

## 🧭 Qué puede hacer la empresa

| | Módulo | Ruta |
|---|---|---|
| 📊 | Dashboard y saldos | `/app` |
| 💸 | Transferencias con OTP, programadas y plantillas | `/app/transferencias` |
| 👥 | Destinatarios frecuentes | `/app/destinatarios` |
| 🏦 | Subcuentas y CVU | `/app/subcuentas` |
| 🔗 | Links de pago y e-commerce | `/app/link-pago` · `/app/ecommerce` |
| 📥 | Cobros masivos | `/app/cobros` |
| 🧾 | Liquidaciones e historial | `/app/liquidaciones` · `/app/historial` |
| 🧑‍💻 | API: llaves, webhooks y documentación | `/app/api` · `/app/api-docs` |
| 🔐 | Seguridad, 2FA y equipo | `/app/seguridad` |
| 🛒 | Checkout público | `/p/<código>` |

## 🛡️ Seguridad por diseño

- 🔐 **RLS en cada tabla**: el navegador solo ve y modifica lo propio.
- 🧮 **El importe lo decide el servidor**: el checkout *sugiere* el monto y el backend lo valida contra el link.
- 💳 **Sin datos de tarjeta en MoliPay**: el SDK de Payway tokeniza en el navegador.
- 🔁 **Un id por intento de pago**: reintentos y dobles clics no cobran dos veces.
- 🧱 **2FA y caché por usuario**: nada se mezcla entre sesiones.

## 🧪 Pruebas y calidad

```bash
bun run test        # 84 pruebas · 18 archivos
bun run lint
bun run typecheck
```

> ♻️ **Integración continua:** `.github/workflows/ci.yml` ejecuta tipos, lint, formato, pruebas y build en cada cambio.

## 📖 Documentación

| 📄 Documento | Contenido |
|---|---|
| [📘 Manual de usuario](docs/manual/MANUAL_USUARIO.md) | Cómo usar el portal, paso a paso, con puntos de captura |
| [🧭 CODE_GUIDE](docs/CODE_GUIDE.md) | Recorrido por el código y recetas |
| [🏛️ ARCHITECTURE](docs/ARCHITECTURE.md) | Capas, rutas, datos y comunicación con los backends |
| [🔄 FLOWS](docs/FLOWS.md) | Checkout, transferencias, cobros masivos, alta, API |
| [🛡️ SECURITY](docs/SECURITY.md) | Autenticación, autorización y protecciones |
| [🛠️ DEVELOPMENT](docs/DEVELOPMENT.md) | Variables, pruebas, build y despliegue |
| [📐 architecture/](docs/architecture/README.md) | Decisiones de diseño y reglas de lint |

🌍 Visión del ecosistema completo: [`../docs/ecosistema/`](../docs/ecosistema/README.md)
