import { useMemo, useState } from "react";
import { armarAulasPorDia, DatosAulas, fechaDelDia, filtrarPorEdificio } from "../../models/aula.model.ts";
import { calcularEstadisticas, DIAS_ANALIZADOS, HORAS_ANALIZADAS } from "../../models/estadisticas.model.ts";

const porcentaje = (valor: number) => `${Math.round(valor * 100)}%`;
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
// Cinco pasos de un mismo azul, de menos a más
const PASOS = [0, 0.15, 0.3, 0.45, 0.6];
const paso = (valor: number) => PASOS.filter((p) => valor >= p).length;

interface Props {
  datos: DatosAulas;
  edificios: string[];
  fechaInicial: string;
}

function Estadisticas({ datos, edificios, fechaInicial }: Props) {
  const [fecha, setFecha] = useState(fechaInicial);
  const [edificio, setEdificio] = useState("");
  const [orden, setOrden] = useState<"mas" | "menos">("mas");

  const aulasPorDia = useMemo(() => armarAulasPorDia(datos, fecha), [datos, fecha]);
  const e = useMemo(
    () => calcularEstadisticas(edificio ? filtrarPorEdificio(edificio, aulasPorDia) : aulasPorDia),
    [aulasPorDia, edificio]
  );
  const maximoEdificio = Math.max(...e.edificios.map((x) => x.ocupacion), 0.01);
  const ranking = [...e.aulas]
    .sort((a, b) => (orden == "mas" ? b.horas - a.horas : a.horas - b.horas) || a.aula.localeCompare(b.aula, "es", { numeric: true }))
    .slice(0, 10);

  return (
    <>
      <section className="panel notas-filtros">
        <label className="campo">
          <span className="campo-etiqueta">Edificio</span>
          <select value={edificio} onChange={(x) => setEdificio(x.target.value)}>
            <option value="">Todos los edificios</option>
            {edificios.filter((x) => !/^VIRTUAL/i.test(x)).map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </label>
        <label className="campo">
          <span className="campo-etiqueta">Semana del</span>
          <input type="date" value={fecha} onChange={(x) => x.target.value && setFecha(x.target.value)} />
          <span className="campo-ayuda">
            Del lun {diaMes(fechaDelDia(fecha, "Lunes"))} al sáb {diaMes(fechaDelDia(fecha, "Sábado"))}
          </span>
        </label>
      </section>

      <dl className="est-resumen">
        <div className="panel">
          <dt>Ocupación de lunes a viernes</dt>
          <dd>{porcentaje(e.ocupacion)}</dd>
        </div>
        <div className="panel">
          <dt>Horario más ocupado</dt>
          <dd>{e.pico ? `${e.pico.dia} ${e.pico.hora} h` : "Sin reservas"}</dd>
          {e.pico && <p className="texto-secundario">{porcentaje(e.pico.ocupacion)} de las aulas ocupadas</p>}
        </div>
        <div className="panel">
          <dt>Aulas sin reservas de lunes a viernes</dt>
          <dd>{e.sinUso} <small>de {e.aulas.length}</small></dd>
        </div>
      </dl>

      <section className="panel est-bloque">
        <h2>Aulas ocupadas por día y hora</h2>
        <div className="est-desplazable" tabIndex={0} role="group" aria-label="Tabla de ocupación por día y hora">
          <table className="est-mapa">
            <thead>
              <tr>
                <td></td>
                {HORAS_ANALIZADAS.map((h) => <th key={h} scope="col">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {DIAS_ANALIZADOS.map((dia) => (
                <tr key={dia}>
                  <th scope="row">{dia}</th>
                  {e.porHora[dia].map((valor, i) => (
                    <td
                      key={i}
                      className={`paso-${paso(valor)}`}
                      title={`${dia} ${HORAS_ANALIZADAS[i]} h: ${porcentaje(valor)} de las aulas ocupadas`}
                    >
                      {Math.round(valor * 100)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="est-escala" aria-label="Escala de color">
          {PASOS.map((p, i) => (
            <li key={p}>
              <span className={`paso-${i + 1}`}></span>
              {i == PASOS.length - 1 ? `${p * 100}% o más` : `${p * 100}–${Math.round(PASOS[i + 1] * 100) - 1}%`}
            </li>
          ))}
        </ul>
      </section>

      <div className="est-columnas">
        <section className="panel est-bloque">
          <h2>Ocupación por edificio</h2>
          <ul className="est-barras">
            {e.edificios.map((x) => (
              <li key={x.edificio} title={`${x.edificio}: ${porcentaje(x.ocupacion)} de ocupación en ${x.aulas} aulas`}>
                <span className="est-nombre">{x.edificio}</span>
                <span className="est-valor">{porcentaje(x.ocupacion)}</span>
                <span className="est-riel">
                  <span style={{ width: `${(x.ocupacion / maximoEdificio) * 100}%` }}></span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel est-bloque">
          <div className="est-titulo">
            <h2>{orden == "mas" ? "Aulas más usadas" : "Aulas menos usadas"}</h2>
            <div className="segmentado" role="group" aria-label="Orden">
              <button className={orden == "mas" ? "activo" : ""} aria-pressed={orden == "mas"} onClick={() => setOrden("mas")}>
                Más
              </button>
              <button className={orden == "menos" ? "activo" : ""} aria-pressed={orden == "menos"} onClick={() => setOrden("menos")}>
                Menos
              </button>
            </div>
          </div>
          <table className="est-ranking">
            <thead>
              <tr>
                <th scope="col">Aula</th>
                <th scope="col">Capacidad</th>
                <th scope="col">Horas por semana</th>
              </tr>
            </thead>
            <tbody>
              {ranking.map((a) => (
                <tr key={a.id}>
                  <td>
                    {a.aula}
                    <span className="aula-edificio">{a.edificio}</span>
                  </td>
                  <td>{a.capacidad || "–"}</td>
                  <td>{a.horas}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <p className="texto-secundario">
        Se cuentan las horas reservadas de 8 a 23, según el sitio de la UNS. No incluye aulas virtuales ni equipos móviles.
      </p>
    </>
  );
}

export default Estadisticas;
