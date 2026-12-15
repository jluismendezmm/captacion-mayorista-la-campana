import type { Estado } from "./constants";
export interface Lead { id:string; created_at:string; updated_at:string; nombre:string; telefono:string; negocio:string; tipo_negocio:string|null; productos:string|null; preferencia_contacto:string|null; horario_preferencia:string|null; tienda_origen:string; colaborador:string; origen_captacion:string|null; folio:string|null; consentimiento:boolean; estado:Estado; proxima_accion:string|null; proxima_fecha:string|null; notas:string|null; created_by:string|null; }
export interface LeadEvent { id:string; lead_id:string; created_at:string; tipo:string; descripcion:string; autor:string|null; }
export interface Profile { id:string; email:string; nombre:string|null; rol:"admin"|"tienda"|"seguimiento"; tienda:string|null; }
