import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import { CLAVE, levantar } from "./entorno.mjs";

let e, root, admin, ana, beto, nadie;
const ids = {};
const espera = async (pedido, codigo) => {
  const r = await pedido;
  assert.equal(r.codigo, codigo, JSON.stringify(r.datos));
  return r.datos;
};
const listar = async () => Object.fromEntries((await espera(root.get("/api/usuarios"), 200)).map((u) => [u.email, u]));

before(async () => {
  e = await levantar(3410);
  [root, admin, ana, beto, nadie] = Array.from({ length: 5 }, e.persona);
});
after(() => e.cerrar());

test("root elige su contraseña con el enlace de la consola", async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [path.join(import.meta.dirname, "../enlace-clave.mjs")], {
    env: { ...process.env, PUERTO_INTERNO: 3411 },
  });
  const token = stdout.match(/#\/clave\/([\w-]+)/)[1];
  assert.equal((await espera(root.post("/api/cuenta/enlace", { token }), 200)).email, "root@prueba.test");
  await espera(root.post("/api/cuenta/clave", { token, clave: "corta" }), 400);
  const r = await root.post("/api/cuenta/clave", { token, clave: CLAVE });
  assert.equal(r.datos.usuario.rol, "root");
  assert.match(r.galleta, /HttpOnly; SameSite=Strict/);
  await espera(root.post("/api/cuenta/clave", { token, clave: CLAVE }), 410);
  ids.root = r.datos.usuario.id;
});

test("registro: verificar, esperar y ser aceptado", async () => {
  for (const [p, nombre, email] of [[admin, "Alba Admin", "alba@prueba.test"], [ana, "Ana Común", "ana@prueba.test"], [beto, "Beto Común", "beto@prueba.test"]]) {
    await espera(p.post("/api/cuenta/registro", { nombre, email: email.toUpperCase() }), 200);
    const id = (await listar())[email].id;
    // Sin verificar no se puede aceptar
    await espera(root.post(`/api/usuarios/${id}/aceptar`), 409);
    const r = await espera(p.post("/api/cuenta/clave", { token: await e.tokenPara(email), clave: CLAVE }), 200);
    assert.deepEqual([r.usuario, r.estado], [null, "pendiente"]);
    assert.match(await e.emailPara("root@prueba.test"), new RegExp(email));
    // Verificado, pero sin aceptar, no entra
    await espera(p.post("/api/cuenta/ingresar", { email, clave: CLAVE }), 403);
    await espera(p.get("/api/notas"), 401);
    assert.equal((await espera(root.get("/api/cuenta"), 200)).pendientes, 1);
    await espera(root.post(`/api/usuarios/${id}/aceptar`), 200);
    assert.match(await e.emailPara(email), /ingresar/);
    ids[email.split("@")[0]] = id;
    if (p == admin) await espera(root.post(`/api/usuarios/${id}/rol`, { rol: "admin" }), 200);
    const { usuario } = await espera(p.post("/api/cuenta/ingresar", { email, clave: CLAVE }), 200);
    assert.equal(usuario.rol, p == admin ? "admin" : "usuario");
    assert.deepEqual(Object.keys(usuario), ["id", "nombre", "email", "rol", "estado", "creado"]);
  }
});

test("notas: cada uno ve lo que le corresponde", async () => {
  const nota = (texto) => ({ edificioId: "001", aulaId: "35", texto });
  const deAna = await espera(ana.post("/api/notas", { ...nota("de ana"), autor: { id: ids.root, nombre: "Falso" } }), 201);
  assert.deepEqual(deAna.autor, { id: ids.ana, nombre: "Ana Común" });
  const deAdmin = await espera(admin.post("/api/notas", nota("de alba")), 201);
  const textos = async (p) => (await espera(p.get("/api/notas"), 200)).map((n) => `${n.texto}:${n.editable}`);
  assert.deepEqual(await textos(ana), ["de ana:true"]);
  assert.deepEqual(await textos(beto), []);
  assert.deepEqual(await textos(admin), ["Nota sin autor:false", "de ana:false", "de alba:true"]);
  assert.deepEqual(await textos(root), ["Nota sin autor:true", "de ana:true", "de alba:true"]);
  await espera(nadie.get("/api/notas"), 401);
  await espera(nadie.post("/api/notas", nota("x")), 401);
  await espera(beto.pedir("PUT", `/api/notas/${deAna.id}`, { texto: "x" }), 404);
  await espera(beto.pedir("DELETE", `/api/notas/${deAdmin.id}`), 404);
  await espera(admin.pedir("DELETE", `/api/notas/${deAna.id}`), 403);
  await espera(ana.pedir("PUT", `/api/notas/${deAna.id}`, { texto: "corregida" }), 200);
  const editada = await espera(root.pedir("PUT", `/api/notas/${deAna.id}`, { texto: "por root" }), 200);
  assert.deepEqual([editada.autor.id, editada.modificadaPor.id], [ids.ana, ids.root]);
  await espera(ana.pedir("DELETE", `/api/notas/${deAna.id}`), 200);
});

test("el histórico es solo para quienes tienen cuenta", async () => {
  const anio = new Date().getFullYear();
  for (const ruta of ["/api/historico", `/api/historico/${anio}`]) {
    await espera(nadie.get(ruta), 401);
    await espera(ana.get(ruta), 200);
  }
  await espera(nadie.get("/api/aulas"), 200);
});

test("nadie pasa de sus permisos", async () => {
  const u = (id, accion) => `/api/usuarios/${id}/${accion}`;
  await espera(nadie.get("/api/usuarios"), 401);
  await espera(ana.get("/api/usuarios"), 403);
  await espera(ana.post(u(ids.ana, "rol"), { rol: "admin" }), 403);
  await espera(ana.post(u(ids.beto, "eliminar")), 403);

  // Administrador: da de baja usuarios comunes, y no toca roles ni avisos
  for (const accion of ["suspender", "reactivar"]) await espera(admin.post(u(ids.beto, accion)), 200);
  for (const rol of ["admin", "especializado", "usuario"]) await espera(admin.post(u(ids.beto, "rol"), { rol }), 403);
  await espera(admin.post(u(ids.alba, "rol"), { rol: "especializado" }), 403);
  await espera(admin.post(u(ids.alba, "avisos"), { recibir: false }), 403);
  for (const accion of ["suspender", "reactivar", "eliminar"])
    for (const id of [ids.root, ids.alba]) await espera(admin.post(u(id, accion)), 403);
  await espera(admin.post(u(ids.ana, "invitar")), 403);
  await espera(admin.post("/api/usuarios", { nombre: "Nuevo Alguien", email: "n@prueba.test", rol: "admin" }), 403);
  await espera(admin.post(u(ids.ana, "rechazar")), 409);
  await espera(admin.post(u(ids.ana, "constructor")), 404);
  await espera(admin.post(u(ids.ana, "rol"), { rol: "constructor" }), 400);

  await espera(beto.post("/api/cuenta/ingresar", { email: "beto@prueba.test", clave: CLAVE }), 200); // suspenderlo cerró su sesión

  // Especializado: decide sobre usuarios y administradores
  await espera(root.post(u(ids.alba, "rol"), { rol: "especializado" }), 200);
  await espera(admin.post(u(ids.beto, "rol"), { rol: "admin" }), 200);
  await espera(beto.post(u(ids.alba, "eliminar")), 403);
  for (const rol of ["especializado", "admin"]) await espera(beto.post(u(ids.ana, "rol"), { rol }), 403);
  for (const accion of ["suspender", "reactivar"]) await espera(admin.post(u(ids.beto, accion)), 200);
  await espera(admin.post(u(ids.ana, "rol"), { rol: "especializado" }), 403);
  await espera(admin.post(u(ids.ana, "rol"), { rol: "root" }), 400);
  // ...pero no sobre root ni sobre sus pares
  for (const accion of ["suspender", "reactivar", "eliminar"]) await espera(admin.post(u(ids.root, accion)), 403);
  await espera(admin.post(u(ids.root, "rol"), { rol: "usuario" }), 403);
  await espera(admin.post(u(ids.root, "avisos"), { recibir: false }), 403);
  await espera(admin.post(u(ids.alba, "root"), { clave: CLAVE }), 403);
  await espera(root.post(u(ids.beto, "rol"), { rol: "especializado" }), 200);
  await espera(admin.post(u(ids.beto, "rol"), { rol: "usuario" }), 403);
  await espera(admin.post(u(ids.beto, "eliminar")), 403);

  // Quitar el rol tiene efecto en la sesión abierta
  await espera(beto.post("/api/cuenta/ingresar", { email: "beto@prueba.test", clave: CLAVE }), 200);
  await espera(beto.get("/api/usuarios"), 200);
  await espera(root.post(u(ids.beto, "rol"), { rol: "usuario" }), 200);
  await espera(beto.get("/api/usuarios"), 403);
  // Ni root puede dejar al sistema sin root
  for (const accion of ["suspender", "eliminar"]) await espera(root.post(u(ids.root, accion)), 403);
  await espera(root.post(u(ids.root, "rol"), { rol: "usuario" }), 403);
  await espera(root.post(u(ids.ana, "rol"), { rol: "root" }), 400);
});

test("un administrador elimina usuarios comunes, un especializado también administradores", async () => {
  const cuentas = {};
  for (const [clave, rol] of [["uno", "admin"], ["dos", "admin"], ["tres", "usuario"]]) {
    const email = `${clave}@prueba.test`;
    await espera(root.post("/api/usuarios", { nombre: "Persona Prueba", email, rol }), 200);
    const p = e.persona();
    const r = await espera(p.post("/api/cuenta/clave", { token: await e.tokenPara(email), clave: CLAVE }), 200);
    cuentas[clave] = { p, id: r.usuario.id };
  }
  const { uno, dos, tres } = cuentas;
  await espera(uno.p.post(`/api/usuarios/${dos.id}/eliminar`), 403);
  await espera(uno.p.post(`/api/usuarios/${tres.id}/eliminar`), 200);
  await espera(tres.p.get("/api/notas"), 401);
  await espera(admin.post(`/api/usuarios/${dos.id}/eliminar`), 200); // alba es especializada
  await espera(uno.p.post("/api/cuenta/eliminar", { clave: CLAVE }), 200); // se da de baja sola
});

test("se elige a quién le llega el aviso de cuenta nueva", async () => {
  const avisados = async (email) => {
    e.emails.length = 0;
    const p = e.persona();
    await espera(p.post("/api/cuenta/registro", { nombre: "Persona Prueba", email }), 200);
    await espera(p.post("/api/cuenta/clave", { token: await e.tokenPara(email), clave: CLAVE }), 200);
    await new Promise((r) => setTimeout(r, 400));
    const lista = e.emails.splice(0).filter((m) => m.texto.includes(email)).map((m) => m.para).sort();
    await espera(root.post(`/api/usuarios/${(await listar())[email].id}/rechazar`), 200);
    return lista;
  };
  assert.deepEqual(await avisados("aviso1@prueba.test"), ["alba@prueba.test", "root@prueba.test"]);
  await espera(root.post(`/api/usuarios/${ids.root}/avisos`, { recibir: false }), 200);
  assert.equal((await listar())["root@prueba.test"].avisos, false);
  assert.deepEqual(await avisados("aviso2@prueba.test"), ["alba@prueba.test"]);
  await espera(admin.post(`/api/usuarios/${ids.root}/avisos`, { recibir: true }), 403);
  await espera(admin.post(`/api/usuarios/${ids.alba}/avisos`, { recibir: false }), 200);
  assert.deepEqual(await avisados("aviso3@prueba.test"), []);
  await espera(admin.post(`/api/usuarios/${ids.alba}/avisos`, { recibir: true }), 200);
  await espera(root.post(`/api/usuarios/${ids.root}/avisos`, { recibir: true }), 200);
  await espera(root.post(`/api/usuarios/${ids.ana}/avisos`, { recibir: true }), 409);
  await espera(root.post(`/api/usuarios/${ids.alba}/avisos`, {}), 400);
});

test("root crea, suspende y elimina cuentas", async () => {
  await espera(root.post("/api/usuarios", { nombre: "Caro Creada", email: "caro@prueba.test", rol: "root" }), 400);
  await espera(root.post("/api/usuarios", { nombre: "Caro Creada", email: "caro@prueba.test", rol: "admin" }), 200);
  await espera(root.post("/api/usuarios", { nombre: "Caro Creada", email: "caro@prueba.test", rol: "admin" }), 409);
  const caro = e.persona();
  const { usuario } = await espera(caro.post("/api/cuenta/clave", { token: await e.tokenPara("caro@prueba.test"), clave: CLAVE }), 200);
  assert.deepEqual([usuario.rol, usuario.estado], ["admin", "activo"]);
  await espera(root.post(`/api/usuarios/${usuario.id}/suspender`), 200);
  await espera(caro.get("/api/notas"), 401);
  await espera(caro.post("/api/cuenta/ingresar", { email: usuario.email, clave: CLAVE }), 403);
  await espera(root.post(`/api/usuarios/${usuario.id}/reactivar`), 200);
  await espera(caro.post("/api/cuenta/ingresar", { email: usuario.email, clave: CLAVE }), 200);
  await espera(root.post(`/api/usuarios/${usuario.id}/eliminar`), 200);
  await espera(caro.get("/api/notas"), 401);
});

test("rechazar borra el pedido", async () => {
  await espera(nadie.post("/api/cuenta/registro", { nombre: "Dani Rechazo", email: "dani@prueba.test" }), 200);
  await espera(nadie.post("/api/cuenta/clave", { token: await e.tokenPara("dani@prueba.test"), clave: CLAVE }), 200);
  await espera(admin.post(`/api/usuarios/${(await listar())["dani@prueba.test"].id}/rechazar`), 200);
  assert.equal((await listar())["dani@prueba.test"], undefined);
});

test("la contraseña temporal obliga a elegir otra", async () => {
  const temporal = "temporal 123";
  const poner = (email, clave) => {
    const proceso = promisify(execFile)(process.execPath, [path.join(import.meta.dirname, "../clave-temporal.mjs"), email], {
      env: { ...process.env, PUERTO_INTERNO: 3411 },
    });
    proceso.child.stdin.end(`${clave}\n`);
    return proceso;
  };
  await assert.rejects(poner("beto@prueba.test", "corta"));
  await poner("beto@prueba.test", temporal);
  await espera(beto.get("/api/notas"), 401);
  const r = await beto.post("/api/cuenta/ingresar", { email: "beto@prueba.test", clave: temporal });
  assert.deepEqual([r.codigo, r.datos.usuario, r.galleta], [200, null, null]);
  await espera(beto.get("/api/notas"), 401);
  const token = r.datos.cambiarClave;
  assert.equal((await espera(beto.post("/api/cuenta/enlace", { token }), 200)).temporal, true);
  await espera(beto.post("/api/cuenta/clave", { token, clave: temporal }), 400);
  assert.equal((await espera(beto.post("/api/cuenta/clave", { token, clave: CLAVE }), 200)).usuario.email, "beto@prueba.test");
  await espera(beto.post("/api/cuenta/ingresar", { email: "beto@prueba.test", clave: temporal }), 401);
  const normal = await espera(beto.post("/api/cuenta/ingresar", { email: "beto@prueba.test", clave: CLAVE }), 200);
  assert.equal(normal.cambiarClave, undefined);
});

test("recuperar contraseña", async () => {
  const existe = await nadie.post("/api/cuenta/recuperar", { email: "ana@prueba.test" });
  const noExiste = await nadie.post("/api/cuenta/recuperar", { email: "fantasma@prueba.test" });
  assert.deepEqual([existe.codigo, existe.datos], [noExiste.codigo, noExiste.datos]);
  const token = await e.tokenPara("ana@prueba.test");
  assert.ok(!(await fs.readFile(e.en("usuarios.json"), "utf8")).includes(token), "el token no se guarda");
  const nueva = "otra clave nueva 2";
  const otraCompu = e.persona();
  await espera(otraCompu.post("/api/cuenta/clave", { token, clave: nueva }), 200);
  await espera(ana.get("/api/notas"), 401); // se cierran las sesiones viejas
  await espera(ana.post("/api/cuenta/ingresar", { email: "ana@prueba.test", clave: CLAVE }), 401);
  await espera(ana.post("/api/cuenta/ingresar", { email: "ana@prueba.test", clave: nueva }), 200);
  // Registrarse con un email que ya existe no cambia la cuenta ni la delata
  const r = await nadie.post("/api/cuenta/registro", { nombre: "Otra Persona", email: "ana@prueba.test" });
  assert.deepEqual([r.codigo, r.datos], [200, { ok: true }]);
  assert.equal((await listar())["ana@prueba.test"].nombre, "Ana Común");
});

test("transferir root y después eliminarse", async () => {
  await espera(root.post("/api/cuenta/eliminar", { clave: CLAVE }), 409);
  await espera(root.post(`/api/usuarios/${ids.alba}/root`, { clave: "equivocada!!" }), 403);
  // Solo un administrador especializado puede ser el próximo root
  await espera(root.post(`/api/usuarios/${ids.ana}/root`, { clave: CLAVE }), 409);
  await espera(root.post(`/api/usuarios/${ids.alba}/root`, { clave: CLAVE }), 200);
  assert.equal((await espera(admin.get("/api/cuenta"), 200)).usuario.rol, "root");
  assert.equal((await espera(root.get("/api/cuenta"), 200)).usuario.rol, "especializado");
  await espera(root.post("/api/cuenta/eliminar", { clave: "equivocada!!" }), 403);
  await espera(root.post("/api/cuenta/eliminar", { clave: CLAVE }), 200);
  assert.equal((await espera(root.get("/api/cuenta"), 200)).usuario, null);
  const roots = (await espera(admin.get("/api/usuarios"), 200)).filter((u) => u.rol == "root");
  assert.deepEqual(roots.map((u) => u.id), [ids.alba]);
});

test("pedidos indebidos", async () => {
  const p = e.persona();
  await espera(p.pedir("POST", "/api/cuenta/registro", "nombre=x", { "content-type": "application/x-www-form-urlencoded" }), 415);
  for (const email of ["no", "a@b", "a@b.com\r\nBcc: x@y.com", "a@b.com,c@d.com", null])
    await espera(p.post("/api/cuenta/registro", { nombre: "Nombre Bien", email }), 400);
  await espera(p.post("/api/cuenta/registro", { nombre: "Entrá a http://malo.test", email: "x@prueba.test" }), 400);
  await espera(p.post("/api/cuenta/ingresar", { email: { a: 1 }, clave: ["x"] }), 401);
  await espera(p.post("/api/cuenta/enlace", {}), 410);
  p.cookie = "aula_sesion=inventada";
  await espera(p.get("/api/usuarios"), 401);
  // Fuerza bruta, incluso en paralelo
  const q = e.persona();
  const codigos = (await Promise.all(Array.from({ length: 14 }, () => q.post("/api/cuenta/ingresar", { email: "alba@prueba.test", clave: "adivinando.." })))).map((r) => r.codigo);
  assert.deepEqual([codigos.filter((c) => c == 401).length, codigos.filter((c) => c == 429).length], [8, 6]);
  await espera(q.post("/api/cuenta/ingresar", { email: "alba@prueba.test", clave: CLAVE }), 429);
  const guardado = await fs.readFile(e.en("usuarios.json"), "utf8");
  assert.ok(!guardado.includes(CLAVE), "la contraseña no se guarda");
  assert.doesNotMatch(e.salida(), /Error interno|#\/clave\//);
});
