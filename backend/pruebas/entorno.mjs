// Levanta el backend con datos inventados, sin tocar los reales ni la web de la
// UNS, y un servidor SMTP de mentira que junta los emails.
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export const CLAVE = "clave de prueba 1";
const RAIZ = path.join(import.meta.dirname, "..");

export async function levantar(puerto, extra = {}) {
  const carpeta = await fs.mkdtemp(path.join(os.tmpdir(), "aula-libre-"));
  const en = (nombre) => path.join(carpeta, nombre);
  const ahora = new Date().toISOString();
  const anio = String(new Date().getFullYear());
  const aulas = [
    { id: "35", edificioId: "001", nombre: "14", edificio: "12 DE OCTUBRE", capacidad: 100, descripcion: "" },
    { id: "92", edificioId: "005", nombre: "1", edificio: "PALIHUE", capacidad: 50, descripcion: "" },
  ];
  await fs.writeFile(en("cache.json"), JSON.stringify({ version: 2, actualizado: ahora, anio, periodos: [], aulas, reservas: [] }));
  await fs.mkdir(en("historico"));
  await fs.writeFile(en(`historico/${anio}.json`), JSON.stringify({ anio: Number(anio), actualizado: ahora, docentesAl: ahora, comisiones: {}, horasPorAula: {}, reservas: [], docentes: [] }));
  const sinAutor = { id: "vieja", edificioId: "001", aulaId: "35", texto: "Nota sin autor", creada: ahora, modificada: ahora };
  await fs.writeFile(en("notas.json"), JSON.stringify([sinAutor]));

  const emails = [];
  const smtp = net.createServer((s) => {
    let datos = null;
    let resto = "";
    s.write("220 prueba\r\n");
    s.on("error", () => {});
    s.on("data", (d) => {
      const lineas = (resto + d).split("\r\n");
      resto = lineas.pop();
      for (const l of lineas) {
        if (datos != null) {
          if (l != ".") datos.push(l);
          else {
            const crudo = datos.join("\r\n");
            const [cabeza, ...cuerpo] = crudo.split("\r\n\r\n");
            let texto = cuerpo.join("\r\n\r\n");
            if (/quoted-printable/i.test(cabeza))
              texto = Buffer.from(texto.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8");
            else if (/base64/i.test(cabeza)) texto = Buffer.from(texto, "base64").toString("utf8");
            emails.push({ para: cabeza.match(/^To: .*?([^\s<]+@[^\s>]+)/im)?.[1], texto });
            datos = null;
            s.write("250 ok\r\n");
          }
        } else if (/^DATA/i.test(l)) (datos = []), s.write("354 dale\r\n");
        else if (/^QUIT/i.test(l)) s.end("221 chau\r\n");
        else s.write("250 ok\r\n");
      }
    });
  });
  await new Promise((r) => smtp.listen(puerto + 2, "127.0.0.1", r));

  const proceso = spawn(process.execPath, ["server.mjs"], {
    cwd: RAIZ,
    env: {
      ...process.env,
      PORT: puerto, PUERTO_INTERNO: puerto + 1, REFRESCO_HORAS: 500, HISTORICO_DESDE: 9999,
      CACHE_FILE: en("cache.json"), HISTORICO_DIR: en("historico"), NOTAS_FILE: en("notas.json"), USUARIOS_FILE: en("usuarios.json"),
      APP_URL: "http://localhost:5184", ROOT_EMAIL: "root@prueba.test", ROOT_NOMBRE: "Rosa Raíz",
      SMTP_HOST: "127.0.0.1", SMTP_PORT: puerto + 2, SMTP_DE: "aula@prueba.test", ...extra,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let salida = "";
  proceso.stdout.on("data", (d) => (salida += d));
  proceso.stderr.on("data", (d) => (salida += d));

  const base = `http://127.0.0.1:${puerto}`;
  for (let i = 0; ; i++) {
    if (await fetch(`${base}/api/aulas`).then((r) => r.ok, () => false)) break;
    if (i > 100) throw new Error(`El backend no arrancó:\n${salida}`);
    await new Promise((r) => setTimeout(r, 100));
  }

  // Cada persona es un navegador con su cookie (y su IP, para los límites)
  let ultimaIp = 0;
  const persona = () => {
    const yo = { cookie: "", ip: `10.0.0.${++ultimaIp}` };
    yo.pedir = async (metodo, ruta, cuerpo, cabeceras = {}) => {
      const res = await fetch(base + ruta, {
        method: metodo,
        headers: { "x-real-ip": yo.ip, cookie: yo.cookie, ...(cuerpo && { "content-type": "application/json" }), ...cabeceras },
        body: cuerpo && (typeof cuerpo == "string" ? cuerpo : JSON.stringify(cuerpo)),
      });
      const nueva = res.headers.get("set-cookie");
      if (nueva) yo.cookie = nueva.split(";")[0];
      return { codigo: res.status, datos: await res.json(), galleta: nueva };
    };
    yo.get = (ruta) => yo.pedir("GET", ruta);
    yo.post = (ruta, cuerpo = {}) => yo.pedir("POST", ruta, cuerpo);
    return yo;
  };

  const emailPara = async (para) => {
    for (let i = 0; i < 50; i++) {
      const posicion = emails.findIndex((e) => e.para == para);
      if (posicion >= 0) return emails.splice(posicion, 1)[0].texto;
      await new Promise((r) => setTimeout(r, 40));
    }
    throw new Error(`No llegó ningún email a ${para}`);
  };
  const tokenPara = async (para) => (await emailPara(para)).match(/#\/clave\/([\w-]+)/)[1];

  return {
    persona, emails, emailPara, tokenPara, en, salida: () => salida,
    async cerrar() {
      proceso.kill();
      smtp.close();
      await new Promise((r) => proceso.once("exit", r));
      await fs.rm(carpeta, { recursive: true, force: true });
    },
  };
}
