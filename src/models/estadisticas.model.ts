import { aulaSeparadaPorDia } from "./aula.model.ts";

// Franja que se analiza, la misma que muestra la app: de 8 a 23
export const HORAS_ANALIZADAS = Array.from({ length: 15 }, (_, i) => i + 8);
const HABILES = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"];
export const DIAS_ANALIZADOS = [...HABILES, "Sábado"];

export interface UsoAula {
  id: string;
  aula: string;
  edificio: string;
  capacidad: number | null;
  // Horas reservadas de lunes a viernes
  horas: number;
}

export interface UsoEdificio {
  edificio: string;
  aulas: number;
  ocupacion: number;
}

export interface Estadisticas {
  aulas: UsoAula[];
  edificios: UsoEdificio[];
  // ocupación (0 a 1) por día y hora
  porHora: Record<string, number[]>;
  ocupacion: number;
  sinUso: number;
  pico: { dia: string; hora: number; ocupacion: number } | null;
}

// Las aulas virtuales y los equipos móviles no ocupan un lugar
const esFisica = (aula: aulaSeparadaPorDia) =>
  !/^VIRTUAL/i.test(aula.edificio) && !/M[OÓ]VIL/i.test(aula.aula);

export const calcularEstadisticas = (aulasPorDia: aulaSeparadaPorDia[]): Estadisticas => {
  const fisicas = aulasPorDia.filter(esFisica);
  const porAula = new Map<string, UsoAula>();
  const ocupadas = Object.fromEntries(DIAS_ANALIZADOS.map((dia) => [dia, HORAS_ANALIZADAS.map(() => 0)]));

  fisicas.forEach((a) => {
    if (!porAula.has(a.id))
      porAula.set(a.id, { id: a.id, aula: a.aula, edificio: a.edificio, capacidad: a.capacidad, horas: 0 });
    HORAS_ANALIZADAS.forEach((h, i) => {
      if (!a.diaReservaArray[h].reservado) return;
      if (ocupadas[a.diaDeLaSemana]) ocupadas[a.diaDeLaSemana][i]++;
      if (HABILES.includes(a.diaDeLaSemana)) porAula.get(a.id)!.horas++;
    });
  });

  const aulas = [...porAula.values()];
  const horasPosibles = HABILES.length * HORAS_ANALIZADAS.length;
  const ocupacionDe = (lista: UsoAula[]) =>
    lista.length == 0 ? 0 : lista.reduce((s, a) => s + a.horas, 0) / (lista.length * horasPosibles);

  const porEdificio = new Map<string, UsoAula[]>();
  aulas.forEach((a) => porEdificio.set(a.edificio, [...(porEdificio.get(a.edificio) ?? []), a]));

  const porHora = Object.fromEntries(
    DIAS_ANALIZADOS.map((dia) => [dia, ocupadas[dia].map((n) => (aulas.length == 0 ? 0 : n / aulas.length))])
  );
  const franjas = DIAS_ANALIZADOS.flatMap((dia) =>
    porHora[dia].map((ocupacion, i) => ({ dia, hora: HORAS_ANALIZADAS[i], ocupacion }))
  );
  const pico = franjas.reduce((a, b) => (b.ocupacion > a.ocupacion ? b : a));

  return {
    aulas,
    edificios: [...porEdificio]
      .map(([edificio, lista]) => ({ edificio, aulas: lista.length, ocupacion: ocupacionDe(lista) }))
      .sort((a, b) => b.ocupacion - a.ocupacion),
    porHora,
    ocupacion: ocupacionDe(aulas),
    sinUso: aulas.filter((a) => a.horas == 0).length,
    pico: pico.ocupacion > 0 ? pico : null,
  };
};
