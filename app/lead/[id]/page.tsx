"use client";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ESTADOS,TIENDAS,TIPOS_NEGOCIO,PREFERENCIAS,HORARIOS } from "@/lib/constants";
import type { Lead, LeadEvent } from "@/lib/types";
import { usePerfil, puedeGestionar, puedeEditar, puedeCambiarEstado, esNormal, esSeguimiento, esConsulta } from "@/lib/perfil";
export default function Detalle(){
  const {id}=useParams<{id:string}>(); const router=useRouter(); const supabase=createClient();
  const {perfil}=usePerfil();
  const gestiona=puedeGestionar(perfil?.rol);          // admin/seguimiento: tienda origen
  const cambiaEstado=puedeCambiarEstado(perfil?.rol);  // + tienda: estatus del pipeline
  const edita=puedeEditar(perfil?.rol);               // + tienda: agregar información
  const esAdmin=perfil?.rol==="admin";                // solo admin elimina leads
  const esTienda=esNormal(perfil?.rol);               // solo ve leads creados por él
  const [lead,setLead]=useState<Lead|null>(null); const [eventos,setEventos]=useState<LeadEvent[]>([]);
  const [nota,setNota]=useState(""); const [motivo,setMotivo]=useState(""); const [msg,setMsg]=useState("");
  const [sinAcceso,setSinAcceso]=useState(false);
  async function cargar(){ const {data,error}=await supabase.from("leads").select("*").eq("id",id).single();
    // Con RLS, un lead ajeno para el usuario normal simplemente no existe aquí.
    if(error||!data){ setSinAcceso(true); return; } setSinAcceso(false); setLead(data);
    const {data:ev}=await supabase.from("lead_events").select("*").eq("lead_id",id).order("created_at",{ascending:false}); setEventos(ev||[]); }
  useEffect(()=>{cargar();},[]);
  if(sinAcceso)return <div className="tarjeta"><h2>Lead no encontrado</h2><p>No existe o no tienes acceso a este lead.{esTienda?" Como usuario normal solo ves los leads que tú capturaste.":""}</p></div>;
  if(!lead)return <p>Cargando…</p>;
  async function guardar(){ const {id:_id,created_at:_c,updated_at:_u,eliminacion_solicitada:_e,eliminacion_motivo:_m,eliminacion_solicitada_por:_p,eliminacion_solicitada_at:_a,...rest}=lead!;
    const {error}=await supabase.from("leads").update(rest).eq("id",id);
    setMsg(error?error.message:"Cambios guardados."); if(!error)cargar(); }
  async function cambiarEstado(estado:string){ setLead({...lead!,estado:estado as Lead["estado"]});
    await supabase.from("leads").update({estado}).eq("id",id);
    await supabase.from("lead_events").insert({lead_id:id,tipo:"estado",descripcion:`Estado cambiado a ${estado}`,autor:perfil?.nombre||perfil?.email}); cargar(); }
  async function agregarNota(){ if(!nota.trim())return;
    await supabase.from("lead_events").insert({lead_id:id,tipo:"nota",descripcion:nota,autor:perfil?.nombre||perfil?.email});
    await supabase.from("leads").update({notas:nota}).eq("id",id); setNota(""); cargar(); }
  async function solicitarEliminacion(){ if(!motivo.trim()){ setMsg("Escribe el motivo para solicitar la eliminación."); return; }
    const quien=perfil?.nombre||perfil?.email||lead!.colaborador;
    const {error}=await supabase.from("leads").update({
      eliminacion_solicitada:true, eliminacion_motivo:motivo.trim(),
      eliminacion_solicitada_por:quien, eliminacion_solicitada_at:new Date().toISOString(),
    }).eq("id",id);
    if(error){ setMsg(error.message); return; }
    await supabase.from("lead_events").insert({lead_id:id,tipo:"eliminacion_solicitada",
      descripcion:`Eliminación solicitada por ${quien}. Motivo: ${motivo.trim()}`,autor:quien});
    setMotivo(""); setMsg("Solicitud de eliminación enviada. El administrador debe aprobarla para que el lead se elimine."); cargar(); }
  async function rechazarEliminacion(){
    const {error}=await supabase.from("leads").update({
      eliminacion_solicitada:false, eliminacion_motivo:null,
      eliminacion_solicitada_por:null, eliminacion_solicitada_at:null,
    }).eq("id",id);
    if(error){ setMsg(error.message); return; }
    await supabase.from("lead_events").insert({lead_id:id,tipo:"eliminacion_rechazada",
      descripcion:"El administrador rechazó la solicitud de eliminación; el lead se conserva.",
      autor:perfil?.nombre||perfil?.email});
    setMsg("Solicitud rechazada. El lead se conserva."); cargar(); }
  async function eliminar(){ if(!confirm(`¿Eliminar el lead ${lead!.negocio}? Esta acción no se puede deshacer.`))return;
    const {error}=await supabase.from("leads").delete().eq("id",id);
    if(error){ setMsg(error.message); return; } router.push("/tablero"); }
  const set=(k:string,v:any)=>setLead({...lead,[k]:v});
  return <div className="tarjeta"><h2>{lead.negocio}</h2>
  <p className="muted">Registrado el {new Date(lead.created_at).toLocaleString("es-MX")} en {lead.tienda_origen} por {lead.colaborador}</p>
  {msg&&<div className="ok">{msg}</div>}
  {esConsulta(perfil?.rol)&&<div className="aviso">Modo consulta: solo lectura. Ves todos los leads, pero no puedes modificarlos.</div>}
  {esTienda&&<div className="aviso">Este es uno de tus leads: solo ves los que tú capturaste.</div>}
  {lead.eliminacion_solicitada&&<div className="aviso">⚠️ Eliminación solicitada por {lead.eliminacion_solicitada_por||"la tienda"}
    {lead.eliminacion_solicitada_at?` el ${new Date(lead.eliminacion_solicitada_at).toLocaleString("es-MX")}`:""}.
    Motivo: {lead.eliminacion_motivo||"sin motivo registrado"}. Pendiente de aprobación del administrador.</div>}
  <div className="fila">
    <a className="boton" href={`tel:+52${lead.telefono}`}>Llamar</a>
    <a className="boton" target="_blank" href={`https://wa.me/52${lead.telefono}?text=${encodeURIComponent(`Hola ${lead.nombre}, le escribo de Cremería La Campana (${lead.tienda_origen}) por su interés mayorista en: ${lead.productos||"nuestros productos"}. ¿Le comparto la cotización?`)}`}>WhatsApp</a>
    <a className="boton secundario" href={`sms:+52${lead.telefono}`}>Mensaje de texto</a>
  </div>
  <label>Estado del pipeline</label><select disabled={!cambiaEstado} value={lead.estado} onChange={e=>cambiarEstado(e.target.value)}>{ESTADOS.map(s=><option key={s}>{s}</option>)}</select>
  {esTienda&&<p className="muted">Puedes cambiar el estatus, agregar información y notas. Para eliminar, solicita permiso al administrador.</p>}
  {esSeguimiento(perfil?.rol)&&<p className="muted">Puedes crear, modificar y comentar, pero no eliminar leads: la eliminación la aprueba y ejecuta el administrador.</p>}
  <div className="grid grid2">
    <div><label>Nombre</label><input disabled={!edita} value={lead.nombre} onChange={e=>set("nombre",e.target.value)}/></div>
    <div><label>Teléfono</label><input disabled={!edita} value={lead.telefono} onChange={e=>set("telefono",e.target.value)}/></div>
    <div><label>Negocio</label><input disabled={!edita} value={lead.negocio} onChange={e=>set("negocio",e.target.value)}/></div>
    <div><label>Tipo de negocio</label><select disabled={!edita} value={lead.tipo_negocio||""} onChange={e=>set("tipo_negocio",e.target.value)}>{TIPOS_NEGOCIO.map(s=><option key={s}>{s}</option>)}</select></div>
    <div><label>Preferencia de contacto</label><select disabled={!edita} value={lead.preferencia_contacto||""} onChange={e=>set("preferencia_contacto",e.target.value)}>{PREFERENCIAS.map(s=><option key={s}>{s}</option>)}</select></div>
    <div><label>Horario preferencia</label><select disabled={!edita} value={lead.horario_preferencia||""} onChange={e=>set("horario_preferencia",e.target.value)}>{HORARIOS.map(s=><option key={s}>{s}</option>)}</select></div>
    <div><label>Tienda origen</label><select disabled={!gestiona} value={lead.tienda_origen} onChange={e=>set("tienda_origen",e.target.value)}>{TIENDAS.map(s=><option key={s}>{s}</option>)}</select></div>
    <div><label>Colaborador</label><input disabled={!edita} value={lead.colaborador} onChange={e=>set("colaborador",e.target.value)}/></div>
    <div><label>Próxima acción</label><input disabled={!edita} value={lead.proxima_accion||""} onChange={e=>set("proxima_accion",e.target.value)} placeholder="Ej. Enviar cotización de papa"/></div>
    <div><label>Fecha de siguiente contacto</label><input disabled={!edita} type="date" value={lead.proxima_fecha||""} onChange={e=>set("proxima_fecha",e.target.value||null)}/></div>
  </div>
  <label>Productos que cotiza</label><textarea disabled={!edita} value={lead.productos||""} onChange={e=>set("productos",e.target.value)}/>
  {edita&&<p className="fila"><button onClick={guardar}>Guardar cambios</button>
    {esAdmin&&<button className="peligro" onClick={eliminar}>{lead.eliminacion_solicitada?"Aprobar y eliminar lead":"Eliminar lead"}</button>}
    {esAdmin&&lead.eliminacion_solicitada&&<button className="secundario" onClick={rechazarEliminacion}>Rechazar solicitud</button>}</p>}
  {esTienda&&!lead.eliminacion_solicitada&&<div>
    <h3>Solicitar eliminación</h3>
    <p className="muted">No puedes eliminar leads directamente. Si este registro está duplicado o fue un error, pide permiso al administrador indicando el motivo.</p>
    <textarea value={motivo} onChange={e=>setMotivo(e.target.value)} placeholder="Motivo obligatorio. Ej. Se capturó dos veces, el correcto es el de la otra tienda"/>
    <p><button className="secundario" onClick={solicitarEliminacion}>Solicitar eliminación</button></p></div>}
  {edita&&<><h3>Notas de seguimiento</h3>
  <textarea value={nota} onChange={e=>setNota(e.target.value)} placeholder="Ej. Se le llamó, pidió cotización por caja, retomar el jueves"/>
  <p><button className="secundario" onClick={agregarNota}>Agregar nota</button></p></>}
  <h3>Historial</h3>
  {eventos.map(ev=><p key={ev.id}><b>{new Date(ev.created_at).toLocaleString("es-MX")}</b> — {ev.descripcion}{ev.autor?` (${ev.autor})`:""}</p>)}
  </div>;
}
