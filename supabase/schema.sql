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
  activo boolean not null default true,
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
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  creado_por_nombre text,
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
  autor_nombre text,
  created_by uuid references auth.users(id) on delete set null
);

create index if not exists idx_leads_tienda on public.leads(tienda_origen);
create index if not exists idx_leads_estado on public.leads(estado);
create index if not exists idx_leads_created on public.leads(created_at desc);
create index if not exists idx_leads_created_by on public.leads(created_by);
create index if not exists idx_events_lead on public.lead_events(lead_id, created_at desc);
alter table public.leads add column if not exists creado_por_nombre text;
alter table public.lead_events add column if not exists autor_nombre text;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;

drop trigger if exists trg_leads_updated on public.leads;
create trigger trg_leads_updated before update on public.leads
  for each row execute function public.set_updated_at();

alter table public.profiles add column if not exists activo boolean not null default true;

-- ===== Permisos y visibilidad por rol =====
-- Reglas (Luis, 2026-12-17):
--   admin / seguimiento / consulta: ven TODOS los leads, tratos, tareas e
--     información hija (comentarios, documentos, historial, reuniones...).
--   consulta: solo lectura/descarga; no crea, no modifica, no comenta.
--   seguimiento: crea, comenta y modifica todo; NO elimina leads y NO
--     gestiona Usuarios (profiles solo lo escribe admin).
--   tienda (normal): solo ve leads creados por él (created_by = auth.uid(),
--     ya NO por sucursal), tratos creados por él / donde es responsable /
--     donde es participante, y tareas creadas por él / asignadas a él
--     (responsable) / vinculadas. Las subtareas heredan la visibilidad del
--     padre; si le asignan una subtarea ve también sus ancestros como
--     contexto (solo lectura: el contexto no se puede modificar ni se
--     pueden crear subtareas hermanas desde él), pero no las subtareas
--     hermanas. En tareas asignadas puede cambiar, pero no eliminar:
--     eliminar tarea solo admin o el creador de esa tarea.
--   Sin creador (created_by/creado_por nulo, p. ej. tras eliminar al
--     usuario): solo lo ven los roles totales hasta que admin reasigne.
--   Hijos (subtareas, comentarios, documentos, reuniones, productos,
--     participantes, historial y archivos de Storage) heredan la
--     visibilidad del padre.
-- Las funciones helper son security definer (dueño postgres, salta RLS)
-- para consultar las tablas sin recursión de políticas. mi_rol() devuelve
-- null si el perfil no existe o está inactivo (activo = false): un usuario
-- inactivo no ve ni escribe nada, aunque conserve sesión.

create or replace function public.mi_rol()
returns text language sql stable security definer set search_path = public as $$
  select lower(btrim(rol)) from public.profiles where id = auth.uid() and activo is true;
$$;
create or replace function public.mi_tienda()
returns text language sql stable security definer set search_path = public as $$
  select tienda from public.profiles where id = auth.uid() and activo is true;
$$;
-- Roles con visibilidad total (lectura de todo).
create or replace function public.es_rol_total()
returns boolean language sql stable security definer set search_path = public as $$
  select public.mi_rol() in ('admin','seguimiento','consulta');
$$;
-- Roles que crean/modifican todo (consulta queda fuera).
create or replace function public.puede_gestionar_todo()
returns boolean language sql stable security definer set search_path = public as $$
  select public.mi_rol() in ('admin','seguimiento');
$$;
create or replace function public.nombre_perfil(p_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nombre, email) from public.profiles where id = p_id;
$$;

-- Lead visible: roles totales todo; tienda solo los que él creó.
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
-- Lead gestionable (escribir/comentar): admin/seguimiento todo; tienda los
-- suyos; consulta nunca.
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

-- Extrae el uuid de entidad de una ruta de Storage "<uuid>/<archivo>".
-- Devuelve null si la ruta no tiene ese formato (política deniega).
create or replace function public.uuid_desde_ruta(p_ruta text)
returns uuid language sql immutable as $$
  select case
    when p_ruta ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[^/]'
    then split_part(p_ruta, '/', 1)::uuid
    else null end;
$$;

-- Autor histórico como texto: al insertar, el autor se fuerza a auth.uid()
-- (nadie firma a nombre de otro) y autor_nombre se llena desde el perfil.
-- Así, si admin elimina al usuario de Auth, el contenido de negocio no se
-- borra: el uuid queda en null (FK on delete set null) y queda el nombre.
-- En update, quien no es admin no puede cambiar autor ni autor_nombre;
-- admin sí puede corregirlos (reasignación de huérfanos).
create or replace function public.llenar_autor_nombre_autor()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.autor_id := auth.uid(); end if;
    if auth.uid() is not null or new.autor_nombre is null or btrim(new.autor_nombre) = '' then
      new.autor_nombre := coalesce(public.nombre_perfil(new.autor_id), new.autor_nombre);
    end if;
  else
    if auth.uid() is not null and public.mi_rol() is distinct from 'admin' then
      new.autor_id := old.autor_id;
      new.autor_nombre := old.autor_nombre;
    elsif new.autor_id is distinct from old.autor_id and new.autor_id is not null then
      new.autor_nombre := coalesce(public.nombre_perfil(new.autor_id), new.autor_nombre);
    end if;
  end if;
  return new;
end; $$;
create or replace function public.llenar_autor_nombre_subido()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.subido_por := auth.uid(); end if;
    if auth.uid() is not null or new.autor_nombre is null or btrim(new.autor_nombre) = '' then
      new.autor_nombre := coalesce(public.nombre_perfil(new.subido_por), new.autor_nombre);
    end if;
  else
    if auth.uid() is not null and public.mi_rol() is distinct from 'admin' then
      new.subido_por := old.subido_por;
      new.autor_nombre := old.autor_nombre;
    elsif new.subido_por is distinct from old.subido_por and new.subido_por is not null then
      new.autor_nombre := coalesce(public.nombre_perfil(new.subido_por), new.autor_nombre);
    end if;
  end if;
  return new;
end; $$;
create or replace function public.llenar_autor_nombre_creado()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.creado_por := auth.uid(); end if;
    if auth.uid() is not null or new.autor_nombre is null or btrim(new.autor_nombre) = '' then
      new.autor_nombre := coalesce(public.nombre_perfil(new.creado_por), new.autor_nombre);
    end if;
  else
    if auth.uid() is not null and public.mi_rol() is distinct from 'admin' then
      new.creado_por := old.creado_por;
      new.autor_nombre := old.autor_nombre;
    elsif new.creado_por is distinct from old.creado_por and new.creado_por is not null then
      new.autor_nombre := coalesce(public.nombre_perfil(new.creado_por), new.autor_nombre);
    end if;
  end if;
  return new;
end; $$;
-- lead_events ya tenía "autor" (texto); se conserva y se suma autor_nombre.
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

revoke all on function public.mi_rol(), public.mi_tienda(), public.es_rol_total(),
  public.puede_gestionar_todo(), public.nombre_perfil(uuid),
  public.lead_visible(uuid), public.lead_gestionable(uuid),
  public.uuid_desde_ruta(text) from public;
grant execute on function public.mi_rol(), public.mi_tienda(), public.es_rol_total(),
  public.puede_gestionar_todo(), public.nombre_perfil(uuid),
  public.lead_visible(uuid), public.lead_gestionable(uuid),
  public.uuid_desde_ruta(text) to authenticated, service_role;

-- Evento "creado" automático al insertar un lead.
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

-- created_by forzado al usuario que captura (nadie captura a nombre de
-- otro) y creado_por_nombre histórico desde su perfil.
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

-- Solo admin puede cambiar el creador de un lead (reasignar huérfanos);
-- tienda/seguimiento conservan created_by y su nombre histórico. Si admin
-- reasigna a otro usuario, el nombre se actualiza; si lo deja en null, el
-- nombre anterior queda como histórico.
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

drop trigger if exists trg_lead_events_autor_nombre on public.lead_events;
create trigger trg_lead_events_autor_nombre before insert or update on public.lead_events
  for each row execute function public.llenar_autor_nombre_evento_lead();

alter table public.stores enable row level security;
alter table public.profiles enable row level security;
alter table public.leads enable row level security;
alter table public.lead_events enable row level security;

-- stores: lectura para cualquier rol activo.
drop policy if exists stores_select on public.stores;
create policy stores_select on public.stores for select to authenticated
  using (public.mi_rol() is not null);

-- profiles: directorio mínimo de lectura para cualquier rol activo (para
-- asignar responsables/participantes y resolver nombres); la gestión de
-- Usuarios (crear/editar/eliminar perfiles) es SOLO admin. RLS no puede
-- ocultar columnas: el directorio expone las columnas de profiles a roles
-- activos; no guardar datos sensibles en profiles.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (public.mi_rol() is not null);
drop policy if exists profiles_admin on public.profiles;
drop policy if exists profiles_admin_insert on public.profiles;
create policy profiles_admin_insert on public.profiles for insert to authenticated
  with check (public.mi_rol() = 'admin');
drop policy if exists profiles_admin_update on public.profiles;
create policy profiles_admin_update on public.profiles for update to authenticated
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');
drop policy if exists profiles_admin_delete on public.profiles;
create policy profiles_admin_delete on public.profiles for delete to authenticated
  using (public.mi_rol() = 'admin');

-- leads: ver según lead_visible (tienda solo los creados por él, ya no por
-- sucursal; al capturar sigue eligiendo la sucursal que corresponde).
-- Capturar: admin/seguimiento/tienda. Modificar (incl. estatus y solicitud
-- de eliminación con motivo): quien lo gestiona. Eliminar: SOLO admin.
-- OJO: SELECT/UPDATE evalúan las columnas de la fila directo, NO
-- lead_visible(id)/lead_gestionable(id): esas funciones re-consultan
-- public.leads y en un INSERT ... RETURNING (captura con
-- .select().single()) pueden no ver la fila recién insertada, rechazando
-- la captura del usuario normal con error de RLS. lead_visible/
-- lead_gestionable se conservan para lead_events/actividad.
drop policy if exists leads_select on public.leads;
create policy leads_select on public.leads for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','consulta')
         or (public.mi_rol() = 'tienda' and created_by = auth.uid()));
drop policy if exists leads_insert on public.leads;
create policy leads_insert on public.leads for insert to authenticated
  with check (public.mi_rol() in ('admin','seguimiento','tienda')
              and created_by = auth.uid());
drop policy if exists leads_update on public.leads;
create policy leads_update on public.leads for update to authenticated
  using (public.mi_rol() in ('admin','seguimiento')
         or (public.mi_rol() = 'tienda' and created_by = auth.uid()))
  with check (public.mi_rol() in ('admin','seguimiento')
         or (public.mi_rol() = 'tienda' and created_by = auth.uid()));
drop policy if exists leads_delete on public.leads;
create policy leads_delete on public.leads for delete to authenticated
  using (public.mi_rol() = 'admin');

-- lead_events: heredan la visibilidad del lead. Notas/solicitud: quien
-- gestiona el lead, firmando a su nombre. El evento "creado" lo inserta el
-- trigger. Sin update/delete: el historial es inmutable vía RLS (solo se
-- borra en cascada al eliminar el lead, que es solo admin).
drop policy if exists events_select on public.lead_events;
create policy events_select on public.lead_events for select to authenticated
  using (public.lead_visible(lead_id));
drop policy if exists events_insert on public.lead_events;
create policy events_insert on public.lead_events for insert to authenticated
  with check (public.lead_gestionable(lead_id) and created_by = auth.uid());

-- ===== Proyectos (gestión de tareas) =====
-- (profiles ya es directorio de lectura para roles activos; ver arriba)

create table if not exists public.project_statuses (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  color text not null default '#1b4da1' check (color ~ '^#[0-9a-fA-F]{6}$'),
  orden int not null default 0,
  es_final boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.project_statuses (nombre, color, orden, es_final) values
  ('Pendiente',   '#64748b', 1, false),
  ('En curso',    '#1b4da1', 2, false),
  ('Bloqueada',   '#dc2626', 3, false),
  ('En revisión', '#f59e0b', 4, false),
  ('Completada',  '#16a34a', 5, true)
on conflict (nombre) do nothing;

create table if not exists public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  descripcion text,
  detalles text,
  status_id uuid not null references public.project_statuses(id) on delete restrict,
  responsable_id uuid references public.profiles(id) on delete set null,
  etiquetas text[] not null default '{}',
  fecha_inicio date,
  fecha_fin date,
  progreso int not null default 0 check (progreso between 0 and 100),
  completada boolean not null default false,
  parent_id uuid references public.project_tasks(id) on delete cascade,
  creado_por uuid references public.profiles(id) on delete set null default auth.uid(),
  creado_por_nombre text,
  orden int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (parent_id is null or parent_id <> id),
  check (fecha_inicio is null or fecha_fin is null or fecha_fin >= fecha_inicio)
);

create table if not exists public.project_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.project_tasks(id) on delete cascade,
  autor_id uuid references public.profiles(id) on delete set null default auth.uid(),
  autor_nombre text,
  texto text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.project_history (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.project_tasks(id) on delete cascade,
  autor_id uuid references public.profiles(id) on delete set null default auth.uid(),
  autor_nombre text,
  campo text not null,
  valor_anterior text,
  valor_nuevo text,
  descripcion text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.project_attachments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.project_tasks(id) on delete cascade,
  nombre text not null,
  ruta text not null unique,
  tipo text,
  tamano bigint,
  subido_por uuid references public.profiles(id) on delete set null default auth.uid(),
  autor_nombre text,
  comentario text,
  created_at timestamptz not null default now()
);

create index if not exists idx_project_tasks_status on public.project_tasks(status_id, orden);
create index if not exists idx_project_tasks_parent on public.project_tasks(parent_id);
create index if not exists idx_project_tasks_responsable on public.project_tasks(responsable_id);
create index if not exists idx_project_tasks_creado_por on public.project_tasks(creado_por);
create index if not exists idx_project_comments_task on public.project_comments(task_id, created_at);
create index if not exists idx_project_history_task on public.project_history(task_id, created_at desc);
create index if not exists idx_project_attachments_task on public.project_attachments(task_id, created_at desc);
alter table public.project_tasks add column if not exists creado_por_nombre text;
alter table public.project_comments add column if not exists autor_nombre text;
alter table public.project_history add column if not exists autor_nombre text;
alter table public.project_attachments add column if not exists autor_nombre text;

-- updated_at automático
drop trigger if exists trg_project_statuses_updated on public.project_statuses;
create trigger trg_project_statuses_updated before update on public.project_statuses
  for each row execute function public.set_updated_at();
drop trigger if exists trg_project_tasks_updated on public.project_tasks;
create trigger trg_project_tasks_updated before update on public.project_tasks
  for each row execute function public.set_updated_at();

-- creado_por forzado a quien crea la tarea.
create or replace function public.forzar_creado_por_tarea()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.creado_por := auth.uid();
    new.creado_por_nombre := coalesce(public.nombre_perfil(new.creado_por), new.creado_por_nombre);
  elsif new.creado_por_nombre is null or btrim(new.creado_por_nombre) = '' then
    new.creado_por_nombre := public.nombre_perfil(new.creado_por);
  end if;
  return new;
end; $$;
drop trigger if exists trg_project_tasks_creador on public.project_tasks;
create trigger trg_project_tasks_creador before insert on public.project_tasks
  for each row execute function public.forzar_creado_por_tarea();

-- Tarea gestionable por tienda: él o un ancestro es suyo (creador o
-- responsable). Hereda hacia abajo: si le asignan/creó la tarea padre,
-- gestiona también las subtareas. El contexto hacia arriba (ancestros de
-- una subtarea asignada) NO es gestionable.
create or replace function public.tarea_gestionable(p_tarea_id uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_rol text := public.mi_rol(); v_resultado boolean;
begin
  if p_tarea_id is null or v_rol is null then return false; end if;
  if v_rol in ('admin','seguimiento') then
    return exists (select 1 from public.project_tasks where id = p_tarea_id);
  end if;
  if v_rol <> 'tienda' then return false; end if;
  with recursive ancestros as (
    select t.id, t.parent_id, t.creado_por, t.responsable_id, array[t.id] as ruta
    from public.project_tasks t where t.id = p_tarea_id
    union all
    select p.id, p.parent_id, p.creado_por, p.responsable_id, a.ruta || p.id
    from public.project_tasks p
    join ancestros a on p.id = a.parent_id
    where not p.id = any (a.ruta)
  )
  select exists (select 1 from ancestros
                 where creado_por = auth.uid() or responsable_id = auth.uid())
    into v_resultado;
  return coalesce(v_resultado, false);
end; $$;

-- Tarea visible por tienda: gestionable, o contexto (algún descendiente es
-- suyo: ve los ancestros de su subtarea, sin ver subtareas hermanas).
-- NOTA de orden en schema.sql: esta primera versión no incluye el vínculo
-- con tratos porque deals aún no existe; tras crear tratos se redefine
-- tarea_visible() sumando ese vínculo (ver sección de Tratos). En la
-- migración corren ambas y queda la definitiva.
create or replace function public.tarea_visible(p_tarea_id uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_rol text := public.mi_rol(); v_resultado boolean;
begin
  if p_tarea_id is null or v_rol is null then return false; end if;
  if v_rol in ('admin','seguimiento','consulta') then
    return exists (select 1 from public.project_tasks where id = p_tarea_id);
  end if;
  if v_rol <> 'tienda' then return false; end if;
  with recursive ancestros as (
    select t.id, t.parent_id, t.creado_por, t.responsable_id, array[t.id] as ruta
    from public.project_tasks t where t.id = p_tarea_id
    union all
    select p.id, p.parent_id, p.creado_por, p.responsable_id, a.ruta || p.id
    from public.project_tasks p
    join ancestros a on p.id = a.parent_id
    where not p.id = any (a.ruta)
  ), descendientes as (
    select t.id, t.parent_id, t.creado_por, t.responsable_id, array[t.id] as ruta
    from public.project_tasks t where t.id = p_tarea_id
    union all
    select h.id, h.parent_id, h.creado_por, h.responsable_id, d.ruta || h.id
    from public.project_tasks h
    join descendientes d on h.parent_id = d.id
    where not h.id = any (d.ruta)
  ), relacionados as (
    select creado_por, responsable_id from ancestros
    union all
    select creado_por, responsable_id from descendientes
  )
  select exists (select 1 from relacionados
                 where creado_por = auth.uid() or responsable_id = auth.uid())
    into v_resultado;
  return coalesce(v_resultado, false);
end; $$;

create or replace function public.tarea_visible_ruta(p_ruta text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tarea_visible(public.uuid_desde_ruta(p_ruta));
$$;
create or replace function public.tarea_gestionable_ruta(p_ruta text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.tarea_gestionable(public.uuid_desde_ruta(p_ruta));
$$;

revoke all on function public.tarea_visible(uuid), public.tarea_gestionable(uuid),
  public.tarea_visible_ruta(text), public.tarea_gestionable_ruta(text) from public;
grant execute on function public.tarea_visible(uuid), public.tarea_gestionable(uuid),
  public.tarea_visible_ruta(text), public.tarea_gestionable_ruta(text)
  to authenticated, service_role;

-- Protección de tareas: solo admin cambia el creador; tienda solo puede
-- colgar/mover una tarea bajo un padre gestionable por él (no bajo el
-- contexto de solo lectura ni bajo tareas ajenas); sin ciclos de padre.
create or replace function public.proteger_tarea()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_padre uuid; v_guardia int := 0;
begin
  if tg_op = 'UPDATE' then
    if auth.uid() is not null and public.mi_rol() is distinct from 'admin' then
      new.creado_por := old.creado_por;
      new.creado_por_nombre := old.creado_por_nombre;
    elsif new.creado_por is distinct from old.creado_por and new.creado_por is not null then
      new.creado_por_nombre := coalesce(public.nombre_perfil(new.creado_por), new.creado_por_nombre);
    end if;
  end if;
  if new.parent_id is not null
     and (tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id) then
    if public.mi_rol() = 'tienda' and not public.tarea_gestionable(new.parent_id) then
      raise exception 'Solo puedes crear o mover subtareas bajo una tarea que gestionas';
    end if;
    v_padre := new.parent_id;
    while v_padre is not null and v_guardia < 1000 loop
      if v_padre = new.id then
        raise exception 'Una tarea no puede ser subtarea de sí misma ni de sus descendientes';
      end if;
      select parent_id into v_padre from public.project_tasks where id = v_padre;
      v_guardia := v_guardia + 1;
    end loop;
  end if;
  return new;
end; $$;
drop trigger if exists trg_project_tasks_proteger on public.project_tasks;
create trigger trg_project_tasks_proteger before insert or update on public.project_tasks
  for each row execute function public.proteger_tarea();

drop trigger if exists trg_project_comments_autor_nombre on public.project_comments;
create trigger trg_project_comments_autor_nombre before insert or update on public.project_comments
  for each row execute function public.llenar_autor_nombre_autor();
drop trigger if exists trg_project_history_autor_nombre on public.project_history;
create trigger trg_project_history_autor_nombre before insert or update on public.project_history
  for each row execute function public.llenar_autor_nombre_autor();
drop trigger if exists trg_project_attachments_autor_nombre on public.project_attachments;
create trigger trg_project_attachments_autor_nombre before insert or update on public.project_attachments
  for each row execute function public.llenar_autor_nombre_subido();


-- Historial automático de tareas: creación y cambios de campos clave.
create or replace function public.registrar_historial_tarea()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_autor uuid := auth.uid();
  v_estado_viejo text; v_estado_nuevo text;
  v_resp_viejo text; v_resp_nuevo text;
begin
  if tg_op = 'INSERT' then
    insert into public.project_history (task_id, autor_id, campo, descripcion)
    values (new.id, v_autor, 'creada',
      case when new.parent_id is null then 'Tarea creada: ' else 'Subtarea creada: ' end || new.titulo);
    if new.parent_id is not null then
      insert into public.project_history (task_id, autor_id, campo, valor_nuevo, descripcion)
      values (new.parent_id, v_autor, 'subtarea_agregada', new.titulo, 'Subtarea agregada: ' || new.titulo);
    end if;
    return new;
  end if;
  if old.status_id is distinct from new.status_id then
    select nombre into v_estado_viejo from public.project_statuses where id = old.status_id;
    select nombre into v_estado_nuevo from public.project_statuses where id = new.status_id;
    insert into public.project_history (task_id, autor_id, campo, valor_anterior, valor_nuevo, descripcion)
    values (new.id, v_autor, 'estado', v_estado_viejo, v_estado_nuevo,
      'Estado cambiado de "' || coalesce(v_estado_viejo,'-') || '" a "' || coalesce(v_estado_nuevo,'-') || '"');
  end if;
  if old.responsable_id is distinct from new.responsable_id then
    select coalesce(nombre,email) into v_resp_viejo from public.profiles where id = old.responsable_id;
    select coalesce(nombre,email) into v_resp_nuevo from public.profiles where id = new.responsable_id;
    insert into public.project_history (task_id, autor_id, campo, valor_anterior, valor_nuevo, descripcion)
    values (new.id, v_autor, 'responsable', v_resp_viejo, v_resp_nuevo,
      'Responsable cambiado a ' || coalesce(v_resp_nuevo,'sin asignar'));
  end if;
  if old.fecha_inicio is distinct from new.fecha_inicio or old.fecha_fin is distinct from new.fecha_fin then
    insert into public.project_history (task_id, autor_id, campo, valor_anterior, valor_nuevo, descripcion)
    values (new.id, v_autor, 'fechas',
      coalesce(old.fecha_inicio::text,'-') || ' a ' || coalesce(old.fecha_fin::text,'-'),
      coalesce(new.fecha_inicio::text,'-') || ' a ' || coalesce(new.fecha_fin::text,'-'),
      'Fechas actualizadas: ' || coalesce(new.fecha_inicio::text,'sin inicio') || ' a ' || coalesce(new.fecha_fin::text,'sin fin'));
  end if;
  if old.progreso is distinct from new.progreso then
    insert into public.project_history (task_id, autor_id, campo, valor_anterior, valor_nuevo, descripcion)
    values (new.id, v_autor, 'progreso', old.progreso::text || '%', new.progreso::text || '%',
      'Progreso actualizado a ' || new.progreso::text || '%');
  end if;
  if old.completada is distinct from new.completada then
    insert into public.project_history (task_id, autor_id, campo, valor_anterior, valor_nuevo, descripcion)
    values (new.id, v_autor, 'completada', old.completada::text, new.completada::text,
      case when new.completada then 'Marcada como completada' else 'Marcada como no completada' end);
    if new.parent_id is not null then
      insert into public.project_history (task_id, autor_id, campo, valor_nuevo, descripcion)
      values (new.parent_id, v_autor, 'subtarea_completada', new.titulo,
        'Subtarea "' || new.titulo || case when new.completada then '" completada' else '" reabierta' end);
    end if;
  end if;
  if old.titulo is distinct from new.titulo then
    insert into public.project_history (task_id, autor_id, campo, valor_anterior, valor_nuevo, descripcion)
    values (new.id, v_autor, 'titulo', old.titulo, new.titulo, 'Título cambiado a "' || new.titulo || '"');
  end if;
  if old.descripcion is distinct from new.descripcion or old.detalles is distinct from new.detalles then
    insert into public.project_history (task_id, autor_id, campo, descripcion)
    values (new.id, v_autor, 'descripcion', 'Descripción/detalles actualizados');
  end if;
  if old.etiquetas is distinct from new.etiquetas then
    insert into public.project_history (task_id, autor_id, campo, valor_anterior, valor_nuevo, descripcion)
    values (new.id, v_autor, 'etiquetas', array_to_string(old.etiquetas, ', '), array_to_string(new.etiquetas, ', '),
      'Etiquetas actualizadas: ' || coalesce(nullif(array_to_string(new.etiquetas, ', '),''),'sin etiquetas'));
  end if;
  return new;
end; $$;
drop trigger if exists trg_project_tasks_historial_ins on public.project_tasks;
create trigger trg_project_tasks_historial_ins after insert on public.project_tasks
  for each row execute function public.registrar_historial_tarea();
drop trigger if exists trg_project_tasks_historial_upd on public.project_tasks;
create trigger trg_project_tasks_historial_upd after update on public.project_tasks
  for each row execute function public.registrar_historial_tarea();

-- Historial automático de comentarios y adjuntos.
create or replace function public.registrar_historial_comentario()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.project_history (task_id, autor_id, campo, descripcion)
  values (new.task_id, coalesce(new.autor_id, auth.uid()), 'comentario', 'Comentario agregado');
  return new;
end; $$;
drop trigger if exists trg_project_comments_historial on public.project_comments;
create trigger trg_project_comments_historial after insert on public.project_comments
  for each row execute function public.registrar_historial_comentario();

create or replace function public.registrar_historial_adjunto()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.project_history (task_id, autor_id, campo, valor_nuevo, descripcion)
    values (new.task_id, coalesce(new.subido_por, auth.uid()), 'adjunto_agregado', new.nombre,
      'Documento adjuntado: ' || new.nombre);
    return new;
  else
    insert into public.project_history (task_id, autor_id, campo, valor_anterior, descripcion)
    values (old.task_id, auth.uid(), 'adjunto_eliminado', old.nombre,
      'Documento eliminado: ' || old.nombre);
    return old;
  end if;
end; $$;
drop trigger if exists trg_project_attachments_historial_ins on public.project_attachments;
create trigger trg_project_attachments_historial_ins after insert on public.project_attachments
  for each row execute function public.registrar_historial_adjunto();
drop trigger if exists trg_project_attachments_historial_del on public.project_attachments;
create trigger trg_project_attachments_historial_del after delete on public.project_attachments
  for each row execute function public.registrar_historial_adjunto();

alter table public.project_statuses enable row level security;
alter table public.project_tasks enable row level security;
alter table public.project_comments enable row level security;
alter table public.project_history enable row level security;
alter table public.project_attachments enable row level security;

-- Estados: lectura para todos los roles activos; solo admin los modifica.
drop policy if exists project_statuses_select on public.project_statuses;
create policy project_statuses_select on public.project_statuses for select to authenticated
  using (public.mi_rol() is not null);
drop policy if exists project_statuses_admin on public.project_statuses;
drop policy if exists project_statuses_admin_insert on public.project_statuses;
create policy project_statuses_admin_insert on public.project_statuses for insert to authenticated
  with check (public.mi_rol() = 'admin');
drop policy if exists project_statuses_admin_update on public.project_statuses;
create policy project_statuses_admin_update on public.project_statuses for update to authenticated
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');
drop policy if exists project_statuses_admin_delete on public.project_statuses;
create policy project_statuses_admin_delete on public.project_statuses for delete to authenticated
  using (public.mi_rol() = 'admin');

-- Tareas: ver según tarea_visible; crear raíz admin/seguimiento/tienda
-- (creado_por forzado por trigger), subtarea solo bajo padre gestionable.
-- Modificar: quien la gestiona (asignada puede cambiar; contexto no). El
-- with check impide que tienda se autoexpulse perdiendo acceso al
-- reasignar/mover: debe seguir siendo creador, responsable o colgar de un
-- padre gestionable. Eliminar: solo admin o el creador de esa tarea.
drop policy if exists project_tasks_select on public.project_tasks;
create policy project_tasks_select on public.project_tasks for select to authenticated
  using (public.tarea_visible(id));
drop policy if exists project_tasks_insert on public.project_tasks;
create policy project_tasks_insert on public.project_tasks for insert to authenticated
  with check (public.mi_rol() in ('admin','seguimiento')
              or (public.mi_rol() = 'tienda'
                  and (parent_id is null or public.tarea_gestionable(parent_id))));
drop policy if exists project_tasks_update on public.project_tasks;
create policy project_tasks_update on public.project_tasks for update to authenticated
  using (public.tarea_gestionable(id))
  with check (public.mi_rol() in ('admin','seguimiento')
              or (public.mi_rol() = 'tienda'
                  and (creado_por = auth.uid() or responsable_id = auth.uid()
                       or (parent_id is not null and public.tarea_gestionable(parent_id)))));
drop policy if exists project_tasks_delete on public.project_tasks;
create policy project_tasks_delete on public.project_tasks for delete to authenticated
  using (public.mi_rol() = 'admin'
         or (public.mi_rol() in ('seguimiento','tienda') and creado_por = auth.uid()));

-- Comentarios: heredan visibilidad de la tarea; comentar solo en tarea
-- gestionable y a nombre propio; editar/borrar el propio (admin cualquiera)
-- mientras la tarea siga visible/gestionable. Consulta no comenta.
drop policy if exists project_comments_select on public.project_comments;
create policy project_comments_select on public.project_comments for select to authenticated
  using (public.tarea_visible(task_id));
drop policy if exists project_comments_insert on public.project_comments;
create policy project_comments_insert on public.project_comments for insert to authenticated
  with check (public.tarea_gestionable(task_id) and autor_id = auth.uid());
drop policy if exists project_comments_update on public.project_comments;
create policy project_comments_update on public.project_comments for update to authenticated
  using (public.mi_rol() = 'admin'
         or (autor_id = auth.uid() and public.tarea_gestionable(task_id)))
  with check (public.mi_rol() = 'admin'
              or (autor_id = auth.uid() and public.tarea_gestionable(task_id)));
drop policy if exists project_comments_delete on public.project_comments;
create policy project_comments_delete on public.project_comments for delete to authenticated
  using (public.mi_rol() = 'admin'
         or (public.mi_rol() in ('seguimiento','tienda')
             and autor_id = auth.uid() and public.tarea_visible(task_id)));

-- Historial: hereda visibilidad; lo escriben los triggers (security
-- definer). Inserción directa solo en tarea gestionable y a nombre propio.
drop policy if exists project_history_select on public.project_history;
create policy project_history_select on public.project_history for select to authenticated
  using (public.tarea_visible(task_id));
drop policy if exists project_history_insert on public.project_history;
create policy project_history_insert on public.project_history for insert to authenticated
  with check (public.tarea_gestionable(task_id) and autor_id = auth.uid());

-- Adjuntos (metadatos): heredan visibilidad; subir solo en tarea
-- gestionable, a nombre propio y con ruta "<task_id>/...". Editar el
-- comentario: admin o quien lo subió (gestionable). Eliminar: admin o
-- quien lo subió, con la tarea visible. Consulta solo descarga.
drop policy if exists project_attachments_select on public.project_attachments;
create policy project_attachments_select on public.project_attachments for select to authenticated
  using (public.tarea_visible(task_id));
drop policy if exists project_attachments_insert on public.project_attachments;
create policy project_attachments_insert on public.project_attachments for insert to authenticated
  with check (public.tarea_gestionable(task_id) and subido_por = auth.uid()
              and position(task_id::text || '/' in ruta) = 1);
drop policy if exists project_attachments_update on public.project_attachments;
create policy project_attachments_update on public.project_attachments for update to authenticated
  using (public.mi_rol() = 'admin'
         or (subido_por = auth.uid() and public.tarea_gestionable(task_id)))
  with check (position(task_id::text || '/' in ruta) = 1
              and (public.mi_rol() = 'admin'
                   or (subido_por = auth.uid() and public.tarea_gestionable(task_id))));
drop policy if exists project_attachments_delete on public.project_attachments;
create policy project_attachments_delete on public.project_attachments for delete to authenticated
  using (public.mi_rol() = 'admin'
         or (public.mi_rol() in ('seguimiento','tienda')
             and subido_por = auth.uid() and public.tarea_visible(task_id)));

-- Bucket privado de documentos de proyectos (máx. 50 MB por archivo,
-- límite del plan gratuito de Supabase Storage).
insert into storage.buckets (id, name, public, file_size_limit)
values ('project-attachments', 'project-attachments', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

-- Archivos del bucket: ruta "<task_id>/<archivo>".
-- Leer/descargar: solo si la tarea de la ruta es visible (consulta incluida
-- en las suyas: todas). Subir: solo en tarea gestionable. Actualizar:
-- admin o quien lo subió (owner) con tarea gestionable. Eliminar: admin o
-- quien lo subió, con la tarea visible.
drop policy if exists project_files_select on storage.objects;
create policy project_files_select on storage.objects for select to authenticated
  using (bucket_id = 'project-attachments' and public.tarea_visible_ruta(name));
drop policy if exists project_files_insert on storage.objects;
create policy project_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'project-attachments' and public.tarea_gestionable_ruta(name));
drop policy if exists project_files_update on storage.objects;
create policy project_files_update on storage.objects for update to authenticated
  using (bucket_id = 'project-attachments'
         and (public.mi_rol() = 'admin' or owner = auth.uid())
         and public.tarea_visible_ruta(name))
  with check (bucket_id = 'project-attachments'
              and (public.mi_rol() = 'admin'
                   or (owner = auth.uid() and public.tarea_gestionable_ruta(name))));
drop policy if exists project_files_delete on storage.objects;
create policy project_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'project-attachments'
         and (public.mi_rol() = 'admin'
              or (public.mi_rol() in ('seguimiento','tienda') and owner = auth.uid()))
         and public.tarea_visible_ruta(name));

-- ===== Usuarios, Actividad y Tratos =====
-- (mismo contenido que supabase/migracion-usuarios-actividad-tratos.sql)
-- ===== Usuarios: activo/inactivo en perfiles =====
alter table public.profiles add column if not exists activo boolean not null default true;
alter table public.profiles add column if not exists created_at timestamptz not null default now();

-- ===== Tratos =====
create table if not exists public.deal_statuses (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  color text not null default '#1b4da1' check (color ~ '^#[0-9a-fA-F]{6}$'),
  orden int not null default 0,
  es_final boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Estados pedidos por Luis + Ganado/Perdido como finales (un trato necesita cierre).
insert into public.deal_statuses (nombre, color, orden, es_final) values
  ('Calificado',               '#64748b', 1, false),
  ('Contacto establecido',     '#1b4da1', 2, false),
  ('Demostración programada',  '#7c3aed', 3, false),
  ('Propuesta enviada',        '#f59e0b', 4, false),
  ('Negociación comenzada',    '#ea580c', 5, false),
  ('Ganado',                   '#16a34a', 6, true),
  ('Perdido',                  '#dc2626', 7, true)
on conflict (nombre) do nothing;

create table if not exists public.deals (
  id uuid primary key default gen_random_uuid(),
  cliente text not null,
  negocio text not null,
  telefono text,
  correo text,
  direccion text,
  status_id uuid not null references public.deal_statuses(id) on delete restrict,
  valor_estimado numeric(14,2) not null default 0 check (valor_estimado >= 0),
  responsable_id uuid references public.profiles(id) on delete set null,
  fecha_cierre date,
  proyecto_id uuid references public.project_tasks(id) on delete set null,
  descripcion text,
  detalles text,
  actividad_siguiente text check (actividad_siguiente in
    ('Mensaje','Llamada','Reunión','Videollamada','Demostración','Degustación','Visita')),
  actividad_fecha timestamptz,
  creado_por uuid references public.profiles(id) on delete set null default auth.uid(),
  creado_por_nombre text,
  orden int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.deal_products (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  producto text not null,
  presentacion text,
  cantidad numeric(14,2) not null default 1 check (cantidad >= 0),
  precio_estimado numeric(14,2) not null default 0 check (precio_estimado >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.deal_participants (
  deal_id uuid not null references public.deals(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (deal_id, profile_id)
);

create table if not exists public.deal_meetings (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  titulo text not null,
  tipo text not null default 'Reunión' check (tipo in
    ('Mensaje','Llamada','Reunión','Videollamada','Demostración','Degustación','Visita')),
  fecha_hora timestamptz not null,
  duracion_min int not null default 60 check (duracion_min > 0),
  participantes uuid[] not null default '{}',
  notas text,
  creado_por uuid references public.profiles(id) on delete set null default auth.uid(),
  autor_nombre text,
  created_at timestamptz not null default now()
);

create table if not exists public.deal_comments (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  autor_id uuid references public.profiles(id) on delete set null default auth.uid(),
  autor_nombre text,
  texto text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.deal_attachments (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  nombre text not null,
  ruta text not null unique,
  tipo text,
  tamano bigint,
  subido_por uuid references public.profiles(id) on delete set null default auth.uid(),
  autor_nombre text,
  comentario text,
  es_factura boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.deal_history (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  autor_id uuid references public.profiles(id) on delete set null default auth.uid(),
  autor_nombre text,
  campo text not null,
  valor_anterior text,
  valor_nuevo text,
  descripcion text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_deals_status on public.deals(status_id, orden);
create index if not exists idx_deals_responsable on public.deals(responsable_id);
create index if not exists idx_deals_creado_por on public.deals(creado_por);
create index if not exists idx_deal_participants_profile on public.deal_participants(profile_id);
create index if not exists idx_deals_cierre on public.deals(fecha_cierre);
create index if not exists idx_deals_proyecto on public.deals(proyecto_id);
create index if not exists idx_deal_products_deal on public.deal_products(deal_id, created_at);
create index if not exists idx_deal_meetings_deal on public.deal_meetings(deal_id, fecha_hora);
create index if not exists idx_deal_comments_deal on public.deal_comments(deal_id, created_at);
create index if not exists idx_deal_attachments_deal on public.deal_attachments(deal_id, created_at desc);
create index if not exists idx_deal_history_deal on public.deal_history(deal_id, created_at desc);
alter table public.deals add column if not exists creado_por_nombre text;
alter table public.deal_meetings add column if not exists autor_nombre text;
alter table public.deal_comments add column if not exists autor_nombre text;
alter table public.deal_attachments add column if not exists autor_nombre text;
alter table public.deal_history add column if not exists autor_nombre text;

drop trigger if exists trg_deal_statuses_updated on public.deal_statuses;
create trigger trg_deal_statuses_updated before update on public.deal_statuses
  for each row execute function public.set_updated_at();
drop trigger if exists trg_deals_updated on public.deals;
create trigger trg_deals_updated before update on public.deals
  for each row execute function public.set_updated_at();

create or replace function public.forzar_creado_por_trato()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.creado_por := auth.uid();
    new.creado_por_nombre := coalesce(public.nombre_perfil(new.creado_por), new.creado_por_nombre);
  elsif new.creado_por_nombre is null or btrim(new.creado_por_nombre) = '' then
    new.creado_por_nombre := public.nombre_perfil(new.creado_por);
  end if;
  return new;
end; $$;
drop trigger if exists trg_deals_creador on public.deals;
create trigger trg_deals_creador before insert on public.deals
  for each row execute function public.forzar_creado_por_trato();

-- Trato visible: roles totales todo; tienda si lo creó, es responsable o es
-- participante. Sin creador/responsable/participantes: solo roles totales.
create or replace function public.trato_visible(p_deal_id uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_rol text := public.mi_rol(); v_creador uuid; v_responsable uuid;
begin
  if p_deal_id is null or v_rol is null then return false; end if;
  select creado_por, responsable_id into v_creador, v_responsable
  from public.deals where id = p_deal_id;
  if not found then return false; end if;
  return v_rol in ('admin','seguimiento','consulta')
      or (v_rol = 'tienda' and (v_creador = auth.uid() or v_responsable = auth.uid()
          or exists (select 1 from public.deal_participants dp
                     where dp.deal_id = p_deal_id and dp.profile_id = auth.uid())));
end; $$;
-- Trato gestionable: admin/seguimiento todo; tienda los visibles; consulta
-- nunca (solo lectura/descarga).
create or replace function public.trato_gestionable(p_deal_id uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_rol text := public.mi_rol(); v_creador uuid; v_responsable uuid;
begin
  if p_deal_id is null or v_rol is null then return false; end if;
  select creado_por, responsable_id into v_creador, v_responsable
  from public.deals where id = p_deal_id;
  if not found then return false; end if;
  return v_rol in ('admin','seguimiento')
      or (v_rol = 'tienda' and (v_creador = auth.uid() or v_responsable = auth.uid()
          or exists (select 1 from public.deal_participants dp
                     where dp.deal_id = p_deal_id and dp.profile_id = auth.uid())));
end; $$;
create or replace function public.trato_visible_ruta(p_ruta text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.trato_visible(public.uuid_desde_ruta(p_ruta));
$$;
create or replace function public.trato_gestionable_ruta(p_ruta text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.trato_gestionable(public.uuid_desde_ruta(p_ruta));
$$;

-- tarea_visible() DEFINITIVA: suma la tarea vinculada a un trato visible
-- para tienda (deals.proyecto_id) como contexto de solo lectura, incluidos
-- sus ancestros/descendientes relacionados. No es gestionable por ese solo
-- vínculo. Tienda no puede vincular su trato a una tarea que no ve (ver
-- proteger_trato y la política de insert), así que no puede darse acceso
-- a tareas ajenas conociendo su uuid.
create or replace function public.tarea_visible(p_tarea_id uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_rol text := public.mi_rol(); v_resultado boolean;
begin
  if p_tarea_id is null or v_rol is null then return false; end if;
  if v_rol in ('admin','seguimiento','consulta') then
    return exists (select 1 from public.project_tasks where id = p_tarea_id);
  end if;
  if v_rol <> 'tienda' then return false; end if;
  with recursive ancestros as (
    select t.id, t.parent_id, t.creado_por, t.responsable_id, array[t.id] as ruta
    from public.project_tasks t where t.id = p_tarea_id
    union all
    select p.id, p.parent_id, p.creado_por, p.responsable_id, a.ruta || p.id
    from public.project_tasks p
    join ancestros a on p.id = a.parent_id
    where not p.id = any (a.ruta)
  ), descendientes as (
    select t.id, t.parent_id, t.creado_por, t.responsable_id, array[t.id] as ruta
    from public.project_tasks t where t.id = p_tarea_id
    union all
    select h.id, h.parent_id, h.creado_por, h.responsable_id, d.ruta || h.id
    from public.project_tasks h
    join descendientes d on h.parent_id = d.id
    where not h.id = any (d.ruta)
  ), relacionados as (
    select id, creado_por, responsable_id from ancestros
    union
    select id, creado_por, responsable_id from descendientes
  )
  select exists (select 1 from relacionados
                 where creado_por = auth.uid() or responsable_id = auth.uid())
      or exists (select 1 from public.deals d
                 join relacionados r on r.id = d.proyecto_id
                 where d.creado_por = auth.uid() or d.responsable_id = auth.uid()
                    or exists (select 1 from public.deal_participants dp
                               where dp.deal_id = d.id and dp.profile_id = auth.uid()))
    into v_resultado;
  return coalesce(v_resultado, false);
end; $$;

revoke all on function public.trato_visible(uuid), public.trato_gestionable(uuid),
  public.trato_visible_ruta(text), public.trato_gestionable_ruta(text),
  public.tarea_visible(uuid) from public;
grant execute on function public.trato_visible(uuid), public.trato_gestionable(uuid),
  public.trato_visible_ruta(text), public.trato_gestionable_ruta(text),
  public.tarea_visible(uuid) to authenticated, service_role;

-- Protección de tratos: solo admin cambia el creador; tienda solo puede
-- vincular el trato a una tarea que ya ve (sin darse acceso a ajenas).
create or replace function public.proteger_trato()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if auth.uid() is not null and public.mi_rol() is distinct from 'admin' then
      new.creado_por := old.creado_por;
      new.creado_por_nombre := old.creado_por_nombre;
    elsif new.creado_por is distinct from old.creado_por and new.creado_por is not null then
      new.creado_por_nombre := coalesce(public.nombre_perfil(new.creado_por), new.creado_por_nombre);
    end if;
  end if;
  if public.mi_rol() = 'tienda' and new.proyecto_id is not null
     and (tg_op = 'INSERT' or new.proyecto_id is distinct from old.proyecto_id)
     and not public.tarea_visible(new.proyecto_id) then
    raise exception 'Solo puedes vincular el trato a una tarea que ya puedes ver';
  end if;
  return new;
end; $$;
drop trigger if exists trg_deals_proteger on public.deals;
create trigger trg_deals_proteger before insert or update on public.deals
  for each row execute function public.proteger_trato();

drop trigger if exists trg_deal_meetings_autor_nombre on public.deal_meetings;
create trigger trg_deal_meetings_autor_nombre before insert or update on public.deal_meetings
  for each row execute function public.llenar_autor_nombre_creado();
drop trigger if exists trg_deal_comments_autor_nombre on public.deal_comments;
create trigger trg_deal_comments_autor_nombre before insert or update on public.deal_comments
  for each row execute function public.llenar_autor_nombre_autor();
drop trigger if exists trg_deal_history_autor_nombre on public.deal_history;
create trigger trg_deal_history_autor_nombre before insert or update on public.deal_history
  for each row execute function public.llenar_autor_nombre_autor();
drop trigger if exists trg_deal_attachments_autor_nombre on public.deal_attachments;
create trigger trg_deal_attachments_autor_nombre before insert or update on public.deal_attachments
  for each row execute function public.llenar_autor_nombre_subido();


-- Historial automático de tratos.
create or replace function public.registrar_historial_trato()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_autor uuid := auth.uid();
  v_viejo text; v_nuevo text;
begin
  if tg_op = 'INSERT' then
    insert into public.deal_history (deal_id, autor_id, campo, descripcion)
    values (new.id, v_autor, 'creado', 'Trato creado: ' || new.cliente || ' (' || new.negocio || ')');
    return new;
  end if;
  if old.status_id is distinct from new.status_id then
    select nombre into v_viejo from public.deal_statuses where id = old.status_id;
    select nombre into v_nuevo from public.deal_statuses where id = new.status_id;
    insert into public.deal_history (deal_id, autor_id, campo, valor_anterior, valor_nuevo, descripcion)
    values (new.id, v_autor, 'estado', v_viejo, v_nuevo,
      'Estado cambiado de "' || coalesce(v_viejo,'-') || '" a "' || coalesce(v_nuevo,'-') || '"');
  end if;
  if old.responsable_id is distinct from new.responsable_id then
    select coalesce(nombre,email) into v_nuevo from public.profiles where id = new.responsable_id;
    insert into public.deal_history (deal_id, autor_id, campo, valor_nuevo, descripcion)
    values (new.id, v_autor, 'responsable', v_nuevo, 'Responsable cambiado a ' || coalesce(v_nuevo,'sin asignar'));
  end if;
  if old.valor_estimado is distinct from new.valor_estimado then
    insert into public.deal_history (deal_id, autor_id, campo, valor_anterior, valor_nuevo, descripcion)
    values (new.id, v_autor, 'valor', old.valor_estimado::text, new.valor_estimado::text,
      'Valor estimado actualizado a $' || new.valor_estimado::text);
  end if;
  if old.fecha_cierre is distinct from new.fecha_cierre then
    insert into public.deal_history (deal_id, autor_id, campo, valor_anterior, valor_nuevo, descripcion)
    values (new.id, v_autor, 'fecha_cierre', old.fecha_cierre::text, new.fecha_cierre::text,
      'Fecha prevista de cierre: ' || coalesce(new.fecha_cierre::text,'sin fecha'));
  end if;
  if old.actividad_siguiente is distinct from new.actividad_siguiente
     or old.actividad_fecha is distinct from new.actividad_fecha then
    insert into public.deal_history (deal_id, autor_id, campo, valor_nuevo, descripcion)
    values (new.id, v_autor, 'actividad_siguiente', new.actividad_siguiente,
      'Actividad siguiente: ' || coalesce(new.actividad_siguiente,'sin definir')
      || case when new.actividad_fecha is not null
              then ' (' || to_char(new.actividad_fecha,'YYYY-MM-DD HH24:MI') || ')' else '' end);
  end if;
  if old.proyecto_id is distinct from new.proyecto_id then
    select titulo into v_nuevo from public.project_tasks where id = new.proyecto_id;
    insert into public.deal_history (deal_id, autor_id, campo, valor_nuevo, descripcion)
    values (new.id, v_autor, 'proyecto', v_nuevo,
      case when new.proyecto_id is null then 'Desvinculado de proyecto'
           else 'Vinculado al proyecto: ' || coalesce(v_nuevo,'') end);
  end if;
  if old.cliente is distinct from new.cliente or old.negocio is distinct from new.negocio
     or old.telefono is distinct from new.telefono or old.correo is distinct from new.correo
     or old.direccion is distinct from new.direccion then
    insert into public.deal_history (deal_id, autor_id, campo, descripcion)
    values (new.id, v_autor, 'contacto', 'Datos de cliente/contacto actualizados');
  end if;
  if old.descripcion is distinct from new.descripcion or old.detalles is distinct from new.detalles then
    insert into public.deal_history (deal_id, autor_id, campo, descripcion)
    values (new.id, v_autor, 'descripcion', 'Descripción/detalles actualizados');
  end if;
  return new;
end; $$;
drop trigger if exists trg_deals_historial_ins on public.deals;
create trigger trg_deals_historial_ins after insert on public.deals
  for each row execute function public.registrar_historial_trato();
drop trigger if exists trg_deals_historial_upd on public.deals;
create trigger trg_deals_historial_upd after update on public.deals
  for each row execute function public.registrar_historial_trato();

create or replace function public.registrar_historial_trato_extra()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_nombre text;
begin
  if tg_table_name = 'deal_comments' then
    insert into public.deal_history (deal_id, autor_id, campo, descripcion)
    values (new.deal_id, coalesce(new.autor_id, auth.uid()), 'nota', 'Nota agregada');
    return new;
  elsif tg_table_name = 'deal_meetings' then
    if tg_op = 'INSERT' then
      insert into public.deal_history (deal_id, autor_id, campo, valor_nuevo, descripcion)
      values (new.deal_id, coalesce(new.creado_por, auth.uid()), 'reunion', new.titulo,
        'Reunión agendada: ' || new.titulo || ' (' || to_char(new.fecha_hora,'YYYY-MM-DD HH24:MI') || ')');
      return new;
    else
      if exists (select 1 from public.deals where id = old.deal_id) then
        insert into public.deal_history (deal_id, autor_id, campo, valor_anterior, descripcion)
        values (old.deal_id, auth.uid(), 'reunion_eliminada', old.titulo, 'Reunión eliminada: ' || old.titulo);
      end if;
      return old;
    end if;
  elsif tg_table_name = 'deal_products' then
    if tg_op = 'INSERT' then
      insert into public.deal_history (deal_id, autor_id, campo, valor_nuevo, descripcion)
      values (new.deal_id, auth.uid(), 'producto', new.producto, 'Producto agregado: ' || new.producto);
      return new;
    else
      if exists (select 1 from public.deals where id = old.deal_id) then
        insert into public.deal_history (deal_id, autor_id, campo, valor_anterior, descripcion)
        values (old.deal_id, auth.uid(), 'producto_eliminado', old.producto, 'Producto eliminado: ' || old.producto);
      end if;
      return old;
    end if;
  elsif tg_table_name = 'deal_attachments' then
    if tg_op = 'INSERT' then
      insert into public.deal_history (deal_id, autor_id, campo, valor_nuevo, descripcion)
      values (new.deal_id, coalesce(new.subido_por, auth.uid()),
        case when new.es_factura then 'factura' else 'adjunto' end, new.nombre,
        case when new.es_factura then 'Factura adjuntada: ' else 'Documento adjuntado: ' end || new.nombre);
      return new;
    else
      if exists (select 1 from public.deals where id = old.deal_id) then
        insert into public.deal_history (deal_id, autor_id, campo, valor_anterior, descripcion)
        values (old.deal_id, auth.uid(), 'adjunto_eliminado', old.nombre, 'Documento eliminado: ' || old.nombre);
      end if;
      return old;
    end if;
  elsif tg_table_name = 'deal_participants' then
    select coalesce(nombre,email) into v_nombre from public.profiles
      where id = case when tg_op='INSERT' then new.profile_id else old.profile_id end;
    if tg_op = 'INSERT' then
      insert into public.deal_history (deal_id, autor_id, campo, valor_nuevo, descripcion)
      values (new.deal_id, auth.uid(), 'participante', v_nombre, 'Participante agregado: ' || coalesce(v_nombre,''));
      return new;
    else
      if exists (select 1 from public.deals where id = old.deal_id) then
        insert into public.deal_history (deal_id, autor_id, campo, valor_anterior, descripcion)
        values (old.deal_id, auth.uid(), 'participante_eliminado', v_nombre, 'Participante retirado: ' || coalesce(v_nombre,''));
      end if;
      return old;
    end if;
  end if;
  return coalesce(new, old);
end; $$;

drop trigger if exists trg_deal_comments_hist on public.deal_comments;
create trigger trg_deal_comments_hist after insert on public.deal_comments
  for each row execute function public.registrar_historial_trato_extra();
drop trigger if exists trg_deal_meetings_hist_ins on public.deal_meetings;
create trigger trg_deal_meetings_hist_ins after insert on public.deal_meetings
  for each row execute function public.registrar_historial_trato_extra();
drop trigger if exists trg_deal_meetings_hist_del on public.deal_meetings;
create trigger trg_deal_meetings_hist_del after delete on public.deal_meetings
  for each row execute function public.registrar_historial_trato_extra();
drop trigger if exists trg_deal_products_hist_ins on public.deal_products;
create trigger trg_deal_products_hist_ins after insert on public.deal_products
  for each row execute function public.registrar_historial_trato_extra();
drop trigger if exists trg_deal_products_hist_del on public.deal_products;
create trigger trg_deal_products_hist_del after delete on public.deal_products
  for each row execute function public.registrar_historial_trato_extra();
drop trigger if exists trg_deal_attachments_hist_ins on public.deal_attachments;
create trigger trg_deal_attachments_hist_ins after insert on public.deal_attachments
  for each row execute function public.registrar_historial_trato_extra();
drop trigger if exists trg_deal_attachments_hist_del on public.deal_attachments;
create trigger trg_deal_attachments_hist_del after delete on public.deal_attachments
  for each row execute function public.registrar_historial_trato_extra();
drop trigger if exists trg_deal_participants_hist_ins on public.deal_participants;
create trigger trg_deal_participants_hist_ins after insert on public.deal_participants
  for each row execute function public.registrar_historial_trato_extra();
drop trigger if exists trg_deal_participants_hist_del on public.deal_participants;
create trigger trg_deal_participants_hist_del after delete on public.deal_participants
  for each row execute function public.registrar_historial_trato_extra();

alter table public.deal_statuses enable row level security;
alter table public.deals enable row level security;
alter table public.deal_products enable row level security;
alter table public.deal_participants enable row level security;
alter table public.deal_meetings enable row level security;
alter table public.deal_comments enable row level security;
alter table public.deal_attachments enable row level security;
alter table public.deal_history enable row level security;

-- Estados de trato: lectura para todos los roles activos; solo admin modifica.
drop policy if exists deal_statuses_select on public.deal_statuses;
create policy deal_statuses_select on public.deal_statuses for select to authenticated
  using (public.mi_rol() is not null);
drop policy if exists deal_statuses_admin on public.deal_statuses;
drop policy if exists deal_statuses_admin_insert on public.deal_statuses;
create policy deal_statuses_admin_insert on public.deal_statuses for insert to authenticated
  with check (public.mi_rol() = 'admin');
drop policy if exists deal_statuses_admin_update on public.deal_statuses;
create policy deal_statuses_admin_update on public.deal_statuses for update to authenticated
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');
drop policy if exists deal_statuses_admin_delete on public.deal_statuses;
create policy deal_statuses_admin_delete on public.deal_statuses for delete to authenticated
  using (public.mi_rol() = 'admin');

-- Tratos: ver según trato_visible; crear admin/seguimiento/tienda
-- (creado_por forzado; tienda solo vincula a tarea que ya ve). Modificar:
-- quien lo gestiona; el with check impide que tienda se autoexpulse al
-- cambiar el responsable si no es creador ni participante. Eliminar: solo
-- admin o el creador del trato.
drop policy if exists deals_select on public.deals;
create policy deals_select on public.deals for select to authenticated
  using (public.trato_visible(id));
drop policy if exists deals_insert on public.deals;
create policy deals_insert on public.deals for insert to authenticated
  with check (public.mi_rol() in ('admin','seguimiento')
              or (public.mi_rol() = 'tienda'
                  and (proyecto_id is null or public.tarea_visible(proyecto_id))));
drop policy if exists deals_update on public.deals;
create policy deals_update on public.deals for update to authenticated
  using (public.trato_gestionable(id))
  with check (public.mi_rol() in ('admin','seguimiento')
              or (public.mi_rol() = 'tienda'
                  and (creado_por = auth.uid() or responsable_id = auth.uid()
                       or exists (select 1 from public.deal_participants dp
                                  where dp.deal_id = id and dp.profile_id = auth.uid()))));
drop policy if exists deals_delete on public.deals;
create policy deals_delete on public.deals for delete to authenticated
  using (public.mi_rol() = 'admin'
         or (public.mi_rol() in ('seguimiento','tienda') and creado_por = auth.uid()));

-- Productos: heredan visibilidad; escritura solo en trato gestionable.
drop policy if exists deal_products_select on public.deal_products;
create policy deal_products_select on public.deal_products for select to authenticated
  using (public.trato_visible(deal_id));
drop policy if exists deal_products_write on public.deal_products;
drop policy if exists deal_products_insert on public.deal_products;
create policy deal_products_insert on public.deal_products for insert to authenticated
  with check (public.trato_gestionable(deal_id));
drop policy if exists deal_products_update on public.deal_products;
create policy deal_products_update on public.deal_products for update to authenticated
  using (public.trato_gestionable(deal_id))
  with check (public.trato_gestionable(deal_id));
drop policy if exists deal_products_delete on public.deal_products;
create policy deal_products_delete on public.deal_products for delete to authenticated
  using (public.trato_gestionable(deal_id));

-- Participantes: heredan visibilidad; quien gestiona el trato puede
-- agregar/retirar participantes. Tienda NO puede autoexpulsarse si su
-- único acceso es ser participante (quedaría sin ver el trato a mitad de
-- la operación y la UI perdería la entidad): solo puede retirarse si
-- además es creador o responsable; si no, lo retira admin/seguimiento o
-- quien gestione el trato. Sin update: se agrega o se retira.
drop policy if exists deal_participants_select on public.deal_participants;
create policy deal_participants_select on public.deal_participants for select to authenticated
  using (public.trato_visible(deal_id));
drop policy if exists deal_participants_write on public.deal_participants;
drop policy if exists deal_participants_insert on public.deal_participants;
create policy deal_participants_insert on public.deal_participants for insert to authenticated
  with check (public.trato_gestionable(deal_id));
drop policy if exists deal_participants_delete on public.deal_participants;
create policy deal_participants_delete on public.deal_participants for delete to authenticated
  using (public.trato_gestionable(deal_id)
         and not (public.mi_rol() = 'tienda' and profile_id = auth.uid()
                  and not exists (select 1 from public.deals d
                                  where d.id = deal_id
                                    and (d.creado_por = auth.uid()
                                         or d.responsable_id = auth.uid()))));

-- Reuniones: heredan visibilidad; crear en trato gestionable a nombre
-- propio; modificar quien gestiona; eliminar admin o quien la creó.
drop policy if exists deal_meetings_select on public.deal_meetings;
create policy deal_meetings_select on public.deal_meetings for select to authenticated
  using (public.trato_visible(deal_id));
drop policy if exists deal_meetings_insert on public.deal_meetings;
create policy deal_meetings_insert on public.deal_meetings for insert to authenticated
  with check (public.trato_gestionable(deal_id) and creado_por = auth.uid());
drop policy if exists deal_meetings_update on public.deal_meetings;
create policy deal_meetings_update on public.deal_meetings for update to authenticated
  using (public.trato_gestionable(deal_id))
  with check (public.trato_gestionable(deal_id));
drop policy if exists deal_meetings_delete on public.deal_meetings;
create policy deal_meetings_delete on public.deal_meetings for delete to authenticated
  using (public.mi_rol() = 'admin'
         or (creado_por = auth.uid() and public.trato_gestionable(deal_id)));

-- Notas/comentarios: heredan visibilidad; comentar en trato gestionable a
-- nombre propio; editar/borrar la propia (admin cualquiera).
drop policy if exists deal_comments_select on public.deal_comments;
create policy deal_comments_select on public.deal_comments for select to authenticated
  using (public.trato_visible(deal_id));
drop policy if exists deal_comments_insert on public.deal_comments;
create policy deal_comments_insert on public.deal_comments for insert to authenticated
  with check (public.trato_gestionable(deal_id) and autor_id = auth.uid());
drop policy if exists deal_comments_update on public.deal_comments;
create policy deal_comments_update on public.deal_comments for update to authenticated
  using (public.mi_rol() = 'admin'
         or (autor_id = auth.uid() and public.trato_gestionable(deal_id)))
  with check (public.mi_rol() = 'admin'
              or (autor_id = auth.uid() and public.trato_gestionable(deal_id)));
drop policy if exists deal_comments_delete on public.deal_comments;
create policy deal_comments_delete on public.deal_comments for delete to authenticated
  using (public.mi_rol() = 'admin'
         or (public.mi_rol() in ('seguimiento','tienda')
             and autor_id = auth.uid() and public.trato_visible(deal_id)));

-- Documentos/facturas (metadatos): heredan visibilidad; subir en trato
-- gestionable, a nombre propio y con ruta "<deal_id>/...". Editar: admin o
-- quien lo subió. Eliminar: admin o quien lo subió, con el trato visible.
drop policy if exists deal_attachments_select on public.deal_attachments;
create policy deal_attachments_select on public.deal_attachments for select to authenticated
  using (public.trato_visible(deal_id));
drop policy if exists deal_attachments_insert on public.deal_attachments;
create policy deal_attachments_insert on public.deal_attachments for insert to authenticated
  with check (public.trato_gestionable(deal_id) and subido_por = auth.uid()
              and position(deal_id::text || '/' in ruta) = 1);
drop policy if exists deal_attachments_update on public.deal_attachments;
create policy deal_attachments_update on public.deal_attachments for update to authenticated
  using (public.mi_rol() = 'admin'
         or (subido_por = auth.uid() and public.trato_gestionable(deal_id)))
  with check (position(deal_id::text || '/' in ruta) = 1
              and (public.mi_rol() = 'admin'
                   or (subido_por = auth.uid() and public.trato_gestionable(deal_id))));
drop policy if exists deal_attachments_delete on public.deal_attachments;
create policy deal_attachments_delete on public.deal_attachments for delete to authenticated
  using (public.mi_rol() = 'admin'
         or (public.mi_rol() in ('seguimiento','tienda')
             and subido_por = auth.uid() and public.trato_visible(deal_id)));

-- Historial: hereda visibilidad; lo escriben los triggers. Inserción
-- directa solo en trato gestionable y a nombre propio.
drop policy if exists deal_history_select on public.deal_history;
create policy deal_history_select on public.deal_history for select to authenticated
  using (public.trato_visible(deal_id));
drop policy if exists deal_history_insert on public.deal_history;
create policy deal_history_insert on public.deal_history for insert to authenticated
  with check (public.trato_gestionable(deal_id) and autor_id = auth.uid());

-- Bucket privado de documentos/facturas de tratos (máx. 50 MB por archivo).
insert into storage.buckets (id, name, public, file_size_limit)
values ('deal-attachments', 'deal-attachments', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

-- Archivos del bucket: ruta "<deal_id>/<archivo>".
-- Leer/descargar: solo si el trato de la ruta es visible. Subir: solo en
-- trato gestionable. Actualizar: admin o quien lo subió (owner) con trato
-- gestionable. Eliminar: admin o quien lo subió, con el trato visible.
drop policy if exists deal_files_select on storage.objects;
create policy deal_files_select on storage.objects for select to authenticated
  using (bucket_id = 'deal-attachments' and public.trato_visible_ruta(name));
drop policy if exists deal_files_insert on storage.objects;
create policy deal_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'deal-attachments' and public.trato_gestionable_ruta(name));
drop policy if exists deal_files_update on storage.objects;
create policy deal_files_update on storage.objects for update to authenticated
  using (bucket_id = 'deal-attachments'
         and (public.mi_rol() = 'admin' or owner = auth.uid())
         and public.trato_visible_ruta(name))
  with check (bucket_id = 'deal-attachments'
              and (public.mi_rol() = 'admin'
                   or (owner = auth.uid() and public.trato_gestionable_ruta(name))));
drop policy if exists deal_files_delete on storage.objects;
create policy deal_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'deal-attachments'
         and (public.mi_rol() = 'admin'
              or (public.mi_rol() in ('seguimiento','tienda') and owner = auth.uid()))
         and public.trato_visible_ruta(name));

-- ===== Muro de actividad (vista unificada) =====
-- security_invoker: se aplican las RLS de cada tabla según quien consulta
-- (tienda solo ve actividad de entidades visibles para él). autor_nombre
-- cae al nombre histórico guardado si el perfil ya no existe.
create or replace view public.activity_feed
with (security_invoker = true) as
select
  'proyecto-' || h.id::text as id,
  'proyecto'::text as tipo,
  h.task_id as entidad_id,
  t.titulo as entidad_nombre,
  h.descripcion as descripcion,
  h.campo as campo,
  h.autor_id as autor_id,
  coalesce(p.nombre, p.email, h.autor_nombre) as autor_nombre,
  h.created_at as created_at
from public.project_history h
join public.project_tasks t on t.id = h.task_id
left join public.profiles p on p.id = h.autor_id
union all
select
  'lead-' || e.id::text,
  'lead'::text,
  e.lead_id,
  l.nombre || ' (' || l.negocio || ')',
  e.descripcion,
  e.tipo,
  e.created_by,
  coalesce(p.nombre, p.email, e.autor_nombre, e.autor),
  e.created_at
from public.lead_events e
join public.leads l on l.id = e.lead_id
left join public.profiles p on p.id = e.created_by
union all
select
  'trato-' || h.id::text,
  'trato'::text,
  h.deal_id,
  d.cliente || ' (' || d.negocio || ')',
  h.descripcion,
  h.campo,
  h.autor_id,
  coalesce(p.nombre, p.email, h.autor_nombre),
  h.created_at
from public.deal_history h
join public.deals d on d.id = h.deal_id
left join public.profiles p on p.id = h.autor_id;

grant select on public.activity_feed to authenticated;
