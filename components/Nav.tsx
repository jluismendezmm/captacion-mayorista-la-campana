"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { usePerfil, puedeCapturar, esAdmin } from "@/lib/perfil";
export default function Nav(){
  const router=useRouter();
  const pathname=usePathname();
  const {perfil,cargando}=usePerfil();
  // El botón "+ Agregar lead" debe estar siempre visible para quien captura,
  // incluido el usuario normal de tienda, igual que admin. Mientras carga el
  // perfil se muestra activo; solo "consulta" (solo lectura) lo ve deshabilitado.
  const captura=puedeCapturar(perfil?.rol)||(cargando&&pathname!=="/login");
  const esConsulta=perfil?.rol==="consulta";
  const mostrarFlotante=captura&&pathname!=="/captura"&&pathname!=="/login"&&!pathname.startsWith("/proyectos")&&!pathname.startsWith("/tratos")&&pathname!=="/actividad"&&pathname!=="/usuarios";
  async function salir(){ await createClient().auth.signOut(); router.push("/login"); router.refresh(); }
  return <>
    <nav>
      {captura
        ? <Link className="boton-agregar" href="/captura">+ Agregar lead</Link>
        : esConsulta
          ? <button className="boton-agregar deshabilitado" disabled title="Modo consulta: solo lectura, no puedes capturar leads">+ Agregar lead</button>
          : null}
      <Link href="/tablero">Tablero</Link><Link href="/proyectos">Proyectos</Link><Link href="/tratos">Tratos</Link><Link href="/actividad">Actividad</Link>{esAdmin(perfil?.rol)&&<Link href="/usuarios">Usuarios</Link>}<Link href="/reportes">Reportes</Link><Link href="/datos">Datos</Link>
      {esConsulta&&<span className="etiqueta">Modo consulta: solo lectura</span>}
      <button className="secundario" onClick={salir}>Salir</button>
    </nav>
    {mostrarFlotante&&<Link className="boton-flotante" href="/captura" aria-label="Agregar un nuevo lead">+ Agregar lead</Link>}
  </>;
}
