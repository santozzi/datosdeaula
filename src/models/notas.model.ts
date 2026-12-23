interface Autor {
  id: string;
  nombre: string;
}

export interface Nota {
  id: string;
  edificioId: string;
  aulaId: string;
  texto: string;
  creada: string;
  modificada: string;
  // Las notas anteriores a las cuentas no tienen
  autor?: Autor;
  modificadaPor?: Autor;
  // Si el usuario actual puede cambiarla o borrarla
  editable: boolean;
}

export const LARGO_MAXIMO_NOTA = 1000;

// Misma clave que usan las vistas para cada aula: "edificioId|aulaId"
export const claveDeNota = (nota: Nota) => `${nota.edificioId}|${nota.aulaId}`;

export const cantidadDeNotas = (cantidad: number) => `${cantidad} ${cantidad == 1 ? "nota" : "notas"}`;

// Sin mayúsculas ni acentos, para buscar
export const normalizar = (texto: string) =>
  texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
