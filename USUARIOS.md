# Cuentas de usuario

| | Usuario | Administrador | Especializado | Root |
|---|---|---|---|---|
| Crear notas, y editar o borrar las propias | ✔ | ✔ | ✔ | ✔ |
| Ver el histórico con los docentes | ✔ | ✔ | ✔ | ✔ |
| Eliminar su propia cuenta | ✔ | ✔ | ✔ | |
| Ver las notas de todos | | ✔ | ✔ | ✔ |
| Aceptar o rechazar cuentas nuevas | | ✔ | ✔ | ✔ |
| Suspender y eliminar usuarios | | ✔ | ✔ | ✔ |
| Nombrar y quitar administradores | | | ✔ | ✔ |
| Suspender y eliminar administradores | | | ✔ | ✔ |
| Elegir quién recibe los avisos de cuentas nuevas | | | ✔ (menos root) | ✔ |
| Nombrar, quitar y eliminar especializados | | | | ✔ |
| Crear cuentas, y editar o borrar notas ajenas | | | | ✔ |
| Designar un nuevo root | | | | ✔ |

Cada uno decide solo sobre los roles de menor nivel. Hay un solo root, y el
siguiente tiene que ser un administrador especializado. Al designarlo, el root
anterior pasa a ser especializado, y recién entonces puede eliminar su cuenta.
Las aulas y las estadísticas de la semana se ven sin ingresar.

## Configurar un servidor

Crear un archivo `.env` junto a `docker-compose.yml` (no se sube a git):

```
APP_URL=https://la-direccion-de-la-app
ROOT_EMAIL=
ROOT_NOMBRE=
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_CLAVE=
SMTP_DE=
```

- `APP_URL` es la dirección que usan los enlaces de los emails. Tiene que ser
  `https://`: sin eso las contraseñas viajan sin cifrar.
- `ROOT_EMAIL` y `ROOT_NOMBRE` se usan una sola vez, si todavía no hay root.
- Si la contraseña del correo tiene un `$`, va entre comillas simples.

Después, `docker compose up -d --build`, y root elige su contraseña con el enlace
que da este comando:

```
docker compose exec backend node enlace-clave.mjs
```

Con un email al final sirve para cualquier otra cuenta que haya perdido el acceso.
Otra opción es una contraseña temporal, que obliga a elegir una nueva al ingresar:

```
docker compose exec backend node clave-temporal.mjs
```

## Usar el correo de la UNS (recomendado)

Hace falta una casilla de la UNS para la app. En el `.env`:

```
SMTP_HOST=smtpa.uns.edu.ar
SMTP_PORT=465
SMTP_USER=la-casilla-de-la-app
SMTP_CLAVE='la contraseña de esa casilla'
SMTP_DE=la-casilla-de-la-app@uns.edu.ar
```

Ese servidor está autorizado por el dominio, así que los emails no se rechazan. Para
probarlo, después de `docker compose up -d --build`:

```bash
docker compose exec backend node probar-correo.mjs tu-email@uns.edu.ar
```

En el servidor del departamento es la única opción: la red bloquea la salida por el puerto
25, que es el que necesita Postfix para entregar por su cuenta (verificado en
diciembre de 2026).

## Usar el correo de Ubuntu (Postfix)

Solo para un servidor que tenga salida por el puerto 25.


En el servidor, no en la PC de desarrollo. Si ese servidor ya usa Postfix
para otra cosa, revisar antes `postconf -n`, porque estos comandos cambian su
configuración. Al instalar, elegir "Internet Site":

```bash
sudo apt install postfix
sudo postconf -e 'mydestination = localhost'
sudo postconf -e 'inet_interfaces = loopback-only'
sudo postconf -M '172.17.0.1:25/inet=172.17.0.1:25 inet n - y - - smtpd'
sudo postconf -e 'inet_protocols = ipv4'
sudo postconf -e 'mynetworks = 127.0.0.0/8 172.16.0.0/12'
echo 'net.ipv4.ip_nonlocal_bind = 1' | sudo tee /etc/sysctl.d/60-postfix-docker.conf
sudo sysctl --system
sudo systemctl restart postfix
```

- `mydestination`: sin esto, si el servidor se llama `algo.uns.edu.ar`, Postfix
  puede guardarse los emails para la UNS en lugar de mandarlos.
- `172.17.0.1` es la dirección del servidor vista desde Docker
  (se confirma con `ip addr show docker0`). Así el puerto 25 no queda abierto a la red.
- `mynetworks`: los contenedores que pueden mandar. Si la prueba de abajo dice
  "Relay access denied", agregar la red que muestre
  `docker network inspect datosdeaula_default`.
- `ip_nonlocal_bind`: permite que Postfix arranque antes que Docker.
- Si el firewall está activo:
  `sudo ufw allow from 172.16.0.0/12 to 172.17.0.1 port 25 proto tcp`

**Autorización de la UNS.** El dominio `uns.edu.ar` rechaza los emails que salen de
servidores que no están en su lista (SPF `-all`, DMARC en cuarentena). Hay que pedir
al área de redes una de estas dos cosas:

1. Que el servidor pueda mandar a través del correo de la UNS (lo más simple). Con el
   nombre que indiquen: `sudo postconf -e 'relayhost = [NOMBRE]:25'` y
   `sudo systemctl restart postfix`.
2. Que agreguen la IP pública del servidor a la lista del dominio.

En el `.env`, sin usuario ni contraseña:

```
SMTP_HOST=host.docker.internal
SMTP_PORT=25
SMTP_USER=
SMTP_CLAVE=
SMTP_DE=la-casilla-de-la-app@uns.edu.ar
```

Después de `docker compose up -d --build`, para probar y ver si salió:

```bash
docker compose exec backend node probar-correo.mjs tu-email@uns.edu.ar
sudo tail -n 20 /var/log/mail.log
```

`status=sent` quiere decir que lo entregó. Que la app diga "lo aceptó" solo confirma
que llegó a Postfix.

## Datos

Las cuentas están en el volumen `usuarios` y las notas en `notas`.
`docker compose down -v` borra los dos.

## Pruebas

`npm install && npm test` dentro de `backend`. Usan datos inventados.
`npm run demo` abre la app en http://localhost:5184 con cuentas de prueba (ver
`pruebas/demo.mjs`); los emails se ven en la consola.
