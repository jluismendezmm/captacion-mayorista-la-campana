-- Captación Mayorista La Campana — esquema Supabase
-- Ejecutar completo en Supabase > SQL Editor

create extension if not exists pgcrypto;

create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  nombre text unique not null,
  activa boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.stores (nombre) values
  ('Agua Santa'),('Atenas'),('Araucarias'),('Banderilla'),('Bugambilias'),
  ('Campo de Tiro'),('Central'),('Centro'),('Cristal'),('Ébano'),
  ('Jardines'),('Poeta'),('Rotonda'),('San Bruno'),('Sauces'),('Sumidero')
on conflict (nombre) do nothing;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  nombre text,
  rol text not null constraint profiles_rol_check check (rol in ('admin','tienda','seguimiento','consulta')),
  tienda text references public.stores(nombre),
  created_at timestamptz not null default now(),
  constraint tienda_requerida check (rol <> 'tienda' or tienda is not null)
);

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  nombre text not null,
  telefono text not null unique check (telefono ~ '^[0-9]{10}$'),
  negocio text not null,
  tipo_negocio text check (tipo_negocio in ('Taquería','Restaurante','Cocina económica','Tienda/Abarrotes','Panadería/Reposterías','Otro')),
  productos text,
  preferencia_contacto text check (preferencia_contacto in ('Llamada','WhatsApp','Mensaje de texto')),
  horario_preferencia text,
  tienda_origen text not null references public.stores(nombre),
  colaborador text not null,
  origen_captacion text check (origen_captacion in ('En tienda-papeleta','En tienda-digital','Página web','WhatsApp','Otro')),
  folio text,
  consentimiento boolean not null default false,
  estado text not null default 'Nuevo' check (estado in ('Nuevo','Contactado','Cotización enviada','Cliente mayorista','No contesta','No interesado')),
  proxima_accion text,
  proxima_fecha date,
  notas text,
  created_by uuid references auth.users(id) default auth.uid(),
  eliminacion_solicitada boolean not null default false,
  eliminacion_motivo text,
  eliminacion_solicitada_por text,
  eliminacion_solicitada_at timestamptz
);

create table if not exists public.lead_events (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  created_at timestamptz not null default now(),
  tipo text not null,
  descripcion text not null,
  autor text,
  created_by uuid references auth.users(id)
);

create index if not exists idx_leads_tienda on public.leads(tienda_origen);
create index if not exists idx_leads_estado on public.leads(estado);
create index if not exists idx_leads_created on public.leads(created_at desc);
create index if not exists idx_leads_created_by on public.leads(created_by);
create index if not exists idx_events_lead on public.lead_events(lead_id, created_at desc);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;

drop trigger if exists trg_leads_updated on public.leads;
create trigger trg_leads_updated before update on public.leads
  for each row execute function public.set_updated_at();

-- Evento "creado" automático al insertar un lead (también para rol tienda,
-- que ya no puede insertar eventos directamente).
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

-- created_by forzado al usuario que captura (nadie captura a nombre de otro).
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

-- Funciones de rol (security definer para evitar recursión en RLS)
create or replace function public.mi_rol()
returns text language sql stable security definer set search_path = public as $$
  select rol from public.profiles where id = auth.uid();
$$;
create or replace function public.mi_tienda()
returns text language sql stable security definer set search_path = public as $$
  select tienda from public.profiles where id = auth.uid();
$$;

-- Protección: tienda no cambia estatus ni el creador del lead.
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

alter table public.stores enable row level security;
alter table public.profiles enable row level security;
alter table public.leads enable row level security;
alter table public.lead_events enable row level security;

-- stores: lectura para usuarios autenticados
drop policy if exists stores_select on public.stores;
create policy stores_select on public.stores for select to authenticated using (true);

-- profiles: cada quien ve el suyo; admin ve y gestiona todos
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.mi_rol() = 'admin');
drop policy if exists profiles_admin on public.profiles;
create policy profiles_admin on public.profiles for all to authenticated
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');

-- leads por rol:
--   admin / seguimiento: ven y gestionan todo.
--   consulta: SOLO LECTURA de todo (no captura, no modifica, no elimina).
--   tienda (usuario normal): al capturar elige la sucursal que corresponde
--           (preseleccionada la de su perfil); ve y puede agregar información
--           a los leads de su sucursal asignada y a los que él capturó aunque
--           sean de otra sucursal (created_by = su usuario), pero NO elimina
--           ni cambia estatus: solicita la eliminación al admin con motivo.
--   Eliminar leads: SOLO admin (aprueba la solicitud).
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
-- Eliminar: solo admin (con o sin solicitud previa de la tienda).
drop policy if exists leads_delete on public.leads;
create policy leads_delete on public.leads for delete to authenticated
  using (public.mi_rol() = 'admin');

-- lead_events: lectura según visibilidad del lead; inserción de notas y
-- solicitud de eliminación: admin, seguimiento y tienda (su sucursal o
-- leads que él capturó).
-- El evento "creado" lo inserta el trigger. Consulta no inserta nada.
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
