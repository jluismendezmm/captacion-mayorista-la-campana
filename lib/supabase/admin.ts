import { createClient as createAdminClient, type SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

// Cliente con service_role: SOLO servidor. La clave vive en la variable de
// entorno SUPABASE_SERVICE_ROLE_KEY (sin NEXT_PUBLIC_), nunca llega al
// navegador ni debe subirse a GitHub o compartirse en chat.
export function clienteServiceRole(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !clave) return null;
  return createAdminClient(url, clave, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export const ROLES_VALIDOS = ["admin", "tienda", "seguimiento", "consulta"] as const;

// Verifica sesión + perfil admin activo. Devuelve el usuario o un error HTTP.
export async function verificarAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "No has iniciado sesión.", status: 401 as const };
  const { data: perfil } = await supabase
    .from("profiles").select("id, rol, activo").eq("id", user.id).single();
  if (!perfil || perfil.rol !== "admin" || perfil.activo === false) {
    return { error: "Solo un administrador puede gestionar usuarios.", status: 403 as const };
  }
  return { user, supabase };
}
