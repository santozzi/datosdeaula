// Pone una contraseña temporal: al ingresar con ella hay que elegir otra.
// La pide por teclado, para que no quede en el historial de la consola:
//   docker compose exec backend node clave-temporal.mjs [email]
import { createInterface } from "node:readline/promises";

const consola = createInterface({ input: process.stdin, output: process.stdout });
const clave = (await consola.question("Contraseña temporal: ")).trim();
consola.close();
const res = await fetch(`http://127.0.0.1:${process.env.PUERTO_INTERNO || 3100}/clave-temporal`, {
  method: "POST",
  body: JSON.stringify({ email: process.argv[2] ?? "", clave }),
}).catch(() => null);
const datos = await res?.json();
if (!datos?.email) {
  console.error(`\n${datos?.error ?? "El backend no está funcionando"}`);
  process.exit(1);
}
console.log(`\nListo: ${datos.email} tiene una contraseña temporal.`);
