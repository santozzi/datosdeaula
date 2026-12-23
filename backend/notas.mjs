// Notas de las aulas. Cada una guarda quién la hizo: los usuarios comunes ven
// solo las suyas; los administradores y root, todas.
import { randomUUID } from "node:crypto";
import { crearAlmacen, ErrorApi, leerCuerpo, responderError } from "./comun.mjs";

const LARGO_MAXIMO = 1000;
const CANTIDAD_MAXIMA = 5000;

const almacen = crearAlmacen(process.env.NOTAS_FILE || "/notas/notas.json", [], Array.isArray);
export const cargarNotas = almacen.cargar;

// Las notas anteriores a las cuentas no tienen autor
const esDe = (nota, usuario) => nota.autor?.id == usuario.id;
const puedeVer = (nota, usuario) => usuario.rol != "usuario" || esDe(nota, usuario);
const puedeEditar = (nota, usuario) => usuario.rol == "root" || esDe(nota, usuario);
const paraMostrar = (nota, usuario) => ({ ...nota, editable: puedeEditar(nota, usuario) });

const validarTexto = (texto) => {
  if (typeof texto != "string" || !texto.trim()) throw new ErrorApi(400, "La nota está vacía");
  if (texto.trim().length > LARGO_MAXIMO) throw new ErrorApi(400, `La nota no puede pasar los ${LARGO_MAXIMO} caracteres`);
  return texto.trim();
};

const buscarEditable = (notas, id, usuario) => {
  const nota = notas.find((n) => n.id == id);
  // Una nota ajena que no puede ver es, para él, una nota que no existe
  if (!nota || !puedeVer(nota, usuario)) throw new ErrorApi(404, "La nota ya no existe");
  if (!puedeEditar(nota, usuario)) throw new ErrorApi(403, "Solo podés cambiar tus propias notas");
  return nota;
};

// `existeAula(edificioId, aulaId)` evita notas sobre aulas inventadas
export async function atenderNotas(req, res, ruta, { usuario, responder, existeAula, log }) {
  try {
    if (!usuario) throw new ErrorApi(401, "Ingresá con tu cuenta para usar las notas");
    const id = ruta.slice("/api/notas".length).replace(/^\//, "");
    if (!id && req.method == "GET")
      return responder(res, 200, almacen.leer().filter((n) => puedeVer(n, usuario)).map((n) => paraMostrar(n, usuario)));
    if (!id && req.method == "POST") {
      const { edificioId, aulaId, texto } = await leerCuerpo(req);
      const limpio = validarTexto(texto);
      if (!existeAula(edificioId, aulaId)) throw new ErrorApi(400, "El aula no existe");
      const ahora = new Date().toISOString();
      const autor = { id: usuario.id, nombre: usuario.nombre };
      const nota = { id: randomUUID(), edificioId, aulaId, texto: limpio, autor, creada: ahora, modificada: ahora };
      await almacen.cambiar((notas) => {
        if (notas.length >= CANTIDAD_MAXIMA) throw new ErrorApi(409, "Se alcanzó la cantidad máxima de notas");
        notas.push(nota);
      });
      return responder(res, 201, paraMostrar(nota, usuario));
    }
    if (id && req.method == "PUT") {
      const texto = validarTexto((await leerCuerpo(req)).texto);
      const nota = await almacen.cambiar((notas) => {
        const nota = buscarEditable(notas, id, usuario);
        nota.texto = texto;
        nota.modificada = new Date().toISOString();
        nota.modificadaPor = { id: usuario.id, nombre: usuario.nombre };
        return nota;
      });
      return responder(res, 200, paraMostrar(nota, usuario));
    }
    if (id && req.method == "DELETE") {
      await almacen.cambiar((notas) => {
        notas.splice(notas.indexOf(buscarEditable(notas, id, usuario)), 1);
      });
      return responder(res, 200, { ok: true });
    }
    throw new ErrorApi(405, "Método no permitido");
  } catch (e) {
    responderError(res, responder, e, log);
  }
}
