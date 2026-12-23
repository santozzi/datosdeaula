import { ReactNode, useState } from "react";
import { useNotas } from "../../hooks/useNotas.ts";
import { Nota } from "../../models/notas.model.ts";
import EditorNota from "./EditorNota.tsx";

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { hour12: false, dateStyle: "short", timeStyle: "short" });

interface Props {
  nota: Nota;
  // En la lista de herramientas, de qué aula es
  encabezado?: ReactNode;
}

function TarjetaNota({ nota, encabezado }: Props) {
  const { editar, eliminar } = useNotas();
  const [modo, setModo] = useState<"ver" | "editar" | "eliminar">("ver");
  const [error, setError] = useState<string | null>(null);

  const confirmar = async () => {
    try {
      await eliminar(nota.id);
    } catch (e) {
      setError((e as Error).message);
      setModo("ver");
    }
  };

  return (
    <li className="nota">
      {encabezado}
      {modo == "editar" ? (
        <EditorNota
          inicial={nota.texto}
          etiqueta="Texto de la nota"
          accion="Guardar cambios"
          onGuardar={async (texto) => {
            await editar(nota.id, texto);
            setModo("ver");
          }}
          onCancelar={() => setModo("ver")}
        />
      ) : (
        <>
          <p className="nota-texto">{nota.texto}</p>
          {error && <p className="nota-error" role="alert">{error}</p>}
          <div className="nota-pie">
            <span className="nota-fecha">
              <strong>{nota.autor?.nombre ?? "Sin autor"}</strong> · {fechaHora(nota.creada)}
              {nota.modificada != nota.creada && ` · editada ${fechaHora(nota.modificada)}`}
              {nota.modificadaPor && nota.modificadaPor.id != nota.autor?.id && ` por ${nota.modificadaPor.nombre}`}
            </span>
            {!nota.editable ? null : modo == "eliminar" ? (
              <span className="nota-acciones">
                <span className="nota-pregunta">¿Eliminar la nota?</span>
                <button className="nota-boton nota-boton-rojo" onClick={confirmar}>Eliminar</button>
                <button className="nota-boton" onClick={() => setModo("ver")} autoFocus>Cancelar</button>
              </span>
            ) : (
              <span className="nota-acciones">
                <button className="nota-boton" onClick={() => setModo("editar")}>Editar</button>
                <button className="nota-boton" onClick={() => { setError(null); setModo("eliminar"); }}>Eliminar</button>
              </span>
            )}
          </div>
        </>
      )}
    </li>
  );
}

export default TarjetaNota;
