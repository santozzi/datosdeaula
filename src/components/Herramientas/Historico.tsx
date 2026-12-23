import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Aula, corregirMayusculas, DIAS } from "../../models/aula.model.ts";
import {
  AnioHistorico,
  FilaReserva,
  filtrarHistorico,
  FiltrosHistorico,
  ResumenHistorico,
} from "../../models/historico.model.ts";

const POR_PAGINA = 30;
const SIN_FILTROS: FiltrosHistorico = { edificioId: "", aulaId: "", dia: "", busqueda: "" };
const numero = (n: number) => Math.round(n).toLocaleString("es-AR");
const fecha = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : "");
const fechas = (r: FilaReserva) => (r.desde == r.hasta ? fecha(r.desde) : `${fecha(r.desde)} al ${fecha(r.hasta)}`);

function Historico({ aulas }: { aulas: Aula[] }) {
  const [resumen, setResumen] = useState<ResumenHistorico | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const [elegido, setElegido] = useState<number | null>(null);
  const [datos, setDatos] = useState<AnioHistorico | null>(null);
  const [filtros, setFiltros] = useState(SIN_FILTROS);
  const [agrupar, setAgrupar] = useState<"docente" | "reserva">("docente");
  const [paginas, setPaginas] = useState(1);

  // Mientras el servidor baja años anteriores se consulta el avance
  useEffect(() => {
    let cancelado = false;
    let espera: ReturnType<typeof setTimeout>;
    const consultar = async () => {
      try {
        const res = await fetch("/api/historico");
        if (!res.ok) throw new Error();
        const nuevo: ResumenHistorico = await res.json();
        if (cancelado) return;
        setResumen(nuevo);
        setError(null);
        if (nuevo.descargando) espera = setTimeout(consultar, 5000);
      } catch {
        if (!cancelado) setError("No se pudo cargar el histórico");
      }
    };
    consultar();
    return () => {
      cancelado = true;
      clearTimeout(espera);
    };
  }, [intento]);

  const anio = elegido ?? resumen?.anios[resumen.anios.length - 1]?.anio ?? null;
  const actualizado = resumen?.anios.find((a) => a.anio == anio)?.actualizado;

  useEffect(() => {
    if (anio == null) return;
    const control = new AbortController();
    setDatos(null);
    fetch(`/api/historico/${anio}`, { signal: control.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then(setDatos)
      .catch(() => !control.signal.aborted && setError("No se pudo cargar ese año"));
    return () => control.abort();
  }, [anio, actualizado, intento]);

  const cambiar = (cambio: Partial<FiltrosHistorico>) => {
    setFiltros((f) => ({ ...f, ...cambio }));
    setPaginas(1);
  };

  // Escribir en el buscador no espera a que se recalcule la tabla
  const aplicados = useDeferredValue(filtros);
  const resultado = useMemo(
    () => (datos ? filtrarHistorico(datos, aulas, aplicados) : null),
    [datos, aulas, aplicados]
  );

  const edificios = useMemo(() => [...new Map(aulas.map((a) => [a.edificioId, a.edificio]))], [aulas]);
  const aulasDelEdificio = aulas
    .filter((a) => a.edificioId == filtros.edificioId)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { numeric: true }));

  if (error)
    return (
      <section className="panel vacio">
        <h2>{error}</h2>
        <button className="boton boton-primario" onClick={() => { setError(null); setIntento((i) => i + 1); }}>Reintentar</button>
      </section>
    );
  if (!resumen) return <section className="panel vacio texto-secundario">Cargando el histórico…</section>;

  const { descargando } = resumen;
  const avance = descargando && (
    <p className="texto-secundario" role="status">
      Descargando {descargando.anio} del sitio de la UNS
      {descargando.total > 0 && ` (${Math.round((descargando.hechas / descargando.total) * 100)}%)`}. Los demás años
      van apareciendo solos.
    </p>
  );
  if (anio == null)
    return (
      <section className="panel vacio">
        <h2>Todavía no hay años descargados</h2>
        {avance}
      </section>
    );

  const porAnio = resumen.anios.map((a) => ({
    anio: a.anio,
    horas: Object.entries(a.horasPorAula).reduce((suma, [clave, horas]) => {
      const [edificioId, aulaId] = clave.split("|");
      const entra =
        (filtros.edificioId == "" || edificioId == filtros.edificioId) && (filtros.aulaId == "" || aulaId == filtros.aulaId);
      return entra ? suma + horas : suma;
    }, 0),
  }));
  const maximo = Math.max(...porAnio.map((a) => a.horas), 1);
  const lista = agrupar == "docente" ? resultado?.docentes : resultado?.reservas;
  const visibles = paginas * POR_PAGINA;

  return (
    <>
      <section className="panel his-filtros">
        <label className="campo">
          <span className="campo-etiqueta">Año</span>
          <select value={anio} onChange={(e) => { setElegido(Number(e.target.value)); setPaginas(1); }}>
            {[...resumen.anios].reverse().map((a) => <option key={a.anio} value={a.anio}>{a.anio}</option>)}
          </select>
        </label>
        <label className="campo">
          <span className="campo-etiqueta">Edificio</span>
          <select value={filtros.edificioId} onChange={(e) => cambiar({ edificioId: e.target.value, aulaId: "" })}>
            <option value="">Todos los edificios</option>
            {edificios.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
          </select>
        </label>
        <label className="campo">
          <span className="campo-etiqueta">Aula</span>
          <select value={filtros.aulaId} disabled={filtros.edificioId == ""} onChange={(e) => cambiar({ aulaId: e.target.value })}>
            <option value="">{filtros.edificioId == "" ? "Elegí un edificio" : "Todas las aulas"}</option>
            {aulasDelEdificio.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </select>
        </label>
        <label className="campo">
          <span className="campo-etiqueta">Día</span>
          <select value={filtros.dia} onChange={(e) => cambiar({ dia: e.target.value })}>
            <option value="">Todos los días</option>
            {DIAS.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </label>
        <label className="campo his-buscar">
          <span className="campo-etiqueta">Buscar</span>
          <input
            type="search"
            placeholder="Docente, materia o comisión"
            value={filtros.busqueda}
            onChange={(e) => cambiar({ busqueda: e.target.value })}
          />
        </label>
      </section>

      <section className="panel est-bloque">
        <h2>Horas reservadas por año</h2>
        <div className="his-columnas">
          {porAnio.map((a) => (
            <button
              key={a.anio}
              className={a.anio == anio ? "activo" : ""}
              aria-pressed={a.anio == anio}
              title={`${a.anio}: ${numero(a.horas)} horas reservadas`}
              aria-label={`${a.anio}: ${numero(a.horas)} horas reservadas`}
              onClick={() => { setElegido(a.anio); setPaginas(1); }}
            >
              <span className="his-valor">{numero(a.horas)}</span>
              <span className="his-columna" style={{ height: `${(a.horas / maximo) * 130}px` }}></span>
              <span className="his-anio">{a.anio}</span>
            </button>
          ))}
        </div>
        <p className="texto-secundario">
          Suma de las horas de todas las aulas del filtro de edificio y aula. Elegí un año para ver su detalle.
        </p>
        {avance}
      </section>

      <section className="panel est-bloque">
        <div className="est-titulo">
          <h2>{agrupar == "docente" ? `Docentes en ${anio}` : `Reservas en ${anio}`}</h2>
          <div className="segmentado" role="group" aria-label="Agrupar">
            <button className={agrupar == "docente" ? "activo" : ""} aria-pressed={agrupar == "docente"} onClick={() => { setAgrupar("docente"); setPaginas(1); }}>
              Por docente
            </button>
            <button className={agrupar == "reserva" ? "activo" : ""} aria-pressed={agrupar == "reserva"} onClick={() => { setAgrupar("reserva"); setPaginas(1); }}>
              Por horario
            </button>
          </div>
        </div>

        {!resultado || !lista ? (
          <p className="texto-secundario">Cargando {anio}…</p>
        ) : (
          <>
            <p className="texto-secundario" role="status">
              {numero(resultado.docentes.length)} docentes · {numero(resultado.reservas.length)} reservas
            </p>
            {lista.length == 0 ? (
              <p>Nada coincide con los filtros.</p>
            ) : agrupar == "docente" ? (
              <ul className="his-docentes">
                {resultado.docentes.slice(0, visibles).map((d) => (
                  <li key={d.nombre}>
                    <details>
                      <summary>
                        <span className="his-nombre">{d.nombre}</span>
                        <span className="texto-secundario">
                          {[...new Set(d.reservas.map((r) => r.dia))].join(", ")} · {numero(d.horas)} h reservadas
                        </span>
                      </summary>
                      <TablaReservas filas={d.reservas} />
                    </details>
                  </li>
                ))}
              </ul>
            ) : (
              <TablaReservas filas={resultado.reservas.slice(0, visibles)} conDocentes />
            )}
            {lista.length > visibles && (
              <button className="boton boton-secundario his-mas" onClick={() => setPaginas((p) => p + 1)}>
                Mostrar más ({numero(lista.length - visibles)})
              </button>
            )}
          </>
        )}
      </section>

      <p className="texto-secundario">
        Los docentes son los asignados a cada comisión según la UNS: puede haber varios por reserva y no indica quién hizo
        el pedido ni quién dio cada clase. Las horas suman todas las reservas de sus comisiones, aunque coincidan en horario. La excepción son los préstamos, donde figura quien lo solicitó; la UNS solo publica los recientes.
      </p>
    </>
  );
}

function TablaReservas({ filas, conDocentes = false }: { filas: FilaReserva[]; conDocentes?: boolean }) {
  return (
    <div className="est-desplazable" tabIndex={0} role="group" aria-label="Tabla de reservas">
      <table className="his-tabla">
        <thead>
          <tr>
            <th scope="col">Día y horario</th>
            <th scope="col">Aula</th>
            <th scope="col">Materia</th>
            {conDocentes && <th scope="col">Docentes</th>}
            <th scope="col">Período</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((r) => (
            <tr key={r.clave}>
              <td className="his-horario">
                {r.dia}
                <span>{r.horario}</span>
              </td>
              <td>
                {r.aula}
                <span className="aula-edificio">{r.edificio}</span>
              </td>
              <td>
                {corregirMayusculas(r.materia)}
                {r.comision && <span className="his-detalle">Comisión {r.comision}</span>}
              </td>
              {conDocentes && <td>{r.docentes.length > 0 ? r.docentes.join(" · ") : "Sin datos"}</td>}
              <td>
                {r.periodo}
                <span className="his-detalle">{fechas(r)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default Historico;
