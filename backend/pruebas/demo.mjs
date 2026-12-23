// La app completa con datos inventados, para probar las cuentas a mano.
// Todas las contraseñas son la CLAVE de entorno.mjs.
import path from "node:path";
import { CLAVE, levantar } from "./entorno.mjs";
import { createServer } from "vite";

const e = await levantar(3430);
const elegir = async (p, email) => p.post("/api/cuenta/clave", { token: await e.tokenPara(email), clave: CLAVE });
const nota = (aulaId, edificioId, texto) => ({ aulaId, edificioId, texto });

const root = e.persona();
await root.post("/api/cuenta/recuperar", { email: "root@prueba.test" });
await elegir(root, "root@prueba.test");
for (const [nombre, email, rol] of [["Elena Especial", "elena@prueba.test", "especializado"], ["Alba Admin", "alba@prueba.test", "admin"], ["Ana Común", "ana@prueba.test", "usuario"]]) {
  await root.post("/api/usuarios", { nombre, email, rol });
  const p = e.persona();
  await elegir(p, email);
  await p.post("/api/notas", nota("35", "001", `Nota de ${nombre}`));
}
const beto = e.persona();
await beto.post("/api/cuenta/registro", { nombre: "Beto Pendiente", email: "beto@prueba.test" });
await elegir(beto, "beto@prueba.test");
await e.persona().post("/api/cuenta/registro", { nombre: "Caro Sinverificar", email: "caro@prueba.test" });
await e.emailPara("caro@prueba.test");

const raiz = path.join(import.meta.dirname, "../..");
const vite = await createServer({
  root: raiz,
  configFile: path.join(raiz, "vite.config.ts"),
  cacheDir: path.join(raiz, "node_modules/.vite-demo"),
  server: { port: 5184, strictPort: true, hmr: false, proxy: { "/api": "http://127.0.0.1:3430" } },
});
await vite.listen();
console.log("Demo en http://localhost:5184 — root@prueba.test, elena@prueba.test (especializado), alba@prueba.test (admin), ana@prueba.test (usuario)");
setInterval(() => {
  for (const m of e.emails.splice(0)) console.log(`\n--- Email para ${m.para}\n${m.texto}`);
}, 300);
for (const señal of ["SIGINT", "SIGTERM"]) process.on(señal, () => e.cerrar().finally(() => process.exit()));
