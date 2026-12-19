# Decisiones de arquitectura

Decisiones que un desarrollador futuro podría cuestionar, con su motivo.

## Sin barrels (`index.ts`)
Los imports apuntan al archivo real. Se ve de dónde viene cada cosa, no hay ciclos escondidos y
herramientas y tests no procesan módulos innecesarios (Atlassian redujo hasta 75 % los tiempos de
build de Jira quitando barrels).

## Sin contenedor de inyección de dependencias ni providers
Las implementaciones no guardan estado del usuario (la sesión la maneja el SDK). `app/dependencies.ts`
exporta una implementación con nombre por contrato; cada feature importa solo la suya. Los tests usan
`createXQueries(fakeRepo)` o `vi.mock("@/app/dependencies")`.

## Rutas sin renombrar
El nombre del archivo en `routes/` es la URL (TanStack Router). Renombrarlas rompería links, permisos
por ruta y las Redirect URLs de Supabase. Las URLs quedan en español.

## Datos autenticados en el cliente
La sesión de Supabase vive en el navegador; un `loader` ejecutado en el servidor no la tiene y RLS
devolvería vacío. Si la sesión pasa a cookies, se puede revisar.

## Caché de permisos del admin en localStorage
Solo para dibujar la pantalla al instante. Key por usuario, se descarta al cambiar de usuario o cerrar
sesión, se revalida al montar y la base vuelve a validar cada operación. Nunca autoriza nada.

## Caché de TanStack vaciada al cambiar de sesión
`src/lib/session-cache.ts` escucha `onAuthStateChange`: con `SIGNED_OUT` o un usuario distinto hace
`queryClient.clear()`. Evita ver datos del usuario anterior en la misma pestaña.

## Fase 1: qué se unificó y qué no (2026-11-02)
Se unificó solo lo que era la misma responsabilidad con el mismo resultado:

| Unificado | Dónde vive |
|---|---|
| `escapeLike` (10 copias en admin) | `infrastructure/supabase/query-helpers.ts` |
| `MensajeEstado` / `EstadoMensaje` (10 copias en admin) | `shared/ui/status-message.tsx` (`StatusMessage`) |
| Formato `$ 1.234,56` (admin y Enterprises) | `shared/lib/format.ts` (`formatMoney`) |
| Fecha y hora es-AR, fecha ISO a dd/mm/aaaa (admin) | `shared/lib/format.ts` (`formatDateTime`, `formatIsoDate`) |
| Descargas (XLSX, texto, blob) | `shared/lib/download.ts` |
| Dejar solo dígitos (Enterprises) | `shared/lib/text.ts` (`onlyDigits`) |

Quedaron sin tocar, a propósito:

- `round2` (3 copias, dos variantes): es dinero; se resuelve con la migración a centavos.
- `isMissingColumnError` (3 copias): cada una tiene el regex de columnas de su tabla.
- Generadores de CSV: distinto separador (`;` / `,`), comillas y BOM; unificarlos cambiaría los archivos.
- `formatARS` de `p.$code.tsx` (Enterprises): convierte NaN en `$ 0,00` cuando el monto está vacío.
- `fmtARS` de `user-modal.tsx` y `fmt` de `app.subcuentas.tsx`: otro formato (sin decimales).
- Formatos `en-US` de padrón y débitos/créditos, `formatARS` de `data/*` (datos de ejemplo).
- La plantilla XLSX de `app.cobros.nuevo.tsx`: usa `header` y anchos de columna propios.
- `money`, `forms`, `validation`, `AppError` y `query-scope` no se crearon todavía: hoy no reemplazan
  código duplicado. Se crean en la fase 2/3 cuando el piloto los use.

## Fase 2: infraestructura (2026-11-02)

| Antes | Ahora |
|---|---|
| `lib/supabase.ts` (cliente + errores + mensajes de Auth + firma de documentos) | `infrastructure/supabase/client.ts`, `infrastructure/supabase/errors.ts`, `infrastructure/auth/auth-errors.ts`, (Enterprises) `infrastructure/file-storage/signed-document-urls.ts`. `lib/supabase.ts` se borró: los imports apuntan directo a cada módulo (sin reexports). `extraerMensajeEdgeFunction` pasó a llamarse `getEdgeFunctionErrorMessage`. |
| `lib/session-cache.ts` | `app/session-cache.ts` (es configuración de la app: une la sesión con la caché). |
| 6 suscripciones Realtime armadas a mano (admin) | `infrastructure/supabase/realtime.ts` (un canal por tabla + filtro, con conteo de suscriptores, cierre con el último y aviso al reconectar) y `use-realtime-invalidation.ts` (solo invalida, agrupa ráfagas en 250 ms, se desuscribe al desmontar). |
| 8 accesos a `localStorage`/`sessionStorage` con su propio `try/catch` | `infrastructure/browser-storage/key-value-store.ts` (`createKeyValueStore`: versión, TTL, validación, memoria si no hay storage, nada en SSR). |
| `storage.from(bucket)` en 6 archivos (admin) | Contrato `infrastructure/file-storage/file-storage.ts` + `file-storage.supabase.ts`; los buckets se eligen en `app/dependencies.ts`. |
| `backendUrl()` duplicado (Enterprises) | `infrastructure/http/backend-url.ts` (`paymentsApiUrl`). |

Notas:

- **Preferencias guardadas que se reinician una vez**: el formato de lo guardado cambió (ahora con versión), así que
  el rol demo, el modo desarrollador y las cachés (permisos, estados, URLs de documentos) se descartan en la
  primera carga y se vuelven a generar solas.
- **Caché de permisos**: sigue en una sola key con el `userId` adentro; solo se usa si coincide con la sesión.
- **Lo que NO se hizo, a propósito**:
  - Cliente HTTP genérico para molipay-back: cada llamada (pagos con idempotencia, BDC con su sobre de error,
    API de desarrolladores) maneja errores distinto; unificarlas cambiaría flujos de dinero. Solo se unificó la URL.
  - `callRpc`, `invokeEdgeFunction`, `AppError` y el contrato de Auth: hoy no reemplazan duplicación; los define
    el piloto (fase 3) y la sesión de Enterprises (fase 4).
  - Algunas rutas legacy usan `app/dependencies` o `useRealtimeInvalidation` directamente. Es transitorio: en las
    fases 5 y 6 esas llamadas pasan a los hooks de cada feature.
- **Tipos generados** (`infrastructure/supabase/database.types.ts`): pendientes de generar (ver README).

## Fase 3: piloto del admin (`rbac` + `activity`) (2026-11-02)

Estructura resultante:

```
features/rbac/          (con contrato: varias operaciones, reglas y tests propios)
  rbac.types.ts · rbac.repository.ts · rbac.supabase.ts · rbac.queries.ts · rbac.hooks.ts
  permissions-context.ts · permissions-provider.tsx · access-gate.tsx
  permission-codes.ts (generado por scripts/rbac_catalog.py) · route-permissions.ts
  components/roles-page.tsx
features/activity/      (plana y SIN contrato: dos listados)
  activity.types.ts · activity.supabase.ts · activity.queries.ts · activity.hooks.ts
  activity-page.tsx · security-events-tab.tsx · rbac-audit-tab.tsx · activity-ui.tsx · activity-styles.ts
```

Reglas que fijó el piloto:

- **Feature sin contrato**: su `*.queries.ts` importa directo su propio `*.supabase.ts`. Ningún otro archivo
  (rutas, componentes, otras features) lo importa. Con contrato, el `*.supabase.ts` solo lo importa `app/dependencies.ts`.
- **Superficie pública de `rbac`** (el control de acceso atraviesa toda la app): `rbac.hooks.ts`, `rbac.types.ts`,
  `access-gate.tsx` (`PermissionGuard`, `Can`, `NoAccess`), `route-permissions.ts` y `permission-codes.ts`.
  Es la única excepción a "de otra feature solo hooks y tipos".
- **Rutas delgadas**: la ruta solo declara URL, `validateSearch` y `head`, y renderiza la página de la feature.
- **Keys privadas**: `[...privateScope(userId), "<feature>", ...]`; las consultas tienen `enabled` hasta tener el usuario.
- **Errores**: `callRpc` / `toAppError` devuelven `AppError`. Los textos de nuestras funciones SQL (RAISE EXCEPTION en
  español) se muestran tal cual; los del sistema se reemplazan por un mensaje genérico. La UI usa `userMessage(e)` y
  `isAppError(e) && e.kind === "permission"`. Los errores legacy (`DataAccessError`) siguen funcionando hasta la fase 6.
- **Mappers**: `parseEnum` / `parseEnumMap` (`shared/lib/enum.ts`); un valor desconocido es un error `contract`.
- **QueryClient** (`app/query-client.ts`): reintenta solo errores transitorios; las mutations nunca se reintentan;
  `STALE.short / moderate / long` según el tipo de dato.
- **Tests de comportamiento** del piloto: mappers (válidos y desconocidos), queries con repositorio falso (sin
  Supabase), aislamiento de caché entre usuarios y la secuencia A sale → entra B (`app/session-cache.test.ts`).

## Fase 3b: piloto de Enterprises (`session` + `accounts`) (2026-11-02)

```
infrastructure/auth/auth-client.ts (+ .supabase.ts)   contrato de sesión: getCurrentUser, onUserChange, signOut
app/dependencies.ts                                    authClient, accountsRepository
features/session/   (sin contrato propio: una consulta)
  session.types.ts · session.supabase.ts · session.queries.ts · session.hooks.ts (+ test del mapper)
features/accounts/  (con contrato)
  accounts.types.ts · accounts.repository.ts · accounts.supabase.ts · accounts.queries.ts · accounts.hooks.ts (+ tests)
  components/subaccounts-page.tsx · subaccount-detail-modal.tsx · row-menu.tsx · subaccount-view.ts
shared/lib/money.ts (+ tests)
```

Decisiones:

- **Sesión única**: `useSessionUser()` lee un store chico (`useSyncExternalStore`) alimentado por el `AuthClient`; se
  arranca una sola vez en el navegador (en SSR queda "loading"). `useCurrentCustomer()` es una query con key por
  usuario. Reemplazan los `auth.getUser()` + búsqueda del cliente por email que cada página repetía (las páginas
  restantes migran en sus olas).
- **Guard de `/app`**: sin sesión redirige a `/login`. El estado del cliente (aprobado, en revisión) lo sigue
  resolviendo el login y RLS; el guard no lo duplica.
- **Keys con cliente activo**: `[...privateScope(userId), legajo, "accounts", ...]`; las consultas esperan a tener
  usuario y legajo.
- **Dinero**: `shared/lib/money.ts` (centavos enteros, parseo desde texto, `bigint` al convertir, half up explícito,
  texto decimal hacia la RPC). Los saldos del dominio son `Money`. La transferencia interna manda `p_monto` como
  texto decimal y compara saldos en centavos (control de pantalla; la base vuelve a validar).
- **Modelo de vista** (`subaccount-view.ts`): adapta el dominio (inglés, `Money`) a los códigos que ya mostraba la UI
  (Operativa, Activa, ...), para no reescribir todo el JSX. Es transitorio: si la pantalla se rediseña, el JSX puede
  usar el dominio directo.
- **Bug corregido**: pausar/reactivar y eliminar ignoraban el `error` de Supabase y mostraban "listo" aunque la base
  rechazara el cambio. Ahora el repositorio lanza `AppError` y la pantalla muestra el error.
- **Visible**: los montos de subcuentas se muestran con 2 decimales (`$ 1.234,56`) en lugar de sin decimales.
- **"Salir"** usa `authClient.signOut()` (contrato), no el SDK directo.

## Fase 5a: `shared/ui` y `app/` (2026-11-02)

- **`components/portal-shell.tsx` se separó**: los primitivos de UI van uno por concepto a `shared/ui/` (`page-header`,
  `card` (Card, Stat), `button` (BtnPrimary, BtnOutline), `form-controls` (Input, Label), `badge`), y el shell a
  `app/portal-shell.tsx`. Se actualizaron ~150 imports.
- **A `shared/ui/`**: tabla, diálogos, paginación, dropzone, pestañas, KPI, logo, toaster (`sonner`). **A `app/`**:
  modo demo, modo desarrollador (toggle y hook), `env` y los errores de SSR (`app/errors/*`).
  **A `shared/hooks/`**: `use-debounced-value`.
- **Borrados** (nadie los usaba): `empty-state`, `wizard-modal`, `lib/utils.ts`, y `components/page-header.tsx` (era un reexport).
- **"Salir" del admin** usa `useAuth().signOut()` (no el SDK directo).
- En `components/` quedan solo componentes de dominio: se mueven en la ola de su feature.

### Modales

- **Una sola base**: `shared/ui/modal.tsx` (`Modal` + `ModalHeader` / `ModalBody` / `ModalFooter`).
  - Portal sobre `<body>` (el último abierto queda arriba, sin pelear z-index), Escape y fondo cierran salvo
    `dismissible={false}`, bloqueo de scroll compartido, foco al abrir y devolución al cerrar, `role="dialog"` + `aria-modal`.
  - `size`: `sm | md | lg | xl | 2xl | full`; `height`: `auto | tall | full`; `className` para ajustes puntuales.
  - `onClose` se lee desde una ref: el foco y el bloqueo se aplican una sola vez al abrir (no roban el foco al escribir).
- `FormDialog`, `ModalDialog` y `ConfirmDialog` están construidos sobre `Modal` y conservan su API.
- **Regla**: el contenido de cada modal de negocio va en su propio archivo dentro de su feature y usa `Modal`
  (ejemplo: `features/accounts/components/subaccount-detail-modal.tsx`). Los ~40 modales armados a mano se migran
  en la ola de su feature.

### Confirmaciones

- **Un solo `ConfirmDialog`, misma API en los dos repos**: `title`, `message`, `confirmLabel`, `cancelLabel`,
  `variant` (`default` | `danger`), `extraContent`, `onConfirm` (puede ser async: muestra "procesando"; si sale bien se
  cierra solo, si falla queda abierto).
- **`useConfirm()`** (`shared/ui/confirm-provider.tsx`, montado en `__root`) reemplaza `window.confirm()`:
  `if (!(await confirm({ title, message, variant: "danger" }))) return;`
- Migrados: los 7 usos de Enterprises a la API común y los `window.confirm` de roles y subcuentas. Los demás
  `window.confirm` se migran en la ola de su feature.
- **Visible**: en Enterprises la confirmación pasa del formato centrado con ícono de papelera al formato común
  (título, mensaje con ícono de advertencia y botones). En el admin, `ConfirmDialog` ahora se cierra solo al confirmar bien.

## Admin ola 1: `auth`, `backoffice-users`, `system`, `notifications` (2026-11-02)

- **`features/auth`**: `auth-provider.tsx` + `auth.hooks.ts` (`useAuth`, `useAuthActions`) sobre el contrato
  `infrastructure/auth/auth-client.ts` (ahora con `signInWithPassword` y `updatePassword`; los errores llegan como
  `AppError` con mensaje en español). Login y "Definí tu contraseña" pasaron a RHF + zod (`auth.schema.ts`, con la
  política de claves en `password-policy.ts`). `lib/auth.tsx` y `lib/password-policy.ts` se borraron.
- **Formularios**: `shared/forms/use-zod-form.ts` (tipos `z.input` / `z.output`), `apply-server-errors.ts` (error
  del servidor al campo o a `root.server`) y `field-error.tsx`. `shared/validation/primitives.ts` (email, texto
  requerido). `shared/ui/form-controls.tsx` suma `Select`; los controles aceptan `ref` (React 19) para `register()`.
- **`invokeEdgeFunction`** (`infrastructure/supabase/edge-functions.ts`): lee el mensaje real del body y clasifica por
  status (400 validación, 401/403 permiso, 404, 409 conflicto, 5xx genérico sin detalle técnico, sin respuesta = red).
- **`features/backoffice-users`** (con contrato): listado, ejecutivos activos (lo usa Comercios vía hook), editar,
  invitar, reenviar/resetear clave, activar/desactivar. Página dividida en `backoffice-users-page`, `invite-user-dialog`,
  `edit-user-dialog` (RHF + zod) y `user-action-dialog` (sobre `ConfirmDialog`). `lib/api/backoffice-users.ts` se borró.
- **`features/system`**: integraciones (`integrations.*`, sin contrato) y las pantallas de Integraciones, Logins,
  Configuraciones, Módulos e Incidentes con rutas delgadas. Las métricas operativas siguen siendo de referencia.
  `hooks/useIntegraciones.ts` y `lib/api/integraciones.ts` se borraron.
- **`features/notifications`**: la pantalla pasó a la feature tal cual (usa datos de ejemplo). Ver PENDIENTES §6.
- **Código muerto borrado**: `lib/users.ts` (675 líneas sin uso), `data/impuestos.ts`, `data/roles.ts`, y el reporter de
  Lovable (reemplazado por `console.error` en el error boundary de la raíz).

## Enterprises ola 1: `auth`, `dashboard`, `history`, `security`, `merchants` (2026-11-02)

- **Contrato de Auth ampliado** (`infrastructure/auth/auth-client.ts`): login, recuperacion (`requestPasswordReset`,
  `openRecoverySession` con code / token_hash / access_token), `updatePassword`, `verifyCurrentPassword`, TOTP
  (`enrollTotp`, `verifyTotp`), `sendSignInLink` y `signOut` que ahora informa el error. `isEmailNotConfirmed()` en
  `auth-errors.ts`. Las pantallas usan `useAuthActions()` (`features/auth/auth.hooks.ts`); nadie llama a
  `supabase.auth` directo.
- **`features/auth`**: login, registro, recuperar y restablecer pasaron a RHF + zod (`auth.schema.ts`). Politica de
  claves unica en `shared/validation/password.ts` (la usan registro, restablecer, `PasswordField` y Seguridad).
  A donde entra el usuario despues del login es una regla pura y testeada (`auth.rules.ts: postLoginDestination`);
  el estado del cliente se lee en una sola funcion (`auth.supabase.ts`). Restablecer canjea el codigo del mail una
  sola vez (en StrictMode el doble efecto lo invalidaba).
- **Formularios en Enterprises**: `shared/forms` y `shared/validation/primitives.ts` (mismos que admin); `Input` y el
  `Field` del alta aceptan `ref` (React 19) para `register()`.
- **`features/merchants`**, **`features/dashboard`**: datos por `useCurrentCustomer()` (sin `getUser()` repetido),
  keys con legajo. El dashboard suma en centavos (`dashboard.rules.ts`, testeado) y muestra la **cantidad real** de
  transacciones (antes se estimaba dividiendo el total por un monto fijo).
- **`features/history`**: lineas del ledger paginadas en la base, filtros con debounce en el texto, montos en
  centavos, detalle cacheado por operacion. Pagina (546 lineas) + modal de detalle sobre `Modal` + exportaciones y
  comprobante en archivos propios. Se elimino la "vista previa del reporte" (codigo muerto: nunca se abria) y el
  numero de serie ya no cambia en cada render.
- **`features/security`**: pagina dividida en tarjetas (clave, 2FA, sesiones, equipo, actividad). Cambio de clave en
  RHF + zod (politica + 12 caracteres). **QR de TOTP arreglado**: se leia `qr_code_svg` (no existe) y nunca se veia;
  ahora `qr_code` como `<img>` (sin `dangerouslySetInnerHTML`). Se quito el bloque de TOTP con una clave de ejemplo
  fija que podia confundirse con una real. "Cerrar todas las sesiones" pide confirmacion. Actividad de seguridad con
  key por usuario (antes `["my-security-events"]` global).
- `shared/hooks/use-debounced-value.ts` (copia del admin). Borrados: `lib/api/security-activity.ts`,
  `components/security-activity-card.tsx`.

## Módulo de pagos por QR desestimado (2026-11-02)

- Borradas las pantallas: Enterprises `app.qr.tsx`, `app.qr.dashboard.tsx`, `app.qr.puntos-de-venta.tsx`
  (y `buildQrPdvUrl`); admin "Pagos con QR" (`admin.comercios.transferencia*.tsx`, `lib/api/qr-pos.ts`, su permiso de
  ruta, la entrada comentada del menú y su entrada en `kb-navigation`). Ninguna estaba en el menú.
- **Se dejan como están, sin uso** (decisión del usuario): Resolvers PCT (admin, no se migra), módulo "Comercios PCT"
  de la ficha de cliente, KPIs/filtros de cobros y pagos QR (tipos de transacción históricos `cobro_pct` /
  `pago_pct`), método "Código QR" del checkout y textos PCT de la base de conocimiento.
- `routeTree.gen.ts` todavía lista las rutas borradas: se regenera solo con `bun dev`.
- La dependencia `qrcode` queda sin uso en Enterprises: se quita en la fase 8 (limpieza de dependencias).

## Admin ola 2: `external-apis` (2026-11-02)

- `features/external-apis` (sin contrato): tipos en inglés; estados y ambientes de la base traducidos con
  `parseEnumMap` (valor desconocido = error de contrato). RPCs por `callRpc` (AppError). Keys bajo
  `privateScope(userId)`; cada escritura refresca el scope completo (listado, detalle y catálogo).
- Credenciales: página + modal de detalle sobre `Modal` (secciones en componentes) + `ReasonDialog` único (motivo
  obligatorio con RHF + zod; si falla queda abierto con el error). Aprobar/reactivar usan `useConfirm`. Los errores
  ya no se muestran en un `ConfirmDialog` "aviso": toast con `userMessage`.
- Permisos: `PermissionsEditor` con `key` por integración (se reinicia al cambiar de comercio, sin efectos de
  sincronización); borrador por ambiente (cambiar de pestaña no pierde lo marcado). Reglas puras y testeadas en
  `external-apis.rules.ts` (`changedPermissions`, `matrixFromServer`, `parseIpList`).
- Endpoints: diálogo RHF + zod; el duplicado path+método llega como error del campo `path`.
- Borrado: `lib/api/apis-externas.ts`, `lib/api/api-endpoints.ts`, `lib/api/api-restricciones.ts` (código muerto),
  `hooks/useApiEndpoints.ts`, `hooks/useApiRestricciones.ts`, `hooks/useApiUsuarios.ts` (muerto) y los mappers
  `toApiEndpoint` / `toApiRestriccion` de `lib/api/mappers.ts`. `lib/api/api-usuarios.ts` sigue (lo usa la ficha de
  cliente; se migra en la ola 4).

## Enterprises ola 2: `developers`, `onboarding` (2026-11-02)

- **`infrastructure/http/backend-client.ts`** (`postToBackend`): POST autenticado a molipay-back con el token de la
  sesión (no se guarda), errores como AppError y 5xx sin detalle técnico. Lo reusarán Transferencias y BDC.
- **`infrastructure/supabase/edge-functions.ts`** (`invokeEdgeFunction`): igual que en admin; además trata como error
  un 200 con `{ error }`. Reemplaza cuatro manejos de error repetidos.
- **`features/developers`**: estados y ambientes traducidos con `parseEnumMap`; página dividida en tarjetas. Los
  secretos se muestran una vez en `SecretRevealModal` (no se cierra sin confirmar) y viven solo en memoria.
  `window.confirm` de rotar claves pasó a `useConfirm`. Webhook con RHF + zod (exige HTTPS).
- **`features/onboarding`**: asistentes con RHF + zod y validación paso a paso; la lectura de `clientes` quedó en una
  sola consulta. Borrador del alta en inglés (`useOnboardingDraft`) con `version: 1` y migración testeada del formato
  anterior. **La contraseña ya no se guarda en el borrador, ni en memoria.** Si no se puede identificar el tipo de
  cuenta, el KYC avisa en vez de enviar datos incompletos. El tipo se completa desde `clientes.tipo_persona`; se quitó
  la lectura de `user_metadata`.
- **`shared/ui/auth-kit.tsx`**: el kit visual de `components/onboarding.tsx` (lo usan auth y onboarding). Estados del
  cliente en `onboarding.rules.ts`: las transiciones de `lib/cliente-estados.ts` eran del admin y acá no se usaban.
- Códigos de un solo uso: verificar correo también se canjea una sola vez. `/registro` y `/registro/empresa` redirigen
  en `beforeLoad`. `app.cuenta.tsx` se adaptó al borrador nuevo con un adaptador temporal; se migra en su ola.
- Borrados: `lib/api-desarrolladores.ts`, `lib/onboarding-store.ts`, `lib/api/onboarding.ts`, `lib/cliente-estados.ts`.

## Mudanza masiva por script (2026-11-02)

- Cambio de estrategia acordado con el usuario: primero estructura y nombres con scripts, después trabajo manual
  solo donde se mueve dinero. Sin `components/`, `hooks/`, `lib/`, `data/` ni `contexts/`; rutas delgadas en los dos repos.
- Lo que no tenía dueño claro quedó en `infrastructure/supabase/legacy/` (admin: `types`, `mappers`, `errors`, `edge`);
  se vacía cuando cada feature tenga sus tipos.
- Renombrado semántico con el language service de TypeScript: variables, funciones, parámetros, tipos y componentes.
  **No se tocaron propiedades** (`cliente.nombre`, columnas, llaves de tablas) ni textos.
- Módulos muertos borrados: `sale-batches.supabase`, `error-codes.*`, `movements-subroute` (admin) y
  `credit-calendar.supabase` (Enterprises). Notificaciones se conserva hasta la decisión del usuario.
- Bugs corregidos al limpiar tsc: precarga de bandera al editar (`bandera_id`), CUIT de la ficha (`cuit_cuil`), y el
  lote de cobros, que leía `estado` sin pedirlo (ahora solo pasa a `en_proceso` si no lo estaba).

## Paso 2 y dinero: importes de entrada (2026-11-02)

- `DataAccessError` eliminado (`toAppError`); `(e as Error).message` pasó a `userMessage(e)`. Errores propios como
  `AppError`; `BdcError` del admin hereda de `AppError`. `pgErrorCode()` / `technicalErrorText()` leen el error original
  para decidir, nunca para mostrar. Sin `window.confirm`. `Modal` en `z-[90]`.
- **Un solo parser de importes**: `parseMoneyInput` / `moneyInputToNumber` en `shared/lib/money.ts` (también en admin).
  `"1.500"` = mil quinientos; más de 2 decimales o texto inválido se rechazan.
- Bugs corregidos: plantilla de transferencia ×10 al editar; `1.500,50` = 1,50 en checkout, CSV de cobros y contracargos;
  total de servicios ×100; adelanto con `Math.round` por encima del disponible (ahora `floor`).
- Los totales de pantalla con `Number` se dejan: se redondean al mostrar. Los montos definitivos los calcula la base.

## División masiva de páginas y datos de dinero (2026-11-02)

- Herramienta sobre el AST (mueve declaraciones sin tocar su código y recalcula imports): 34 páginas divididas con reglas
  fijas: tipos a `<base>.types.ts`, funciones sin JSX a `<base>.rules.ts`, subcomponentes de 40+ líneas a su archivo y los
  chicos a `<base>-parts.tsx`. `rules` nunca depende de componentes.
- `features/settlements` y `features/transfers`: capa de datos propia con TanStack Query y keys por usuario y legajo.
  Liquidaciones ya no traga errores de lotes y adelantos (antes mostraba 0 como si fuera real).
- Seguridad: `v_lotes_venta` ya no se consulta sin comercio (traía ventas de todos si RLS lo permitía).
- Código muerto borrado: `customer-modal` y sus piezas (~1.800 líneas), solo se importaba por un tipo.

## Cierre (2026-11-02)

- Sin Supabase en componentes ni rutas; regla de ESLint en error (`no-restricted-imports`), sin paquetes nuevos.
  También en error: `confirm` / `alert` globales y `console.log`.
- 39 modales hechos a mano pasaron al `Modal` común (tamaño `custom`). Quedan menús y 2 overlays con clases dinámicas.
- Prettier con `endOfLine: auto`: los miles de errores de CRLF desaparecieron.
- Código del link de pago con `crypto.getRandomValues` (antes `Math.random`) y total en centavos.
- `escapeLike` (admin) no escapaba: `"\\$&"` era `"$&"`. Corregido junto con su test.

## Paginas por responsabilidad (2026-11-02)

- Patron: `use-x.tsx` tiene estado y acciones; `x.tsx` solo compone; cada pestaña o seccion es un componente en su archivo con
  props minimas (`Pick<XVm, ...>`). Las pantallas con varias "paginas" adentro quedaron separadas.
- Modal: Escape cierra solo el de arriba de la pila. Lote de cobros: pagina y modal comparten `collection-batch-body` y
  `createBatchActions`. Comunes nuevos: `LoadingBlock`, `Select` (Enterprises), `labeled-field`, `field-classes`, `months`,
  `money-round`.
- Sigue pendiente: hooks grandes (`use-batches-page`, `use-transfers-page`), que conviene dividir por caso de uso;
  paginadores repetidos; tarjetas de error repetidas.
