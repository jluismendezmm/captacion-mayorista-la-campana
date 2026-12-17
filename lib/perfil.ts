"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";

// Permisos por rol:
// - admin: gestión completa y único que elimina/aprueba solicitudes.
// - seguimiento: gestión completa del pipeline, pero no elimina.
// - tienda (usuario normal): al capturar elige la sucursal que corresponde
//   (preseleccionada la de su perfil); ve los leads de su sucursal asignada y
//   los que él capturó aunque sean de otra sucursal, y puede agregarles
//   información y SÍ cambia el estatus de sus leads visibles (arrastrando
//   en el Kanban, con "Mover a" o en el detalle), pero NO elimina: solicita
//   la eliminación al admin con motivo.
// - consulta: solo lectura de toda la información; no captura ni modifica nada.
// La seguridad real está en las políticas RLS de Supabase; esto solo adapta la interfaz.
// El usuario normal de una sucursal es el rol "tienda" (con su tienda asignada):
// captura y agrega información. "consulta" es solo lectura y no captura.
// Se normaliza el rol (espacios/mayúsculas) para que un valor como " Tienda "
// no bloquee la pantalla. No se aceptan alias como "usuario" o "normal" en la
// interfaz: la base de datos solo admite admin/seguimiento/tienda/consulta
// (constraint + RLS revisan el valor exacto), así que un alias mostraría el
// formulario pero Supabase rechazaría el guardado. Si un usuario quedó mal
// asignado, se corrige su fila en profiles a rol "tienda" (ver
// supabase/corregir-usuario-normal-tienda.sql).
export function normalizarRol(rol?: string | null) {
  return (rol || "").trim().toLowerCase();
}
export function puedeGestionar(rol?: string | null) {
  const r = normalizarRol(rol);
  return r === "admin" || r === "seguimiento";
}
export function puedeEditar(rol?: string | null) {
  const r = normalizarRol(rol);
  return r === "admin" || r === "seguimiento" || r === "tienda";
}
export function puedeCapturar(rol?: string | null) {
  const r = normalizarRol(rol);
  return r === "admin" || r === "seguimiento" || r === "tienda";
}
// Cambiar estatus del pipeline: admin, seguimiento y tienda (usuario normal,
// solo leads visibles para él según RLS). Consulta nunca.
export function puedeCambiarEstado(rol?: string | null) {
  const r = normalizarRol(rol);
  return r === "admin" || r === "seguimiento" || r === "tienda";
}
// Proyectos: admin/seguimiento/tienda crean y gestionan tareas y subtareas,
// comentan y adjuntan documentos; consulta solo lectura (puede descargar).
// Eliminar tarea: admin o quien la creó. Estados personalizados: solo admin.
export function puedeGestionarProyectos(rol?: string | null) {
  const r = normalizarRol(rol);
  return r === "admin" || r === "seguimiento" || r === "tienda";
}
// Tratos: mismas reglas que Proyectos. Eliminar trato: admin o quien lo creó.
export function puedeGestionarTratos(rol?: string | null) {
  const r = normalizarRol(rol);
  return r === "admin" || r === "seguimiento" || r === "tienda";
}
export function esAdmin(rol?: string | null) {
  return normalizarRol(rol) === "admin";
}

export function usePerfil() {
  const [perfil, setPerfil] = useState<Profile | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        setEmail(user.email || null);
        const { data } = await supabase.from("profiles").select("*").eq("id", user.id).single();
        // Rol normalizado una sola vez: el resto de pantallas compara directo.
        // Usuario desactivado por el admin: se trata como sin permisos.
        const fila = data as Profile | null;
        setPerfil(fila && fila.activo !== false
          ? { ...fila, rol: normalizarRol(fila.rol) as Profile["rol"] } : null);
      }
      setCargando(false);
    })();
  }, []);
  return { perfil, cargando, email };
}
