import { Aula, DIAS, Reserva } from "./aula.model.ts";
import { normalizar } from "./notas.model.ts";

// /api/historico
export interface ResumenHistorico {
  desde: number;
  descargando: { anio: number; hechas: number; total: number } | null;
  anios: { anio: number; actualizado: string; horasPorAula: Record<string, number> }[];
}

export interface ReservaHistorica extends Reserva {
  // Posiciones en `docentes`
  docentes: number[];
}

// /api/historico/2025
export interface AnioHistorico {
  anio: number;
  actualizado: string;
  docentes: string[];
  reservas: ReservaHistorica[];
}

export interface FiltrosHistorico {
  edificioId: string;
  aulaId: string;
  dia: string;
  busqueda: string;
}

export interface FilaReserva {
  clave: string;
  dia: string;
  horario: string;
  aula: string;
  edificio: string;
  materia: string;
  comision: string;
  periodo: string;
  desde: string | null;
  hasta: string | null;
  docentes: string[];
}

export interface FilaDocente {
  nombre: string;
  // Horas de clase en todo el año
  horas: number;
  reservas: FilaReserva[];
}

// "FERRARO, SEBASTIAN JOSE" -> "Ferraro, Sebastian Jose"
export const nombrePropio = (nombre: string) =>
  nombre.toLocaleLowerCase("es-AR").replace(/(^|[\s,'.-])(\p{L})/gu, (_, antes, letra) => antes + letra.toLocaleUpperCase("es-AR"));

const horasTotales = (r: Reserva) => {
  const minutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));
  const semanas = r.desde && r.hasta ? Math.floor((Date.parse(r.hasta) - Date.parse(r.desde)) / (7 * 24 * 3600e3)) + 1 : 1;
  return (Math.max(0, minutos(r.fin) - minutos(r.inicio)) / 60) * Math.max(1, semanas);
};

export const filtrarHistorico = (datos: AnioHistorico, aulas: Aula[], filtros: FiltrosHistorico) => {
  const porClave = new Map(aulas.map((a) => [`${a.edificioId}|${a.id}`, a]));
  const palabras = normalizar(filtros.busqueda).split(/[\s,]+/).filter(Boolean);
  const orden = (r: Reserva) => `${DIAS.indexOf(r.dia)}${r.inicio}`;

  const elegidas = datos.reservas.filter(
    (r) =>
      (filtros.edificioId == "" || r.edificioId == filtros.edificioId) &&
      (filtros.aulaId == "" || r.aulaId == filtros.aulaId) &&
      (filtros.dia == "" || r.dia == filtros.dia)
  );

  const filas: FilaReserva[] = [];
  const porDocente = new Map<string, FilaDocente & { vistas: Set<string> }>();
  [...elegidas]
    .sort((a, b) => orden(a).localeCompare(orden(b)))
    .forEach((r, i) => {
      const nombres = r.docentes.map((d) => nombrePropio(datos.docentes[d]));
      const generales = normalizar(`${r.materia} ${r.comision}`);
      const enMateria = palabras.every((p) => generales.includes(p));
      const coincide = (nombre: string) => {
        const texto = `${generales} ${normalizar(nombre)}`;
        return palabras.every((p) => texto.includes(p));
      };
      if (!enMateria && !nombres.some(coincide)) return;

      const aula = porClave.get(`${r.edificioId}|${r.aulaId}`);
      const fila: FilaReserva = {
        clave: String(i),
        dia: r.dia,
        horario: `${r.inicio}–${r.fin}`,
        aula: aula?.nombre ?? r.aulaId,
        edificio: aula?.edificio ?? "",
        materia: r.periodo != "Préstamo" ? r.materia : nombres.length > 0 ? "Préstamo del aula" : `Préstamo · ${r.materia.replace(/^[\s-]+/, "")}`,
        comision: r.comision,
        periodo: r.periodo,
        desde: r.desde,
        hasta: r.hasta,
        docentes: nombres,
      };
      filas.push(fila);
      nombres.filter(coincide).forEach((nombre) => {
        if (!porDocente.has(nombre)) porDocente.set(nombre, { nombre, horas: 0, reservas: [], vistas: new Set() });
        const docente = porDocente.get(nombre)!;
        docente.reservas.push(fila);
        // Dos comisiones juntas en la misma aula y horario se cuentan una vez
        const lugar = [r.edificioId, r.aulaId, r.dia, r.inicio, r.fin, r.desde].join("|");
        if (docente.vistas.has(lugar)) return;
        docente.vistas.add(lugar);
        docente.horas += horasTotales(r);
      });
    });

  return {
    reservas: filas,
    docentes: [...porDocente.values()].sort((a, b) => b.horas - a.horas || a.nombre.localeCompare(b.nombre, "es")),
  };
};
