import { NextResponse } from "next/server";
import { clienteServiceRole, verificarAdmin, ROLES_VALIDOS } from "@/lib/supabase/admin";
import { TIENDAS } from "@/lib/constants";

// PATCH /api/admin/users/[id] — cambiar nombre/rol/sucursal o desactivar/reactivar.
// Solo admin. Nadie puede quitarse a sí mismo el rol admin ni desactivarse.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await verificarAdmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { id } = await params;

  let cuerpo: any;
  try { cuerpo = await req.json(); } catch {
    return NextResponse.json({ error: "Datos inválidos." }, { status: 400 });
  }

  const cambios: Record<string, unknown> = {};
  if (cuerpo.nombre !== undefined) {
    const nombre = String(cuerpo.nombre).trim();
    if (!nombre) return NextResponse.json({ error: "El nombre no puede quedar vacío." }, { status: 400 });
    cambios.nombre = nombre;
  }
  if (cuerpo.rol !== undefined) {
    const rol = String(cuerpo.rol).trim().toLowerCase();
    if (!(ROLES_VALIDOS as readonly string[]).includes(rol)) {
      return NextResponse.json({ error: "Rol inválido." }, { status: 400 });
    }
    if (id === auth.user.id && rol !== "admin") {
      return NextResponse.json({ error: "No puedes quitarte a ti mismo el rol de administrador." }, { status: 400 });
    }
    cambios.rol = rol;
    if (rol !== "tienda") cambios.tienda = null;
  }
  if (cuerpo.tienda !== undefined) {
    const tienda = cuerpo.tienda ? String(cuerpo.tienda).trim() : null;
    if (tienda && !(TIENDAS as readonly string[]).includes(tienda)) {
      return NextResponse.json({ error: "Sucursal inválida." }, { status: 400 });
    }
    cambios.tienda = tienda;
  }
  // Si el rol final es tienda, la sucursal es obligatoria.
  const { data: actual } = await auth.supabase
    .from("profiles").select("rol, tienda").eq("id", id).single();
  if (!actual) return NextResponse.json({ error: "Usuario no encontrado." }, { status: 404 });
  const rolFinal = (cambios.rol as string) || actual.rol;
  const tiendaFinal = cambios.tienda !== undefined ? cambios.tienda : actual.tienda;
  if (rolFinal === "tienda" && !tiendaFinal) {
    return NextResponse.json({ error: "El usuario normal necesita una sucursal." }, { status: 400 });
  }

  let activo: boolean | undefined;
  if (cuerpo.activo !== undefined) {
    activo = Boolean(cuerpo.activo);
    if (id === auth.user.id && !activo) {
      return NextResponse.json({ error: "No puedes desactivarte a ti mismo." }, { status: 400 });
    }
    cambios.activo = activo;
  }

  if (Object.keys(cambios).length === 0) {
    return NextResponse.json({ error: "No hay cambios que aplicar." }, { status: 400 });
  }

  // Desactivar/reactivar también bloquea el acceso en Auth (ban), para que
  // no pueda iniciar sesión; eso requiere service_role en el servidor.
  if (activo !== undefined) {
    const admin = clienteServiceRole();
    if (!admin) {
      return NextResponse.json({
        error: "Falta configurar SUPABASE_SERVICE_ROLE_KEY en Vercel para desactivar/reactivar usuarios.",
      }, { status: 503 });
    }
    const { error: errorBan } = await admin.auth.admin.updateUserById(id, {
      ban_duration: activo ? "none" : "876000h",
    });
    if (errorBan) return NextResponse.json({ error: errorBan.message }, { status: 400 });
  }

  const { data, error } = await auth.supabase
    .from("profiles").update(cambios).eq("id", id)
    .select("id, email, nombre, rol, tienda, activo, created_at").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ usuario: data });
}

// DELETE /api/admin/users/[id] — eliminar un usuario por completo.
// Solo admin activo y con service_role en el servidor. Confirmación fuerte:
// el cuerpo debe traer { confirmar_email } con el correo exacto del usuario.
// Nadie se elimina a sí mismo ni se elimina al último admin activo.
// Se borra el usuario de Auth y su perfil cae en cascada; el contenido de
// negocio (leads, tratos, tareas, comentarios, documentos, historiales) NO
// se borra: sus referencias al perfil quedan en null (FK del SQL) y el autor
// histórico se conserva en los textos de historial/actividad.
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await verificarAdmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { id } = await params;

  const admin = clienteServiceRole();
  if (!admin) {
    return NextResponse.json({
      error: "Falta configurar SUPABASE_SERVICE_ROLE_KEY en Vercel (Settings → Environment Variables, Production) para eliminar usuarios. " +
        "Es la clave service_role/secret de Supabase (Project Settings → API Keys). " +
        "Pégala solo en Vercel, nunca en el código, GitHub o chat, y redespliega.",
    }, { status: 503 });
  }

  if (id === auth.user.id) {
    return NextResponse.json({ error: "No puedes eliminarte a ti mismo." }, { status: 400 });
  }

  let cuerpo: any;
  try { cuerpo = await req.json(); } catch {
    return NextResponse.json({ error: "Datos inválidos: falta confirmar_email." }, { status: 400 });
  }
  const confirmarEmail = String(cuerpo?.confirmar_email || "").trim().toLowerCase();
  if (!confirmarEmail) {
    return NextResponse.json({
      error: "Para eliminar, escribe el correo exacto del usuario como confirmación.",
    }, { status: 400 });
  }

  // Perfil objetivo con service_role (sin depender de RLS). Si no hay perfil
  // pero sí usuario de Auth (huérfano), también se puede eliminar.
  const { data: perfil } = await admin
    .from("profiles").select("id, email, nombre, rol, activo").eq("id", id).maybeSingle();
  const { data: authObjetivo } = await admin.auth.admin.getUserById(id);
  const emailObjetivo = String(perfil?.email || authObjetivo?.user?.email || "").trim().toLowerCase();
  if (!perfil && !authObjetivo?.user) {
    return NextResponse.json({ error: "Usuario no encontrado." }, { status: 404 });
  }
  if (!emailObjetivo || confirmarEmail !== emailObjetivo) {
    return NextResponse.json({
      error: "El correo de confirmación no coincide con el del usuario. No se eliminó nada.",
    }, { status: 400 });
  }

  // Nunca dejar el sistema sin administradores activos.
  if (perfil?.rol === "admin" && perfil.activo !== false) {
    const { data: admins, error: errorConteo } = await admin
      .from("profiles").select("id, activo").eq("rol", "admin");
    if (errorConteo) return NextResponse.json({ error: errorConteo.message }, { status: 500 });
    // Activo = activo no es false (igual que verificarAdmin y la interfaz).
    if ((admins || []).filter(a => a.activo !== false).length <= 1) {
      return NextResponse.json({
        error: "No se puede eliminar al último administrador activo. Crea o activa otro administrador primero.",
      }, { status: 409 });
    }
  }

  const avisos: string[] = [];

  if (authObjetivo?.user) {
    const { error: errorAuth } = await admin.auth.admin.deleteUser(id);
    if (errorAuth) {
      return NextResponse.json({
        error: `No se pudo eliminar el usuario de acceso: ${errorAuth.message}`,
      }, { status: 500 });
    }
  }

  // El perfil cae en cascada al borrar Auth; si quedara (p. ej. Auth ya no
  // existía), se borra la fila. El contenido de negocio queda: sus FK al
  // perfil pasan a null y el autor histórico se conserva en los textos.
  const { data: perfilRestante } = await admin
    .from("profiles").select("id").eq("id", id).maybeSingle();
  if (perfilRestante) {
    const { error: errorPerfil } = await admin.from("profiles").delete().eq("id", id);
    if (errorPerfil) {
      avisos.push(`El acceso ya se eliminó, pero el perfil no se pudo borrar: ${errorPerfil.message}`);
    }
  }

  // Limpieza best-effort: deal_meetings.participantes es un arreglo de ids
  // sin FK, así que el id eliminado quedaría como participante fantasma.
  // Si esta limpieza falla, el usuario igual quedó eliminado y se avisa.
  try {
    const { data: reuniones, error: errorReuniones } = await admin
      .from("deal_meetings").select("id, participantes").contains("participantes", [id]);
    if (errorReuniones) throw errorReuniones;
    for (const reunion of reuniones || []) {
      const participantes = (Array.isArray(reunion.participantes) ? reunion.participantes : [])
        .filter((p: string) => p !== id);
      const { error } = await admin.from("deal_meetings")
        .update({ participantes }).eq("id", reunion.id);
      if (error) throw error;
    }
  } catch (e: any) {
    avisos.push(`No se pudo limpiar al usuario de los participantes de reuniones: ${e?.message || e}`);
  }

  return NextResponse.json({
    ok: true,
    eliminado: { id, email: emailObjetivo, nombre: perfil?.nombre || null },
    mensaje: "Usuario eliminado. Ya no podrá iniciar sesión. Su contenido (leads, tratos, tareas, " +
      "comentarios y documentos) se conserva y el autor histórico queda registrado en los historiales.",
    aviso: avisos.length ? avisos.join(" ") : null,
  });
}
