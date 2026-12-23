// Cuentas: registro con verificación de email, aprobación, roles y sesiones.
//
// Una cuenta nace sin contraseña. El enlace que llega por email sirve para
// elegirla, y al usarlo el email queda verificado; recuperar la contraseña es
// el mismo mecanismo. Quien se registra además espera la aprobación.
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { crearAlmacen, ErrorApi, leerCuerpo, responderError } from "./comun.mjs";
import { enviar, hayCorreo } from "./correo.mjs";

const APP_URL = (process.env.APP_URL || "http://localhost:3001").replace(/\/+$/, "");
const HORA = 3600e3;
const DURA_SESION = 14 * 24 * HORA;
const DURA_VERIFICACION = 72 * HORA;
const DURA_RECUPERACION = HORA;
const DURA_SIN_VERIFICAR = 7 * 24 * HORA;
const COOKIE = "aula_sesion";
const CLAVE_MINIMA = 10;
const CLAVE_MAXIMA = 128;
const CUENTAS_MAXIMAS = 5000;

const almacen = crearAlmacen(
  process.env.USUARIOS_FILE || "/usuarios/usuarios.json",
  { usuarios: [], enlaces: [], sesiones: [] },
  (d) => Array.isArray(d?.usuarios) && Array.isArray(d.enlaces) && Array.isArray(d.sesiones)
);

// ---------- contraseñas y claves de un solo uso ----------
const derivar = promisify(scrypt);
const SCRYPT = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const cifrar = async (clave) => {
  const sal = randomBytes(16);
  return `${sal.toString("base64")}:${(await derivar(clave.normalize("NFKC"), sal, 32, SCRYPT)).toString("base64")}`;
};
const claveFalsa = await cifrar(randomBytes(16).toString("hex"));
const coincide = async (clave, guardada) => {
  // Si no hay cuenta se calcula igual, para que tarde lo mismo
  const [sal, hash] = (guardada ?? claveFalsa).split(":").map((p) => Buffer.from(p, "base64"));
  const calculado = await derivar(String(clave).slice(0, CLAVE_MAXIMA * 4).normalize("NFKC"), sal, 32, SCRYPT);
  return timingSafeEqual(calculado, hash) && Boolean(guardada);
};
const generarToken = () => randomBytes(32).toString("base64url");
// En disco solo queda el hash: con el archivo no se puede entrar a una cuenta
const hashDe = (token) => createHash("sha256").update(String(token)).digest("hex");

// ---------- límites de intentos (en memoria) ----------
const intentos = new Map();
const contar = (clave) => {
  const i = intentos.get(clave);
  return i && i.vence > Date.now() ? i.cantidad : 0;
};
const sumar = (clave, duracion) => {
  const cantidad = contar(clave) + 1;
  intentos.set(clave, { cantidad, vence: cantidad == 1 ? Date.now() + duracion : intentos.get(clave).vence });
  return cantidad;
};
setInterval(() => {
  for (const [clave, i] of intentos) if (i.vence <= Date.now()) intentos.delete(clave);
}, HORA).unref();
const ipDe = (req) => req.headers["x-real-ip"] || req.socket.remoteAddress;

// ---------- validaciones ----------
const validarEmail = (email) => {
  const limpio = typeof email == "string" ? email.trim().toLowerCase() : "";
  if (limpio.length > 150 || !/^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(limpio)) throw new ErrorApi(400, "El email no es válido");
  return limpio;
};
const validarNombre = (nombre) => {
  const limpio = typeof nombre == "string" ? nombre.trim().replace(/\s+/g, " ") : "";
  if (!/^\p{L}[\p{L}\p{M} .'’-]{2,79}$/u.test(limpio)) throw new ErrorApi(400, "Escribí tu nombre y apellido, solo con letras");
  return limpio;
};
const validarClave = (clave) => {
  if (typeof clave != "string" || clave.length < CLAVE_MINIMA) throw new ErrorApi(400, `La contraseña tiene que tener al menos ${CLAVE_MINIMA} caracteres`);
  if (clave.length > CLAVE_MAXIMA) throw new ErrorApi(400, `La contraseña no puede pasar los ${CLAVE_MAXIMA} caracteres`);
  return clave;
};

// ---------- cuentas ----------
const estadoDe = (u) =>
  u.suspendido ? "suspendido" : !u.clave ? (u.aprobado ? "invitado" : "sin-verificar") : u.aprobado ? "activo" : "pendiente";
const publico = (u) => ({ id: u.id, nombre: u.nombre, email: u.email, rol: u.rol, estado: estadoDe(u), creado: u.creado });
const nuevoUsuario = (nombre, email, rol, aprobado) => ({
  id: randomUUID(),
  nombre,
  email,
  rol,
  aprobado,
  suspendido: false,
  clave: null,
  creado: new Date().toISOString(),
});
const porEmail = (d, email) => d.usuarios.find((u) => u.email == email);
const buscar = (d, id) => {
  const u = d.usuarios.find((u) => u.id == id);
  if (!u) throw new ErrorApi(404, "Esa cuenta ya no existe");
  return u;
};
const cerrarSesiones = (d, id) => {
  d.sesiones = d.sesiones.filter((s) => s.usuarioId != id);
};
const borrar = (d, id) => {
  d.usuarios = d.usuarios.filter((u) => u.id != id);
  d.enlaces = d.enlaces.filter((e) => e.usuarioId != id);
  cerrarSesiones(d, id);
};
const limpiarVencidos = (d) => {
  const ahora = Date.now();
  d.enlaces = d.enlaces.filter((e) => e.vence > ahora);
  d.sesiones = d.sesiones.filter((s) => s.vence > ahora);
  d.usuarios
    .filter((u) => estadoDe(u) == "sin-verificar" && Date.parse(u.creado) + DURA_SIN_VERIFICAR < ahora)
    .forEach((u) => borrar(d, u.id));
};

const agregarEnlace = (d, usuario, duracion) => {
  const token = generarToken();
  d.enlaces.push({ hash: hashDe(token), usuarioId: usuario.id, vence: Date.now() + duracion });
  // Va después del #: el navegador no lo manda al servidor ni a otros sitios
  return `${APP_URL}/#/clave/${token}`;
};
const agregarSesion = (d, usuario) => {
  const token = generarToken();
  d.sesiones.push({ hash: hashDe(token), usuarioId: usuario.id, vence: Date.now() + DURA_SESION });
  return token;
};
const cookie = (valor, segundos) =>
  `${COOKIE}=${valor}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${segundos}${APP_URL.startsWith("https:") ? "; Secure" : ""}`;
const abrirSesion = (res, token) => res.setHeader("Set-Cookie", cookie(token, DURA_SESION / 1000));

const tokenDe = (req) => (req.headers.cookie ?? "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`))?.[1];

// El rol se lee en cada pedido: quitar un permiso tiene efecto inmediato
export function usuarioDe(req) {
  const token = tokenDe(req);
  if (!token) return null;
  const { sesiones, usuarios } = almacen.leer();
  const hash = hashDe(token);
  const sesion = sesiones.find((s) => s.hash == hash && s.vence > Date.now());
  const usuario = sesion && usuarios.find((u) => u.id == sesion.usuarioId);
  return usuario && estadoDe(usuario) == "activo" ? usuario : null;
}

// Root sale de ROOT_EMAIL la primera vez. Después solo cambia si lo transfiere.
export async function cargarUsuarios(log) {
  await almacen.cargar(log);
  let datos;
  try {
    datos = almacen.leer();
  } catch {
    return;
  }
  if (datos.usuarios.some((u) => u.rol == "root")) return;
  if (!process.env.ROOT_EMAIL) return log("Todavía no hay usuario root: falta configurar ROOT_EMAIL");
  const email = validarEmail(process.env.ROOT_EMAIL);
  const nombre = validarNombre(process.env.ROOT_NOMBRE || "Administrador principal");
  await almacen.cambiar((d) => {
    let root = porEmail(d, email);
    if (!root) d.usuarios.push((root = nuevoUsuario(nombre, email, "root", true)));
    Object.assign(root, { rol: "root", aprobado: true, suspendido: false });
  });
  log("Usuario root creado. Para elegir su contraseña: docker compose exec backend node enlace-clave.mjs");
}

// Para enlace-clave.mjs: entrar aunque no funcione el email
export const enlaceDirecto = (email) =>
  almacen.cambiar((d) => {
    const usuario = email ? porEmail(d, validarEmail(email)) : d.usuarios.find((u) => u.rol == "root");
    if (!usuario) throw new ErrorApi(404, "No hay una cuenta con ese email");
    return { email: usuario.email, enlace: agregarEnlace(d, usuario, DURA_RECUPERACION) };
  });

// Para clave-temporal.mjs
export async function ponerClaveTemporal(email, clave) {
  const cifrada = await cifrar(validarClave(clave));
  return almacen.cambiar((d) => {
    const usuario = email ? porEmail(d, validarEmail(email)) : d.usuarios.find((u) => u.rol == "root");
    if (!usuario) throw new ErrorApi(404, "No hay una cuenta con ese email");
    if (!usuario.aprobado) throw new ErrorApi(409, "Primero hay que aceptar la cuenta");
    usuario.clave = cifrada;
    usuario.claveTemporal = true;
    d.enlaces = d.enlaces.filter((e) => e.usuarioId != usuario.id);
    cerrarSesiones(d, usuario.id);
    return { email: usuario.email };
  });
}

// ---------- emails ----------
const PIE = "\n\nSi no fuiste vos, ignorá este mensaje.\n\nAula Libre · Universidad Nacional del Sur";
const mandarVerificacion = (log, email, enlace) =>
  enviar(log, email, "Verificá tu email en Aula Libre", `Hola:\n\nPara verificar tu email y elegir tu contraseña, entrá acá:\n\n${enlace}\n\nEl enlace vence en 72 horas. Después, un administrador tiene que aceptar tu cuenta.${PIE}`);
const mandarInvitacion = (log, email, enlace) =>
  enviar(log, email, "Te crearon una cuenta en Aula Libre", `Hola:\n\nTe crearon una cuenta en Aula Libre. Para elegir tu contraseña y empezar a usarla, entrá acá:\n\n${enlace}\n\nEl enlace vence en 72 horas.${PIE}`);
const mandarRecuperacion = (log, email, enlace) =>
  enviar(log, email, "Cambiá tu contraseña de Aula Libre", `Hola:\n\nPediste cambiar tu contraseña. Para elegir una nueva, entrá acá:\n\n${enlace}\n\nEl enlace vence en 1 hora y sirve una sola vez.${PIE}`);

// Manda el enlace que corresponda según en qué estado está la cuenta
const enviarEnlace = async (log, email) => {
  if (sumar(`destino|${email}`, HORA / 4) > 3) return;
  const envio = await almacen.cambiar((d) => {
    const usuario = porEmail(d, email);
    if (!usuario || usuario.suspendido) return null;
    const estado = estadoDe(usuario);
    if (estado == "sin-verificar") return [mandarVerificacion, agregarEnlace(d, usuario, DURA_VERIFICACION)];
    if (estado == "invitado") return [mandarInvitacion, agregarEnlace(d, usuario, DURA_VERIFICACION)];
    return [mandarRecuperacion, agregarEnlace(d, usuario, DURA_RECUPERACION)];
  });
  if (envio) envio[0](log, email, envio[1]);
};

const exigirCorreo = (req) => {
  if (!hayCorreo) throw new ErrorApi(503, "El servidor todavía no tiene configurado el envío de emails");
  if (sumar(`emails|${ipDe(req)}`, HORA) > 30) throw new ErrorApi(429, "Hiciste muchos pedidos. Probá de nuevo en una hora");
};

// ---------- /api/cuenta ----------
const cuentaPropia = (usuario) => ({
  usuario: usuario && publico(usuario),
  // Aviso para los que pueden aceptar cuentas
  pendientes: usuario && usuario.rol != "usuario" ? almacen.leer().usuarios.filter((u) => estadoDe(u) == "pendiente").length : 0,
});

// Con la sesión abierta en una compu ajena no alcanza para lo irreversible
const confirmarClave = async (usuario, clave) => {
  const llave = `confirmar|${usuario.id}`;
  if (contar(llave) >= 8) throw new ErrorApi(429, "Demasiados intentos. Probá de nuevo en 15 minutos");
  if (await coincide(clave ?? "", usuario.clave)) return;
  sumar(llave, HORA / 4);
  throw new ErrorApi(403, "La contraseña no es correcta");
};

const cuenta = {
  "GET ": ({ usuario }) => cuentaPropia(usuario),

  async "POST registro"({ req, log }) {
    const cuerpo = await leerCuerpo(req);
    const nombre = validarNombre(cuerpo.nombre);
    const email = validarEmail(cuerpo.email);
    exigirCorreo(req);
    await almacen.cambiar((d) => {
      limpiarVencidos(d);
      if (porEmail(d, email)) return;
      if (d.usuarios.length >= CUENTAS_MAXIMAS) throw new ErrorApi(409, "No se pueden crear más cuentas");
      d.usuarios.push(nuevoUsuario(nombre, email, "usuario", false));
    });
    // Si ya tenía cuenta le llega un enlace para entrar; acá no se delata
    await enviarEnlace(log, email);
    return { ok: true };
  },

  async "POST recuperar"({ req, log }) {
    const email = validarEmail((await leerCuerpo(req)).email);
    exigirCorreo(req);
    await enviarEnlace(log, email);
    return { ok: true };
  },

  async "POST ingresar"({ req, res }) {
    const cuerpo = await leerCuerpo(req);
    const email = String(cuerpo.email ?? "").trim().toLowerCase().slice(0, 150);
    const [porCuenta, porIp] = [`ingreso|${ipDe(req)}|${email}`, `ingreso|${ipDe(req)}`];
    if (contar(porCuenta) >= 8 || contar(porIp) >= 100) throw new ErrorApi(429, "Demasiados intentos. Probá de nuevo en 15 minutos");
    // Se cuenta antes de comprobar, para que no se pueda probar en paralelo
    sumar(porCuenta, HORA / 4);
    sumar(porIp, HORA / 4);
    const encontrado = porEmail(almacen.leer(), email);
    if (!(await coincide(cuerpo.clave ?? "", encontrado?.clave))) throw new ErrorApi(401, "El email o la contraseña no son correctos");
    intentos.delete(porCuenta);
    const { usuario, token, cambiarClave } = await almacen.cambiar((d) => {
      const usuario = buscar(d, encontrado.id);
      if (usuario.clave != encontrado.clave) throw new ErrorApi(401, "El email o la contraseña no son correctos");
      const estado = estadoDe(usuario);
      if (estado == "pendiente") throw new ErrorApi(403, "Tu cuenta está esperando que un administrador la acepte");
      if (estado != "activo") throw new ErrorApi(403, "Tu cuenta está suspendida");
      limpiarVencidos(d);
      // Con una contraseña temporal no se entra: solo sirve para elegir otra
      if (usuario.claveTemporal) return { cambiarClave: agregarEnlace(d, usuario, DURA_RECUPERACION).split("/").pop() };
      return { usuario, token: agregarSesion(d, usuario) };
    });
    if (cambiarClave) return { ...cuentaPropia(null), cambiarClave };
    abrirSesion(res, token);
    return cuentaPropia(usuario);
  },

  async "POST salir"({ req, res }) {
    const token = tokenDe(req);
    if (token) {
      const hash = hashDe(token);
      await almacen.cambiar((d) => {
        d.sesiones = d.sesiones.filter((s) => s.hash != hash);
      });
    }
    res.setHeader("Set-Cookie", cookie("", 0));
    return { usuario: null, pendientes: 0 };
  },

  // De quién es el enlace del email
  async "POST enlace"({ req }) {
    const hash = hashDe((await leerCuerpo(req)).token);
    const d = almacen.leer();
    const enlace = d.enlaces.find((e) => e.hash == hash && e.vence > Date.now());
    if (!enlace) throw new ErrorApi(410, "El enlace venció o ya se usó");
    const usuario = buscar(d, enlace.usuarioId);
    return { email: usuario.email, temporal: Boolean(usuario.claveTemporal) };
  },

  async "POST clave"({ req, res, log }) {
    const { token, clave } = await leerCuerpo(req);
    const hash = hashDe(token);
    const vigente = (d) => {
      const enlace = d.enlaces.find((e) => e.hash == hash && e.vence > Date.now());
      if (!enlace) throw new ErrorApi(410, "El enlace venció o ya se usó");
      return enlace;
    };
    const actual = buscar(almacen.leer(), vigente(almacen.leer()).usuarioId);
    validarClave(clave);
    if (actual.claveTemporal && (await coincide(clave, actual.clave))) throw new ErrorApi(400, "Elegí una contraseña distinta de la temporal");
    const cifrada = await cifrar(clave);
    const { usuario, sesion, verificada } = await almacen.cambiar((d) => {
      const usuario = buscar(d, vigente(d).usuarioId);
      if (usuario.suspendido) throw new ErrorApi(403, "Tu cuenta está suspendida");
      const verificada = !usuario.clave;
      usuario.clave = cifrada;
      delete usuario.claveTemporal;
      // Cambiar la contraseña cierra todo lo que estuviera abierto
      d.enlaces = d.enlaces.filter((e) => e.usuarioId != usuario.id);
      cerrarSesiones(d, usuario.id);
      return { usuario, verificada, sesion: estadoDe(usuario) == "activo" ? agregarSesion(d, usuario) : null };
    });
    if (sesion) abrirSesion(res, sesion);
    else if (verificada)
      almacen
        .leer()
        .usuarios.filter((u) => u.rol != "usuario" && !u.sinAvisos && estadoDe(u) == "activo")
        .forEach((u) =>
          enviar(log, u.email, "Hay una cuenta para aceptar en Aula Libre", `${usuario.nombre} (${usuario.email}) verificó su email y espera que acepten su cuenta:\n\n${APP_URL}/#/usuarios\n\nAula Libre · Universidad Nacional del Sur`)
        );
    return { ...cuentaPropia(sesion ? usuario : null), estado: estadoDe(usuario) };
  },

  async "POST eliminar"({ req, res, usuario }) {
    if (!usuario) throw new ErrorApi(401, "Ingresá con tu cuenta");
    const { clave } = await leerCuerpo(req);
    if (usuario.rol == "root") throw new ErrorApi(409, "Antes de eliminar tu cuenta tenés que designar un nuevo root");
    await confirmarClave(usuario, clave);
    await almacen.cambiar((d) => {
      // Pudo haber recibido root mientras confirmaba
      if (buscar(d, usuario.id).rol == "root") throw new ErrorApi(409, "Antes de eliminar tu cuenta tenés que designar un nuevo root");
      borrar(d, usuario.id);
    });
    res.setHeader("Set-Cookie", cookie("", 0));
    return { usuario: null, pendientes: 0 };
  },
};

// ---------- /api/usuarios ----------
// Cada uno decide solo sobre los niveles de abajo. Root no se asigna: se transfiere.
const NIVEL = { usuario: 0, admin: 1, especializado: 2, root: 3 };
const validarRol = (rol) => {
  if (!Object.hasOwn(NIVEL, rol) || rol == "root") throw new ErrorApi(400, "El rol no es válido");
  return rol;
};
const exigirNivel = (quien, rol) => {
  if (NIVEL[quien.rol] < NIVEL[rol]) throw new ErrorApi(403, "No tenés permiso para hacer eso");
};
const exigirMando = (quien, u) => {
  if (NIVEL[quien.rol] <= NIVEL[u.rol]) throw new ErrorApi(403, "No podés decidir sobre esa cuenta");
};

// Reciben los datos, quién lo pide (releído, por si cambió) y la cuenta destino
const acciones = {
  aceptar(d, quien, u) {
    if (estadoDe(u) != "pendiente") throw new ErrorApi(409, "La cuenta no está esperando aprobación");
    u.aprobado = true;
    u.aceptadoPor = quien.id;
  },
  rechazar(d, quien, u) {
    if (u.aprobado) throw new ErrorApi(409, "La cuenta ya fue aceptada");
    borrar(d, u.id);
  },
  rol(d, quien, u, { rol }) {
    validarRol(rol);
    exigirNivel(quien, "especializado");
    exigirMando(quien, u);
    // Nadie da un rol igual o mayor al suyo
    if (NIVEL[rol] >= NIVEL[quien.rol]) throw new ErrorApi(403, "Solo root puede dar ese rol");
    if (!u.aprobado) throw new ErrorApi(409, "Primero hay que aceptar la cuenta");
    u.rol = rol;
    if (rol == "usuario") delete u.sinAvisos;
  },
  suspender(d, quien, u) {
    exigirMando(quien, u);
    u.suspendido = true;
    d.enlaces = d.enlaces.filter((e) => e.usuarioId != u.id);
    cerrarSesiones(d, u.id);
  },
  reactivar(d, quien, u) {
    exigirMando(quien, u);
    u.suspendido = false;
  },
  eliminar(d, quien, u) {
    exigirMando(quien, u);
    borrar(d, u.id);
  },
  // Quién recibe el email cuando alguien pide una cuenta
  avisos(d, quien, u, { recibir }) {
    exigirNivel(quien, "especializado");
    if (u.rol == "root" && quien.rol != "root") throw new ErrorApi(403, "No podés decidir sobre root");
    if (u.rol == "usuario") throw new ErrorApi(409, "Los avisos son para quienes pueden aceptar cuentas");
    if (typeof recibir != "boolean") throw new ErrorApi(400, "Falta indicar si recibe los avisos");
    if (recibir) delete u.sinAvisos;
    else u.sinAvisos = true;
  },
  root(d, quien, u) {
    exigirNivel(quien, "root");
    if (u.id == quien.id) throw new ErrorApi(409, "Ya sos root");
    if (u.rol != "especializado" || estadoDe(u) != "activo")
      throw new ErrorApi(409, "El nuevo root tiene que ser un administrador especializado con la cuenta activa");
    u.rol = "root";
    quien.rol = "especializado";
  },
};

const listar = () =>
  almacen.leer().usuarios.map((u) => ({ ...publico(u), avisos: u.rol != "usuario" && !u.sinAvisos }));

async function administrar({ req, usuario, log }, partes) {
  if (!usuario) throw new ErrorApi(401, "Ingresá con tu cuenta");
  if (usuario.rol == "usuario") throw new ErrorApi(403, "No tenés permiso para administrar usuarios");
  const [id, accion] = partes;
  if (!id && req.method == "GET") return listar();
  if (req.method != "POST") throw new ErrorApi(405, "Método no permitido");
  const cuerpo = await leerCuerpo(req);

  if (!id) {
    exigirNivel(usuario, "root");
    const nuevo = nuevoUsuario(validarNombre(cuerpo.nombre), validarEmail(cuerpo.email), validarRol(cuerpo.rol), true);
    exigirCorreo(req);
    const enlace = await almacen.cambiar((d) => {
      exigirNivel(buscar(d, usuario.id), "root");
      if (porEmail(d, nuevo.email)) throw new ErrorApi(409, "Ya hay una cuenta con ese email");
      d.usuarios.push(nuevo);
      return agregarEnlace(d, nuevo, DURA_VERIFICACION);
    });
    mandarInvitacion(log, nuevo.email, enlace);
    return listar();
  }

  if (accion == "invitar") {
    exigirNivel(usuario, "root");
    const invitado = buscar(almacen.leer(), id);
    if (estadoDe(invitado) != "invitado") throw new ErrorApi(409, "Esa cuenta ya tiene contraseña");
    exigirCorreo(req);
    await enviarEnlace(log, invitado.email);
    return listar();
  }

  if (!Object.hasOwn(acciones, accion)) throw new ErrorApi(404, "No encontrado");
  if (accion == "root") {
    exigirNivel(usuario, "root");
    await confirmarClave(usuario, cuerpo.clave);
  }
  const destino = await almacen.cambiar((d) => {
    const quien = d.usuarios.find((u) => u.id == usuario.id);
    if (!quien || quien.rol == "usuario" || estadoDe(quien) != "activo") throw new ErrorApi(403, "Ya no tenés permiso para hacer eso");
    const u = buscar(d, id);
    acciones[accion](d, quien, u, cuerpo);
    return u;
  });
  log(`Usuarios: ${usuario.id} hizo "${accion}" sobre ${id}`);
  if (accion == "aceptar")
    enviar(log, destino.email, "Tu cuenta de Aula Libre fue aceptada", `Hola:\n\nYa podés ingresar con tu email y contraseña:\n\n${APP_URL}/#/ingresar\n\nAula Libre · Universidad Nacional del Sur`);
  return listar();
}

export async function atenderCuentas(req, res, ruta, { usuario, responder, log }) {
  try {
    const [, , seccion, ...partes] = ruta.split("/");
    const pedido = { req, res, usuario, log };
    if (seccion == "usuarios") return responder(res, 200, await administrar(pedido, partes));
    const nombre = `${req.method} ${partes.join("/")}`;
    if (!Object.hasOwn(cuenta, nombre)) throw new ErrorApi(404, "No encontrado");
    responder(res, 200, await cuenta[nombre](pedido));
  } catch (e) {
    responderError(res, responder, e, log);
  }
}
