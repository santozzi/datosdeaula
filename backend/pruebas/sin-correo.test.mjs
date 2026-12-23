import assert from "node:assert/strict";
import { test } from "node:test";
import { levantar } from "./entorno.mjs";

test("sin SMTP configurado avisa en lugar de prometer un email", async () => {
  const e = await levantar(3420, { SMTP_HOST: "", SMTP_PORT: "" });
  try {
    const r = await e.persona().post("/api/cuenta/registro", { nombre: "Nombre Bien", email: "x@prueba.test" });
    assert.equal(r.codigo, 503);
  } finally {
    await e.cerrar();
  }
});
