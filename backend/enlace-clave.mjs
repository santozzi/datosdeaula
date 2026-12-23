// Da un enlace para elegir la contraseña sin pasar por el email. Se usa la
// primera vez para root, o si se pierde el acceso:
//   docker compose exec backend node enlace-clave.mjs [email]
const res = await fetch(`http://127.0.0.1:${process.env.PUERTO_INTERNO || 3100}/enlace`, {
  method: "POST",
  body: process.argv[2] ?? "",
}).catch(() => null);
const datos = await res?.json();
if (!datos?.enlace) {
  console.error(datos?.error ?? "El backend no está funcionando");
  process.exit(1);
}
console.log(`Enlace para ${datos.email} (vence en 1 hora, no lo compartas):\n${datos.enlace}`);
