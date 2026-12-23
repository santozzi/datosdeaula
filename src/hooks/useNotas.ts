import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { claveDeNota, Nota } from "../models/notas.model.ts";
import { Usuario } from "../models/usuarios.model.ts";
import { pedir } from "./pedir.ts";

interface NotasCompartidas {
  // null mientras se cargan o si no hay una sesión abierta
  notas: Nota[] | null;
  porAula: Map<string, Nota[]>;
  error: string | null;
  recargar: () => Promise<void>;
  // Rechazan con un mensaje para mostrar si no se pudo
  crear: (claveAula: string, texto: string) => Promise<void>;
  editar: (id: string, texto: string) => Promise<void>;
  eliminar: (id: string) => Promise<void>;
}

// El servidor manda solo las notas que ese usuario puede ver
export const useCargarNotas = (usuario: Usuario | null): NotasCompartidas => {
  const permisos = usuario && `${usuario.id}|${usuario.rol}`;
  const [notas, setNotas] = useState<Nota[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recargar = useCallback(async () => {
    try {
      setNotas(await pedir<Nota[]>("/api/notas"));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  // Al cambiar de usuario no pueden quedar a la vista las notas del anterior
  useEffect(() => {
    setNotas(null);
    setError(null);
  }, [permisos]);

  // Las notas son compartidas: al volver a la pestaña se traen las de los demás
  useEffect(() => {
    if (!permisos) return;
    recargar();
    const alVolver = () => document.visibilityState == "visible" && recargar();
    document.addEventListener("visibilitychange", alVolver);
    return () => document.removeEventListener("visibilitychange", alVolver);
  }, [recargar, permisos]);

  const porAula = useMemo(() => {
    const mapa = new Map<string, Nota[]>();
    notas?.forEach((nota) => {
      const clave = claveDeNota(nota);
      mapa.set(clave, [...(mapa.get(clave) ?? []), nota]);
    });
    return mapa;
  }, [notas]);

  const crear = useCallback(async (claveAula: string, texto: string) => {
    const [edificioId, aulaId] = claveAula.split("|");
    const nueva = await pedir<Nota>("/api/notas", "POST", { edificioId, aulaId, texto });
    setNotas((n) => [...(n ?? []), nueva]);
  }, []);

  const editar = useCallback(async (id: string, texto: string) => {
    const nota = await pedir<Nota>(`/api/notas/${id}`, "PUT", { texto });
    setNotas((n) => n && n.map((otra) => (otra.id == id ? nota : otra)));
  }, []);

  const eliminar = useCallback(async (id: string) => {
    await pedir(`/api/notas/${id}`, "DELETE");
    setNotas((n) => n && n.filter((nota) => nota.id != id));
  }, []);

  return useMemo(
    () => ({ notas, porAula, error, recargar, crear, editar, eliminar }),
    [notas, porAula, error, recargar, crear, editar, eliminar]
  );
};

export const ContextoNotas = createContext<NotasCompartidas | null>(null);

export const useNotas = () => {
  const contexto = useContext(ContextoNotas);
  if (!contexto) throw new Error("useNotas necesita ContextoNotas");
  return contexto;
};
