import { BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, IcosahedronGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Object3D, Raycaster, Vector3 } from "three";
import type { Mesh } from "three";
import { cylinder, jitter, matteMaterial, merge, paint, rand } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";
import { finish } from "../render/surface.ts";
import { CLEARING, fbm, groundHeight, COLD_ROOM, HOUSE, inTruckRow, lakeShape, nearestSite, pathDistance, PLANT, SHED, SILO, SITES, siteShape, STAND, TRUCK, YARD } from "./heightfield.ts";
import type { Site } from "./heightfield.ts";
import { coveredByFine } from "./east-terrain.ts";
import { roadAt } from "./route.ts";
import type { Colliders } from "./colliders.ts";

/** Capa que el reflejo del lago omite: detalle pequeño que no se distingue en el agua. */
export const DETAIL_LAYER = 1;
const GONE = new Matrix4().makeScale(0, 0, 0);
/** El valle se reparte en cuadros: lo que queda fuera de cámara no se dibuja. El pasto se agacha y desaparece a lo lejos. */
const TREE_CELL = 58, GRASS_CELL = 26, GRASS_NEAR = 44, GRASS_FAR = 58;
type Spot = readonly [x: number, z: number, scale: number, y?: number];

/** Oscurece vértices donde la luz del cielo no llega: el interior de la copa y las caras de abajo. */
function shadeInside(geometry: BufferGeometry, openness: (x: number, y: number, z: number, normalY: number) => number): BufferGeometry {
  const p = geometry.getAttribute("position"), n = geometry.getAttribute("normal"), c = geometry.getAttribute("color");
  for (let i = 0; i < p.count; i++) { const k = openness(p.getX(i), p.getY(i), p.getZ(i), n.getY(i)); c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k); }
  return geometry;
}

function pine(): BufferGeometry {
  const h = rand(5.5, 9), n = 5 + Math.floor(rand(0, 3));
  const parts = [cylinder(0.1, 0.24, h * 0.35, 6, [0, h * 0.17, 0], PAL.trunk)];
  for (let i = 0; i < n; i++) {
    const t = i / n, r = (h * 0.24 + (h * 0.05 - h * 0.24) * t) * rand(0.88, 1.1);
    const cone = jitter(new ConeGeometry(r, h * 0.27, 9), r * 0.11).rotateY(rand(0, 6)).translate(rand(-0.06, 0.06), h * (0.27 + t * 0.66), rand(-0.06, 0.06));
    // Cada piso recibe luz en el borde y se apaga junto al tronco, donde lo tapa el de arriba
    parts.push(shadeInside(paint(cone, PAL.pine.clone().lerp(PAL.pineLit, t * 0.7 + rand(0, 0.25)), 0.12, "leaf"), (x, _y, z, ny) => (ny < -0.2 ? 0.55 : 0.72 + 0.42 * Math.min(1, Math.hypot(x, z) / r))));
  }
  return merge(parts);
}

function farPine(): BufferGeometry {
  const h = rand(5.5, 9);
  return merge([0, 1, 2].map((i) => {
    const t = i / 3, r = h * (0.23 - 0.15 * t);
    return paint(jitter(new ConeGeometry(r, h * 0.42, 6, 1, true), r * 0.1).translate(0, h * (0.28 + t * 0.62), 0), PAL.pine.clone().lerp(PAL.pineLit, t * 0.6), 0.1, "leaf");
  }));
}

function broadleaf(base: Color): BufferGeometry {
  const h = rand(4.5, 6.5);
  const parts = [cylinder(0.13, 0.3, h * 0.6, 7, [0, h * 0.3, 0], PAL.trunk)];
  for (let i = 0; i < 3; i++) parts.push(paint(new CylinderGeometry(0.05, 0.11, h * 0.36, 5).translate(0, h * 0.18, 0).rotateZ(0.7).rotateY(i * 2.1 + rand()).translate(0, h * 0.42, 0), PAL.trunk));
  for (let i = 0; i < 12; i++) {
    const a = rand(0, 6.28), d = Math.sqrt(rand()) * h * 0.27, t = rand(0.58, 0.98), r = h * rand(0.12, 0.2) * (1.15 - (t - 0.58) * 0.7);
    parts.push(shadeInside(paint(jitter(new IcosahedronGeometry(r, 1), r * 0.15).scale(1.1, 0.82, 1.1).translate(Math.cos(a) * d, h * t, Math.sin(a) * d), base.clone().lerp(PAL.leafB, (t - 0.58) * 1.1), 0.12, "leaf"),
      (x, y, z, ny) => 0.56 + 0.34 * Math.min(1, Math.max(0, (y / h - 0.45) / 0.45)) + 0.14 * Math.min(1, Math.hypot(x, z) / (h * 0.3)) + 0.08 * ny));
  }
  return merge(parts);
}

function bush(): BufferGeometry {
  return merge(Array.from({ length: 5 }, () => { const r = rand(0.28, 0.5); return shadeInside(paint(jitter(new IcosahedronGeometry(r, 1), r * 0.16).translate(rand(-0.45, 0.45), r * 0.65, rand(-0.45, 0.45)), PAL.leafA.clone().lerp(PAL.grassB, rand()), 0.13, "leaf"), (_x, y) => 0.6 + 0.5 * Math.min(1, Math.max(0, y / 0.7))); }));
}

const rock = (): BufferGeometry => paint(jitter(new IcosahedronGeometry(1, 1), 0.17).scale(1.2, 0.7, 1), rand() < 0.5 ? PAL.rock : PAL.rockDark, 0.07);

/** Mata de láminas de un triángulo. La altura viaja en `sway` para mecer solo las puntas. */
function tuft(height: number, width: number, blades: number, color: Color, spread: number): BufferGeometry {
  const pos: number[] = [], col: number[] = [], sway: number[] = [], normal: number[] = [];
  for (let i = 0; i < blades; i++) {
    const a = rand(0, 6.28), x = rand(-spread, spread), z = rand(-spread, spread), h = height * rand(0.65, 1.15), lean = rand(-0.28, 0.28) * h;
    const dx = Math.cos(a) * width, dz = Math.sin(a) * width, tint = color.clone().multiplyScalar(rand(0.82, 1.15));
    pos.push(x - dx, 0, z - dz, x + dx, 0, z + dz, x + lean, h, z + rand(-0.2, 0.2) * h);
    for (let k = 0; k < 3; k++) { col.push(...tint.clone().multiplyScalar(k === 2 ? 1.12 : 0.62).toArray()); normal.push(0, 1, 0); sway.push(k === 2 ? h : 0); }
  }
  const g = new BufferGeometry();
  const set = (name: string, data: number[], size: number): void => { g.setAttribute(name, new BufferAttribute(new Float32Array(data), size)); };
  set("position", pos, 3); set("normal", normal, 3); set("color", col, 3); set("sway", sway, 1);
  return g;
}

function flower(color: Color): BufferGeometry {
  const g = tuft(0.32, 0.012, 3, PAL.grassA, 0.08), head = tuft(0.05, 0.045, 5, color, 0.05);
  head.translate(0, 0.27, 0);
  return merge([g, head]);
}

export interface Vegetation { /** Apaga el pasto que ya no se distingue desde la cámara. */ update(camera: Vector3): void; setGrassDensity(share: number): void; /** Quita o devuelve el pasto de un terreno. */ clearSite(siteId: string, cleared: boolean): void }

export function createVegetation(scene: Object3D, far: Mesh, colliders: Colliders): Vegetation {
  const dummy = new Object3D();
  const grassMeshes: { mesh: InstancedMesh; full: number }[] = [], lawns: InstancedMesh[] = [];
  const onSites: { mesh: InstancedMesh; index: number; siteId: string; matrix: Matrix4 }[] = [];
  const grassMaterial = finish(new MeshStandardMaterial({ vertexColors: true, side: DoubleSide }), "grass", (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float sway;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vec3 root = instanceMatrix[3].xyz;
        float gust = sin(uWind * 1.7 + root.x * .35 + root.z * .22) * .6 + sin(uWind * 3.9 + root.x * 1.3) * .25;
        // El pasto pegado a la cámara se agacha para no tapar al personaje
        transformed.y *= smoothstep(1.2, 3.4, distance(root.xz, cameraPosition.xz) + max(0., cameraPosition.y - root.y - 1.8));
        #ifdef USE_INSTANCING_COLOR
          transformed.y *= 1. - smoothstep(${GRASS_NEAR.toFixed(1)}, ${GRASS_FAR.toFixed(1)}, distance(root.xz, cameraPosition.xz));
        #endif
        transformed.x += gust * sway * .16 * uWindStrength; transformed.z += gust * sway * .07 * uWindStrength;`)
      // Las láminas se iluminan como el suelo por ambas caras; si no, la mitad se vería negra.
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = vec3(0., 1., 0.);");
    shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;");
  });

  /** Coloca cada punto en la malla que diga `meshOf`; así una zona del valle es una sola llamada de dibujo. */
  function fill(mesh: InstancedMesh, list: readonly Spot[], options: { shadow?: boolean; grass?: boolean; detail?: boolean }, each?: (index: number, spot: Spot) => void): void {
    list.forEach((spot, j) => {
      const [x, z, k, y] = spot;
      dummy.position.set(x, (y ?? groundHeight(x, z)) - 0.06, z);
      dummy.rotation.y = rand(0, 6.28);
      dummy.scale.setScalar(k);
      each?.(j, spot);
      dummy.updateMatrix();
      mesh.setMatrixAt(j, dummy.matrix);
      const site = options.grass ? SITES.find((s) => siteShape(s, x, z) < 1.03) : undefined;
      if (site) onSites.push({ mesh, index: j, siteId: site.id, matrix: dummy.matrix.clone() });
    });
    mesh.castShadow = options.shadow ?? true;
    mesh.receiveShadow = true;
    if (options.detail) mesh.layers.set(DETAIL_LAYER);
    mesh.computeBoundingSphere();
    scene.add(mesh);
    if (options.grass) grassMeshes.push({ mesh, full: list.length });
  }
  function scatter(variants: BufferGeometry[], spots: readonly Spot[], options: { shadow?: boolean; grass?: boolean; detail?: boolean; cell?: number } = {}): void {
    const groups = new Map<string, { geometry: BufferGeometry; list: Spot[] }>();
    for (const spot of spots) {
      // Con cuadros, cada uno usa dos siluetas de las disponibles: de cerca no se repiten y son menos llamadas
      const roll = rand(0, 1), { cell } = options, i = cell ? Math.floor(spot[0] / cell) : 0, j = cell ? Math.floor(spot[1] / cell) : 0;
      const variant = cell ? (((i * 2 + j * 3 + (roll < 0.5 ? 0 : 1)) % variants.length) + variants.length) % variants.length : Math.floor(roll * variants.length), geometry = variants[variant];
      if (!geometry) continue;
      const key = `${i},${j},${variant}`, group = groups.get(key) ?? { geometry, list: [] };
      group.list.push(spot);
      groups.set(key, group);
    }
    for (const { geometry, list } of groups.values()) fill(new InstancedMesh(geometry, options.grass ? grassMaterial : matteMaterial, list.length), list, options);
  }
  /** Pasto corto: una sola mata por cuadro, y cada ejemplar trae su propio color y altura. */
  function lawn(kinds: readonly { readonly color: Color; readonly height: number }[], spots: readonly Spot[]): void {
    const shapes = Array.from({ length: 4 }, () => tuft(1, 0.022, 11, new Color(1, 1, 1), 0.24)), cells = new Map<string, Spot[]>();
    for (const spot of spots) { const key = `${Math.floor(spot[0] / GRASS_CELL)},${Math.floor(spot[1] / GRASS_CELL)}`; cells.set(key, [...(cells.get(key) ?? []), spot]); }
    let n = 0;
    for (const list of cells.values()) {
      const mesh = new InstancedMesh(shapes[n++ % shapes.length], grassMaterial, list.length);
      fill(mesh, list, { grass: true, shadow: false, detail: true }, (index) => {
        const kind = kinds[Math.floor(rand(0, kinds.length))];
        if (!kind) return;
        dummy.scale.y *= kind.height;
        mesh.setColorAt(index, kind.color);
      });
      lawns.push(mesh);
    }
  }
  function pick(count: number, [x0, x1, z0, z1]: readonly [number, number, number, number], ok: (x: number, z: number) => boolean, k0: number, k1: number, gap = 0): Spot[] {
    const out: Spot[] = [];
    for (let i = 0; i < count * 40 && out.length < count; i++) {
      const x = rand(x0, x1), z = rand(z0, z1);
      if (ok(x, z) && (gap === 0 || out.every(([ox, oz]) => Math.hypot(x - ox, z - oz) > gap))) out.push([x, z, rand(k0, k1)]);
    }
    return out;
  }
  const clearOfPlaces = (x: number, z: number, margin: number): boolean =>
    Math.hypot(x - HOUSE.x, z - HOUSE.z) > 5.5 + margin && Math.hypot(x - STAND.x, z - STAND.z) > 3 + margin && nearestSite(x, z).shape > (margin < 0 ? 0 : 1.4) && siteShape(SITES[0] as Site, x, z) > 1.3 && Math.hypot(x - SHED.x, z - SHED.z) > 2.6 + margin && Math.hypot(x - COLD_ROOM.x, z - COLD_ROOM.z) > 3 + margin && Math.hypot(x - PLANT.x, z - PLANT.z) > 6.8 + margin && Math.hypot((x - CLEARING.x) / 1.5, z - CLEARING.z) > 4 + margin && Math.hypot(x - SILO.x, z - SILO.z) > 1.8 + margin && Math.hypot(x - TRUCK.x, z - TRUCK.z) > 2.6 + margin && !(x > 1 && x < 48 && pathDistance(x, z) < 1.3 + margin) && roadAt(x, z).d > 3.4 + margin && Math.hypot((x - YARD.x) / 1.4, z - YARD.z) > 3.4 + margin;
  const forTrees = (x: number, z: number): boolean => lakeShape(x, z) > 1.15 && clearOfPlaces(x, z, 1.6) && Math.hypot(x - 24, (z + 5) * 1.2) > 15 && Math.hypot(x - 10, z - 1) > 7;

  const offRow = (s: readonly (number | undefined)[]): boolean => !inTruckRow(s[0] ?? 0, s[1] ?? 0, 1);

  const pines = pick(190, [-54, 58, -60, 50], (x, z) => forTrees(x, z) && (z < -16 || z > 24 || x < -34 || x > 44) && fbm(x * 0.06, z * 0.06) > 0.4, 0.8, 1.25, 1.8);
  const leafy = [...pick(52, [-50, 52, -36, 44], (x, z) => forTrees(x, z), 0.75, 1.2, 4), [13.2, -17.8, 1.1], [30.6, -18.4, 1.2], [46.5, 8.5, 1.1], [12.6, 17.2, 1]].filter(offRow) as Spot[];
  scatter(Array.from({ length: 5 }, pine), pines, { cell: TREE_CELL });
  scatter([PAL.leafA, PAL.leafB, PAL.leafA, PAL.leafWarm].map(broadleaf), leafy, { cell: TREE_CELL });
  for (const [x, z, k] of pines) colliders.addCircle(x, z, 0.35 * k, 1.6 * k);
  for (const [x, z, k] of leafy) colliders.addCircle(x, z, 0.38 * k, 2.6 * k);

  // Los pinos lejanos no tienen tronco ni choque: donde se puede llegar a pie no se dibujan. Se quedan en el sorteo para no mover el resto del monte
  const onFoot = (x: number, z: number): boolean => roadAt(x, z).d < 36;
  const ray = new Raycaster(), down = new Vector3(0, -1, 0);
  const onFar = pick(1100, [-200, 200, -215, 150], (x, z) => (Math.abs(x - 2) > 56 || Math.abs(z + 4) > 56) && fbm(x * 0.03, z * 0.03) > 0.42, 0.8, 1.5)
    .flatMap(([x, z, k]): Spot[] => { ray.set(new Vector3(x, 200, z), down); const hit = ray.intersectObject(far)[0]; return hit && !coveredByFine(x, z) ? [[x, z, onFoot(x, z) ? 0 : k, hit.point.y - 0.2]] : []; });
  scatter([farPine(), farPine(), farPine()], onFar, { shadow: false, cell: 190 });

  const shoreRocks = pick(80, [-40, 34, -34, 22], (x, z) => { const d = lakeShape(x, z); return d > 0.93 && d < 1.07 && Math.hypot(x - 8, z - 1.5) > 4; }, 0.18, 0.75);
  const fieldRocks = pick(34, [-50, 50, -45, 40], (x, z) => lakeShape(x, z) > 1.15 && clearOfPlaces(x, z, 0.8), 0.15, 0.6).filter(offRow);
  scatter([rock(), rock(), rock()], [...shoreRocks, ...fieldRocks]);
  for (const [x, z, k] of [...shoreRocks, ...fieldRocks]) if (k > 0.35) colliders.addCircle(x, z, k * 1.05);
  scatter([bush(), bush(), bush()], pick(70, [-46, 48, -34, 40], (x, z) => lakeShape(x, z) > 1.14 && clearOfPlaces(x, z, 0.6) && fbm(x * 0.11 + 7, z * 0.11) > 0.52, 0.6, 1.3).filter(offRow));

  const meadow = (x: number, z: number): boolean => lakeShape(x, z) > 1.09 && clearOfPlaces(x, z, -0.1);
  lawn([{ color: PAL.grassA, height: 0.42 }, { color: PAL.grassDry, height: 0.36 }, { color: PAL.leafB, height: 0.5 }, { color: PAL.grassB, height: 0.3 }],
    pick(15000, [-40, 48, -34, 40], (x, z) => meadow(x, z) && fbm(x * 0.16, z * 0.16) > 0.33, 0.55, 1.25));
  scatter([flower(PAL.cream), flower(PAL.leafWarm), flower(PAL.canvasCloth)], pick(520, [-34, 44, -26, 34], (x, z) => meadow(x, z) && fbm(x * 0.2 + 20, z * 0.2) > 0.56, 0.8, 1.3), { grass: true, shadow: false, detail: true });
  scatter([tuft(1.5, 0.018, 12, PAL.leafA, 0.2), tuft(1.75, 0.018, 11, PAL.grassDry, 0.2)],
    pick(620, [-38, 18, -28, 18], (x, z) => { const d = lakeShape(x, z); return d > 0.93 && d < 1.03 && fbm(x * 0.2, z * 0.2) > 0.48 && Math.hypot(x - 7, z - 1.5) > 2.6; }, 0.6, 1.05), { grass: true, shadow: false });
  scatter([tuft(1.1, 0.02, 12, PAL.grassDry, 0.25)], pick(90, [25, 36, -10, -2], (x, z) => { const q = siteShape(SITES[0] as Site, x, z); return q > 0.45 && q < 1.05; }, 0.6, 1.1), { grass: true, shadow: false });

  return { update(camera) { for (const mesh of lawns) { const ball = mesh.boundingSphere; mesh.visible = ball === null || Math.hypot(ball.center.x - camera.x, ball.center.z - camera.z) - ball.radius < GRASS_FAR; } },
    setGrassDensity(share) { for (const { mesh, full } of grassMeshes) mesh.count = Math.round(full * share); },
    clearSite(siteId, cleared) {
      for (const item of onSites) if (item.siteId === siteId) { item.mesh.setMatrixAt(item.index, cleared ? GONE : item.matrix); item.mesh.instanceMatrix.needsUpdate = true; }
    } };
}
