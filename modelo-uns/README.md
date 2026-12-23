# Modelo 3D de la UNS

Edificios, pisos y aulas de la Universidad Nacional del Sur, listos para usar en
otros proyectos. Los códigos de edificio y aula son los mismos del sitio de la
UNS (`edificioId` y `aulaId` en `/api/aulas`), así que se cruzan directo.

## API

Solo lectura y con CORS abierto. `GET /api/modelo/v1` lista todo:

| Ruta | Para qué |
|---|---|
| `/campus.json` | Modelo completo, en metros |
| `/campus.geojson` | Mapas: Leaflet, Mapbox, QGIS |
| `/campus.glb` | 3D: Blender, Unity, three.js, `<model-viewer>` |
| `/edificios`, `/edificios/002` | Lista, o un edificio con sus aulas |
| `/sectores/alem` | Un sector con calles y entorno |

En el GLB cada aula es un nodo `aula_<edificio>_<aula>` (p. ej. `aula_002_4`).

Levantarlo solo: `node server.mjs` (puerto 3000, o `PORT`).

## Qué es real y qué es estimado

- **Contornos:** reales, de OpenStreetMap. `ubicacion: "aproximada"` marca los
  edificios ubicados solo por dirección (Idioma Inglés y Educación).
- **Alturas:** `alturaOrigen` dice si viene del mapa o es estimada.
- **Piso de cada aula:** `pisoOrigen` dice si sale de la numeración, de una
  fuente, o si es un supuesto (planta baja).
- **Posición dentro del piso:** esquemática. No hay planos públicos.

## Corregir o actualizar

Los edificios, pisos y correcciones a mano (`PISOS_MANUALES`) están en
`config.mjs`. Después, desde esta carpeta y con las dependencias de la raíz
instaladas:

    node construir.mjs http://localhost:3010/api/aulas

## Licencia de los datos

Contornos © colaboradores de OpenStreetMap, ODbL 1.0. Quien use el modelo tiene
que mostrar esa atribución.
