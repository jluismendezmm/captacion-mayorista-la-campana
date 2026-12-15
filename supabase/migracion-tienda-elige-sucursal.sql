-- Captación Mayorista La Campana — migración: usuario normal (tienda) elige sucursal
-- Pegar completo en Supabase > SQL Editor > New snippet > Run.
-- Idempotente: se puede correr más de una vez. No borra leads ni usuarios.
--
-- Cambio de alcance: el rol tienda elige al capturar la sucursal que
-- corresponde (preseleccionada la de su perfil). Para que después pueda ver
-- y agregar información a ese lead aunque sea de otra sucursal, tienda ve y
-- edita: (a) los leads de su sucursal asignada y (b) los leads que él mismo
-- capturó (created_by = su usuario). Sigue SIN eliminar (solo admin) y SIN
-- cambiar el estatus del pipeline (trigger de protección abajo).

-- 1) created_by se llena solo con el usuario que captura.
alter table public.leads
  add column if not exists created_by uuid references auth.users(id);
alter table public.leads
  alter column created_by set default auth.uid();
create index if not exists idx_leads_created_by on public.leads(created_by);

-- 2) Al insertar, created_by queda forzado al usuario autenticado
--    (nadie puede capturar "a nombre de otro" para quedarse con el lead).
create or replace function public.forzar_created_by()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.created_by = auth.uid();
  end if;
  return new;
end; $$;
drop trigger if exists trg_leads_created_by on public.leads;
create trigger trg_leads_created_by before insert on public.leads
  for each row execute function public.forzar_created_by();

-- 3) Protección: tienda no cambia estatus ni el creador del lead.
create or replace function public.proteger_campos_tienda()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.mi_rol() = 'tienda' then
    if new.estado is distinct from old.estado then
      raise exception 'El estatus lo actualiza el equipo de seguimiento.';
    end if;
    new.created_by = old.created_by;
  end if;
  return new;
end; $$;
drop trigger if exists trg_leads_proteger_tienda on public.leads;
create trigger trg_leads_proteger_tienda before update on public.leads
  for each row execute function public.proteger_campos_tienda();

-- 4) Políticas RLS actualizadas.
drop policy if exists leads_select on public.leads;
create policy leads_select on public.leads for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','consulta')
         or (public.mi_rol() = 'tienda'
             and (tienda_origen = public.mi_tienda() or created_by = auth.uid())));
drop policy if exists leads_insert on public.leads;
create policy leads_insert on public.leads for insert to authenticated
  with check (public.mi_rol() in ('admin','seguimiento','tienda'));
drop policy if exists leads_update on public.leads;
create policy leads_update on public.leads for update to authenticated
  using (public.mi_rol() in ('admin','seguimiento')
         or (public.mi_rol() = 'tienda'
             and (tienda_origen = public.mi_tienda() or created_by = auth.uid())))
  with check (public.mi_rol() in ('admin','seguimiento')
         or (public.mi_rol() = 'tienda'
             and (tienda_origen = public.mi_tienda() or created_by = auth.uid())));
-- Eliminar: sigue siendo solo admin.
drop policy if exists leads_delete on public.leads;
create policy leads_delete on public.leads for delete to authenticated
  using (public.mi_rol() = 'admin');

drop policy if exists events_select on public.lead_events;
create policy events_select on public.lead_events for select to authenticated
  using (exists (select 1 from public.leads l where l.id = lead_id
    and (public.mi_rol() in ('admin','seguimiento','consulta')
         or (public.mi_rol() = 'tienda'
             and (l.tienda_origen = public.mi_tienda() or l.created_by = auth.uid())))));
drop policy if exists events_insert on public.lead_events;
create policy events_insert on public.lead_events for insert to authenticated
  with check (exists (select 1 from public.leads l where l.id = lead_id
    and (public.mi_rol() in ('admin','seguimiento')
         or (public.mi_rol() = 'tienda'
             and (l.tienda_origen = public.mi_tienda() or l.created_by = auth.uid())))));
