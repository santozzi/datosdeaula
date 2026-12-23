import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { AulaModelo, Campus, EdificioModelo, nombrePiso, ParteEdificio, Punto, SectorModelo } from "../../models/campus.model.ts";
import { cantidadDeNotas } from "../../models/notas.model.ts";

export type Foco =
  | { tipo: "todo" }
  | { tipo: "sector"; id: string }
  | { tipo: "edificio"; codigo: string; parte?: string; piso?: number };

export interface EstadoAula {
  nombre: string;
  libre: boolean;
  color: string;
  detalle: string;
  notas: number;
}

interface Aula3D {
  clave: string;
  malla: THREE.Mesh;
  parte: Parte3D;
  piso: number | null;
}

interface Parte3D {
  codigo: string;
  id: string;
  nombre: string;
  grupo: THREE.Group;
  niveles: THREE.Group[];
  pisoMinimo: number;
  alto: number;
  caja: THREE.Box3; // en planta, sin separar pisos
  esquina: THREE.Vector3; // la del suroeste, donde va el nombre de cada piso
  casco: THREE.Mesh[];
  bordes: THREE.LineBasicMaterial;
  aulas: Aula3D[];
  etiqueta: Etiqueta;
}

interface Etiqueta {
  el: HTMLElement;
  posicion: () => THREE.Vector3;
  prioridad: number;
  visible: boolean;
}

interface Opciones {
  alElegirAula: (clave: string) => void;
  alEnfocar: (foco: Foco) => void;
}

// Los sectores están a kilómetros entre sí: se acercan como maquetas en una mesa
const LUGARES: Record<string, Punto> = {
  alem: [-325, 0],
  palihue: [195, 0],
  utn: [-190, 270],
  educacion: [20, 270],
  virtual: [165, 270],
};
// Al abrir un edificio, distancia entre pisos respecto de su alto
const SEPARACION_PISOS = 2.6;
const DURACION = 700;
const suavizar = (t: number) => 1 - Math.pow(1 - t, 3);

const iconoNota = (texto: string) => {
  const el = document.createElement("span");
  el.className = "icono-nota";
  el.title = texto;
  return el;
};

const forma = (contorno: Punto[], huecos: Punto[][] = []) => {
  const f = new THREE.Shape(contorno.map(([x, y]) => new THREE.Vector2(x, y)));
  f.holes.push(...huecos.map((h) => new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y)))));
  return f;
};

const extruir = (contorno: Punto[], huecos: Punto[][], alto: number) =>
  new THREE.ExtrudeGeometry(forma(contorno, huecos), { depth: alto, bevelEnabled: false }).rotateX(-Math.PI / 2);

const plano = (contorno: Punto[], huecos: Punto[][] = []) =>
  new THREE.ShapeGeometry(forma(contorno, huecos)).rotateX(-Math.PI / 2);

// Calle como cinta plana
const cinta = (puntos: Punto[], ancho: number) => {
  const v: number[] = [];
  for (let i = 1; i < puntos.length; i++) {
    const [[ax, ay], [bx, by]] = [puntos[i - 1], puntos[i]];
    const l = Math.hypot(bx - ax, by - ay) || 1;
    const [ux, uy] = [((bx - ax) / l) * (ancho / 2), ((by - ay) / l) * (ancho / 2)];
    // Cada tramo se extiende un poco para tapar las esquinas
    const [a, b] = [[ax - ux * 0.6, ay - uy * 0.6], [bx + ux * 0.6, by + uy * 0.6]];
    const p = [[a[0] - uy, a[1] + ux], [a[0] + uy, a[1] - ux], [b[0] + uy, b[1] - ux], [b[0] - uy, b[1] + ux]];
    [0, 1, 2, 0, 2, 3].forEach((k) => v.push(p[k][0], 0, -p[k][1]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
};

export class Escena {
  private renderer: THREE.WebGLRenderer;
  private escena = new THREE.Scene();
  private camara = new THREE.PerspectiveCamera(32, 1, 1, 6000);
  private controles: OrbitControls;
  private partes: Parte3D[] = [];
  private aulas = new Map<string, Aula3D>();
  private cajas = new Map<string, THREE.Box3>();
  private estados = new Map<string, EstadoAula>();
  private etiquetas: Etiqueta[] = [];
  private etiquetasFoco: Etiqueta[] = [];
  private capa = document.createElement("div");
  private globo = document.createElement("div");
  private realce: THREE.LineSegments;
  private materiales = new Map<string, THREE.MeshLambertMaterial>();
  private fantasma = new THREE.MeshLambertMaterial({ color: "#9aa7b8", transparent: true, opacity: 0.12, depthWrite: false });
  private losa = new THREE.MeshLambertMaterial({ color: "#dbe7f5", transparent: true, opacity: 0.18, depthWrite: false });
  // Techos: no se ven, pero hacen sombra
  private tapa = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  private cubo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  private foco: Foco = { tipo: "todo" };
  private cuadro = 0;
  private animacion: ((ahora: number) => boolean) | null = null;
  private inicioPuntero: { x: number; y: number } | null = null;
  private observador: ResizeObserver;
  private sinMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(
    private contenedor: HTMLElement,
    campus: Campus,
    aulas: { edificioId: string; id: string; nombre: string }[],
    private opciones: Opciones
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    const lienzo = this.renderer.domElement;
    lienzo.setAttribute("role", "img");
    lienzo.setAttribute("aria-label", "Modelo 3D de la universidad con el estado de cada aula");
    this.capa.className = "v3d-capa";
    this.globo.className = "v3d-globo";
    this.globo.hidden = true;
    contenedor.append(lienzo, this.capa, this.globo);

    this.escena.add(new THREE.HemisphereLight("#ffffff", "#c9d6e6", 2.3));
    const sol = new THREE.DirectionalLight("#fff6e6", 1.7);
    sol.position.set(-300, 520, 260);
    sol.castShadow = true;
    sol.shadow.mapSize.set(4096, 4096);
    sol.shadow.bias = -0.0006;
    Object.assign(sol.shadow.camera, { left: -620, right: 620, top: 480, bottom: -480, near: 50, far: 1500 });
    this.escena.add(sol);

    this.realce = new THREE.LineSegments(
      new THREE.EdgesGeometry(this.cubo),
      new THREE.LineBasicMaterial({ color: "#12305a" })
    );
    this.realce.visible = false;
    this.escena.add(this.realce);

    campus.sectores.forEach((s) => this.armarSector(s, campus.edificios.filter((e) => e.sector == s.id), aulas));

    this.controles = new OrbitControls(this.camara, lienzo);
    this.controles.enableDamping = !this.sinMovimiento;
    this.controles.zoomToCursor = true;
    this.controles.screenSpacePanning = false;
    this.controles.maxPolarAngle = 1.45;
    this.controles.minDistance = 25;
    this.controles.maxDistance = 3500;
    this.controles.addEventListener("change", this.pedirCuadro);
    // Si el usuario mueve la cámara, manda él
    this.controles.addEventListener("start", this.frenarCamara);

    lienzo.addEventListener("pointerdown", this.alPresionar);
    lienzo.addEventListener("pointermove", this.alMover);
    lienzo.addEventListener("pointerup", this.alSoltar);
    lienzo.addEventListener("pointerleave", this.ocultarGlobo);

    this.observador = new ResizeObserver(() => {
      this.ajustarTamano();
      this.encuadrar(false);
    });
    this.observador.observe(contenedor);
    this.ajustarTamano();
    this.encuadrar(false);
  }

  // ---------- armado ----------
  private armarSector(sector: SectorModelo, edificios: EdificioModelo[], aulas: { edificioId: string; id: string; nombre: string }[]) {
    const [ox, oz] = LUGARES[sector.id] ?? [0, 420];
    const grupo = new THREE.Group();
    grupo.position.set(ox, 0, oz);
    this.escena.add(grupo);
    const [w, h] = [sector.ancho / 2, sector.alto / 2];
    this.cajas.set(sector.id, new THREE.Box3(new THREE.Vector3(ox - w, 0, oz - h), new THREE.Vector3(ox + w, 12, oz + h)));

    const agregar = (geo: THREE.BufferGeometry, color: string, y: number, sombra = false) => {
      const m = new THREE.Mesh(geo, this.material(color));
      m.position.y = y;
      m.receiveShadow = true;
      m.castShadow = sombra;
      grupo.add(m);
    };
    agregar(new THREE.BoxGeometry(sector.ancho, 5, sector.alto), sector.id == "virtual" ? "#dfe8f7" : "#eef2f6", -2.55);
    const COLOR_SUELO: Record<string, string> = { verde: "#d7e8d3", cancha: "#c9e0c6", estacionamiento: "#dde3ea" };
    sector.superficies.forEach((s, i) => agregar(plano(s.contorno), COLOR_SUELO[s.tipo], 0.05 + i * 0.004));
    sector.calles.forEach((c) => agregar(cinta(c.puntos, c.ancho), c.ancho > 5 ? "#cfd8e3" : "#dbe2ea", c.ancho > 5 ? 0.35 : 0.25));
    sector.contexto.forEach((c) => agregar(extruir(c.contorno, c.huecos, c.altura), "#dbe1e8", 0, true));

    if (sector.arboles.length > 0) {
      const copas = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.6, 1), this.material("#a9cba4"), sector.arboles.length);
      sector.arboles.forEach(([x, y], i) => copas.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 3, -y)));
      copas.castShadow = true;
      grupo.add(copas);
    }

    edificios.forEach((e) => {
      const propias = aulas.filter((a) => a.edificioId == e.codigo);
      const ubicadas = new Map(e.aulas.map((a) => [a.id, a]));
      // Las aulas que el modelo todavía no conoce van al costado, como las móviles
      const todas = propias.map((a): AulaModelo =>
        ubicadas.get(a.id) ?? { id: a.id, nombre: a.nombre, parte: e.partes[0].id, piso: null, pisoOrigen: "desconocido" });
      e.partes.forEach((p) => this.armarParte(grupo, e, p, todas.filter((a) => a.parte == p.id)));
    });
  }

  private armarParte(sector: THREE.Group, edificio: EdificioModelo, parte: ParteEdificio, aulas: AulaModelo[]) {
    const grupo = new THREE.Group();
    sector.add(grupo);
    const pisoMinimo = Math.min(0, ...aulas.map((a) => a.piso ?? 0));
    const alto = parte.altura / parte.niveles;
    const virtual = edificio.ubicacion == "virtual";

    const geoCasco = extruir(parte.contorno, parte.huecos, alto);
    const geoBordes = new THREE.EdgesGeometry(geoCasco, 25);
    const geoPiso = plano(parte.contorno, parte.huecos);
    const matCasco = new THREE.MeshLambertMaterial({ color: "#5f8fc9", transparent: true, opacity: 0.12, depthWrite: false });
    const matBordes = new THREE.LineBasicMaterial({ color: "#2d62a4", transparent: true, opacity: 0.22 });
    const casco: THREE.Mesh[] = [];
    const niveles = Array.from({ length: parte.niveles - pisoMinimo }, (_, i) => {
      const nivel = new THREE.Group();
      // Arriba de la base solo se dibuja el suelo de los pisos con aulas, y
      // traslúcido, para no tapar las aulas de abajo
      if (i == 0 || aulas.some((a) => a.piso == i + pisoMinimo)) {
        const piso = new THREE.Mesh(geoPiso, i == 0 ? this.material("#f8fafc") : this.losa);
        piso.position.y = 0.4;
        nivel.add(piso);
      }
      if (!virtual) {
        const m = new THREE.Mesh(geoCasco, [this.tapa, matCasco]);
        m.castShadow = true;
        m.renderOrder = 2;
        casco.push(m);
        nivel.add(m);
      }
      nivel.add(new THREE.LineSegments(geoBordes, matBordes));
      grupo.add(nivel);
      return nivel;
    });
    geoPiso.computeBoundingBox();
    const caja = geoPiso.boundingBox!.clone().translate(sector.position);
    const [ex, ey] = parte.contorno.reduce((a, b) => (b[0] + b[1] < a[0] + a[1] ? b : a));
    const el = document.createElement("button");
    el.type = "button";
    el.className = "v3d-edificio";
    el.addEventListener("click", () => this.opciones.alEnfocar({ tipo: "edificio", codigo: edificio.codigo, parte: parte.id }));
    this.capa.append(el);

    const p: Parte3D = {
      codigo: edificio.codigo,
      id: parte.id,
      nombre: parte.nombre,
      grupo,
      niveles,
      pisoMinimo,
      alto,
      caja,
      esquina: new THREE.Vector3(ex, 0, -ey).add(sector.position),
      casco,
      bordes: matBordes,
      aulas: [],
      etiqueta: {
        el,
        posicion: () => new THREE.Vector3(
          (caja.min.x + caja.max.x) / 2,
          this.altura(p) + 5,
          // Con el edificio abierto va al fondo, para no tapar las aulas
          this.enFoco(p) ? caja.min.z : (caja.min.z + caja.max.z) / 2
        ),
        prioridad: aulas.length,
        visible: aulas.length > 0,
      },
    };
    el.hidden = aulas.length == 0;
    this.etiquetas.push(p.etiqueta);

    let sueltas = 0;
    aulas.forEach((a) => {
      const malla = new THREE.Mesh(this.cubo, this.fantasma);
      if (a.piso == null) {
        // Sin lugar fijo: fichas alineadas frente al edificio
        malla.scale.set(6, 2.4, 6);
        malla.position.set((caja.min.x + caja.max.x) / 2 - sector.position.x + 9 * sueltas++, 0.5, caja.max.z - sector.position.z + 9);
        grupo.add(malla);
      } else {
        malla.scale.set(a.ancho!, alto * 0.62, a.largo!);
        malla.position.set(a.x!, 0.45, -a.y!);
        malla.rotation.y = a.giro!;
        niveles[a.piso - pisoMinimo].add(malla);
      }
      const clave = `${edificio.codigo}|${a.id}`;
      const aula: Aula3D = { clave, malla, parte: p, piso: a.piso };
      malla.userData.aula = aula;
      p.aulas.push(aula);
      this.aulas.set(clave, aula);
    });
    casco.forEach((m) => (m.userData.parte = p));
    this.partes.push(p);
    this.disposicion(p, false).forEach((y, i) => (niveles[i].position.y = y!));
  }

  private material(color: string) {
    let m = this.materiales.get(color);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color });
      this.materiales.set(color, m);
    }
    return m;
  }

  // Altura del último nivel visible, según cómo está dibujado ahora
  private altura(p: Parte3D) {
    return Math.max(0, ...p.niveles.filter((n) => n.visible).map((n) => n.position.y)) + p.alto;
  }

  private tieneAulas = (p: Parte3D, nivel: number) => p.aulas.some((a) => a.piso == nivel + p.pisoMinimo);

  // Altura de cada nivel, o null si no se muestra. Abierto, quedan separados
  // solo los pisos con aulas (o el elegido).
  private disposicion(p: Parte3D, abierto: boolean): (number | null)[] {
    if (!abierto || p.niveles.length == 1) return p.niveles.map((_, i) => i * p.alto);
    const elegido = this.foco.tipo == "edificio" ? this.foco.piso : undefined;
    let puesto = 0;
    return p.niveles.map((_, i) => {
      const va = elegido == undefined ? this.tieneAulas(p, i) : i + p.pisoMinimo == elegido;
      return va ? puesto++ * p.alto * SEPARACION_PISOS : null;
    });
  }

  // ---------- estado ----------
  // `estados` trae solo las aulas que pasan los filtros
  actualizar(estados: Map<string, EstadoAula>, soloLibres: boolean) {
    this.estados = estados;
    this.aulas.forEach((a) => {
      const e = estados.get(a.clave);
      const visible = e != undefined && (e.libre || !soloLibres);
      a.malla.material = visible ? this.material(e.color) : this.fantasma;
      a.malla.userData.visible = visible;
    });
    this.partes.forEach((p) => {
      const propias = p.aulas.filter((a) => estados.has(a.clave));
      const libres = propias.filter((a) => estados.get(a.clave)!.libre).length;
      const nombre = document.createElement("span");
      nombre.textContent = p.nombre;
      const conteo = document.createElement("strong");
      conteo.textContent = `${libres}/${propias.length}`;
      const notas = propias.reduce((s, a) => s + estados.get(a.clave)!.notas, 0);
      p.etiqueta.el.replaceChildren(
        nombre,
        ...(propias.length > 0 ? [conteo] : []),
        ...(notas > 0 ? [iconoNota(`${cantidadDeNotas(notas)} en sus aulas`)] : [])
      );
      p.etiqueta.el.title = propias.length > 0 ? `${libres} de ${propias.length} aulas libres` : "Fuera del filtro";
      p.etiqueta.el.classList.toggle("apagado", propias.length == 0);
    });
    this.ocultarGlobo();
    this.armarEtiquetasFoco();
    this.pedirCuadro();
  }

  // ---------- foco y cámara ----------
  private enFoco = (p: Parte3D) =>
    this.foco.tipo == "edificio" && p.codigo == this.foco.codigo && (!this.foco.parte || p.id == this.foco.parte);

  enfocar(foco: Foco, animar = true) {
    this.foco = foco;
    this.partes.forEach((p) => (p.bordes.opacity = this.enFoco(p) ? 0.6 : 0.22));
    this.ocultarGlobo();
    this.armarEtiquetasFoco();
    this.encuadrar(animar);
  }

  // Nombres de aulas y pisos del edificio enfocado
  private armarEtiquetasFoco() {
    this.etiquetasFoco.forEach((e) => e.el.remove());
    this.etiquetasFoco = [];
    const crear = (clase: string, texto: string, prioridad: number, posicion: () => THREE.Vector3) => {
      const el = document.createElement("span");
      el.className = clase;
      el.textContent = texto;
      this.capa.append(el);
      this.etiquetasFoco.push({ el, posicion, prioridad, visible: true });
      return el;
    };
    this.partes.filter(this.enFoco).forEach((p) => {
      if (p.niveles.length > 1)
        p.niveles.forEach((n, i) => {
          if (this.disposicion(p, true)[i] == null || !this.tieneAulas(p, i)) return;
          crear("v3d-piso", nombrePiso(i + p.pisoMinimo), 500, () =>
            p.esquina.clone().setY(n.position.y));
        });
      p.aulas.forEach((a) => {
        const e = this.estados.get(a.clave);
        if (!e || !a.malla.userData.visible) return;
        if (a.piso != null && this.disposicion(p, true)[a.piso - p.pisoMinimo] == null) return;
        // Las que tienen notas ganan lugar: su ícono no debe quedar tapado
        const el = crear("v3d-aula", e.nombre, a.malla.scale.x + (e.notas > 0 ? 300 : 0), () =>
          a.malla.localToWorld(new THREE.Vector3(0, 1, 0)));
        if (e.notas > 0) el.append(iconoNota(cantidadDeNotas(e.notas)));
      });
    });
  }

  private cajaDeFoco() {
    const caja = new THREE.Box3();
    const { foco } = this;
    if (foco.tipo == "sector") return caja.copy(this.cajas.get(foco.id)!);
    if (foco.tipo == "todo") {
      this.cajas.forEach((c) => caja.union(c));
      return caja;
    }
    this.partes.filter(this.enFoco).forEach((p) => {
      const c = p.caja.clone();
      c.max.y = Math.max(0, ...this.disposicion(p, true).filter((y) => y != null)) + p.alto;
      caja.union(c);
    });
    return caja.expandByScalar(4);
  }

  private encuadrar(animar: boolean) {
    const caja = this.cajaDeFoco();
    if (caja.isEmpty()) return;
    const centro = caja.getCenter(new THREE.Vector3());
    // Normalmente desde el sur, para conservar el norte arriba
    const elevacion = this.foco.tipo == "edificio" ? 0.78 : 0.98;
    // En pantallas verticales la universidad se ve a lo largo
    const vertical = this.camara.aspect < 0.9;
    const giro = this.foco.tipo != "todo" ? 0.35 : vertical ? 1.35 : 0;
    const direccion = new THREE.Vector3(
      Math.sin(giro) * Math.cos(elevacion), Math.sin(elevacion), Math.cos(giro) * Math.cos(elevacion));
    const derecha = new THREE.Vector3(0, 1, 0).cross(direccion).normalize();
    const arriba = direccion.clone().cross(derecha);
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camara.fov / 2)) * 0.93;
    const tanH = tanV * this.camara.aspect;
    let distancia = 40;
    for (let i = 0; i < 8; i++) {
      const v = new THREE.Vector3(i & 1 ? caja.max.x : caja.min.x, i & 2 ? caja.max.y : caja.min.y, i & 4 ? caja.max.z : caja.min.z).sub(centro);
      const z = v.dot(direccion);
      distancia = Math.max(distancia, z + Math.abs(v.dot(derecha)) / tanH, z + Math.abs(v.dot(arriba)) / tanV);
    }
    const desde = { objetivo: this.controles.target.clone(), posicion: this.camara.position.clone() };
    const hasta = { objetivo: centro, posicion: centro.clone().addScaledVector(direccion, distancia) };
    const movimientos = this.partes.flatMap((p) => {
      const destino = this.disposicion(p, this.enFoco(p));
      return p.niveles.map((nivel, i) => {
        const [y, antes] = [destino[i], nivel.visible];
        nivel.visible = y != null;
        // Los que reaparecen se ubican directo
        if (y != null && !antes) nivel.position.y = y;
        return { nivel, desde: nivel.position.y, hasta: y ?? nivel.position.y };
      });
    });
    const paso = (t: number) => {
      movimientos.forEach(({ nivel, desde, hasta }) => (nivel.position.y = desde + (hasta - desde) * t));
      if (this.moverCamara || t == 0) {
        this.controles.target.lerpVectors(desde.objetivo, hasta.objetivo, t);
        this.camara.position.lerpVectors(desde.posicion, hasta.posicion, t);
      }
    };
    this.moverCamara = true;
    if (!animar || this.sinMovimiento) {
      this.animacion = null;
      paso(1);
    } else {
      const inicio = performance.now();
      this.animacion = (ahora) => {
        const t = Math.min(1, Math.max(0, (ahora - inicio) / DURACION));
        paso(suavizar(t));
        return t < 1;
      };
    }
    this.pedirCuadro();
  }

  private moverCamara = true;
  private frenarCamara = () => {
    this.moverCamara = false;
  };

  zoom(factor: number) {
    this.frenarCamara();
    const { target } = this.controles;
    const d = this.camara.position.clone().sub(target);
    d.setLength(THREE.MathUtils.clamp(d.length() / factor, this.controles.minDistance, this.controles.maxDistance));
    this.camara.position.copy(target).add(d);
    this.pedirCuadro();
  }

  // ---------- puntero ----------
  private bajoPuntero(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const rayo = new THREE.Raycaster();
    rayo.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camara);
    const mallas = [...this.aulas.values()].filter((a) => a.malla.userData.visible && a.malla.parent!.visible).map((a) => a.malla);
    const aula = rayo.intersectObjects(mallas, false)[0]?.object.userData.aula as Aula3D | undefined;
    const casco = rayo.intersectObjects(this.partes.filter((p) => p.aulas.length > 0).flatMap((p) => p.casco.filter((m) => m.parent!.visible)), false)[0]?.object;
    return { aula, parte: aula?.parte ?? (casco?.userData.parte as Parte3D | undefined) };
  }

  private alPresionar = (e: PointerEvent) => {
    this.inicioPuntero = { x: e.clientX, y: e.clientY };
  };

  private alSoltar = (e: PointerEvent) => {
    const i = this.inicioPuntero;
    this.inicioPuntero = null;
    if (!i || Math.hypot(e.clientX - i.x, e.clientY - i.y) > 6) return;
    const { aula, parte } = this.bajoPuntero(e);
    if (!parte) return;
    // De lejos el primer click acerca al edificio; ya adentro, abre el aula
    if (!this.enFoco(parte)) this.opciones.alEnfocar({ tipo: "edificio", codigo: parte.codigo, parte: parte.id });
    else if (aula) this.opciones.alElegirAula(aula.clave);
  };

  private alMover = (e: PointerEvent) => {
    if (e.pointerType == "touch" || e.buttons > 0) return this.ocultarGlobo();
    const { aula, parte } = this.bajoPuntero(e);
    this.renderer.domElement.style.cursor = parte ? "pointer" : "grab";
    if (!aula) return this.ocultarGlobo();
    const estado = this.estados.get(aula.clave)!;
    const titulo = document.createElement("strong");
    titulo.textContent = estado.nombre;
    const piso = aula.piso != null && aula.parte.niveles.length > 1 ? ` · ${nombrePiso(aula.piso)}` : "";
    const lineas = [`${aula.parte.nombre}${piso}`, estado.detalle, ...(estado.notas > 0 ? [cantidadDeNotas(estado.notas)] : [])].map((t) => {
      const s = document.createElement("span");
      s.textContent = t;
      return s;
    });
    this.globo.replaceChildren(titulo, ...lineas);
    this.globo.hidden = false;
    const r = this.contenedor.getBoundingClientRect();
    const x = Math.min(e.clientX - r.left + 14, r.width - this.globo.offsetWidth - 8);
    const y = Math.min(e.clientY - r.top + 14, r.height - this.globo.offsetHeight - 8);
    this.globo.style.transform = `translate(${x}px, ${y}px)`;
    if (this.realce.userData.clave != aula.clave) {
      aula.malla.updateWorldMatrix(true, false);
      aula.malla.matrixWorld.decompose(this.realce.position, this.realce.quaternion, this.realce.scale);
      this.realce.scale.multiplyScalar(1.03);
      this.realce.visible = true;
      this.realce.userData.clave = aula.clave;
      this.pedirCuadro();
    }
  };

  private ocultarGlobo = () => {
    this.globo.hidden = true;
    if (!this.realce.visible) return;
    this.realce.visible = false;
    this.realce.userData.clave = undefined;
    this.pedirCuadro();
  };

  // ---------- dibujo (solo cuando algo cambia) ----------
  private pedirCuadro = () => {
    if (!this.cuadro) this.cuadro = requestAnimationFrame(this.dibujar);
  };

  private dibujar = (ahora: number) => {
    this.cuadro = 0;
    if (this.animacion && !this.animacion(ahora)) this.animacion = null;
    this.controles.update();
    this.renderer.render(this.escena, this.camara);
    this.ubicarEtiquetas();
    if (this.animacion) this.pedirCuadro();
  };

  // Las de mayor prioridad ganan; las que se superponen se ocultan
  private ubicarEtiquetas() {
    const { clientWidth: w, clientHeight: h } = this.contenedor;
    const ocupado: [number, number, number, number][] = [];
    const extra = (e: Etiqueta) => (this.partes.some((p) => p.etiqueta == e && this.enFoco(p)) ? 1000 : 0);
    const lista = [...this.etiquetas, ...this.etiquetasFoco].filter((e) => e.visible)
      .map((e) => ({ e, orden: e.prioridad + extra(e) + (this.etiquetasFoco.includes(e) ? 100 : 0) }))
      .sort((a, b) => b.orden - a.orden);
    const medidas = lista.map(({ e }) => [e.el.offsetWidth, e.el.offsetHeight]);
    lista.forEach(({ e }, i) => {
      const p = e.posicion().project(this.camara);
      const [ancho, alto] = medidas[i];
      const x = ((p.x + 1) / 2) * w - ancho / 2;
      const y = ((1 - p.y) / 2) * h - alto;
      const choca = p.z > 1 || x < 0 || y < 0 || x + ancho > w || y + alto > h ||
        ocupado.some(([a, b, c, d]) => x < c + 2 && x + ancho > a - 2 && y < d + 2 && y + alto > b - 2);
      e.el.style.visibility = choca ? "hidden" : "visible";
      if (choca) return;
      ocupado.push([x, y, x + ancho, y + alto]);
      e.el.style.transform = `translate(${x}px, ${y}px)`;
    });
  }

  private ajustarTamano() {
    const { clientWidth: w, clientHeight: h } = this.contenedor;
    if (w == 0 || h == 0) return;
    this.renderer.setSize(w, h);
    this.camara.aspect = w / h;
    this.camara.updateProjectionMatrix();
  }

  destruir() {
    cancelAnimationFrame(this.cuadro);
    this.observador.disconnect();
    this.controles.dispose();
    this.escena.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
        o.geometry.dispose();
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: THREE.Material) => m.dispose());
      }
    });
    this.materiales.forEach((m) => m.dispose());
    this.fantasma.dispose();
    this.renderer.dispose();
    this.contenedor.replaceChildren();
  }
}
