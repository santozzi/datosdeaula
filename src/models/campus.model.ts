// Modelo 3D que entrega /api/modelo/v1/campus.json (ver modelo-uns/README.md).
// Puntos en metros: [este, norte] respecto del centro de cada sector.
export type Punto = [number, number];

export interface ParteEdificio {
  id: string;
  nombre: string;
  contorno: Punto[];
  huecos: Punto[][];
  niveles: number;
  altura: number;
}

export interface AulaModelo {
  id: string;
  nombre: string;
  parte: string;
  // null: equipo móvil, sin lugar fijo
  piso: number | null;
  pisoOrigen: string;
  x?: number;
  y?: number;
  ancho?: number;
  largo?: number;
  giro?: number;
}

export interface EdificioModelo {
  codigo: string;
  nombre: string;
  corto: string;
  sector: string;
  ubicacion: "confirmada" | "aproximada" | "virtual";
  partes: ParteEdificio[];
  aulas: AulaModelo[];
}

export interface SectorModelo {
  id: string;
  nombre: string;
  ancho: number;
  alto: number;
  contexto: { nombre: string | null; contorno: Punto[]; huecos: Punto[][]; altura: number }[];
  calles: { tipo: string; ancho: number; puntos: Punto[] }[];
  superficies: { tipo: string; contorno: Punto[] }[];
  arboles: Punto[];
}

export interface Campus {
  version: number;
  atribucion: string;
  sectores: SectorModelo[];
  edificios: EdificioModelo[];
}

export const nombrePiso = (piso: number) =>
  piso < 0 ? "Subsuelo" : piso == 0 ? "Planta baja" : `Piso ${piso}`;
