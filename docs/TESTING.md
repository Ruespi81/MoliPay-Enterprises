# 🧪 Estrategia de pruebas de molipay-back

El servicio se prueba en tres niveles, todos con `bun test`, sin red y en menos de dos segundos.

| Nivel | Archivos | Qué demuestra |
|---|---|---|
| 🧩 **Unidades puras** | `security`, `webhooks`, `payway-errors`, `payway-diagnostics`, `bdc-dinero`, `programadas`, `cors-production`, `security-events`, `secrets` | Montos, parseo de importes, mapeo de estados, firmas, errores de Payway, reglas de vencimiento. |
| 🛡️ **Controles de seguridad e infraestructura** | `hardening` | Idempotencia (`claimAttempt`), cifrado AES-GCM, firmas HMAC, anti-SSRF, límite de tasa, errores de CVU y revisión de configuración. |
| 🔄 **Flujos de punta a punta** | `flows` | Las **rutas reales** de cobro, dinero entrante, transferencias y CVU, ejecutadas contra una base y proveedores simulados. |

## 🔄 Qué cubren los flujos

| Flujo | Escenarios verificados |
|---|---|
| 💳 Cobro con tarjeta | aprobado · rechazado · `pre_approved` confirmado · monto autoritativo en centavos · parcial dentro y fuera del saldo · link ya abonado · método no habilitado · cuerpo inválido · repetición de aprobado y de rechazado sin tocar Payway · intento en curso · fallo de registro tras cobrar (`202`) · **sobrecobro con devolución automática** · lectura fallida de lo ya cobrado (no se cobra) |
| 📥 Dinero entrante | frase del banco · importe exacto (`126.433,46`) y fecha en hora argentina · reintento idempotente · importe ambiguo rechazado · error de base (`500` para que el banco reintente) |
| 🏦 Transferencia | sesión obligatoria · transferencia ajena inexistente · se envía lo **reservado** (no lo que pida el cuerpo) · rechazo definitivo libera fondos · error ambiguo con la operación ausente libera · error ambiguo con el banco caído retiene · error ambiguo con la operación presente contabiliza sin reenviar · dinero salido con falla contable nunca se libera |
| 🎭 Pago simulado | venta aprobada con el monto del link y sin llamar a Payway · método no habilitado · link ya abonado · repetición con el mismo resultado |
| 🆔 CVU | permiso obligatorio · alta real con `originId` determinístico · misma clave = misma cuenta · traducción de errores del banco · `check-alias` libre/ocupado · alias inválido |

## 🧰 Cómo funcionan los dobles

`test/helpers/fake-db.ts` ofrece cuatro piezas compartidas:

```ts
import { db, bank, payway, resetAll } from "./helpers/fake-db";

db.select.cliente_links_pago = () => ({ data: [/* filas */] });      // lecturas por tabla
db.rpc.registrar_pago_payway = () => ({ data: { pago_id: "p1" } });   // funciones SQL
bank.createTransfer = async () => ({ statusCode: 0 });                // banco (BDC)
payway.payment = () => ({ status: 200, json: { id: 1, status: "approved" } }); // Payway
```

- `db.calls` registra cada inserción, actualización y RPC, para verificar **qué se escribió**.
- `payway.calls` registra cada request a la pasarela (método, URL y cuerpo).
- Importa el helper **antes** que cualquier módulo de `src/`: sustituye `src/supabase` y las funciones de red de `bdc-client`.
- Llama a `resetAll()` en `beforeEach`.

## ➕ Agregar un flujo nuevo

1. Escribe el escenario con los dobles (solo las tablas y RPC que toca la ruta).
2. Ejecuta la ruta con `app.request(...)`.
3. Verifica **la respuesta y los efectos**: qué se envió a Payway o al banco y qué RPC se invocaron.
4. Incluye siempre el caso "falla en el medio": es donde está el riesgo del dinero.

## 🏗️ Lo que complementa estas pruebas

Las reglas contables viven en SQL y se verifican con los scripts de `molipay-admin/supabase/verifications/` (corren con `ROLLBACK`). Para un entorno nuevo, el circuito completo se recorre en homologación de Payway y BDC con la lista de [OPERATIONS](OPERATIONS.md).
