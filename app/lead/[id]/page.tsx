"use client";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ESTADOS,TIENDAS,TIPOS_NEGOCIO,PREFERENCIAS,HORARIOS } from "@/lib/constants";
import type { Lead, LeadEvent } from "@/lib/types";
export default function Detalle(){
  const {id}=useParams<{id:string}>(); const router=useRouter(); const supabase=createClient();
  const [lead,setLead]=useState<Lead|null>(null); const [eventos,setEventos]=useState<LeadEvent[]>([]);
  const [nota,setNota]=useState(""); const [msg,setMsg]=useState("");
  async function cargar(){ const {data}=await supabase.from("leads").select("*").eq("id",id).single(); setLead(data);
    const {data:ev}=await supabase.from("lead_events").select("*").eq("lead_id",id).order("created_at",{ascending:false}); setEventos(ev||[]); }
  useEffect(()=>{cargar();},[]);
  if(!lead)return <p>Cargando…</p>;
  async function guardar(){ const {id:_id,created_at:_c,updated_at:_u,...rest}=lead!; const {error}=await supabase.from("leads").update(rest).eq("id",id);
    setMsg(error?error.message:"Cambios guardados."); if(!error)cargar(); }
  async function cambiarEstado(estado:string){ setLead({...lead!,estado:estado as Lead["estado"]});
    await supabase.from("leads").update({estado}).eq("id",id);
    await supabase.from("lead_events").insert({lead_id:id,tipo:"estado",descripcion:`Estado cambiado a ${estado}`}); cargar(); }
  async function agregarNota(){ if(!nota.trim())return;
    await supabase.from("lead_events").insert({lead_id:id,tipo:"nota",descripcion:nota});
    await supabase.from("leads").update({notas:nota}).eq("id",id); setNota(""); cargar(); }
  async function eliminar(){ if(!confirm(`¿Eliminar el lead ${lead!.negocio}? Esta acción no se puede deshacer.`))return;
    await supabase.from("leads").delete().eq("id",id); router.push("/tablero"); }
  const set=(k:string,v:any)=>setLead({...lead,[k]:v});
  return <div className="tarjeta"><h2>{lead.negocio}</h2>
  <p className="muted">Registrado el {new Date(lead.created_at).toLocaleString("es-MX")} en {lead.tienda_origen} por {lead.colaborador}</p>
  {msg&&<div className="ok">{msg}</div>}
  <div className="fila">
    <a className="boton" href={`tel:+52${lead.telefono}`}>Llamar</a>
    <a className="boton" target="_blank" href={`https://wa.me/52${lead.telefono}?text=${encodeURIComponent(`Hola ${lead.nombre}, le escribo de Cremería La Campana (${lead.tienda_origen}) por su interés mayorista en: ${lead.productos||"nuestros productos"}. ¿Le comparto la cotización?`)}`}>WhatsApp</a>
    <a className="boton secundario" href={`sms:+52${lead.telefono}`}>Mensaje de texto</a>
  </div>
  <label>Estado del pipeline</label><select value={lead.estado} onChange={e=>cambiarEstado(e.target.value)}>{ESTADOS.map(s=><option key={s}>{s}</option>)}</select>
  <div className="grid grid2">
    <div><label>Nombre</label><input value={lead.nombre} onChange={e=>set("nombre",e.target.value)}/></div>
    <div><label>Teléfono</label><input value={lead.telefono} onChange={e=>set("telefono",e.target.value)}/></div>
    <div><label>Negocio</label><input value={lead.negocio} onChange={e=>set("negocio",e.target.value)}/></div>
    <div><label>Tipo de negocio</label><select value={lead.tipo_negocio||""} onChange={e=>set("tipo_negocio",e.target.value)}>{TIPOS_NEGOCIO.map(s=><option key={s}>{s}</option>)}</select></div>
    <div><label>Preferencia de contacto</label><select value={lead.preferencia_contacto||""} onChange={e=>set("preferencia_contacto",e.target.value)}>{PREFERENCIAS.map(s=><option key={s}>{s}</option>)}</select></div>
    <div><label>Horario preferencia</label><select value={lead.horario_preferencia||""} onChange={e=>set("horario_preferencia",e.target.value)}>{HORARIOS.map(s=><option key={s}>{s}</option>)}</select></div>
    <div><label>Tienda origen</label><select value={lead.tienda_origen} onChange={e=>set("tienda_origen",e.target.value)}>{TIENDAS.map(s=><option key={s}>{s}</option>)}</select></div>
    <div><label>Colaborador</label><input value={lead.colaborador} onChange={e=>set("colaborador",e.target.value)}/></div>
    <div><label>Próxima acción</label><input value={lead.proxima_accion||""} onChange={e=>set("proxima_accion",e.target.value)} placeholder="Ej. Enviar cotización de papa"/></div>
    <div><label>Fecha de siguiente contacto</label><input type="date" value={lead.proxima_fecha||""} onChange={e=>set("proxima_fecha",e.target.value||null)}/></div>
  </div>
  <label>Productos que cotiza</label><textarea value={lead.productos||""} onChange={e=>set("productos",e.target.value)}/>
  <p className="fila"><button onClick={guardar}>Guardar cambios</button><button className="peligro" onClick={eliminar}>Eliminar lead</button></p>
  <h3>Notas de seguimiento</h3>
  <textarea value={nota} onChange={e=>setNota(e.target.value)} placeholder="Ej. Se le llamó, pidió cotización por caja, retomar el jueves"/>
  <p><button className="secundario" onClick={agregarNota}>Agregar nota</button></p>
  <h3>Historial</h3>
  {eventos.map(ev=><p key={ev.id}><b>{new Date(ev.created_at).toLocaleString("es-MX")}</b> — {ev.descripcion}{ev.autor?` (${ev.autor})`:""}</p>)}
  </div>;
}
