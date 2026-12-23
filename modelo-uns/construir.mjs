// Genera datos/campus.json, campus.geojson y campus.glb.
//   node construir.mjs [URL de /api/aulas]
// Los mapas de OpenStreetMap se guardan en fuentes/ (borrá esa carpeta para actualizarlos).
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ExtrudeGeometry, Path, Shape, Vector2 } from "three";
import { EDIFICIOS, PISOS_MANUALES, SECTORES, esMovil } from "./config.mjs";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const URL_AULAS = process.argv[2] || "http://localhost:3010/api/aulas";
const r1 = (n) => Math.round(n * 100) / 100;

// ---------- fuentes ----------
async function mapaDe(sector) {
  const archivo = path.join(AQUI, "fuentes", `${sector.id}.json`);
  try {
    return JSON.parse(await fs.readFile(archivo, "utf8"));
  } catch {
    const url = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${sector.limites.join(",")}`;
    const res = await fetch(url, { headers: { "User-Agent": "campus-model-builder/1.0" }, signal: AbortSignal.timeout(40000) });
    if (!res.ok) throw new Error(`OpenStreetMap ${sector.id}: HTTP ${res.status}`);
    const texto = await res.text();
    await fs.mkdir(path.dirname(archivo), { recursive: true });
    await fs.writeFile(archivo, texto);
    return JSON.parse(texto);
  }
}

// ---------- geometría 2D (metros: x = este, y = norte) ----------
const proyector = ([lon0, lat0]) => {
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  return {
    aMetros: (lon, lat) => [r1((lon - lon0) * kx), r1((lat - lat0) * 110940)],
    aGeo: ([x, y]) => [+(lon0 + x / kx).toFixed(7), +(lat0 + y / 110940).toFixed(7)],
  };
};

const area = (p) => p.reduce((s, [x, y], i) => {
  const [u, v] = p[(i + 1) % p.length];
  return s + x * v - u * y;
}, 0) / 2;

const centro = (p) => [
  p.reduce((s, q) => s + q[0], 0) / p.length,
  p.reduce((s, q) => s + q[1], 0) / p.length,
];

const adentro = ([x, y], p) => {
  let si = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i];
    const [xj, yj] = p[j];
    if (yi > y != yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) si = !si;
  }
  return si;
};

const rotar = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

// Recorta un polígono a un rectángulo (Sutherland–Hodgman)
const recortar = (p, [x0, y0, x1, y1]) => {
  const lados = [
    [(q) => q[0] >= x0, (a, b) => (x0 - a[0]) / (b[0] - a[0])],
    [(q) => q[0] <= x1, (a, b) => (x1 - a[0]) / (b[0] - a[0])],
    [(q) => q[1] >= y0, (a, b) => (y0 - a[1]) / (b[1] - a[1])],
    [(q) => q[1] <= y1, (a, b) => (y1 - a[1]) / (b[1] - a[1])],
  ];
  return lados.reduce((pol, [dentro, corte]) => {
    const sale = [];
    pol.forEach((b, i) => {
      const a = pol[(i + pol.length - 1) % pol.length];
      const t = () => {
        const k = corte(a, b);
        return [r1(a[0] + (b[0] - a[0]) * k), r1(a[1] + (b[1] - a[1]) * k)];
      };
      if (dentro(b)) {
        if (!dentro(a)) sale.push(t());
        sale.push(b);
      } else if (dentro(a)) sale.push(t());
    });
    return sale;
  }, p);
};

// Recorta una línea al rectángulo; puede quedar partida en varios tramos
const recortarLinea = (linea, [x0, y0, x1, y1]) => {
  const tramos = [];
  let actual = [];
  for (let i = 1; i < linea.length; i++) {
    const [a, b] = [linea[i - 1], linea[i]];
    const d = [b[0] - a[0], b[1] - a[1]];
    let [t0, t1] = [0, 1];
    for (const [p, q] of [[-d[0], a[0] - x0], [d[0], x1 - a[0]], [-d[1], a[1] - y0], [d[1], y1 - a[1]]]) {
      if (p == 0) { if (q < 0) t1 = -1; }
      else if (p < 0) t0 = Math.max(t0, q / p);
      else t1 = Math.min(t1, q / p);
    }
    if (t0 > t1) continue;
    const en = (t) => [r1(a[0] + d[0] * t), r1(a[1] + d[1] * t)];
    if (t0 > 0 || actual.length == 0) {
      if (actual.length > 1) tramos.push(actual);
      actual = [en(t0)];
    }
    actual.push(en(t1));
    if (t1 < 1) { tramos.push(actual); actual = []; }
  }
  if (actual.length > 1) tramos.push(actual);
  return tramos;
};

// ---------- distribución esquemática de aulas ----------
// Ubica `aulas` en una grilla alineada con el lado más largo del edificio, con
// el tamaño de celda más grande que permita que entren todas.
function distribuir(contorno, huecos, aulas) {
  let largo = 0;
  let angulo = 0;
  contorno.forEach((a, i) => {
    const b = contorno[(i + 1) % contorno.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l > largo) [largo, angulo] = [l, Math.atan2(b[1] - a[1], b[0] - a[0])];
  });
  const P = contorno.map((q) => rotar(q, -angulo));
  const H = huecos.map((h) => h.map((q) => rotar(q, -angulo)));
  const xs = P.map((q) => q[0]);
  const ys = P.map((q) => q[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const libre = (cx, cy, m) => {
    for (const dx of [-1, -0.5, 0, 0.5, 1])
      for (const dy of [-1, -0.5, 0, 0.5, 1]) {
        const q = [cx + dx * m, cy + dy * m];
        if (!adentro(q, P) || H.some((h) => adentro(q, h))) return false;
      }
    return true;
  };
  let lado = 16;
  let celdas = [];
  for (; lado > 1.5; lado *= 0.94) {
    celdas = [];
    for (const [ox, oy] of [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5], [0.25, 0.25]]) {
      const prueba = [];
      for (let y = y0 + lado * (0.5 + oy); y < y1; y += lado)
        for (let x = x0 + lado * (0.5 + ox); x < x1; x += lado) if (libre(x, y, lado * 0.47)) prueba.push([x, y]);
      if (prueba.length > celdas.length) celdas = prueba;
    }
    if (celdas.length >= aulas.length) break;
  }
  if (celdas.length < aulas.length) throw new Error("No entran las aulas en el edificio");

  // Aulas de número parecido quedan cerca: se recorre alrededor del patio si lo
  // hay, o a lo largo del edificio.
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const orden = H.length > 0
    ? ([x, y]) => Math.atan2(y - cy, x - cx)
    : ([x, y]) => (x1 - x0 >= y1 - y0 ? x * 1000 + y : y * 1000 + x);
  celdas.sort((a, b) => orden(a) - orden(b));
  return aulas.map((aula, i) => {
    const c = celdas[Math.floor(((i + 0.5) * celdas.length) / aulas.length)];
    const [x, y] = rotar(c, angulo);
    // El tamaño acompaña a la capacidad
    const t = lado * (0.58 + 0.34 * Math.sqrt(Math.min(aula.capacidad ?? 0, 200) / 200));
    return { ...aula, x: r1(x), y: r1(y), ancho: r1(t), largo: r1(t), giro: +angulo.toFixed(4) };
  });
}

// ---------- armado ----------
const datosAulas = await (await fetch(URL_AULAS)).json();
if (!datosAulas.aulas) throw new Error(`${URL_AULAS} todavía no tiene datos`);
const aulasDe = (codigo) => datosAulas.aulas
  .filter((a) => a.edificioId == codigo)
  .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { numeric: true }));

const ANCHO_CALLE = { primary: 12, secondary: 10, residential: 8, living_street: 6, service: 4, pedestrian: 4, footway: 2, path: 1.5, steps: 2, track: 3 };
const sectores = [];
const edificios = [];

for (const sector of SECTORES) {
  if (!sector.limites) {
    sectores.push({ id: sector.id, nombre: sector.nombre, origen: null, ancho: 70, alto: 40, contexto: [], calles: [], superficies: [], arboles: [] });
    EDIFICIOS.filter((e) => e.sector == sector.id).forEach((e, i) => {
      const x = i == 0 ? -16 : 16;
      const contorno = [[x - 12, -10], [x + 12, -10], [x + 12, 10], [x - 12, 10]];
      const aulas = distribuir(contorno, [], aulasDe(e.codigo).map((a) => ({ id: a.id, nombre: a.nombre, capacidad: a.capacidad, parte: "principal", piso: 0, pisoOrigen: "virtual" })));
      edificios.push({
        codigo: e.codigo, nombre: e.nombre, corto: e.corto, sector: sector.id, ubicacion: "virtual",
        partes: [{ id: "principal", nombre: e.corto, contorno, huecos: [], niveles: 1, altura: 4, alturaOrigen: "virtual", osm: null }],
        aulas: aulas.map(({ capacidad: _, ...a }) => a),
      });
    });
    continue;
  }

  const [o, s, e, n] = sector.limites;
  const origen = [(o + e) / 2, (s + n) / 2];
  const { aMetros } = proyector(origen);
  const [x1, y1] = aMetros(e, n);
  const marco = [-x1, -y1, x1, y1];
  const mapa = await mapaDe(sector);
  const nodos = new Map(mapa.elements.filter((q) => q.type == "node").map((q) => [q.id, q]));
  const vias = new Map(mapa.elements.filter((q) => q.type == "way").map((q) => [q.id, q]));
  const linea = (via) => via.nodes.map((id) => nodos.get(id)).filter(Boolean).map((q) => aMetros(q.lon, q.lat));
  const anillo = (via, sentido = 1) => {
    const p = linea(via);
    if (via.nodes[0] == via.nodes.at(-1)) p.pop();
    return Math.sign(area(p)) == sentido ? p : p.reverse();
  };

  // Contornos de todos los edificios del mapa
  const construcciones = new Map();
  for (const q of mapa.elements) {
    if (!q.tags?.building) continue;
    if (q.type == "way" && q.nodes[0] == q.nodes.at(-1)) construcciones.set(`way/${q.id}`, { tags: q.tags, contorno: anillo(q), huecos: [] });
    if (q.type == "relation") {
      const de = (rol) => q.members.filter((m) => m.role == rol && vias.has(m.ref)).map((m) => vias.get(m.ref));
      const [fuera] = de("outer");
      if (fuera) construcciones.set(`relation/${q.id}`, { tags: q.tags, contorno: anillo(fuera), huecos: de("inner").map((v) => anillo(v, -1)) });
    }
  }
  const alturaDe = (tags) =>
    tags.height ? parseFloat(tags.height) : tags["building:levels"] ? tags["building:levels"] * 3.2 : tags.building == "roof" ? 3 : 4;

  const usados = new Set();
  for (const def of EDIFICIOS.filter((q) => q.sector == sector.id)) {
    const partes = def.partes.map((parte) => {
      let osm = parte.osm;
      if (parte.cercaDe) {
        const p = aMetros(parte.cercaDe[1], parte.cercaDe[0]);
        const dist = ({ contorno }) => adentro(p, contorno) ? 0 : Math.min(...contorno.map((a, i) => {
          const b = contorno[(i + 1) % contorno.length];
          const d = [b[0] - a[0], b[1] - a[1]];
          const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2)));
          return Math.hypot(a[0] + d[0] * t - p[0], a[1] + d[1] * t - p[1]);
        }));
        const cerca = [...construcciones].map(([id, c]) => [id, dist(c)]).sort((a, b) => a[1] - b[1]);
        if (!cerca.length) throw new Error(`Sin edificios cerca de ${def.nombre}`);
        osm = cerca[0][0];
        console.log(`${def.nombre}: ${osm} a ${cerca[0][1].toFixed(0)} m`, construcciones.get(osm).tags);
      }
      const c = construcciones.get(osm);
      if (!c) throw new Error(`No está ${osm} (${def.nombre})`);
      usados.add(osm);
      const niveles = Math.max(parte.niveles ?? Number(c.tags["building:levels"] ?? 1), 1);
      // Se descarta la altura del mapa si no alcanza para la cantidad de plantas
      const medida = c.tags.height && parseFloat(c.tags.height) / niveles >= 2.7;
      return {
        id: parte.id, nombre: parte.nombre ?? def.corto, osm, contorno: c.contorno, huecos: c.huecos,
        niveles, altura: r1(medida ? parseFloat(c.tags.height) : niveles * 3.6),
        alturaOrigen: medida ? "osm" : "estimada",
      };
    });

    const grupos = new Map();
    for (const a of aulasDe(def.codigo)) {
      const parte = def.parte?.(a.nombre) ?? partes[0].id;
      const manual = PISOS_MANUALES[`${def.codigo}|${a.id}`];
      const { piso, origen: pisoOrigen } = esMovil(a.nombre)
        ? { piso: null, origen: "movil" }
        : manual !== undefined ? { piso: manual, origen: "manual" } : def.piso(a.nombre);
      const clave = `${parte}|${piso}`;
      if (!grupos.has(clave)) grupos.set(clave, []);
      grupos.get(clave).push({ id: a.id, nombre: a.nombre, capacidad: a.capacidad, parte, piso, pisoOrigen });
    }
    const aulas = [...grupos.values()].flatMap((g) => {
      const parte = partes.find((p) => p.id == g[0].parte);
      // Si la numeración llega más arriba que lo declarado, manda la numeración
      if (g[0].piso != null && g[0].piso >= parte.niveles) {
        parte.niveles = g[0].piso + 1;
        parte.altura = r1(parte.niveles * 3.6);
        parte.alturaOrigen = "estimada";
      }
      return g[0].piso == null ? g : distribuir(parte.contorno, parte.huecos, g);
    }).map(({ capacidad: _, ...a }) => a);
    edificios.push({ codigo: def.codigo, nombre: def.nombre, corto: def.corto, sector: sector.id, ubicacion: def.ubicacion ?? "confirmada", partes, aulas });
  }

  const contexto = [...construcciones].filter(([id, c]) => !usados.has(id) && recortar(c.contorno, marco).length == c.contorno.length)
    .map(([id, c]) => ({ osm: id, nombre: c.tags.name ?? null, contorno: c.contorno, huecos: c.huecos, altura: r1(alturaDe(c.tags)) }));
  const calles = [];
  const superficies = [];
  const arboles = [];
  for (const q of vias.values()) {
    const t = q.tags ?? {};
    if (ANCHO_CALLE[t.highway] && t.area != "yes")
      recortarLinea(linea(q), marco).forEach((puntos) => calles.push({ tipo: t.highway, nombre: t.name ?? null, ancho: ANCHO_CALLE[t.highway], puntos }));
    const tipo = t.amenity == "parking" ? "estacionamiento" : t.leisure == "pitch" ? "cancha"
      : ["grass", "recreation_ground"].includes(t.landuse) || ["park", "garden"].includes(t.leisure) ? "verde" : null;
    if (tipo && q.nodes[0] == q.nodes.at(-1)) {
      const contorno = recortar(anillo(q), marco);
      if (contorno.length > 2) superficies.push({ tipo, contorno });
    }
    if (t.natural == "tree_row")
      recortarLinea(linea(q), marco).forEach((p) => p.slice(1).forEach((b, i) => {
        const a = p[i];
        const pasos = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8));
        for (let k = 0; k < pasos; k++) arboles.push([r1(a[0] + ((b[0] - a[0]) * k) / pasos), r1(a[1] + ((b[1] - a[1]) * k) / pasos)]);
      }));
  }
  for (const q of nodos.values()) if (q.tags?.natural == "tree") {
    const p = aMetros(q.lon, q.lat);
    if (Math.abs(p[0]) < x1 && Math.abs(p[1]) < y1) arboles.push(p);
  }
  sectores.push({ id: sector.id, nombre: sector.nombre, origen, ancho: r1(2 * x1), alto: r1(2 * y1), contexto, calles, superficies, arboles });
}

const sinModelo = [...new Set(datosAulas.aulas.map((a) => a.edificioId))].filter((c) => !EDIFICIOS.some((e) => e.codigo == c));
if (sinModelo.length) console.warn("Edificios sin modelo:", sinModelo.join(", "));

const campus = {
  version: 1,
  generado: new Date().toISOString().slice(0, 10),
  unidades: "metros; x = este, y = norte, relativos al origen [lon, lat] de cada sector",
  atribucion: "Contornos © colaboradores de OpenStreetMap (ODbL 1.0) – https://www.openstreetmap.org/copyright",
  avisos: [
    "La posición de las aulas dentro de cada piso es esquemática, no es un plano.",
    "aula.pisoOrigen indica de dónde sale el piso: numeracion, documentado, osm, manual, supuesto, movil o virtual.",
  ],
  sectores,
  edificios,
};

// ---------- GeoJSON ----------
const geojson = {
  type: "FeatureCollection",
  attribution: campus.atribucion,
  features: edificios.filter((e) => e.ubicacion != "virtual").flatMap((e) => {
    const { aGeo } = proyector(sectores.find((s) => s.id == e.sector).origen);
    const cerrar = (p) => [...p, p[0]].map(aGeo);
    return [
      ...e.partes.map((p) => ({
        type: "Feature",
        properties: { tipo: "edificio", codigo: e.codigo, nombre: e.nombre, parte: p.id, niveles: p.niveles, altura: p.altura, ubicacion: e.ubicacion },
        geometry: { type: "Polygon", coordinates: [cerrar(p.contorno), ...p.huecos.map(cerrar)] },
      })),
      ...e.aulas.filter((a) => a.piso != null).map((a) => ({
        type: "Feature",
        properties: { tipo: "aula", edificio: e.codigo, id: a.id, nombre: a.nombre, piso: a.piso, pisoOrigen: a.pisoOrigen, posicion: "esquematica" },
        geometry: { type: "Point", coordinates: aGeo([a.x, a.y]) },
      })),
    ];
  }),
};

// ---------- GLB (y hacia arriba, metros reales, origen en el sector Alem) ----------
function armarGlb() {
  const trozos = [];
  let bytes = 0;
  const g = {
    asset: { version: "2.0", generator: "modelo-uns", copyright: campus.atribucion },
    scene: 0, scenes: [{ name: "UNS", nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [],
    materials: [
      { name: "edificio", pbrMetallicRoughness: { baseColorFactor: [0.18, 0.38, 0.64, 0.25], metallicFactor: 0 }, alphaMode: "BLEND" },
      { name: "aula", pbrMetallicRoughness: { baseColorFactor: [0.36, 0.75, 0.54, 1], metallicFactor: 0 } },
      { name: "entorno", pbrMetallicRoughness: { baseColorFactor: [0.85, 0.88, 0.92, 1], metallicFactor: 0 } },
    ],
  };
  const atributo = (datos, limites) => {
    const buf = Buffer.from(datos.buffer, datos.byteOffset, datos.byteLength);
    g.bufferViews.push({ buffer: 0, byteOffset: bytes, byteLength: buf.length, target: 34962 });
    trozos.push(buf);
    bytes += buf.length;
    const acc = { bufferView: g.bufferViews.length - 1, componentType: 5126, count: datos.length / 3, type: "VEC3" };
    if (limites) {
      const col = (k) => datos.filter((_, i) => i % 3 == k);
      acc.min = [0, 1, 2].map((k) => col(k).reduce((a, b) => Math.min(a, b)));
      acc.max = [0, 1, 2].map((k) => col(k).reduce((a, b) => Math.max(a, b)));
    }
    return g.accessors.push(acc) - 1;
  };
  const malla = (contorno, huecos, altura, material) => {
    const forma = new Shape(contorno.map(([x, y]) => new Vector2(x, y)));
    forma.holes = huecos.map((h) => new Path(h.map(([x, y]) => new Vector2(x, y))));
    let geo = new ExtrudeGeometry(forma, { depth: altura, bevelEnabled: false }).rotateX(-Math.PI / 2);
    if (geo.index) geo = geo.toNonIndexed();
    return g.meshes.push({ primitives: [{ attributes: { POSITION: atributo(geo.attributes.position.array, true), NORMAL: atributo(geo.attributes.normal.array) }, material }] }) - 1;
  };
  const nodo = (n) => g.nodes.push(n) - 1;
  const cubo = malla([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], [], 1, 1);
  const { aMetros } = proyector(sectores[0].origen);
  for (const s of sectores.filter((q) => q.origen)) {
    const [x, y] = aMetros(...s.origen);
    const hijos = edificios.filter((e) => e.sector == s.id).map((e) => nodo({
      name: `edificio_${e.codigo}_${e.corto}`,
      extras: { codigo: e.codigo, nombre: e.nombre },
      children: [
        ...e.partes.map((p) => nodo({ name: `contorno_${e.codigo}_${p.id}`, mesh: malla(p.contorno, p.huecos, p.altura, 0) })),
        ...e.aulas.filter((a) => a.piso != null).map((a) => {
          const p = e.partes.find((q) => q.id == a.parte);
          const alto = p.altura / p.niveles;
          return nodo({
            name: `aula_${e.codigo}_${a.id}`, mesh: cubo, extras: { codigo: e.codigo, id: a.id, nombre: a.nombre, piso: a.piso },
            translation: [a.x, a.piso * alto + 0.3, -a.y], rotation: [0, Math.sin(a.giro / 2), 0, Math.cos(a.giro / 2)], scale: [a.ancho, alto * 0.7, a.largo],
          });
        }),
      ],
    }));
    if (s.contexto.length) hijos.push(nodo({ name: `entorno_${s.id}`, children: s.contexto.map((c) => nodo({ name: c.nombre ?? c.osm, mesh: malla(c.contorno, c.huecos, c.altura, 2) })) }));
    g.scenes[0].nodes.push(nodo({ name: `sector_${s.id}`, translation: [x, 0, -y], children: hijos }));
  }
  g.buffers.push({ byteLength: bytes });
  let json = Buffer.from(JSON.stringify(g));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const cab = (largo, tipo) => { const b = Buffer.alloc(8); b.writeUInt32LE(largo, 0); b.writeUInt32LE(tipo, 4); return b; };
  const inicio = Buffer.alloc(12);
  inicio.write("glTF", 0);
  inicio.writeUInt32LE(2, 4);
  inicio.writeUInt32LE(12 + 8 + json.length + 8 + bytes, 8);
  return Buffer.concat([inicio, cab(json.length, 0x4e4f534a), json, cab(bytes, 0x004e4942), ...trozos]);
}

const salida = path.join(AQUI, "datos");
await fs.mkdir(salida, { recursive: true });
await fs.writeFile(path.join(salida, "campus.json"), JSON.stringify(campus));
await fs.writeFile(path.join(salida, "campus.geojson"), JSON.stringify(geojson));
await fs.writeFile(path.join(salida, "campus.glb"), armarGlb());
for (const e of edificios) {
  const pisos = {};
  e.aulas.forEach((a) => (pisos[a.piso ?? "móvil"] = (pisos[a.piso ?? "móvil"] ?? 0) + 1));
  console.log(e.codigo, e.corto, "| partes:", e.partes.map((p) => `${p.id} ${p.niveles}n ${p.altura}m`).join(", "), "| aulas por piso:", JSON.stringify(pisos));
}
