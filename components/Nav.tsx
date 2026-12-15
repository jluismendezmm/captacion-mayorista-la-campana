"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { usePerfil, puedeCapturar } from "@/lib/perfil";
export default function Nav(){
  const router=useRouter();
  const {perfil}=usePerfil();
  async function salir(){ await createClient().auth.signOut(); router.push("/login"); router.refresh(); }
  return <nav>
    {puedeCapturar(perfil?.rol)&&<Link href="/captura">Capturar</Link>}
    <Link href="/tablero">Tablero</Link><Link href="/reportes">Reportes</Link><Link href="/datos">Datos</Link>
    {perfil?.rol==="consulta"&&<span className="etiqueta">Modo consulta: solo lectura</span>}
    <button className="secundario" onClick={salir}>Salir</button></nav>;
}
