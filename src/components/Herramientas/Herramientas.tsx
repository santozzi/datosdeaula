import "./css/styles.css";
import { useCuenta } from "../../hooks/useCuenta.ts";
import { useNotas } from "../../hooks/useNotas.ts";
import { DatosAulas } from "../../models/aula.model.ts";
import Estadisticas from "./Estadisticas.tsx";
import Historico from "./Historico.tsx";
import ListaNotas from "./ListaNotas.tsx";

interface Props {
  herramienta: string | undefined;
  // Subsección: #/herramientas/estadisticas/historico
  detalle: string | undefined;
  datos: DatosAulas;
  edificios: string[];
  fecha: string;
}

function Herramientas({ herramienta, detalle, datos, edificios, fecha }: Props) {
  const { usuario, cargando } = useCuenta();
  const { notas } = useNotas();
  const activa = herramienta == "estadisticas" ? "estadisticas" : "notas";

  return (
    <main className="contenido">
      <nav className="herramientas-menu" aria-label="Herramientas">
        <a href="#/herramientas/notas" aria-current={activa == "notas" ? "page" : undefined}>
          Notas {notas && notas.length > 0 && <span className="beta">{notas.length}</span>}
        </a>
        <a href="#/herramientas/estadisticas" aria-current={activa == "estadisticas" ? "page" : undefined}>
          Estadísticas
        </a>
      </nav>
      {activa == "notas" ? (
        <ListaNotas aulas={datos.aulas} />
      ) : (
        <>
          <nav className="segmentado est-periodo" aria-label="Período">
            <a href="#/herramientas/estadisticas" aria-current={detalle == "historico" ? undefined : "page"}>Semana</a>
            <a href="#/herramientas/estadisticas/historico" aria-current={detalle == "historico" ? "page" : undefined}>
              Histórico y docentes
            </a>
          </nav>
          {detalle == "historico" && !usuario ? (
            <section className="panel vacio">
              {cargando ? (
                <p className="texto-secundario">Cargando…</p>
              ) : (
                <>
                  <h2>Ingresá para ver el histórico</h2>
                  <p className="texto-secundario">El histórico con los docentes es solo para quienes tienen cuenta.</p>
                  <a className="boton boton-primario" href="#/ingresar">Ingresar</a>
                </>
              )}
            </section>
          ) : detalle == "historico" ? (
            <Historico aulas={datos.aulas} />
          ) : (
            <Estadisticas datos={datos} edificios={edificios} fechaInicial={fecha} />
          )}
        </>
      )}
    </main>
  );
}

export default Herramientas;
