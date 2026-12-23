import { ChangeEvent, lazy, Suspense, useEffect, useMemo, useState } from "react";
import logo from "./assets/logo.png";
import "./App.css";

import {
  filtrarPorEdificio,
  filtrarPorDia,
  aulaSeparadaPorDia,
  PeriodoReserva,
  filtrarPorHoraCheckbox,
  obtenerEdificios,
  armarAulasPorDia,
  claseDePeriodo,
  DatosAulas,
  ProgresoCarga,
  DIAS,
  fechaDelDia,
  corregirMayusculas,
} from "./models/aula.model.ts";
import { PaginaCuenta } from "./components/Cuenta";
import { GrafoAulas, ModalAula } from "./components/GrafoAulas";
import { Herramientas } from "./components/Herramientas";
import { IconoNota } from "./components/Notas";
import { ContextoCuenta, useCargarCuenta } from "./hooks/useCuenta.ts";
import { ContextoNotas, useCargarNotas } from "./hooks/useNotas.ts";
import { useRuta } from "./hooks/useRuta.ts";

// Trae three.js: se descarga recién al abrir la vista 3D
const Vista3D = lazy(() => import("./components/Vista3D").then((m) => ({ default: m.Vista3D })));

export interface HorasCheckbox {
  hora8: boolean;
  hora9: boolean;
  hora10: boolean;
  hora11: boolean;
  hora12: boolean;
  hora13: boolean;
  hora14: boolean;
  hora15: boolean;
  hora16: boolean;
  hora17: boolean;
  hora18: boolean;
  hora19: boolean;
  hora20: boolean;
  hora21: boolean;
  hora22: boolean;
}

// Tienen su propia página, que no necesita los datos de las aulas
const SECCIONES_CUENTA = ["ingresar", "registro", "recuperar", "clave", "cuenta", "usuarios"];

const HORAS = Array.from({ length: 15 }, (_, i) => i + 8);

// "2026-10-27" -> "27/10"
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

const hoy = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
};

function App() {
  const [seccion, herramienta, detalle] = useRuta();
  const enHerramientas = seccion == "herramientas";
  const enCuenta = SECCIONES_CUENTA.includes(seccion);
  const cuenta = useCargarCuenta();
  const { usuario } = cuenta;
  const notas = useCargarNotas(usuario);
  const [aulaElegida, setAulaElegida] = useState<aulaSeparadaPorDia | null>(null);
  const [datos, setDatos] = useState<DatosAulas | null>(null);
  const [progreso, setProgreso] = useState<ProgresoCarga | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const [actualizando, setActualizando] = useState<ProgresoCarga | null>(null);
  const [errorActualizar, setErrorActualizar] = useState<string | null>(null);
  const [edificio, setEdificio] = useState<string>("");
  const [diaDelaSemana, setDiaDelaSemana] = useState<string>("");
  const [fecha, setFecha] = useState<string>(hoy());
  const [vista, setVista] = useState<"lista" | "grafo" | "3d">("lista");
  const [hora, setHora] = useState<HorasCheckbox>({
    hora8: false,
    hora9: false,
    hora10: false,
    hora11: false,
    hora12: false,
    hora13: false,
    hora14: false,
    hora15: false,
    hora16: false,
    hora17: false,
    hora18: false,
    hora19: false,
    hora20: false,
    hora21: false,
    hora22: false,
  });

  // Mientras el backend descarga la información responde 503 con el progreso.
  useEffect(() => {
    let cancelado = false;
    let espera: ReturnType<typeof setTimeout>;
    const cargar = async () => {
      try {
        const res = await fetch("/api/aulas");
        const cuerpo = await res.json();
        if (cancelado) return;
        if (res.ok) {
          setDatos(cuerpo);
          return;
        }
        setProgreso(cuerpo);
        if (cuerpo.error && !cuerpo.cargando) {
          setErrorCarga(cuerpo.error);
          return;
        }
      } catch {
        if (cancelado) return;
      }
      espera = setTimeout(cargar, 2000);
    };
    setErrorCarga(null);
    cargar();
    return () => {
      cancelado = true;
      clearTimeout(espera);
    };
  }, [intento]);

  const edificios = useMemo(() => (datos ? obtenerEdificios(datos) : []), [datos]);

  const aulasPorDia = useMemo(
    () => (datos ? armarAulasPorDia(datos, fecha) : []),
    [datos, fecha]
  );

  const aulaReserva = useMemo(() => {
    let reservasFiltradas = aulasPorDia;
    if (edificio != "") reservasFiltradas = filtrarPorEdificio(edificio, reservasFiltradas);
    if (diaDelaSemana != "") reservasFiltradas = filtrarPorDia(diaDelaSemana, reservasFiltradas);
    return filtrarPorHoraCheckbox(hora, reservasFiltradas);
  }, [aulasPorDia, edificio, diaDelaSemana, hora]);

  // El grafo y la vista 3D muestran un solo día: el elegido o, si no hay, el de la fecha.
  // Sin horas marcadas se evalúa la hora actual.
  const diaGrafo = diaDelaSemana || DIAS[(new Date(fecha + "T12:00:00").getDay() + 6) % 7];
  const horasGrafo = useMemo(() => {
    const marcadas = HORAS.filter((h) => hora[`hora${h}` as keyof HorasCheckbox]);
    return marcadas.length > 0 ? marcadas : [Math.min(22, Math.max(8, new Date().getHours()))];
  }, [hora]);
  const aulasGrafo = useMemo(() => {
    const delDia = filtrarPorDia(diaGrafo, aulasPorDia);
    return edificio != "" ? filtrarPorEdificio(edificio, delDia) : delDia;
  }, [aulasPorDia, diaGrafo, edificio]);
  const horarioGrafo = `${diaGrafo} ${diaMes(fechaDelDia(fecha, diaGrafo))} · ${
    Object.values(hora).some(Boolean)
      ? horasGrafo.map((h) => `${h} h`).join(", ")
      : `${horasGrafo[0]} h (hora actual)`
  }`;

  // Pide al backend que vuelva a descargar todo y espera a que termine.
  const actualizar = async () => {
    setErrorActualizar(null);
    try {
      let estado: ProgresoCarga = await (await fetch("/api/actualizar", { method: "POST" })).json();
      setActualizando(estado);
      while (estado.cargando) {
        await new Promise((r) => setTimeout(r, 1500));
        estado = await (await fetch("/api/estado")).json();
        setActualizando(estado);
      }
      if (estado.error) {
        setErrorActualizar(estado.error);
      } else {
        const res = await fetch("/api/aulas");
        if (res.ok) setDatos(await res.json());
      }
    } catch {
      setErrorActualizar("No se pudo conectar con el servidor");
    } finally {
      setActualizando(null);
    }
  };

  const handleHora = (e: ChangeEvent<HTMLInputElement>) => {
    const { name, checked } = e.target;
    setHora((prevState) => ({
      ...prevState,
      [name]: checked,
    }));
  };

  // En la lista, el detalle evalúa solo las horas marcadas
  const horasMarcadas = Object.values(hora).some(Boolean) ? horasGrafo : [];

  const hayFiltros =
    edificio != "" || diaDelaSemana != "" || Object.values(hora).some(Boolean);

  const limpiarFiltros = () => {
    setEdificio("");
    setDiaDelaSemana("");
    setHora((prev) =>
      Object.fromEntries(Object.keys(prev).map((k) => [k, false])) as unknown as HorasCheckbox
    );
  };

  // Se usan en el panel de filtros y en el grafo a pantalla completa
  const selectorHoras = (prefijo: string) => (
    <div className="horas">
      {HORAS.map((h) => (
        <div className="hora" key={h}>
          <input
            type="checkbox"
            name={`hora${h}`}
            id={`${prefijo}hora${h}`}
            checked={hora[`hora${h}` as keyof HorasCheckbox]}
            onChange={handleHora}
          />
          <label htmlFor={`${prefijo}hora${h}`}>{h}</label>
        </div>
      ))}
    </div>
  );

  const leyenda = (
    <ul className={`leyenda ${vista == "3d" ? "leyenda-3d" : ""}`}>
      <li><span className="punto pc-color"></span>Primer Cuatrimestre</li>
      <li><span className="punto sc-color"></span>Segundo Cuatrimestre</li>
      <li><span className="punto anual-color"></span>Anual</li>
      <li><span className="punto semanal-color"></span>Semanal</li>
      <li><span className="punto prestamo-color"></span>Préstamo</li>
      <li><span className="punto libre-color"></span>Libre</li>
    </ul>
  );

  const encabezado = (
    <header className="encabezado">
      <div className="encabezado-contenido">
        <div className="marca">
          <img className="logo" src={logo} alt="" />
          <div>
            <h1>Aula Libre</h1>
            <p className="subtitulo">Disponibilidad de aulas · Universidad Nacional del Sur</p>
          </div>
        </div>
        <nav className="secciones" aria-label="Secciones">
          <a href="#/" aria-current={enHerramientas || enCuenta ? undefined : "page"}>Aulas</a>
          <a href="#/herramientas/notas" aria-current={enHerramientas ? "page" : undefined}>Herramientas</a>
          {usuario && usuario.rol != "usuario" && (
            <a href="#/usuarios" aria-current={seccion == "usuarios" ? "page" : undefined}>
              Usuarios
              {cuenta.pendientes > 0 && (
                <span className="secciones-aviso" title="Cuentas que esperan aprobación">{cuenta.pendientes}</span>
              )}
            </a>
          )}
        </nav>
        {datos && !enCuenta && (
          <div className="estado-datos">
            <span className="actualizado">
              Actualizado el{" "}
              {new Date(datos.actualizado).toLocaleString("es-AR", {
                hour12: false,
                dateStyle: "short",
                timeStyle: "short",
              })}
            </span>
            <button className="boton boton-primario" onClick={actualizar} disabled={actualizando != null}>
              <span className={`icono-actualizar ${actualizando ? "girando" : ""}`} aria-hidden="true">↻</span>
              {actualizando
                ? `Actualizando… ${actualizando.total > 0 ? Math.round((actualizando.hechas / actualizando.total) * 100) : 0}%`
                : "Actualizar"}
            </button>
          </div>
        )}
        {!cuenta.cargando && (
          <a className="enlace-cuenta" href={usuario ? "#/cuenta" : "#/ingresar"} title={usuario ? "Mi cuenta" : undefined}>
            {usuario ? usuario.nombre : "Ingresar"}
          </a>
        )}
      </div>
      {actualizando && actualizando.total > 0 && (
        <div className="barra barra-encabezado">
          <div
            className="barra-relleno"
            style={{ width: `${Math.round((actualizando.hechas / actualizando.total) * 100)}%` }}
          ></div>
        </div>
      )}
    </header>
  );

  if (enCuenta)
    return (
      <ContextoCuenta.Provider value={cuenta}>
        {encabezado}
        <PaginaCuenta seccion={seccion} detalle={herramienta} />
      </ContextoCuenta.Provider>
    );

  if (!datos) {
    const porcentaje =
      progreso && progreso.total > 0
        ? Math.round((progreso.hechas / progreso.total) * 100)
        : 0;
    return (
      <>
        {encabezado}
        <main className="contenido">
          <section className="panel cargando">
            {errorCarga ? (
              <>
                <div className="icono-error" aria-hidden="true">!</div>
                <h2>No se pudo obtener la información de aulas</h2>
                <p className="texto-secundario">{errorCarga}</p>
                <button className="boton boton-primario" onClick={() => setIntento((i) => i + 1)}>
                  Reintentar
                </button>
              </>
            ) : (
              <>
                <div className="spinner" aria-hidden="true"></div>
                <h2>Cargando información de aulas y horarios</h2>
                {progreso && progreso.total > 0 && (
                  <>
                    <div className="barra" role="progressbar" aria-valuenow={porcentaje} aria-valuemin={0} aria-valuemax={100}>
                      <div className="barra-relleno" style={{ width: `${porcentaje}%` }}></div>
                    </div>
                    <p className="texto-secundario">
                      {progreso.hechas} de {progreso.total} consultas · {porcentaje}%
                    </p>
                  </>
                )}
                <p className="texto-secundario">La primera carga puede tardar unos minutos.</p>
              </>
            )}
          </section>
        </main>
      </>
    );
  }

  if (enHerramientas)
    return (
      <ContextoCuenta.Provider value={cuenta}><ContextoNotas.Provider value={notas}>
        {encabezado}
        <Herramientas herramienta={herramienta} detalle={detalle} datos={datos} edificios={edificios} fecha={fecha} />
      </ContextoNotas.Provider></ContextoCuenta.Provider>
    );

  return (
    <ContextoCuenta.Provider value={cuenta}><ContextoNotas.Provider value={notas}>
      {encabezado}
      <main className="contenido">
        {errorActualizar && (
          <div className="aviso-error">No se pudo actualizar: {errorActualizar}</div>
        )}

        <section className="panel filtros">
          <div className="campos">
            <label className="campo">
              <span className="campo-etiqueta">Edificio</span>
              <select name="edificios" id="edificios" value={edificio} onChange={(e) => setEdificio(e.target.value)}>
                <option value="">Todos los edificios</option>
                {edificios.map((edificio, index) => (
                  <option key={"edificio" + index} value={edificio}>
                    {edificio}
                  </option>
                ))}
              </select>
            </label>
            <label className="campo">
              <span className="campo-etiqueta">Día</span>
              <select name="dias" id="dias" value={diaDelaSemana} onChange={(e) => setDiaDelaSemana(e.target.value)}>
                <option value="">Todos los días</option>
                {DIAS.map((dia) => (
                  <option key={dia} value={dia}>{dia}</option>
                ))}
              </select>
            </label>
            <label className="campo">
              <span className="campo-etiqueta">Semana del</span>
              <input type="date" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} />
              <span className="campo-ayuda" title="Solo se cuentan las reservas vigentes en esa semana">
                Del lun {diaMes(fechaDelDia(fecha, "Lunes"))} al dom{" "}
                {diaMes(fechaDelDia(fecha, "Domingo"))}
                {fecha != hoy() && (
                  <button type="button" className="boton-enlace" onClick={() => setFecha(hoy())}>
                    Volver a hoy
                  </button>
                )}
              </span>
            </label>
          </div>

          <div className="campo">
            <span className="campo-etiqueta">Libre en el horario</span>
            {selectorHoras("")}
          </div>
        </section>

        <div className="barra-resultados">
          <span className="resultados">
            {vista != "lista" && (
              <button className="boton boton-secundario" onClick={() => setVista("lista")}>
                Vista de lista
              </button>
            )}
            {vista != "grafo" && (
              <button className="boton boton-secundario" onClick={() => setVista("grafo")}>
                Graph view <span className="beta">beta</span>
              </button>
            )}
            {vista != "3d" && (
              <button className="boton boton-secundario" onClick={() => setVista("3d")}>
                Vista 3D <span className="nuevo">nuevo</span>
              </button>
            )}{" "}
            {vista == "lista" && (
              <>
                <strong>{aulaReserva.length}</strong> {aulaReserva.length == 1 ? "resultado" : "resultados"}
              </>
            )}
            {hayFiltros && (
              <button className="boton-enlace" onClick={limpiarFiltros}>Limpiar filtros</button>
            )}
          </span>
          {leyenda}
        </div>

        {vista == "3d" ? (
          <Suspense fallback={<section className="panel vacio texto-secundario">Cargando la vista 3D…</section>}>
            <Vista3D
              todas={datos.aulas}
              aulas={aulasGrafo}
              edificio={edificio}
              reservas={datos.reservas}
              horas={horasGrafo}
              descripcionHorario={horarioGrafo}
              selectorHoras={selectorHoras("completo-")}
              leyenda={leyenda}
            />
          </Suspense>
        ) : vista == "grafo" ? (
          <GrafoAulas
            aulas={aulasGrafo}
            reservas={datos.reservas}
            horas={horasGrafo}
            descripcionHorario={horarioGrafo}
            selectorHoras={selectorHoras("completo-")}
            leyenda={leyenda}
          />
        ) : aulaReserva.length == 0 ? (
          <section className="panel vacio">
            <h2>No hay aulas que cumplan con los filtros</h2>
            <p className="texto-secundario">Probá con otro edificio, día u horario.</p>
          </section>
        ) : (
          <section className="grilla">
            {aulaReserva.map((aula: aulaSeparadaPorDia) => (
              <article
                key={`${aula.id}|${aula.diaDeLaSemana}`}
                className="aula-card"
                onClick={() => setAulaElegida(aula)}
              >
                <div className="aula-cabecera">
                  <div className="aula-datos">
                    <h3 className="aula-nombre">
                      {/* El click sube a la tarjeta; el botón permite abrirla con el teclado */}
                      <button type="button" className="aula-abrir">{aula.aula}</button>
                      <IconoNota cantidad={notas.porAula.get(aula.id)?.length ?? 0} />
                    </h3>
                    <p className="aula-edificio">{aula.edificio}</p>
                    {aula.descripcion && aula.descripcion != "-" && (
                      <p className="aula-descripcion" title={corregirMayusculas(aula.descripcion)}>
                        {corregirMayusculas(aula.descripcion)}
                      </p>
                    )}
                  </div>
                  <div className="aula-etiquetas">
                    <span className="etiqueta etiqueta-dia">
                      {aula.diaDeLaSemana} {diaMes(aula.fecha)}
                    </span>
                    <span className="etiqueta" title="Capacidad">
                      {aula.capacidad ? `${aula.capacidad} personas` : "Sin capacidad"}
                    </span>
                  </div>
                </div>

                <div className="linea-horas">
                  {aula.diaReservaArray.map((reserva: PeriodoReserva, index) =>
                    index > 7 &&
                    index < 23 && (
                      <div
                        key={"reserva" + index}
                        className={`cuadro ${reserva.reservado ? claseDePeriodo(reserva.periodo) : "libre-color"}`}
                        title={
                          reserva.reservado
                            ? `${index}:00 · ${reserva.periodo}: ${reserva.materia}`
                            : `${index}:00 · Libre`
                        }
                      >
                        {index}
                      </div>
                    )
                  )}
                </div>
              </article>
            ))}
          </section>
        )}
        {aulaElegida && vista == "lista" && (
          <ModalAula
            aula={aulaElegida}
            reservas={datos.reservas}
            horas={horasMarcadas}
            onCerrar={() => setAulaElegida(null)}
          />
        )}
      </main>
    </ContextoNotas.Provider></ContextoCuenta.Provider>
  );
}

export default App;
