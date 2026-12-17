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
