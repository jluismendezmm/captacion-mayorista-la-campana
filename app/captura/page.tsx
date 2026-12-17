"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { usePerfil, puedeCapturar, normalizarRol } from "@/lib/perfil";
import { TIENDAS,TIPOS_NEGOCIO,PREFERENCIAS,HORARIOS,ORIGENES,normalizarTelefono,telefonoValido } from "@/lib/constants";
export default function Captura(){
  const supabase=createClient(); const {perfil,cargando,email}=usePerfil();
  const [form,setForm]=useState({nombre:"",telefono:"",negocio:"",tipo_negocio:"Taquería",productos:"",preferencia_contacto:"WhatsApp",horario_preferencia:"Mañana",tienda_origen:"",colaborador:"",origen_captacion:"En tienda-digital",folio:"",consentimiento:false});
  const [error,setError]=useState(""); const [ok,setOk]=useState(""); const [dup,setDup]=useState<any>(null); const [tiendaPerfil,setTiendaPerfil]=useState(""); const [diag,setDiag]=useState<any>(null);
  useEffect(()=>{ (async()=>{ const {data:{user}}=await supabase.auth.getUser(); if(!user)return;
    const {data}=await supabase.from("profiles").select("*").eq("id",user.id).single();
    setDiag(data?{email:data.email||user.email,rol:data.rol,tienda:data.tienda,activo:data.activo}:{email:user.email,rol:null,tienda:null,activo:null});
    // Usuario normal (tienda): su sucursal viene preseleccionada, pero puede elegir la que corresponda.
    if(normalizarRol(data?.rol)==="tienda"&&data.tienda){ setTiendaPerfil(data.tienda); setForm(f=>({...f,tienda_origen:f.tienda_origen||data.tienda,colaborador:data.nombre||f.colaborador})); }
  })(); },[]);
  const set=(k:string,v:any)=>setForm(f=>({...f,[k]:v}));
  async function guardar(e:React.FormEvent){ e.preventDefault(); setError(""); setOk(""); setDup(null);
    if(!telefonoValido(form.telefono)){ setError("El teléfono debe tener 10 dígitos."); return; }
    if(!form.consentimiento){ setError("Marca el consentimiento de contacto."); return; }
    const telefono=normalizarTelefono(form.telefono);
    const {data:existente}=await supabase.from("leads").select("id,tienda_origen,created_at,negocio").eq("telefono",telefono).maybeSingle();
    if(existente){ setDup(existente); return; }
    const {data:{user}}=await supabase.auth.getUser();
    const {data,error}=await supabase.from("leads").insert({...form,telefono,folio:form.folio||null,created_by:user?.id}).select().single();
    if(error){
      // RLS: el formulario NO se pierde; se muestra diagnóstico para el admin.
      const esRLS=error.code==="42501"||/row-level security/i.test(error.message);
      setError(error.message.includes("duplicate")?"Ese teléfono ya está registrado."
        : esRLS?`Tu usuario no tiene permiso de captura en la base de datos, por eso no se guardó el lead. Tus datos siguen en el formulario, no se perdieron. Pide al administrador que revise tu perfil y que corra la migración supabase/migracion-corregir-captura-leads.sql en Supabase. Diagnóstico: correo ${diag?.email||perfil?.email||email||"sin correo"}, rol ${diag?.rol?normalizarRol(diag.rol):perfil?normalizarRol(perfil.rol):"sin perfil asignado"}, activo ${diag?.activo===false?"no":diag?.activo===true||perfil?"sí":"sin dato"}${diag?.tienda||perfil?.tienda?`, tienda ${diag?.tienda||perfil?.tienda}`:""}. El usuario normal debe tener rol tienda y estar activo; después cierra sesión y vuelve a entrar.`
        : error.message);
      return; }
    // El evento "creado" lo registra automáticamente un trigger en la base de datos.
    setOk(`¡Registrado! ${form.negocio} quedó en estado Nuevo.`);
    setForm(f=>({...f,nombre:"",telefono:"",negocio:"",productos:"",folio:"",consentimiento:false}));
  }
  if(cargando)return <div className="tarjeta">Cargando…</div>;
  if(!puedeCapturar(perfil?.rol))return <div className="tarjeta"><h2>Tu usuario no puede capturar leads</h2><p>Tu usuario puede ver la información, pero no capturar ni modificar leads. Ve al <Link href="/tablero">Tablero</Link> o a <Link href="/reportes">Reportes</Link>.</p><p className="muted">Diagnóstico para el administrador: correo <b>{perfil?.email||email||"sin correo"}</b>, rol detectado <b>{perfil?normalizarRol(perfil.rol)||"sin rol":"sin perfil asignado"}</b>{perfil?.tienda?<> , tienda <b>{perfil.tienda}</b></>:null}, activo <b>{diag?.activo===false?"no":perfil?"sí":"sin dato"}</b>. El usuario normal de tienda debe tener rol <b>tienda</b> y su sucursal asignada en la tabla <b>profiles</b> de Supabase; el rol <b>consulta</b> es solo lectura. Pide al administrador que lo corrija y vuelve a entrar.</p></div>;
  return <div className="tarjeta"><h2>Capturar cliente mayorista</h2>
  <p className="muted">Menos de 1 minuto. Los campos con * son obligatorios.</p>
  {error&&<div className="error">{error}</div>}{ok&&<div className="ok">{ok}</div>}
  {dup&&<div className="error">Este teléfono ya está registrado: <b>{dup.negocio}</b>, tienda {dup.tienda_origen}, {new Date(dup.created_at).toLocaleDateString("es-MX")}. <Link href={`/lead/${dup.id}`}>Ver registro existente</Link></div>}
  <form onSubmit={guardar}><div className="grid grid2">
    <div><label>Nombre del contacto *</label><input required value={form.nombre} onChange={e=>set("nombre",e.target.value)}/></div>
    <div><label>Teléfono / WhatsApp (10 dígitos) *</label><input required inputMode="tel" value={form.telefono} onChange={e=>set("telefono",e.target.value)} placeholder="228 123 4567"/></div>
    <div><label>Nombre del negocio *</label><input required value={form.negocio} onChange={e=>set("negocio",e.target.value)}/></div>
    <div><label>Tipo de negocio</label><select value={form.tipo_negocio} onChange={e=>set("tipo_negocio",e.target.value)}>{TIPOS_NEGOCIO.map(t=><option key={t}>{t}</option>)}</select></div>
  </div>
  <label>Productos que cotiza o desea</label><textarea value={form.productos} onChange={e=>set("productos",e.target.value)} placeholder="Ej. Papa europea por caja, queso manchego 10 kg por semana"/>
  <div className="grid grid2">
    <div><label>Preferencia de contacto</label><select value={form.preferencia_contacto} onChange={e=>set("preferencia_contacto",e.target.value)}>{PREFERENCIAS.map(t=><option key={t}>{t}</option>)}</select></div>
    <div><label>Horario de preferencia</label><select value={form.horario_preferencia} onChange={e=>set("horario_preferencia",e.target.value)}>{HORARIOS.map(t=><option key={t}>{t}</option>)}</select></div>
    <div><label>Sucursal que corresponde *</label><select required value={form.tienda_origen} onChange={e=>set("tienda_origen",e.target.value)}><option value="">Selecciona sucursal</option>{TIENDAS.map(t=><option key={t}>{t}</option>)}</select>{tiendaPerfil&&<p className="muted">Tu sucursal asignada es {tiendaPerfil}; puedes elegir otra si el cliente corresponde a otra tienda.</p>}</div>
    <div><label>Colaborador que lo registró *</label><input required value={form.colaborador} onChange={e=>set("colaborador",e.target.value)}/></div>
    <div><label>Origen de captación</label><select value={form.origen_captacion} onChange={e=>set("origen_captacion",e.target.value)}>{ORIGENES.map(t=><option key={t}>{t}</option>)}</select></div>
    <div><label>Folio de papeleta (opcional)</label><input value={form.folio} onChange={e=>set("folio",e.target.value)}/></div>
  </div>
  <label style={{fontWeight:400}}><input type="checkbox" style={{width:"auto"}} checked={form.consentimiento} onChange={e=>set("consentimiento",e.target.checked)}/> El cliente acepta ser contactado por Cremería La Campana para cotizaciones mayoristas. Sus datos se usan solo para gestionar la relación comercial y no se comparten con terceros.</label>
  <p><button type="submit" style={{width:"100%"}}>Guardar lead</button></p></form></div>;
}
