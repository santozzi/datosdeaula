// Qué edificios tiene el modelo, de dónde sale cada uno y en qué piso va cada aula.
// `codigo` es el mismo edificioId que usa el sitio de la UNS (y /api/aulas).
//
// No hay planos públicos con la posición de cada aula: el contorno de los
// edificios es real (OpenStreetMap), el piso se deduce de la numeración cuando
// se puede y la posición dentro del piso es esquemática. Para corregir un aula a
// mano, agregala en PISOS_MANUALES y volvé a correr `node construir.mjs`.

// "edificioId|aulaId": piso   (p. ej. "002|81": 1)
export const PISOS_MANUALES = {};

// limites: [oeste, sur, este, norte]
export const SECTORES = [
  { id: "alem", nombre: "Alem", limites: [-62.2712, -38.7034, -62.2668, -38.7001] },
  { id: "palihue", nombre: "Palihue", limites: [-62.2541, -38.6966, -62.2468, -38.6933] },
  { id: "utn", nombre: "UTN", limites: [-62.2655, -38.7111, -62.2633, -38.7097] },
  { id: "educacion", nombre: "Educación", limites: [-62.2626, -38.7130, -62.2609, -38.7117] },
  { id: "virtual", nombre: "Virtual", limites: null },
];

const porCentena = (nombre) => {
  const m = nombre.match(/^(\d)\d\d(?!\d)/);
  return m ? { piso: Number(m[1]), origen: "numeracion" } : null;
};
const planta = { piso: 0, origen: "supuesto" };

// Los equipos "aula híbrida móvil" no son un lugar fijo.
export const esMovil = (nombre) => /M[OÓ]VIL/i.test(nombre);

// osm: id del contorno. niveles: plantas sobre el suelo, si OSM no las trae o son dudosas.
export const EDIFICIOS = [
  {
    codigo: "002",
    nombre: "ALEM",
    corto: "Alem",
    sector: "alem",
    partes: [{ id: "principal", osm: "relation/1555571", niveles: 4 }],
    piso: (n) =>
      /^-\d/.test(n) || /^SUBSUELO/i.test(n) ? { piso: -1, origen: "numeracion" } : porCentena(n) ?? planta,
  },
  {
    codigo: "001",
    nombre: "12 DE OCTUBRE",
    corto: "12 de Octubre",
    sector: "alem",
    // La sala de conferencias está en el 8.º piso (sitio de Cs. de la Educación)
    partes: [{ id: "principal", osm: "way/109894940", niveles: 9 }],
    piso: (n) => {
      const m = n.match(/^(\d)\d(?!\d)/);
      return m ? { piso: Number(m[1]), origen: "numeracion" } : planta;
    },
  },
  {
    codigo: "003",
    nombre: "BIOLOGIA",
    corto: "Biología",
    sector: "alem",
    partes: [{ id: "principal", osm: "way/265234011", niveles: 2 }],
    piso: () => planta,
  },
  {
    codigo: "006",
    nombre: "METALURGIA",
    corto: "Metalurgia",
    sector: "alem",
    partes: [{ id: "principal", osm: "way/109894937", niveles: 2 }],
    piso: () => planta,
  },
  {
    codigo: "004",
    nombre: "PROGRAMA DE IDIOMA INGLES",
    corto: "Idioma Inglés",
    sector: "alem",
    ubicacion: "aproximada", // San Juan 645: se usa el edificio más cercano
    partes: [{ id: "principal", osm: "way/109918306", niveles: 1 }],
    piso: () => planta,
  },
  {
    codigo: "005",
    nombre: "PALIHUE - COMPLEJO NUEVO",
    corto: "Aulas Palihue",
    sector: "palihue",
    // Reparto deducido: el edificio más nuevo (1310 m², un aula muy grande)
    // coincide con las aulas 16 a 19 y la superficie del resto con las otras tandas.
    partes: [
      { id: "azul", nombre: "Aulas Azul", osm: "way/109899164" },
      { id: "rojo", nombre: "Aulas Rojo", osm: "way/109899151" },
      { id: "verde", nombre: "Aulas Verde", osm: "way/668890173" },
    ],
    parte: (n) => {
      const movil = n.match(/_E([ARV])$/);
      if (movil) return { A: "azul", R: "rojo", V: "verde" }[movil[1]];
      const num = Number(n);
      return num <= 5 ? "azul" : num <= 15 ? "rojo" : "verde";
    },
    piso: () => ({ piso: 0, origen: "osm" }), // edificios de una planta
  },
  {
    codigo: "007",
    nombre: "AGRONOMIA",
    corto: "Agronomía",
    sector: "palihue",
    partes: [
      { id: "anexo", osm: "way/109899152" },
      { id: "monoblock", nombre: "Agronomía (monoblock)", osm: "way/109899155" },
    ],
    parte: () => "anexo",
    piso: () => planta,
  },
  {
    codigo: "011",
    nombre: "ECONOMIA",
    corto: "Economía",
    sector: "palihue",
    partes: [{ id: "principal", osm: "way/444573827" }],
    piso: () => planta,
  },
  {
    codigo: "013",
    nombre: "DIEC-Palihue",
    corto: "Ing. Eléctrica (DIEC)",
    sector: "palihue",
    partes: [{ id: "principal", osm: "way/445514690" }],
    piso: () => planta,
  },
  {
    codigo: "014",
    nombre: "DERECHO",
    corto: "Derecho",
    sector: "palihue",
    partes: [{ id: "principal", osm: "way/1066122636" }],
    piso: () => planta,
  },
  {
    codigo: "008",
    nombre: "UTN",
    corto: "UTN",
    sector: "utn",
    // OSM dice 5 plantas, pero hay aulas numeradas hasta la 905
    partes: [{ id: "principal", osm: "way/265262202", niveles: 10 }],
    piso: (n) => porCentena(n) ?? planta,
  },
  {
    codigo: "016",
    nombre: "DEPTO CIENCIAS DE LA EDUCACIÓN - EDIFICIO ALEM",
    corto: "Educación",
    sector: "educacion",
    ubicacion: "aproximada", // Alem 235: se usa el edificio más cercano
    partes: [{ id: "principal", cercaDe: [-38.7123546, -62.2617772] }],
    piso: () => ({ piso: 1, origen: "documentado" }), // "Av. Alem 235, 1.º piso"
  },
  { codigo: "010", nombre: "VIRTUAL UNS", corto: "Virtual UNS", sector: "virtual", virtual: true },
  { codigo: "009", nombre: "VIRTUAL ZONA", corto: "Virtual PEUZO", sector: "virtual", virtual: true },
];
