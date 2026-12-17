-- Corrección captura de leads como usuario normal (tienda)
-- Idempotente. Correr completo en Supabase > SQL Editor > Run.
-- No borra leads ni usuarios. Deja el estado final correcto aunque las
-- migraciones anteriores se hayan corrido en otro orden o falte alguna
-- de las de leads/permisos (requiere que ya existan stores/profiles/leads/
-- lead_events de la instalación base).
--
-- Causa que corrige: la política SELECT de leads usaba lead_visible(id),
-- una función que vuelve a consultar public.leads. En la captura la app
-- hace INSERT ... RETURNING (.select().single()), y esa función puede no
-- ver todavía la fila recién insertada, por lo que Postgres rechaza con
-- "new row violates row-level security policy for table leads" aunque el
-- INSERT en sí estaba permitido. Aquí SELECT/UPDATE evalúan directo las
-- columnas de la fila (created_by), sin re-consultar la tabla. También se
-- eliminan TODAS las políticas previas de leads/lead_events (incluida
-- cualquier restrictiva o vieja por sucursal con otro nombre) y se recrean
-- solo las finales, y se normaliza profiles.activo/rol.

begin;

-- 1) profiles.activo: existe, sin nulos, default true.
alter table public.profiles add column if not exists activo boolean;
update public.profiles set activo = true where activo is null;
alter table public.profiles alter column activo set default true;
alter table public.profiles alter column activo set not null;

-- Rol normalizado (espacios/mayúsculas) para que mi_rol() coincida exacto.
update public.profiles
   set rol = lower(btrim(rol))
 where rol is not null
   and lower(btrim(rol)) in ('admin','tienda','seguimiento','consulta')
   and rol is distinct from lower(btrim(rol));

-- 2) Columnas de autoría de leads/eventos.
alter table public.leads
  add column if not exists created_by uuid references auth.users(id) on delete set null;
alter table public.leads alter column created_by set default auth.uid();
alter table public.leads add column if not exists creado_por_nombre text;
alter table public.lead_events add column if not exists autor_nombre text;
alter table public.lead_events
  add column if not exists created_by uuid references auth.users(id) on delete set null;
create index if not exists idx_leads_created_by on public.leads(created_by);

-- 3) Funciones de rol (perfil activo obligatorio).
create or replace function public.mi_rol()
returns text language sql stable security definer set search_path = public as $$
  select lower(btrim(rol)) from public.profiles
   where id = auth.uid() and activo is true;
$$;
create or replace function public.mi_tienda()
returns text language sql stable security definer set search_path = public as $$
  select tienda from public.profiles
   where id = auth.uid() and activo is true;
$$;
create or replace function public.nombre_perfil(p_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nombre, email) from public.profiles where id = p_id;
$$;
-- Se conservan para lead_events/actividad (ahí el lead ya existe); las
-- políticas de la propia tabla leads ya NO las usan (ver paso 5).
create or replace function public.lead_visible(p_lead_id uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_rol text := public.mi_rol(); v_creador uuid;
begin
  if p_lead_id is null or v_rol is null then return false; end if;
  select created_by into v_creador from public.leads where id = p_lead_id;
  if not found then return false; end if;
  return v_rol in ('admin','seguimiento','consulta')
      or (v_rol = 'tienda' and v_creador = auth.uid());
end; $$;
create or replace function public.lead_gestionable(p_lead_id uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_rol text := public.mi_rol(); v_creador uuid;
begin
  if p_lead_id is null or v_rol is null then return false; end if;
  select created_by into v_creador from public.leads where id = p_lead_id;
  if not found then return false; end if;
  return v_rol in ('admin','seguimiento')
      or (v_rol = 'tienda' and v_creador = auth.uid());
end; $$;

revoke all on function public.mi_rol(), public.mi_tienda(),
  public.nombre_perfil(uuid), public.lead_visible(uuid),
  public.lead_gestionable(uuid) from public;
grant execute on function public.mi_rol(), public.mi_tienda(),
  public.nombre_perfil(uuid), public.lead_visible(uuid),
  public.lead_gestionable(uuid) to authenticated, service_role;

-- 4) Triggers de leads: created_by forzado, evento "creado", proteger
--    creador en update. Se retira el trigger/función viejos que bloqueaban
--    estatus a tienda (proteger_campos_tienda).
create or replace function public.forzar_created_by()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.created_by := auth.uid();
    new.creado_por_nombre := coalesce(public.nombre_perfil(new.created_by), new.creado_por_nombre);
  elsif new.creado_por_nombre is null or btrim(new.creado_por_nombre) = '' then
    new.creado_por_nombre := public.nombre_perfil(new.created_by);
  end if;
  return new;
end; $$;
drop trigger if exists trg_leads_created_by on public.leads;
create trigger trg_leads_created_by before insert on public.leads
  for each row execute function public.forzar_created_by();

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

create or replace function public.proteger_creador_lead()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and public.mi_rol() is distinct from 'admin' then
    new.created_by := old.created_by;
    new.creado_por_nombre := old.creado_por_nombre;
  elsif new.created_by is distinct from old.created_by and new.created_by is not null then
    new.creado_por_nombre := coalesce(public.nombre_perfil(new.created_by), new.creado_por_nombre);
  end if;
  return new;
end; $$;
drop trigger if exists trg_leads_proteger_tienda on public.leads;
drop trigger if exists trg_leads_proteger_creador on public.leads;
create trigger trg_leads_proteger_creador before update on public.leads
  for each row execute function public.proteger_creador_lead();
drop function if exists public.proteger_campos_tienda();

create or replace function public.llenar_autor_nombre_evento_lead()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.created_by := auth.uid(); end if;
    if auth.uid() is not null or new.autor_nombre is null or btrim(new.autor_nombre) = '' then
      new.autor_nombre := coalesce(public.nombre_perfil(new.created_by), new.autor_nombre, new.autor);
    end if;
    new.autor := coalesce(nullif(btrim(new.autor), ''), new.autor_nombre);
  else
    if auth.uid() is not null and public.mi_rol() is distinct from 'admin' then
      new.created_by := old.created_by;
      new.autor_nombre := old.autor_nombre;
      new.autor := old.autor;
    elsif new.created_by is distinct from old.created_by and new.created_by is not null then
      new.autor_nombre := coalesce(public.nombre_perfil(new.created_by), new.autor_nombre);
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists trg_lead_events_autor_nombre on public.lead_events;
create trigger trg_lead_events_autor_nombre before insert or update on public.lead_events
  for each row execute function public.llenar_autor_nombre_evento_lead();

-- 5) Políticas finales: se borran TODAS las existentes en leads y
--    lead_events (permisivas viejas, restrictivas o con otro nombre) y se
--    recrean solo estas. SELECT/UPDATE de leads evalúan la fila directo.
alter table public.leads enable row level security;
alter table public.lead_events enable row level security;

do $$
declare p record;
begin
  for p in
    select policyname, tablename from pg_policies
     where schemaname = 'public' and tablename in ('leads','lead_events')
  loop
    execute format('drop policy if exists %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

-- Ver: admin/seguimiento/consulta todo; normal solo sus leads creados.
create policy leads_select on public.leads for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','consulta')
         or (public.mi_rol() = 'tienda' and created_by = auth.uid()));
-- Capturar eligiendo cualquier sucursal: admin/seguimiento/tienda.
-- created_by lo fuerza el trigger a quien captura.
create policy leads_insert on public.leads for insert to authenticated
  with check (public.mi_rol() in ('admin','seguimiento','tienda')
              and created_by = auth.uid());
-- Agregar información / cambiar estatus / solicitar eliminación:
-- admin/seguimiento todo; normal solo sus leads. Consulta nunca.
create policy leads_update on public.leads for update to authenticated
  using (public.mi_rol() in ('admin','seguimiento')
         or (public.mi_rol() = 'tienda' and created_by = auth.uid()))
  with check (public.mi_rol() in ('admin','seguimiento')
         or (public.mi_rol() = 'tienda' and created_by = auth.uid()));
-- Eliminar: solo admin.
create policy leads_delete on public.leads for delete to authenticated
  using (public.mi_rol() = 'admin');

create policy events_select on public.lead_events for select to authenticated
  using (public.lead_visible(lead_id));
create policy events_insert on public.lead_events for insert to authenticated
  with check (public.lead_gestionable(lead_id) and created_by = auth.uid());

-- 6) Grants (RLS sigue mandando; sin grant ni siquiera llega a la política).
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.leads, public.lead_events to authenticated;
grant select on public.profiles, public.stores to authenticated;

commit;

-- ===== Diagnóstico (solo lectura) =====
-- El usuario normal que captura debe salir rol='tienda' y activo=true.
-- Si sale otro rol, activo=false o no sale, corrige su perfil como admin
-- (sección Usuarios o supabase/corregir-usuario-normal-tienda.sql) y que
-- cierre sesión y vuelva a entrar. Deben quedar solo 4 políticas en leads
-- (leads_select/insert/update/delete) y 2 en lead_events.
select 'perfil' as tipo,
       email || ' | rol=' || coalesce(rol,'(nulo)')
             || ' | tienda=' || coalesce(tienda,'(sin tienda)')
             || ' | activo=' || activo::text as detalle
  from public.profiles
union all
select 'politica',
       tablename || '.' || policyname || ' | ' || cmd
             || ' | permissive=' || permissive
  from pg_policies
 where schemaname = 'public' and tablename in ('leads','lead_events')
order by tipo, detalle;
