"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { usePerfil, puedeCapturar, esAdmin, esConsulta } from "@/lib/perfil";
export default function Nav(){
  const router=useRouter();
  const pathname=usePathname();
  const {perfil,cargando,tieneSesion}=usePerfil();
  async function salir(){ await createClient().auth.signOut(); router.push("/login"); router.refresh(); }
  // En /login no se ve ningún botón de navegación (ni el flotante): solo el
  // logo/título del encabezado y el formulario. Tampoco mientras carga la
  // sesión/perfil, para que el menú no aparezca un instante y desaparezca
  // (flash) ni se ofrezcan acciones de un rol que aún no se conoce.
  if(pathname==="/login"||cargando) return null;
  // Sin sesión no hay navegación (el middleware redirige las rutas internas
  // a /login). Con sesión pero sin perfil utilizable (sin fila en profiles o
  // desactivado por el admin) solo se ofrece Salir.
  if(!perfil){
    if(!tieneSesion) return null;
    return <nav><button className="secundario" onClick={salir}>Salir</button></nav>;
  }
  // Con sesión y perfil: "+ Agregar lead" siempre visible para quien captura
  // (admin, seguimiento y usuario normal de tienda); consulta (solo lectura,
  // ve todo) lo ve deshabilitado. Usuarios: solo admin (seguimiento no).
  const captura=puedeCapturar(perfil.rol);
  const consulta=esConsulta(perfil.rol);
  const mostrarFlotante=captura&&pathname!=="/captura"&&!pathname.startsWith("/proyectos")&&!pathname.startsWith("/tratos")&&pathname!=="/actividad"&&pathname!=="/usuarios";
  return <>
    <nav>
      {captura
        ? <Link className="boton-agregar" href="/captura">+ Agregar lead</Link>
        : consulta
          ? <button className="boton-agregar deshabilitado" disabled title="Modo consulta: solo lectura, no puedes capturar leads">+ Agregar lead</button>
          : null}
      <Link href="/tablero">Tablero</Link><Link href="/proyectos">Proyectos</Link><Link href="/tratos">Tratos</Link><Link href="/actividad">Actividad</Link>{esAdmin(perfil.rol)&&<Link href="/usuarios">Usuarios</Link>}<Link href="/reportes">Reportes</Link><Link href="/datos">Datos</Link>
      {consulta&&<span className="etiqueta">Modo consulta: solo lectura</span>}
      <button className="secundario" onClick={salir}>Salir</button>
    </nav>
    {mostrarFlotante&&<Link className="boton-flotante" href="/captura" aria-label="Agregar un nuevo lead">+ Agregar lead</Link>}
  </>;
}
