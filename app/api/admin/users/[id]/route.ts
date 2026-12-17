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
