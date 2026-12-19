# Checklist de prueba manual

Recorrer después de cada fase las pantallas que tocó. Marcar lo que se probó.

## Sesión (todas las fases)
- [ ] Iniciar sesión, navegar y tocar "Salir": vuelve al login y al recargar `/app` no hay sesión.
- [ ] Usuario A inicia sesión y ve sus datos → sale → usuario B inicia sesión: no aparece nada de A.

## Fase 1 (MoliPay-Enterprises)
- [ ] Montos `$ 1.234,56`: Inicio, Historial, Destinatarios, Transferencias (incluido el resumen de impuestos).
- [ ] Comprobante de transferencia: texto para compartir, PNG descargado y PDF (CUIT/CVU solo dígitos).
- [ ] Descargas Excel: Inicio, Historial, Cobros (gestión, dashboard, lote), Links de pago (dashboard),
      Liquidaciones (detalle de lote, listado, adelanto), QR (dashboard), Subcuentas.
- [ ] Liquidaciones: CSV del detalle de un lote.
- [ ] Cobros nuevo: la plantilla Excel sigue saliendo con sus columnas (no se tocó).

## Fase 2 (MoliPay-Enterprises)
- [ ] Login, registro, recuperar y restablecer contraseña: mensajes de error en español.
- [ ] Onboarding (datos personales, empresa, KYC) y documentos firmados en "En proceso".
- [ ] API para desarrolladores: generar llaves, webhook y prueba; la "Base URL" mostrada es la correcta.
- [ ] Link de pago público (p/$code): pagar con tarjeta de prueba y simular.
- [ ] Reenvío de verificación de correo: si falla, el toast muestra el motivo real.

## Fase 3b (MoliPay-Enterprises: piloto session + accounts)
- [ ] Entrar a `/app` sin sesión (pestaña privada): redirige a `/login`.
- [ ] Con sesión: el encabezado muestra el nombre (de fantasía si tiene) y el email.
- [ ] Subcuentas: listado, totales (con 2 decimales), filtros, paginación.
- [ ] Crear, editar, pausar/reactivar y eliminar subcuenta; si la base rechaza, aparece el error (antes decía "listo").
- [ ] Transferencia entre subcuentas: montos "1.234,56" y "1234.56"; monto inválido y saldo insuficiente avisan;
      después de transferir se actualizan los saldos.
- [ ] Detalle de subcuenta: movimientos, totales de depósitos/retiros, Excel y PDF.
- [ ] Salir y entrar con otro usuario: no aparecen subcuentas del anterior.

## Fase 5a (MoliPay-Enterprises)
- [ ] Layout, encabezado y Salir funcionan igual.
- [ ] Confirmaciones de eliminar (subcuenta, lote de cobros, destinatario, producto, link, transferencia programada):
      nuevo formato, botón "Eliminar" en rojo, se cierra al confirmar.
- [ ] Detalle de subcuenta: abre como modal grande, Escape cierra, pausar/reactivar pide confirmación con el diálogo de la app.

## Enterprises ola 1 (auth, dashboard, historial, seguridad, mis comercios)
- [ ] Login: errores por campo; credenciales incorrectas; email sin confirmar muestra el recuadro y "Reenviar" funciona.
- [ ] Login de cliente activo entra a /app; registrado sin documentación va a datos personales; pendiente / en
      revisión / deshabilitado van a "en proceso".
- [ ] Registro PF y PJ: validaciones por campo, reglas de clave en vivo, términos obligatorios, alta ok.
- [ ] Recuperar: envía el mail. Restablecer desde el link del mail: valida el enlace UNA vez, cambia la clave; link
      viejo/usado muestra "Enlace no válido".
- [ ] Dashboard: saldo total, KPIs y cantidades de transacciones reales; gráfico por período; Excel y PDF.
- [ ] Historial: filtros (fechas, tipo, operación, subcuenta), búsquedas por texto (una consulta al dejar de
      escribir), paginación, `?subcuenta=` desde Subcuentas, detalle, comprobante PDF y compartir, Excel y PDF.
- [ ] Seguridad: cambiar clave (clave actual incorrecta marca el campo); 2FA TOTP muestra el QR real y activa con el
      código; "Cerrar todas las sesiones" pide confirmación y lleva al login; actividad de seguridad pagina.
- [ ] Mis comercios: lista, búsqueda, filtros por nivel y estado.

## Enterprises ola 2 (developers, onboarding)
- [ ] API e integraciones: generar y rotar llaves (pide confirmación; el secreto se muestra una vez y exige "Ya la
      guardé"), solicitar pase, IPs, webhook (solo HTTPS, al menos un evento), enviar prueba, rotar secreto, logs.
- [ ] Configuración de APIs: estado, "Solicitar habilitación" confirma y lleva a API e integraciones.
- [ ] Registro PF/PJ -> registro exitoso -> reenviar correo. Verificar correo desde el link (una sola vez).
- [ ] `/registro` y `/registro/empresa` redirigen al login con la pestaña de registro.
- [ ] Datos personales: valida por paso, CUIT de 11 dígitos, PEP; PJ sigue a datos de empresa y PF al KYC.
- [ ] Datos de empresa: validación, resumen, el CUIT provisorio 99… no se precarga.
- [ ] KYC: documentos ya cargados se ven; DNI, servicio y selfie obligatorios; domicilio; envío ok -> "en proceso".
- [ ] Un alta a medias de antes del refactor conserva sus datos. Otra cuenta en el mismo navegador NO los hereda.
- [ ] "En proceso": mensaje y botones por estado. Mi cuenta: estado y próximo paso.
