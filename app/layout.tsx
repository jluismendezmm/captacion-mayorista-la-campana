import "./globals.css";
import Nav from "@/components/Nav";
import { LOGO_LA_CAMPANA } from "@/lib/logo";
export const metadata={title:"Captación Mayorista La Campana",description:"Captación y seguimiento de clientes mayoristas de Cremería La Campana"};
export default function RootLayout({children}:{children:React.ReactNode}){
  return <html lang="es-MX"><body><header><div className="contenedor">
    <div className="marca"><img src={LOGO_LA_CAMPANA} alt="Logotipo La Campana" className="logo"/><h1>Captación Mayorista La Campana</h1></div>
    <Nav/></div></header><main className="contenedor">{children}</main></body></html>;
}
