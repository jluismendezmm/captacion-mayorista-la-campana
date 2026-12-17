"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";
import { formatoFechaHora, mapaPerfiles, nombrePersona } from "@/lib/proyectos";
import { usePerfil, esNormal, esConsulta } from "@/lib/perfil";

interface Actividad {
  id: string; tipo: "proyecto" | "lead" | "trato";
  entidad_id: string; entidad_nombre: string; descripcion: string;
  campo: string; autor_id: string | null; autor_nombre: string | null;
  created_at: string;
}

const ETIQUETA: Record<string, { texto: string; color: string }> = {
  proyecto: { texto: "Proyecto", color: "#1b4da1" },
  lead: { texto: "Lead", color: "#ea580c" },
  trato: { texto: "Trato", color: "#16a34a" },
};
function enlace(a: Actividad) {
  if (a.tipo === "proyecto") return `/proyectos/${a.entidad_id}`;
  if (a.tipo === "trato") return `/tratos/${a.entidad_id}`;
  return `/lead/${a.entidad_id}`;
}

export default function ActividadPage() {
  const { perfil } = usePerfil();
  const normal = esNormal(perfil?.rol);
  const [filas, setFilas] = useState<Actividad[]>([]);
  const [perfiles, setPerfiles] = useState<Profile[]>([]);
  const [tipo, setTipo] = useState("");
  const [usuario, setUsuario] = useState("");
  const [periodo, setPeriodo] = useState("todo");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(true);

  async function cargar() {
    setCargando(true); setError("");
    const supabase = createClient();
    let q = supabase.from("activity_feed").select("*")
      .order("created_at", { ascending: false }).limit(300);
    if (tipo) q = q.eq("tipo", tipo);
    if (usuario) q = q.eq("autor_id", usuario);
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    if (periodo === "hoy") q = q.gte("created_at", hoy.toISOString());
    if (periodo === "7") q = q.gte("created_at", new Date(hoy.getTime() - 6 * 86400000).toISOString());
    if (periodo === "30") q = q.gte("created_at", new Date(hoy.getTime() - 29 * 86400000).toISOString());
    if (periodo === "rango") {
      if (desde) q = q.gte("created_at", new Date(desde + "T00:00:00").toISOString());
      if (hasta) q = q.lte("created_at", new Date(hasta + "T23:59:59").toISOString());
    }
    const [a, p] = await Promise.all([q, supabase.from("profiles").select("*").order("nombre")]);
    setCargando(false);
    if (a.error) {
      setError(`No se pudo cargar la actividad. ¿Ya corriste migracion-usuarios-actividad-tratos.sql en Supabase? ${a.error.message}`);
      return;
    }
    setFilas((a.data || []) as Actividad[]);
    setPerfiles((p.data || []) as Profile[]);
  }
  useEffect(() => { cargar(); }, [tipo, usuario, periodo, desde, hasta]);

  const personas = useMemo(() => mapaPerfiles(perfiles), [perfiles]);
  const visibles = useMemo(() => !busqueda ? filas : filas.filter(a =>
    `${a.entidad_nombre} ${a.descripcion} ${a.autor_nombre || ""}`.toLowerCase()
      .includes(busqueda.toLowerCase())), [filas, busqueda]);

  return <div>
    <h2>Actividad</h2>
    <p className="muted">Muro de cambios de proyectos, leads y tratos, con autor y marca de tiempo.</p>
    {normal && <div className="aviso">Solo ves la actividad de tus leads, tus tratos y tus tareas.</div>}
    {esConsulta(perfil?.rol) && <div className="aviso">Modo consulta: solo lectura. Ves la actividad de todo el equipo.</div>}
    {error && <div className="error">{error}</div>}

    <div className="tarjeta"><div className="grid grid3">
      <div><label>Tipo de actividad</label>
        <select value={tipo} onChange={e => setTipo(e.target.value)}>
          <option value="">Todos</option>
          <option value="proyecto">Proyecto</option>
          <option value="lead">Lead</option>
          <option value="trato">Trato</option>
        </select></div>
      <div><label>Usuario</label>
        <select value={usuario} onChange={e => setUsuario(e.target.value)}>
          <option value="">Todos</option>
          {perfiles.map(p => <option key={p.id} value={p.id}>{nombrePersona(p)}</option>)}
        </select></div>
      <div><label>Fecha</label>
        <select value={periodo} onChange={e => setPeriodo(e.target.value)}>
          <option value="todo">Todo</option>
          <option value="hoy">Hoy</option>
          <option value="7">Últimos 7 días</option>
          <option value="30">Últimos 30 días</option>
          <option value="rango">Rango de fechas</option>
        </select></div>
      {periodo === "rango" && <>
        <div><label>Desde</label><input type="date" value={desde} onChange={e => setDesde(e.target.value)} /></div>
        <div><label>Hasta</label><input type="date" value={hasta} onChange={e => setHasta(e.target.value)} /></div>
      </>}
      <div><label>Buscar</label>
        <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Entidad, cambio, autor" /></div>
    </div></div>

    <div className="tarjeta">
      {cargando && <p className="muted">Cargando actividad…</p>}
      {!cargando && visibles.length === 0 && <p className="muted">{filas.length === 0
        ? (normal ? "Todavía no hay actividad en tus leads, tratos o tareas." : "Todavía no hay actividad registrada.")
        : "Sin actividad con esos filtros."}</p>}
      {visibles.map(a => <div className="comentario" key={a.id}>
        <div className="fila" style={{ justifyContent: "space-between" }}>
          <span>
            <span className="etiqueta-estado" style={{ background: ETIQUETA[a.tipo]?.color || "#1b4da1", marginRight: 8 }}>
              {ETIQUETA[a.tipo]?.texto || a.tipo}</span>
            <b><Link href={enlace(a)}>{a.entidad_nombre}</Link></b>
          </span>
          <span className="muted">{formatoFechaHora(a.created_at)}</span>
        </div>
        <p style={{ margin: "6px 0 2px" }}>{a.descripcion}</p>
        <p className="muted" style={{ margin: 0 }}>
          {a.autor_nombre || (a.autor_id ? nombrePersona(personas.get(a.autor_id)) : "Sistema")}
        </p>
      </div>)}
      {visibles.length >= 300 && <p className="muted">Mostrando los 300 cambios más recientes; usa los filtros para acotar.</p>}
    </div>
  </div>;
}
