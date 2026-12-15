import "./globals.css";
import Nav from "@/components/Nav";
export const metadata={title:"Captación Mayorista La Campana",description:"Captación y seguimiento de clientes mayoristas de Cremería La Campana"};
export default function RootLayout({children}:{children:React.ReactNode}){
  return <html lang="es-MX"><body><header><div className="contenedor"><h1>🧀 Captación Mayorista La Campana</h1><Nav/></div></header><main className="contenedor">{children}</main></body></html>;
}
