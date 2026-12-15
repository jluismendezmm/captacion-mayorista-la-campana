"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";

// Permisos por rol:
// - admin / seguimiento: gestión completa (capturar, editar, estado, notas, eliminar, importar).
// - tienda: captura leads de su tienda, ve los de su tienda y puede agregar información
//   (editar/completar campos y notas), pero NO elimina: solicita la eliminación al admin con motivo.
// - consulta: solo lectura de toda la información; no captura ni modifica nada.
// La seguridad real está en las políticas RLS de Supabase; esto solo adapta la interfaz.
export function puedeGestionar(rol?: string | null) {
  return rol === "admin" || rol === "seguimiento";
}
export function puedeEditar(rol?: string | null) {
  return rol === "admin" || rol === "seguimiento" || rol === "tienda";
}
export function puedeCapturar(rol?: string | null) {
  return rol === "admin" || rol === "seguimiento" || rol === "tienda";
}

export function usePerfil() {
  const [perfil, setPerfil] = useState<Profile | null>(null);
  const [cargando, setCargando] = useState(true);
  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data } = await supabase.from("profiles").select("*").eq("id", user.id).single();
        setPerfil((data as Profile) || null);
      }
      setCargando(false);
    })();
  }, []);
  return { perfil, cargando };
}
