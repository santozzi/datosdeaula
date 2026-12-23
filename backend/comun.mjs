// Lo que comparten las notas y los usuarios
import fs from "node:fs/promises";
import path from "node:path";

const CUERPO_MAXIMO = 16 * 1024;

export class ErrorApi extends Error {
  constructor(codigo, mensaje) {
    super(mensaje);
    this.codigo = codigo;
  }
}

export async function leerCuerpo(req) {
  // Exigir JSON impide que otra página web mande datos con un formulario
  if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) throw new ErrorApi(415, "Se esperaba JSON");
  const partes = [];
  let largo = 0;
  for await (const parte of req) {
    largo += parte.length;
    if (largo > CUERPO_MAXIMO) throw new ErrorApi(413, "El pedido es demasiado largo");
    partes.push(parte);
  }
  let cuerpo;
  try {
    cuerpo = JSON.parse(Buffer.concat(partes).toString("utf8"));
  } catch {
    throw new ErrorApi(400, "JSON inválido");
  }
  if (cuerpo === null || typeof cuerpo != "object") throw new ErrorApi(400, "JSON inválido");
  return cuerpo;
}

// Datos en un archivo JSON. Los cambios van de a uno, y recién se dan por buenos
// cuando están en disco.
export function crearAlmacen(archivo, inicial, esValido) {
  let datos = null;
  let cola = Promise.resolve();
  const leer = () => {
    if (!datos) throw new ErrorApi(500, "Los datos no están disponibles");
    return datos;
  };
  return {
    leer,
    async cargar(log) {
      try {
        const leidos = JSON.parse(await fs.readFile(archivo, "utf8"));
        if (!esValido(leidos)) throw new Error("el contenido no es el esperado");
        datos = leidos;
      } catch (e) {
        if (e.code == "ENOENT") datos = inicial;
        // Si está dañado no se lo pisa: queda fuera de servicio
        else log(`No se pudo leer ${archivo}:`, e.message);
      }
    },
    // `operacion` modifica una copia; si falla, no cambia nada
    cambiar(operacion) {
      const turno = cola.then(async () => {
        const copia = structuredClone(leer());
        const resultado = operacion(copia);
        await fs.mkdir(path.dirname(archivo), { recursive: true });
        const temporal = `${archivo}.tmp`;
        await fs.writeFile(temporal, JSON.stringify(copia), { mode: 0o600 });
        await fs.rename(temporal, archivo);
        datos = copia;
        return resultado;
      });
      cola = turno.catch(() => {});
      return turno;
    },
  };
}

export function responderError(res, responder, e, log) {
  if (!(e instanceof ErrorApi)) log("Error interno:", e.stack ?? e);
  if (res.headersSent) return;
  responder(res, e instanceof ErrorApi ? e.codigo : 500, { error: e instanceof ErrorApi ? e.message : "Ocurrió un error en el servidor" });
}
