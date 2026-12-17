import type { Profile } from "./types";

export interface ProjectStatus {
  id: string; nombre: string; color: string; orden: number; es_final: boolean;
  created_at: string; updated_at: string;
}
export interface ProjectTask {
  id: string; titulo: string; descripcion: string | null; detalles: string | null;
  status_id: string; responsable_id: string | null; etiquetas: string[];
  fecha_inicio: string | null; fecha_fin: string | null;
  progreso: number; completada: boolean; parent_id: string | null;
  creado_por: string | null; orden: number; created_at: string; updated_at: string;
}
export interface ProjectComment {
  id: string; task_id: string; autor_id: string | null; texto: string; created_at: string;
}
export interface ProjectHistory {
  id: string; task_id: string; autor_id: string | null; campo: string;
  valor_anterior: string | null; valor_nuevo: string | null;
  descripcion: string; created_at: string;
}
export interface ProjectAttachment {
  id: string; task_id: string; nombre: string; ruta: string; tipo: string | null;
  tamano: number | null; subido_por: string | null; comentario: string | null;
  created_at: string;
}

export const BUCKET_ADJUNTOS = "project-attachments";

export function nombrePersona(p?: Profile | null) {
  if (!p) return "Sin asignar";
  return p.nombre || p.email;
}
export function mapaPerfiles(perfiles: Profile[]) {
  return new Map(perfiles.map(p => [p.id, p]));
}
// Avance de una tarea: si tiene subtareas, promedio de su avance
// (completada = 100%); si no, su progreso manual.
export function avanceTarea(tarea: ProjectTask, todas: ProjectTask[]) {
  const hijas = todas.filter(t => t.parent_id === tarea.id);
  if (hijas.length === 0) return tarea.completada ? 100 : tarea.progreso;
  const suma = hijas.reduce((acc, h) => acc + (h.completada ? 100 : h.progreso), 0);
  return Math.round(suma / hijas.length);
}
export function formatoFechaHora(iso: string) {
  return new Date(iso).toLocaleString("es-MX", {
    day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}
export function formatoFecha(fecha: string | null) {
  if (!fecha) return "-";
  return new Date(fecha + "T00:00:00").toLocaleDateString("es-MX", {
    day: "2-digit", month: "short", year: "numeric",
  });
}
export function formatoTamano(bytes: number | null) {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
export function parseEtiquetas(texto: string) {
  return Array.from(new Set(texto.split(",").map(e => e.trim()).filter(Boolean)));
}
