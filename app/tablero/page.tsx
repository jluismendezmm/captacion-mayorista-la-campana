"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { TIENDAS,TIPOS_NEGOCIO,ESTADOS } from "@/lib/constants";
import type { Lead } from "@/lib/types";
import { usePerfil, puedeCapturar } from "@/lib/perfil";
export default function Tablero(){
  const {perfil}=usePerfil();
  const [leads,setLeads]=useState<Lead[]>([]); const [estado,setEstado]=useState(""); const [tienda,setTienda]=useState("");
  const [tipo,setTipo]=useState(""); const [busqueda,setBusqueda]=useState(""); const [error,setError]=useState(""); const [soloSolicitudes,setSoloSolicitudes]=useState(false);
  useEffect(()=>{ createClient().from("leads").select("*").order("created_at",{ascending:false})
    .then(({data,error})=>{ if(error)setError(error.message); else setLeads(data as Lead[]); }); },[]);
  const solicitudes=leads.filter(l=>l.eliminacion_solicitada).length;
  const filtrados=useMemo(()=>leads.filter(l=>
    (!soloSolicitudes||l.eliminacion_solicitada)&&
    (!estado||l.estado===estado)&&(!tienda||l.tienda_origen===tienda)&&(!tipo||l.tipo_negocio===tipo)&&
    (!busqueda||`${l.nombre} ${l.negocio} ${l.telefono}`.toLowerCase().includes(busqueda.toLowerCase()))),[leads,estado,tienda,tipo,busqueda,soloSolicitudes]);
  return <div><h2>Tablero de seguimiento</h2>{perfil?.rol==="consulta"&&<div className="aviso">Modo consulta: solo lectura. Puedes ver la información, pero no modificarla.</div>}
  {perfil?.rol==="admin"&&solicitudes>0&&<div className="aviso">⚠️ Tienes {solicitudes} solicitud(es) de eliminación pendiente(s) de tiendas. <button className="secundario" onClick={()=>setSoloSolicitudes(!soloSolicitudes)}>{soloSolicitudes?"Ver todos":"Ver solicitudes"}</button></div>}{error&&<div className="error">{error}</div>}
  <div className="tarjeta"><div className="grid grid2">
    <div><label>Buscar nombre, negocio o teléfono</label><input value={busqueda} onChange={e=>setBusqueda(e.target.value)}/></div>
    <div><label>Estado</label><select value={estado} onChange={e=>setEstado(e.target.value)}><option value="">Todos</option>{ESTADOS.map(s=><option key={s}>{s}</option>)}</select></div>
    <div><label>Tienda</label><select value={tienda} onChange={e=>setTienda(e.target.value)}><option value="">Todas</option>{TIENDAS.map(s=><option key={s}>{s}</option>)}</select></div>
    <div><label>Tipo de negocio</label><select value={tipo} onChange={e=>setTipo(e.target.value)}><option value="">Todos</option>{TIPOS_NEGOCIO.map(s=><option key={s}>{s}</option>)}</select></div>
  </div><p className="muted">{filtrados.length} lead(s)</p></div>
  {filtrados.map(l=><div className="tarjeta" key={l.id}>
    <div className="fila" style={{justifyContent:"space-between"}}><b><Link href={`/lead/${l.id}`}>{l.negocio}</Link></b><span className="fila"><span className="etiqueta">{l.estado}</span>{l.eliminacion_solicitada&&<span className="etiqueta">⚠️ Eliminación solicitada</span>}</span></div>
    <p>{l.nombre} · {l.telefono} · {l.tipo_negocio||""}<br/>
    <span className="muted">{l.tienda_origen} · captó {l.colaborador} · {new Date(l.created_at).toLocaleDateString("es-MX")} · prefiere {l.preferencia_contacto||"-"} ({l.horario_preferencia||"-"})</span><br/>
    {l.productos}</p>
    <div className="fila">
      <a className="boton secundario" href={`tel:+52${l.telefono}`}>Llamar</a>
      <a className="boton secundario" target="_blank" href={`https://wa.me/52${l.telefono}?text=${encodeURIComponent(`Hola ${l.nombre}, le escribo de Cremería La Campana (${l.tienda_origen}) por su interés mayorista en: ${l.productos||"nuestros productos"}. ¿Le comparto la cotización?`)}`}>WhatsApp</a>
      <a className="boton secundario" href={`sms:+52${l.telefono}`}>Mensaje</a>
    </div></div>)}
  {filtrados.length===0&&<div className="tarjeta">Sin leads con esos filtros.{puedeCapturar(perfil?.rol)&&<> <Link href="/captura">Capturar el primero</Link></>}</div>}
  </div>;
}
