import { useState } from "react";
import { useCuenta } from "../../hooks/useCuenta.ts";
import { useNotas } from "../../hooks/useNotas.ts";
import EditorNota from "./EditorNota.tsx";
import TarjetaNota from "./TarjetaNota.tsx";

// Sección de notas dentro del detalle de un aula
function NotasDeAula({ clave }: { clave: string }) {
  const { usuario } = useCuenta();
  const { notas, porAula, error, crear } = useNotas();
  const [agregando, setAgregando] = useState(false);
  const propias = porAula.get(clave) ?? [];

  if (!usuario)
    return (
      <section className="notas-aula">
        <h3 className="modal-subtitulo">Notas</h3>
        <p className="texto-secundario notas-ingresar"><a href="#/ingresar">Ingresá con tu cuenta</a> para ver y agregar notas.</p>
      </section>
    );

  return (
    <section className="notas-aula">
      <div className="notas-titulo">
        <h3 className="modal-subtitulo">Notas</h3>
        {!agregando && notas && (
          <button className="nota-boton" onClick={() => setAgregando(true)}>Agregar nota</button>
        )}
      </div>
      {error && <p className="nota-error" role="alert">{error}</p>}
      {agregando && (
        <EditorNota
          etiqueta="Nota nueva"
          accion="Guardar nota"
          onGuardar={async (texto) => {
            await crear(clave, texto);
            setAgregando(false);
          }}
          onCancelar={() => setAgregando(false)}
        />
      )}
      {propias.length > 0 ? (
        <ul className="notas-lista">
          {propias.map((nota) => <TarjetaNota key={nota.id} nota={nota} />)}
        </ul>
      ) : (
        notas && !agregando && <p className="texto-secundario">{usuario.rol == "usuario" ? "No tenés notas en esta aula." : "Esta aula no tiene notas."}</p>
      )}
    </section>
  );
}

export default NotasDeAula;
