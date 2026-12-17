"use client";
import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";
import { usePerfil, puedeGestionarProyectos, esAdmin, esNormal, esConsulta } from "@/lib/perfil";
import {
  type ProjectAttachment, type ProjectComment, type ProjectHistory,
  type ProjectStatus, type ProjectTask, BUCKET_ADJUNTOS, avanceTarea,
  formatoFecha, formatoFechaHora, formatoTamano, mapaPerfiles,
  nombrePersona, parseEtiquetas,
} from "@/lib/proyectos";

type Pestana = "detalles" | "subtareas" | "comentarios" | "documentos" | "historial";

export default function DetalleTarea({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { perfil } = usePerfil();
  const gestiona = puedeGestionarProyectos(perfil?.rol);
  const admin = esAdmin(perfil?.rol);
  const [tarea, setTarea] = useState<ProjectTask | null>(null);
  const [todas, setTodas] = useState<ProjectTask[]>([]);
  const [estados, setEstados] = useState<ProjectStatus[]>([]);
  const [perfiles, setPerfiles] = useState<Profile[]>([]);
  const [comentarios, setComentarios] = useState<ProjectComment[]>([]);
  const [adjuntos, setAdjuntos] = useState<ProjectAttachment[]>([]);
  const [historial, setHistorial] = useState<ProjectHistory[]>([]);
  const [pestana, setPestana] = useState<Pestana>("detalles");
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [form, setForm] = useState({ titulo: "", descripcion: "", detalles: "", responsable_id: "", etiquetas: "", fecha_inicio: "", fecha_fin: "", progreso: 0, completada: false });
  const [nuevaSub, setNuevaSub] = useState({ titulo: "", responsable_id: "", fecha_inicio: "", fecha_fin: "" });
  const [nuevoComentario, setNuevoComentario] = useState("");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [comentarioDoc, setComentarioDoc] = useState("");
  const [subiendo, setSubiendo] = useState(false);

  async function cargar() {
    const supabase = createClient();
    const [t, todasR, e, p, c, a, h] = await Promise.all([
      supabase.from("project_tasks").select("*").eq("id", id).single(),
      supabase.from("project_tasks").select("*").order("created_at"),
      supabase.from("project_statuses").select("*").order("orden"),
      supabase.from("profiles").select("*").order("nombre"),
      supabase.from("project_comments").select("*").eq("task_id", id).order("created_at"),
      supabase.from("project_attachments").select("*").eq("task_id", id).order("created_at", { ascending: false }),
      supabase.from("project_history").select("*").eq("task_id", id).order("created_at", { ascending: false }),
    ]);
    if (t.error) { setError(`No se encontró la tarea. ${t.error.message}`); return; }
    const tareaData = t.data as ProjectTask;
    setTarea(tareaData);
    setTodas((todasR.data || []) as ProjectTask[]);
    setEstados((e.data || []) as ProjectStatus[]);
    setPerfiles((p.data || []) as Profile[]);
    setComentarios((c.data || []) as ProjectComment[]);
    setAdjuntos((a.data || []) as ProjectAttachment[]);
    setHistorial((h.data || []) as ProjectHistory[]);
    setForm({
      titulo: tareaData.titulo, descripcion: tareaData.descripcion || "",
      detalles: tareaData.detalles || "", responsable_id: tareaData.responsable_id || "",
      etiquetas: tareaData.etiquetas.join(", "), fecha_inicio: tareaData.fecha_inicio || "",
      fecha_fin: tareaData.fecha_fin || "", progreso: tareaData.progreso,
      completada: tareaData.completada,
    });
  }
  useEffect(() => { cargar(); }, [id]);

  const personas = useMemo(() => mapaPerfiles(perfiles), [perfiles]);
  const subtareas = useMemo(() => todas.filter(t => t.parent_id === id), [todas, id]);
  const estadoActual = estados.find(e => e.id === tarea?.status_id);
  const indiceEstado = estados.findIndex(e => e.id === tarea?.status_id);
  const avance = tarea ? avanceTarea(tarea, todas) : 0;
  // Eliminar tarea: solo admin o su creador. Una tarea asignada al usuario
  // normal (o a seguimiento) sin haberla creado se cambia, no se elimina.
  const puedeEliminar = !!tarea && (admin || (gestiona && tarea.creado_por === perfil?.id));

  async function actualizar(campos: Partial<ProjectTask>, mensaje: string) {
    if (!tarea || !gestiona) return;
    setError(""); setMsg("");
    const { error } = await createClient().from("project_tasks").update(campos).eq("id", tarea.id);
    if (error) { setError(error.message); return; }
    setMsg(mensaje);
    cargar();
  }

  async function guardarDetalles(ev: React.FormEvent) {
    ev.preventDefault();
    await actualizar({
      titulo: form.titulo.trim(), descripcion: form.descripcion.trim() || null,
      detalles: form.detalles.trim() || null,
      responsable_id: form.responsable_id || null,
      etiquetas: parseEtiquetas(form.etiquetas),
      fecha_inicio: form.fecha_inicio || null, fecha_fin: form.fecha_fin || null,
      progreso: subtareas.length > 0 ? avance : Number(form.progreso),
      completada: form.completada,
    }, "Cambios guardados.");
  }

  async function cambiarEstado(estado: ProjectStatus) {
    await actualizar({
      status_id: estado.id,
      ...(estado.es_final ? { completada: true, progreso: 100 } : {}),
    }, `Estado cambiado a "${estado.nombre}".`);
  }

  async function agregarSubtarea(ev: React.FormEvent) {
    ev.preventDefault();
    if (!tarea || !nuevaSub.titulo.trim()) return;
    setError(""); setMsg("");
    const { error } = await createClient().from("project_tasks").insert({
      titulo: nuevaSub.titulo.trim(), status_id: tarea.status_id, parent_id: tarea.id,
      responsable_id: nuevaSub.responsable_id || null,
      fecha_inicio: nuevaSub.fecha_inicio || null, fecha_fin: nuevaSub.fecha_fin || null,
    });
    if (error) { setError(error.message); return; }
    setNuevaSub({ titulo: "", responsable_id: "", fecha_inicio: "", fecha_fin: "" });
    setMsg("Subtarea agregada. Ábrela para ponerle descripción, documentos y comentarios.");
    cargar();
  }

  async function alternarSubtarea(sub: ProjectTask) {
    if (!gestiona) return;
    const { error } = await createClient().from("project_tasks")
      .update({ completada: !sub.completada, progreso: !sub.completada ? 100 : 0 }).eq("id", sub.id);
    if (error) { setError(error.message); return; }
    cargar();
  }

  async function comentar(ev: React.FormEvent) {
    ev.preventDefault();
    if (!nuevoComentario.trim() || !perfil) return;
    setError(""); setMsg("");
    const { error } = await createClient().from("project_comments")
      .insert({ task_id: id, autor_id: perfil.id, texto: nuevoComentario.trim() });
    if (error) { setError(error.message); return; }
    setNuevoComentario("");
    cargar();
  }

  async function subirDocumento(ev: React.FormEvent) {
    ev.preventDefault();
    if (!archivo || !perfil) { setError("Elige un documento para adjuntar."); return; }
    if (archivo.size > 50 * 1024 * 1024) { setError("El documento pasa de 50 MB, límite del plan gratuito de Supabase Storage."); return; }
    setSubiendo(true); setError(""); setMsg("");
    const supabase = createClient();
    const nombreSeguro = archivo.name.replace(/[^\w.\- ]+/g, "_");
    const ruta = `${id}/${crypto.randomUUID()}-${nombreSeguro}`;
    const subida = await supabase.storage.from(BUCKET_ADJUNTOS).upload(ruta, archivo);
    if (subida.error) { setSubiendo(false); setError(`No se pudo subir: ${subida.error.message}`); return; }
    const { error } = await supabase.from("project_attachments").insert({
      task_id: id, nombre: archivo.name, ruta, tipo: archivo.type || null,
      tamano: archivo.size, subido_por: perfil.id,
      comentario: comentarioDoc.trim() || null,
    });
    if (error) {
      await supabase.storage.from(BUCKET_ADJUNTOS).remove([ruta]);
      setSubiendo(false); setError(error.message); return;
    }
    setArchivo(null); setComentarioDoc(""); setSubiendo(false);
    setMsg("Documento adjuntado.");
    cargar();
  }

  async function descargar(adjunto: ProjectAttachment) {
    const { data, error } = await createClient().storage.from(BUCKET_ADJUNTOS)
      .createSignedUrl(adjunto.ruta, 120, { download: adjunto.nombre });
    if (error || !data) { setError(error?.message || "No se pudo generar la descarga."); return; }
    window.open(data.signedUrl, "_blank");
  }

  async function eliminarAdjunto(adjunto: ProjectAttachment) {
    if (!window.confirm(`¿Eliminar el documento "${adjunto.nombre}"?`)) return;
    const supabase = createClient();
    const borrado = await supabase.storage.from(BUCKET_ADJUNTOS).remove([adjunto.ruta]);
    if (borrado.error) { setError(borrado.error.message); return; }
    const { error } = await supabase.from("project_attachments").delete().eq("id", adjunto.id);
    if (error) { setError(error.message); return; }
    setMsg("Documento eliminado.");
    cargar();
  }

  async function guardarComentarioDoc(adjunto: ProjectAttachment, comentario: string) {
    const { error } = await createClient().from("project_attachments")
      .update({ comentario: comentario.trim() || null }).eq("id", adjunto.id);
    if (error) { setError(error.message); return; }
    setMsg("Comentario del documento guardado.");
    cargar();
  }

  async function eliminarTarea() {
    if (!tarea || !window.confirm(`¿Eliminar "${tarea.titulo}" con sus subtareas, comentarios y documentos?`)) return;
    const { error } = await createClient().from("project_tasks").delete().eq("id", tarea.id);
    if (error) { setError(error.message); return; }
    router.push(tarea.parent_id ? `/proyectos/${tarea.parent_id}` : "/proyectos");
  }

  if (!tarea) return <div>{error ? <div className="error">{error}</div> : <p>Cargando tarea…</p>}</div>;

  function seccionDocumentos() {
    return <div className="tarjeta">
      <h3 style={{ marginTop: 0 }}>Documentos adjuntos ({adjuntos.length})</h3>

      {adjuntos.length === 0 && <p className="muted">Todavía no hay documentos adjuntos.</p>}
      {adjuntos.map(adjunto => {
        // gestiona excluye a consulta: aunque hubiera subido el documento en
        // otro rol, en solo lectura no se le ofrece borrar ni comentar.
        const puedeBorrar = gestiona && (admin || adjunto.subido_por === perfil?.id);
        return <div className="documento" key={adjunto.id}>
          <div className="fila" style={{ justifyContent: "space-between" }}>
            <b>{adjunto.nombre}</b>
            <span className="muted">{formatoTamano(adjunto.tamano)}</span>
          </div>
          <p className="muted" style={{ margin: "4px 0" }}>
            Subido por {nombrePersona(adjunto.subido_por ? personas.get(adjunto.subido_por) : null)} · {formatoFechaHora(adjunto.created_at)}
          </p>
          <label>Comentario del documento</label>
          <div className="fila">
            <input defaultValue={adjunto.comentario || ""} disabled={!puedeBorrar}
              id={`comentario-doc-${adjunto.id}`} placeholder="Ej. cotización aprobada, foto de tienda…" />
            {puedeBorrar && <button type="button" className="secundario"
              onClick={() => guardarComentarioDoc(adjunto, (document.getElementById(`comentario-doc-${adjunto.id}`) as HTMLInputElement)?.value || "")}>
              Guardar comentario</button>}
          </div>
          <div className="fila" style={{ marginTop: 10 }}>
            <button type="button" className="secundario" onClick={() => descargar(adjunto)}>Descargar</button>
            {puedeBorrar && <button type="button" className="peligro" onClick={() => eliminarAdjunto(adjunto)}>Eliminar</button>}
          </div>
        </div>;
      })}
      {gestiona && <form onSubmit={subirDocumento} style={{ marginTop: 16 }}>
        <h3>Adjuntar documento</h3>
        <label>Archivo (máx. 50 MB)</label>
        <input type="file" onChange={e => setArchivo(e.target.files?.[0] || null)} required />
        <label>Comentario sobre el documento</label>
        <input value={comentarioDoc} onChange={e => setComentarioDoc(e.target.value)} placeholder="¿Qué es este documento?" />
        <button type="submit" style={{ marginTop: 12 }} disabled={subiendo}>{subiendo ? "Subiendo…" : "Adjuntar"}</button>
      </form>}
        </div>;
  }

  const pestanas: { id: Pestana; nombre: string }[] = [
    { id: "detalles", nombre: "Detalles" },
    { id: "subtareas", nombre: `Subtareas (${subtareas.length})` },
    { id: "comentarios", nombre: `Comentarios (${comentarios.length})` },
    { id: "documentos", nombre: `Documentos (${adjuntos.length})` },
    { id: "historial", nombre: "Historial" },
  ];

  return <div>
    <p><Link href={tarea.parent_id ? `/proyectos/${tarea.parent_id}` : "/proyectos"}>
      ← {tarea.parent_id ? "Volver a la tarea principal" : "Volver a Proyectos"}</Link></p>
    <div className="tarjeta" style={{ borderTop: `8px solid ${estadoActual?.color || "#1b4da1"}` }}>
      <div className="fila" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>{tarea.titulo}</h2>
        {estadoActual && <span className="etiqueta-estado" style={{ background: estadoActual.color }}>{estadoActual.nombre}</span>}
      </div>
      <p className="muted">
        {tarea.parent_id ? "Subtarea" : "Tarea"} · Responsable: {nombrePersona(tarea.responsable_id ? personas.get(tarea.responsable_id) : null)}
        {" "}· {formatoFecha(tarea.fecha_inicio)} → {formatoFecha(tarea.fecha_fin)}
        {" "}· Creada por {nombrePersona(tarea.creado_por ? personas.get(tarea.creado_por) : null)} el {formatoFechaHora(tarea.created_at)}
      </p>
      <div className="barra-progreso grande" aria-label={`Avance ${avance}%`}>
        <div style={{ width: `${avance}%`, background: estadoActual?.color || "#1b4da1" }} />
      </div>
      <p className="muted">Avance: {avance}%{subtareas.length > 0 ? " (calculado por subtareas)" : ""}</p>

      <label>Estatus</label>
      <div className="barra-estados" role="group" aria-label="Seleccionar estatus">
        {estados.map((estado, i) => <button key={estado.id} type="button"
          className={`segmento-estado${i <= indiceEstado ? " activo" : ""}`}
          style={i <= indiceEstado ? { background: estado.color, borderColor: estado.color } : { borderColor: estado.color, color: estado.color }}
          disabled={!gestiona}
          onClick={() => cambiarEstado(estado)}>{estado.nombre}</button>)}
      </div>
    </div>

    {esConsulta(perfil?.rol) && <div className="aviso">Modo consulta: solo lectura. Ves todas las tareas y puedes descargar documentos, pero no modificar nada.</div>}
    {esNormal(perfil?.rol) && <div className="aviso">Solo ves tus tareas: las que creaste, las que tienes asignadas o las vinculadas a tu trabajo.</div>}
    {error && <div className="error">{error}</div>}
    {msg && <div className="ok">{msg}</div>}

    <div className="fila pestanas" role="tablist" aria-label="Secciones de la tarea">
      {pestanas.map(p => <button key={p.id} role="tab" aria-selected={pestana === p.id}
        className={pestana === p.id ? "" : "secundario"} onClick={() => setPestana(p.id)}>{p.nombre}</button>)}
    </div>

    {pestana === "detalles" && <><form className="tarjeta" onSubmit={guardarDetalles}>
      <label>Título</label>
      <input value={form.titulo} disabled={!gestiona} onChange={e => setForm({ ...form, titulo: e.target.value })} required />
      <label>Descripción</label>
      <textarea rows={4} value={form.descripcion} disabled={!gestiona} onChange={e => setForm({ ...form, descripcion: e.target.value })} />
      <label>Detalles</label>
      <textarea rows={3} value={form.detalles} disabled={!gestiona} onChange={e => setForm({ ...form, detalles: e.target.value })} placeholder="Información adicional, acuerdos, referencias…" />
      <div className="grid grid2">
        <div><label>Responsable</label>
          <select value={form.responsable_id} disabled={!gestiona} onChange={e => setForm({ ...form, responsable_id: e.target.value })}>
            <option value="">Sin asignar</option>
            {perfiles.map(p => <option key={p.id} value={p.id}>{nombrePersona(p)}{p.tienda ? ` (${p.tienda})` : ""} · {p.rol}</option>)}
          </select></div>
        <div><label>Etiquetas (separadas por coma)</label>
          <input value={form.etiquetas} disabled={!gestiona} onChange={e => setForm({ ...form, etiquetas: e.target.value })} /></div>
        <div><label>Fecha de inicio</label>
          <input type="date" value={form.fecha_inicio} disabled={!gestiona} onChange={e => setForm({ ...form, fecha_inicio: e.target.value })} /></div>
        <div><label>Fecha final</label>
          <input type="date" value={form.fecha_fin} disabled={!gestiona} onChange={e => setForm({ ...form, fecha_fin: e.target.value })} /></div>
      </div>
      <label>Progreso: {subtareas.length > 0 ? `${avance}% (calculado por subtareas)` : `${form.progreso}%`}</label>
      <input type="range" min={0} max={100} step={5} value={subtareas.length > 0 ? avance : form.progreso}
        disabled={!gestiona || subtareas.length > 0}
        onChange={e => setForm({ ...form, progreso: Number(e.target.value) })} />
      <div className="barra-progreso grande"><div style={{ width: `${subtareas.length > 0 ? avance : form.progreso}%`, background: estadoActual?.color || "#1b4da1" }} /></div>
      <label className="fila" style={{ marginTop: 14 }}>
        <input type="checkbox" style={{ width: "auto" }} checked={form.completada} disabled={!gestiona}
          onChange={e => setForm({ ...form, completada: e.target.checked, progreso: e.target.checked ? 100 : form.progreso })} />
        Marcar como completada
      </label>
      {gestiona && <div className="fila" style={{ marginTop: 14 }}>
        <button type="submit">Guardar cambios</button>
        {puedeEliminar && <button type="button" className="peligro" onClick={eliminarTarea}>Eliminar {tarea.parent_id ? "subtarea" : "tarea"}</button>}
      </div>}
      {gestiona && !puedeEliminar && <p className="muted">{esNormal(perfil?.rol)
        ? "Puedes cambiar esta tarea, pero no eliminarla: solo el administrador o quien la creó puede eliminarla."
        : "Solo el administrador o quien creó esta tarea puede eliminarla."}</p>}
    </form>
    {seccionDocumentos()}
    </>}

    {pestana === "subtareas" && <div className="tarjeta">
      {subtareas.length === 0 && <p className="muted">Todavía no hay subtareas.</p>}
      {subtareas.map(sub => {
        const estadoSub = estados.find(e => e.id === sub.status_id);
        return <div className="fila subtarea" key={sub.id} style={{ borderLeft: `6px solid ${estadoSub?.color || "#1b4da1"}` }}>
          <input type="checkbox" style={{ width: "auto" }} checked={sub.completada} disabled={!gestiona}
            onChange={() => alternarSubtarea(sub)} aria-label={`Completar ${sub.titulo}`} />
          <div style={{ flex: 1, minWidth: 200 }}>
            <b><Link href={`/proyectos/${sub.id}`}>{sub.titulo}</Link></b>
            <div className="muted">
              {nombrePersona(sub.responsable_id ? personas.get(sub.responsable_id) : null)}
              {" "}· {formatoFecha(sub.fecha_inicio)} → {formatoFecha(sub.fecha_fin)}
              {" "}· Avance {sub.completada ? 100 : sub.progreso}%
            </div>
            <div className="barra-progreso"><div style={{ width: `${sub.completada ? 100 : sub.progreso}%`, background: estadoSub?.color || "#1b4da1" }} /></div>
          </div>
          <Link className="boton secundario" href={`/proyectos/${sub.id}`}>Abrir</Link>
        </div>;
      })}
      {gestiona && <form onSubmit={agregarSubtarea} style={{ marginTop: 16 }}>
        <h3>Agregar subtarea</h3>
        <label>Título *</label>
        <input value={nuevaSub.titulo} onChange={e => setNuevaSub({ ...nuevaSub, titulo: e.target.value })} required />
        <div className="grid grid3">
          <div><label>Responsable</label>
            <select value={nuevaSub.responsable_id} onChange={e => setNuevaSub({ ...nuevaSub, responsable_id: e.target.value })}>
              <option value="">Sin asignar</option>
              {perfiles.map(p => <option key={p.id} value={p.id}>{nombrePersona(p)}</option>)}
            </select></div>
          <div><label>Fecha de inicio</label>
            <input type="date" value={nuevaSub.fecha_inicio} onChange={e => setNuevaSub({ ...nuevaSub, fecha_inicio: e.target.value })} /></div>
          <div><label>Fecha final</label>
            <input type="date" value={nuevaSub.fecha_fin} onChange={e => setNuevaSub({ ...nuevaSub, fecha_fin: e.target.value })} /></div>
        </div>
        <button type="submit" style={{ marginTop: 14 }}>+ Agregar subtarea</button>
        <p className="muted">Al abrir la subtarea puedes ponerle descripción, etiquetas, progreso, comentarios y documentos igual que a una tarea.</p>
      </form>}
    </div>}

    {pestana === "comentarios" && <div className="tarjeta">
      {comentarios.length === 0 && <p className="muted">Todavía no hay notas ni comentarios.</p>}
      {comentarios.map(c => <div className="comentario" key={c.id}>
        <p style={{ margin: "0 0 4px" }}><b>{nombrePersona(c.autor_id ? personas.get(c.autor_id) : null)}</b>
          <span className="muted"> · {formatoFechaHora(c.created_at)}</span></p>
        <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{c.texto}</p>
      </div>)}
      {gestiona && <form onSubmit={comentar} style={{ marginTop: 16 }}>
        <label>Agregar nota o comentario</label>
        <textarea rows={3} value={nuevoComentario} onChange={e => setNuevoComentario(e.target.value)} required />
        <button type="submit" style={{ marginTop: 10 }}>Comentar</button>
      </form>}
    </div>}

    {pestana === "documentos" && seccionDocumentos()}

    {pestana === "historial" && <div className="tarjeta">
      {historial.length === 0 && <p className="muted">Sin cambios registrados todavía.</p>}
      {historial.map(h => <div className="comentario" key={h.id}>
        <p style={{ margin: 0 }}>{h.descripcion}</p>
        <p className="muted" style={{ margin: "2px 0 0" }}>
          {nombrePersona(h.autor_id ? personas.get(h.autor_id) : null)} · {formatoFechaHora(h.created_at)}
        </p>
      </div>)}
    </div>}
  </div>;
}
