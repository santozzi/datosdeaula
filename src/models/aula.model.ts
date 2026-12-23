import { HorasCheckbox } from "../App";

export const DIAS = [
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
  "Domingo",
];

// Datos que devuelve el backend (/api/aulas)
export interface Aula {
  edificioId: string;
  edificio: string;
  id: string;
  nombre: string;
  descripcion: string;
  capacidad: number | null;
}

export interface Reserva {
  edificioId: string;
  aulaId: string;
  periodo: string;
  dia: string;
  inicio: string;
  fin: string;
  desde: string | null;
  hasta: string | null;
  comision: string;
  materia: string;
  faltaConfirmar: boolean;
}

export interface DatosAulas {
  actualizado: string;
  anio: string;
  periodos: string[];
  aulas: Aula[];
  reservas: Reserva[];
  actualizando: boolean;
}

export interface ProgresoCarga {
  cargando: boolean;
  hechas: number;
  total: number;
  error: string | null;
  actualizado: string | null;
}

export interface PeriodoReserva {
  periodo: string;
  reservado: boolean;
  materia?: string;
}

export interface aulaSeparadaPorDia {
  id: string;
  diaDeLaSemana: string;
  fecha: string;
  aula: string;
  descripcion: string;
  edificio: string;
  capacidad: number | null;
  diaReservaArray: PeriodoReserva[];
}

// El sitio de la UNS envía textos en mayúsculas con las letras acentuadas en
// minúscula (p. ej. "QUíMICA"); esas palabras se pasan completas a mayúsculas.
export const corregirMayusculas = (texto: string) =>
  texto.replace(/\S+/g, (palabra) =>
    /[A-Z]/.test(palabra) && !/[a-z]/.test(palabra) ? palabra.toLocaleUpperCase("es-AR") : palabra
  );

// "101(ex-60 AB)-Exclusivo IQ" -> "101"
export const nombreCorto = (nombre: string) => {
  const corto = nombre.split(/\s*\(|\s*-\s*Exclusivo/i)[0].trim() || nombre;
  return corto.length > 10 ? corto.slice(0, 9) + "…" : corto;
};

// Devuelve "AAAA-MM-DD" del día `dia` en la semana (lunes a domingo) que contiene `fecha`.
export const fechaDelDia = (fecha: string, dia: string) => {
  const base = new Date(fecha + "T12:00:00");
  const lunes = new Date(base);
  lunes.setDate(base.getDate() - ((base.getDay() + 6) % 7));
  const d = new Date(lunes);
  d.setDate(lunes.getDate() + DIAS.indexOf(dia));
  return d.toISOString().slice(0, 10);
};

// Una entrada por aula y por día de la semana, aunque no tenga reservas.
// Solo se cuentan las reservas vigentes en la semana de `fecha`.
export const armarAulasPorDia = (
  datos: DatosAulas,
  fecha: string
): aulaSeparadaPorDia[] => {
  const porClave = new Map<string, aulaSeparadaPorDia>();
  const resultado: aulaSeparadaPorDia[] = [];
  const fechas = new Map(DIAS.map((dia) => [dia, fechaDelDia(fecha, dia)]));

  datos.aulas.forEach((aula) => {
    DIAS.forEach((dia) => {
      const entrada: aulaSeparadaPorDia = {
        id: `${aula.edificioId}|${aula.id}`,
        diaDeLaSemana: dia,
        fecha: fechas.get(dia)!,
        aula: aula.nombre,
        descripcion: aula.descripcion,
        edificio: aula.edificio,
        capacidad: aula.capacidad,
        diaReservaArray: Array.from({ length: 24 }, () => ({
          periodo: "",
          reservado: false,
        })),
      };
      porClave.set(`${aula.edificioId}|${aula.id}|${dia}`, entrada);
      resultado.push(entrada);
    });
  });

  datos.reservas.forEach((reserva) => {
    const entrada = porClave.get(
      `${reserva.edificioId}|${reserva.aulaId}|${reserva.dia}`
    );
    if (!entrada) return;
    const fechaDia = fechas.get(reserva.dia)!;
    if (reserva.desde && fechaDia < reserva.desde) return;
    if (reserva.hasta && fechaDia > reserva.hasta) return;
    // Una reserva de 08:00 a 09:30 ocupa las franjas de las 8 y de las 9.
    const [hi] = reserva.inicio.split(":").map(Number);
    const [hf, mf] = reserva.fin.split(":").map(Number);
    const ultima = mf > 0 ? hf : hf - 1;
    for (let h = hi; h <= ultima && h < 24; h++) {
      entrada.diaReservaArray[h] = {
        periodo: reserva.periodo,
        reservado: true,
        materia: reserva.materia,
      };
    }
  });

  return resultado;
};

export const obtenerEdificios = (datos: DatosAulas) => [
  ...new Set(datos.aulas.map((aula) => aula.edificio)),
];

//filtros
export const filtrarPorEdificio = (
  edificio: string,
  arreglo: aulaSeparadaPorDia[]
) => arreglo.filter((reserva) => reserva.edificio === edificio);

export const filtrarPorDia = (dia: string, arreglo: aulaSeparadaPorDia[]) =>
  arreglo.filter((reserva) => reserva.diaDeLaSemana === dia);

export const filtrarPorHora = (hora: number, arreglo: aulaSeparadaPorDia[]) =>
  arreglo.filter((reserva) => !reserva.diaReservaArray[hora].reservado);

export const filtrarPorHoraCheckbox = (
  hora: HorasCheckbox,
  arreglo: aulaSeparadaPorDia[]
) => {
  let reservasFiltradas = arreglo;
  (Object.keys(hora) as (keyof HorasCheckbox)[]).forEach((clave) => {
    if (hora[clave]) {
      reservasFiltradas = filtrarPorHora(
        Number(clave.replace("hora", "")),
        reservasFiltradas
      );
    }
  });
  return reservasFiltradas;
};

export const claseDePeriodo = (periodo: string) => {
  switch (periodo) {
    case "Primer Cuatrimestre":
      return "pc-color";
    case "Segundo Cuatrimestre":
      return "sc-color";
    case "Anual":
      return "anual-color";
    case "Semanal":
      return "semanal-color";
    case "Préstamo":
      return "prestamo-color";
    default:
      return "otro-color";
  }
};
