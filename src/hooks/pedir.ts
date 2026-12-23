// Pedido al backend: devuelve la respuesta o falla con un mensaje para mostrar
export const pedir = async <T,>(ruta: string, metodo = "GET", cuerpo?: object): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(ruta, {
      method: metodo,
      headers: cuerpo && { "Content-Type": "application/json" },
      body: cuerpo && JSON.stringify(cuerpo),
    });
  } catch {
    throw new Error("No se pudo conectar con el servidor");
  }
  const datos = await res.json().catch(() => null);
  if (!res.ok || datos === null) throw new Error(datos?.error ?? "El servidor no responde");
  return datos;
};
