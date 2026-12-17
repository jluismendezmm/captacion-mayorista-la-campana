"use client";
import { useEffect, useState } from "react";
import { TIENDAS } from "@/lib/constants";
import { usePerfil, esAdmin } from "@/lib/perfil";
import { formatoFecha } from "@/lib/proyectos";
import type { Profile } from "@/lib/types";

const ETIQUETA_ROL: Record<string, string> = {
  admin: "Administrador",
  tienda: "Usuario normal",
  seguimiento: "Seguimiento",
  consulta: "Consulta (solo lectura)",
};

export default function Usuarios() {
  const { perfil, cargando } = usePerfil();
  const admin = esAdmin(perfil?.rol);
  const [usuarios, setUsuarios] = useState<Profile[]>([]);
  const [configurado, setConfigurado] = useState(true);
  const [aviso, setAviso] = useState("");
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [temporal, setTemporal] = useState("");
  const [creando, setCreando] = useState(false);
  const [nuevo, setNuevo] = useState({ nombre: "", email: "", contrasena: "", rol: "tienda", tienda: "Centro" });
  const [editando, setEditando] = useState<Record<string, { rol: string; tienda: string }>>({});

  async function cargar() {
    const res = await fetch("/api/admin/users");
    const datos = await res.json().catch(() => ({}));
    if (!res.ok) { setError(datos.error || "No se pudieron cargar los usuarios."); return; }
    setUsuarios(datos.usuarios || []);
    setConfigurado(datos.configurado !== false);
    setAviso(datos.aviso || "");
  }
  useEffect(() => { if (admin) cargar(); }, [admin]);

  async function crear(ev: React.FormEvent) {
    ev.preventDefault();
    setError(""); setMsg(""); setTemporal(""); setCreando(true);
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: nuevo.nombre, email: nuevo.email, rol: nuevo.rol,
        tienda: nuevo.rol === "tienda" ? nuevo.tienda : null,
        contrasena: nuevo.contrasena || undefined,
      }),
    });
    const datos = await res.json().catch(() => ({}));
    setCreando(false);
    if (!res.ok) { setError(datos.error || "No se pudo crear el usuario."); return; }
    setMsg(`Usuario creado: ${datos.usuario.nombre} (${datos.usuario.email}) como ${ETIQUETA_ROL[datos.usuario.rol]}.`);
    if (datos.contrasenaTemporal) setTemporal(datos.contrasenaTemporal);
    setNuevo({ nombre: "", email: "", contrasena: "", rol: "tienda", tienda: "Centro" });
    cargar();
  }

  async function guardarCambios(u: Profile) {
    const e = editando[u.id];
    if (!e) return;
    setError(""); setMsg("");
    const res = await fetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rol: e.rol, tienda: e.rol === "tienda" ? e.tienda : null }),
    });
    const datos = await res.json().catch(() => ({}));
    if (!res.ok) { setError(datos.error || "No se pudo actualizar."); return; }
    setMsg(`Rol actualizado: ${u.nombre || u.email} ahora es ${ETIQUETA_ROL[datos.usuario.rol]}.`);
    cargar();
  }

  async function alternarActivo(u: Profile) {
    const activar = u.activo === false;
    if (!window.confirm(activar
      ? `¿Reactivar a ${u.nombre || u.email}? Podrá volver a iniciar sesión.`
      : `¿Desactivar a ${u.nombre || u.email}? No podrá iniciar sesión hasta reactivarlo.`)) return;
    setError(""); setMsg("");
    const res = await fetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ activo: activar }),
    });
    const datos = await res.json().catch(() => ({}));
    if (!res.ok) { setError(datos.error || "No se pudo cambiar el estado."); return; }
    setMsg(activar ? "Usuario reactivado." : "Usuario desactivado.");
    cargar();
  }

  if (cargando) return <div className="tarjeta">Cargando…</div>;
  if (!admin) return <div className="tarjeta"><h2>Usuarios</h2>
    <p>Solo un administrador puede crear miembros y asignar roles.</p></div>;

  return <div>
    <h2>Usuarios</h2>
    <p className="muted">El <b>administrador</b> crea otros miembros, elimina leads y cambia todo tipo de información.
      El <b>usuario normal</b> agrega leads, crea y modifica tareas y tratos, cambia estatus, pero no elimina leads.</p>
    {!configurado && <div className="aviso">Configuración pendiente: {aviso}</div>}
    {error && <div className="error">{error}</div>}
    {msg && <div className="ok">{msg}</div>}
    {temporal && <div className="aviso">Contraseña temporal (se muestra una sola vez, compártela por canal privado): <b>{temporal}</b></div>}

    <form className="tarjeta" onSubmit={crear}>
      <h3 style={{ marginTop: 0 }}>Crear usuario</h3>
      <div className="grid grid2">
        <div><label>Nombre *</label>
          <input value={nuevo.nombre} onChange={e => setNuevo({ ...nuevo, nombre: e.target.value })} required /></div>
        <div><label>Correo *</label>
          <input type="email" value={nuevo.email} onChange={e => setNuevo({ ...nuevo, email: e.target.value })} required /></div>
        <div><label>Rol</label>
          <select value={nuevo.rol} onChange={e => setNuevo({ ...nuevo, rol: e.target.value })}>
            <option value="tienda">Usuario normal</option>
            <option value="admin">Administrador</option>
            <option value="seguimiento">Seguimiento</option>
            <option value="consulta">Consulta (solo lectura)</option>
          </select></div>
        {nuevo.rol === "tienda" && <div><label>Sucursal</label>
          <select value={nuevo.tienda} onChange={e => setNuevo({ ...nuevo, tienda: e.target.value })}>
            {TIENDAS.map(t => <option key={t} value={t}>{t}</option>)}
          </select></div>}
        <div><label>Contraseña temporal (opcional)</label>
          <input value={nuevo.contrasena} onChange={e => setNuevo({ ...nuevo, contrasena: e.target.value })}
            placeholder="Si la dejas vacía, se genera una" autoComplete="new-password" /></div>
      </div>
      <div className="fila" style={{ marginTop: 14 }}>
        <button type="submit" disabled={creando || !configurado}>{creando ? "Creando…" : "+ Crear usuario"}</button>
        {!configurado && <span className="muted">Disponible al configurar la clave de servidor en Vercel.</span>}
      </div>
    </form>

    <div className="tarjeta">
      <h3 style={{ marginTop: 0 }}>Miembros ({usuarios.length})</h3>
      <div className="tabla-proyectos-contenedor" style={{ border: 0 }}>
        <table className="tabla-proyectos" style={{ minWidth: 860 }}>
          <thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Sucursal</th><th>Alta</th><th>Estado</th><th>Acciones</th></tr></thead>
          <tbody>{usuarios.map(u => {
            const e = editando[u.id] || { rol: u.rol, tienda: u.tienda || "Centro" };
            const cambiado = e.rol !== u.rol || (e.rol === "tienda" && e.tienda !== u.tienda);
            return <tr key={u.id} style={{ cursor: "default" }}>
              <td><b>{u.nombre || "-"}</b></td>
              <td>{u.email}</td>
              <td><select aria-label={`Rol de ${u.email}`} value={e.rol}
                onChange={ev => setEditando({ ...editando, [u.id]: { ...e, rol: ev.target.value } })}>
                <option value="admin">Administrador</option>
                <option value="tienda">Usuario normal</option>
                <option value="seguimiento">Seguimiento</option>
                <option value="consulta">Consulta</option>
              </select></td>
              <td>{e.rol === "tienda"
                ? <select aria-label={`Sucursal de ${u.email}`} value={e.tienda}
                    onChange={ev => setEditando({ ...editando, [u.id]: { ...e, tienda: ev.target.value } })}>
                    {TIENDAS.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                : "-"}</td>
              <td>{u.created_at ? formatoFecha(u.created_at.slice(0, 10)) : "-"}</td>
              <td>{u.activo === false ? <span className="vencida">Desactivado</span> : "Activo"}</td>
              <td><div className="fila">
                <button className="secundario" disabled={!cambiado} onClick={() => guardarCambios(u)}>Guardar</button>
                <button className={u.activo === false ? "secundario" : "peligro"} onClick={() => alternarActivo(u)}>
                  {u.activo === false ? "Reactivar" : "Desactivar"}</button>
              </div></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </div>
  </div>;
}
