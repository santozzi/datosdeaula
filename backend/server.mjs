// Backend de Aula Libre: obtiene aulas y horarios del sitio de la UNS,
// los guarda en cache y los sirve en /api/aulas.
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";

const BASE = "https://uns.edu.ar";
const URL_LISTADO = `${BASE}/alumnos/aulas/aulas_horarios`;
const URL_DETALLE = `${BASE}/secciones/academicas/aulas/aulas_horarios-detalle.php`;

const PUERTO = Number(process.env.PORT || 3000);
const ANIO = process.env.ANIO || String(new Date().getFullYear());
const PERIODOS = (process.env.PERIODOS || "Anual,Primer Cuatrimestre,Segundo Cuatrimestre,Semanal")
  .split(",")
  .map((p) => p.trim())
  .filter(Boolean);
const REFRESCO_HORAS = Number(process.env.REFRESCO_HORAS || 6);
const CONCURRENCIA = Number(process.env.CONCURRENCIA || 4);
const CACHE_FILE = process.env.CACHE_FILE || "/data/cache.json";

const DIAS = {
  Lu: "Lunes",
  Mar: "Martes",
  Mie: "Miércoles",
  Mié: "Miércoles",
  Jue: "Jueves",
  Vie: "Viernes",
  Sáb: "Sábado",
  Sab: "Sábado",
  Dom: "Domingo",
};

const NOMBRES_DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

const estado = {
  datos: null,
  cargando: false,
  hechas: 0,
  total: 0,
  error: null,
};

const log = (...args) => console.log(new Date().toISOString(), ...args);

// ---------- utilidades HTML ----------
const decodificar = (s) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

const texto = (s) => decodificar(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

const opciones = (selectHtml) =>
  [...selectHtml.matchAll(/<option[^>]*value=['"]?([^'"\s>]+)['"]?[^>]*>([^<]*)/gi)].map((m) => ({
    valor: m[1],
    texto: texto(m[2]),
  }));

const select = (html, id) => {
  const m = html.match(new RegExp(`<select[^>]*id=['"]${id}['"][^>]*>([\\s\\S]*?)</select>`, "i"));
  return m ? m[1] : "";
};

async function post(url, params, intentos = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "AulaLibre/1.0" },
        body: new URLSearchParams(params),
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      if (i >= intentos) throw e;
      await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
}

// ---------- scraping ----------
async function obtenerListado() {
  const html = await post(URL_LISTADO, { js: "1", ft: "aulas_horarios" });
  const edificios = opciones(select(html, "edificio"));
  if (edificios.length === 0) throw new Error("No se encontraron edificios en el sitio de la UNS");
  const aulas = [];
  for (const ed of edificios) {
    for (const op of opciones(select(html, `ed_${ed.valor}`))) {
      const [nombre, ...resto] = op.texto.split(" - ");
      aulas.push({
        edificioId: ed.valor,
        edificio: ed.texto,
        id: op.valor,
        nombre: nombre.trim(),
        descripcion: resto.join(" - ").replace(/\s*-\s*$/, "").trim(),
        capacidad: null,
      });
    }
  }
  return aulas;
}

const aIso = (dmy) => {
  const [d, m, a] = dmy.split("-");
  return `${a}-${m}-${d}`;
};

function parsearDetalle(html, aula, periodo) {
  const nombre = html.match(/- Aula:<\/span>\s*<span class="titulo">([^<]*)<\/span>/);
  if (nombre && texto(nombre[1])) aula.nombre = texto(nombre[1]);
  const cap = html.match(/Capacidad:\s*<strong>(\d+)<\/strong>/);
  if (cap) aula.capacidad = Number(cap[1]);

  const reservas = [];
  for (const tr of html.matchAll(/<tr([^>]*)>([\s\S]*?)<\/tr>/gi)) {
    const celdas = [...tr[2].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => texto(m[1]));
    // Tabla "Préstamos de Aulas": fecha | solicitante | hora | observación
    const prestamo = celdas[0]?.match(/^(\d\d)\/(\d\d)\/(\d{4})$/);
    if (prestamo && /^\d\d:\d\d\/\d\d:\d\d$/.test(celdas[2] || "")) {
      const fecha = `${prestamo[3]}-${prestamo[2]}-${prestamo[1]}`;
      const [inicio, fin] = celdas[2].split("/");
      reservas.push({
        edificioId: aula.edificioId,
        aulaId: aula.id,
        periodo: "Préstamo",
        dia: NOMBRES_DIAS[new Date(fecha + "T12:00:00Z").getUTCDay()],
        inicio,
        fin,
        desde: fecha,
        hasta: fecha,
        comision: "",
        materia: celdas[1],
        faltaConfirmar: false,
      });
      continue;
    }
    const hora = celdas.findIndex((c) => /^\d\d:\d\d\/\d\d:\d\d$/.test(c));
    if (hora < 1) continue;
    const [inicio, fin] = celdas[hora].split("/");
    const fechas = (celdas[hora + 1] || "").match(/\d\d-\d\d-\d{4}/g) || [];
    reservas.push({
      edificioId: aula.edificioId,
      aulaId: aula.id,
      periodo,
      dia: DIAS[celdas[hora - 1]] || celdas[hora - 1],
      inicio,
      fin,
      desde: fechas[0] ? aIso(fechas[0]) : null,
      hasta: fechas[1] ? aIso(fechas[1]) : null,
      comision: (celdas[hora + 3] || "").replace(/\s*\(Inscrip\.[^)]*\)/, ""),
      materia: celdas[hora + 4] || "",
      faltaConfirmar: /Falta Confirmar/i.test(tr[1]),
    });
  }
  return reservas;
}

async function actualizar() {
  if (estado.cargando) return;
  estado.cargando = true;
  estado.error = null;
  try {
    log("Actualizando datos desde", BASE, "año", ANIO, "periodos", PERIODOS.join(", "));
    const aulas = await obtenerListado();
    const tareas = aulas.flatMap((aula) => PERIODOS.map((periodo) => ({ aula, periodo })));
    estado.hechas = 0;
    estado.total = tareas.length;

    const reservas = [];
    const vistas = new Set();
    let fallas = 0;
    let siguiente = 0;
    const trabajador = async () => {
      while (siguiente < tareas.length) {
        const { aula, periodo } = tareas[siguiente++];
        try {
          const html = await post(URL_DETALLE, {
            edificio: aula.edificioId,
            aula: aula.id,
            cuat: periodo,
            anio: ANIO,
          });
          for (const r of parsearDetalle(html, aula, periodo)) {
            // Los préstamos se repiten en la consulta de cada periodo.
            const clave = [r.edificioId, r.aulaId, r.periodo, r.dia, r.inicio, r.fin, r.desde, r.comision, r.materia].join("|");
            if (!vistas.has(clave)) {
              vistas.add(clave);
              reservas.push(r);
            }
          }
        } catch (e) {
          fallas++;
          log(`Error en ${aula.edificio} / ${aula.nombre} / ${periodo}:`, e.message);
        }
        estado.hechas++;
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCIA }, trabajador));

    // Si falla más del 5% de las consultas se conservan los datos anteriores.
    if (fallas > tareas.length * 0.05) throw new Error(`Fallaron ${fallas} de ${tareas.length} consultas`);

    estado.datos = { actualizado: new Date().toISOString(), anio: ANIO, periodos: PERIODOS, aulas, reservas };
    await fs.mkdir(path.dirname(CACHE_FILE), { recursive: true });
    await fs.writeFile(CACHE_FILE, JSON.stringify(estado.datos));
    log(`Listo: ${aulas.length} aulas, ${reservas.length} reservas, ${fallas} fallas`);
  } catch (e) {
    estado.error = e.message;
    log("Error al actualizar:", e.message);
  } finally {
    estado.cargando = false;
  }
}

async function leerCache() {
  try {
    estado.datos = JSON.parse(await fs.readFile(CACHE_FILE, "utf8"));
    log("Cache cargada:", estado.datos.actualizado);
  } catch {
    log("Sin cache previa");
  }
}

// ---------- servidor ----------
const responder = (res, codigo, cuerpo) => {
  res.writeHead(codigo, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(cuerpo));
};

const progreso = () => ({
  cargando: estado.cargando,
  hechas: estado.hechas,
  total: estado.total,
  error: estado.error,
  actualizado: estado.datos?.actualizado ?? null,
});

http
  .createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/api/aulas") {
      if (estado.datos) return responder(res, 200, { ...estado.datos, actualizando: estado.cargando });
      return responder(res, 503, progreso());
    }
    if (url.pathname === "/api/estado") return responder(res, 200, progreso());
    if (url.pathname === "/api/actualizar" && req.method === "POST") {
      actualizar();
      return responder(res, 202, progreso());
    }
    responder(res, 404, { error: "No encontrado" });
  })
  .listen(PUERTO, () => log(`Escuchando en :${PUERTO}`));

await leerCache();
const vencida =
  !estado.datos || Date.now() - new Date(estado.datos.actualizado).getTime() > REFRESCO_HORAS * 3600e3;
if (vencida) actualizar();
setInterval(actualizar, REFRESCO_HORAS * 3600e3);
