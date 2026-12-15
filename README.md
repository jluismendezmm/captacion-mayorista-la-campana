# Captación Mayorista La Campana — paquete de producción

App interna para captar y dar seguimiento a clientes mayoristas (negocios) de las 16 tiendas de Cremería La Campana. Sustituye/complementa la papeleta de papel: captura móvil en tienda, tablero central de seguimiento, reportes por tienda y colaborador, y exportación CSV lista para migrar a Zoho CRM.

**Stack:** Next.js (App Router, TypeScript) + Supabase (Postgres + Auth + Row Level Security) + Vercel. Todo en español, móvil primero.

**Roles:** `admin` ve y gestiona todo y es el **único que puede eliminar** leads · `seguimiento` (equipo central) ve todo y gestiona el pipeline, pero no elimina · `consulta` **solo lectura**: ve tablero, detalle, reportes y puede exportar CSV, pero no captura, no edita, no cambia estados, no agrega notas, no elimina ni importa · `tienda` captura leads de su tienda, ve los de su tienda y **puede agregar información** (editar/completar campos y notas de seguimiento), pero **no puede eliminar lo que ya capturó**: usa el botón **Solicitar eliminación** con motivo obligatorio y el administrador aprueba (elimina) o rechaza desde el tablero/detalle. Los permisos están forzados en las políticas RLS de Supabase, no solo en la pantalla. Marca visual: azul La Campana `#1b4da1` con acento amarillo `#ffca3e` y logotipo en `public/logo-la-campana.png`.

**Botón "+ Agregar lead" y tablero Kanban:** todo usuario que captura (`admin`, `seguimiento` y el usuario normal de `tienda`) ve siempre el botón destacado **+ Agregar lead** en el encabezado, junto al título del Tablero y como botón flotante en móvil/escritorio en las pantallas principales; solo `consulta` lo ve deshabilitado por ser solo lectura. El Tablero abre por defecto en **Kanban**, con una columna por estatus del pipeline (Nuevo, Contactado, Cotización enviada, Cliente mayorista, No contesta, No interesado), conteo por columna y tarjetas con los datos clave del lead; en móvil las columnas se desplazan horizontalmente. `admin`/`seguimiento` cambian el estatus arrastrando la tarjeta entre columnas o con el selector "Mover a" de cada tarjeta (queda registrado en el historial); `tienda` y `consulta` no pueden cambiar estatus. La vista **Lista** sigue disponible como alternancia y los filtros (búsqueda, estado, tienda, tipo de negocio, solicitudes de eliminación) aplican a ambas vistas.

---

## Despliegue paso a paso (30–45 minutos)

### 1. Crear el proyecto en Supabase (gratis)
1. Entra a https://supabase.com y crea una cuenta (puedes usar tu correo de Google).
2. **New project**: nombre `captacion-mayorista-la-campana`, contraseña de base de datos fuerte (guárdala), región la más cercana (ej. `us-east-1` o `us-west-1`).
3. Espera a que el proyecto termine de crearse.
4. En **Project Settings → API** copia dos datos:
   - **Project URL** → será `NEXT_PUBLIC_SUPABASE_URL`
   - **anon public key** → será `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - ⚠️ Nunca compartas ni subas la `service_role key`. No se usa en esta app.

### 2. Crear las tablas
1. En Supabase ve a **SQL Editor → New query**.
2. Pega completo el archivo `supabase/schema.sql` de este proyecto y pulsa **Run**.
3. Debe terminar sin errores. Crea `stores` (con las 16 tiendas), `profiles`, `leads`, `lead_events`, índices, trigger de `updated_at` y políticas RLS por rol/tienda.

### 3. Crear usuarios y perfiles
1. En Supabase ve a **Authentication → Users → Add user** y crea cada usuario con correo y contraseña:
   - 1 usuario tuyo (admin), 1–2 de seguimiento central, 1 por tienda (16) o por encargado de tienda.
   - Marca *Auto Confirm User* para que puedan entrar de inmediato.
2. Copia el **UUID** de cada usuario y crea su perfil en **SQL Editor**, ajustando datos:
   ```sql
   insert into public.profiles (id, email, nombre, rol, tienda) values
     ('UUID-DE-LUIS', 'luis@ejemplo.com', 'Luis', 'admin', null),
     ('UUID-CENTRAL', 'seguimiento@ejemplo.com', 'Equipo central', 'seguimiento', null),
     ('UUID-CONSULTA', 'consulta@ejemplo.com', 'Nombre Apellido', 'consulta', null),
     ('UUID-CENTRO', 'centro@ejemplo.com', 'Encargada Centro', 'tienda', 'Centro');
   ```
   - `rol` solo puede ser `admin`, `seguimiento`, `consulta` o `tienda`. Para `consulta` la columna `tienda` va en `null` (ve todo, solo lectura).
   - Si el rol es `tienda`, la columna `tienda` es obligatoria y debe coincidir exacto con el nombre en `stores`.
3. En **Authentication → Providers → Email**, desactiva *Allow new users to sign up* para que nadie se registre solo. Los usuarios los crea únicamente el admin.

### 4. Subir el código a GitHub
1. Crea un repositorio **privado** en https://github.com, ej. `captacion-mayorista-la-campana`.
2. Sube el contenido de esta carpeta (sin `node_modules`, sin `.env`). El `.gitignore` ya excluye lo sensible.

### 5. Desplegar en Vercel (gratis)
1. Entra a https://vercel.com con tu cuenta de GitHub.
2. **Add New → Project** e importa el repositorio. Vercel detecta Next.js solo; no cambies comandos.
3. En **Environment Variables** agrega:
   - `NEXT_PUBLIC_SUPABASE_URL` = tu Project URL de Supabase
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = tu anon public key
4. Pulsa **Deploy**. Al terminar tendrás una URL tipo `captacion-mayorista-la-campana.vercel.app`.
5. Entra con tu usuario admin y prueba: capturar un lead, verlo en Tablero, cambiar estado, exportar CSV.

### 6. Subdominio propio: mayoristas.cremerialacampana.com
1. En Vercel: **Project → Settings → Domains → Add** y escribe `mayoristas.cremerialacampana.com`.
2. Vercel te mostrará el registro a crear, normalmente un **CNAME**:
   - Tipo: `CNAME` · Nombre/Host: `mayoristas` · Valor/Destino: `cname.vercel-dns.com` (usa el valor exacto que te muestre Vercel).
3. Crea ese registro donde administras el DNS de `cremerialacampana.com` (Cloudflare u otro). No toques los registros del sitio principal ni del correo.
4. Espera la propagación (minutos a unas horas). Vercel emite el certificado HTTPS automáticamente.
5. Comparte con las tiendas solo la URL final y su usuario/contraseña por canal privado.

### 7. Operación semanal
- **Respaldo:** cada semana, en la app → **Datos → Exportar CSV**, y guarda el archivo en Google Drive. El plan gratuito de Supabase **no tiene respaldos automáticos**.
- **Revisión:** en **Reportes** revisa captación por tienda/colaborador y conversión a Cliente mayorista.

---

## Límites del plan gratuito y cuándo pagar

- **Supabase Free:** 500 MB de base de datos (cientos de miles de leads), 50,000 usuarios activos/mes, 1 GB de archivos. **Se pausa tras ~1 semana de inactividad** (con uso diario en tiendas no debería pasar; si se pausa, se reactiva desde el panel) y **sin respaldos automáticos** (por eso el CSV semanal).
- **Pasa a Supabase Pro (~$25 USD/mes)** cuando: la base sea crítica para ventas, necesites respaldos diarios automáticos, o no quieras riesgo de pausa.
- **Vercel Hobby** es gratuito para este uso interno. Pasa a Pro si necesitas equipo con varios miembros o analíticas avanzadas.
- **Siguiente fase comercial:** WhatsApp oficial multiagente (ya cotizados Whaticket/Cliengo), migración de la base a Zoho CRM conectado con Microsip y monedero Club La Campana. El CSV exportado ya trae las columnas para esa importación.

## Actualizar una instalación ya desplegada (rol consulta, solicitud de eliminación + marca azul)
1. En Supabase → **SQL Editor → New snippet**, pega completo `supabase/migracion-rol-consulta-y-marca.sql` y da **Run**. Es idempotente y no borra leads.
2. Sube los archivos cambiados a GitHub (reemplazando los de mismo nombre, incluyendo `public/logo-la-campana.png` y `app/icon.png` nuevos). Vercel redespliega solo al detectar el cambio en `main`.
3. Crea los usuarios nuevos en **Authentication → Users → Add user** (Auto Confirm User) y su fila en `profiles` con rol `consulta` o `tienda`, como en los ejemplos de arriba.
4. Prueba: entra como consulta (debe ver "Modo consulta: solo lectura", sin Capturar ni botones de edición) y como tienda (captura un lead, agrégale una nota, confirma que no hay botón de eliminar y que "Solicitar eliminación" pide motivo; luego entra como admin y aprueba o rechaza la solicitud desde el aviso del Tablero).

## Desarrollo local (opcional)
```bash
cp .env.example .env.local   # pega tus valores de Supabase
npm install
npm run dev                  # http://localhost:3000
```

## Prompt listo para continuar con Codex / ChatGPT
> Estoy desarrollando "Captación Mayorista La Campana", una app interna en Next.js (App Router, TypeScript) + Supabase (Postgres, Auth, RLS) desplegada en Vercel, en español es-MX y móvil primero. Captura leads mayoristas de 16 tiendas con roles admin (único que elimina, aprueba solicitudes de eliminación)/seguimiento/consulta (solo lectura)/tienda (captura y agrega información, solicita eliminación con motivo), pipeline de 6 estados (Nuevo, Contactado, Cotización enviada, Cliente mayorista, No contesta, No interesado), teléfono único de 10 dígitos con dedupe, reportes por tienda/colaborador y exportación CSV para Zoho CRM. El esquema está en `supabase/schema.sql`. Ayúdame a [describe el cambio] sin romper las políticas RLS ni exponer claves: solo se usan NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY. Explícame cada paso en español y entrégame el código completo de los archivos modificados.

## Seguridad y privacidad
- Nunca subas `.env` ni la `service_role key` a GitHub.
- El acceso está cerrado por login + RLS: una tienda no puede ver leads de otra.
- El formulario incluye consentimiento y aviso breve de privacidad; los datos son de negocios identificables, úsalos solo para la relación comercial.

## Verificación de este paquete
- `npm install` y `npm run build` ejecutados con éxito el 15 de diciembre de 2026 (Next.js 15.5.29), usando variables de entorno de ejemplo solo para compilar. Todas las rutas compilan: `/login`, `/captura`, `/tablero`, `/lead/[id]`, `/reportes`, `/datos`.
- No se crearon cuentas externas ni se incluyeron claves reales. El despliegue real requiere los pasos 1–6 de arriba con las cuentas de Luis.
