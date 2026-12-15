export const TIENDAS = ["Agua Santa","Atenas","Araucarias","Banderilla","Bugambilias","Campo de Tiro","Central","Centro","Cristal","Ébano","Jardines","Poeta","Rotonda","San Bruno","Sauces","Sumidero"] as const;
export const TIPOS_NEGOCIO = ["Taquería","Restaurante","Cocina económica","Tienda/Abarrotes","Panadería/Reposterías","Otro"] as const;
export const PREFERENCIAS = ["Llamada","WhatsApp","Mensaje de texto"] as const;
export const HORARIOS = ["Mañana","Mediodía","Tarde","Noche"] as const;
export const ORIGENES = ["En tienda-papeleta","En tienda-digital","Página web","WhatsApp","Otro"] as const;
export const ESTADOS = ["Nuevo","Contactado","Cotización enviada","Cliente mayorista","No contesta","No interesado"] as const;
export type Estado = typeof ESTADOS[number];
export function normalizarTelefono(v:string){ let d=v.replace(/\D/g,""); if(d.startsWith("52")&&d.length===12)d=d.slice(2); if(d.startsWith("521")&&d.length===13)d=d.slice(3); return d; }
export function telefonoValido(v:string){ return /^\d{10}$/.test(normalizarTelefono(v)); }
