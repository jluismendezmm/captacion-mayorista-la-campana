"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";
import { usePerfil, puedeGestionarProyectos, esAdmin, esNormal, esConsulta } from "@/lib/perfil";
import {
  type ProjectStatus, type ProjectTask, avanceTarea, formatoFecha, formatoFechaHora,
  mapaPerfiles, nombrePersona, parseEtiquetas,
} from "@/lib/proyectos";

export default function Proyectos() {
  const router = useRouter();
  const { perfil } = usePerfil();
  // Sin botón de crear mientras carga el perfil (consulta no debe verlo ni un instante).
  const gestiona = puedeGestionarProyectos(perfil?.rol);
  const normal = esNormal(perfil?.rol);
  const mueve = puedeGestionarProyectos(perfil?.rol);
  const admin = esAdmin(perfil?.rol);
  const [estados, setEstados] = useState<ProjectStatus[]>([]);
  const [tareas, setTareas] = useState<ProjectTask[]>([]);
  const [perfiles, setPerfiles] = useState<Profile[]>([]);
  const [vista, setVista] = useState<"kanban" | "lista">("kanban");
  const [busqueda, setBusqueda] = useState("");
  const [fResponsable, setFResponsable] = useState("");
  const [fEtiqueta, setFEtiqueta] = useState("");
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [conteos, setConteos] = useState<Record<string,{comentarios:number,documentos:number}>>({});
  const [orden, setOrden] = useState<{clave:string,dir:1|-1}>({clave:"actualizada",dir:-1});
  const [arrastrando, setArrastrando] = useState<string | null>(null);
  const [columnaDestino, setColumnaDestino] = useState<string | null>(null);
  const [mostrarNueva, setMostrarNueva] = useState(false);
  const [nueva, setNueva] = useState({ titulo: "", descripcion: "", status_id: "", responsable_id: "", etiquetas: "", fecha_inicio: "", fecha_fin: "" });

  async function cargar() {
    const supabase = createClient();
    const [e, t, p] = await Promise.all([
      supabase.from("project_statuses").select("*").order("orden"),
      supabase.from("project_tasks").select("*").order("orden").order("created_at", { ascending: false }),
      supabase.from("profiles").select("*").order("nombre"),
    ]);
    if (e.error) { setError(`No se pudieron cargar los estados. ¿Ya corriste migracion-proyectos.sql en Supabase? ${e.error.message}`); return; }
    if (t.error) { setError(t.error.message); return; }
    const [com, doc] = await Promise.all([
      supabase.from("project_comments").select("task_id"),
      supabase.from("project_attachments").select("task_id"),
    ]);
    const c: Record<string,{comentarios:number,documentos:number}> = {};
    (com.data||[]).forEach((r:any)=>{ c[r.task_id]=c[r.task_id]||{comentarios:0,documentos:0}; c[r.task_id].comentarios++; });
    (doc.data||[]).forEach((r:any)=>{ c[r.task_id]=c[r.task_id]||{comentarios:0,documentos:0}; c[r.task_id].documentos++; });
    setConteos(c);
    setEstados(e.data as ProjectStatus[]);
    setTareas(t.data as ProjectTask[]);
    setPerfiles((p.data || []) as Profile[]);
    setNueva(prev => ({ ...prev, status_id: prev.status_id || (e.data as ProjectStatus[])[0]?.id || "" }));
  }
  useEffect(() => { cargar(); }, []);

  const personas = useMemo(() => mapaPerfiles(perfiles), [perfiles]);
  const etiquetasDisponibles = useMemo(
    () => Array.from(new Set(tareas.flatMap(t => t.etiquetas))).sort(), [tareas]);

  const principales = useMemo(() => tareas.filter(t => !t.parent_id).filter(t =>
    (!busqueda || `${t.titulo} ${t.descripcion || ""} ${t.etiquetas.join(" ")}`.toLowerCase().includes(busqueda.toLowerCase())) &&
    (!fResponsable || t.responsable_id === fResponsable) &&
    (!fEtiqueta || t.etiquetas.includes(fEtiqueta))),
    [tareas, busqueda, fResponsable, fEtiqueta]);

  const principalesOrdenadas = useMemo(() => {
    const arr=[...principales]; const dir=orden.dir;
    const val=(t:ProjectTask):any=>{
      switch(orden.clave){
        case "estado": return estados.find(e=>e.id===t.status_id)?.orden ?? 999;
        case "responsable": return nombrePersona(t.responsable_id?personas.get(t.responsable_id):null).toLowerCase();
        case "inicio": return t.fecha_inicio||"9999";
        case "final": return t.fecha_fin||"9999";
        case "progreso": return avanceTarea(t,tareas);
        case "tarea": return t.titulo.toLowerCase();
        default: return t.updated_at;
      }};
    arr.sort((a,b)=>{const va=val(a),vb=val(b); return (va<vb?-1:va>vb?1:0)*dir;});
    return arr;
  },[principales,orden,estados,personas,tareas]);
  function ordenarPor(clave:string){ setOrden(prev=>({clave,dir:prev.clave===clave?(prev.dir===1?-1:1):1})); }
  function flecha(clave:string){ return orden.clave===clave?(orden.dir===1?" ↑":" ↓"):""; }

  async function mover(tarea: ProjectTask, statusId: string) {
    if (!mueve || tarea.status_id === statusId) return;
    const anterior = tarea.status_id;
    const destino = estados.find(e => e.id === statusId);
    setError(""); setMsg("");
    setTareas(prev => prev.map(t => t.id === tarea.id
      ? { ...t, status_id: statusId, completada: destino?.es_final ? true : t.completada, progreso: destino?.es_final ? 100 : t.progreso }
      : t));
    const { error } = await createClient().from("project_tasks")
      .update({ status_id: statusId, ...(destino?.es_final ? { completada: true, progreso: 100 } : {}) })
      .eq("id", tarea.id);
    if (error) {
      setTareas(prev => prev.map(t => t.id === tarea.id ? { ...t, status_id: anterior } : t));
      setError(`No se pudo mover "${tarea.titulo}": ${error.message}`); return;
    }
    setMsg(`"${tarea.titulo}" se movió a "${destino?.nombre}".`);
  }

  async function crearTarea(ev: React.FormEvent) {
    ev.preventDefault();
    if (!nueva.titulo.trim() || !nueva.status_id) { setError("Ponle título y estado a la tarea."); return; }
    setError(""); setMsg("");
    const { error } = await createClient().from("project_tasks").insert({
      titulo: nueva.titulo.trim(), descripcion: nueva.descripcion.trim() || null,
      status_id: nueva.status_id, responsable_id: nueva.responsable_id || null,
      etiquetas: parseEtiquetas(nueva.etiquetas),
      fecha_inicio: nueva.fecha_inicio || null, fecha_fin: nueva.fecha_fin || null,
    });
    if (error) { setError(error.message); return; }
    setNueva({ titulo: "", descripcion: "", status_id: estados[0]?.id || "", responsable_id: "", etiquetas: "", fecha_inicio: "", fecha_fin: "" });
    setMostrarNueva(false);
    setMsg("Tarea creada.");
    cargar();
  }

  function tarjeta(t: ProjectTask, enKanban: boolean) {
    const estado = estados.find(e => e.id === t.status_id);
    const hijas = tareas.filter(h => h.parent_id === t.id);
    const avance = avanceTarea(t, tareas);
    return <article className={`tarjeta-tarea${arrastrando === t.id ? " arrastrando" : ""}`} key={t.id}
      style={{ borderTop: `6px solid ${estado?.color || "#1b4da1"}` }}
      draggable={enKanban && mueve}
      onDragStart={enKanban && mueve ? e => { setArrastrando(t.id); e.dataTransfer.setData("text/plain", t.id); e.dataTransfer.effectAllowed = "move"; } : undefined}
      onDragEnd={enKanban ? () => { setArrastrando(null); setColumnaDestino(null); } : undefined}>
      <div className="fila" style={{ justifyContent: "space-between" }}>
        <b><Link href={`/proyectos/${t.id}`}>{t.titulo}</Link></b>
        {!enKanban && estado && <span className="etiqueta-estado" style={{ background: estado.color }}>{estado.nombre}</span>}
      </div>
      {t.descripcion && <p className="tarjeta-lead-datos">{t.descripcion}</p>}
      <p className="muted" style={{ margin: "6px 0" }}>
        Responsable: {nombrePersona(t.responsable_id ? personas.get(t.responsable_id) : null)}
        {(t.fecha_inicio || t.fecha_fin) && <><br />{formatoFecha(t.fecha_inicio)} → {formatoFecha(t.fecha_fin)}</>}
        {hijas.length > 0 && <><br />Subtareas: {hijas.filter(h => h.completada).length}/{hijas.length} completadas</>}
      </p>
      {t.etiquetas.length > 0 && <p style={{ margin: "6px 0" }}>{t.etiquetas.map(et => <span className="etiqueta" key={et} style={{ marginRight: 6 }}>{et}</span>)}</p>}
      <div className="barra-progreso" aria-label={`Avance ${avance}%`}>
        <div style={{ width: `${avance}%`, background: estado?.color || "#1b4da1" }} />
      </div>
      <p className="muted" style={{ margin: "4px 0" }}>Avance: {avance}%</p>
      {mueve && <div className="mover-lead">
        <label htmlFor={`mover-tarea-${t.id}`}>Mover a</label>
        <select id={`mover-tarea-${t.id}`} value={t.status_id} onChange={e => mover(t, e.target.value)}>
          {estados.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
        </select>
      </div>}
    </article>;
  }

  return <div>
    <div className="fila" style={{ justifyContent: "space-between" }}>
      <h2>Proyectos</h2>
      <div className="fila">
        {admin && <Link className="boton secundario" href="/proyectos/estados">Estados y colores</Link>}
        {gestiona && <button className="boton-agregar en-pagina" onClick={() => setMostrarNueva(!mostrarNueva)}>+ Nueva tarea</button>}
      </div>
    </div>
    {esConsulta(perfil?.rol) && <div className="aviso">Modo consulta: solo lectura. Ves todas las tareas, comentarios y documentos, pero no puedes modificarlos.</div>}
    {normal && <div className="aviso">Solo ves tus tareas: las que creaste, las que tienes asignadas o las vinculadas a tu trabajo. En una tarea asignada puedes hacer cambios, pero solo el administrador o quien la creó puede eliminarla.</div>}
    {error && <div className="error">{error}</div>}
    {msg && <div className="ok">{msg}</div>}

    {mostrarNueva && gestiona && <form className="tarjeta" onSubmit={crearTarea}>
      <h3 style={{ marginTop: 0 }}>Nueva tarea</h3>
      <label>Título *</label>
      <input value={nueva.titulo} onChange={e => setNueva({ ...nueva, titulo: e.target.value })} required />
      <label>Descripción</label>
      <textarea rows={3} value={nueva.descripcion} onChange={e => setNueva({ ...nueva, descripcion: e.target.value })} />
      <div className="grid grid2">
        <div><label>Estado</label>
          <select value={nueva.status_id} onChange={e => setNueva({ ...nueva, status_id: e.target.value })}>
            {estados.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
          </select></div>
        <div><label>Responsable</label>
          <select value={nueva.responsable_id} onChange={e => setNueva({ ...nueva, responsable_id: e.target.value })}>
            <option value="">Sin asignar</option>
            {perfiles.map(p => <option key={p.id} value={p.id}>{nombrePersona(p)}{p.tienda ? ` (${p.tienda})` : ""}</option>)}
          </select></div>
        <div><label>Fecha de inicio</label>
          <input type="date" value={nueva.fecha_inicio} onChange={e => setNueva({ ...nueva, fecha_inicio: e.target.value })} /></div>
        <div><label>Fecha final</label>
          <input type="date" value={nueva.fecha_fin} onChange={e => setNueva({ ...nueva, fecha_fin: e.target.value })} /></div>
      </div>
      <label>Etiquetas (separadas por coma)</label>
      <input value={nueva.etiquetas} onChange={e => setNueva({ ...nueva, etiquetas: e.target.value })} placeholder="ej. mayorista, urgente, tienda" />
      <div className="fila" style={{ marginTop: 14 }}>
        <button type="submit">Crear tarea</button>
        <button type="button" className="secundario" onClick={() => setMostrarNueva(false)}>Cancelar</button>
      </div>
    </form>}

    <div className="tarjeta"><div className="grid grid3">
      <div><label>Buscar</label><input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Título, descripción, etiqueta" /></div>
      <div><label>Responsable</label>
        <select value={fResponsable} onChange={e => setFResponsable(e.target.value)}>
          <option value="">Todos</option>
          {perfiles.map(p => <option key={p.id} value={p.id}>{nombrePersona(p)}</option>)}
        </select></div>
      <div><label>Etiqueta</label>
        <select value={fEtiqueta} onChange={e => setFEtiqueta(e.target.value)}>
          <option value="">Todas</option>
          {etiquetasDisponibles.map(et => <option key={et} value={et}>{et}</option>)}
        </select></div>
    </div>
    <div className="fila" style={{ justifyContent: "space-between" }}>
      <p className="muted">{principales.length} tarea(s){mueve ? " · Arrastra una ficha a otra columna o usa “Mover a”." : ""}</p>
      <div className="fila alternancia-vista" role="group" aria-label="Vista de proyectos">
        <button className={vista === "kanban" ? "" : "secundario"} onClick={() => setVista("kanban")}>Kanban</button>
        <button className={vista === "lista" ? "" : "secundario"} onClick={() => setVista("lista")}>Lista</button>
      </div>
    </div></div>

    {vista === "kanban"
      ? <div className="kanban">
          {estados.map(estado => {
            const deLaColumna = principales.filter(t => t.status_id === estado.id);
            return <section className={`kanban-columna${columnaDestino === estado.id ? " destino" : ""}`} key={estado.id}
              onDragOver={mueve ? e => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setColumnaDestino(estado.id); } : undefined}
              onDragLeave={mueve ? () => setColumnaDestino(prev => prev === estado.id ? null : prev) : undefined}
              onDrop={mueve ? e => {
                e.preventDefault();
                const id = e.dataTransfer.getData("text/plain") || arrastrando;
                const tarea = tareas.find(t => t.id === id);
                setArrastrando(null); setColumnaDestino(null);
                if (tarea) mover(tarea, estado.id);
              } : undefined}>
              <h3 className="kanban-encabezado">
                <span><span className="punto-estado" style={{ background: estado.color }} />{estado.nombre}</span>
                <span className="kanban-conteo" style={{ background: estado.color }}>{deLaColumna.length}</span>
              </h3>
              <div className="kanban-tarjetas">
                {deLaColumna.map(t => tarjeta(t, true))}
                {deLaColumna.length === 0 && <p className="muted kanban-vacia">Sin tareas en este estado.</p>}
              </div>
            </section>;
          })}
        </div>
      : <div className="tabla-proyectos-contenedor"><table className="tabla-proyectos">
          <thead><tr>
            <th><button onClick={()=>ordenarPor("tarea")}>Tarea{flecha("tarea")}</button></th>
            <th><button onClick={()=>ordenarPor("estado")}>Estado{flecha("estado")}</button></th>
            <th><button onClick={()=>ordenarPor("responsable")}>Responsable{flecha("responsable")}</button></th>
            <th><button onClick={()=>ordenarPor("inicio")}>Fecha inicio{flecha("inicio")}</button></th>
            <th><button onClick={()=>ordenarPor("final")}>Fecha final{flecha("final")}</button></th>
            <th><button onClick={()=>ordenarPor("progreso")}>Progreso{flecha("progreso")}</button></th>
            <th>Etiquetas</th><th>Comentarios / Documentos</th>
            <th><button onClick={()=>ordenarPor("actualizada")}>Actualizada{flecha("actualizada")}</button></th>
          </tr></thead>
          <tbody>{principalesOrdenadas.map(t=>{
            const estado=estados.find(e=>e.id===t.status_id);
            const hijas=tareas.filter(h=>h.parent_id===t.id);
            const avance=avanceTarea(t,tareas);
            const vencida=!!t.fecha_fin && !t.completada && !estado?.es_final && t.fecha_fin < new Date().toISOString().slice(0,10);
            const conteo=conteos[t.id]||{comentarios:0,documentos:0};
            return <tr key={t.id} className={vencida?"fila-vencida":""} onClick={()=>router.push(`/proyectos/${t.id}`)}>
              <td style={{borderLeft:`6px solid ${estado?.color||"#1b4da1"}`}}><b>{t.titulo}</b>
                {hijas.length>0 && <div className="muted">Subtareas: {hijas.filter(h=>h.completada).length}/{hijas.length}</div>}
                {vencida && <div className="vencida">Vencida</div>}</td>
              <td onClick={e=>e.stopPropagation()}>{mueve
                ? <select aria-label={`Estado de ${t.titulo}`} value={t.status_id} onChange={e=>mover(t,e.target.value)} style={{borderLeft:`6px solid ${estado?.color||"#1b4da1"}`}}>
                    {estados.map(e=><option key={e.id} value={e.id}>{e.nombre}</option>)}
                  </select>
                : estado && <span className="etiqueta-estado" style={{background:estado.color}}>{estado.nombre}</span>}</td>
              <td>{nombrePersona(t.responsable_id?personas.get(t.responsable_id):null)}</td>
              <td>{formatoFecha(t.fecha_inicio)}</td>
              <td className={vencida?"vencida":""}>{formatoFecha(t.fecha_fin)}</td>
              <td><div className="tabla-progreso"><div className="barra-progreso" style={{margin:0}}><div style={{width:`${avance}%`,background:estado?.color||"#1b4da1"}}/></div><span>{avance}%</span></div></td>
              <td>{t.etiquetas.length?t.etiquetas.map(et=><span className="etiqueta" key={et} style={{marginRight:6}}>{et}</span>):"-"}</td>
              <td>{conteo.comentarios} / {conteo.documentos}</td>
              <td>{formatoFechaHora(t.updated_at)}</td>
            </tr>;
          })}</tbody>
        </table></div>}

    {principales.length === 0 && <div className="tarjeta">{tareas.length === 0
      ? (normal ? "Todavía no tienes tareas. Las que crees o te asignen aparecerán aquí." : "Todavía no hay tareas.")
      : "Sin tareas con esos filtros."}{gestiona && <> Crea una con <b>+ Nueva tarea</b>.</>}</div>}
  </div>;
}
