"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";

// Visibilidad y permisos por rol (la seguridad real está en las políticas
// RLS de Supabase; esto solo adapta la interfaz para no mostrar botones que
// RLS rechazaría ni prometer un alcance mayor al real):
// - admin: ve todo; gestión completa; único que elimina leads, aprueba
//   solicitudes de eliminación y gestiona Usuarios (crear, desactivar,
//   reactivar y eliminar usuarios).
// - seguimiento: ve todo; crea, modifica y comenta todo (leads, tareas y
//   tratos), pero NO elimina leads ni accede a Usuarios. Eliminar una tarea
//   o un trato: solo si él lo creó (o el admin).
// - consulta: ve todo, pero solo lectura en todas las secciones: no captura,
//   no crea, no comenta, no sube documentos y no edita nada (sí descarga).
// - tienda (usuario normal): solo ve lo suyo — leads creados por él;
//   tratos creados por él, donde es responsable o participante; tareas
//   creadas por él, asignadas a él o vinculadas a su trabajo — y los hijos
//   (notas, comentarios, documentos, productos, reuniones, subtareas,
//   historial y actividad) heredan la visibilidad de su lead/trato/tarea.
//   Al capturar elige la sucursal que corresponde (preseleccionada la de su
//   perfil; la sucursal elegida no amplía su visibilidad: manda quién creó
//   el lead). En lo visible puede agregar información, comentar, adjuntar y
//   SÍ cambia estatus (Kanban, "Mover a" o detalle), pero NO elimina leads
//   (solicita la eliminación al admin con motivo), no elimina tareas
//   asignadas que no creó (eliminar tarea: solo admin o su creador) y no
//   elimina tratos que no creó.
// El usuario normal de una sucursal es el rol "tienda" (con su tienda
// asignada). Se normaliza el rol (espacios/mayúsculas) para que un valor
// como " Tienda " no bloquee la pantalla. No se aceptan alias como "usuario"
// o "normal" en la interfaz: la base de datos solo admite
// admin/seguimiento/tienda/consulta (constraint + RLS revisan el valor
// exacto), así que un alias mostraría el formulario pero Supabase rechazaría
// el guardado. Si un usuario quedó mal asignado, se corrige su fila en
// profiles a rol "tienda" (ver supabase/corregir-usuario-normal-tienda.sql).
export function normalizarRol(rol?: string | null) {
  return (rol || "").trim().toLowerCase();
}
export function esAdmin(rol?: string | null) {
  return normalizarRol(rol) === "admin";
}
export function esSeguimiento(rol?: string | null) {
  return normalizarRol(rol) === "seguimiento";
}
export function esConsulta(rol?: string | null) {
  return normalizarRol(rol) === "consulta";
}
// Usuario normal de tienda: visibilidad limitada a lo suyo (ver arriba).
export function esNormal(rol?: string | null) {
  return normalizarRol(rol) === "tienda";
}
// Roles que ven toda la información (consulta, eso sí, solo lectura).
export function veTodo(rol?: string | null) {
  const r = normalizarRol(rol);
  return r === "admin" || r === "seguimiento" || r === "consulta";
}
// Gestión general (p. ej. importar CSV, cambiar la tienda origen de un lead):
// admin y seguimiento, que ven todo y modifican. Consulta y tienda no.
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
// solo leads visibles para él según RLS, es decir, los que él creó).
// Consulta nunca.
export function puedeCambiarEstado(rol?: string | null) {
  const r = normalizarRol(rol);
  return r === "admin" || r === "seguimiento" || r === "tienda";
}
// Proyectos: admin/seguimiento/tienda crean y gestionan tareas y subtareas,
// comentan y adjuntan documentos en lo visible para cada quien; consulta
// solo lectura (puede descargar). Eliminar tarea: admin o quien la creó
// (una tarea solo asignada al usuario normal se cambia, no se elimina).
// Estados personalizados: solo admin.
export function puedeGestionarProyectos(rol?: string | null) {
  const r = normalizarRol(rol);
  return r === "admin" || r === "seguimiento" || r === "tienda";
}
// Tratos: mismas reglas que Proyectos. Eliminar trato: admin o quien lo creó
// (el usuario normal no elimina tratos donde solo es responsable o
// participante).
export function puedeGestionarTratos(rol?: string | null) {
  const r = normalizarRol(rol);
  return r === "admin" || r === "seguimiento" || r === "tienda";
}

export function usePerfil() {
  const [perfil, setPerfil] = useState<Profile | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  // Hay sesión de Auth aunque no haya perfil utilizable (sin fila en profiles
  // o desactivado): la navegación muestra entonces solo "Salir".
  const [tieneSesion, setTieneSesion] = useState(false);
  const [cargando, setCargando] = useState(true);
  useEffect(() => {
    let vigente = true;
    const supabase = createClient();
    async function cargar() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!vigente) return;
      if (!user) {
        setPerfil(null);
        setEmail(null);
        setTieneSesion(false);
        setCargando(false);
        return;
      }
      setEmail(user.email || null);
      setTieneSesion(true);
      const { data } = await supabase.from("profiles").select("*").eq("id", user.id).single();
      if (!vigente) return;
      // Rol normalizado una sola vez: el resto de pantallas compara directo.
      // Usuario desactivado por el admin: se trata como sin perfil/permisos,
      // pero conserva sesión (solo podrá salir).
      const fila = data as Profile | null;
      setPerfil(fila && fila.activo !== false
        ? { ...fila, rol: normalizarRol(fila.rol) as Profile["rol"] } : null);
      setCargando(false);
    }
    cargar();
    // El layout (y la navegación) no se remonta al entrar/salir con navegación
    // del cliente: sin escuchar Auth, tras iniciar sesión el menú seguiría
    // oculto hasta recargar, y tras salir seguiría visible. Mientras se
    // recarga el perfil tras entrar, cargando=true y no se muestra menú
    // (sin flash de botones que quizá no correspondan al rol).
    const { data: { subscription } } = supabase.auth.onAuthStateChange((evento) => {
      if (evento === "SIGNED_OUT") {
        if (!vigente) return;
        setPerfil(null);
        setEmail(null);
        setTieneSesion(false);
        setCargando(false);
      } else if (evento === "SIGNED_IN") {
        if (!vigente) return;
        setCargando(true);
        // Diferido: llamar a Supabase dentro del callback puede bloquearse.
        setTimeout(() => { if (vigente) cargar(); }, 0);
      } else if (evento === "USER_UPDATED") {
        setTimeout(() => { if (vigente) cargar(); }, 0);
      }
      // TOKEN_REFRESHED / INITIAL_SESSION: no cambia el perfil; ignorar para
      // que el menú no parpadee.
    });
    return () => { vigente = false; subscription.unsubscribe(); };
  }, []);
  return { perfil, cargando, email, tieneSesion };
}
