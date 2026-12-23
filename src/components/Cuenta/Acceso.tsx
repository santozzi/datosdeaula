import { useEffect, useState } from "react";
import { pedir } from "../../hooks/pedir.ts";
import { Sesion, useCuenta } from "../../hooks/useCuenta.ts";
import { CLAVE_MINIMA, EstadoCuenta } from "../../models/usuarios.model.ts";
import { Campo, Formulario } from "./Formulario.tsx";

export function Ingresar() {
  const { aplicar } = useCuenta();
  const [email, setEmail] = useState("");
  const [clave, setClave] = useState("");

  return (
    <Formulario
      titulo="Ingresar"
      accion="Ingresar"
      onEnviar={async () => {
        const r = await pedir<Sesion & { cambiarClave?: string }>("/api/cuenta/ingresar", "POST", { email, clave });
        if (r.cambiarClave) {
          window.location.hash = `#/clave/${r.cambiarClave}`;
          return;
        }
        aplicar(r);
        window.location.hash = "#/";
      }}
      pie={
        <>
          <a href="#/recuperar">Recuperar contraseña</a>
          <a href="#/registro">Crear una cuenta</a>
        </>
      }
    >
      <Campo etiqueta="Email" tipo="email" valor={email} onCambio={setEmail} autoComplete="username" foco />
      <Campo etiqueta="Contraseña" tipo="password" valor={clave} onCambio={setClave} autoComplete="current-password" />
    </Formulario>
  );
}

export function Registro() {
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [enviado, setEnviado] = useState(false);

  if (enviado)
    return (
      <section className="panel cuenta-tarjeta" role="status">
        <h2>Revisá tu email</h2>
        <p>Mandamos un enlace a <strong>{email}</strong> para verificarlo y elegir tu contraseña.</p>
        <p className="texto-secundario">
          Después, un administrador tiene que aceptar tu cuenta. Si no lo encontrás, mirá en correo no deseado.
        </p>
      </section>
    );
  return (
    <Formulario
      titulo="Crear una cuenta"
      accion="Crear cuenta"
      onEnviar={async () => {
        await pedir("/api/cuenta/registro", "POST", { nombre, email });
        setEnviado(true);
      }}
      pie={<a href="#/ingresar">Ya tengo cuenta</a>}
    >
      <Campo etiqueta="Nombre y apellido" valor={nombre} onCambio={setNombre} autoComplete="name" foco />
      <Campo
        etiqueta="Email"
        tipo="email"
        valor={email}
        onCambio={setEmail}
        autoComplete="email"
        ayuda="Te mandamos un enlace para verificarlo y elegir la contraseña."
      />
    </Formulario>
  );
}

export function Recuperar() {
  const { usuario } = useCuenta();
  const [email, setEmail] = useState(usuario?.email ?? "");
  const [enviado, setEnviado] = useState(false);

  if (enviado)
    return (
      <section className="panel cuenta-tarjeta" role="status">
        <h2>Revisá tu email</h2>
        <p>Si hay una cuenta con <strong>{email}</strong>, te va a llegar un enlace para elegir una contraseña nueva.</p>
        <p className="texto-secundario">Vence en 1 hora. Si no lo encontrás, mirá en correo no deseado.</p>
      </section>
    );
  return (
    <Formulario
      titulo={usuario ? "Cambiar contraseña" : "Recuperar contraseña"}
      accion="Mandarme el enlace"
      onEnviar={async () => {
        await pedir("/api/cuenta/recuperar", "POST", { email });
        setEnviado(true);
      }}
      pie={usuario ? <a href="#/cuenta">Volver a mi cuenta</a> : <a href="#/ingresar">Volver a ingresar</a>}
    >
      <Campo
        etiqueta="Email"
        tipo="email"
        valor={email}
        onCambio={setEmail}
        autoComplete="username"
        ayuda="Te mandamos un enlace para elegir una contraseña nueva."
        foco
      />
    </Formulario>
  );
}

// Adonde llevan los enlaces de los emails
export function ElegirClave({ token }: { token: string }) {
  const { aplicar } = useCuenta();
  const [email, setEmail] = useState<string | null>(null);
  const [temporal, setTemporal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clave, setClave] = useState("");
  const [repetida, setRepetida] = useState("");
  const [estado, setEstado] = useState<EstadoCuenta | null>(null);

  useEffect(() => {
    let cancelado = false;
    pedir<{ email: string; temporal: boolean }>("/api/cuenta/enlace", "POST", { token }).then(
      (r) => {
        if (cancelado) return;
        setTemporal(r.temporal);
        setEmail(r.email);
      },
      (e) => !cancelado && setError(e.message)
    );
    return () => {
      cancelado = true;
    };
  }, [token]);

  if (estado)
    return (
      <section className="panel cuenta-tarjeta" role="status">
        <h2>{estado == "activo" ? "Listo, ya ingresaste" : "Email verificado"}</h2>
        <p>
          {estado == "activo"
            ? "Tu contraseña quedó guardada."
            : "Ahora un administrador tiene que aceptar tu cuenta. Te avisamos por email cuando puedas ingresar."}
        </p>
        <a className="boton boton-primario" href="#/">Ir a las aulas</a>
      </section>
    );
  if (error)
    return (
      <section className="panel cuenta-tarjeta">
        <h2>{error}</h2>
        <p>Pedí uno nuevo con tu email.</p>
        <a className="boton boton-primario" href="#/recuperar">Pedir otro enlace</a>
      </section>
    );
  if (!email) return <section className="panel vacio texto-secundario">Comprobando el enlace…</section>;
  return (
    <Formulario
      titulo="Elegí tu contraseña"
      accion="Guardar contraseña"
      onEnviar={async () => {
        if (clave != repetida) throw new Error("Las contraseñas no coinciden");
        const r = await pedir<Sesion & { estado: EstadoCuenta }>("/api/cuenta/clave", "POST", { token, clave });
        aplicar({ usuario: r.usuario, pendientes: r.pendientes });
        setEstado(r.estado);
      }}
    >
      {temporal && <p>Ingresaste con una contraseña temporal. Para seguir, elegí una nueva.</p>}
      <p className="texto-secundario">Cuenta: {email}</p>
      {/* Para que el navegador guarde la contraseña con su email */}
      <input type="email" value={email} autoComplete="username" readOnly hidden />
      <Campo
        etiqueta="Contraseña nueva"
        tipo="password"
        valor={clave}
        onCambio={setClave}
        autoComplete="new-password"
        minLength={CLAVE_MINIMA}
        ayuda={`Al menos ${CLAVE_MINIMA} caracteres.`}
        foco
      />
      <Campo etiqueta="Repetila" tipo="password" valor={repetida} onCambio={setRepetida} autoComplete="new-password" />
    </Formulario>
  );
}
