import type { Profile } from "./types";

export interface DealStatus {
  id: string; nombre: string; color: string; orden: number; es_final: boolean;
  created_at: string; updated_at: string;
}
export interface Deal {
  id: string; cliente: string; negocio: string;
  telefono: string | null; correo: string | null; direccion: string | null;
  status_id: string; valor_estimado: number;
  responsable_id: string | null; fecha_cierre: string | null;
  proyecto_id: string | null; descripcion: string | null; detalles: string | null;
  actividad_siguiente: string | null; actividad_fecha: string | null;
  creado_por: string | null; orden: number;
  created_at: string; updated_at: string;
}
export interface DealProduct {
  id: string; deal_id: string; producto: string; presentacion: string | null;
  cantidad: number; precio_estimado: number; created_at: string;
}
export interface DealMeeting {
  id: string; deal_id: string; titulo: string; tipo: string;
  fecha_hora: string; duracion_min: number; participantes: string[];
  notas: string | null; creado_por: string | null; created_at: string;
}
export interface DealComment {
  id: string; deal_id: string; autor_id: string | null; texto: string; created_at: string;
}
export interface DealAttachment {
  id: string; deal_id: string; nombre: string; ruta: string; tipo: string | null;
  tamano: number | null; subido_por: string | null; comentario: string | null;
  es_factura: boolean; created_at: string;
}
export interface DealHistory {
  id: string; deal_id: string; autor_id: string | null; campo: string;
  valor_anterior: string | null; valor_nuevo: string | null;
  descripcion: string; created_at: string;
}

export const BUCKET_TRATOS = "deal-attachments";
export const ACTIVIDADES_SIGUIENTES = [
  "Mensaje", "Llamada", "Reunión", "Videollamada", "Demostración", "Degustación", "Visita",
] as const;

export function formatoDinero(v: number | null | undefined) {
  return new Intl.NumberFormat("es-MX", {
    style: "currency", currency: "MXN", maximumFractionDigits: 2,
  }).format(Number(v || 0));
}
export function totalProductos(productos: DealProduct[]) {
  return productos.reduce((acc, p) => acc + Number(p.cantidad) * Number(p.precio_estimado), 0);
}
export type { Profile };
