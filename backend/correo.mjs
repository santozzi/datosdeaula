// Envío de emails por SMTP. Sin configurar no se manda nada; con
// CORREO_EN_CONSOLA=1 (solo desarrollo) se escriben en el log.
import nodemailer from "nodemailer";

const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_CLAVE, SMTP_DE, CORREO_EN_CONSOLA } = process.env;
const enConsola = CORREO_EN_CONSOLA == "1";
const puerto = Number(SMTP_PORT || 587);

const transporte = SMTP_HOST
  ? nodemailer.createTransport({
      host: SMTP_HOST,
      port: puerto,
      secure: puerto == 465,
      // La contraseña nunca viaja sin cifrar
      requireTLS: Boolean(SMTP_USER) && puerto != 465,
      auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_CLAVE } : undefined,
      // El correo del propio servidor (sin usuario) trae un certificado autofirmado
      tls: { rejectUnauthorized: Boolean(SMTP_USER) },
      connectionTimeout: 15000,
    })
  : null;

export const hayCorreo = Boolean(transporte) || enConsola;

const remitente = SMTP_DE || SMTP_USER;

// Para probar-correo.mjs: a diferencia de enviar, espera y devuelve la respuesta
export async function probar(para) {
  if (!transporte) throw new Error("falta configurar SMTP_HOST");
  const asunto = "Prueba de Aula Libre";
  return (await transporte.sendMail({ from: remitente, to: para, subject: asunto, text: "Si te llegó, el envío de emails funciona." })).response;
}

// No se espera el envío: la respuesta no debe delatar si la cuenta existe
export function enviar(log, para, asunto, texto) {
  if (transporte)
    transporte
      .sendMail({ from: remitente, to: { name: "", address: para }, subject: asunto, text: texto })
      .catch((e) => log("No se pudo enviar un email:", e.message));
  else if (enConsola) log(`[email de prueba] Para: ${para}\nAsunto: ${asunto}\n${texto}`);
}
