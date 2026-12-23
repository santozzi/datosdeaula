import { FormEvent, ReactNode, useState } from "react";

interface Props {
  titulo: string;
  accion: string;
  peligro?: boolean;
  onEnviar: () => Promise<void>;
  children: ReactNode;
  pie?: ReactNode;
}

// Tarjeta con formulario: muestra el error y evita enviar dos veces
export function Formulario({ titulo, accion, peligro, onEnviar, children, pie }: Props) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    setError(null);
    try {
      await onEnviar();
    } catch (e) {
      setError((e as Error).message);
    }
    setEnviando(false);
  };

  return (
    <section className="panel cuenta-tarjeta">
      <h2>{titulo}</h2>
      <form onSubmit={enviar}>
        {children}
        {error && <p className="aviso-error" role="alert">{error}</p>}
        <button className={`boton ${peligro ? "boton-peligro" : "boton-primario"}`} disabled={enviando}>
          {enviando ? "Un momento…" : accion}
        </button>
      </form>
      {pie && <div className="cuenta-pie">{pie}</div>}
    </section>
  );
}

interface PropsCampo {
  etiqueta: string;
  tipo?: string;
  valor: string;
  onCambio: (valor: string) => void;
  autoComplete: string;
  minLength?: number;
  ayuda?: string;
  foco?: boolean;
}

export function Campo({ etiqueta, tipo = "text", valor, onCambio, autoComplete, minLength, ayuda, foco }: PropsCampo) {
  return (
    <label className="campo">
      <span className="campo-etiqueta">{etiqueta}</span>
      <input
        type={tipo}
        value={valor}
        onChange={(e) => onCambio(e.target.value)}
        autoComplete={autoComplete}
        minLength={minLength}
        autoFocus={foco}
        required
      />
      {ayuda && <span className="cuenta-ayuda">{ayuda}</span>}
    </label>
  );
}
