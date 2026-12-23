// API de solo lectura del modelo 3D de la UNS. Sin dependencias.
import http from "node:http";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

const PUERTO = Number(process.env.PORT || 3000);
const BASE = "/api/modelo/v1";
const leer = (nombre) => fs.readFile(new URL(`./datos/${nombre}`, import.meta.url));

const recurso = (cuerpo, tipo) => ({
  cuerpo,
  gzip: gzipSync(cuerpo),
  tipo,
  etag: `"${createHash("sha1").update(cuerpo).digest("hex").slice(0, 16)}"`,
});
const json = (valor) => recurso(Buffer.from(JSON.stringify(valor)), "application/json; charset=utf-8");

const textoCampus = await leer("campus.json");
const campus = JSON.parse(textoCampus);
const { atribucion } = campus;

const rutas = new Map([
  ["", json({
    nombre: "Modelo 3D de la Universidad Nacional del Sur",
    version: campus.version,
    generado: campus.generado,
    atribucion,
    avisos: campus.avisos,
    recursos: {
      [`${BASE}/campus.json`]: "Modelo completo",
      [`${BASE}/campus.geojson`]: "Edificios y aulas en coordenadas geográficas (Leaflet, QGIS, Mapbox)",
      [`${BASE}/campus.glb`]: "Modelo 3D (Blender, Unity, three.js, model-viewer)",
      [`${BASE}/edificios`]: "Lista de edificios",
      [`${BASE}/edificios/{codigo}`]: "Un edificio con su contorno y sus aulas",
      [`${BASE}/sectores/{id}`]: "Un sector con calles y entorno",
    },
  })],
  ["/campus.json", recurso(textoCampus, "application/json; charset=utf-8")],
  ["/campus.geojson", recurso(await leer("campus.geojson"), "application/geo+json; charset=utf-8")],
  ["/campus.glb", recurso(await leer("campus.glb"), "model/gltf-binary")],
  ["/edificios", json({
    atribucion,
    edificios: campus.edificios.map(({ codigo, nombre, corto, sector, ubicacion, partes, aulas }) => ({
      codigo, nombre, corto, sector, ubicacion, partes: partes.length, aulas: aulas.length,
    })),
  })],
  ...campus.edificios.map((e) => [`/edificios/${e.codigo}`, json({ atribucion, ...e })]),
  ...campus.sectores.map((s) => [`/sectores/${s.id}`, json({ atribucion, ...s })]),
]);
const noEncontrado = json({ error: "No encontrado", ayuda: BASE });

http
  .createServer((req, res) => {
    // Lectura abierta para que lo use cualquier otro proyecto
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (req.method == "OPTIONS") {
      res.writeHead(204, { "Access-Control-Allow-Methods": "GET, HEAD", "Access-Control-Allow-Headers": "*" });
      return res.end();
    }
    if (req.method != "GET" && req.method != "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD, OPTIONS" });
      return res.end();
    }
    const ruta = req.url.split("?")[0].replace(/\/+$/, "");
    const r = ruta.startsWith(BASE) ? rutas.get(ruta.slice(BASE.length)) : undefined;
    const { cuerpo, gzip, tipo, etag } = r ?? noEncontrado;
    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", "no-cache"); // se revalida con el ETag
    res.setHeader("Vary", "Accept-Encoding");
    if (r && req.headers["if-none-match"]?.includes(etag)) {
      res.writeHead(304);
      return res.end();
    }
    const comprimir = /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
    if (comprimir) res.setHeader("Content-Encoding", "gzip");
    const datos = comprimir ? gzip : cuerpo;
    res.writeHead(r ? 200 : 404, { "Content-Type": tipo, "Content-Length": datos.length });
    res.end(req.method == "HEAD" ? undefined : datos);
  })
  .listen(PUERTO, () => console.log(`Modelo UNS en :${PUERTO}${BASE}`));
