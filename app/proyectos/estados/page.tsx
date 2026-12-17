"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { usePerfil, esAdmin } from "@/lib/perfil";
import type { ProjectStatus } from "@/lib/proyectos";

export default function EstadosProyecto() {
  const { perfil, cargando } = usePerfil();
  const admin = esAdmin(perfil?.rol);
  const [estados, setEstados] = useState<ProjectStatus[]>([]);
  const [conteos, setConteos] = useState<Record<string, number>>({});
  const [nuevo, setNuevo] = useState({ nombre: "", color: "#1b4da1", es_final: false });
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  async function cargar() {
    const supabase = createClient();
    const [e, t] = await Promise.all([
      supabase.from("project_statuses").select("*").order("orden"),
      supabase.from("project_tasks").select("status_id"),
    ]);
    if (e.error) { setError(e.error.message); return; }
    setEstados(e.data as ProjectStatus[]);
    const c: Record<string, number> = {};
    (t.data || []).forEach((row: { status_id: string }) => { c[row.status_id] = (c[row.status_id] || 0) + 1; });
    setConteos(c);
  }
  useEffect(() => { cargar(); }, []);

  async function crear(ev: React.FormEvent) {
    ev.preventDefault();
    if (!nuevo.nombre.trim()) return;
    const orden = estados.length ? Math.max(...estados.map(e => e.orden)) + 1 : 1;
    const { error } = await createClient().from("project_statuses")
      .insert({ nombre: nuevo.nombre.trim(), color: nuevo.color, es_final: nuevo.es_final, orden });
    if (error) { setError(error.message); return; }
    setNuevo({ nombre: "", color: "#1b4da1", es_final: false });
    setMsg("Estado creado. Ya aparece como columna en el Kanban.");
    cargar();
  }

  async function guardar(estado: ProjectStatus) {
    const { error } = await createClient().from("project_statuses")
      .update({ nombre: estado.nombre.trim(), color: estado.color, es_final: estado.es_final })
      .eq("id", estado.id);
    if (error) { setError(error.message); return; }
    setMsg(`Estado "${estado.nombre}" guardado. Su color se aplica a la línea superior de las fichas.`);
    cargar();
  }

  async function mover(estado: ProjectStatus, direccion: -1 | 1) {
    const i = estados.findIndex(e => e.id === estado.id);
    const vecino = estados[i + direccion];
    if (!vecino) return;
    const supabase = createClient();
    await supabase.from("project_statuses").update({ orden: vecino.orden }).eq("id", estado.id);
    await supabase.from("project_statuses").update({ orden: estado.orden }).eq("id", vecino.id);
    cargar();
  }

  async function eliminar(estado: ProjectStatus) {
    const total = conteos[estado.id] || 0;
    if (total > 0) {
      const destinoId = (document.getElementById(`reasignar-${estado.id}`) as HTMLSelectElement)?.value;
      if (!destinoId) {
        setError(`"${estado.nombre}" tiene ${total} tarea(s). Elige a qué estado reasignarlas antes de eliminarlo.`);
        return;
      }
      if (!window.confirm(`Se moverán ${total} tarea(s) al estado elegido y se eliminará "${estado.nombre}". ¿Continuar?`)) return;
      const { error: errorMover } = await createClient().from("project_tasks")
        .update({ status_id: destinoId }).eq("status_id", estado.id);
      if (errorMover) { setError(errorMover.message); return; }
    } else if (!window.confirm(`¿Eliminar el estado "${estado.nombre}"?`)) return;
    const { error } = await createClient().from("project_statuses").delete().eq("id", estado.id);
    if (error) { setError(error.message); return; }
    setMsg(`Estado "${estado.nombre}" eliminado.`);
    cargar();
  }

  if (cargando) return <div className="tarjeta">Cargando…</div>;
  if (!admin) return <div className="tarjeta">
    <h2>Estados de proyectos</h2>
    <p>Solo el administrador puede personalizar los estados y sus colores.</p>
    <p><Link href="/proyectos">← Volver a Proyectos</Link></p>
  </div>;

  return <div>
    <p><Link href="/proyectos">← Volver a Proyectos</Link></p>
    <h2>Estados y colores</h2>
    <p className="muted">Cada estado es una columna del Kanban. Su color se usa en el encabezado de la columna y en la línea superior de cada ficha de tarea. El orden aquí es el orden de las columnas y de la barra de estatus en el detalle.</p>
    {error && <div className="error">{error}</div>}
    {msg && <div className="ok">{msg}</div>}

    {estados.map((estado, i) => <div className="tarjeta" key={estado.id} style={{ borderTop: `8px solid ${estado.color}` }}>
      <div className="grid grid3">
        <div><label>Nombre</label>
          <input value={estado.nombre}
            onChange={e => setEstados(prev => prev.map(x => x.id === estado.id ? { ...x, nombre: e.target.value } : x))} /></div>
        <div><label>Color de la línea superior</label>
          <div className="fila">
            <input type="color" style={{ width: 64, padding: 4 }} value={estado.color}
              onChange={e => setEstados(prev => prev.map(x => x.id === estado.id ? { ...x, color: e.target.value } : x))} />
            <span className="muted">{estado.color}</span>
          </div></div>
        <div><label>Tareas en este estado</label>
          <p style={{ margin: "12px 0" }}><b>{conteos[estado.id] || 0}</b></p></div>
      </div>
      <label className="fila" style={{ marginTop: 10 }}>
        <input type="checkbox" style={{ width: "auto" }} checked={estado.es_final}
          onChange={e => setEstados(prev => prev.map(x => x.id === estado.id ? { ...x, es_final: e.target.checked } : x))} />
        Es estado final (al mover una tarea aquí se marca completada al 100%)
      </label>
      {(conteos[estado.id] || 0) > 0 && <div>
        <label>Si se elimina, reasignar sus tareas a</label>
        <select id={`reasignar-${estado.id}`} defaultValue="">
          <option value="">Elige un estado…</option>
          {estados.filter(e => e.id !== estado.id).map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
        </select>
      </div>}
      <div className="fila" style={{ marginTop: 12 }}>
        <button onClick={() => guardar(estado)}>Guardar</button>
        <button className="secundario" disabled={i === 0} onClick={() => mover(estado, -1)}>↑ Subir</button>
        <button className="secundario" disabled={i === estados.length - 1} onClick={() => mover(estado, 1)}>↓ Bajar</button>
        <button className="peligro" onClick={() => eliminar(estado)}>Eliminar estado</button>
      </div>
    </div>)}

    <form className="tarjeta" onSubmit={crear}>
      <h3 style={{ marginTop: 0 }}>Nuevo estado</h3>
      <div className="grid grid2">
        <div><label>Nombre *</label>
          <input value={nuevo.nombre} onChange={e => setNuevo({ ...nuevo, nombre: e.target.value })} required placeholder="Ej. En espera de proveedor" /></div>
        <div><label>Color</label>
          <div className="fila">
            <input type="color" style={{ width: 64, padding: 4 }} value={nuevo.color}
              onChange={e => setNuevo({ ...nuevo, color: e.target.value })} />
            <span className="muted">{nuevo.color}</span>
          </div></div>
      </div>
      <label className="fila" style={{ marginTop: 10 }}>
        <input type="checkbox" style={{ width: "auto" }} checked={nuevo.es_final}
          onChange={e => setNuevo({ ...nuevo, es_final: e.target.checked })} />
        Es estado final
      </label>
      <button type="submit" style={{ marginTop: 12 }}>+ Crear estado</button>
    </form>
  </div>;
}
