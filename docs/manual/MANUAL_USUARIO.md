<div align="center">

# 📘 Manual de usuario — Portal MoliPay

**Todo lo que necesitas para cobrar, transferir y gestionar tu cuenta**

</div>

> 📸 **Sobre las capturas:** cada paso marcado con `📸 Captura` indica la imagen que acompaña al texto. Guarda los archivos en `docs/manual/img/` con el nombre sugerido. Al final del manual hay una [lista de control de capturas](#-lista-de-control-de-capturas).

---

## 📚 Índice

1. [🧭 Antes de empezar](#1--antes-de-empezar)
2. [🔐 Crear tu cuenta y entrar](#2--crear-tu-cuenta-y-entrar)
3. [📝 Completar el alta (onboarding)](#3--completar-el-alta-onboarding)
4. [🏠 Dashboard](#4--dashboard)
5. [🏦 Subcuentas](#5--subcuentas)
6. [👥 Destinatarios](#6--destinatarios)
7. [💸 Transferencias](#7--transferencias)
8. [🔗 Links de pago y productos](#8--links-de-pago-y-productos)
9. [📥 Cobros masivos](#9--cobros-masivos)
10. [🛒 E-commerce](#10--e-commerce)
11. [🧾 Liquidaciones y adelantos](#11--liquidaciones-y-adelantos)
12. [🕘 Historial y comprobantes](#12--historial-y-comprobantes)
13. [🧑‍💻 API e integraciones](#13--api-e-integraciones)
14. [🔒 Seguridad y equipo](#14--seguridad-y-equipo)
15. [👤 Mi cuenta](#15--mi-cuenta)
16. [🛍️ Si vas a pagar un link (para tus clientes)](#16-️-si-vas-a-pagar-un-link-para-tus-clientes)
17. [❓ Preguntas frecuentes](#17--preguntas-frecuentes)
18. [📸 Lista de control de capturas](#-lista-de-control-de-capturas)

---

## 1. 🧭 Antes de empezar

### Qué es MoliPay
Una plataforma para **cobrar con tarjeta mediante links de pago**, tener **cuentas virtuales (CVU)**, **transferir dinero** y ver cuándo se acredita cada venta.

### Conceptos básicos

| Concepto | Qué significa |
|---|---|
| 🏦 **Subcuenta** | Una cuenta virtual con su propio CVU y saldo. Puedes tener varias (Operativa, Recaudación, Garantías, Sueldos). |
| 🔢 **CVU / CBU** | Número de 22 dígitos de tu cuenta. Lo usas para recibir transferencias. |
| 🔗 **Link de pago** | Una dirección que compartes con tu cliente para que pague con tarjeta. |
| 📦 **Lote de acreditación** | Agrupa las ventas que Payway te liquida el mismo día. Pasa de *Programado* a *Pendiente* y a *Acreditado*. |
| ⚡ **Adelanto** | Cobrar por anticipado una venta, con una tasa informada antes de aceptar. |
| 🙋 **Titular y equipo** | El **titular** opera todo. Los **integrantes del equipo** que invites tienen un alcance acotado (por ejemplo, las transferencias son solo del titular). |

### Quién puede usar qué
- **Personas físicas y empresas** usan el mismo portal. La sección **Mi cuenta** muestra datos personales o societarios según corresponda.
- **Equipo** (solo empresas): se gestiona en *Seguridad*.

### Navegación
El menú lateral reúne los módulos: **Dashboard**, **Historial**, **Transferir**, **Subcuentas**, **Link de pago** (Dashboard y Links), **E-commerce**, **Pago de servicios**, **Cobros masivos**, **Liquidaciones**, **Mi cuenta**, **Seguridad** y **Config. APIs Externas**. Los destinatarios se gestionan desde Transferir.

📸 **Captura:** `img/00-menu-lateral.png`

---

## 2. 🔐 Crear tu cuenta y entrar

### 2.1 Crear una cuenta
1. Entra al portal y abre la pestaña **Crear cuenta**.
2. Elige **Persona Física** o **Persona Jurídica**.
3. Completa: **Nombre**, **Apellido**, **Fecha de nacimiento**, **Correo electrónico**, **Contraseña** y **Confirmar contraseña**.
4. Marca **"He leído y acepto los Términos y Condiciones."**
5. Pulsa **Registrarse**.

**Requisitos de la contraseña:** mínimo 8 caracteres, una mayúscula, un número y un carácter especial (`!`, `/`, `+`, `-`, `.`).

**Validaciones que verás:** debes ser mayor de 18 años, la fecha no puede ser futura y las contraseñas deben coincidir.

### 2.2 Confirmar tu correo
1. Tras registrarte verás **"Registro exitoso"** y **"Correo enviado"**.
2. Abre el correo y pulsa el enlace de verificación.
3. Verás **"¡Correo verificado!"**.
4. Si no llegó, pulsa **Reenviar correo de verificación** en la pantalla de inicio de sesión.

### 2.3 Iniciar sesión
1. Abre **Iniciar sesión**.
2. Escribe **Correo electrónico** y **Contraseña**.
3. Pulsa **Iniciar sesión**.
4. Si activaste la verificación en dos pasos, escribe el **Código de verificación** de 6 dígitos de tu app de autenticación.

📸 **Captura:** `img/04-login.png`

### 2.4 Recuperar la contraseña
1. En el login, usa **¿Olvidaste tu contraseña?**.
2. Escribe tu correo y pulsa **Enviar enlace de recuperación**.
3. Abre el correo ("Revisá tu correo"), entra al enlace y define la **Nueva contraseña**; confírmala y pulsa **Cambiar contraseña**.

---

## 3. 📝 Completar el alta (onboarding)

Tras verificar tu correo, un asistente te guía por los datos que la normativa antilavado (UIF) exige. El avance se muestra como **Paso N de 3**.

### 3.1 Persona física
1. **Validación de datos personales:** género, nombre, apellido, nacionalidad, país de residencia, tipo y número de documento, CUIT/CUIL, ocupación, origen de fondos y la declaración de persona expuesta políticamente (PEP).
2. **Validación KYC:** sube **DNI frente**, **DNI dorso**, un **comprobante de domicilio** y una **selfie**, y completa tu dirección.
3. Pulsa **Finalizar**.

### 3.2 Empresa
1. **Datos generales de la empresa:** razón social, nombre de fantasía (opcional), tipo de identificación, tipo societario, domicilio legal, teléfono, organismo de inscripción, fecha de constitución, condición frente al IVA y número de Ingresos Brutos. Se organiza en tres secciones: *Datos de la empresa*, *Domicilio legal y contacto* e *Inscripción y datos impositivos*.
2. **Integrantes:** agrega a las personas, sus **beneficiarios** y la **documentación** (PDF o imagen de hasta 8 MB). Verás "Persona agregada. Falta cargar su documento." hasta subirlo y "Documento cargado" al terminar.
3. **Documentos del representante legal:** DNI frente y dorso, comprobante de domicilio y selfie.
4. Pulsa **Registrar empresa**.

### 3.3 Seguimiento del estado
La pantalla **En proceso** muestra en qué etapa estás:

| Estado | Qué significa |
|---|---|
| Pendiente de verificación de email | Falta confirmar tu correo |
| Registrado | Alta completa; el equipo de MoliPay revisa tu documentación |
| Preactivado | Documentación aprobada; falta la activación final |
| Activado | Tu cuenta está operativa |
| Suspendido / Deshabilitado | La cuenta no puede operar; contacta a soporte |

Cuando quedes activado, pulsa **Ir al dashboard**.

---

## 4. 🏠 Dashboard

Es tu pantalla de inicio: **"Estado de tu operación financiera"** con el indicador **Datos en vivo**.

### Qué verás
- **Saldo total de la cuenta**, con tu CVU y el monto retenido.
- **Depósitos del período**, **Retiros del período** y **Total de cuentas**.
- Gráficos **Movimientos diarios** (Depósitos, Link de pago, Retiros) e **Ingresos y retiros** por canal.

### Cómo usarlo
1. Elige el **Período**: **Hoy**, **15 días**, **30 días**, **60 días**, **90 días**, o un **Día** / **Rango** a medida.
2. Para llevarte los datos, pulsa **Excel** o **PDF** (verás "Excel descargado" o "PDF descargado").

> 💡 Si el saldo no coincidiera con tu libro de movimientos, el portal te mostrará un aviso para que lo concilies con soporte.

📸 **Captura:** `img/14-dashboard.png`

---

## 5. 🏦 Subcuentas

**Subcuentas** — *"Una cuenta madre, múltiples CVU. Gestiona fondos, responsables y límites."*

### Ver tus subcuentas
- Resumen superior: **Saldo total**, **Disponible**, **Retenido** y **Distribución del saldo** (qué porcentaje tiene cada subcuenta).
- Filtros: búsqueda por nombre o CVU, **Tipo** (Operativa, Recaudación, Garantías, Sueldos) y **Estado** (Activa, Pausada).
- Tabla: **Tipo** (por ejemplo *Individual · Operativa* o *Pool · Recaudación*), **Nombre / Identificador**, **CVU**, **Saldo**, **Límite diario**, **Estado** y **Acciones**. El icono junto al CVU lo copia al portapapeles.

📸 **Captura:** `img/16-subcuentas-lista.png`

### Crear una subcuenta
1. Pulsa **Nueva subcuenta**.
2. Completa **Nombre de la subcuenta**, **Apellido**, **Email**, **Tipo**, **Responsable** y, si quieres, **Límite diario de egreso (ARS)** (vacío = sin límite).
3. Pulsa **Crear subcuenta**. Verás "Subcuenta creada correctamente".

📸 **Captura:** `img/17-subcuenta-nueva.png`

### Acciones sobre una subcuenta
Desde el menú de acciones: **Ver detalle**, **Fondear / transferir**, **Copiar CVU**, **Ver historial**, **Configurar límites y responsable**, **Editar datos** y **Pausar subcuenta** / **Reactivar subcuenta**.

### Mover fondos entre tus subcuentas
1. Pulsa **Transferir entre subcuentas**.
2. Elige origen y destino (deben ser distintas), ingresa el monto y pulsa **Transferir**.
3. Verás "Transferencia interna por {monto} realizada".

### Eliminar una subcuenta
Pulsa **Eliminar subcuenta** y confirma. Si tiene saldo, primero transfiérelo a otra subcuenta.

---

## 6. 👥 Destinatarios

**Mis destinatarios** es tu agenda de contactos frecuentes para transferir más rápido. A la izquierda puedes filtrar por categoría (Proveedores, Empleados, Servicios y Favoritos) y arriba ves un resumen con el total de destinatarios, tus favoritos, tus subcuentas y tu saldo disponible.

> ℹ️ Esta sección se explica paso a paso; la agenda de cada empresa es distinta, por eso no se muestra una pantalla de ejemplo.

### Agregar un destinatario
1. Pulsa **Nuevo destinatario**. Para cargar varios de una vez, usa **Importar CSV**.
2. Completa **Nombre o razón social**, **Alias**, **Categoría** (Proveedor, Empleado, Servicios, Otro), **CBU / CVU / Alias** (22 dígitos, o un alias de 6 a 20 caracteres) y, opcionalmente, **CUIT/CUIL**.
3. MoliPay valida la cuenta con el banco. Si es válida, verás "Destinatario agregado a tu agenda".

### Usar tu agenda
- **Buscar** por nombre, alias o CBU y **Ordenar** por más usados, alfabético o recientes.
- **Transferir** abre un formulario rápido: elige **Subcuenta de origen**, **Monto (ARS)** y **Concepto**, y pulsa **Enviar transferencia**.
- **Eliminar de la agenda** quita al destinatario ("Destinatario eliminado de la agenda").

---

## 7. 💸 Transferencias

**Transferir** — *envíos inmediatos, programados y a CBU, CVU o alias.* Esta sección es **solo del titular de la cuenta**.

### Panel superior
**Disponible hoy**, **Enviado este mes**, **Programadas** y **Subcuentas**. El botón **Plantillas** (arriba a la derecha) guarda transferencias que repites con frecuencia.

📸 **Captura:** `img/22-transferencias-panel.png`

### Pestañas
**Transferencia única** · **Programar** · **Borradores** · **Transferencias programadas** · **Destinatarios frecuentes**

### 7.1 Enviar una transferencia única
1. Abre **Transferencia única**.
2. Escribe el **Destinatario (CBU/CVU/Alias)** y pulsa **Validar**. MoliPay muestra el titular, el banco y si la cuenta está activa.
3. Elige **Origen de fondos** (se muestra el saldo de cada subcuenta), ingresa el **Monto** (debajo verás tu saldo **Disponible**), la **Moneda** (ARS — Pesos Argentinos) y un **Concepto** (por ejemplo *Pago a proveedor*). Debajo tienes **Cancelar**, **Guardar borrador** y **Continuar**.
4. Pulsa **Continuar**. Verás **Revisa los datos antes de confirmar** con el **Origen**, **CBU Origen**, **Destinatario**, **CUIT**, **CBU/CVU Destino**, **Banco**, **Tipo de cuenta**, **Monto a enviar (recibe el destinatario)**, **Comisión**, **IVA**, **Total a debitar de tu saldo** y **Saldo restante estimado**. Si algo no es correcto, pulsa **Volver**.
5. Pulsa **Confirmar transferencia**. Se solicita una verificación en dos factores: te enviamos un código de 6 dígitos a tu correo.
6. En **Verificación de dos factores**, ingresa el código y pulsa **Verificar y confirmar** (si no llegó, **Reenviar**).
7. Al terminar verás el comprobante con el **TXID** de la operación.

📸 **Captura:** `img/23-transferencia-formulario.png` · `img/24-transferencia-resumen.png`

**Mensajes frecuentes**

| Mensaje | Qué hacer |
|---|---|
| "Ingresa un monto válido mayor a 0" | Revisa el importe |
| "Saldo insuficiente en la subcuenta de origen" | Elige otra subcuenta o ingresa un monto menor (el total incluye comisión e impuestos) |
| "Falta destinatario validado" | Pulsa **Validar** antes de continuar |
| "Selecciona una subcuenta de origen" | Elige el origen |

> ⏳ Si el banco todavía no confirmó la operación, verás un aviso con el **TXID**: tus fondos quedan retenidos y se acreditan o liberan automáticamente al resolverse.

### 7.2 Programar una transferencia
1. Abre **Programar**, completa los datos como en una transferencia única y elige fecha y hora de envío.
2. Guarda. Verás "Transferencia programada".
3. En **Transferencias programadas** puedes editarla ("Transferencia programada actualizada") o cancelarla (**¿Cancelar transferencia programada?**).

### 7.3 Borradores
Guarda una transferencia a medias como **Borrador** ("Borrador guardado") y retómala después. Para borrarla, confirma **¿Eliminar borrador?**.

### 7.4 Destinatarios frecuentes
Desde esta pestaña eliges un destinatario de tu agenda y cargas sus datos en el formulario ("Destinatario cargado").

---

## 8. 🔗 Links de pago y productos

### 8.1 Dashboard de link de pago
**Dashboard · Link de pago** — *"Cobros hechos con tus links de pago"*.
- Período: **Hoy**, **15 días**, **30 días**, **60 días**, **90 días**.
- Indicadores: **Total aprobado**, **Transacciones totales**, **Pendientes**, **Rechazadas**, **Reembolsos**, **Tasa de conversión** y **Ticket promedio**.
- Gráficos de estado de transacciones, ventas aprobadas por día, montos y volumen por link.
- Exporta con **Excel** o **PDF**.

📸 **Captura:** `img/29-link-pago-dashboard.png`

### 8.2 Crear un link de pago
1. Abre **Links de pago** y pulsa **Generar link**.
2. Completa:
   - **Comercio** (si tienes más de uno).
   - **Productos del catálogo (opcional)**: marca los productos y sus cantidades. Verás "Productos seleccionados: N - $total".
   - Si no usas productos: **Concepto** y **Monto**.
   - **Permitir pagos parciales**: tu cliente podrá pagar una parte.
   - **Métodos de pago permitidos**.
   - **Fecha de expiración** y **Estado**.
   - **Referencia interna** (por ejemplo `FACT-0034`) y **Observaciones (opcional)**.
3. Pulsa **Generar link**. Verás "Link generado con éxito".

📸 **Captura:** `img/30-link-nuevo-formulario.png`

### 8.3 Compartir y seguir tus links
La tabla muestra **ID**, **Comercio**, **Descripción**, **Estado**, **Monto total**, **Fecha de expiración**, **Pagos** y el **Link de pago**.
- **Copiar** copia la dirección ("Link copiado"). En el detalle (**Detalle del link de pago**) ves la dirección completa y los botones **Copiar enlace**, **Editar** y **Compartir**, además de ID, Estado, Monto total, Pagos, Creado, Expira, Comercio, Métodos de pago, Productos, Referencia, Observaciones y Pagos parciales.
- **Ver detalle**, **Editar** (estado, referencia, vencimiento, observaciones, métodos y pagos parciales) y **Eliminar** (confirma **¿Eliminar link de pago?**).

| Estado | Significado |
|---|---|
| 🟢 Activo | Acepta pagos |
| ⚪ Inactivo | No acepta pagos |
| 🔴 Vencido | Pasó su fecha de expiración |

📸 **Captura:** `img/32-links-lista.png` · `img/33-link-detalle.png`

### 8.4 Productos
1. En **Productos** pulsa **Producto**.
2. Completa **Nombre del producto**, **Cantidad**, **Precio ($)** y **Descripción (opcional)**. Nombre y precio son obligatorios.
3. Pulsa **Crear producto** ("Producto creado"). Puedes **Editar** o **Eliminar** cuando quieras, y buscar con **Buscar producto**.

📸 **Captura:** `img/34-producto-nuevo.png`

---

## 9. 📥 Cobros masivos

Genera cobros recurrentes (expensas, cuotas) a muchos deudores a la vez: un link de pago, código QR o CBU por cada uno.

> ℹ️ Esta sección se explica paso a paso, con la descripción de cada campo y de las columnas del archivo, para que puedas seguirla con tu propio lote.

### 9.1 Ver tus lotes
En **Gestión**: filtros por nombre/ID/período y por fechas. La tabla muestra **Nombre**, **Fecha creación**, **Finalización**, **Estado**, **Progreso**, **Pagos**, **Parciales**, **Pend.**, **Monto total**, **Cobrado** y **Por cobrar**.

Estados: Cargado / Pendiente · En proceso · Finalizado · Pausado · Eliminado · Con error / requiere atención.

### 9.2 Crear un lote
1. Pulsa **Nuevo lote**. El asistente tiene tres pasos: **Parámetros generales**, **Carga de CSV** y **Confirmación**.
2. **Parámetros:** **Nombre del lote** (ej. `Expensas Abril 2026`), **Período**, **Día de pago** (1 a 31), **Tasa de interés (%)**, **1er vencimiento** (obligatorio), **2do** y **3er vencimiento** (opcionales) y **Medios de pago habilitados** (Transferencia, Tarjeta de crédito, Tarjeta de débito, Código QR).
3. **Carga del archivo:** pulsa **Descargar plantilla** para obtener el modelo y complétalo. Arrastra el archivo (acepta `.csv`, `.xlsx` y `.xls`). Verás "{n} registros válidos cargados".
4. **Confirmación:** revisa el resumen y pulsa **Crear lote**.

### 9.3 Columnas del archivo

| Columna | ¿Obligatoria? |
|---|---|
| `tipo_entidad`, `id_entidad`, `sub_entidad` | ✅ |
| `identificacion_usuario` | ✅ |
| `monto` (mayor a 0) | ✅ |
| `descripcion`, `email`, `periodo_facturacion`, `id_unico_beneficiario` | Opcionales |
| `fecha_vencimiento_1`, `_2`, `_3`, `tasa_interes` | Opcionales |
| `medios_de_pago`, `pagos_parciales_habilitado` | Opcionales |

> 💡 **Consejo:** usa la plantilla en formato Excel (`.xlsx`). Es el formato más seguro cuando las descripciones llevan comas.

### 9.4 Seguir y administrar un lote
Abre **Ver detalle** para ver cada cobro (**Descripción**, **Monto**, **Pagado**, **Entidad**, **Usuario**, **Vencimientos**, **Medios**, **Estado** y **Link**) y **Copiar link** / **Abrir link**. Estados de cada cobro: Pendiente, Pagado, Pago parcial, Vencido, Error.

Acciones según el estado del lote: **Iniciar lote**, **Pausar**, **Reanudar**, **Regenerar links**, **Eliminar** (**¿Eliminar lote?**: los links dejan de funcionar) y **Exportar Excel**.

---

## 10. 🛒 E-commerce

### 10.1 Dashboard
**Dashboard · E-commerce** — *"Ventas de tu tienda online integrada con MoliPay"*. Tiene los mismos indicadores y gráficos que el dashboard de link de pago.

### 10.2 Productos
Gestiona el catálogo de tu tienda igual que en [Productos](#84-productos).

### 10.3 Integraciones

> ℹ️ Las plataformas disponibles y los pasos para conectarlas se detallan a continuación.
**E-commerce** — *"Gestiona las integraciones de pago para tu tienda online."*
1. Revisa las **Capacidades de integración** (API RESTful, Webhooks, Seguridad, Compatibilidad).
2. En **Integraciones de E-commerce** verás las plataformas disponibles: Shopify, WooCommerce, Magento, PrestaShop, VTiger, Tiendanube, Mercado Shops, Sellix, BigCommerce, OpenCart, Wix Stores y Ecwid.
3. Pulsa **HABILITAR** en la plataforma que uses.
4. En **Conectar {plataforma}** ingresa tu **API Key** y, si lo necesitas, la **Webhook URL (opcional)**. Pulsa **Conectar** ("{plataforma} conectada correctamente").
5. Para pausarla usa **DESHABILITAR**.

---

## 11. 🧾 Liquidaciones y adelantos

**Liquidaciones** — *lo que te falta cobrar, lo que tienes por acreditar y el calendario de acreditaciones.*

### 11.1 Indicadores
**Pendiente de acreditación**, **Próxima acreditación**, **Saldo disponible** y **Adelanto a descontar** (con el monto disponible para adelanto).

### 11.2 Pestañas
| Pestaña | Para qué |
|---|---|
| **Calendario de acreditaciones** | Cuándo llega cada pago |
| **Adelantos** | Tus solicitudes de adelanto |
| **Lotes de acreditación** | Fecha, bandera, bruto, descuentos, compensaciones, neto acreditado y estado |
| **Lotes de venta** | Ventas, rechazos, bruto vendido, por bandera y cobro estimado |
| **Contracargos** | Reclamos de compradores sobre tus ventas |
| **Comisiones** | Detalle de lo que se descuenta |

También verás los **Impuestos aplicables a tu comercio**. Con **PDF** descargas un resumen.

📸 **Captura:** `img/42-liquidaciones-resumen.png`

### 11.3 Solicitar un adelanto
1. Pulsa **Solicitar adelanto**.
2. Elige la **Operación a adelantar**, ingresa el **Monto a adelantar** (hasta el máximo que indica el portal) y, si quieres, un **Motivo (opcional)**.
3. Marca que aceptas la tasa y el monto a recibir, y pulsa **Solicitar adelanto**.
4. MoliPay te envía una oferta. Al aceptarla verás "Oferta aceptada. MoliPay va a acreditar el neto en tu cuenta." Si ya no te interesa, puedes cancelarla ("Adelanto cancelado correctamente").

**Estados del adelanto:** Solicitado → Oferta recibida → Aceptado → Depositado → Descontado (o Cancelado / Rechazado).

En el detalle verás **Monto solicitado**, **Plazo**, **Monto aprobado**, **Tasa**, **Descuento**, **Neto que se acredita en tu cuenta** y **Falta descontar**.

---

## 12. 🕘 Historial y comprobantes

### Vista
Arriba eliges **Cuenta principal** (consolidado de la cuenta madre) o **Por subcuenta**.

### Filtrar
- **Fecha** (inicio y fin).
- **Tipo:** Ingreso, Egreso, Comisión, Impuesto, Interés, Reverso.
- **Operación:** Transferencias, Depósitos, Retiros, Cobros con Tarjeta, Cobros con QR, Pagos con QR, Liquidación de lote, Acreditación de lote, Adelantos, Ajustes de saldo.
- **Subcuenta.**
- **CBU / CVU**, **CUIT**, **TXID / N° de operación** y **Nombre destino** para buscar una operación puntual.

Arriba verás **Ingresos del período**, **Egresos del período**, **Neto** y **Pendientes / Rechazados**, y a la derecha de los filtros la cantidad de líneas encontradas.

### Ver un comprobante
En cada fila: **Ver detalle de la operación**, **Ver todas las líneas de esta operación**, **Descargar comprobante** y **Compartir comprobante**. El comprobante incluye **Desde**, **Hacia**, **N° de operación**, **Referencia**, **Comisión**, **IVA** y **Monto debitado**.

### Exportar
**Excel** y **PDF** descargan lo filtrado. Si el período es muy extenso, el portal te pedirá acotarlo.

📸 **Captura:** `img/47-historial-filtros.png` · `img/48-historial-comprobante.png`

---

## 13. 🧑‍💻 API e integraciones

Conecta tu sistema con MoliPay.

### 13.1 Habilitar el módulo
1. Entra a **Configuración de APIs Externas**.
2. Pulsa **Solicitar habilitación**, cuéntanos qué sistema integrarás (opcional) y pulsa **Enviar solicitud**.
3. MoliPay revisa y aprueba. Verás el estado: **Solicitud en revisión** → **Homologación**.
4. Cuando termines tus pruebas, pulsa **Solicitar pase a producción**; el estado pasa por **Pase a producción en revisión** hasta **Producción**.

### 13.2 Generar tus llaves
1. En **API e integraciones**, elige el ambiente (**Homologación** o **Producción**).
2. Pulsa **Generar llaves de …**.
3. Se muestran tu **API Key (X-MoliPay-ApiKey)** y tu **Secret Key (firma HMAC)** **una sola vez**, en una ventana que se cierra con **Ya la guardé**. Cópialas a un lugar seguro: no se vuelven a mostrar.
4. En la tarjeta de tu ambiente ves la fecha de creación y el botón **Rotar claves**. Al rotar, la clave anterior deja de funcionar al instante; te recomendamos rotarlas cada 90 días.

### 13.3 Avisos automáticos (webhooks)
1. En **Avisos automáticos (webhooks)**, escribe la **URL de tu servidor (HTTPS)**.
2. Elige los eventos: **Cobro aprobado**, **Cobro rechazado**, **Transferencia acreditada**, **Lote acreditado**, **Contracargo notificado**, **Contracargo resuelto**.
3. Deja marcado **Activo** y pulsa **Guardar** ("Webhook guardado"). El estado del webhook (por ejemplo *Pendiente* hasta la primera prueba) y su secreto de firma `whsec_…` aparecen en la tarjeta.
4. Pulsa **Enviar prueba**: verás "Tu servidor respondió {código} en {ms} ms".
5. **Rotar secreto** genera uno nuevo.

📸 **Captura:** `img/51-api-webhook.png`

### 13.4 Endpoints, IPs permitidas y actividad
La sección **Qué podés hacer con la API** lista los endpoints habilitados para tu ambiente (consultar saldos y movimientos, crear y anular links de pago, ejecutar pagos, listar contracargos y transferencias salientes), con su método (GET, POST, DELETE). Más abajo, **Últimas llamadas de tu sistema** muestra cada llamada con su código de respuesta y su tiempo (verde = salió bien, rojo = rechazada).

En **IPs permitidas** puedes restringir el acceso (vacío = cualquier IP) y pulsar **Guardar IPs**. Arriba verás tus **Llamadas del último mes**, cuántas **Salieron bien**, el **Tiempo de respuesta** y los **Avisos automáticos activos**.

### 13.5 Documentación
**Ver documentación** abre la guía técnica: **Inicio rápido**, **Ambientes**, **Autenticación**, **Respuestas y errores**, **Límites y seguridad** y **Webhooks**. Se habilita cuando MoliPay aprueba tu acceso.

---

## 14. 🔒 Seguridad y equipo

### 14.1 Cambiar la contraseña
Ingresa **Contraseña actual**, **Nueva contraseña** y **Repetir contraseña** y pulsa **Actualizar contraseña**.

### 14.2 Verificación en dos pasos (2FA)
1. Pulsa **Activar con app de autenticación** y escanea el código con tu app (Google Authenticator, Authy…).
2. Ingresa el **Código de verificación** para confirmar. El estado pasa a **Activa**.
3. Puedes **Agregar otro dispositivo (respaldo)**, **Quitar este dispositivo** o **Desactivar** la verificación.

📸 **Captura:** `img/53-seguridad-2fa.png`

### 14.3 Sesiones activas
Verás tus dispositivos (el actual figura como **Este dispositivo**). Puedes **Cerrar sesión** en uno, **Cerrar las demás** o **Cerrar todas**, y definir el **tiempo de inactividad** en minutos.

### 14.4 Equipo (empresas)
1. Pulsa **Invitar**.
2. Escribe el **Nombre completo** y el **Email** y pulsa **Enviar invitación**.
3. La persona recibe un correo, abre el enlace (**/equipo/aceptar**), crea su contraseña y entra.
4. En la tarjeta de equipo ves su estado (**Activa** / **Pendiente**) y puedes **Cancelar invitación** o **Quitar**.

---

## 15. 👤 Mi cuenta

### Qué verás
> ℹ️ Mi cuenta reúne tus datos y los de tu empresa; el contenido exacto varía según seas persona física o jurídica.

- Indicadores: **Estado KYC**, **Transacciones mes** y **Antigüedad**.
- **Información del Usuario:** nombre, apellido, género, nacimiento, ocupación, fuente de fondos y PEP son editables; el correo y el CUIL/CUIT son de solo lectura.
- **Dirección:** dirección, ciudad, provincia y código postal.
- **Información de la Empresa** (empresas): nombre legal y comercial, tipo de sociedad, actividad principal, fecha de inscripción y teléfono. El CUIT lo modifica el equipo de MoliPay.
- **Información de CVU:** tu CVU y alias, y la **Constancia de CBU**.

### Cómo editar
1. Cambia los campos que necesites.
2. Pulsa **Guardar cambios** ("Cambios guardados").

### Descargar la constancia de CBU
Pulsa **Descargar constancia (PDF)** ("Constancia de CBU descargada").

📸 **Captura:** `img/58-mi-cuenta.png`

---

## 16. 🛍️ Si vas a pagar un link (para tus clientes)

Esta guía es para quien recibe un link de pago.

1. Abre el link que te enviaron. Verás el nombre del comercio y el **monto a pagar**.
2. Elige el **método de pago**.
3. Si pagas con tarjeta, completa **Titular de la tarjeta**, **Número de tarjeta**, **Vencimiento** (`MM/AA`), **CVV** y **Número de documento del titular**.
4. Escribe tu **Email para el comprobante**.
5. Si el link admite pagos parciales, puedes indicar cuánto pagar (se muestra el máximo).
6. Pulsa **Pagar $ monto**.
7. Verás **Pago aprobado** (o **Pago simulado** en entornos de prueba) con el **Comprobante**, **Fecha y hora**, **Método de pago**, **Referencia** y **Código de operación**.

📸 **Captura:** `img/60-checkout-formulario.png`

**Mensajes que puedes ver**

| Mensaje | Qué hacer |
|---|---|
| "Link vencido" | Pide un link nuevo al comercio |
| "Link inactivo" / "Link no encontrado" | Verifica la dirección o consulta al comercio |
| "Número de tarjeta inválido", "Vencimiento inválido (MM/AA)", "CVV inválido" | Revisa los datos |
| "La tarjeta no coincide con el medio de pago" | Elige el método que corresponde a tu tarjeta (por ejemplo Visa) |
| "Ese pago ya se está procesando" | Espera unos segundos; no se cobra dos veces |

> 🔒 Tus datos de tarjeta se tokenizan en tu navegador: MoliPay nunca almacena el número.

---

## 17. ❓ Preguntas frecuentes

**¿Por qué no veo Transferencias o no me deja operar?**
Las transferencias son del titular de la cuenta. Si eres parte del equipo, consulta al titular.

**¿Qué hago si me llegó el código de verificación vencido?**
Pulsa **Reenviar** para recibir uno nuevo.

**¿Cuándo se acredita una venta?**
Cada venta entra en un lote *Programado* y pasa a *Pendiente* cuando Payway la liquida y a *Acreditado* cuando se acredita en tu subcuenta Operativa. Consulta las fechas en **Liquidaciones → Calendario de acreditaciones**.

**¿Un pago aparece como pendiente?**
Estará *Pendiente* hasta que la pasarela lo confirme. Si pasan varias horas, contacta a soporte con el **Código de operación**.

**¿Perdí mi Secret Key de la API?**
Usa **Rotar claves** para generar un par nuevo.

**¿Cómo activo la verificación en dos pasos?**
En **Seguridad → Verificación en dos pasos**.

---

## 📸 Lista de control de capturas

> Se capturan solo las **24 pantallas prioritarias** con datos reales. El resto de las secciones se explica con texto.

| # | Archivo | Pantalla |
|---|---|---|
| 00 | `img/00-menu-lateral.png` | Menú lateral |
| 04–07 | `img/04-login.png`, `05-login-2fa.png`, `06-recuperar-contrasena.png`, `07-nueva-contrasena.png` | Acceso |
| 14–15 | `img/14-dashboard.png`, `15-dashboard-filtro-periodo.png` | Dashboard |
| 16–19 | `img/16-subcuentas-lista.png` … `19-subcuenta-transferir-entre.png` | Subcuentas |
| 22–28 | `img/22-transferencias-panel.png` … `28-transferencias-programadas.png` | Transferencias |
| 29–34 | `img/29-link-pago-dashboard.png` … `34-producto-nuevo.png` | Links y productos |
| 42–46 | `img/42-liquidaciones-resumen.png` … `46-adelanto-detalle.png` | Liquidaciones |
| 47–48 | `img/47-historial-filtros.png`, `48-historial-comprobante.png` | Historial |
| 49–52 | `img/49-api-habilitacion.png` … `52-api-documentacion.png` | API |
| 53–57 | `img/53-seguridad-2fa.png` … `57-equipo-aceptar.png` | Seguridad y equipo |
| 58–59 | `img/58-mi-cuenta.png`, `59-mi-cuenta-cvu.png` | Mi cuenta |
| 60 | `img/60-checkout-formulario.png` | Checkout |

**Recomendaciones para las capturas:** resolución 1440 × 900, tema claro, datos de prueba (nunca reales), recorta lo necesario y resalta con un recuadro el botón o campo del paso.
