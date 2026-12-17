"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";
import { usePerfil, puedeGestionarTratos, esNormal, esConsulta } from "@/lib/perfil";
import { formatoFecha, formatoFechaHora, mapaPerfiles, nombrePersona } from "@/lib/proyectos";
import { type Deal, type DealStatus, ACTIVIDADES_SIGUIENTES, formatoDinero } from "@/lib/tratos";

export default function Tratos() {
  const router = useRouter();
  const { perfil } = usePerfil();
  // Sin botón de crear mientras carga el perfil (consulta no debe verlo ni un instante).
  const gestiona = puedeGestionarTratos(perfil?.rol);
  const normal = esNormal(perfil?.rol);
  const mueve = puedeGestionarTratos(perfil?.rol);
  const [estados, setEstados] = useState<DealStatus[]>([]);
  const [tratos, setTratos] = useState<Deal[]>([]);
  const [perfiles, setPerfiles] = useState<Profile[]>([]);
  const [vista, setVista] = useState<"kanban" | "lista">("kanban");
  const [busqueda, setBusqueda] = useState("");
  const [fResponsable, setFResponsable] = useState("");
  const [fEstado, setFEstado] = useState("");
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [orden, setOrden] = useState<{ clave: string; dir: 1 | -1 }>({ clave: "actualizado", dir: -1 });
  const [arrastrando, setArrastrando] = useState<string | null>(null);
  const [columnaDestino, setColumnaDestino] = useState<string | null>(null);
  const [mostrarNuevo, setMostrarNuevo] = useState(false);
  const [nuevo, setNuevo] = useState({
    cliente: "", negocio: "", telefono: "", correo: "", status_id: "",
    valor_estimado: "", responsable_id: "", fecha_cierre: "", actividad_siguiente: "",
  });

  async function cargar() {
    const supabase = createClient();
    const [e, d, p] = await Promise.all([
      supabase.from("deal_statuses").select("*").order("orden"),
      supabase.from("deals").select("*").order("orden").order("created_at", { ascending: false }),
      supabase.from("profiles").select("*").order("nombre"),
    ]);
    if (e.error) { setError(`No se pudieron cargar los estados. ¿Ya corriste migracion-usuarios-actividad-tratos.sql en Supabase? ${e.error.message}`); return; }
    if (d.error) { setError(d.error.message); return; }
    setEstados(e.data as DealStatus[]);
    setTratos((d.data as Deal[]).map(t => ({ ...t, valor_estimado: Number(t.valor_estimado) })));
    setPerfiles((p.data || []) as Profile[]);
    setNuevo(prev => ({ ...prev, status_id: prev.status_id || (e.data as DealStatus[])[0]?.id || "" }));
  }
  useEffect(() => { cargar(); }, []);

  const personas = useMemo(() => mapaPerfiles(perfiles), [perfiles]);
  const visibles = useMemo(() => tratos.filter(t =>
    (!busqueda || `${t.cliente} ${t.negocio} ${t.telefono || ""} ${t.correo || ""}`.toLowerCase().includes(busqueda.toLowerCase())) &&
    (!fResponsable || t.responsable_id === fResponsable) &&
    (!fEstado || t.status_id === fEstado)),
    [tratos, busqueda, fResponsable, fEstado]);

  const visiblesOrdenados = useMemo(() => {
    const arr = [...visibles]; const dir = orden.dir;
    const val = (t: Deal): any => {
      switch (orden.clave) {
        case "cliente": return t.cliente.toLowerCase();
        case "negocio": return t.negocio.toLowerCase();
        case "estado": return estados.find(e => e.id === t.status_id)?.orden ?? 999;
        case "responsable": return nombrePersona(t.responsable_id ? personas.get(t.responsable_id) : null).toLowerCase();
        case "valor": return t.valor_estimado;
        case "cierre": return t.fecha_cierre || "9999";
        case "actividad": return t.actividad_siguiente || "";
        default: return t.updated_at;
      }
    };
    arr.sort((a, b) => { const va = val(a), vb = val(b); return (va < vb ? -1 : va > vb ? 1 : 0) * dir; });
    return arr;
  }, [visibles, orden, estados, personas]);
  function ordenarPor(clave: string) { setOrden(prev => ({ clave, dir: prev.clave === clave ? (prev.dir === 1 ? -1 : 1) : 1 })); }
  function flecha(clave: string) { return orden.clave === clave ? (orden.dir === 1 ? " ↑" : " ↓") : ""; }

  async function mover(trato: Deal, statusId: string) {
    if (!mueve || trato.status_id === statusId) return;
    const anterior = trato.status_id;
    const destino = estados.find(e => e.id === statusId);
    setError(""); setMsg("");
    setTratos(prev => prev.map(t => t.id === trato.id ? { ...t, status_id: statusId } : t));
    const { error } = await createClient().from("deals").update({ status_id: statusId }).eq("id", trato.id);
    if (error) {
      setTratos(prev => prev.map(t => t.id === trato.id ? { ...t, status_id: anterior } : t));
      setError(`No se pudo mover el trato de ${trato.cliente}: ${error.message}`); return;
    }
    setMsg(`Trato de ${trato.cliente} se movió a "${destino?.nombre}".`);
  }

  async function crearTrato(ev: React.FormEvent) {
    ev.preventDefault();
    if (!nuevo.cliente.trim() || !nuevo.negocio.trim() || !nuevo.status_id) {
      setError("Pon cliente, negocio y estado al trato."); return;
    }
    setError(""); setMsg("");
    const { data, error } = await createClient().from("deals").insert({
      cliente: nuevo.cliente.trim(), negocio: nuevo.negocio.trim(),
      telefono: nuevo.telefono.trim() || null, correo: nuevo.correo.trim() || null,
      status_id: nuevo.status_id,
      valor_estimado: Number(nuevo.valor_estimado) || 0,
      responsable_id: nuevo.responsable_id || null,
      fecha_cierre: nuevo.fecha_cierre || null,
      actividad_siguiente: nuevo.actividad_siguiente || null,
    }).select("id").single();
    if (error) { setError(error.message); return; }
    setMsg("Trato creado.");
    if (data?.id) router.push(`/tratos/${data.id}`);
    else cargar();
  }

  function tarjeta(t: Deal) {
    const estado = estados.find(e => e.id === t.status_id);
    return <article className={`tarjeta-tarea${arrastrando === t.id ? " arrastrando" : ""}`} key={t.id}
      style={{ borderTop: `6px solid ${estado?.color || "#1b4da1"}` }}
      draggable={mueve}
      onDragStart={mueve ? e => { setArrastrando(t.id); e.dataTransfer.setData("text/plain", t.id); e.dataTransfer.effectAllowed = "move"; } : undefined}
      onDragEnd={() => { setArrastrando(null); setColumnaDestino(null); }}>
      <b><Link href={`/tratos/${t.id}`}>{t.cliente}</Link></b>
      <p className="tarjeta-lead-datos">{t.negocio}
        {t.telefono && <><br />{t.telefono}</>}</p>
      <p className="muted" style={{ margin: "6px 0" }}>
        Valor estimado: <b>{formatoDinero(t.valor_estimado)}</b><br />
        Responsable: {nombrePersona(t.responsable_id ? personas.get(t.responsable_id) : null)}
        {t.fecha_cierre && <><br />Cierre previsto: {formatoFecha(t.fecha_cierre)}</>}
        {t.actividad_siguiente && <><br />Siguiente: {t.actividad_siguiente}
          {t.actividad_fecha ? ` · ${formatoFechaHora(t.actividad_fecha)}` : ""}</>}
      </p>
      {mueve && <div className="mover-lead">
        <label htmlFor={`mover-trato-${t.id}`}>Mover a</label>
        <select id={`mover-trato-${t.id}`} value={t.status_id} onChange={e => mover(t, e.target.value)}>
          {estados.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
        </select>
      </div>}
    </article>;
  }

  const totalVisible = visibles.reduce((acc, t) => acc + t.valor_estimado, 0);

  return <div>
    <div className="fila" style={{ justifyContent: "space-between" }}>
      <h2>Tratos</h2>
      {gestiona && <button className="boton-agregar en-pagina" onClick={() => setMostrarNuevo(!mostrarNuevo)}>+ Nuevo trato</button>}
    </div>
    {esConsulta(perfil?.rol) && <div className="aviso">Modo consulta: solo lectura. Ves todos los tratos y puedes descargar documentos, pero no modificarlos.</div>}
    {normal && <div className="aviso">Solo ves tus tratos: los que creaste, donde eres responsable o donde participas. Puedes modificarlos, pero eliminar un trato solo puede hacerlo el administrador o quien lo creó.</div>}
    {error && <div className="error">{error}</div>}
    {msg && <div className="ok">{msg}</div>}

    {mostrarNuevo && gestiona && <form className="tarjeta" onSubmit={crearTrato}>
      <h3 style={{ marginTop: 0 }}>Nuevo trato</h3>
      <div className="grid grid2">
        <div><label>Nombre de cliente *</label>
          <input value={nuevo.cliente} onChange={e => setNuevo({ ...nuevo, cliente: e.target.value })} required /></div>
        <div><label>Nombre de negocio *</label>
          <input value={nuevo.negocio} onChange={e => setNuevo({ ...nuevo, negocio: e.target.value })} required /></div>
        <div><label>Teléfono</label>
          <input value={nuevo.telefono} onChange={e => setNuevo({ ...nuevo, telefono: e.target.value })} inputMode="tel" /></div>
        <div><label>Correo</label>
          <input type="email" value={nuevo.correo} onChange={e => setNuevo({ ...nuevo, correo: e.target.value })} /></div>
        <div><label>Estado</label>
          <select value={nuevo.status_id} onChange={e => setNuevo({ ...nuevo, status_id: e.target.value })}>
            {estados.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
          </select></div>
        <div><label>Valor estimado de la cotización ($)</label>
          <input type="number" min="0" step="0.01" value={nuevo.valor_estimado}
            onChange={e => setNuevo({ ...nuevo, valor_estimado: e.target.value })} /></div>
        <div><label>Responsable</label>
          <select value={nuevo.responsable_id} onChange={e => setNuevo({ ...nuevo, responsable_id: e.target.value })}>
            <option value="">Sin asignar</option>
            {perfiles.map(p => <option key={p.id} value={p.id}>{nombrePersona(p)}{p.tienda ? ` (${p.tienda})` : ""}</option>)}
          </select></div>
        <div><label>Fecha prevista de cierre</label>
          <input type="date" value={nuevo.fecha_cierre} onChange={e => setNuevo({ ...nuevo, fecha_cierre: e.target.value })} /></div>
        <div><label>Actividad siguiente</label>
          <select value={nuevo.actividad_siguiente} onChange={e => setNuevo({ ...nuevo, actividad_siguiente: e.target.value })}>
            <option value="">Sin definir</option>
            {ACTIVIDADES_SIGUIENTES.map(a => <option key={a} value={a}>{a}</option>)}
          </select></div>
      </div>
      <div className="fila" style={{ marginTop: 14 }}>
        <button type="submit">Crear trato</button>
        <button type="button" className="secundario" onClick={() => setMostrarNuevo(false)}>Cancelar</button>
      </div>
    </form>}

    <div className="tarjeta"><div className="grid grid3">
      <div><label>Buscar</label><input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Cliente, negocio, teléfono" /></div>
      <div><label>Responsable</label>
        <select value={fResponsable} onChange={e => setFResponsable(e.target.value)}>
          <option value="">Todos</option>
          {perfiles.map(p => <option key={p.id} value={p.id}>{nombrePersona(p)}</option>)}
        </select></div>
      <div><label>Estado</label>
        <select value={fEstado} onChange={e => setFEstado(e.target.value)}>
          <option value="">Todos</option>
          {estados.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
        </select></div>
    </div>
    <div className="fila" style={{ justifyContent: "space-between" }}>
      <p className="muted">{visibles.length} trato(s) · Valor estimado total: <b>{formatoDinero(totalVisible)}</b>
        {mueve ? " · Arrastra una ficha a otra columna o usa “Mover a”." : ""}</p>
      <div className="fila alternancia-vista" role="group" aria-label="Vista de tratos">
        <button className={vista === "kanban" ? "" : "secundario"} onClick={() => setVista("kanban")}>Kanban</button>
        <button className={vista === "lista" ? "" : "secundario"} onClick={() => setVista("lista")}>Lista</button>
      </div>
    </div></div>

    {vista === "kanban"
      ? <div className="kanban">
          {estados.filter(e => !fEstado || e.id === fEstado).map(estado => {
            const deLaColumna = visibles.filter(t => t.status_id === estado.id);
            return <section className={`kanban-columna${columnaDestino === estado.id ? " destino" : ""}`} key={estado.id}
              onDragOver={mueve ? e => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setColumnaDestino(estado.id); } : undefined}
              onDragLeave={mueve ? () => setColumnaDestino(prev => prev === estado.id ? null : prev) : undefined}
              onDrop={mueve ? e => {
                e.preventDefault();
                const id = e.dataTransfer.getData("text/plain") || arrastrando;
                const trato = tratos.find(t => t.id === id);
                setArrastrando(null); setColumnaDestino(null);
                if (trato) mover(trato, estado.id);
              } : undefined}>
              <h3 className="kanban-encabezado">
                <span><span className="punto-estado" style={{ background: estado.color }} />{estado.nombre}</span>
                <span className="kanban-conteo" style={{ background: estado.color }}>{deLaColumna.length}</span>
              </h3>
              <p className="muted" style={{ margin: "0 2px 8px" }}>
                {formatoDinero(deLaColumna.reduce((acc, t) => acc + t.valor_estimado, 0))}</p>
              <div className="kanban-tarjetas">
                {deLaColumna.map(t => tarjeta(t))}
                {deLaColumna.length === 0 && <p className="muted kanban-vacia">Sin tratos en este estado.</p>}
              </div>
            </section>;
          })}
        </div>
      : <div className="tabla-proyectos-contenedor"><table className="tabla-proyectos" style={{ minWidth: 1080 }}>
          <thead><tr>
            <th><button onClick={() => ordenarPor("cliente")}>Trato / Cliente{flecha("cliente")}</button></th>
            <th><button onClick={() => ordenarPor("negocio")}>Negocio{flecha("negocio")}</button></th>
            <th><button onClick={() => ordenarPor("estado")}>Estado{flecha("estado")}</button></th>
            <th><button onClick={() => ordenarPor("responsable")}>Responsable{flecha("responsable")}</button></th>
            <th><button onClick={() => ordenarPor("valor")}>Valor estimado{flecha("valor")}</button></th>
            <th><button onClick={() => ordenarPor("cierre")}>Fecha prevista de cierre{flecha("cierre")}</button></th>
            <th><button onClick={() => ordenarPor("actividad")}>Actividad siguiente{flecha("actividad")}</button></th>
            <th><button onClick={() => ordenarPor("actualizado")}>Actualizado{flecha("actualizado")}</button></th>
          </tr></thead>
          <tbody>{visiblesOrdenados.map(t => {
            const estado = estados.find(e => e.id === t.status_id);
            return <tr key={t.id} onClick={() => router.push(`/tratos/${t.id}`)}>
              <td style={{ borderLeft: `6px solid ${estado?.color || "#1b4da1"}` }}><b>{t.cliente}</b>
                {t.telefono && <div className="muted">{t.telefono}</div>}</td>
              <td>{t.negocio}</td>
              <td onClick={e => e.stopPropagation()}>{mueve
                ? <select aria-label={`Estado del trato de ${t.cliente}`} value={t.status_id}
                    onChange={e => mover(t, e.target.value)}
                    style={{ borderLeft: `6px solid ${estado?.color || "#1b4da1"}` }}>
                    {estados.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
                  </select>
                : estado && <span className="etiqueta-estado" style={{ background: estado.color }}>{estado.nombre}</span>}</td>
              <td>{nombrePersona(t.responsable_id ? personas.get(t.responsable_id) : null)}</td>
              <td>{formatoDinero(t.valor_estimado)}</td>
              <td>{formatoFecha(t.fecha_cierre)}</td>
              <td>{t.actividad_siguiente || "-"}</td>
              <td>{formatoFechaHora(t.updated_at)}</td>
            </tr>;
          })}</tbody>
        </table></div>}

    {visibles.length === 0 && <div className="tarjeta">{tratos.length === 0
      ? (normal ? "Todavía no tienes tratos. Los que crees, o donde te hagan responsable o participante, aparecerán aquí." : "Todavía no hay tratos.")
      : "Sin tratos con esos filtros."}{gestiona && <> Crea uno con <b>+ Nuevo trato</b>.</>}</div>}
  </div>;
}
