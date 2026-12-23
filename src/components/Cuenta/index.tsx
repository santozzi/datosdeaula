import "./css/styles.css";
import { useCuenta } from "../../hooks/useCuenta.ts";
import { ElegirClave, Ingresar, Recuperar, Registro } from "./Acceso.tsx";
import MiCuenta from "./MiCuenta.tsx";
import Usuarios from "./Usuarios.tsx";

// Las secciones de cuentas: #/ingresar, #/registro, #/recuperar, #/clave/<token>, #/cuenta y #/usuarios
export function PaginaCuenta({ seccion, detalle }: { seccion: string; detalle: string | undefined }) {
  const { usuario, cargando } = useCuenta();
  let pagina;
  if (seccion == "clave") pagina = <ElegirClave key={detalle} token={detalle ?? ""} />;
  else if (cargando) pagina = <section className="panel vacio texto-secundario">Cargando…</section>;
  else if (seccion == "recuperar") pagina = <Recuperar />;
  else if (!usuario) pagina = seccion == "registro" ? <Registro /> : <Ingresar />;
  else if (seccion == "usuarios" && usuario.rol != "usuario") pagina = <Usuarios key={usuario.rol} />;
  else pagina = <MiCuenta />;
  return <main className="contenido">{pagina}</main>;
}
