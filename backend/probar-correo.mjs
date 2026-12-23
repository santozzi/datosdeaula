// Manda un email de prueba y muestra qué contestó el servidor de correo:
//   docker compose exec backend node probar-correo.mjs alguien@ejemplo.com
import { probar } from "./correo.mjs";

const para = process.argv[2];
if (!para) {
  console.error("Falta el email de destino");
  process.exit(1);
}
try {
  console.log(`El servidor de correo lo aceptó: ${await probar(para)}`);
  console.log("Falta ver que llegue: revisá la casilla, y también correo no deseado.");
} catch (e) {
  console.error(`No se pudo mandar: ${e.message}`);
  process.exit(1);
}
