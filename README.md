# Captación Mayorista La Campana — paquete de producción

App interna para captar y dar seguimiento a clientes mayoristas (negocios) de las 16 tiendas de Cremería La Campana. Sustituye/complementa la papeleta de papel: captura móvil en tienda, tablero central de seguimiento, reportes por tienda y colaborador, y exportación CSV lista para migrar a Zoho CRM.

**Stack:** Next.js (App Router, TypeScript) + Supabase (Postgres + Auth + Row Level Security) + Vercel. Todo en español, móvil primero.

**Roles:** `admin` ve y gestiona todo y es el **único que puede eliminar** leads · `seguimiento` (equipo central) ve todo y gestiona el pipeline, pero no elimina · `consulta` **solo lectura**: ve tablero, detalle, reportes y puede exportar CSV, pero no captura, no edita, no cambia estados, no agrega notas, no elimina ni importa · `tienda` (usuario normal) al capturar **elige la sucursal que corresponde** en un selector con las 16 tiendas (preseleccionada la de su perfil, ya no queda fija en esa sucursal); ve los leads de su sucursal asignada **y los que él mismo capturó** aunque sean de otra sucursal, y **puede agregarles información** (editar/completar campos y notas de seguimiento) y **cambiar su estatus** en el Kanban, pero **no puede eliminar lo que ya capturó**: usa el botón **Solicitar eliminación** con motivo obligatorio y el administrador aprueba (elimina) o rechaza desde el tablero/detalle. Los permisos están forzados en las políticas RLS de Supabase, no solo en la pantalla. Marca visual: azul La Campana `#1b4da1` con acento amarillo `#ffca3e` y logotipo incrustado en el código (`lib/logo.ts`, data URI) para que se vea aunque la carpeta `public/` no se suba bien a GitHub; la copia en `public/logo-la-campana.png` se conserva como respaldo.

**Botón "+ Agregar lead" y tablero Kanban:** todo usuario que captura (`admin`, `seguimiento` y el usuario normal de `tienda`) ve siempre el botón destacado **+ Agregar lead** en el encabezado, junto al título del Tablero y como botón flotante en móvil/escritorio en las pantallas principales; solo `consulta` lo ve deshabilitado por ser solo lectura. El Tablero abre por defecto en **Kanban**, con una columna por estatus del pipeline (Nuevo, Contactado, Cotización enviada, Cliente mayorista, No contesta, No interesado), conteo por columna y tarjetas con los datos clave del lead; en móvil las columnas se desplazan horizontalmente. `admin`, `seguimiento` y el usuario normal de `tienda` cambian el estatus arrastrando la tarjeta entre columnas o con el selector "Mover a" de cada tarjeta, y también desde el detalle del lead (queda registrado en el historial); `tienda` solo sobre leads visibles para él. Solo `consulta` no puede cambiar estatus. La vista **Lista** sigue disponible como alternancia y los filtros (búsqueda, estado, tienda, tipo de negocio, solicitudes de eliminación) aplican a ambas vistas.

**Usuario normal que no puede capturar:** el usuario normal de una sucursal es rol `tienda` **con su sucursal asignada** en `profiles`; ese rol sí captura y agrega información. Si al entrar le aparece "puede ver la información, pero no capturar ni modificar leads", su perfil quedó como `consulta` (solo lectura), sin perfil o con otro valor. La pantalla de Captura ahora muestra el correo y el rol detectado para diagnosticarlo. Para corregirlo, corre en Supabase → SQL Editor el archivo `supabase/corregir-usuario-normal-tienda.sql`: primero lista perfiles y usuarios sin perfil (solo lectura) y trae plantillas comentadas de UPDATE/INSERT para dejarlo en `rol='tienda'` con su sucursal; edita correo/sucursal, descomenta y corre solo ese bloque. Después el usuario cierra sesión y vuelve a entrar. No uses alias como `usuario`/`normal`: la base de datos solo admite `admin`/`seguimiento`/`tienda`/`consulta` y las políticas RLS revisan el valor exacto.

---

## Despliegue paso a paso (30–45 minutos)

### 1. Crear el proyecto en Supabase (gratis)
1. Entra a https://supabase.com y crea una cuenta (puedes usar tu correo de Google).
2. **New project**: nombre `captacion-mayorista-la-campana`, contraseña de base de datos fuerte (guárdala), región la más cercana (ej. `us-east-1` o `us-west-1`).
3. Espera a que el proyecto termine de crearse.
4. En **Project Settings → API** copia dos datos:
   - **Project URL** → será `NEXT_PUBLIC_SUPABASE_URL`
   - **anon public key** → será `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - ⚠️ Nunca compartas ni subas la `service_role key` a GitHub o chat. Solo se usa en el servidor para crear usuarios desde la plataforma (sección Usuarios): va en Vercel como `SUPABASE_SERVICE_ROLE_KEY`, sin `NEXT_PUBLIC_` (ver la sección Usuarios/Actividad/Tratos al final).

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

## Actualizar: usuario normal elige sucursal + Kanban (paquete acumulativo)
Si el usuario normal no puede elegir sucursal al capturar (queda fija la de su perfil, ej. Centro) o el Tablero no muestra las tarjetas Kanban, es porque faltan archivos por subir a GitHub. Se resuelve en una sola subida:
1. En Supabase → **SQL Editor → New snippet**, pega completo `supabase/migracion-tienda-elige-sucursal.sql` y da **Run**. Es idempotente y no borra leads: `created_by` se llena solo con quien captura, tienda puede insertar para cualquier sucursal y ver/editar su sucursal + lo que capturó, sigue sin eliminar.
2. Sube a GitHub el contenido completo del ZIP acumulativo de cambios (incluye rol consulta/marca, botón + Agregar lead, Kanban, corrección de usuario normal, elección de sucursal, cambio de estatus por tienda y logo incrustado), reemplazando archivos y respetando carpetas. Vercel redespliega solo.
3. Prueba como usuario normal: en **+ Agregar lead** el selector "Sucursal que corresponde" trae preseleccionada su sucursal pero deja elegir otra; captura un lead de otra sucursal y confirma que aparece en su Tablero **Kanban** (vista por defecto, columnas por estatus) y que puede agregarle una nota; confirma que puede cambiar el estatus arrastrando la tarjeta o con "Mover a", pero no puede eliminar.

## Actualizar: tienda cambia estatus + logo incrustado (paquete acumulativo)
Si el Tablero sigue sin mostrar el Kanban o el logotipo aparece como error de carga, casi seguro el ZIP anterior no quedó subido completo en GitHub (carpetas nuevas como `public/` no llegaron a su ruta) o Vercel no redesplegó ese commit. Esta versión lo hace robusto: el logo va incrustado en `lib/logo.ts` y todo va en un solo ZIP acumulativo.
1. En Supabase → **SQL Editor → New snippet**, pega completo `supabase/migracion-tienda-cambia-estatus.sql` y da **Run**. Es idempotente y no borra leads: quita el bloqueo de estatus para tienda (sigue sin eliminar; solo admin elimina/aprueba solicitudes; consulta sigue solo lectura). Si aún no corriste las migraciones anteriores, córrelas antes en orden: `migracion-rol-consulta-y-marca.sql` y `migracion-tienda-elige-sucursal.sql`.
2. Descomprime el ZIP acumulativo `captacion-mayorista-cambios-completo.zip` y sube **todo su contenido** a GitHub (**Add file → Upload files**, arrastrando archivos y carpetas, reemplazando los de mismo nombre), Commit directo en `main`. Vercel redespliega solo.
3. **Verifica en GitHub** (en el repo, navegando carpetas): que exista `public/logo-la-campana.png` y que al abrir `app/tablero/page.tsx` el texto contenga `kanban`. Si falta algo, la subida quedó incompleta: repite el paso 2 arrastrando también las carpetas.
4. **Verifica en Vercel:** proyecto → **Deployments**, el despliegue más reciente debe decir **Ready** y su hora debe coincidir con la del commit que acabas de hacer. Si el último despliegue es anterior, Vercel no tomó el cambio.
5. Prueba como usuario normal: el logo se ve en el encabezado y en el login; el Tablero abre en **Kanban**; arrastra una tarjeta a otra columna o usa "Mover a" y confirma que el estatus cambia (también desde el detalle); confirma que sigue sin poder eliminar.

## Desarrollo local (opcional)
```bash
cp .env.example .env.local   # pega tus valores de Supabase
npm install
npm run dev                  # http://localhost:3000
```

## Prompt listo para continuar con Codex / ChatGPT
> Estoy desarrollando "Captación Mayorista La Campana", una app interna en Next.js (App Router, TypeScript) + Supabase (Postgres, Auth, RLS) desplegada en Vercel, en español es-MX y móvil primero. Captura leads mayoristas de 16 tiendas con roles admin (único que elimina, aprueba solicitudes de eliminación)/seguimiento/consulta (solo lectura)/tienda (captura, agrega información y cambia estatus de sus leads visibles; solicita eliminación con motivo, no elimina), pipeline de 6 estados (Nuevo, Contactado, Cotización enviada, Cliente mayorista, No contesta, No interesado), teléfono único de 10 dígitos con dedupe, reportes por tienda/colaborador y exportación CSV para Zoho CRM. El esquema está en `supabase/schema.sql`. Ayúdame a [describe el cambio] sin romper las políticas RLS ni exponer claves: en el navegador solo se usan NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY; la SUPABASE_SERVICE_ROLE_KEY vive solo en el servidor (rutas app/api/admin) y nunca se expone al cliente. Explícame cada paso en español y entrégame el código completo de los archivos modificados.

## Seguridad y privacidad
- Nunca subas `.env` ni la `service_role key` a GitHub.
- El acceso está cerrado por login + RLS: el usuario de tienda ve los leads de su sucursal asignada y los que él capturó (aunque haya elegido otra sucursal al capturar); no ve el resto de leads de otras sucursales y no elimina; sí cambia el estatus de sus leads visibles.
- El formulario incluye consentimiento y aviso breve de privacidad; los datos son de negocios identificables, úsalos solo para la relación comercial.

## Verificación de este paquete
- `npm install` y `npm run build` ejecutados con éxito el 15 de diciembre de 2026 (Next.js 15.5.29), usando variables de entorno de ejemplo solo para compilar. Todas las rutas compilan: `/login`, `/captura`, `/tablero`, `/lead/[id]`, `/reportes`, `/datos`.
- No se crearon cuentas externas ni se incluyeron claves reales. El despliegue real requiere los pasos 1–6 de arriba con las cuentas de Luis.

## Sección Proyectos (gestión de tareas)
Nueva sección **Proyectos** en el menú, para gestionar trabajo interno además de los leads mayoristas.

**Qué incluye:** vista **Kanban** por defecto (una columna por estado, fichas con **línea superior del color de su estado**, drag & drop entre columnas y selector "Mover a" para móvil) y vista **Lista**; filtros por búsqueda, responsable y etiqueta; botón **+ Nueva tarea** siempre visible para quien gestiona. Cada tarea tiene título, descripción, detalles, **responsable** elegido de las personas del sistema, **etiquetas**, **fecha de inicio y fecha final**, **barra de progreso** (manual, o calculada por subtareas completadas) y selector de **estatus tipo barra de progreso segmentada** en el detalle. Pestañas en la tarea: **Detalles, Subtareas, Comentarios, Documentos e Historial**. Las **subtareas** se abren como tarea completa (descripción, responsable, fechas, etiquetas, progreso, comentarios y documentos propios). **Notas/comentarios** con autor y marca de tiempo. Pestaña **Documentos**: adjuntar archivos a tarea o subtarea con comentario por documento, descargar (URL firmada temporal) y eliminar. **Historial de cambios** automático con marca de tiempo: creación, estado, responsable, fechas, progreso, completada, título, descripción, etiquetas, subtarea agregada/completada, comentario, documento adjuntado/eliminado.

**Estados personalizables (solo admin):** en **Proyectos → Estados y colores** el admin crea, renombra, cambia el **color** (se aplica a la columna y a la línea superior de las fichas), reordena (↑/↓) y elimina estados; si un estado tiene tareas, primero se elige a qué estado reasignarlas. Un estado marcado **final** completa la tarea al 100% cuando se mueve ahí. Estados por defecto: Pendiente (gris), En curso (azul La Campana), Bloqueada (rojo), En revisión (ámbar), Completada (verde, final).

**Reglas por rol en Proyectos:** `admin`, `seguimiento` y `tienda` (usuario normal) crean y gestionan tareas/subtareas, comentan y adjuntan documentos. `consulta` es **solo lectura**: ve todo y puede descargar documentos, pero no crea ni modifica. **Eliminar tarea/subtarea: solo admin o quien la creó.** Eliminar un documento: admin o quien lo subió. Todo forzado por RLS en Supabase, no solo en pantalla. Para poder asignar responsables, cualquier usuario con perfil puede ver el directorio interno de personas (nombre, correo, rol, sucursal); la gestión de perfiles sigue siendo solo del admin.

**Documentos:** se guardan en el bucket **privado** de Supabase Storage `project-attachments` (la migración lo crea con sus políticas). Máximo **50 MB por archivo** (límite del plan gratuito) y 1 GB total de archivos en el plan gratuito de Supabase; si se llena, toca borrar adjuntos viejos o pasar a Pro.

### Aplicar Proyectos en una instalación ya desplegada
1. En Supabase → **SQL Editor → New snippet**, pega completo `supabase/migracion-proyectos.sql` y da **Run**. Es idempotente y no borra leads ni tareas: crea `project_statuses`, `project_tasks`, `project_comments`, `project_history`, `project_attachments`, triggers de historial, políticas RLS y el bucket privado `project-attachments`. Si aún no corriste migraciones anteriores, córrelas antes en orden.
2. Sube a GitHub el contenido completo del ZIP acumulativo `captacion-mayorista-cambios-completo.zip` (**Add file → Upload files**, archivos y carpetas, reemplazando los de mismo nombre; incluye las carpetas nuevas `app/proyectos/`), Commit en `main`. Vercel redespliega solo.
3. Prueba: entra como admin, ve a **Proyectos**, crea una tarea con responsable, fechas y etiquetas; arrástrala a otra columna; ábrela y agrégale una subtarea, un comentario y un documento; revisa la pestaña **Historial**. En **Estados y colores** cambia el color de un estado y confirma que cambia la línea superior de las fichas. Entra como `consulta` y confirma que solo puede ver y descargar.


## Usuarios desde la plataforma, muro de Actividad y Tratos

### Usuarios (solo admin)
Nueva sección **Usuarios** en el menú, visible solo para el administrador: lista de miembros (nombre, correo, rol, sucursal, fecha de alta, activo/desactivado), **crear usuario** con nombre, correo, contraseña temporal (la defines tú o el sistema genera una y la muestra **una sola vez**), rol **Administrador** o **Usuario normal** (también seguimiento/consulta) y sucursal para el usuario normal; **cambiar el rol** de un miembro existente y **desactivar/reactivar** (desactivado no puede iniciar sesión). Nadie puede quitarse a sí mismo el rol admin ni desactivarse.

Reglas: el **admin** crea otros miembros, elimina leads y cambia todo tipo de información. El **usuario normal** (`tienda`) agrega leads, crea y modifica tareas y tratos, cambia estatus, pero **no elimina leads** (solicita la eliminación al admin). `consulta` sigue solo lectura.

**Seguridad:** crear usuarios de Auth requiere la clave `service_role`, que se usa **solo en el servidor** (rutas `app/api/admin/users`), verificando antes sesión + perfil admin. La clave vive en la variable de entorno de servidor `SUPABASE_SERVICE_ROLE_KEY` (sin `NEXT_PUBLIC_`): nunca llega al navegador, no va en el código ni en GitHub y no se comparte en chat. Si la variable falta, la pantalla Usuarios muestra el aviso de configuración pendiente y la lista sigue visible, pero no se pueden crear ni desactivar usuarios.

### Muro de Actividad
Nueva sección **Actividad**: línea de tiempo descendente que une el historial de **proyectos**, **leads** y **tratos** (vista SQL `activity_feed` con `security_invoker`, así cada quien ve solo la actividad de lo que puede ver; ej. el usuario normal solo la de sus leads visibles). Cada cambio muestra tipo, entidad enlazada, descripción, autor y marca de tiempo. Filtros por **usuario**, **fecha** (hoy, 7/30 días o rango desde/hasta), **tipo de actividad** (proyecto, lead o trato) y búsqueda por texto. Muestra los 300 cambios más recientes según filtros.

### Tratos
Nueva sección **Tratos**, con vistas **Kanban** (por defecto, drag & drop + "Mover a", línea superior del color del estado, total estimado por columna) y **Lista** horizontal (una fila por trato: cliente, negocio, estado, responsable, valor estimado, fecha prevista de cierre, actividad siguiente, actualizado; ordenable y con filtros de búsqueda/responsable/estado). Botón **+ Nuevo trato** siempre visible para quien gestiona.

Estados en orden: **Calificado, Contacto establecido, Demostración programada, Propuesta enviada, Negociación comenzada**, más **Ganado** (verde) y **Perdido** (rojo) como estados finales de cierre.

Cada ficha de trato incluye: nombre de cliente, nombre de negocio, datos de contacto (teléfono, correo, dirección), **productos que cotiza** (producto, presentación, cantidad, precio estimado, subtotal y total; el total puede pasarse al valor estimado), **valor estimado de la cotización**, **responsable**, **participantes internos** (involucrados, selección múltiple), **fecha prevista de cierre**, **vínculo a una ficha de proyecto** (selector de tarea, con enlace al proyecto), **descripción y detalles**, **documentos adjuntos** y espacio específico para **adjuntar factura** (ambos con comentario, descarga y eliminación, visibles en Detalles y en la pestaña Documentos), **planificador de reuniones/agenda** (título, tipo, fecha/hora, duración, participantes internos, notas; próximas y pasadas), **área de notas** con marca de tiempo, **selector de actividad siguiente** (mensaje, llamada, reunión, videollamada, demostración, degustación, visita) con fecha/hora, selector de estatus tipo barra segmentada e **historial de cambios** automático.

Reglas por rol en Tratos: `admin`, `seguimiento` y `tienda` (usuario normal) crean y gestionan tratos, productos, reuniones, notas y documentos; `consulta` solo lectura y descarga. **Eliminar un trato: solo admin o quien lo creó.** Eliminar un documento/factura: admin o quien lo subió. Documentos en el bucket privado `deal-attachments` (máx. 50 MB por archivo, 1 GB total en plan gratuito, compartido con el resto de archivos de Supabase).

### Aplicar Usuarios + Actividad + Tratos en una instalación ya desplegada
1. **Supabase primero:** SQL Editor → New snippet, pega completo `supabase/migracion-usuarios-actividad-tratos.sql` y da **Run**. Es idempotente y no borra leads, tareas ni usuarios: agrega `profiles.activo`, las tablas de tratos con historial y RLS, el bucket privado `deal-attachments` y la vista `activity_feed`. Si faltan migraciones anteriores, córrelas antes en orden.
2. **Variable de servidor en Vercel:** en Supabase → **Project Settings → API Keys**, copia la clave **service_role** (secret). En Vercel → tu proyecto → **Settings → Environment Variables**, agrega `SUPABASE_SERVICE_ROLE_KEY` con ese valor, entorno **Production** (y Preview si lo usas). ⚠️ Pégala **solo ahí**: nunca en el código, GitHub, chat o correo, y nunca con prefijo `NEXT_PUBLIC_`.
3. **GitHub después:** sube todo el contenido del ZIP acumulativo `captacion-mayorista-cambios-completo.zip` (**Add file → Upload files**, archivos y carpetas, incluye las carpetas nuevas `app/usuarios/`, `app/actividad/`, `app/tratos/` y `app/api/`), Commit en `main`. Vercel redespliega solo (necesario también para que tome la variable nueva).
4. **Prueba:** como admin entra a **Usuarios** y crea un usuario normal (con sucursal) y otro admin de prueba; entra con el normal y confirma que puede agregar leads, crear tareas y tratos y cambiar estatus, pero no eliminar leads ni ver la sección Usuarios. En **Actividad** filtra por usuario, fecha y tipo (proyecto/lead/trato). En **Tratos** crea un trato, muévelo de columna en el Kanban, agrégale productos, adjunta una factura, agenda una reunión y revisa su Historial.

## Permisos de visibilidad, eliminar usuarios y menú solo con sesión

### Matriz de permisos por rol

| Rol | Ve | Crea / modifica / comenta | Elimina | Usuarios |
|---|---|---|---|---|
| `admin` | Todo: leads, tratos, tareas, actividad, reportes | Todo | Leads, tareas, tratos, documentos y usuarios | Sí: crear, cambiar rol, desactivar/reactivar y **eliminar** |
| `seguimiento` | Todo, incluida la información de usuarios normales y consulta | Leads, tareas, tratos, comentarios y documentos | Solo tareas/tratos que creó y sus propios comentarios/documentos/reuniones; **no elimina leads** | No |
| `consulta` | Todo, solo lectura y descarga de documentos | Nada: no crea, no modifica, no comenta | Nada, ni lo propio de antes | No |
| `tienda` (usuario normal) | Solo lo suyo: leads que capturó, tratos creados/responsable/participante, tareas creadas/asignadas/vinculadas y la actividad/reportes de eso | Sus leads (elige sucursal al capturar, agrega información, cambia estatus), sus tratos y sus tareas; en tareas asignadas puede hacer cambios | Solo tareas/tratos que él creó; **no elimina leads** (solicita al admin) ni tareas asignadas por otro | No |

Detalles que aplica la base de datos (RLS), no solo la pantalla:

- El usuario normal ya **no** ve leads de su sucursal capturados por otros: solo los suyos (`created_by`). Elegir otra sucursal al capturar no amplía su visibilidad.
- Subtareas, comentarios, documentos, reuniones, productos, participantes, historial y archivos heredan la visibilidad de su tarea/trato/lead. Si le asignan una subtarea, ve sus ancestros como contexto de **solo lectura** (sin hermanas); sus descendientes sí los gestiona.
- Leads, tratos o tareas existentes **sin creador** (`created_by`/`creado_por` nulo) quedan visibles solo para admin, seguimiento y consulta hasta que el admin los reasigne. Así no se filtra información al endurecer permisos.
- Un usuario desactivado (`profiles.activo = false`) no ve ni escribe nada.
- El directorio de perfiles (nombre, correo, rol, sucursal) sigue visible para roles activos, porque se necesita para asignar responsables y participantes. No guardes datos sensibles en `profiles`.

### Eliminar usuarios (solo admin)

En **Usuarios**, cada miembro tiene botón **Eliminar usuario** (excepto tu propia fila). Pide confirmación fuerte: escribir el correo exacto. Nadie puede eliminarse a sí mismo ni eliminar al último admin activo. Requiere `SUPABASE_SERVICE_ROLE_KEY` en Vercel (solo servidor). Al eliminar se borra la cuenta de acceso y el perfil, pero **el contenido de negocio queda**: leads, tareas y tratos permanecen, el responsable/creador queda sin asignar y el nombre histórico del autor se conserva en historiales y actividad. Desactivar/reactivar sigue disponible como alternativa reversible.

### Menú solo con sesión

En la pantalla de inicio de sesión no aparecen Tablero, Proyectos, Tratos, Actividad, Usuarios, Reportes, Datos, Salir ni Agregar lead: solo el logo, el título y el formulario. El menú aparece al iniciar sesión; sin sesión, cualquier ruta interna redirige a `/login`.

### Aplicar permisos de visibilidad en una instalación ya desplegada

1. **Supabase primero:** SQL Editor → New snippet, pega completo `supabase/migracion-permisos-visibilidad.sql` y da **Run**. Es idempotente, va en transacción y no borra leads, tareas, tratos ni usuarios: reescribe las políticas RLS de visibilidad, ajusta llaves foráneas para poder eliminar usuarios sin borrar contenido y conserva nombres históricos de autor. Si faltan migraciones anteriores, córrelas antes en orden.
2. **GitHub después:** sube todo el contenido del ZIP acumulativo `captacion-mayorista-cambios-completo.zip` (incluye `middleware.ts` y la migración nueva), Commit en `main`. Vercel redespliega solo.
3. **Prueba por rol:** sin sesión confirma que `/login` no muestra menú y que entrar directo a `/tablero` redirige a login. Como admin confirma que ves todo y que Usuarios trae Eliminar usuario. Como seguimiento confirma que ves todo, creas/comentas y no ves Usuarios ni puedes eliminar leads. Como consulta confirma que ves todo pero no puedes crear ni comentar. Como usuario normal confirma que solo ves tus leads, tus tratos y tus tareas/asignadas, que en una tarea asignada puedes cambiar pero no eliminar, y que tu Actividad y Reportes solo traen lo tuyo.

## Error al capturar como usuario normal: "new row violates row-level security policy for table leads"

Si al guardar un lead como usuario normal aparece ese error, corre en Supabase → **SQL Editor → New snippet** el archivo `supabase/migracion-corregir-captura-leads.sql` completo y da **Run**. Es idempotente, no borra leads ni usuarios, y deja el estado final correcto aunque las migraciones anteriores se hayan corrido en otro orden: normaliza `profiles.activo` (sin nulos, default `true`) y el rol, recrea triggers de autoría/evento "creado", elimina **todas** las políticas previas de `leads`/`lead_events` (incluidas restrictivas o viejas por sucursal) y crea solo las finales. Al final muestra un diagnóstico de solo lectura: cada perfil debe salir con su rol y `activo=true` (el usuario normal, `rol=tienda`), y deben quedar solo 4 políticas en `leads` y 2 en `lead_events`.

La causa corregida: la política SELECT de `leads` usaba `lead_visible(id)`, una función que vuelve a consultar la tabla `leads`; en la captura (`INSERT ... RETURNING`) esa función puede no ver la fila recién insertada y Postgres rechaza el guardado aunque el INSERT estaba permitido. Ahora SELECT/UPDATE evalúan directo `created_by` de la fila. Si tras la migración el error sigue, revisa el diagnóstico: usuario sin perfil, con rol `consulta`, desactivado (`activo=false`) o sin sucursal debe corregirlo el admin en **Usuarios**; después el usuario cierra sesión y vuelve a entrar. La pantalla de Captura ya no muestra el error crudo: avisa que no tiene permiso de captura, conserva el formulario y muestra correo/rol/activo/tienda para el administrador.
