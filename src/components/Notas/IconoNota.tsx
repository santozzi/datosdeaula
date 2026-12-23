import { cantidadDeNotas } from "../../models/notas.model.ts";

// Avisa que un aula tiene notas; no muestra nada si no tiene
function IconoNota({ cantidad }: { cantidad: number }) {
  if (cantidad == 0) return null;
  const texto = `Tiene ${cantidadDeNotas(cantidad)}`;
  return <span className="icono-nota" role="img" aria-label={texto} title={texto}></span>;
}

export default IconoNota;
