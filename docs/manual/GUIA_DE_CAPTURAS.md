# 📸 Guía de capturas — Manual de usuario del portal

Todo lo necesario para tomar las capturas de [`MANUAL_USUARIO.md`](MANUAL_USUARIO.md) de una sola vez y en orden, y después generar el PDF.

---

## 1. 🧰 Preparación del entorno

| Qué | Cómo |
|---|---|
| 🗄️ Base de datos | Proyecto Supabase **de pruebas** con el esquema aplicado (`molipay-admin/supabase/migrations`) |
| 💳 Backend | `cd molipay-back && bun run dev` → `http://localhost:3000` |
| 🏢 Portal | `cd MoliPay-Enterprises && bun run dev` → `http://localhost:5173` (con `VITE_PAYMENTS_API_URL=http://localhost:3000`) |
| 🛠️ Backoffice | Necesario para aprobar altas y acreditar: `cd molipay-admin && bun run dev` |
| 💠 Pagos | Payway **sandbox** (tarjeta de prueba prellenada en el checkout) y BDC en modo `sandbox` |
| 📧 Correo | Una bandeja real donde recibir verificaciones y códigos OTP (o revisar los correos en Supabase) |
| 🎭 Simulación | En desarrollo el botón **Simular pago** está disponible; sirve para tener ventas sin tarjeta real |

## 2. 👤 Cuentas que necesitas tener creadas

| Cuenta | Para qué capturas | Estado necesario |
|---|---|---|
| **A. Persona física nueva** | Registro, verificación, onboarding personal | Sin completar (para las capturas 01–03, 08–09) |
| **B. Empresa nueva** | Onboarding de empresa e integrantes | Sin completar (10–13) |
| **C. Empresa activada (titular)** | Todo el portal | **Activada**, con comercio y métodos de pago configurados |
| **D. Miembro de equipo** | Invitación y aceptación | Invitación pendiente (56–57) |
| **E. Pagador** | Checkout | No necesita cuenta |

> 💡 Para pasar de **Registrado** a **Activado**, usa el backoffice: *Usuarios → Revisar onboarding → Aprobar documentación → asignar CVU y comisión → Activar*.

## 3. 🧪 Datos de prueba que debes cargar antes

Carga estos datos en la **cuenta C** (nombres ficticios, nunca reales):

| Dato | Detalle sugerido |
|---|---|
| 🏦 **Subcuentas** | 3: *Operativa* (con saldo disponible, por ejemplo $250.000), *Recaudación* y *Sueldos* (una con saldo retenido) |
| 👥 **Destinatarios** | 3: *Proveedor Demo SA*, *Empleado Demo*, *Servicios Demo* con CBU/CVU de prueba |
| 💸 **Transferencias** | 1 enviada (comprobante), 1 programada a futuro, 1 borrador |
| 🔗 **Links de pago** | 4: uno *Activo* con productos, uno con **pagos parciales**, uno *Inactivo*, uno *Vencido* |
| 📦 **Productos** | 3 productos con nombre, cantidad y precio |
| 🛒 **Ventas** | 5 a 8 ventas aprobadas (use **Simular pago**) y al menos 1 rechazada, repartidas en 2–3 días |
| 📥 **Cobros masivos** | 1 lote creado con la plantilla (5 filas), 1 lote **en proceso** con algún cobro pagado |
| 🧾 **Liquidaciones** | Ventas que generen lotes *Programado*; 1 lote *Pendiente* o *Acreditado* (acreditar desde el backoffice); 1 adelanto *Oferta recibida* |
| 🧑‍💻 **API** | Acceso aprobado en Homologación, llaves generadas y 1 webhook de prueba (por ejemplo con un servicio de captura de webhooks) |
| 🔐 **Seguridad** | 2FA activada en la cuenta C (para capturar el desafío al iniciar sesión) y 2 sesiones abiertas |

## 4. 🎨 Reglas de estilo (para que todas se vean parejas)

| Regla | Valor |
|---|---|
| Resolución | **1440 × 900** (ventana del navegador con zoom 100 %) |
| Navegador | Chrome o Edge, ventana limpia, sin extensiones visibles ni favoritos |
| Tema | Claro |
| Idioma | Español |
| Formato | **PNG**, ancho final máximo 1600 px |
| Nombres | Exactamente los de la tabla (`img/NN-descripcion.png`) |
| Datos | Solo ficticios. Si aparece algo real (correo, CUIT, CBU), difumínalo |
| Resaltado | Recuadro **rojo** de 3 px sobre el botón o campo del paso; sin flechas ni textos sobre la imagen |
| Recorte | Captura la ventana de la app (sin barra del sistema); en modales, solo el modal con un poco de margen |
| Estado | Sin toasts a medias ni cargas en curso: espera a que la pantalla termine de cargar |

## 5. ✅ Lista de capturas

> ⭐ **Solo se capturan las 24 pantallas prioritarias** (con datos reales): 00, 04, 14, 16, 17, 22, 23, 24, 29, 30, 32, 33, 34, 42, 47, 48, 51, 53, 58, 60.
> Las demás filas de las tablas se dejan como referencia y **no se toman**: sus secciones se explican con texto (registro y alta, códigos por correo, cobros masivos, integraciones e-commerce, equipo y datos de ejemplo de Mi cuenta).

**Cómo leer la tabla:** *Ruta* = dónde está la pantalla; *Preparar* = estado o datos antes de capturar; *Resaltar* = qué recuadrar.

### 🧭 Navegación y acceso

| # | Archivo | Ruta / Pantalla | Preparar | Resaltar |
|---|---|---|---|---|
| 00 | `00-menu-lateral.png` | `/app` | Cuenta C, menú completo visible | — |
| 01 | `01-registro-formulario.png` | `/login` → *Crear cuenta* | Cuenta A, formulario con datos ficticios, casilla marcada | Botón **Registrarse** |
| 02 | `02-registro-exito.png` | `/registro/exito` | Justo después de registrarte | Mensaje **Correo enviado** |
| 03 | `03-correo-verificado.png` | `/verificar-correo?token=…` | Abrir el enlace del correo | **¡Correo verificado!** |
| 04 | `04-login.png` | `/login` | Pestaña *Iniciar sesión* | Botón **Iniciar sesión** |
| 05 | `05-login-2fa.png` | Tras el login (cuenta con 2FA) | Código sin completar | Campo **Código de verificación** |
| 06 | `06-recuperar-contrasena.png` | `/recuperar` | — | **Enviar enlace de recuperación** |
| 07 | `07-nueva-contrasena.png` | `/reset-password?…` | Abrir el enlace del correo de recuperación | **Cambiar contraseña** |

### 📝 Alta (onboarding)

| # | Archivo | Ruta / Pantalla | Preparar | Resaltar |
|---|---|---|---|---|
| 08 | `08-onboarding-datos-personales.png` | `/onboarding/datos-personales` | Cuenta A, campos completos | **Siguiente paso** |
| 09 | `09-onboarding-kyc.png` | `/onboarding/kyc` | Subir imágenes de ejemplo (DNI ficticio) | **Finalizar** |
| 10 | `10-onboarding-datos-empresa.png` | `/onboarding/datos-empresa` | Cuenta B, primera sección completa | Título de sección |
| 11 | `11-onboarding-integrantes.png` | `/onboarding/integrantes` | Una persona agregada, documento pendiente | Mensaje "Falta cargar su documento" |
| 12 | `12-onboarding-kyc-empresa.png` | `/onboarding/kyc` (empresa) | Documentos del representante | **Registrar empresa** |
| 13 | `13-onboarding-en-proceso.png` | `/onboarding/en-proceso` | Cuenta en estado *Registrado* | Estado y mensaje |

### 🏠 Dashboard y cuentas

| # | Archivo | Ruta | Preparar | Resaltar |
|---|---|---|---|---|
| 14 | `14-dashboard.png` | `/app` | Período *30 días* con ventas y movimientos | Tarjeta **Saldo total** |
| 15 | `15-dashboard-filtro-periodo.png` | `/app` | Abrir el filtro **Período** | **Hoy / 15 días / 30 días…** |
| 16 | `16-subcuentas-lista.png` | `/app/subcuentas` | 3 subcuentas | Botón **Nueva subcuenta** |
| 17 | `17-subcuenta-nueva.png` | Modal *Nueva subcuenta* | Datos de ejemplo | **Crear subcuenta** |
| 18 | `18-subcuenta-detalle.png` | Modal *Detalles de Subcuenta* | Subcuenta Operativa | **Mover fondos** |
| 19 | `19-subcuenta-transferir-entre.png` | Modal *Transferir entre subcuentas* | Origen y destino elegidos | **Transferir** |
| 20 | `20-destinatarios-lista.png` | `/app/destinatarios` | 3 destinatarios | Botón **Agregar destinatario** |
| 21 | `21-destinatario-nuevo.png` | Modal *Nuevo destinatario* | Datos de ejemplo, CBU válido | **Agregar destinatario** |

### 💸 Transferencias

| # | Archivo | Ruta | Preparar | Resaltar |
|---|---|---|---|---|
| 22 | `22-transferencias-panel.png` | `/app/transferencias` | Cuenta titular con saldo | Pestañas |
| 23 | `23-transferencia-formulario.png` | Pestaña *Transferencia única* | Destinatario validado (muestra titular y banco) | Botón **Validar** |
| 24 | `24-transferencia-resumen.png` | Resumen previo a confirmar | Monto de ejemplo | **Total a debitar de tu saldo** |
| 25 | `25-transferencia-otp.png` | Diálogo de verificación | Código sin completar | **Verificar y confirmar** |
| 26 | `26-transferencia-comprobante.png` | Pantalla de éxito | Transferencia terminada | **TXID** |
| 27 | `27-transferencia-programar.png` | Pestaña *Programar* | Fecha futura elegida | Campo de fecha y hora |
| 28 | `28-transferencias-programadas.png` | Pestaña *Transferencias programadas* | 1 programada | Acción de cancelar |

### 🔗 Links, cobros y e-commerce

| # | Archivo | Ruta | Preparar | Resaltar |
|---|---|---|---|---|
| 29 | `29-link-pago-dashboard.png` | `/app/link-pago/dashboard` | Con ventas aprobadas | **Total aprobado** |
| 30 | `30-link-nuevo-formulario.png` | Modal *Generar link de pago* | Productos seleccionados | **Generar link** |
| 31 | `31-link-metodos-pago.png` | Mismo modal, sección métodos | Métodos marcados + pagos parciales activado | **Permitir pagos parciales** |
| 32 | `32-links-lista.png` | `/app/link-pago/links` | 4 links (Activo, Inactivo, Vencido, parcial) | Columna **Estado** |
| 33 | `33-link-detalle.png` | Modal *Detalle del link de pago* | Link con pagos | Botón **Copiar** |
| 34 | `34-producto-nuevo.png` | Modal *Nuevo producto* | Datos de ejemplo | **Crear producto** |
| 35 | `35-cobros-gestion.png` | `/app/cobros/gestion` | 2 lotes en distintos estados | **Nuevo lote** |
| 36 | `36-cobros-parametros.png` | `/app/cobros/nuevo` (paso 1) | Formulario completo | **Medios de pago habilitados** |
| 37 | `37-cobros-carga-archivo.png` | Paso 2 | Archivo cargado: "5 registros válidos" | Zona de carga |
| 38 | `38-cobros-confirmacion.png` | Paso 3 | Resumen | **Crear lote** |
| 39 | `39-lote-detalle.png` | `/app/cobros/lote/…` | Cobros Pendiente/Pagado/Vencido | Acciones del lote |
| 40 | `40-ecommerce-integraciones.png` | `/app/ecommerce/integraciones` | Una plataforma habilitada | **HABILITAR** |
| 41 | `41-ecommerce-conectar.png` | Modal *Conectar {plataforma}* | Campos vacíos | **Conectar** |

### 🧾 Liquidaciones, historial y API

| # | Archivo | Ruta | Preparar | Resaltar |
|---|---|---|---|---|
| 42 | `42-liquidaciones-resumen.png` | `/app/liquidaciones` | Con lotes y un adelanto | Indicadores superiores |
| 43 | `43-liquidaciones-calendario.png` | Pestaña *Calendario de acreditaciones* | Fechas con importes | Fecha de acreditación |
| 44 | `44-liquidaciones-lotes.png` | Pestaña *Lotes de acreditación* | Lotes Programado y Acreditado | Columna **Estado** |
| 45 | `45-adelanto-solicitud.png` | Modal *Solicitar adelanto* | Operación y monto elegidos | **Solicitar adelanto** |
| 46 | `46-adelanto-detalle.png` | Modal de detalle | Adelanto con oferta | **Neto que se acredita en tu cuenta** |
| 47 | `47-historial-filtros.png` | `/app/historial` | Filtros desplegados, resultados visibles | Filtro **Operación** |
| 48 | `48-historial-comprobante.png` | Modal *Comprobante de transacción* | Una transferencia | **Descargar comprobante** |
| 49 | `49-api-habilitacion.png` | `/app/api-config` | Módulo sin solicitar | **Solicitar habilitación** |
| 50 | `50-api-llaves.png` | `/app/api` | Modal con llaves recién generadas (datos de prueba) | **Ya la guardé** |
| 51 | `51-api-webhook.png` | `/app/api` (tarjeta webhook) | URL y eventos marcados, prueba exitosa | **Enviar prueba** |
| 52 | `52-api-documentacion.png` | `/app/api-docs` | Acceso aprobado, sección *Autenticación* | Menú de secciones |

### 🔒 Seguridad, cuenta y checkout

| # | Archivo | Ruta | Preparar | Resaltar |
|---|---|---|---|---|
| 53 | `53-seguridad-2fa.png` | `/app/seguridad` | 2FA activa | Badge **Activa** |
| 54 | `54-seguridad-sesiones.png` | `/app/seguridad` | 2 sesiones | **Este dispositivo** |
| 55 | `55-seguridad-equipo.png` | `/app/seguridad` | 1 integrante activo y 1 pendiente | **Invitar** |
| 56 | `56-equipo-invitar.png` | Modal *Invitar usuario* | Datos de ejemplo | **Enviar invitación** |
| 57 | `57-equipo-aceptar.png` | `/equipo/aceptar?…` | Abrir el enlace de invitación | Campos de contraseña |
| 58 | `58-mi-cuenta.png` | `/app/cuenta` | Cuenta C | **Guardar cambios** |
| 59 | `59-mi-cuenta-cvu.png` | `/app/cuenta` (Información de CVU) | CVU asignado | **Descargar constancia (PDF)** |
| 60 | `60-checkout-formulario.png` | `/p/<código>` | Link activo, método tarjeta, datos de prueba | Botón **Pagar $** |
| 61 | `61-checkout-aprobado.png` | `/p/<código>` | Pago aprobado | **Comprobante** |

## 6. 🔁 Orden recomendado para ahorrar tiempo

1. **Sin sesión:** 04, 06, 01–03, 07 (cuenta A) y 10–13 (cuenta B).
2. **Con la cuenta C (todo cargado):** 00, 14–21, 22–28, 29–41, 42–48, 49–52, 53–59.
3. **Checkout:** 60–61 (en otra ventana, sin sesión).
4. **Equipo:** 56–57 al final, porque requiere abrir el correo de invitación.

## 7. 🧾 Control de calidad

Antes de generar el PDF verifica, para cada imagen:

- [ ] Nombre exacto y formato PNG.
- [ ] Sin datos reales ni credenciales visibles.
- [ ] Pantalla completamente cargada y sin mensajes a medias.
- [ ] El elemento del paso está resaltado y legible.
- [ ] Mismo tema y resolución que las demás.

## 8. 📄 Generar el PDF

Cuando las imágenes estén en `docs/manual/img/`, ejecuta desde la raíz del workspace:

```bash
node docs/manual-tools/build-manual.mjs MoliPay-Enterprises/docs/manual/MANUAL_USUARIO.md --pdf
```

Genera `MANUAL_USUARIO.html` (con las imágenes incrustadas) y, con `--pdf`, `MANUAL_USUARIO.pdf`. Las capturas que falten aparecen como un recuadro "Captura pendiente" con su nombre. Detalles en [`../../../docs/manual-tools/README.md`](../../../docs/manual-tools/README.md).
