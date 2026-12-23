export type Rol = "root" | "especializado" | "admin" | "usuario";
export type EstadoCuenta = "sin-verificar" | "pendiente" | "invitado" | "activo" | "suspendido";

export interface Usuario {
  id: string;
  nombre: string;
  email: string;
  rol: Rol;
  estado: EstadoCuenta;
  creado: string;
  // En el panel: si le llegan los avisos de cuentas nuevas
  avisos?: boolean;
}

export const NOMBRE_ROL: Record<Rol, string> = {
  root: "Root",
  especializado: "Administrador especializado",
  admin: "Administrador",
  usuario: "Usuario",
};

// Cada uno decide solo sobre los niveles de abajo
export const NIVEL: Record<Rol, number> = { usuario: 0, admin: 1, especializado: 2, root: 3 };

export const NOMBRE_ESTADO: Record<EstadoCuenta, string> = {
  "sin-verificar": "Falta verificar el email",
  pendiente: "Espera aprobación",
  invitado: "Falta que elija su contraseña",
  activo: "Activa",
  suspendido: "Suspendida",
};

export const CLAVE_MINIMA = 10;
