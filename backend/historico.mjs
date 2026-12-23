// Histórico de reservas por año, con los docentes de cada comisión. Los años
// anteriores se descargan una sola vez, de a poco, y quedan en disco.
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";

const comprimir = promisify(gzip);
const CARPETA = process.env.HISTORICO_DIR || "/data/historico";
const DESDE = Number(process.env.HISTORICO_DESDE || 2013);
const CONCURRENCIA = 2;
const PAUSA_MS = 40;
// Los docentes del año en curso pueden cambiar: se vuelven a pedir cada semana
const VIGENCIA_DOCENTES_MS = 7 * 24 * 3600e3;
const FALLAS_ACEPTADAS = 0.02;

const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const DIA_MS = 24 * 3600e3;

// anio -> { anio, actualizado, horasPorAula }
const resumenes = new Map();
let progreso = null;

const archivoDe = (anio) => path.join(CARPETA, `${anio}.json`);
const leerAnio = async (anio) => {
  try {
    return JSON.parse(await fs.readFile(archivoDe(anio), "utf8"));
  } catch {
    return null;
  }
};

const resumir = ({ anio, actualizado, horasPorAula }) => resumenes.set(anio, { anio, actualizado, horasPorAula });

export async function cargarHistorico(log) {
  await fs.mkdir(CARPETA, { recursive: true });
  for (const nombre of await fs.readdir(CARPETA)) {
    if (!/^\d{4}\.json$/.test(nombre)) continue;
    const datos = await leerAnio(Number(nombre.slice(0, 4)));
    if (datos) resumir(datos);
    else log(`Histórico: ${nombre} está dañado, se vuelve a descargar`);
  }
}

// Horas distintas, de 8 a 23, en las que cada aula estuvo reservada en el año
function contarHoras(anio, reservas) {
  const usadas = new Map();
  const [primero, ultimo] = [Date.UTC(anio, 0, 1), Date.UTC(anio, 11, 31)];
  for (const r of reservas) {
    const dia = DIAS.indexOf(r.dia);
    if (!r.desde || !r.hasta || dia < 0) continue;
    const [hi] = r.inicio.split(":").map(Number);
    const [hf, mf] = r.fin.split(":").map(Number);
    const ultima = Math.min(mf > 0 ? hf : hf - 1, 22);
    let fecha = Math.max(Date.parse(r.desde), primero);
    const hasta = Math.min(Date.parse(r.hasta), ultimo);
    fecha += ((dia - new Date(fecha).getUTCDay() + 7) % 7) * DIA_MS;
    const clave = `${r.edificioId}|${r.aulaId}`;
    if (!usadas.has(clave)) usadas.set(clave, new Set());
    for (; fecha <= hasta; fecha += 7 * DIA_MS)
      for (let h = Math.max(hi, 8); h <= ultima; h++) usadas.get(clave).add(fecha / DIA_MS * 24 + h);
  }
  return Object.fromEntries([...usadas].map(([clave, horas]) => [clave, horas.size]));
}

// Los préstamos traen a quien lo pidió en lugar de la materia: "(HU) - PEREZ,ANA"
const solicitante = (materia) => materia.match(/^\(\w+\)\s*-\s*(.+,.+)$/)?.[1].replace(/,\s*/, ", ") ?? null;

async function guardarAnio(anio, reservas, comisiones, docentesAl) {
  const nombres = [];
  const indices = new Map();
  const indiceDe = (nombre) => {
    if (!indices.has(nombre)) indices.set(nombre, nombres.push(nombre) - 1);
    return indices.get(nombre);
  };
  const datos = {
    anio,
    actualizado: new Date().toISOString(),
    docentesAl,
    comisiones,
    horasPorAula: contarHoras(anio, reservas),
    reservas: reservas.map((r) => {
      const pidio = r.periodo == "Préstamo" ? solicitante(r.materia) : null;
      const docentes = pidio ? [pidio] : comisiones[r.comisionId] ?? [];
      return { ...r, docentes: docentes.map(indiceDe) };
    }),
    docentes: nombres,
  };
  const temporal = `${archivoDe(anio)}.tmp`;
  await fs.writeFile(temporal, JSON.stringify(datos));
  await fs.rename(temporal, archivoDe(anio));
  resumir(datos);
}

async function enTandas(tareas, hacer) {
  let siguiente = 0;
  let fallas = 0;
  const trabajar = async () => {
    while (siguiente < tareas.length) {
      const tarea = tareas[siguiente++];
      try {
        await hacer(tarea);
      } catch {
        fallas++;
      }
      progreso.hechas++;
      await new Promise((r) => setTimeout(r, PAUSA_MS));
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCIA }, trabajar));
  if (fallas > tareas.length * FALLAS_ACEPTADAS) throw new Error(`fallaron ${fallas} de ${tareas.length} consultas`);
}

// `uns` son las consultas al sitio: reservasDe(aula, periodo, anio) y docentesDe(comisionId)
async function completarDocentes(reservas, conocidas, uns) {
  const comisiones = {};
  const ids = [...new Set(reservas.map((r) => r.comisionId).filter(Boolean))];
  const faltan = [];
  for (const id of ids) conocidas[id] ? (comisiones[id] = conocidas[id]) : faltan.push(id);
  progreso.total += faltan.length;
  await enTandas(faltan, async (id) => (comisiones[id] = await uns.docentesDe(id)));
  return comisiones;
}

async function anioEnCurso(datos, uns) {
  const anio = Number(datos.anio);
  const previo = await leerAnio(anio);
  progreso = { anio, hechas: 0, total: 0 };
  const vigentes = previo && Date.now() - Date.parse(previo.docentesAl) < VIGENCIA_DOCENTES_MS;
  const comisiones = await completarDocentes(datos.reservas, vigentes ? previo.comisiones : {}, uns);
  // La UNS deja de publicar los préstamos viejos: se conservan los que ya pasaron
  const clave = (r) => [r.edificioId, r.aulaId, r.desde, r.inicio, r.fin, r.materia].join("|");
  const actuales = new Set(datos.reservas.filter((r) => r.periodo == "Préstamo").map(clave));
  const hoy = new Date().toISOString().slice(0, 10);
  const pasados = (previo?.reservas ?? [])
    .filter((r) => r.periodo == "Préstamo" && r.desde && r.desde < hoy && !actuales.has(clave(r)))
    .map(({ docentes: _, ...r }) => r);
  const delAnio = datos.reservas.filter((r) => r.periodo != "Préstamo" || r.desde?.startsWith(String(anio)));
  await guardarAnio(anio, [...delAnio, ...pasados], comisiones, vigentes ? previo.docentesAl : new Date().toISOString());
}

async function anioAnterior(anio, datos, uns) {
  const tareas = datos.aulas.flatMap((aula) => datos.periodos.map((periodo) => ({ aula, periodo })));
  progreso = { anio, hechas: 0, total: tareas.length };
  const reservas = new Map();
  await enTandas(tareas, async ({ aula, periodo }) => {
    for (const r of await uns.reservasDe(aula, periodo, String(anio)))
      // Los préstamos que devuelve son siempre los actuales
      if (r.periodo != "Préstamo") reservas.set(JSON.stringify(r), r);
  });
  const lista = [...reservas.values()];
  await guardarAnio(anio, lista, await completarDocentes(lista, {}, uns), new Date().toISOString());
}

let corriendo = false;
let repetir = false;

// Se llama después de cada actualización. Si ya está trabajando, vuelve a
// empezar por el año en curso apenas termine el que está bajando.
export async function actualizarHistorico(obtenerDatos, uns, log) {
  repetir = true;
  if (corriendo) return;
  corriendo = true;
  const fallidos = new Set();
  const intentar = async (anio, tarea) => {
    try {
      await tarea();
      log(`Histórico ${anio} listo`);
    } catch (e) {
      fallidos.add(anio);
      log(`Histórico ${anio}:`, e.message);
    }
  };
  try {
    while (repetir) {
      repetir = false;
      const datos = obtenerDatos();
      const actual = Number(datos.anio);
      await intentar(actual, () => anioEnCurso(datos, uns));
      for (let anio = actual - 1; anio >= DESDE && !repetir; anio--)
        if (!resumenes.has(anio) && !fallidos.has(anio)) await intentar(anio, () => anioAnterior(anio, datos, uns));
    }
  } finally {
    corriendo = false;
    progreso = null;
  }
}

// GET /api/historico (resumen de todos los años) y /api/historico/2025
export async function atenderHistorico(req, res, ruta, responder) {
  if (req.method != "GET") return responder(res, 405, { error: "Método no permitido" });
  const pedido = ruta.slice("/api/historico".length).replace(/^\//, "");
  let cuerpo;
  if (!pedido) {
    cuerpo = { desde: DESDE, descargando: progreso, anios: [...resumenes.values()].sort((a, b) => a.anio - b.anio) };
  } else {
    const datos = /^\d{4}$/.test(pedido) && resumenes.has(Number(pedido)) ? await leerAnio(pedido) : null;
    if (!datos) return responder(res, 404, { error: "Ese año no está disponible" });
    const { anio, actualizado, docentes, reservas } = datos;
    cuerpo = { anio, actualizado, docentes, reservas };
  }
  if (!/\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) return responder(res, 200, cuerpo);
  const comprimido = await comprimir(JSON.stringify(cuerpo));
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Encoding": "gzip",
    "Cache-Control": "no-store",
  });
  res.end(comprimido);
}
