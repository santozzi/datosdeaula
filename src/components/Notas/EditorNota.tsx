import { FormEvent, KeyboardEvent, useState } from "react";
import { LARGO_MAXIMO_NOTA } from "../../models/notas.model.ts";

interface Props {
  inicial?: string;
  etiqueta: string;
  accion: string;
  onGuardar: (texto: string) => Promise<void>;
  onCancelar: () => void;
}

function EditorNota({ inicial = "", etiqueta, accion, onGuardar, onCancelar }: Props) {
  const [texto, setTexto] = useState(inicial);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const limpio = texto.trim();

  // Si sale bien, quien lo usa cierra el editor
  const guardar = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!limpio || guardando) return;
    setGuardando(true);
    setError(null);
    try {
      await onGuardar(limpio);
    } catch (e) {
      setError((e as Error).message);
      setGuardando(false);
    }
  };

  const alTeclear = (e: KeyboardEvent) => {
    if (e.key == "Enter" && (e.ctrlKey || e.metaKey)) guardar();
    if (e.key == "Escape") {
      // Cancela la edición sin cerrar el detalle del aula
      e.stopPropagation();
      onCancelar();
    }
  };

  return (
    <form className="nota-editor" onSubmit={guardar} onKeyDown={alTeclear}>
      <textarea
        aria-label={etiqueta}
        placeholder="Por ejemplo: no anda el proyector"
        rows={3}
        maxLength={LARGO_MAXIMO_NOTA}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        autoFocus
      />
      {error && <p className="nota-error" role="alert">{error}</p>}
      <div className="nota-acciones">
        <button type="submit" className="boton boton-primario boton-chico" disabled={!limpio || guardando}>
          {guardando ? "Guardando…" : accion}
        </button>
        <button type="button" className="boton boton-secundario boton-chico" onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

export default EditorNota;
