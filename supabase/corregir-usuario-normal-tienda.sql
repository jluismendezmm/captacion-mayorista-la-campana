-- Corregir usuario normal de tienda — Captación Mayorista La Campana
-- Caso: al entrar como usuario normal aparece "puede ver la información,
-- pero no capturar ni modificar leads". Eso pasa cuando en public.profiles
-- el usuario quedó con rol 'consulta' (solo lectura), sin perfil, o con un
-- valor distinto. El usuario normal que captura es rol = 'tienda' + su
-- sucursal en la columna tienda.
--
-- Seguridad: tal como está, este archivo SOLO lee (pasos 1 y 2). Los pasos
-- 3 y 4 están comentados: edita correo/sucursal/nombre, quita los "--" de
-- ese bloque y córrelo aparte en Supabase -> SQL Editor -> New snippet.

-- 1) Ver todos los perfiles actuales (correo, rol, tienda).
select p.email, p.nombre, p.rol, p.tienda, p.id
from public.profiles p
order by p.rol, p.email;

-- 2) Ver usuarios de Authentication que NO tienen perfil asignado
--    (esos tampoco pueden capturar hasta crear su fila en profiles).
select u.email, u.id, u.created_at
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
order by u.email;

-- Sucursales válidas para la columna tienda (exactas, con acentos):
-- Agua Santa, Atenas, Araucarias, Banderilla, Bugambilias, Campo de Tiro,
-- Central, Centro, Cristal, Ébano, Jardines, Poeta, Rotonda, San Bruno,
-- Sauces, Sumidero.

-- 3) PLANTILLA: el usuario YA tiene perfil pero con rol equivocado
--    (por ejemplo 'consulta'). Cambia el correo y la sucursal, descomenta
--    y corre solo este bloque.
-- update public.profiles
-- set rol = 'tienda',
--     tienda = 'Centro'          -- <- sucursal del usuario
-- where lower(email) = lower('correo-del-usuario@ejemplo.com')  -- <- su correo
-- returning email, nombre, rol, tienda;

-- 4) PLANTILLA: el usuario NO tiene perfil. Crea su fila buscando el UUID
--    por correo en auth.users, en un solo statement. Cambia correo, nombre
--    y sucursal, descomenta y corre solo este bloque. Si el correo no
--    existe en Authentication, no inserta nada (revisa el paso 2).
-- insert into public.profiles (id, email, nombre, rol, tienda)
-- select u.id, u.email, 'Nombre del colaborador', 'tienda', 'Centro'
-- from auth.users u
-- where lower(u.email) = lower('correo-del-usuario@ejemplo.com')
-- on conflict (id) do update
--   set rol = excluded.rol, tienda = excluded.tienda, email = excluded.email
-- returning email, nombre, rol, tienda;

-- Después de corregir: el usuario cierra sesión en la app y vuelve a
-- entrar; debe ver el botón "+ Agregar lead" activo y poder capturar
-- leads de su sucursal.
