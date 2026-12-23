import { RefObject, useEffect, useState } from "react";

// Pantalla completa del navegador; donde no existe (p. ej. iPhone) el panel
// igual ocupa toda la ventana por CSS. Con `bloquearEscape` Esc no sale (hay un
// modal abierto que lo usa para cerrarse).
export const usePantallaCompleta = (panel: RefObject<HTMLElement | null>, bloquearEscape: boolean) => {
  const [completo, setCompleto] = useState(false);

  const entrar = () => {
    setCompleto(true);
    panel.current?.requestFullscreen?.().catch(() => {});
  };

  const salir = () => {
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
    const alTeclear = (e: KeyboardEvent) => e.key == "Escape" && !bloquearEscape && salir();
    window.addEventListener("keydown", alTeclear);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", alTeclear);
      document.body.style.overflow = "";
    };
  }, [completo, bloquearEscape]);

  return { completo, entrar, salir };
};
