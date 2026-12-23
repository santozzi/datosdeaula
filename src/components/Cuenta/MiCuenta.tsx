import { useState } from "react";
import { pedir } from "../../hooks/pedir.ts";
import { Sesion, useCuenta } from "../../hooks/useCuenta.ts";
import { NOMBRE_ROL } from "../../models/usuarios.model.ts";
import { Campo, Formulario } from "./Formulario.tsx";

function MiCuenta() {
  const { usuario, aplicar } = useCuenta();
  const [eliminando, setEliminando] = useState(false);
  const [clave, setClave] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!usuario) return null;

  const salir = async () => {
    try {
      aplicar(await pedir<Sesion>("/api/cuenta/salir", "POST", {}));
      window.location.hash = "#/";
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <section className="panel cuenta-tarjeta">
        <h2>{usuario.nombre}</h2>
        <p className="texto-secundario">{usuario.email} · {NOMBRE_ROL[usuario.rol]}</p>
        {error && <p className="aviso-error" role="alert">{error}</p>}
        <div className="cuenta-botones">
          <button className="boton boton-primario" onClick={salir}>Cerrar sesión</button>
          <a className="boton boton-secundario" href="#/recuperar">Cambiar contraseña</a>
        </div>
      </section>
      {usuario.rol == "root" ? (
        <section className="panel cuenta-tarjeta">
          <h2>Eliminar mi cuenta</h2>
          <p>Sos root: antes de eliminar tu cuenta tenés que designar a otra persona.</p>
          <a className="boton boton-secundario" href="#/usuarios">Ir a usuarios</a>
        </section>
      ) : eliminando ? (
        <Formulario
          titulo="Eliminar mi cuenta"
          accion="Eliminar definitivamente"
          peligro
          onEnviar={async () => {
            aplicar(await pedir<Sesion>("/api/cuenta/eliminar", "POST", { clave }));
            window.location.hash = "#/";
          }}
          pie={<button type="button" className="boton-enlace" onClick={() => setEliminando(false)}>Cancelar</button>}
        >
          <p>No se puede deshacer. Tus notas quedan, con tu nombre, para administradores y root.</p>
          <Campo etiqueta="Contraseña" tipo="password" valor={clave} onCambio={setClave} autoComplete="current-password" foco />
        </Formulario>
      ) : (
        <section className="panel cuenta-tarjeta">
          <h2>Eliminar mi cuenta</h2>
          <button className="boton boton-secundario" onClick={() => setEliminando(true)}>Eliminar mi cuenta…</button>
        </section>
      )}
    </>
  );
}

export default MiCuenta;
