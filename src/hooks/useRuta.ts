import { useEffect, useState } from "react";

// La sección va en el hash (#/herramientas/notas): funciona el botón "atrás" y
// se puede compartir el enlace.
const leer = () => window.location.hash.replace(/^#\/?/, "").split("/");

export const useRuta = () => {
  const [ruta, setRuta] = useState(leer);
  useEffect(() => {
    const alCambiar = () => setRuta(leer());
    window.addEventListener("hashchange", alCambiar);
    return () => window.removeEventListener("hashchange", alCambiar);
  }, []);
  return ruta;
};
