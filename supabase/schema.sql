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

-- Protección: tienda SÍ cambia el estatus de sus leads visibles, pero no
-- puede cambiar el creador del lead (created_by queda como quien capturó).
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
--           sean de otra sucursal (created_by = su usuario); SÍ cambia el
--           estatus de esos leads, pero NO elimina: solicita la eliminación
--           al admin con motivo.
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

-- ===== Proyectos (gestión de tareas) =====

-- Directorio interno: para asignar responsables, cualquier usuario con perfil
-- puede ver la lista de personas del sistema (nombre/correo/rol/sucursal).
-- La gestión de perfiles sigue siendo solo del admin.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda','consulta'));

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
  texto text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.project_history (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.project_tasks(id) on delete cascade,
  autor_id uuid references public.profiles(id) on delete set null default auth.uid(),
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
  comentario text,
  created_at timestamptz not null default now()
);

create index if not exists idx_project_tasks_status on public.project_tasks(status_id, orden);
create index if not exists idx_project_tasks_parent on public.project_tasks(parent_id);
create index if not exists idx_project_tasks_responsable on public.project_tasks(responsable_id);
create index if not exists idx_project_comments_task on public.project_comments(task_id, created_at);
create index if not exists idx_project_history_task on public.project_history(task_id, created_at desc);
create index if not exists idx_project_attachments_task on public.project_attachments(task_id, created_at desc);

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
  if auth.uid() is not null then new.creado_por = auth.uid(); end if;
  return new;
end; $$;
drop trigger if exists trg_project_tasks_creador on public.project_tasks;
create trigger trg_project_tasks_creador before insert on public.project_tasks
  for each row execute function public.forzar_creado_por_tarea();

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

-- Estados: todos leen; solo admin crea/edita/reordena/elimina.
drop policy if exists project_statuses_select on public.project_statuses;
create policy project_statuses_select on public.project_statuses for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda','consulta'));
drop policy if exists project_statuses_admin on public.project_statuses;
create policy project_statuses_admin on public.project_statuses for all to authenticated
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');

-- Tareas: admin/seguimiento/tienda crean y gestionan; consulta solo lectura.
-- Eliminar tarea/subtarea: admin o quien la creó (consulta nunca).
drop policy if exists project_tasks_select on public.project_tasks;
create policy project_tasks_select on public.project_tasks for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda','consulta'));
drop policy if exists project_tasks_insert on public.project_tasks;
create policy project_tasks_insert on public.project_tasks for insert to authenticated
  with check (public.mi_rol() in ('admin','seguimiento','tienda'));
drop policy if exists project_tasks_update on public.project_tasks;
create policy project_tasks_update on public.project_tasks for update to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda'))
  with check (public.mi_rol() in ('admin','seguimiento','tienda'));
drop policy if exists project_tasks_delete on public.project_tasks;
create policy project_tasks_delete on public.project_tasks for delete to authenticated
  using (public.mi_rol() = 'admin'
         or (public.mi_rol() in ('seguimiento','tienda') and creado_por = auth.uid()));

-- Comentarios: todos leen; gestionan (no consulta) comentan a su nombre.
drop policy if exists project_comments_select on public.project_comments;
create policy project_comments_select on public.project_comments for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda','consulta'));
drop policy if exists project_comments_insert on public.project_comments;
create policy project_comments_insert on public.project_comments for insert to authenticated
  with check (public.mi_rol() in ('admin','seguimiento','tienda') and autor_id = auth.uid());
drop policy if exists project_comments_update on public.project_comments;
create policy project_comments_update on public.project_comments for update to authenticated
  using (public.mi_rol() = 'admin' or autor_id = auth.uid())
  with check (public.mi_rol() = 'admin' or autor_id = auth.uid());
drop policy if exists project_comments_delete on public.project_comments;
create policy project_comments_delete on public.project_comments for delete to authenticated
  using (public.mi_rol() = 'admin' or autor_id = auth.uid());

-- Historial: todos leen; lo escriben los triggers (security definer).
drop policy if exists project_history_select on public.project_history;
create policy project_history_select on public.project_history for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda','consulta'));
drop policy if exists project_history_insert on public.project_history;
create policy project_history_insert on public.project_history for insert to authenticated
  with check (public.mi_rol() in ('admin','seguimiento','tienda') and autor_id = auth.uid());

-- Adjuntos (metadatos): todos leen; gestionan suben a su nombre;
-- comentar/editar y eliminar: admin o quien lo subió. Consulta solo descarga.
drop policy if exists project_attachments_select on public.project_attachments;
create policy project_attachments_select on public.project_attachments for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda','consulta'));
drop policy if exists project_attachments_insert on public.project_attachments;
create policy project_attachments_insert on public.project_attachments for insert to authenticated
  with check (public.mi_rol() in ('admin','seguimiento','tienda') and subido_por = auth.uid());
drop policy if exists project_attachments_update on public.project_attachments;
create policy project_attachments_update on public.project_attachments for update to authenticated
  using (public.mi_rol() = 'admin' or subido_por = auth.uid())
  with check (public.mi_rol() = 'admin' or subido_por = auth.uid());
drop policy if exists project_attachments_delete on public.project_attachments;
create policy project_attachments_delete on public.project_attachments for delete to authenticated
  using (public.mi_rol() = 'admin' or subido_por = auth.uid());

-- Bucket privado de documentos de proyectos (máx. 50 MB por archivo,
-- límite del plan gratuito de Supabase Storage).
insert into storage.buckets (id, name, public, file_size_limit)
values ('project-attachments', 'project-attachments', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

-- Archivos del bucket: ruta "<task_id>/<archivo>".
-- Leer/descargar: cualquier rol con perfil (incluye consulta).
-- Subir: admin/seguimiento/tienda. Eliminar: admin o quien lo subió (owner).
drop policy if exists project_files_select on storage.objects;
create policy project_files_select on storage.objects for select to authenticated
  using (bucket_id = 'project-attachments'
         and public.mi_rol() in ('admin','seguimiento','tienda','consulta'));
drop policy if exists project_files_insert on storage.objects;
create policy project_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'project-attachments'
              and public.mi_rol() in ('admin','seguimiento','tienda'));
drop policy if exists project_files_update on storage.objects;
create policy project_files_update on storage.objects for update to authenticated
  using (bucket_id = 'project-attachments'
         and (public.mi_rol() = 'admin' or owner = auth.uid()))
  with check (bucket_id = 'project-attachments'
              and (public.mi_rol() = 'admin' or owner = auth.uid()));
drop policy if exists project_files_delete on storage.objects;
create policy project_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'project-attachments'
         and (public.mi_rol() = 'admin' or owner = auth.uid()));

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
  created_at timestamptz not null default now()
);

create table if not exists public.deal_comments (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  autor_id uuid references public.profiles(id) on delete set null default auth.uid(),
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
  comentario text,
  es_factura boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.deal_history (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  autor_id uuid references public.profiles(id) on delete set null default auth.uid(),
  campo text not null,
  valor_anterior text,
  valor_nuevo text,
  descripcion text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_deals_status on public.deals(status_id, orden);
create index if not exists idx_deals_responsable on public.deals(responsable_id);
create index if not exists idx_deals_cierre on public.deals(fecha_cierre);
create index if not exists idx_deals_proyecto on public.deals(proyecto_id);
create index if not exists idx_deal_products_deal on public.deal_products(deal_id, created_at);
create index if not exists idx_deal_meetings_deal on public.deal_meetings(deal_id, fecha_hora);
create index if not exists idx_deal_comments_deal on public.deal_comments(deal_id, created_at);
create index if not exists idx_deal_attachments_deal on public.deal_attachments(deal_id, created_at desc);
create index if not exists idx_deal_history_deal on public.deal_history(deal_id, created_at desc);

drop trigger if exists trg_deal_statuses_updated on public.deal_statuses;
create trigger trg_deal_statuses_updated before update on public.deal_statuses
  for each row execute function public.set_updated_at();
drop trigger if exists trg_deals_updated on public.deals;
create trigger trg_deals_updated before update on public.deals
  for each row execute function public.set_updated_at();

create or replace function public.forzar_creado_por_trato()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then new.creado_por = auth.uid(); end if;
  return new;
end; $$;
drop trigger if exists trg_deals_creador on public.deals;
create trigger trg_deals_creador before insert on public.deals
  for each row execute function public.forzar_creado_por_trato();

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
alter table public.deal_products enable row level security;
alter table public.deals enable row level security;
alter table public.deal_participants enable row level security;
alter table public.deal_meetings enable row level security;
alter table public.deal_comments enable row level security;
alter table public.deal_attachments enable row level security;
alter table public.deal_history enable row level security;

-- Estados de trato: todos leen; solo admin modifica.
drop policy if exists deal_statuses_select on public.deal_statuses;
create policy deal_statuses_select on public.deal_statuses for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda','consulta'));
drop policy if exists deal_statuses_admin on public.deal_statuses;
create policy deal_statuses_admin on public.deal_statuses for all to authenticated
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');

-- Tratos: admin/seguimiento/tienda gestionan; consulta lectura;
-- eliminar trato: admin o quien lo creó.
drop policy if exists deals_select on public.deals;
create policy deals_select on public.deals for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda','consulta'));
drop policy if exists deals_insert on public.deals;
create policy deals_insert on public.deals for insert to authenticated
  with check (public.mi_rol() in ('admin','seguimiento','tienda'));
drop policy if exists deals_update on public.deals;
create policy deals_update on public.deals for update to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda'))
  with check (public.mi_rol() in ('admin','seguimiento','tienda'));
drop policy if exists deals_delete on public.deals;
create policy deals_delete on public.deals for delete to authenticated
  using (public.mi_rol() = 'admin'
         or (public.mi_rol() in ('seguimiento','tienda') and creado_por = auth.uid()));

-- Tablas hijas de tratos: lectura todos; escritura quien gestiona.
drop policy if exists deal_products_select on public.deal_products;
create policy deal_products_select on public.deal_products for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda','consulta'));
drop policy if exists deal_products_write on public.deal_products;
create policy deal_products_write on public.deal_products for all to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda'))
  with check (public.mi_rol() in ('admin','seguimiento','tienda'));

drop policy if exists deal_participants_select on public.deal_participants;
create policy deal_participants_select on public.deal_participants for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda','consulta'));
drop policy if exists deal_participants_write on public.deal_participants;
create policy deal_participants_write on public.deal_participants for all to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda'))
  with check (public.mi_rol() in ('admin','seguimiento','tienda'));

drop policy if exists deal_meetings_select on public.deal_meetings;
create policy deal_meetings_select on public.deal_meetings for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda','consulta'));
drop policy if exists deal_meetings_insert on public.deal_meetings;
create policy deal_meetings_insert on public.deal_meetings for insert to authenticated
  with check (public.mi_rol() in ('admin','seguimiento','tienda') and creado_por = auth.uid());
drop policy if exists deal_meetings_update on public.deal_meetings;
create policy deal_meetings_update on public.deal_meetings for update to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda'))
  with check (public.mi_rol() in ('admin','seguimiento','tienda'));
drop policy if exists deal_meetings_delete on public.deal_meetings;
create policy deal_meetings_delete on public.deal_meetings for delete to authenticated
  using (public.mi_rol() = 'admin' or creado_por = auth.uid());

drop policy if exists deal_comments_select on public.deal_comments;
create policy deal_comments_select on public.deal_comments for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda','consulta'));
drop policy if exists deal_comments_insert on public.deal_comments;
create policy deal_comments_insert on public.deal_comments for insert to authenticated
  with check (public.mi_rol() in ('admin','seguimiento','tienda') and autor_id = auth.uid());
drop policy if exists deal_comments_update on public.deal_comments;
create policy deal_comments_update on public.deal_comments for update to authenticated
  using (public.mi_rol() = 'admin' or autor_id = auth.uid())
  with check (public.mi_rol() = 'admin' or autor_id = auth.uid());
drop policy if exists deal_comments_delete on public.deal_comments;
create policy deal_comments_delete on public.deal_comments for delete to authenticated
  using (public.mi_rol() = 'admin' or autor_id = auth.uid());

drop policy if exists deal_attachments_select on public.deal_attachments;
create policy deal_attachments_select on public.deal_attachments for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda','consulta'));
drop policy if exists deal_attachments_insert on public.deal_attachments;
create policy deal_attachments_insert on public.deal_attachments for insert to authenticated
  with check (public.mi_rol() in ('admin','seguimiento','tienda') and subido_por = auth.uid());
drop policy if exists deal_attachments_update on public.deal_attachments;
create policy deal_attachments_update on public.deal_attachments for update to authenticated
  using (public.mi_rol() = 'admin' or subido_por = auth.uid())
  with check (public.mi_rol() = 'admin' or subido_por = auth.uid());
drop policy if exists deal_attachments_delete on public.deal_attachments;
create policy deal_attachments_delete on public.deal_attachments for delete to authenticated
  using (public.mi_rol() = 'admin' or subido_por = auth.uid());

drop policy if exists deal_history_select on public.deal_history;
create policy deal_history_select on public.deal_history for select to authenticated
  using (public.mi_rol() in ('admin','seguimiento','tienda','consulta'));
drop policy if exists deal_history_insert on public.deal_history;
create policy deal_history_insert on public.deal_history for insert to authenticated
  with check (public.mi_rol() in ('admin','seguimiento','tienda') and autor_id = auth.uid());

-- Bucket privado de documentos/facturas de tratos (máx. 50 MB por archivo).
insert into storage.buckets (id, name, public, file_size_limit)
values ('deal-attachments', 'deal-attachments', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists deal_files_select on storage.objects;
create policy deal_files_select on storage.objects for select to authenticated
  using (bucket_id = 'deal-attachments'
         and public.mi_rol() in ('admin','seguimiento','tienda','consulta'));
drop policy if exists deal_files_insert on storage.objects;
create policy deal_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'deal-attachments'
              and public.mi_rol() in ('admin','seguimiento','tienda'));
drop policy if exists deal_files_update on storage.objects;
create policy deal_files_update on storage.objects for update to authenticated
  using (bucket_id = 'deal-attachments'
         and (public.mi_rol() = 'admin' or owner = auth.uid()))
  with check (bucket_id = 'deal-attachments'
              and (public.mi_rol() = 'admin' or owner = auth.uid()));
drop policy if exists deal_files_delete on storage.objects;
create policy deal_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'deal-attachments'
         and (public.mi_rol() = 'admin' or owner = auth.uid()));

-- ===== Muro de actividad (vista unificada) =====
-- security_invoker: se aplican las RLS de cada tabla según quien consulta
-- (ej. tienda solo ve actividad de leads visibles para él).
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
  coalesce(p.nombre, p.email) as autor_nombre,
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
  coalesce(p.nombre, p.email, e.autor),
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
  coalesce(p.nombre, p.email),
  h.created_at
from public.deal_history h
join public.deals d on d.id = h.deal_id
left join public.profiles p on p.id = h.autor_id;

grant select on public.activity_feed to authenticated;
