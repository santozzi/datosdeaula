import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Usuario } from "../models/usuarios.model.ts";
import { pedir } from "./pedir.ts";

export interface Sesion {
  usuario: Usuario | null;
  // Cuentas que esperan aprobación (solo para administradores y root)
  pendientes: number;
}

interface Cuenta extends Sesion {
  cargando: boolean;
  recargar: () => Promise<void>;
  // Para las respuestas que ya traen la sesión nueva
  aplicar: (sesion: Sesion) => void;
}

const SIN_SESION: Sesion = { usuario: null, pendientes: 0 };

export const useCargarCuenta = (): Cuenta => {
  const [sesion, setSesion] = useState<Sesion | null>(null);

  const recargar = useCallback(async () => {
    try {
      setSesion(await pedir<Sesion>("/api/cuenta"));
    } catch {
      // Sin servidor se conserva lo que había
      setSesion((s) => s ?? SIN_SESION);
    }
  }, []);

  // Al volver a la pestaña pudo cambiar el rol, vencer la sesión o haber pendientes
  useEffect(() => {
    recargar();
    const alVolver = () => document.visibilityState == "visible" && recargar();
    document.addEventListener("visibilitychange", alVolver);
    return () => document.removeEventListener("visibilitychange", alVolver);
  }, [recargar]);

  return useMemo(
    () => ({ ...(sesion ?? SIN_SESION), cargando: sesion == null, recargar, aplicar: setSesion }),
    [sesion, recargar]
  );
};

export const ContextoCuenta = createContext<Cuenta | null>(null);

export const useCuenta = () => {
  const contexto = useContext(ContextoCuenta);
  if (!contexto) throw new Error("useCuenta necesita ContextoCuenta");
  return contexto;
};
