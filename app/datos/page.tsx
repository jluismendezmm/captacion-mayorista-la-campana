"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { normalizarTelefono,telefonoValido } from "@/lib/constants";
import { usePerfil, puedeGestionar, esNormal, esConsulta, veTodo } from "@/lib/perfil";
const COLUMNAS=["fecha","nombre","telefono","negocio","tipo_negocio","productos","preferencia_contacto","horario_preferencia","tienda_origen","colaborador","origen_captacion","folio","estado","proxima_accion","notas"];
function csvEscape(v:any){ const s=String(v??""); return /[",\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s; }
function parseCSV(texto:string){ const filas:string[][]=[]; let fila:string[]=[],campo="",enComillas=false;
  for(let i=0;i<texto.length;i++){ const c=texto[i];
    if(enComillas){ if(c==='"'&&texto[i+1]==='"'){campo+='"';i++;} else if(c==='"')enComillas=false; else campo+=c; }
    else if(c==='"')enComillas=true; else if(c===","){fila.push(campo);campo="";}
    else if(c==="\n"){fila.push(campo);filas.push(fila);fila=[];campo="";} else if(c!=="\r")campo+=c; }
  if(campo||fila.length){fila.push(campo);filas.push(fila);} return filas; }
export default function Datos(){
  const supabase=createClient(); const [msg,setMsg]=useState(""); const {perfil,cargando}=usePerfil(); const gestiona=puedeGestionar(perfil?.rol);
  const normal=esNormal(perfil?.rol);
  // Exportar/importar usan el cliente normal (sesión + anon key): RLS decide
  // el alcance. Nunca service_role aquí, o se saltaría la visibilidad.
  async function exportar(){ const {data}=await supabase.from("leads").select("*").order("created_at");
    const lineas=[COLUMNAS.join(",")];
    (data||[]).forEach((l:any)=>lineas.push([l.created_at,l.nombre,l.telefono,l.negocio,l.tipo_negocio,l.productos,l.preferencia_contacto,l.horario_preferencia,l.tienda_origen,l.colaborador,l.origen_captacion,l.folio,l.estado,l.proxima_accion,l.notas].map(csvEscape).join(",")));
    const url=URL.createObjectURL(new Blob(["\ufeff"+lineas.join("\n")],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a"); a.href=url; a.download=`leads-mayoristas-${new Date().toISOString().slice(0,10)}.csv`; a.click(); URL.revokeObjectURL(url);
    setMsg(`Exportados ${data?.length||0} leads. Guarda este archivo como respaldo semanal.`); }
  async function importar(e:React.ChangeEvent<HTMLInputElement>){ const file=e.target.files?.[0]; if(!file)return;
    const filas=parseCSV(await file.text()); const encabezado=filas[0].map(h=>h.trim());
    let creados=0,duplicados=0,invalidos=0;
    for(const fila of filas.slice(1)){ if(!fila.join("").trim())continue;
      const r:any={}; encabezado.forEach((h,i)=>r[h]=fila[i]?.trim());
      if(!r.nombre||!r.negocio||!r.tienda_origen||!r.colaborador||!telefonoValido(r.telefono||"")){invalidos++;continue;}
      const telefono=normalizarTelefono(r.telefono);
      const {data:ex}=await supabase.from("leads").select("id").eq("telefono",telefono).maybeSingle();
      if(ex){duplicados++;continue;}
      const {error}=await supabase.from("leads").insert({nombre:r.nombre,telefono,negocio:r.negocio,tipo_negocio:r.tipo_negocio||null,productos:r.productos||null,preferencia_contacto:r.preferencia_contacto||null,horario_preferencia:r.horario_preferencia||null,tienda_origen:r.tienda_origen,colaborador:r.colaborador,origen_captacion:r.origen_captacion||"Otro",folio:r.folio||null,estado:r.estado||"Nuevo",proxima_accion:r.proxima_accion||null,notas:r.notas||null,consentimiento:true,created_by:perfil?.id||null});
      if(error)invalidos++; else creados++; }
    setMsg(`Importación terminada: ${creados} creados, ${duplicados} duplicados saltados, ${invalidos} inválidos.`); }
  if(cargando) return <div className="tarjeta">Cargando…</div>;
  return <div className="tarjeta"><h2>Datos: exportar e importar</h2>
  {normal&&<div className="aviso">Solo ves y exportas tus leads: los que tú capturaste.</div>}
  {esConsulta(perfil?.rol)&&<div className="aviso">Modo consulta: solo lectura. Puedes exportar todos los leads, pero no importar.</div>}
  {msg&&<div className="ok">{msg}</div>}
  <h3>Exportar / respaldo</h3>
  <p>{veTodo(perfil?.rol)
    ? "Descarga todos los leads en CSV con columnas listas para importar a Zoho CRM. Hazlo cada semana y guárdalo en Drive: el plan gratuito de Supabase no tiene respaldos automáticos."
    : "Descarga tus leads (solo los que tú capturaste) en CSV con columnas listas para importar a Zoho CRM."}</p>
  <button onClick={exportar}>Exportar CSV</button>
  <h3>Importar</h3>
  {gestiona?<><p>Sube un CSV con las columnas: {COLUMNAS.join(", ")}. Los teléfonos repetidos se saltan automáticamente.</p>
  <input type="file" accept=".csv" onChange={importar}/></>
  :<p className="muted">{esConsulta(perfil?.rol)?"Modo consulta: solo lectura. Puedes exportar, pero no importar.":normal?"Como usuario normal no importas leads: la importación la hace el equipo de seguimiento o el administrador.":"La importación la hace el equipo de seguimiento o el administrador."}</p>}
  <h3>Cómo seguir</h3>
  <p className="muted">Siguiente fase: WhatsApp oficial multiagente, migración a Zoho CRM + Microsip y monedero Club La Campana. Revisa el README del proyecto.</p>
  </div>;
}
