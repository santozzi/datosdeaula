import { PointerEvent as ReactPointerEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import "./css/styles.css";
import { aulaSeparadaPorDia, corregirMayusculas, Reserva } from "../../models/aula.model.ts";

interface Props {
  // Aulas del día a mostrar (ya filtradas por edificio)
  aulas: aulaSeparadaPorDia[];
  reservas: Reserva[];
  // Horas que se evalúan: un aula está libre si no tiene reservas en ninguna
  horas: number[];
  descripcionHorario: string;
  // Se muestran arriba del grafo en pantalla completa
  selectorHoras: ReactNode;
  leyenda: ReactNode;
}

interface NodoAula {
  aula: aulaSeparadaPorDia;
  x: number;
  y: number;
  r: number;
  libre: boolean;
  periodo: string;
}

interface Cluster {
  edificio: string;
  x: number;
  y: number;
  radio: number;
  libres: number;
  total: number;
  capacidadLibre: number;
  nodos: NodoAula[];
}

const R_EDIFICIO = 34;
const ANILLO_INICIAL = 110;
const PASO_ANILLO = 58;
const SEPARACION = 52;
const MARGEN = 40;

const COLOR_PERIODO: Record<string, { fondo: string; texto: string }> = {
  "Primer Cuatrimestre": { fondo: "var(--pc)", texto: "#4a3a00" },
  "Segundo Cuatrimestre": { fondo: "var(--sc)", texto: "#fff" },
  Anual: { fondo: "var(--anual)", texto: "#fff" },
  Semanal: { fondo: "var(--semanal)", texto: "#fff" },
  Préstamo: { fondo: "var(--prestamo)", texto: "#fff" },
};
const COLOR_OTRO = { fondo: "var(--otro)", texto: "#fff" };

// El tamaño del nodo crece con la capacidad (hasta 300 personas)
const radioAula = (capacidad: number | null) =>
  11 + 9 * Math.sqrt(Math.min(capacidad ?? 0, 300) / 300);

// "101(ex-60 AB)-Exclusivo IQ" -> "101"
const nombreCorto = (nombre: string) => {
  const corto = nombre.split(/\s*\(|\s*-\s*Exclusivo/i)[0].trim() || nombre;
  return corto.length > 10 ? corto.slice(0, 9) + "…" : corto;
};

const recortar = (texto: string, max: number) =>
  texto.length > max ? texto.slice(0, max - 1) + "…" : texto;

const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

// Franjas horarias que ocupa una reserva (08:00 a 09:30 ocupa las de las 8 y las 9)
const horasDeReserva = (reserva: Reserva) => {
  const [hi] = reserva.inicio.split(":").map(Number);
  const [hf, mf] = reserva.fin.split(":").map(Number);
  const ultima = mf > 0 ? hf : hf - 1;
  return { desde: hi, hasta: ultima };
};

// Posiciones de las aulas en anillos concéntricos alrededor del edificio
const posicionesEnAnillos = (cantidad: number) => {
  const posiciones: [number, number][] = [];
  let anillo = 0;
  while (posiciones.length < cantidad) {
    const r = ANILLO_INICIAL + anillo * PASO_ANILLO;
    const capacidad = Math.floor((2 * Math.PI * r) / SEPARACION);
    const enEste = Math.min(capacidad, cantidad - posiciones.length);
    const desfase = anillo % 2 ? Math.PI / enEste : 0;
    for (let i = 0; i < enEste; i++) {
      const angulo = -Math.PI / 2 + desfase + (2 * Math.PI * i) / enEste;
      posiciones.push([r * Math.cos(angulo), r * Math.sin(angulo)]);
    }
    anillo++;
  }
  const radio =
    cantidad > 0 ? ANILLO_INICIAL + (anillo - 1) * PASO_ANILLO + 45 : R_EDIFICIO + 50;
  return { posiciones, radio };
};

// El edificio más grande va en el centro y el resto en un círculo a su alrededor
const armarClusters = (
  aulas: aulaSeparadaPorDia[],
  horas: number[],
  soloLibres: boolean
) => {
  const porEdificio = new Map<string, aulaSeparadaPorDia[]>();
  aulas.forEach((aula) => {
    if (!porEdificio.has(aula.edificio)) porEdificio.set(aula.edificio, []);
    porEdificio.get(aula.edificio)!.push(aula);
  });

  const clusters: Cluster[] = [...porEdificio.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "es"))
    .map(([edificio, lista]) => {
      const evaluadas = lista
        .map((aula) => {
          const ocupada = horas.find((h) => aula.diaReservaArray[h]?.reservado);
          return {
            aula,
            libre: ocupada === undefined,
            periodo: ocupada === undefined ? "" : aula.diaReservaArray[ocupada].periodo,
          };
        })
        .sort((a, b) => a.aula.aula.localeCompare(b.aula.aula, "es", { numeric: true }));
      const visibles = soloLibres ? evaluadas.filter((e) => e.libre) : evaluadas;
      const { posiciones, radio } = posicionesEnAnillos(visibles.length);
      const libres = evaluadas.filter((e) => e.libre);
      return {
        edificio,
        x: 0,
        y: 0,
        radio,
        libres: libres.length,
        total: evaluadas.length,
        capacidadLibre: libres.reduce((s, e) => s + (e.aula.capacidad ?? 0), 0),
        nodos: visibles.map((e, i) => ({
          ...e,
          x: posiciones[i][0],
          y: posiciones[i][1],
          r: radioAula(e.aula.capacidad),
        })),
      };
    });

  if (clusters.length > 1) {
    const [centro, ...resto] = [...clusters].sort((a, b) => b.nodos.length - a.nodos.length);
    const perimetro = resto.reduce((s, c) => s + 2 * c.radio + MARGEN, 0);
    const maxResto = Math.max(...resto.map((c) => c.radio));
    const R = Math.max(centro.radio + maxResto + MARGEN, perimetro / (2 * Math.PI));
    let angulo = -Math.PI / 2;
    resto.forEach((c) => {
      const paso = ((2 * c.radio + MARGEN) / perimetro) * 2 * Math.PI;
      angulo += paso / 2;
      c.x = R * Math.cos(angulo);
      c.y = R * Math.sin(angulo);
      angulo += paso / 2;
    });
  }

  const minX = Math.min(...clusters.map((c) => c.x - c.radio)) - MARGEN;
  const minY = Math.min(...clusters.map((c) => c.y - c.radio)) - MARGEN;
  const maxX = Math.max(...clusters.map((c) => c.x + c.radio)) + MARGEN;
  const maxY = Math.max(...clusters.map((c) => c.y + c.radio)) + MARGEN;
  return { clusters, limites: { minX, minY, ancho: maxX - minX, alto: maxY - minY } };
};

interface Vista {
  x: number;
  y: number;
  k: number;
}

const ZOOM_MIN = 0.08;
const ZOOM_MAX = 5;

const IconoAmpliar = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d="M1 5V1h4M11 1h4v4M15 11v4h-4M5 15H1v-4" fill="none" stroke="currentColor" strokeWidth="1.8" />
  </svg>
);

const IconoReducir = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d="M5 1v4H1M15 5h-4V1M11 15v-4h4M1 11h4v4" fill="none" stroke="currentColor" strokeWidth="1.8" />
  </svg>
);

function GrafoAulas({ aulas, reservas, horas, descripcionHorario, selectorHoras, leyenda }: Props) {
  const [soloLibres, setSoloLibres] = useState(true);
  const [seleccionada, setSeleccionada] = useState<aulaSeparadaPorDia | null>(null);
  const [vista, setVista] = useState<Vista>({ x: 0, y: 0, k: 1 });
  const [completo, setCompleto] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const contenedor = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const punteros = useRef(new Map<number, { x: number; y: number }>());
  const arrastre = useRef(0);

  const { clusters, limites } = useMemo(
    () => armarClusters(aulas, horas, soloLibres),
    [aulas, horas, soloLibres]
  );

  const totalLibres = clusters.reduce((s, c) => s + c.libres, 0);
  const totalAulas = clusters.reduce((s, c) => s + c.total, 0);
  const capacidadLibre = clusters.reduce((s, c) => s + c.capacidadLibre, 0);

  const encuadrar = (x: number, y: number, ancho: number, alto: number) => {
    const el = contenedor.current;
    if (!el) return;
    const k = Math.min(el.clientWidth / ancho, el.clientHeight / alto) * 0.95;
    setVista({
      k,
      x: el.clientWidth / 2 - (x + ancho / 2) * k,
      y: el.clientHeight / 2 - (y + alto / 2) * k,
    });
  };

  const encuadrarTodo = () =>
    encuadrar(limites.minX, limites.minY, limites.ancho, limites.alto);

  useEffect(() => {
    encuadrarTodo();
    const el = contenedor.current;
    if (!el) return;
    const observador = new ResizeObserver(() => encuadrarTodo());
    observador.observe(el);
    return () => observador.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limites]);

  const zoomEn = (cx: number, cy: number, factor: number) =>
    setVista((v) => {
      const k = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.k * factor));
      return { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k };
    });

  const zoomCentro = (factor: number) => {
    const el = contenedor.current;
    if (el) zoomEn(el.clientWidth / 2, el.clientHeight / 2, factor);
  };

  // La rueda necesita un listener no pasivo para evitar el scroll de la página
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const alGirar = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomEn(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0015));
    };
    el.addEventListener("wheel", alGirar, { passive: false });
    return () => el.removeEventListener("wheel", alGirar);
  }, []);

  // Arrastrar para mover y pellizcar (dos dedos) para hacer zoom
  useEffect(() => {
    const alMover = (e: PointerEvent) => {
      const previo = punteros.current.get(e.pointerId);
      if (!previo || !svg.current) return;
      const actual = { x: e.clientX, y: e.clientY };
      if (punteros.current.size == 1) {
        arrastre.current += Math.abs(actual.x - previo.x) + Math.abs(actual.y - previo.y);
        setVista((v) => ({ ...v, x: v.x + actual.x - previo.x, y: v.y + actual.y - previo.y }));
      } else if (punteros.current.size == 2) {
        const otro = [...punteros.current.entries()].find(([id]) => id != e.pointerId)![1];
        const antes = Math.hypot(previo.x - otro.x, previo.y - otro.y);
        const despues = Math.hypot(actual.x - otro.x, actual.y - otro.y);
        const rect = svg.current.getBoundingClientRect();
        arrastre.current += 10;
        if (antes > 0)
          zoomEn((actual.x + otro.x) / 2 - rect.left, (actual.y + otro.y) / 2 - rect.top, despues / antes);
      }
      punteros.current.set(e.pointerId, actual);
    };
    const alSoltar = (e: PointerEvent) => punteros.current.delete(e.pointerId);
    window.addEventListener("pointermove", alMover);
    window.addEventListener("pointerup", alSoltar);
    window.addEventListener("pointercancel", alSoltar);
    return () => {
      window.removeEventListener("pointermove", alMover);
      window.removeEventListener("pointerup", alSoltar);
      window.removeEventListener("pointercancel", alSoltar);
    };
  }, []);

  const alPresionar = (e: ReactPointerEvent) => {
    if (punteros.current.size == 0) arrastre.current = 0;
    punteros.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  // Un click que vino de un arrastre no abre nada
  const fueClick = () => arrastre.current < 6;

  // Pantalla completa del navegador; donde no existe (p. ej. iPhone) el panel
  // igual ocupa toda la ventana por CSS
  const entrarCompleto = () => {
    setCompleto(true);
    panel.current?.requestFullscreen?.().catch(() => {});
  };

  const salirCompleto = () => {
    setCompleto(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };

  useEffect(() => {
    const alCambiar = () => !document.fullscreenElement && setCompleto(false);
    document.addEventListener("fullscreenchange", alCambiar);
    return () => document.removeEventListener("fullscreenchange", alCambiar);
  }, []);

  useEffect(() => {
    if (!completo) return;
    const alTeclear = (e: KeyboardEvent) => e.key == "Escape" && !seleccionada && salirCompleto();
    window.addEventListener("keydown", alTeclear);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", alTeclear);
      document.body.style.overflow = "";
    };
  }, [completo, seleccionada]);

  const lejos = vista.k < 0.45;

  return (
    <section ref={panel} className={`panel grafo ${completo ? "grafo-completo" : ""}`}>
      <div className="grafo-barra">
        <div className="grafo-resumen">
          <span className="grafo-horario">{descripcionHorario}</span>
          <span className="texto-secundario">
            <strong className="grafo-libres">{totalLibres}</strong> de {totalAulas} aulas libres ·
            capacidad libre {capacidadLibre.toLocaleString("es-AR")} personas
          </span>
        </div>
        <div className="grafo-controles">
          <div className="segmentado" role="group" aria-label="Aulas a mostrar">
            <button className={soloLibres ? "activo" : ""} onClick={() => setSoloLibres(true)}>
              Solo libres
            </button>
            <button className={!soloLibres ? "activo" : ""} onClick={() => setSoloLibres(false)}>
              Todas
            </button>
          </div>
          <div className="segmentado" role="group" aria-label="Zoom">
            <button onClick={() => zoomCentro(1 / 1.3)} aria-label="Alejar">−</button>
            <button onClick={encuadrarTodo} aria-label="Ver todo">Ver todo</button>
            <button onClick={() => zoomCentro(1.3)} aria-label="Acercar">+</button>
          </div>
          {completo ? (
            <button
              className="grafo-pantalla"
              onClick={salirCompleto}
              aria-label="Salir de pantalla completa"
              title="Salir de pantalla completa (Esc)"
            >
              <IconoReducir />
            </button>
          ) : (
            <button
              className="grafo-pantalla"
              onClick={entrarCompleto}
              aria-label="Pantalla completa"
              title="Pantalla completa"
            >
              <IconoAmpliar />
            </button>
          )}
        </div>
      </div>

      {completo && (
        <div className="grafo-filtros-completo">
          {selectorHoras}
          {leyenda}
        </div>
      )}

      <div className="grafo-lienzo" ref={contenedor}>
        {clusters.length == 0 ? (
          <div className="grafo-vacio texto-secundario">No hay aulas para mostrar</div>
        ) : (
          <svg ref={svg} className={lejos ? "lejos" : ""} onPointerDown={alPresionar}>
            <g transform={`translate(${vista.x},${vista.y}) scale(${vista.k})`}>
              {clusters.map((c) => (
                <g key={c.edificio} transform={`translate(${c.x},${c.y})`}>
                  {c.nodos.map((n) => (
                    <line
                      key={"l" + n.aula.id}
                      className={`arista ${n.libre ? "arista-libre" : ""}`}
                      x1={0}
                      y1={0}
                      x2={n.x}
                      y2={n.y}
                    />
                  ))}

                  {c.nodos.map((n) => {
                    const color = n.libre
                      ? { fondo: "var(--libre)", texto: "var(--libre-texto)" }
                      : COLOR_PERIODO[n.periodo] ?? COLOR_OTRO;
                    return (
                      <g
                        key={n.aula.id}
                        className={`nodo-aula ${n.libre ? "nodo-libre" : "nodo-ocupado"}`}
                        transform={`translate(${n.x},${n.y})`}
                        onClick={() => fueClick() && setSeleccionada(n.aula)}
                      >
                        <title>
                          {`${n.aula.aula} · ${c.edificio}\nCapacidad: ${n.aula.capacidad || "sin dato"}\n${
                            n.libre ? "Libre" : `Ocupada (${n.periodo})`
                          }`}
                        </title>
                        <circle r={n.r} fill={color.fondo} />
                        <text className="nodo-capacidad" fill={color.texto} dy="0.35em">
                          {n.aula.capacidad || "–"}
                        </text>
                        <text className="nodo-nombre" y={n.r + 10}>
                          {nombreCorto(n.aula.aula)}
                        </text>
                      </g>
                    );
                  })}

                  <g
                    className="nodo-edificio"
                    onClick={() =>
                      fueClick() && encuadrar(c.x - c.radio, c.y - c.radio, 2 * c.radio, 2 * c.radio)
                    }
                  >
                    <title>{`${c.edificio}\n${c.libres} de ${c.total} aulas libres`}</title>
                    <circle r={R_EDIFICIO} />
                    <text className="edificio-conteo" dy="-0.1em">
                      {c.libres}/{c.total}
                    </text>
                    <text className="edificio-libres" dy="1.3em">libres</text>
                    <text className="edificio-nombre" y={R_EDIFICIO + 18}>
                      {recortar(c.edificio, 26)}
                    </text>
                    <text className="edificio-capacidad" y={R_EDIFICIO + 34}>
                      Cap. libre {c.capacidadLibre.toLocaleString("es-AR")}
                    </text>
                  </g>
                </g>
              ))}
            </g>
          </svg>
        )}
        <p className="grafo-ayuda">
          Arrastrá para moverte · rueda o pellizco para zoom · click en un edificio para acercarte ·
          el número de cada aula es su capacidad
        </p>
      </div>

      {seleccionada && (
        <ModalAula
          aula={seleccionada}
          reservas={reservas}
          horas={horas}
          onCerrar={() => setSeleccionada(null)}
        />
      )}
    </section>
  );
}

interface PropsModal {
  aula: aulaSeparadaPorDia;
  reservas: Reserva[];
  horas: number[];
  onCerrar: () => void;
}

function ModalAula({ aula, reservas, horas, onCerrar }: PropsModal) {
  const cerrar = useRef<HTMLButtonElement>(null);

  // Mismo criterio que armarAulasPorDia: reservas del aula vigentes en esa fecha
  const delDia = useMemo(
    () =>
      reservas
        .filter(
          (r) =>
            `${r.edificioId}|${r.aulaId}` == aula.id &&
            r.dia == aula.diaDeLaSemana &&
            !(r.desde && aula.fecha < r.desde) &&
            !(r.hasta && aula.fecha > r.hasta)
        )
        .sort((a, b) => a.inicio.localeCompare(b.inicio)),
    [aula, reservas]
  );

  const enHorario = (r: Reserva) => {
    const { desde, hasta } = horasDeReserva(r);
    return horas.some((h) => h >= desde && h <= hasta);
  };
  const libre = !delDia.some(enHorario);

  useEffect(() => {
    cerrar.current?.focus();
    const alTeclear = (e: KeyboardEvent) => e.key == "Escape" && onCerrar();
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [onCerrar]);

  return (
    <div className="modal-fondo" onClick={onCerrar}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-titulo"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-cabecera">
          <div className="aula-datos">
            <h2 id="modal-titulo" className="aula-nombre">{aula.aula}</h2>
            <p className="aula-edificio">{aula.edificio}</p>
            {aula.descripcion && aula.descripcion != "-" && (
              <p className="aula-descripcion">{corregirMayusculas(aula.descripcion)}</p>
            )}
          </div>
          <button ref={cerrar} className="modal-cerrar" onClick={onCerrar} aria-label="Cerrar">
            ×
          </button>
        </div>

        <div className="modal-etiquetas">
          <span className="etiqueta etiqueta-dia">
            {aula.diaDeLaSemana} {diaMes(aula.fecha)}
          </span>
          <span className="etiqueta">
            {aula.capacidad ? `${aula.capacidad} personas` : "Sin capacidad"}
          </span>
          <span className={`etiqueta ${libre ? "etiqueta-libre" : "etiqueta-ocupada"}`}>
            {libre ? "Libre en el horario elegido" : "Ocupada en el horario elegido"}
          </span>
        </div>

        <h3 className="modal-subtitulo">Reservas del día</h3>
        {delDia.length == 0 ? (
          <p className="texto-secundario">No tiene reservas este día.</p>
        ) : (
          <ul className="modal-reservas">
            {delDia.map((r, i) => {
              const color = COLOR_PERIODO[r.periodo] ?? COLOR_OTRO;
              return (
                <li key={i} className={enHorario(r) ? "en-horario" : ""}>
                  <span className="reserva-horario">
                    {r.inicio}–{r.fin}
                  </span>
                  <div className="reserva-datos">
                    <span className="reserva-materia">{corregirMayusculas(r.materia)}</span>
                    <span className="reserva-detalle">
                      {r.comision && <>Comisión {r.comision} · </>}
                      <span className="reserva-periodo" style={{ background: color.fondo, color: color.texto }}>
                        {r.periodo}
                      </span>
                      {r.faltaConfirmar && <span className="reserva-confirmar">Falta confirmar</span>}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export default GrafoAulas;
