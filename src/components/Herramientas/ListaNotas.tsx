import { useMemo, useState } from "react";
import { useCuenta } from "../../hooks/useCuenta.ts";
import { useNotas } from "../../hooks/useNotas.ts";
import { Aula } from "../../models/aula.model.ts";
import { cantidadDeNotas, claveDeNota, normalizar } from "../../models/notas.model.ts";
import { TarjetaNota } from "../Notas";

function ListaNotas({ aulas }: { aulas: Aula[] }) {
  const { usuario, cargando } = useCuenta();
  const { notas, error, recargar } = useNotas();
  const [busqueda, setBusqueda] = useState("");
  const [edificio, setEdificio] = useState("");

  const conAula = useMemo(() => {
    const porClave = new Map(aulas.map((a) => [`${a.edificioId}|${a.id}`, a]));
    return [...(notas ?? [])]
      .sort((a, b) => b.modificada.localeCompare(a.modificada))
      .map((nota) => {
        const aula = porClave.get(claveDeNota(nota));
        // La UNS puede dar de baja un aula que ya tenía notas
        return { nota, nombre: aula?.nombre ?? `Aula dada de baja (${nota.aulaId})`, edificio: aula?.edificio ?? "" };
      });
  }, [notas, aulas]);

  const edificios = [...new Set(conAula.map((n) => n.edificio))].filter(Boolean).sort((a, b) => a.localeCompare(b, "es"));
  // Si se borró la última nota del edificio elegido, el filtro deja de aplicarse
  const edificioActivo = edificios.includes(edificio) ? edificio : "";
  const palabras = normalizar(busqueda).split(/\s+/).filter(Boolean);
  const visibles = conAula.filter((n) => {
    const texto = normalizar(`${n.nota.texto} ${n.nota.autor?.nombre ?? ""} ${n.nombre} ${n.edificio}`);
    return (edificioActivo == "" || n.edificio == edificioActivo) && palabras.every((p) => texto.includes(p));
  });

  if (!usuario && !cargando)
    return (
      <section className="panel vacio">
        <h2>Ingresá para usar las notas</h2>
        <p className="texto-secundario">Necesitás una cuenta para ver y agregar notas en las aulas.</p>
        <a className="boton boton-primario" href="#/ingresar">Ingresar</a>
      </section>
    );
  if (error && !notas)
    return (
      <section className="panel vacio">
        <h2>No se pudieron cargar las notas</h2>
        <p className="texto-secundario">{error}</p>
        <button className="boton boton-primario" onClick={recargar}>Reintentar</button>
      </section>
    );
  if (!notas) return <section className="panel vacio texto-secundario">Cargando notas…</section>;
  if (notas.length == 0)
    return (
      <section className="panel vacio">
        <h2>Todavía no hay notas</h2>
        <p className="texto-secundario">Hacé click en un aula, en cualquiera de las vistas, y elegí “Agregar nota”.</p>
        <a className="boton boton-primario" href="#/">Ir a las aulas</a>
      </section>
    );

  return (
    <>
      <section className="panel notas-filtros">
        <label className="campo">
          <span className="campo-etiqueta">Buscar</span>
          <input
            type="search"
            placeholder="Texto, autor, aula o edificio"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
          />
        </label>
        <label className="campo">
          <span className="campo-etiqueta">Edificio</span>
          <select value={edificioActivo} onChange={(e) => setEdificio(e.target.value)}>
            <option value="">Todos los edificios</option>
            {edificios.map((e) => <option key={e} value={e}>{e}</option>)}
          </select>
        </label>
      </section>
      <p className="texto-secundario" role="status">
        {visibles.length == notas.length
          ? cantidadDeNotas(notas.length)
          : `${visibles.length} de ${cantidadDeNotas(notas.length)}`}
      </p>
      {visibles.length == 0 ? (
        <section className="panel vacio">
          <h2>Ninguna nota coincide con la búsqueda</h2>
          <button className="boton boton-secundario" onClick={() => { setBusqueda(""); setEdificio(""); }}>
            Limpiar filtros
          </button>
        </section>
      ) : (
        <ul className="notas-lista">
          {visibles.map(({ nota, nombre, edificio }) => (
            <TarjetaNota
              key={nota.id}
              nota={nota}
              encabezado={
                <div>
                  <h3 className="nota-aula">{nombre}</h3>
                  {edificio && <p className="aula-edificio">{edificio}</p>}
                </div>
              }
            />
          ))}
        </ul>
      )}
    </>
  );
}

export default ListaNotas;
