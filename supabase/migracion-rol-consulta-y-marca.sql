-- ============================================================
-- Migración: rol "consulta" (solo lectura), tienda que captura y
-- agrega información sin poder eliminar, y solicitud de
-- eliminación con aprobación del administrador.
-- Captación Mayorista La Campana — 15 de diciembre de 2026
--
-- Cómo aplicar: Supabase > SQL Editor > New snippet,
-- pegar TODO este archivo y dar Run. Es idempotente:
-- se puede correr más de una vez sin romper nada y NO borra leads.
--
-- Resultado por rol:
--   admin       : ve y gestiona todo; ÚNICO que puede eliminar.
--                 Aprueba (elimina) o rechaza las solicitudes.
--   seguimiento : ve todo y gestiona pipeline/notas; NO elimina.
--   consulta    : SOLO LECTURA de toda la información.
--                 No captura, no edita, no cambia estado,
--                 no agrega notas, no elimina, no importa.
--   tienda      : captura leads de su tienda, ve los de su tienda
--                 y puede agregar información (editar/completar
--                 campos y notas), pero NO elimina lo ya capturado:
--                 usa "Solicitar eliminación" con motivo obligatorio
--                 y el admin decide.
-- ============================================================

-- 1) Permitir el rol 'consulta' en profiles
alter table public.profiles drop constraint if exists profiles_rol_check;
alter table public.profiles
  add constraint profiles_rol_check
  check (rol in ('admin','tienda','seguimiento','consulta'));

-- 2) Columnas de solicitud de eliminación en leads
alter table public.leads add column if not exists eliminacion_solicitada boolean not null default false;
alter table public.leads add column if not exists eliminacion_motivo text;
alter table public.leads add column if not exists eliminacion_solicitada_por text;
alter table public.leads add column if not exists eliminacion_solicitada_at timestamptz;

-- 3) Evento "creado" automático al insertar un lead (historial).
create or replace function public.registrar_evento_creacion()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.lead_events (lead_id, tipo, descripcion, autor, created_by)
  values (new.id, 'creado',
          'Lead captado en ' || new.tienda_origen || ' por ' || new.colaborador,
          new.colaborador, new.created_by);
  return new;
end; $$;
drop trigger if exists trg_leads_creado on public.leads;
create trigger trg_leads_creado after insert on public.leads
  for each row execute function public.registrar_evento_creacion();

-- 4) Políticas RLS de leads
drop policy if exists leads_select on public.leads;
create policy leads_select on public.leads for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','consulta')
         or (public.mi_rol() = 'tienda' and tienda_origen = public.mi_tienda()));

-- Capturar: admin, seguimiento y tienda (solo su tienda). Consulta no.
drop policy if exists leads_insert on public.leads;
create policy leads_insert on public.leads for insert to authenticated
  with check (public.mi_rol() in ('admin','seguimiento')
         or (public.mi_rol() = 'tienda' and tienda_origen = public.mi_tienda()));

-- Agregar información / editar: admin, seguimiento y tienda (su tienda).
-- Incluye marcar eliminacion_solicitada con motivo.
drop policy if exists leads_update on public.leads;
create policy leads_update on public.leads for update to authenticated
  using (public.mi_rol() in ('admin','seguimiento')
         or (public.mi_rol() = 'tienda' and tienda_origen = public.mi_tienda()))
  with check (public.mi_rol() in ('admin','seguimiento')
         or (public.mi_rol() = 'tienda' and tienda_origen = public.mi_tienda()));

-- Eliminar: SOLO admin (permiso del administrador).
drop policy if exists leads_delete on public.leads;
create policy leads_delete on public.leads for delete to authenticated
  using (public.mi_rol() = 'admin');

-- 5) Políticas RLS de lead_events (historial y notas)
drop policy if exists events_select on public.lead_events;
create policy events_select on public.lead_events for select to authenticated
  using (exists (select 1 from public.leads l where l.id = lead_id
    and (public.mi_rol() in ('admin','seguimiento','consulta')
         or (public.mi_rol() = 'tienda' and l.tienda_origen = public.mi_tienda()))));

-- Notas y solicitud de eliminación: admin, seguimiento y tienda (su tienda).
drop policy if exists events_insert on public.lead_events;
create policy events_insert on public.lead_events for insert to authenticated
  with check (exists (select 1 from public.leads l where l.id = lead_id
    and (public.mi_rol() in ('admin','seguimiento')
         or (public.mi_rol() = 'tienda' and l.tienda_origen = public.mi_tienda()))));

-- ============================================================
-- Crear usuarios nuevos (después de crearlos en
-- Authentication > Users > Add user, con Auto Confirm User,
-- copiar su UUID y correr el insert que corresponda):
--
-- Usuario TIENDA (captura, agrega información, no elimina):
-- insert into public.profiles (id, email, nombre, rol, tienda) values
--   ('UUID-DEL-USUARIO', 'centro@ejemplo.com', 'Encargada Centro', 'tienda', 'Centro');
--
-- Usuario CONSULTA (solo lectura, ve todo):
-- insert into public.profiles (id, email, nombre, rol, tienda) values
--   ('UUID-DEL-USUARIO', 'consulta@ejemplo.com', 'Nombre Apellido', 'consulta', null);
-- ============================================================
