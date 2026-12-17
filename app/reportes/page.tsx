"use client";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Lead } from "@/lib/types";
import { usePerfil, esNormal, esConsulta } from "@/lib/perfil";
function conteo(leads:Lead[],campo:keyof Lead){ const m=new Map<string,number>();
  leads.forEach(l=>{const k=String(l[campo]||"Sin dato");m.set(k,(m.get(k)||0)+1);});
  return [...m.entries()].sort((a,b)=>b[1]-a[1]); }
function Tabla({titulo,filas}:{titulo:string,filas:[string,number][]}){
  return <div className="tarjeta"><h3>{titulo}</h3><table><tbody>{filas.map(([k,v])=><tr key={k}><td>{k}</td><td><b>{v}</b></td></tr>)}</tbody></table></div>; }
export default function Reportes(){
  const {perfil}=usePerfil();
  const normal=esNormal(perfil?.rol);
  const [leads,setLeads]=useState<Lead[]>([]);
  // Consulta con el cliente normal (sesión + anon key): RLS decide el alcance.
  // Nunca service_role aquí, o el usuario normal vería leads ajenos.
  useEffect(()=>{ createClient().from("leads").select("*").then(({data})=>setLeads((data||[]) as Lead[])); },[]);
  const hoy=useMemo(()=>{const d=new Date();return leads.filter(l=>new Date(l.created_at).toDateString()===d.toDateString()).length;},[leads]);
  const semana=useMemo(()=>leads.filter(l=>Date.now()-new Date(l.created_at).getTime()<7*864e5).length,[leads]);
  const clientes=leads.filter(l=>l.estado==="Cliente mayorista").length;
  const conversion=leads.length?((clientes/leads.length)*100).toFixed(1):"0";
  return <div><h2>Reportes de captación</h2>
  {normal&&<div className="aviso">Estos reportes se calculan solo con tus leads: los que tú capturaste.</div>}
  {esConsulta(perfil?.rol)&&<div className="aviso">Modo consulta: solo lectura. Los reportes incluyen todos los leads.</div>}
  {leads.length===0&&<div className="tarjeta">{normal?"Todavía no tienes leads, así que tus reportes están en cero.":"Todavía no hay leads registrados."}</div>}
  <div className="grid grid3">
    <div className="tarjeta"><div className="kpi">{leads.length}</div>Total de leads</div>
    <div className="tarjeta"><div className="kpi">{hoy}</div>Hoy · {semana} esta semana</div>
    <div className="tarjeta"><div className="kpi">{conversion}%</div>Conversión a Cliente mayorista ({clientes})</div>
  </div>
  <div className="grid grid2">
    <Tabla titulo="Por estado" filas={conteo(leads,"estado")}/>
    <Tabla titulo="Por tienda" filas={conteo(leads,"tienda_origen")}/>
    <Tabla titulo="Por colaborador" filas={conteo(leads,"colaborador")}/>
    <Tabla titulo="Por tipo de negocio" filas={conteo(leads,"tipo_negocio")}/>
  </div></div>;
}
