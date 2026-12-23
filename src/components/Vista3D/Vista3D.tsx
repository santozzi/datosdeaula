import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import "./css/styles.css";
import { Aula, aulaSeparadaPorDia, claseDePeriodo, nombreCorto, Reserva } from "../../models/aula.model.ts";
import { Campus, nombrePiso } from "../../models/campus.model.ts";
import { usePantallaCompleta } from "../../hooks/usePantallaCompleta.ts";
import { useNotas } from "../../hooks/useNotas.ts";
import { ModalAula } from "../GrafoAulas";
import { Escena, EstadoAula, Foco } from "./escena.ts";

interface Props {
  // Todas las aulas que existen, y las del día ya filtradas por edificio
  todas: Aula[];
  aulas: aulaSeparadaPorDia[];
  // Edificio elegido en el filtro ("" = todos)
  edificio: string;
  reservas: Reserva[];
  horas: number[];
  descripcionHorario: string;
  selectorHoras: ReactNode;
  leyenda: ReactNode;
}

const VARIABLE_DE_CLASE: Record<string, string> = {
  "pc-color": "--pc",
  "sc-color": "--sc",
  "anual-color": "--anual",
  "semanal-color": "--semanal",
  "prestamo-color": "--prestamo",
  "otro-color": "--otro",
};

function Vista3D({ todas, aulas, edificio, reservas, horas, descripcionHorario, selectorHoras, leyenda }: Props) {
  const [campus, setCampus] = useState<Campus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const [soloLibres, setSoloLibres] = useState(false);
  const [foco, setFoco] = useState<Foco>({ tipo: "todo" });
  const [seleccionada, setSeleccionada] = useState<string | null>(null);
  const { porAula } = useNotas();
  const panel = useRef<HTMLElement>(null);
  const contenedor = useRef<HTMLDivElement>(null);
  const escena = useRef<Escena | null>(null);
  const { completo, entrar, salir } = usePantallaCompleta(panel, seleccionada != null);

  useEffect(() => {
    const control = new AbortController();
    setError(null);
    fetch("/api/modelo/v1/campus.json", { signal: control.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(setCampus)
      .catch(() => !control.signal.aborted && setError("No se pudo cargar el modelo de la universidad"));
    return () => control.abort();
  }, [intento]);

  const estados = useMemo(() => {
    const estilo = getComputedStyle(document.documentElement);
    const color = (variable: string) => estilo.getPropertyValue(variable).trim();
    return new Map(
      aulas.map((aula): [string, EstadoAula] => {
        const ocupada = horas.find((h) => aula.diaReservaArray[h]?.reservado);
        const reserva = ocupada === undefined ? null : aula.diaReservaArray[ocupada];
        const capacidad = aula.capacidad ? `${aula.capacidad} personas · ` : "";
        return [
          aula.id,
          {
            nombre: nombreCorto(aula.aula),
            libre: !reserva,
            notas: porAula.get(aula.id)?.length ?? 0,
            color: color(reserva ? VARIABLE_DE_CLASE[claseDePeriodo(reserva.periodo)] : "--libre-3d"),
            detalle: capacidad + (reserva ? `Ocupada (${reserva.periodo})` : "Libre"),
          },
        ];
      })
    );
  }, [aulas, horas, porAula]);

  // La escena se arma una sola vez por modelo y lista de aulas
  useEffect(() => {
    if (!campus || !contenedor.current) return;
    try {
      escena.current = new Escena(contenedor.current, campus, todas, {
        alElegirAula: setSeleccionada,
        alEnfocar: setFoco,
      });
    } catch {
      setError("Este navegador no pudo iniciar los gráficos 3D (WebGL)");
      return;
    }
    return () => {
      escena.current?.destruir();
      escena.current = null;
    };
  }, [campus, todas]);

  useEffect(() => {
    escena.current?.actualizar(estados, soloLibres);
  }, [estados, soloLibres, campus, todas]);

  useEffect(() => {
    escena.current?.enfocar(foco);
  }, [foco, campus, todas]);

  // El filtro de edificio también mueve la cámara
  useEffect(() => {
    const codigo = edificio != "" && todas.find((a) => a.edificio == edificio)?.edificioId;
    setFoco(codigo ? { tipo: "edificio", codigo } : { tipo: "todo" });
  }, [edificio, todas]);

  const libres = aulas.filter((a) => estados.get(a.id)!.libre);
  const capacidadLibre = libres.reduce((s, a) => s + (a.capacidad ?? 0), 0);
  const aulaElegida = aulas.find((a) => a.id == seleccionada);
  const sinModelo = campus
    ? aulas.filter((a) => !campus.edificios.some((e) => a.id.startsWith(`${e.codigo}|`))).length
    : 0;
  const edificioEnFoco = foco.tipo == "edificio" ? campus?.edificios.find((e) => e.codigo == foco.codigo) : undefined;
  const pisos = [
    ...new Set(
      edificioEnFoco?.aulas
        .filter((a) => a.piso != null && (foco.tipo != "edificio" || !foco.parte || a.parte == foco.parte))
        .map((a) => a.piso!)
    ),
  ].sort((a, b) => a - b);
  const sectorActivo = foco.tipo == "sector" ? foco.id : edificioEnFoco?.sector;

  return (
    <section ref={panel} className={`panel grafo vista-3d ${completo ? "grafo-completo" : ""}`}>
      <div className="grafo-barra">
        <div className="grafo-resumen">
          <span className="grafo-horario">{descripcionHorario}</span>
          <span className="texto-secundario">
            <strong className="grafo-libres">{libres.length}</strong> de {aulas.length} aulas libres ·
            capacidad libre {capacidadLibre.toLocaleString("es-AR")} personas
          </span>
        </div>
        <div className="grafo-controles">
          <div className="segmentado" role="group" aria-label="Aulas a mostrar">
            <button className={soloLibres ? "activo" : ""} aria-pressed={soloLibres} onClick={() => setSoloLibres(true)}>
              Solo libres
            </button>
            <button className={!soloLibres ? "activo" : ""} aria-pressed={!soloLibres} onClick={() => setSoloLibres(false)}>
              Todas
            </button>
          </div>
          <div className="segmentado" role="group" aria-label="Zoom">
            <button onClick={() => escena.current?.zoom(1 / 1.3)} aria-label="Alejar">−</button>
            <button onClick={() => escena.current?.zoom(1.3)} aria-label="Acercar">+</button>
          </div>
          <button className="v3d-boton" onClick={completo ? salir : entrar}>
            {completo ? "Salir de pantalla completa" : "Pantalla completa"}
          </button>
        </div>
      </div>

      {completo && (
        <div className="grafo-filtros-completo">
          {selectorHoras}
          {leyenda}
        </div>
      )}

      {campus && !error && (
        <div className="v3d-sectores" role="group" aria-label="Sector de la universidad">
          <button className={foco.tipo == "todo" ? "activo" : ""} onClick={() => setFoco({ tipo: "todo" })}>
            Toda la universidad
          </button>
          {campus.sectores.map((s) => (
            <button key={s.id} className={sectorActivo == s.id ? "activo" : ""} onClick={() => setFoco({ tipo: "sector", id: s.id })}>
              {s.nombre}
            </button>
          ))}
        </div>
      )}

      <div className="grafo-lienzo v3d-lienzo">
        {foco.tipo == "edificio" && pisos.length > 1 && (
          <div className="v3d-pisos" role="group" aria-label="Piso">
            {[...pisos].reverse().map((p) => (
              <button key={p} className={foco.piso == p ? "activo" : ""} onClick={() => setFoco({ ...foco, piso: p })}>
                {nombrePiso(p)}
              </button>
            ))}
            <button className={foco.piso == undefined ? "activo" : ""} onClick={() => setFoco({ ...foco, piso: undefined })}>
              Todos los pisos
            </button>
          </div>
        )}
        {error ? (
          <div className="grafo-vacio v3d-aviso">
            <p>{error}</p>
            <button className="boton boton-primario" onClick={() => setIntento((i) => i + 1)}>Reintentar</button>
          </div>
        ) : (
          !campus && <div className="grafo-vacio texto-secundario">Cargando el modelo…</div>
        )}
        <div className="v3d-escena" ref={contenedor} hidden={!campus || error != null}></div>
      </div>

      <p className="v3d-notas">
        Arrastrá para girar · botón derecho o dos dedos para moverte · rueda o pellizco para zoom · click en un
        edificio para abrir sus pisos y en un aula para ver sus reservas.
        <br />
        Los edificios tienen su forma real; la ubicación de cada aula adentro es orientativa.
        {edificioEnFoco?.ubicacion == "aproximada" && " La ubicación de este edificio es aproximada."}
        {sinModelo > 0 && ` ${sinModelo} aulas son de edificios que el modelo todavía no tiene.`} Mapa ©{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>
      </p>

      {aulaElegida && (
        <ModalAula aula={aulaElegida} reservas={reservas} horas={horas} onCerrar={() => setSeleccionada(null)} />
      )}
    </section>
  );
}

export default Vista3D;
