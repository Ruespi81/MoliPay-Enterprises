# Seguridad de molipay-back

## 1. Modelo de confianza

| Actor | Qué se le cree | Cómo se identifica |
|---|---|---|
| Pagador anónimo | Nada más que el código del link, el token de tarjeta y su identificador de intento. | Sin sesión; límite por IP. |
| Usuario del portal (empresa) | Que es el titular de la sesión Supabase. | `Authorization: Bearer <JWT>`, validado con `supabaseAdmin.auth.getUser`. El cliente (`legajo`) se resuelve en el servidor por el correo de la sesión. |
| Operador del backoffice | Idem; el permiso concreto lo valida la base. | JWT + RPC que verifican rol. |
| Comercio vía API | Que posee una Secret Key vigente. | `mp_sec_…` o firma HMAC; la base valida estado, ambiente, IP, endpoint, permiso y cupo. |
| Banco (BDC) | Que conoce la frase compartida. | `x-secret-phrase`. |
| Planificadores (cron) | Que conocen `CRON_SECRET`. | `x-cron-secret`. |

Principio general: **el servidor nunca usa importes, propietarios, estados ni comercios enviados por el cliente**.

## 2. Autenticación

- **Sesiones del portal**: el token se verifica contra Supabase Auth en cada request. Sin token válido, `401`.
- **API pública**: dos formas.
  - *Bearer*: el secreto `mp_sec_[A-Za-z0-9]{24,64}` se valida por formato y se busca por `SHA-256` (`api_credencial_por_secreto`); no se compara en memoria.
  - *Firma*: `HMAC-SHA256(secret, "<ts>.<MÉTODO>.<ruta?query>.<body>")` con comparación en tiempo constante; el timestamp va dentro de la firma y debe estar dentro de `API_TIMESTAMP_TOLERANCE_SEC` (30–3600 s, por defecto 300).
- **Secretos compartidos** (`CRON_SECRET`, `WEBHOOK_SECRET_PHRASE`): se comparan en tiempo constante (`secretosIguales`: SHA-256 de ambos valores y `timingSafeEqual`). En producción, si el secreto no está configurado, la ruta responde `503`; no queda abierta.

## 3. Autorización

| Recurso | Regla |
|---|---|
| Transferencia (`/api/bdc/transfers`) | La transacción reservada debe pertenecer al `legajo` de la sesión; origen, destino e importe se leen de la reserva, no del body. |
| Subcuenta origen (programadas y `/v1`) | Se verifica `subaccounts.cliente_legajo = legajo` del solicitante antes de reservar. |
| Links (`/v1/payments/execute`) | El comercio del link debe estar entre los comercios de la cuenta de la llave. |
| Comercio en operaciones `/v1` | `comercio_id` solicitado debe pertenecer a la cuenta; si no, `404`. |
| Llaves y webhooks (`/api/developers`) | La base resuelve el cliente desde el usuario de la sesión y exige el acceso aprobado; nunca se acepta un legajo del navegador. |
| Devoluciones | `devolucion_tomar` solo entrega la devolución pedida por ese mismo usuario y la marca enviada una única vez. |

## 4. Protección de la información

- **Datos de tarjeta**: el PAN nunca llega al backend. Se recibe un token de Payway y los 6 primeros dígitos (BIN). La API Key privada (`PAYWAY_API_KEY_PCI`) solo se usa en este servicio.
- **Secretos de API y webhooks**: se guardan cifrados con AES-256-GCM (`API_SECRETS_KEY`, 32 bytes en base64; formato `v1:` + base64(iv‖tag‖ciphertext)) y se muestran una sola vez. Para localizar una llave por Bearer se guarda además su SHA-256.
- **Respuestas de error**: genéricas. El detalle de la pasarela (`debug`) y la pila solo se devuelven fuera de producción, y las respuestas de Payway se sanitizan antes de incluirse.
- **Eventos de seguridad**: `security_event_record` valida el evento contra un catálogo y filtra claves sensibles; los fallos de autenticación de la API se registran con un máximo de un evento por IP y motivo por minuto y solo con el prefijo de la llave.
- **Cabeceras**: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, CSP `default-src 'none'`, `Cross-Origin-Resource-Policy: same-site`, `Permissions-Policy` restrictiva y HSTS (2 años) en producción. Las rutas de credenciales llevan `Cache-Control: no-store`.

## 5. Validación de entradas

- Todo cuerpo JSON se valida con Zod antes de usarse; los errores de forma devuelven los campos afectados.
- `site_transaction_id` limitado a 40 caracteres (máximo de Payway), `originId` a 22 alfanuméricos, importes de transferencia con máximo dos decimales.
- Códigos de link: se sanean y la coincidencia con el sufijo de la URL se revalida en memoria, de modo que un comodín SQL no amplíe el resultado.
- Webhooks salientes: la URL se valida al registrarla **y en cada envío** (`url-segura`): solo HTTPS, sin credenciales, host que resuelva exclusivamente a IP pública (se rechazan loopback, redes privadas, CGNAT, link-local y metadata de la nube, y las IPv6 que embeben una IPv4 privada: mapeadas `::ffff:`, compatibles, NAT64 `64:ff9b::/96` y 6to4 `2002::/16`; las direcciones se comparan por grupos, porque `new URL` normaliza `::ffff:10.0.0.1` a `::ffff:a00:1`); no se siguen redirecciones y el timeout es de 5 s.
- Cuerpo de `/v1` limitado a 1 MB.

## 6. Integridad financiera

| Riesgo | Control |
|---|---|
| Cobrar un monto distinto del debido | Monto autoritativo desde la base; pagos parciales acotados al saldo, en centavos enteros. |
| Doble cobro por reintento o doble clic | `site_transaction_id` reclamado con `INSERT` único y retoma con `UPDATE` condicional; Payway rechaza un id repetido. |
| Cobro sin registro | Si la RPC falla tras el cobro, el intento queda `failed` con el `payway_payment_id` y la respuesta es `202 pending_reconciliation`. |
| Doble envío al banco | `originId` determinístico; antes de reenviar una reserva existente se consulta al banco. |
| Saldo negativo / fondos perdidos | Reserva previa al envío; liberación solo ante rechazo definitivo o ausencia confirmada en el banco; estado desconocido = fondos retenidos hasta conciliar. |
| Doble acreditación de PAY-IN | `idCoelsa` como clave idempotente; registro, asientos y saldo en una sola transacción SQL. |
| Reintento de transferencia vía API con otro monto | `409 IDEMPOTENCY_CONFLICT`. |
| Devolución duplicada | `devolucion_tomar` la entrega una sola vez; resultado incierto se resuelve por polling. |

Los montos a Payway se envían en centavos enteros (`Math.round(monto * 100)`).

## 7. Configuración segura

| Variable | Efecto en seguridad |
|---|---|
| `NODE_ENV=production` | Activa HSTS, oculta detalles de error, exige `CRON_SECRET` y `WEBHOOK_SECRET_PHRASE`, y deshabilita `/api/bdc/webhooks/simular`. |
| `PAYWAY_SIMULATE_ENABLED` | `POST /api/payway/simulate` registra pagos aprobados sin dinero real. En producción responde `404` salvo que valga `true`; fuera de producción está disponible por defecto. |
| `CORS_ALLOW_ANY` | Con `true` (valor por defecto) se refleja cualquier origen en `/api/*`. Para fijar una lista, usar `false` y `CORS_ALLOWED_ORIGINS`. `/v1` no usa CORS. |
| `API_SECRETS_KEY` | Sin ella se desactivan `/v1`, las llaves y los webhooks salientes (responden `503`). |
| `BDC_MODE` | `sandbox`, `homologacion` o `produccion`; define contra qué banco se opera. |

## 8. Buenas prácticas de operación

- **Credenciales en variables de entorno.** `SUPABASE_SERVICE_ROLE_KEY`, las credenciales de BDC y las claves de Payway se definen en `.env` (local) y en el panel del despliegue; `src/config/env.defaults.ts` solo aporta valores no secretos. Si falta una variable obligatoria, el arranque falla con un mensaje que la nombra.
- **Límite de tasa por instancia.** El contador vive en la memoria de cada proceso; con varias instancias conviene moverlo a un almacén compartido. La garantía contra el doble cobro es la idempotencia, que escala sin cambios.
- **IP del cliente.** Se toma de `cf-connecting-ip`, `x-forwarded-for` o `x-real-ip`; el despliegue debe quedar detrás de un proxy de confianza que sobrescriba esas cabeceras.
- **Webhooks salientes.** La URL se valida al registrarla y en cada envío; para un blindaje adicional se puede fijar la IP resuelta en la conexión.
- **Consulta de titulares.** `GET /api/bdc/accounts/info/:address` está disponible para cualquier sesión del portal, porque se usa para validar destinatarios.
- **Rutas operativas.** Un único `CRON_SECRET` protege varias rutas operativas de `/api/bdc`; conviene rotarlo con la misma disciplina que una credencial.
