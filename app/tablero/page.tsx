"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { TIENDAS,TIPOS_NEGOCIO,ESTADOS } from "@/lib/constants";
import type { Lead } from "@/lib/types";
import { usePerfil, puedeCapturar, puedeCambiarEstado, esNormal, esConsulta } from "@/lib/perfil";

export default function Tablero(){
  const {perfil}=usePerfil();
  // Sin mostrar el botón mientras carga el perfil: nada de flash para consulta.
  const captura=puedeCapturar(perfil?.rol); // admin/seguimiento/tienda; consulta no
  const normal=esNormal(perfil?.rol);
  const mueve=puedeCambiarEstado(perfil?.rol);     // admin/seguimiento/tienda mueven el pipeline; consulta no
  const [leads,setLeads]=useState<Lead[]>([]); const [estado,setEstado]=useState(""); const [tienda,setTienda]=useState("");
  const [tipo,setTipo]=useState(""); const [busqueda,setBusqueda]=useState(""); const [error,setError]=useState("");
  const [msg,setMsg]=useState(""); const [soloSolicitudes,setSoloSolicitudes]=useState(false);
  const [vista,setVista]=useState<"kanban"|"lista">("kanban");
  const [arrastrando,setArrastrando]=useState<string|null>(null);
  const [columnaDestino,setColumnaDestino]=useState<string|null>(null);

  useEffect(()=>{ createClient().from("leads").select("*").order("created_at",{ascending:false})
    .then(({data,error})=>{ if(error)setError(error.message); else setLeads(data as Lead[]); }); },[]);

  const solicitudes=leads.filter(l=>l.eliminacion_solicitada).length;
  const filtrados=useMemo(()=>leads.filter(l=>
    (!soloSolicitudes||l.eliminacion_solicitada)&&
    (!estado||l.estado===estado)&&(!tienda||l.tienda_origen===tienda)&&(!tipo||l.tipo_negocio===tipo)&&
    (!busqueda||`${l.nombre} ${l.negocio} ${l.telefono}`.toLowerCase().includes(busqueda.toLowerCase()))),
    [leads,estado,tienda,tipo,busqueda,soloSolicitudes]);

  // Si se filtra por un estado, el kanban muestra solo esa columna; si no, las 6 del pipeline.
  const columnas=estado?[estado]:[...ESTADOS];

  async function moverEstado(lead:Lead,nuevoEstado:string){
    if(!mueve||lead.estado===nuevoEstado)return;
    const anterior=lead.estado;
    setError(""); setMsg("");
    setLeads(prev=>prev.map(l=>l.id===lead.id?{...l,estado:nuevoEstado as Lead["estado"]}:l));
    const supabase=createClient();
    const {error}=await supabase.from("leads").update({estado:nuevoEstado}).eq("id",lead.id);
    if(error){
      setLeads(prev=>prev.map(l=>l.id===lead.id?{...l,estado:anterior}:l));
      setError(`No se pudo mover ${lead.negocio}: ${error.message}`); return;
    }
    await supabase.from("lead_events").insert({lead_id:lead.id,tipo:"estado",
      descripcion:`Estado cambiado a ${nuevoEstado}`,autor:perfil?.nombre||perfil?.email});
    setMsg(`${lead.negocio} se movió a "${nuevoEstado}".`);
  }

  function tarjeta(l:Lead,enKanban:boolean){
    return <article className={`tarjeta-lead${arrastrando===l.id?" arrastrando":""}`} key={l.id}
      draggable={enKanban&&mueve}
      onDragStart={enKanban&&mueve?e=>{setArrastrando(l.id);e.dataTransfer.setData("text/plain",l.id);e.dataTransfer.effectAllowed="move";}:undefined}
      onDragEnd={enKanban?()=>{setArrastrando(null);setColumnaDestino(null);}:undefined}>
      <div className="fila" style={{justifyContent:"space-between"}}>
        <b><Link href={`/lead/${l.id}`}>{l.negocio}</Link></b>
        {!enKanban&&<span className="etiqueta">{l.estado}</span>}
      </div>
      {l.eliminacion_solicitada&&<p><span className="etiqueta">⚠️ Eliminación solicitada</span></p>}
      <p className="tarjeta-lead-datos">
        {l.nombre} · {l.telefono}{l.tipo_negocio?` · ${l.tipo_negocio}`:""}<br/>
        <span className="muted">{l.tienda_origen} · captó {l.colaborador} · {new Date(l.created_at).toLocaleDateString("es-MX")}</span><br/>
        <span className="muted">Prefiere {l.preferencia_contacto||"-"} ({l.horario_preferencia||"-"})</span>
        {l.productos&&<><br/>{l.productos}</>}
        {l.proxima_accion&&<><br/><span className="muted">Próxima acción: {l.proxima_accion}{l.proxima_fecha?` (${new Date(l.proxima_fecha+"T00:00:00").toLocaleDateString("es-MX")})`:""}</span></>}
      </p>
      <div className="fila acciones-lead">
        <a className="boton secundario" href={`tel:+52${l.telefono}`}>Llamar</a>
        <a className="boton secundario" target="_blank" href={`https://wa.me/52${l.telefono}?text=${encodeURIComponent(`Hola ${l.nombre}, le escribo de Cremería La Campana (${l.tienda_origen}) por su interés mayorista en: ${l.productos||"nuestros productos"}. ¿Le comparto la cotización?`)}`}>WhatsApp</a>
        <a className="boton secundario" href={`sms:+52${l.telefono}`}>Mensaje</a>
      </div>
      {mueve&&<div className="mover-lead">
        <label htmlFor={`mover-${l.id}`}>Mover a</label>
        <select id={`mover-${l.id}`} value={l.estado} onChange={e=>moverEstado(l,e.target.value)}>
          {ESTADOS.map(s=><option key={s} value={s}>{s}</option>)}
        </select>
      </div>}
    </article>;
  }

  return <div>
    <div className="fila" style={{justifyContent:"space-between"}}>
      <h2>Tablero de seguimiento</h2>
      {captura&&<Link className="boton-agregar en-pagina" href="/captura">+ Agregar lead</Link>}
    </div>
    {esConsulta(perfil?.rol)&&<div className="aviso">Modo consulta: solo lectura. Ves todos los leads, pero no puedes modificarlos ni capturar.</div>}
    {normal&&<div className="aviso">Solo ves tus leads: los que tú capturaste. Puedes cambiar su estatus, agregar información y notas; para eliminar uno, solicita permiso al administrador.</div>}
    {perfil?.rol==="admin"&&solicitudes>0&&<div className="aviso">⚠️ Tienes {solicitudes} solicitud(es) de eliminación pendiente(s) de tiendas. <button className="secundario" onClick={()=>setSoloSolicitudes(!soloSolicitudes)}>{soloSolicitudes?"Ver todos":"Ver solicitudes"}</button></div>}
    {error&&<div className="error">{error}</div>}
    {msg&&<div className="ok">{msg}</div>}
    <div className="tarjeta"><div className="grid grid2">
      <div><label>Buscar nombre, negocio o teléfono</label><input value={busqueda} onChange={e=>setBusqueda(e.target.value)}/></div>
      <div><label>Estado</label><select value={estado} onChange={e=>setEstado(e.target.value)}><option value="">Todos</option>{ESTADOS.map(s=><option key={s}>{s}</option>)}</select></div>
      <div><label>Tienda</label><select value={tienda} onChange={e=>setTienda(e.target.value)}><option value="">Todas</option>{TIENDAS.map(s=><option key={s}>{s}</option>)}</select></div>
      <div><label>Tipo de negocio</label><select value={tipo} onChange={e=>setTipo(e.target.value)}><option value="">Todos</option>{TIPOS_NEGOCIO.map(s=><option key={s}>{s}</option>)}</select></div>
    </div>
    <div className="fila" style={{justifyContent:"space-between"}}>
      <p className="muted">{filtrados.length} lead(s){mueve?" · Arrastra una tarjeta a otra columna o usa “Mover a” para cambiar su estatus.":""}</p>
      <div className="fila alternancia-vista" role="group" aria-label="Vista del tablero">
        <button className={vista==="kanban"?"":"secundario"} onClick={()=>setVista("kanban")}>Kanban</button>
        <button className={vista==="lista"?"":"secundario"} onClick={()=>setVista("lista")}>Lista</button>
      </div>
    </div></div>

    {vista==="kanban"
      ? <div className="kanban">
          {columnas.map(col=>{
            const deLaColumna=filtrados.filter(l=>l.estado===col);
            return <section className={`kanban-columna${columnaDestino===col?" destino":""}`} key={col}
              onDragOver={mueve?e=>{e.preventDefault();e.dataTransfer.dropEffect="move";setColumnaDestino(col);}:undefined}
              onDragLeave={mueve?()=>setColumnaDestino(prev=>prev===col?null:prev):undefined}
              onDrop={mueve?e=>{e.preventDefault();const id=e.dataTransfer.getData("text/plain")||arrastrando;
                const lead=leads.find(l=>l.id===id); setArrastrando(null); setColumnaDestino(null);
                if(lead)moverEstado(lead,col);}:undefined}>
              <h3 className="kanban-encabezado">{col} <span className="kanban-conteo">{deLaColumna.length}</span></h3>
              <div className="kanban-tarjetas">
                {deLaColumna.map(l=>tarjeta(l,true))}
                {deLaColumna.length===0&&<p className="muted kanban-vacia">Sin leads en este estatus.</p>}
              </div>
            </section>;
          })}
        </div>
      : <div className="lista-leads">{filtrados.map(l=>tarjeta(l,false))}</div>}

    {filtrados.length===0&&<div className="tarjeta">{leads.length===0
      ? (normal?"Todavía no tienes leads. Los que captures aparecerán aquí, solo para ti.":"Todavía no hay leads registrados.")
      : "Sin leads con esos filtros."}{captura&&<> <Link href="/captura">Agregar un lead</Link></>}</div>}
  </div>;
}
