import { useCallback, useEffect, useState } from "react";
import { pedir } from "../../hooks/pedir.ts";
import { useCuenta } from "../../hooks/useCuenta.ts";
import { normalizar } from "../../models/notas.model.ts";
import { NIVEL, NOMBRE_ESTADO, NOMBRE_ROL, Rol, Usuario } from "../../models/usuarios.model.ts";
import { Campo, Formulario } from "./Formulario.tsx";

const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { dateStyle: "short" });

interface Accion {
  ruta: string;
  texto: string;
  cuerpo?: object;
  // Si está, se pregunta antes
  confirmar?: string;
  peligro?: boolean;
}

// Qué puede hacer `yo` con cada cuenta. El backend vuelve a controlarlo.
const accionesPara = (yo: Usuario, u: Usuario): Accion[] => {
  const rechazar: Accion = { ruta: "rechazar", texto: "Rechazar", confirmar: `¿Rechazar y borrar el pedido de ${u.nombre}?`, peligro: true };
  if (u.estado == "pendiente") return [{ ruta: "aceptar", texto: "Aceptar" }, rechazar];
  if (u.estado == "sin-verificar") return [rechazar];
  if (NIVEL[yo.rol] <= NIVEL[u.rol]) return [];

  const lista: Accion[] = [];
  const cambiarRol = (rol: Rol, texto: string, confirmar?: string) => lista.push({ ruta: "rol", cuerpo: { rol }, texto, confirmar });
  if (yo.rol == "root" && u.estado == "invitado") lista.push({ ruta: "invitar", texto: "Reenviar invitación" });
  if (NIVEL[yo.rol] >= NIVEL.especializado) {
    const sube = u.estado != "suspendido";
    if (u.rol == "usuario" && sube)
      cambiarRol("admin", "Hacer administrador", `¿Hacer administrador a ${u.nombre}? Va a ver todas las notas y podrá eliminar usuarios.`);
    if (u.rol == "admin" && yo.rol == "root" && sube)
      cambiarRol("especializado", "Hacer especializado", `¿Hacer administrador especializado a ${u.nombre}? Va a poder nombrar y eliminar administradores.`);
    if (u.rol == "admin") cambiarRol("usuario", "Quitar administrador");
    if (u.rol == "especializado") cambiarRol("admin", "Bajar a administrador");
  }
  lista.push(
    u.estado == "suspendido"
      ? { ruta: "reactivar", texto: "Reactivar" }
      : { ruta: "suspender", texto: "Suspender", confirmar: `¿Suspender a ${u.nombre}? No va a poder ingresar.` },
    { ruta: "eliminar", texto: "Eliminar", confirmar: `¿Eliminar la cuenta de ${u.nombre}? No se puede deshacer. Sus notas quedan.`, peligro: true }
  );
  return lista;
};

function Usuarios() {
  const { usuario: yo, recargar: recargarCuenta } = useCuenta();
  const [usuarios, setUsuarios] = useState<Usuario[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [panel, setPanel] = useState<"crear" | "root" | null>(null);

  const cargar = useCallback(async () => {
    try {
      setUsuarios(await pedir<Usuario[]>("/api/usuarios"));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    cargar();
  }, [cargar]);

  if (!yo) return null;
  if (!usuarios)
    return (
      <section className="panel vacio">
        {error ? (
          <>
            <h2>{error}</h2>
            <button className="boton boton-primario" onClick={cargar}>Reintentar</button>
          </>
        ) : (
          <p className="texto-secundario">Cargando usuarios…</p>
        )}
      </section>
    );

  const ejecutar = async (u: Usuario, accion: Accion) => {
    setError(null);
    setAviso(null);
    try {
      setUsuarios(await pedir<Usuario[]>(`/api/usuarios/${u.id}/${accion.ruta}`, "POST", accion.cuerpo ?? {}));
      if (accion.ruta == "invitar") setAviso(`Se mandó otra invitación a ${u.email}.`);
      recargarCuenta();
    } catch (e) {
      const mensaje = (e as Error).message;
      // Otro administrador pudo haberse adelantado
      await cargar();
      setError(mensaje);
    }
  };

  const palabras = normalizar(busqueda).split(/\s+/).filter(Boolean);
  const visibles = usuarios
    .filter((u) => palabras.every((p) => normalizar(`${u.nombre} ${u.email} ${NOMBRE_ROL[u.rol]}`).includes(p)))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const pendientes = visibles.filter((u) => u.estado == "pendiente");
  const demas = visibles.filter((u) => u.estado != "pendiente");
  const lista = (grupo: Usuario[]) => (
    <ul className="usuarios-lista">
      {grupo.map((u) => <FilaUsuario key={u.id} usuario={u} yo={yo} onEjecutar={(a) => ejecutar(u, a)} />)}
    </ul>
  );

  return (
    <>
      <div className="usuarios-barra">
        <label className="campo">
          <span className="campo-etiqueta">Buscar</span>
          <input type="search" placeholder="Nombre, email o rol" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        </label>
        {yo.rol == "root" && (
          <div className="cuenta-botones">
            <button className="boton boton-primario" onClick={() => setPanel(panel == "crear" ? null : "crear")}>Crear usuario</button>
            <button className="boton boton-secundario" onClick={() => setPanel(panel == "root" ? null : "root")}>Designar nuevo root</button>
          </div>
        )}
      </div>
      {aviso && <p className="cuenta-aviso" role="status">{aviso}</p>}
      {error && <p className="aviso-error" role="alert">{error}</p>}
      {panel == "crear" && (
        <CrearUsuario
          onCerrar={() => setPanel(null)}
          onCreado={(nuevos, email) => {
            setUsuarios(nuevos);
            setPanel(null);
            setAviso(`Se mandó la invitación a ${email}.`);
          }}
        />
      )}
      {panel == "root" && (
        <DesignarRoot
          candidatos={usuarios.filter((u) => u.rol == "especializado" && u.estado == "activo")}
          onCerrar={() => setPanel(null)}
          onDesignado={(nuevos, nombre) => {
            setUsuarios(nuevos);
            setPanel(null);
            setAviso(`${nombre} es root. Tu cuenta ahora es de administrador especializado.`);
            recargarCuenta();
          }}
        />
      )}
      {pendientes.length > 0 && (
        <section className="panel">
          <h2 className="usuarios-titulo">Esperan aprobación ({pendientes.length})</h2>
          {lista(pendientes)}
        </section>
      )}
      <section className="panel">
        <h2 className="usuarios-titulo">Cuentas ({demas.length})</h2>
        {demas.length > 0 ? lista(demas) : <p className="texto-secundario">Ninguna cuenta coincide con la búsqueda.</p>}
      </section>
      {NIVEL[yo.rol] >= NIVEL.especializado && (
        <Avisos
          administradores={usuarios.filter((u) => u.rol != "usuario" && u.estado == "activo")}
          yo={yo}
          onCambiar={(u, recibir) => ejecutar(u, { ruta: "avisos", texto: "", cuerpo: { recibir } })}
        />
      )}
    </>
  );
}

function FilaUsuario({ usuario: u, yo, onEjecutar }: { usuario: Usuario; yo: Usuario; onEjecutar: (a: Accion) => Promise<void> }) {
  const [porConfirmar, setPorConfirmar] = useState<Accion | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const hacer = async (accion: Accion) => {
    setPorConfirmar(null);
    setOcupado(true);
    await onEjecutar(accion);
    setOcupado(false);
  };

  return (
    <li>
      <div className="usuario-datos">
        <span className="usuario-nombre">{u.nombre}{u.id == yo.id && " (vos)"}</span>
        <span className="texto-secundario">{u.email}</span>
        <span className="usuario-etiquetas">
          <span className={`etiqueta ${u.rol == "usuario" ? "" : "etiqueta-dia"}`}>{NOMBRE_ROL[u.rol]}</span>
          <span className="texto-secundario">{NOMBRE_ESTADO[u.estado]} · desde el {fecha(u.creado)}</span>
        </span>
      </div>
      <div className="nota-acciones">
        {porConfirmar ? (
          <>
            <span className="nota-pregunta">{porConfirmar.confirmar}</span>
            <button className={`nota-boton ${porConfirmar.peligro ? "nota-boton-rojo" : ""}`} onClick={() => hacer(porConfirmar)}>
              {porConfirmar.texto}
            </button>
            <button className="nota-boton" onClick={() => setPorConfirmar(null)} autoFocus>Cancelar</button>
          </>
        ) : (
          accionesPara(yo, u).map((a) => (
            <button key={a.texto} className="nota-boton" disabled={ocupado} onClick={() => (a.confirmar ? setPorConfirmar(a) : hacer(a))}>
              {a.texto}
            </button>
          ))
        )}
      </div>
    </li>
  );
}

interface PropsAvisos {
  administradores: Usuario[];
  yo: Usuario;
  onCambiar: (u: Usuario, recibir: boolean) => Promise<void>;
}

function Avisos({ administradores, yo, onCambiar }: PropsAvisos) {
  const [ocupado, setOcupado] = useState(false);
  const cambiar = async (u: Usuario, recibir: boolean) => {
    setOcupado(true);
    await onCambiar(u, recibir);
    setOcupado(false);
  };
  return (
    <section className="panel">
      <h2 className="usuarios-titulo">Avisos de cuentas nuevas</h2>
      <p className="texto-secundario">Quiénes reciben un email cuando alguien pide una cuenta.</p>
      <ul className="avisos-lista">
        {administradores.map((u) => (
          <li key={u.id}>
            <label>
              <input
                type="checkbox"
                checked={u.avisos ?? false}
                disabled={ocupado || (u.rol == "root" && yo.rol != "root")}
                onChange={(e) => cambiar(u, e.target.checked)}
              />
              <span>
                {u.nombre} <span className="texto-secundario">{NOMBRE_ROL[u.rol]}{u.rol == "root" && yo.rol != "root" && " · solo root puede cambiarlo"}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {!administradores.some((u) => u.avisos) && (
        <p className="aviso-error">Nadie recibe los avisos: las cuentas nuevas se ven solo entrando a este panel.</p>
      )}
    </section>
  );
}

function CrearUsuario({ onCerrar, onCreado }: { onCerrar: () => void; onCreado: (u: Usuario[], email: string) => void }) {
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [rol, setRol] = useState<Rol>("usuario");
  return (
    <Formulario
      titulo="Crear usuario"
      accion="Crear y mandar invitación"
      onEnviar={async () => onCreado(await pedir<Usuario[]>("/api/usuarios", "POST", { nombre, email, rol }), email)}
      pie={<button type="button" className="boton-enlace" onClick={onCerrar}>Cancelar</button>}
    >
      <Campo etiqueta="Nombre y apellido" valor={nombre} onCambio={setNombre} autoComplete="off" foco />
      <Campo etiqueta="Email" tipo="email" valor={email} onCambio={setEmail} autoComplete="off" ayuda="Le llega un enlace para elegir su contraseña." />
      <label className="campo">
        <span className="campo-etiqueta">Rol</span>
        <select value={rol} onChange={(e) => setRol(e.target.value as Rol)}>
          <option value="usuario">Usuario: ve solo sus notas</option>
          <option value="admin">Administrador: ve todas las notas, acepta cuentas y elimina usuarios</option>
          <option value="especializado">Administrador especializado: además, nombra y elimina administradores</option>
        </select>
      </label>
    </Formulario>
  );
}

interface PropsRoot {
  candidatos: Usuario[];
  onCerrar: () => void;
  onDesignado: (u: Usuario[], nombre: string) => void;
}

function DesignarRoot({ candidatos, onCerrar, onDesignado }: PropsRoot) {
  const [id, setId] = useState("");
  const [clave, setClave] = useState("");
  if (candidatos.length == 0)
    return (
      <section className="panel cuenta-tarjeta">
        <h2>Designar nuevo root</h2>
        <p>El nuevo root tiene que ser un administrador especializado, y todavía no hay ninguno activo.</p>
        <button className="boton boton-secundario" onClick={onCerrar}>Cerrar</button>
      </section>
    );
  return (
    <Formulario
      titulo="Designar nuevo root"
      accion="Designar root"
      peligro
      onEnviar={async () =>
        onDesignado(await pedir<Usuario[]>(`/api/usuarios/${id}/root`, "POST", { clave }), candidatos.find((u) => u.id == id)!.nombre)
      }
      pie={<button type="button" className="boton-enlace" onClick={onCerrar}>Cancelar</button>}
    >
      <p>Hay un solo root. Al designar a otra persona pasás a ser administrador especializado, y solo ella puede devolverte el rol.</p>
      <label className="campo">
        <span className="campo-etiqueta">Nuevo root</span>
        <select value={id} onChange={(e) => setId(e.target.value)} required>
          <option value="">Elegí una cuenta</option>
          {candidatos.map((u) => <option key={u.id} value={u.id}>{u.nombre} ({u.email})</option>)}
        </select>
      </label>
      <Campo etiqueta="Tu contraseña" tipo="password" valor={clave} onCambio={setClave} autoComplete="current-password" />
    </Formulario>
  );
}

export default Usuarios;
