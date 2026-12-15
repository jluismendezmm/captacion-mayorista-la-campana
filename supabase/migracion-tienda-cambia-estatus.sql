-- Captación Mayorista La Campana — migración: el usuario normal (tienda)
-- SÍ puede cambiar el estatus de sus leads visibles.
-- Ejecutar completo en Supabase > SQL Editor > New snippet > Run.
-- Idempotente: se puede correr más de una vez, no borra leads.
--
-- Qué cambia: antes un trigger bloqueaba el cambio de estatus para el rol
-- tienda ("El estatus lo actualiza el equipo de seguimiento"). Ahora tienda
-- puede mover sus leads en el Kanban, con "Mover a" y en el detalle, solo
-- sobre leads visibles para él (su sucursal asignada + los que él capturó),
-- porque las políticas RLS de leads_update ya limitan eso.
-- Qué NO cambia: tienda sigue sin poder eliminar (solo admin elimina y
-- aprueba/rechaza solicitudes de eliminación) y consulta sigue solo lectura.

-- El trigger se conserva solo para proteger created_by (nadie se apropia
-- de un lead ajeno cambiando el creador); ya no bloquea el estatus.
create or replace function public.proteger_campos_tienda()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.mi_rol() = 'tienda' then
    new.created_by = old.created_by;
  end if;
  return new;
end; $$;
drop trigger if exists trg_leads_proteger_tienda on public.leads;
create trigger trg_leads_proteger_tienda before update on public.leads
  for each row execute function public.proteger_campos_tienda();

-- Reafirmar políticas (por si alguna quedó distinta): tienda actualiza solo
-- sus leads visibles; eliminar sigue siendo solo del admin.
drop policy if exists leads_update on public.leads;
create policy leads_update on public.leads for update to authenticated
  using (public.mi_rol() in ('admin','seguimiento')
         or (public.mi_rol() = 'tienda'
             and (tienda_origen = public.mi_tienda() or created_by = auth.uid())))
  with check (public.mi_rol() in ('admin','seguimiento')
         or (public.mi_rol() = 'tienda'
             and (tienda_origen = public.mi_tienda() or created_by = auth.uid())));
drop policy if exists leads_delete on public.leads;
create policy leads_delete on public.leads for delete to authenticated
  using (public.mi_rol() = 'admin');
