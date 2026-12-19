# Seguridad de MoliPay-Enterprises

## 1. Principio rector

El navegador es un entorno no confiable. Todo control que importa se aplica en la base (RLS y RPC `SECURITY DEFINER`), en las Edge Functions o en `molipay-back`; las verificaciones del frontend (guardas de ruta, `OwnerOnly`, validaciones de formulario) existen para la experiencia de uso y no sustituyen a aquellas.

## 2. Autenticación y sesión

- **Supabase Auth** con correo y contraseña (`signInWithPassword`). La sesión aporta el JWT que usan Supabase y `molipay-back`.
- **Verificación de correo** obligatoria en el alta (`verificar-correo`).
- **2FA (MFA)**: el layout del portal no renderiza contenido hasta resolver el estado de MFA; si falla la consulta, bloquea (falla cerrado) y si corresponde presenta el desafío.
- **Caché de sesión**: `queryClient.clear()` al cerrar sesión o cambiar de usuario, y claves de consulta con el id del usuario, para que no se filtren datos entre sesiones.
- **Contraseñas del equipo**: mínimo 12 caracteres al aceptar una invitación.

## 3. Autorización

| Capa | Mecanismo |
|---|---|
| Datos | RLS por legajo: `legajo_de_sesion()` y la pertenencia al equipo determinan qué filas ve y modifica cada sesión. |
| Operaciones | RPC `SECURITY DEFINER` que validan identidad y reglas (`reservar_transferencia_bdc`, `crear_lote`, `team_*`, etc.). |
| Roles de equipo | `my_team_role`; la UI oculta pantallas de dinero a no titulares (`OwnerOnly`) y la base impone el permiso. |
| Rutas | `/app` redirige a `/login` sin sesión. Es una comodidad de navegación, no una frontera de seguridad. |
| Dinero y bancos | Solo `molipay-back` envía transferencias y cobra; el navegador pide con su JWT y el backend valida propiedad. |

## 4. Protección de datos

- **Tarjetas**: la tokenización la hace el SDK de Payway en el navegador; el PAN no llega a MoliPay. Al backend viajan el token, los 6 primeros dígitos y datos del titular.
- **Secretos**: el frontend solo conoce valores públicos (URL de Supabase, anon key, API key pública de Payway). La `service_role` existe únicamente en las Edge Functions y en `molipay-back`.
- **Documentos KYC**: se acceden por URL firmada (`doc-url`) con las políticas del solicitante.
- **Llaves de la API**: el secreto se muestra una vez; el servidor lo almacena cifrado.
- **Renderizado**: el código no usa `dangerouslySetInnerHTML`, `innerHTML`, `eval` ni `new Function`.

## 5. Edge Functions

| Función | Control |
|---|---|
| `crear-cliente`, `enviar/verificar-otp-transferencia`, `equipo-invitar`, `subir-documento`, `doc-url` | Exigen JWT; el titular o correo se toma del token, no del cuerpo. |
| `registrar-cliente`, `verificar-correo`, `reenviar-verificacion`, `equipo-aceptar` | Públicas por naturaleza (alta y verificación); operan con `service_role`. `verificar-correo` y `equipo-aceptar` consumen tokens de un solo uso. |

El OTP de transferencia se guarda con hash y la tabla `otp_transferencias` está aislada a nivel RLS.

## 6. Configuración

| Variable | Notas |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Públicas por diseño; la protección es RLS. |
| `VITE_PAYMENTS_API_URL`, `VITE_BDC_BACKEND_URL` | Hosts de `molipay-back`. Si faltan, el código usa hosts por defecto (ver `docs/DEVELOPMENT.md`): en un entorno que no sea producción conviene definirlos siempre. |
| `VITE_PAYWAY_SIMULATE` | Muestra el botón de simulación del checkout. Dejar sin definir en producción. |

## 7. Buenas prácticas de operación

- El frontend prellena una tarjeta de pruebas de Payway en el checkout (`isDevWithTestCard`) para facilitar pruebas con el comercio de homologación.
- Las comprobaciones de rol del lado del cliente son defensa en profundidad: cualquier cambio de permisos debe hacerse también en políticas y RPC.
- Los enlaces de checkout aceptan códigos públicos; la protección de un link es su código aleatorio y las reglas del backend (estado, vencimiento, métodos habilitados, monto).
