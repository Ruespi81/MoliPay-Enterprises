-- ============================================================================
-- 1015_comercio_banderas_cliente_select.sql
--
-- El portal del cliente necesita leer las banderas (métodos de pago) de sus
-- propios comercios para poder mostrarlas al generar un link de pago.
--
-- La migración de hardening 20261010000000_security_rls_hardening.sql reemplazó
-- la policy abierta "authenticated_all_comercio_banderas" por una solo-admin,
-- dejando al cliente sin acceso. Esto restaura la lectura, pero acotada a los
-- comercios del cliente logueado (por legajo o por email de usuario).
-- ============================================================================

drop policy if exists "comercio_banderas_cliente_select" on public.comercio_banderas;

create policy "comercio_banderas_cliente_select"
  on public.comercio_banderas
  for select
  to authenticated
  using (
    exists (
      select 1
        from public.comercios c
       where c.id = comercio_banderas.comercio_id
         and (
           c.legajo = public.legajo_de_sesion()
           or lower(c.usuario) = lower(auth.email())
         )
    )
  );
