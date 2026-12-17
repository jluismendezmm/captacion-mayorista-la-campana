"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";
import { usePerfil, puedeGestionarTratos, esAdmin, esNormal, esConsulta } from "@/lib/perfil";
import {
  type ProjectTask, formatoFecha, formatoFechaHora, formatoTamano,
  mapaPerfiles, nombrePersona,
} from "@/lib/proyectos";
import {
  type Deal, type DealStatus, type DealProduct, type DealMeeting,
  type DealComment, type DealAttachment, type DealHistory,
  ACTIVIDADES_SIGUIENTES, BUCKET_TRATOS, formatoDinero, totalProductos,
} from "@/lib/tratos";

const PESTANAS = ["Detalles", "Productos", "Reuniones", "Notas", "Documentos", "Historial"] as const;

export default function DetalleTrato() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { perfil } = usePerfil();
  const gestiona = puedeGestionarTratos(perfil?.rol);
  const admin = esAdmin(perfil?.rol);
  const [trato, setTrato] = useState<Deal | null>(null);
  const [estados, setEstados] = useState<DealStatus[]>([]);
  const [perfiles, setPerfiles] = useState<Profile[]>([]);
  const [proyectos, setProyectos] = useState<ProjectTask[]>([]);
  const [productos, setProductos] = useState<DealProduct[]>([]);
  const [participantes, setParticipantes] = useState<string[]>([]);
  const [reuniones, setReuniones] = useState<DealMeeting[]>([]);
  const [notas, setNotas] = useState<DealComment[]>([]);
  const [documentos, setDocumentos] = useState<DealAttachment[]>([]);
  const [historial, setHistorial] = useState<DealHistory[]>([]);
  const [pestana, setPestana] = useState<(typeof PESTANAS)[number]>("Detalles");
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [form, setForm] = useState<any>(null);
  const [producto, setProducto] = useState({ producto: "", presentacion: "", cantidad: "1", precio_estimado: "" });
  const [reunion, setReunion] = useState({ titulo: "", tipo: "Reunión", fecha_hora: "", duracion_min: "60", notas: "", participantes: [] as string[] });
  const [nota, setNota] = useState("");
  const [subiendo, setSubiendo] = useState(false);

  async function cargar() {
    const supabase = createClient();
    const [d, e, p, pr, prod, part, reu, com, doc, his] = await Promise.all([
      supabase.from("deals").select("*").eq("id", id).single(),
      supabase.from("deal_statuses").select("*").order("orden"),
      supabase.from("profiles").select("*").order("nombre"),
      supabase.from("project_tasks").select("*").is("parent_id", null).order("created_at", { ascending: false }),
      supabase.from("deal_products").select("*").eq("deal_id", id).order("created_at"),
      supabase.from("deal_participants").select("profile_id").eq("deal_id", id),
      supabase.from("deal_meetings").select("*").eq("deal_id", id).order("fecha_hora"),
      supabase.from("deal_comments").select("*").eq("deal_id", id).order("created_at"),
      supabase.from("deal_attachments").select("*").eq("deal_id", id).order("created_at", { ascending: false }),
      supabase.from("deal_history").select("*").eq("deal_id", id).order("created_at", { ascending: false }),
    ]);
    if (d.error) { setError(`No se encontró el trato. ${d.error.message}`); return; }
    const t = { ...(d.data as Deal), valor_estimado: Number((d.data as Deal).valor_estimado) };
    setTrato(t);
    setEstados((e.data || []) as DealStatus[]);
    setPerfiles((p.data || []) as Profile[]);
    setProyectos((pr.data || []) as ProjectTask[]);
    setProductos((prod.data || []).map((x: any) => ({ ...x, cantidad: Number(x.cantidad), precio_estimado: Number(x.precio_estimado) })));
    setParticipantes((part.data || []).map((x: any) => x.profile_id));
    setReuniones((reu.data || []) as DealMeeting[]);
    setNotas((com.data || []) as DealComment[]);
    setDocumentos((doc.data || []) as DealAttachment[]);
    setHistorial((his.data || []) as DealHistory[]);
    setForm({
      cliente: t.cliente, negocio: t.negocio, telefono: t.telefono || "", correo: t.correo || "",
      direccion: t.direccion || "", status_id: t.status_id, valor_estimado: String(t.valor_estimado),
      responsable_id: t.responsable_id || "", fecha_cierre: t.fecha_cierre || "",
      proyecto_id: t.proyecto_id || "", descripcion: t.descripcion || "", detalles: t.detalles || "",
      actividad_siguiente: t.actividad_siguiente || "",
      actividad_fecha: t.actividad_fecha ? t.actividad_fecha.slice(0, 16) : "",
    });
  }
  useEffect(() => { cargar(); }, [id]);

  const personas = useMemo(() => mapaPerfiles(perfiles), [perfiles]);
  const estado = estados.find(e => e.id === trato?.status_id);
  const total = totalProductos(productos);
  const proyectoVinculado = proyectos.find(p => p.id === trato?.proyecto_id);

  async function guardar(ev?: React.FormEvent) {
    ev?.preventDefault();
    if (!trato || !form) return;
    setError(""); setMsg("");
    const { error } = await createClient().from("deals").update({
      cliente: form.cliente.trim(), negocio: form.negocio.trim(),
      telefono: form.telefono.trim() || null, correo: form.correo.trim() || null,
      direccion: form.direccion.trim() || null, status_id: form.status_id,
      valor_estimado: Number(form.valor_estimado) || 0,
      responsable_id: form.responsable_id || null,
      fecha_cierre: form.fecha_cierre || null,
      proyecto_id: form.proyecto_id || null,
      descripcion: form.descripcion.trim() || null, detalles: form.detalles.trim() || null,
      actividad_siguiente: form.actividad_siguiente || null,
      actividad_fecha: form.actividad_fecha ? new Date(form.actividad_fecha).toISOString() : null,
    }).eq("id", trato.id);
    if (error) { setError(error.message); return; }
    setMsg("Trato guardado.");
    cargar();
  }

  async function cambiarEstado(statusId: string) {
    if (!trato || !gestiona) return;
    setForm({ ...form, status_id: statusId });
    const { error } = await createClient().from("deals").update({ status_id: statusId }).eq("id", trato.id);
    if (error) { setError(error.message); return; }
    setMsg(`Estado: ${estados.find(e => e.id === statusId)?.nombre}.`);
    cargar();
  }

  async function alternarParticipante(profileId: string) {
    if (!trato || !gestiona) return;
    const supabase = createClient();
    if (participantes.includes(profileId)) {
      const { error } = await supabase.from("deal_participants").delete()
        .eq("deal_id", trato.id).eq("profile_id", profileId);
      if (error) { setError(error.message); return; }
    } else {
      const { error } = await supabase.from("deal_participants")
        .insert({ deal_id: trato.id, profile_id: profileId });
      if (error) { setError(error.message); return; }
    }
    cargar();
  }

  async function agregarProducto(ev: React.FormEvent) {
    ev.preventDefault();
    if (!trato || !producto.producto.trim()) return;
    const { error } = await createClient().from("deal_products").insert({
      deal_id: trato.id, producto: producto.producto.trim(),
      presentacion: producto.presentacion.trim() || null,
      cantidad: Number(producto.cantidad) || 0,
      precio_estimado: Number(producto.precio_estimado) || 0,
    });
    if (error) { setError(error.message); return; }
    setProducto({ producto: "", presentacion: "", cantidad: "1", precio_estimado: "" });
    setMsg("Producto agregado.");
    cargar();
  }
  async function eliminarProducto(p: DealProduct) {
    const { error } = await createClient().from("deal_products").delete().eq("id", p.id);
    if (error) { setError(error.message); return; }
    cargar();
  }
  async function usarTotalComoValor() {
    if (!trato) return;
    const { error } = await createClient().from("deals")
      .update({ valor_estimado: total }).eq("id", trato.id);
    if (error) { setError(error.message); return; }
    setMsg(`Valor estimado actualizado a ${formatoDinero(total)} (total de productos).`);
    cargar();
  }

  async function agendarReunion(ev: React.FormEvent) {
    ev.preventDefault();
    if (!trato || !reunion.titulo.trim() || !reunion.fecha_hora) {
      setError("Pon título y fecha/hora a la reunión."); return;
    }
    const { error } = await createClient().from("deal_meetings").insert({
      deal_id: trato.id, titulo: reunion.titulo.trim(), tipo: reunion.tipo,
      fecha_hora: new Date(reunion.fecha_hora).toISOString(),
      duracion_min: Number(reunion.duracion_min) || 60,
      participantes: reunion.participantes, notas: reunion.notas.trim() || null,
    });
    if (error) { setError(error.message); return; }
    setReunion({ titulo: "", tipo: "Reunión", fecha_hora: "", duracion_min: "60", notas: "", participantes: [] });
    setMsg("Reunión agendada.");
    cargar();
  }
  async function eliminarReunion(r: DealMeeting) {
    if (!window.confirm(`¿Eliminar la reunión "${r.titulo}"?`)) return;
    const { error } = await createClient().from("deal_meetings").delete().eq("id", r.id);
    if (error) { setError(error.message); return; }
    cargar();
  }

  async function agregarNota(ev: React.FormEvent) {
    ev.preventDefault();
    if (!trato || !nota.trim()) return;
    const { error } = await createClient().from("deal_comments")
      .insert({ deal_id: trato.id, texto: nota.trim() });
    if (error) { setError(error.message); return; }
    setNota(""); setMsg("Nota agregada.");
    cargar();
  }

  async function subirDocumento(archivo: File, esFactura: boolean, comentario: string) {
    if (!trato) return;
    if (archivo.size > 50 * 1024 * 1024) { setError("El archivo pasa de 50 MB (límite del plan gratuito)."); return; }
    setSubiendo(true); setError("");
    const supabase = createClient();
    const limpio = archivo.name.replace(/[^\w.\- ]+/g, "_");
    const ruta = `${trato.id}/${Date.now()}-${limpio}`;
    const { error: errorSubida } = await supabase.storage.from(BUCKET_TRATOS)
      .upload(ruta, archivo, { contentType: archivo.type || undefined });
    if (errorSubida) { setSubiendo(false); setError(errorSubida.message); return; }
    const { error } = await supabase.from("deal_attachments").insert({
      deal_id: trato.id, nombre: archivo.name, ruta, tipo: archivo.type || null,
      tamano: archivo.size, comentario: comentario.trim() || null, es_factura: esFactura,
    });
    setSubiendo(false);
    if (error) {
      await supabase.storage.from(BUCKET_TRATOS).remove([ruta]).catch(() => {});
      setError(error.message); return;
    }
    setMsg(esFactura ? "Factura adjuntada." : "Documento adjuntado.");
    cargar();
  }
  async function descargarDocumento(doc: DealAttachment) {
    const { data, error } = await createClient().storage.from(BUCKET_TRATOS)
      .createSignedUrl(doc.ruta, 300, { download: doc.nombre });
    if (error || !data?.signedUrl) { setError(error?.message || "No se pudo descargar."); return; }
    window.open(data.signedUrl, "_blank");
  }
  async function eliminarDocumento(doc: DealAttachment) {
    if (!window.confirm(`¿Eliminar "${doc.nombre}"?`)) return;
    const supabase = createClient();
    const { error } = await supabase.from("deal_attachments").delete().eq("id", doc.id);
    if (error) { setError(error.message); return; }
    await supabase.storage.from(BUCKET_TRATOS).remove([doc.ruta]).catch(() => {});
    setMsg("Documento eliminado.");
    cargar();
  }
  async function guardarComentarioDoc(doc: DealAttachment, comentario: string) {
    const { error } = await createClient().from("deal_attachments")
      .update({ comentario: comentario.trim() || null }).eq("id", doc.id);
    if (error) { setError(error.message); return; }
    setMsg("Comentario del documento guardado.");
    cargar();
  }

  async function eliminarTrato() {
    if (!trato) return;
    if (!window.confirm(`¿Eliminar el trato de ${trato.cliente} (${trato.negocio})? Se borran también productos, reuniones, notas y documentos.`)) return;
    const { error } = await createClient().from("deals").delete().eq("id", trato.id);
    if (error) { setError(error.message); return; }
    router.push("/tratos");
  }

  function seccionDocumentos(soloFacturas: boolean) {
    const lista = documentos.filter(d => d.es_factura === soloFacturas);
    return <div>
      {lista.length === 0 && <p className="muted">{soloFacturas ? "Sin factura adjunta todavía." : "Sin documentos adjuntos."}</p>}
      {lista.map(doc => <DocumentoFila key={doc.id} doc={doc} gestiona={gestiona}
        puedeEliminar={gestiona && (admin || doc.subido_por === perfil?.id)}
        autor={nombrePersona(doc.subido_por ? personas.get(doc.subido_por) : null)}
        onDescargar={() => descargarDocumento(doc)}
        onEliminar={() => eliminarDocumento(doc)}
        onComentario={(c: string) => guardarComentarioDoc(doc, c)} />)}
      {gestiona && <SubirDocumento esFactura={soloFacturas} subiendo={subiendo}
        onSubir={(f: File, c: string) => subirDocumento(f, soloFacturas, c)} />}
    </div>;
  }

  if (error && !trato) return <div className="tarjeta"><div className="error">{error}</div>
    <Link href="/tratos">← Volver a Tratos</Link></div>;
  if (!trato || !form) return <div className="tarjeta">Cargando trato…</div>;

  // Eliminar trato: solo admin o su creador. El usuario normal que solo es
  // responsable o participante (y seguimiento si no lo creó) no lo elimina;
  // consulta no elimina nada.
  const puedeEliminarTrato = admin || (gestiona && trato.creado_por === perfil?.id);
  const ahora = Date.now();
  const proximas = reuniones.filter(r => new Date(r.fecha_hora).getTime() >= ahora);
  const pasadas = reuniones.filter(r => new Date(r.fecha_hora).getTime() < ahora).reverse();

  return <div>
    <p><Link href="/tratos">← Tratos</Link></p>
    <div className="tarjeta" style={{ borderTop: `8px solid ${estado?.color || "#1b4da1"}` }}>
      <div className="fila" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>{trato.cliente} · {trato.negocio}</h2>
        {estado && <span className="etiqueta-estado" style={{ background: estado.color }}>{estado.nombre}</span>}
      </div>
      <p className="muted" style={{ marginBottom: 0 }}>
        Valor estimado: <b>{formatoDinero(trato.valor_estimado)}</b>
        {trato.fecha_cierre && <> · Cierre previsto: {formatoFecha(trato.fecha_cierre)}</>}
        {trato.actividad_siguiente && <> · Siguiente: {trato.actividad_siguiente}</>}
        {proyectoVinculado && <> · Proyecto: <Link href={`/proyectos/${proyectoVinculado.id}`}>{proyectoVinculado.titulo}</Link></>}
      </p>
      <label>Estatus del trato</label>
      <div className="barra-estados" role="group" aria-label="Estatus del trato">
        {estados.map(e => <button key={e.id} type="button"
          className={`segmento-estado${e.id === trato.status_id ? " activo" : ""}`}
          style={e.id === trato.status_id
            ? { background: e.color, borderColor: e.color }
            : { borderTop: `5px solid ${e.color}`, color: "#1c2434" }}
          disabled={!gestiona} onClick={() => cambiarEstado(e.id)}>{e.nombre}</button>)}
      </div>
    </div>

    {esConsulta(perfil?.rol) && <div className="aviso">Modo consulta: solo lectura. Ves todos los tratos, pero no puedes modificarlos.</div>}
    {esNormal(perfil?.rol) && <div className="aviso">Solo ves tus tratos: los que creaste, donde eres responsable o donde participas.</div>}
    {error && <div className="error">{error}</div>}
    {msg && <div className="ok">{msg}</div>}

    <div className="fila pestanas" role="group" aria-label="Secciones del trato">
      {PESTANAS.map(p => <button key={p} className={pestana === p ? "" : "secundario"}
        onClick={() => setPestana(p)}>{p}
        {p === "Productos" && productos.length ? ` (${productos.length})` : ""}
        {p === "Reuniones" && proximas.length ? ` (${proximas.length})` : ""}
        {p === "Documentos" && documentos.length ? ` (${documentos.length})` : ""}
      </button>)}
    </div>

    {pestana === "Detalles" && <div>
      <form className="tarjeta" onSubmit={guardar}>
        <h3 style={{ marginTop: 0 }}>Detalles del trato</h3>
        <div className="grid grid2">
          <div><label>Nombre de cliente *</label>
            <input value={form.cliente} disabled={!gestiona} required
              onChange={e => setForm({ ...form, cliente: e.target.value })} /></div>
          <div><label>Nombre de negocio *</label>
            <input value={form.negocio} disabled={!gestiona} required
              onChange={e => setForm({ ...form, negocio: e.target.value })} /></div>
          <div><label>Teléfono</label>
            <input value={form.telefono} disabled={!gestiona} inputMode="tel"
              onChange={e => setForm({ ...form, telefono: e.target.value })} /></div>
          <div><label>Correo</label>
            <input type="email" value={form.correo} disabled={!gestiona}
              onChange={e => setForm({ ...form, correo: e.target.value })} /></div>
          <div><label>Dirección</label>
            <input value={form.direccion} disabled={!gestiona}
              onChange={e => setForm({ ...form, direccion: e.target.value })} /></div>
          <div><label>Valor estimado de la cotización ($)</label>
            <input type="number" min="0" step="0.01" value={form.valor_estimado} disabled={!gestiona}
              onChange={e => setForm({ ...form, valor_estimado: e.target.value })} /></div>
          <div><label>Responsable del trato</label>
            <select value={form.responsable_id} disabled={!gestiona}
              onChange={e => setForm({ ...form, responsable_id: e.target.value })}>
              <option value="">Sin asignar</option>
              {perfiles.map(p => <option key={p.id} value={p.id}>{nombrePersona(p)}{p.tienda ? ` (${p.tienda})` : ""}</option>)}
            </select></div>
          <div><label>Fecha prevista de cierre</label>
            <input type="date" value={form.fecha_cierre} disabled={!gestiona}
              onChange={e => setForm({ ...form, fecha_cierre: e.target.value })} /></div>
          <div><label>Actividad siguiente</label>
            <select value={form.actividad_siguiente} disabled={!gestiona}
              onChange={e => setForm({ ...form, actividad_siguiente: e.target.value })}>
              <option value="">Sin definir</option>
              {ACTIVIDADES_SIGUIENTES.map(a => <option key={a} value={a}>{a}</option>)}
            </select></div>
          <div><label>Fecha/hora de la actividad siguiente</label>
            <input type="datetime-local" value={form.actividad_fecha} disabled={!gestiona}
              onChange={e => setForm({ ...form, actividad_fecha: e.target.value })} /></div>
          <div><label>Vinculado a proyecto (tarea)</label>
            <select value={form.proyecto_id} disabled={!gestiona}
              onChange={e => setForm({ ...form, proyecto_id: e.target.value })}>
              <option value="">Sin vínculo</option>
              {proyectos.map(p => <option key={p.id} value={p.id}>{p.titulo}</option>)}
            </select>
            {proyectoVinculado && <p className="muted">Ver proyecto: <Link href={`/proyectos/${proyectoVinculado.id}`}>{proyectoVinculado.titulo}</Link></p>}
          </div>
        </div>
        <label>Descripción</label>
        <textarea rows={3} value={form.descripcion} disabled={!gestiona}
          onChange={e => setForm({ ...form, descripcion: e.target.value })} />
        <label>Detalles</label>
        <textarea rows={3} value={form.detalles} disabled={!gestiona}
          onChange={e => setForm({ ...form, detalles: e.target.value })} />
        {gestiona && <div className="fila" style={{ marginTop: 14 }}>
          <button type="submit">Guardar cambios</button>
          {puedeEliminarTrato && <button type="button" className="peligro" onClick={eliminarTrato}>Eliminar trato</button>}
        </div>}
        {gestiona && !puedeEliminarTrato && <p className="muted">Puedes modificar este trato, pero no eliminarlo: solo el administrador o quien lo creó puede eliminarlo.</p>}
      </form>

      <div className="tarjeta">
        <h3 style={{ marginTop: 0 }}>Participantes internos (involucrados)</h3>
        {perfiles.length === 0 && <p className="muted">Sin personas en el sistema todavía.</p>}
        <div className="grid grid2">
          {perfiles.map(p => <label key={p.id} style={{ fontWeight: 400, margin: "6px 0" }}>
            <input type="checkbox" style={{ width: "auto", marginRight: 8 }}
              checked={participantes.includes(p.id)} disabled={!gestiona}
              onChange={() => alternarParticipante(p.id)} />
            {nombrePersona(p)}{p.tienda ? ` (${p.tienda})` : ""} · {p.rol}
          </label>)}
        </div>
      </div>

      <div className="tarjeta">
        <h3 style={{ marginTop: 0 }}>Factura</h3>
        {seccionDocumentos(true)}
      </div>
      <div className="tarjeta">
        <h3 style={{ marginTop: 0 }}>Documentos adjuntos</h3>
        {seccionDocumentos(false)}
      </div>
    </div>}

    {pestana === "Productos" && <div className="tarjeta">
      <h3 style={{ marginTop: 0 }}>Productos que cotiza</h3>
      {productos.length === 0 && <p className="muted">Sin productos todavía.</p>}
      {productos.length > 0 && <div className="tabla-proyectos-contenedor" style={{ border: 0 }}>
        <table className="tabla-proyectos" style={{ minWidth: 720 }}>
          <thead><tr><th>Producto</th><th>Presentación</th><th>Cantidad</th><th>Precio estimado</th><th>Subtotal</th><th></th></tr></thead>
          <tbody>{productos.map(p => <tr key={p.id} style={{ cursor: "default" }}>
            <td><b>{p.producto}</b></td><td>{p.presentacion || "-"}</td>
            <td>{p.cantidad}</td><td>{formatoDinero(p.precio_estimado)}</td>
            <td>{formatoDinero(p.cantidad * p.precio_estimado)}</td>
            <td>{gestiona && <button className="peligro" onClick={() => eliminarProducto(p)}>Eliminar</button>}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      <p><b>Total de productos: {formatoDinero(total)}</b>
        {gestiona && productos.length > 0 && <> · <button className="secundario" onClick={usarTotalComoValor}>
          Usar como valor estimado</button></>}</p>
      {gestiona && <form onSubmit={agregarProducto}>
        <div className="grid grid2">
          <div><label>Producto *</label>
            <input value={producto.producto} required
              onChange={e => setProducto({ ...producto, producto: e.target.value })} /></div>
          <div><label>Presentación</label>
            <input value={producto.presentacion} placeholder="ej. caja 10 kg"
              onChange={e => setProducto({ ...producto, presentacion: e.target.value })} /></div>
          <div><label>Cantidad</label>
            <input type="number" min="0" step="0.01" value={producto.cantidad}
              onChange={e => setProducto({ ...producto, cantidad: e.target.value })} /></div>
          <div><label>Precio estimado ($)</label>
            <input type="number" min="0" step="0.01" value={producto.precio_estimado}
              onChange={e => setProducto({ ...producto, precio_estimado: e.target.value })} /></div>
        </div>
        <div className="fila" style={{ marginTop: 14 }}><button type="submit">+ Agregar producto</button></div>
      </form>}
    </div>}

    {pestana === "Reuniones" && <div>
      <div className="tarjeta">
        <h3 style={{ marginTop: 0 }}>Agenda · Próximas reuniones</h3>
        {proximas.length === 0 && <p className="muted">Sin reuniones próximas.</p>}
        {proximas.map(r => <ReunionFila key={r.id} r={r} personas={personas}
          puedeEliminar={gestiona && (admin || r.creado_por === perfil?.id)}
          onEliminar={() => eliminarReunion(r)} />)}
        {pasadas.length > 0 && <><h4>Pasadas</h4>
          {pasadas.map(r => <ReunionFila key={r.id} r={r} personas={personas}
            puedeEliminar={gestiona && (admin || r.creado_por === perfil?.id)}
            onEliminar={() => eliminarReunion(r)} />)}</>}
      </div>
      {gestiona && <form className="tarjeta" onSubmit={agendarReunion}>
        <h3 style={{ marginTop: 0 }}>Planificar reunión</h3>
        <div className="grid grid2">
          <div><label>Título *</label>
            <input value={reunion.titulo} required
              onChange={e => setReunion({ ...reunion, titulo: e.target.value })} /></div>
          <div><label>Tipo</label>
            <select value={reunion.tipo} onChange={e => setReunion({ ...reunion, tipo: e.target.value })}>
              {ACTIVIDADES_SIGUIENTES.map(a => <option key={a} value={a}>{a}</option>)}
            </select></div>
          <div><label>Fecha y hora *</label>
            <input type="datetime-local" value={reunion.fecha_hora} required
              onChange={e => setReunion({ ...reunion, fecha_hora: e.target.value })} /></div>
          <div><label>Duración (minutos)</label>
            <input type="number" min="5" step="5" value={reunion.duracion_min}
              onChange={e => setReunion({ ...reunion, duracion_min: e.target.value })} /></div>
        </div>
        <label>Participantes internos</label>
        <div className="grid grid2">
          {perfiles.map(p => <label key={p.id} style={{ fontWeight: 400, margin: "6px 0" }}>
            <input type="checkbox" style={{ width: "auto", marginRight: 8 }}
              checked={reunion.participantes.includes(p.id)}
              onChange={() => setReunion({
                ...reunion,
                participantes: reunion.participantes.includes(p.id)
                  ? reunion.participantes.filter(x => x !== p.id)
                  : [...reunion.participantes, p.id],
              })} />
            {nombrePersona(p)}
          </label>)}
        </div>
        <label>Notas</label>
        <textarea rows={3} value={reunion.notas}
          onChange={e => setReunion({ ...reunion, notas: e.target.value })} />
        <div className="fila" style={{ marginTop: 14 }}><button type="submit">+ Agendar reunión</button></div>
      </form>}
    </div>}

    {pestana === "Notas" && <div className="tarjeta">
      <h3 style={{ marginTop: 0 }}>Notas</h3>
      {notas.length === 0 && <p className="muted">Sin notas todavía.</p>}
      {notas.map(n => <div className="comentario" key={n.id}>
        <p style={{ margin: "0 0 4px" }}>{n.texto}</p>
        <p className="muted" style={{ margin: 0 }}>
          {nombrePersona(n.autor_id ? personas.get(n.autor_id) : null)} · {formatoFechaHora(n.created_at)}</p>
      </div>)}
      {gestiona && <form onSubmit={agregarNota}>
        <label>Agregar nota</label>
        <textarea rows={3} value={nota} onChange={e => setNota(e.target.value)} required />
        <div className="fila" style={{ marginTop: 12 }}><button type="submit">+ Agregar nota</button></div>
      </form>}
    </div>}

    {pestana === "Documentos" && <div>
      <div className="tarjeta"><h3 style={{ marginTop: 0 }}>Factura</h3>{seccionDocumentos(true)}</div>
      <div className="tarjeta"><h3 style={{ marginTop: 0 }}>Documentos adjuntos</h3>{seccionDocumentos(false)}</div>
    </div>}

    {pestana === "Historial" && <div className="tarjeta">
      <h3 style={{ marginTop: 0 }}>Historial de cambios</h3>
      {historial.length === 0 && <p className="muted">Sin cambios registrados.</p>}
      {historial.map(h => <div className="comentario" key={h.id}>
        <p style={{ margin: "0 0 4px" }}>{h.descripcion}</p>
        <p className="muted" style={{ margin: 0 }}>
          {nombrePersona(h.autor_id ? personas.get(h.autor_id) : null)} · {formatoFechaHora(h.created_at)}</p>
      </div>)}
    </div>}
  </div>;
}

function ReunionFila({ r, personas, puedeEliminar, onEliminar }: any) {
  return <div className="comentario">
    <div className="fila" style={{ justifyContent: "space-between" }}>
      <b>{r.titulo}</b>
      <span className="etiqueta">{r.tipo}</span>
    </div>
    <p className="muted" style={{ margin: "4px 0" }}>
      {formatoFechaHora(r.fecha_hora)} · {r.duracion_min} min
      {r.participantes?.length > 0 && <> · Participantes: {r.participantes
        .map((id: string) => nombrePersona(personas.get(id))).join(", ")}</>}
    </p>
    {r.notas && <p style={{ margin: "4px 0" }}>{r.notas}</p>}
    {puedeEliminar && <button className="peligro" onClick={onEliminar}>Eliminar reunión</button>}
  </div>;
}

function DocumentoFila({ doc, gestiona, puedeEliminar, autor, onDescargar, onEliminar, onComentario }: any) {
  const [comentario, setComentario] = useState(doc.comentario || "");
  useEffect(() => { setComentario(doc.comentario || ""); }, [doc.comentario]);
  return <div className="documento">
    <div className="fila" style={{ justifyContent: "space-between" }}>
      <b>{doc.es_factura ? "🧾 " : ""}{doc.nombre}</b>
      <span className="muted">{formatoTamano(doc.tamano)}</span>
    </div>
    <p className="muted" style={{ margin: "4px 0" }}>
      Subido por {autor} · {formatoFechaHora(doc.created_at)}</p>
    <div className="fila">
      <input value={comentario} disabled={!gestiona} placeholder="Comentario del documento"
        onChange={e => setComentario(e.target.value)} aria-label={`Comentario de ${doc.nombre}`} />
      {gestiona && comentario !== (doc.comentario || "") &&
        <button className="secundario" onClick={() => onComentario(comentario)}>Guardar comentario</button>}
      <button className="secundario" onClick={onDescargar}>Descargar</button>
      {puedeEliminar && <button className="peligro" onClick={onEliminar}>Eliminar</button>}
    </div>
  </div>;
}

function SubirDocumento({ esFactura, subiendo, onSubir }: any) {
  const [archivo, setArchivo] = useState<File | null>(null);
  const [comentario, setComentario] = useState("");
  return <form style={{ marginTop: 14 }} onSubmit={e => {
    e.preventDefault();
    if (archivo) { onSubir(archivo, comentario); setArchivo(null); setComentario(""); e.currentTarget.reset(); }
  }}>
    <label>{esFactura ? "Adjuntar factura" : "Adjuntar documento"}</label>
    <input type="file" onChange={e => setArchivo(e.target.files?.[0] || null)} />
    <label>Comentario (opcional)</label>
    <input value={comentario} onChange={e => setComentario(e.target.value)} />
    <div className="fila" style={{ marginTop: 12 }}>
      <button type="submit" disabled={!archivo || subiendo}>
        {subiendo ? "Subiendo…" : esFactura ? "+ Adjuntar factura" : "+ Adjuntar documento"}</button>
    </div>
  </form>;
}
