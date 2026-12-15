"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
export default function Nav(){
  const router=useRouter();
  async function salir(){ await createClient().auth.signOut(); router.push("/login"); router.refresh(); }
  return <nav><Link href="/captura">Capturar</Link><Link href="/tablero">Tablero</Link><Link href="/reportes">Reportes</Link><Link href="/datos">Datos</Link><button className="secundario" onClick={salir}>Salir</button></nav>;
}
