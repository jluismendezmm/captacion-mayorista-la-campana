"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { LOGO_LA_CAMPANA } from "@/lib/logo";
export default function Login(){
  const [email,setEmail]=useState(""); const [password,setPassword]=useState(""); const [error,setError]=useState("");
  const router=useRouter();
  async function entrar(e:React.FormEvent){ e.preventDefault(); setError("");
    const {error}=await createClient().auth.signInWithPassword({email,password});
    if(error){ setError("No se pudo entrar. Revisa correo y contraseña."); return; }
    router.push("/tablero"); router.refresh();
  }
  return <div className="tarjeta" style={{maxWidth:440,margin:"40px auto",textAlign:"center"}}><img src={LOGO_LA_CAMPANA} alt="Logotipo La Campana" style={{width:170,height:170,objectFit:"contain"}}/><h2>Entrar</h2>
    <p className="muted">Acceso interno para tiendas y equipo de seguimiento de Cremería La Campana.</p>
    {error&&<div className="error">{error}</div>}
    <form onSubmit={entrar}><label>Correo</label><input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/>
    <label>Contraseña</label><input type="password" required value={password} onChange={e=>setPassword(e.target.value)}/>
    <p><button type="submit" style={{width:"100%"}}>Entrar</button></p></form></div>;
}
