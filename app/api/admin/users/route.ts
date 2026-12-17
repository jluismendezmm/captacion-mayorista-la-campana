import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { clienteServiceRole, verificarAdmin, ROLES_VALIDOS } from "@/lib/supabase/admin";
import { TIENDAS } from "@/lib/constants";

const AVISO_CONFIG =
  "Falta configurar SUPABASE_SERVICE_ROLE_KEY en Vercel (Settings → Environment Variables, Production). " +
  "Es la clave service_role/secret de Supabase (Project Settings → API Keys). " +
  "Pégala solo en Vercel, nunca en el código, GitHub o chat, y redespliega.";

// GET /api/admin/users — lista de miembros + si la creación está configurada.
export async function GET() {
  const auth = await verificarAdmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { data, error } = await auth.supabase
    .from("profiles")
    .select("id, email, nombre, rol, tienda, activo, created_at")
    .order("created_at", { ascending: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({
    usuarios: data || [],
    configurado: clienteServiceRole() !== null,
    aviso: clienteServiceRole() ? null : AVISO_CONFIG,
  });
}

function generarContrasena() {
  // Contraseña temporal legible: 14 caracteres sin símbolos ambiguos.
  const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(14);
  return Array.from(bytes, b => alfabeto[b % alfabeto.length]).join("");
}

// POST /api/admin/users — crear usuario (Auth + perfil). Solo admin.
export async function POST(req: Request) {
  const auth = await verificarAdmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const admin = clienteServiceRole();
  if (!admin) return NextResponse.json({ error: AVISO_CONFIG }, { status: 503 });

  let cuerpo: any;
  try { cuerpo = await req.json(); } catch {
    return NextResponse.json({ error: "Datos inválidos." }, { status: 400 });
  }
  const nombre = String(cuerpo.nombre || "").trim();
  const email = String(cuerpo.email || "").trim().toLowerCase();
  const rol = String(cuerpo.rol || "tienda").trim().toLowerCase();
  const tienda = cuerpo.tienda ? String(cuerpo.tienda).trim() : null;
  const contrasenaDada = cuerpo.contrasena ? String(cuerpo.contrasena) : "";

  if (!nombre) return NextResponse.json({ error: "Escribe el nombre del miembro." }, { status: 400 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Escribe un correo válido." }, { status: 400 });
  }
  if (!(ROLES_VALIDOS as readonly string[]).includes(rol)) {
    return NextResponse.json({ error: "Rol inválido. Usa admin o usuario normal (tienda)." }, { status: 400 });
  }
  if (rol === "tienda" && (!tienda || !(TIENDAS as readonly string[]).includes(tienda))) {
    return NextResponse.json({ error: "El usuario normal necesita una sucursal válida." }, { status: 400 });
  }
  if (contrasenaDada && contrasenaDada.length < 8) {
    return NextResponse.json({ error: "La contraseña temporal debe tener al menos 8 caracteres." }, { status: 400 });
  }
  const contrasena = contrasenaDada || generarContrasena();

  const { data: creado, error: errorAuth } = await admin.auth.admin.createUser({
    email,
    password: contrasena,
    email_confirm: true,
    user_metadata: { nombre },
  });
  if (errorAuth || !creado?.user) {
    const msg = errorAuth?.message || "No se pudo crear el usuario.";
    const status = /already|registered|exists/i.test(msg) ? 409 : 400;
    return NextResponse.json({ error: status === 409 ? "Ya existe un usuario con ese correo." : msg }, { status });
  }

  const { error: errorPerfil } = await admin.from("profiles").insert({
    id: creado.user.id,
    email,
    nombre,
    rol,
    tienda: rol === "tienda" ? tienda : null,
    activo: true,
  });
  if (errorPerfil) {
    // Revertir: no dejar un usuario Auth sin perfil.
    await admin.auth.admin.deleteUser(creado.user.id).catch(() => {});
    return NextResponse.json({ error: `No se pudo crear el perfil: ${errorPerfil.message}` }, { status: 500 });
  }

  return NextResponse.json({
    usuario: { id: creado.user.id, email, nombre, rol, tienda: rol === "tienda" ? tienda : null, activo: true },
    // Solo se devuelve si la generó el sistema, para mostrarla una sola vez.
    contrasenaTemporal: contrasenaDada ? null : contrasena,
  }, { status: 201 });
}
