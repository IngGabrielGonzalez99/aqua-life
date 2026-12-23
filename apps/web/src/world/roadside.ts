import { ConeGeometry, IcosahedronGeometry, InstancedMesh, MathUtils, Matrix4, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from "three";
import type { BufferGeometry, Color, Group, Mesh } from "three";
import { beam, box, cylinder, jitter, matteMaterial, merge, paint, rand, solid } from "../render/geometry.ts";
import { finish } from "../render/surface.ts";
import { PAL } from "../render/palette.ts";
import type { Colliders } from "./colliders.ts";
import { coveredByFine, Facets, GRAVEL, STONE } from "./east-terrain.ts";
import type { Nearby } from "./east-terrain.ts";
import { fbm, groundHeight } from "./heightfield.ts";
import { alongRoad, BRIDGE, cityDistance, RIVER, riverDistance, ROAD_HALF, ROAD_LENGTH, roadAt, spurAt } from "./route.ts";
import type { SignSpec } from "./signs.ts";

const V = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
const { smoothstep } = MathUtils;
const CHUNK = 74;

/** Coloca una pieza ya coloreada sin volver a calcular sus colores. */
export const put = (g: BufferGeometry, x: number, y: number, z: number, scale = 1, yaw = rand(0, 6.28)): BufferGeometry => g.clone().scale(scale, scale, scale).rotateY(yaw).translate(x, y, z);

export function pine(): BufferGeometry {
  const h = rand(6, 9.5), parts = [cylinder(0.08, 0.2, h * 0.3, 5, [0, h * 0.14, 0], PAL.trunk)];
  for (let i = 0; i < 5; i++) { const t = i / 5, r = h * (0.235 - 0.19 * t) * rand(0.9, 1.1); parts.push(paint(jitter(new ConeGeometry(r, h * 0.3, 7, 1, true), r * 0.1).rotateY(rand(0, 6)).translate(0, h * (0.27 + t * 0.66), 0), PAL.pine.clone().lerp(PAL.pineLit, t * 0.7 + rand(0, 0.2)), 0.12)); }
  return merge(parts);
}
export function broadleaf(color: Color): BufferGeometry {
  const h = rand(4.5, 6.8), parts = [cylinder(0.11, 0.26, h * 0.6, 6, [0, h * 0.3, 0], PAL.trunk)];
  for (let i = 0; i < 8; i++) { const a = i * 2.4, d = Math.sqrt(rand()) * h * 0.24, t = rand(0.6, 0.95), r = h * rand(0.13, 0.21); parts.push(paint(jitter(new IcosahedronGeometry(r, 0), r * 0.18).scale(1.15, 0.85, 1.15).translate(Math.cos(a) * d, h * t, Math.sin(a) * d), color.clone().lerp(PAL.leafB, t - 0.6), 0.13)); }
  return merge(parts);
}
export const bush = (): BufferGeometry => merge(Array.from({ length: 3 }, () => { const r = rand(0.35, 0.65); return paint(jitter(new IcosahedronGeometry(r, 0), r * 0.18).translate(rand(-0.5, 0.5), r * 0.55, rand(-0.5, 0.5)), PAL.leafA.clone().lerp(PAL.grassB, rand()), 0.14); }));
export const boulder = (): BufferGeometry => paint(jitter(new IcosahedronGeometry(1, 1), 0.17).scale(1.2, 0.75, 1), rand() < 0.5 ? PAL.rock : PAL.rockDark, 0.08);

export function grass(x: number, z: number, out: Facets): void {
  const y = groundHeight(x, z) - 0.04, tint = PAL.grassA.clone().lerp(rand() < 0.5 ? PAL.grassDry : PAL.grassB, rand());
  for (let i = 0; i < 6; i++) { const a = rand(0, 6.28), ox = x + rand(-0.3, 0.3), oz = z + rand(-0.3, 0.3), h = rand(0.25, 0.6), dx = Math.cos(a) * 0.035, dz = Math.sin(a) * 0.035; out.triangle([ox - dx, y, oz - dz], [ox + dx, y, oz + dz], [ox + rand(-0.12, 0.12), y + h, oz + rand(-0.12, 0.12)], tint.clone().multiplyScalar(rand(0.85, 1.15))); }
}

/** Cruce, mirador y milpa: lugares donde no debe crecer monte. */
const VIEWPOINT = alongRoad(306, 9.5), FIELD = { x0: 562, x1: 603, z0: -27, z1: -4 };
const inField = (x: number, z: number): boolean => x > FIELD.x0 && x < FIELD.x1 && z > FIELD.z0 && z < FIELD.z1;

function forest(root: Group, nearby: Nearby, colliders: Colliders): void {
  const pines = Array.from({ length: 4 }, pine), leafy = [PAL.leafA, PAL.leafB, PAL.leafA, PAL.leafWarm].map(broadleaf), bushes = [bush(), bush(), bush()], rocks = [boulder(), boulder()];
  const chunks = new Map<number, { parts: BufferGeometry[]; blades: Facets }>(), chunk = (x: number): { parts: BufferGeometry[]; blades: Facets } => { const id = Math.floor(x / CHUNK), c = chunks.get(id) ?? { parts: [], blades: new Facets() }; chunks.set(id, c); return c; };
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand(0, list.length))] as T, trunks: [number, number][] = [];
  for (let i = 0; i < 5200; i++) {
    const x = rand(62, 772), z = rand(-150, 58), road = roadAt(x, z), city = cityDistance(x, z);
    if ((road.d > 52 && city > 24) || city < 2 || road.d < 8.2 || (z > 36 && spurAt(x, z).d < 7) || inField(x, z) || riverDistance(x, z) < 11 || Math.hypot(x - VIEWPOINT.x, z - VIEWPOINT.z) < 9) continue;
    // El valle se abre hacia la izquierda del camino en el mirador: ahí el monte es bajo
    const y = groundHeight(x, z), open = road.s > 262 && road.s < 345 && road.side > 0, wooded = fbm(x * 0.05, z * 0.05), roll = rand();
    if (y > RIVER.level + 0.6 && roll < 0.5 && !open) {
      if (wooded < 0.4 || trunks.some(([a, b]) => Math.hypot(a - x, b - z) < 2.6)) continue;
      const highland = smoothstep(y, 9, 17), scale = rand(0.8, 1.2);
      chunk(x).parts.push(put(rand() < highland ? pick(pines) : pick(leafy), x, y - 0.1, z, scale));
      colliders.addCircle(x, z, 0.36 * scale, 1.8 * scale);
      trunks.push([x, z]);
    } else if (roll < 0.75 && wooded > 0.33) chunk(x).parts.push(put(pick(bushes), x, y - 0.05, z, rand(0.7, 1.4)));
    else if (roll > 0.955) { const k = rand(0.3, 1.1); chunk(x).parts.push(put(pick(rocks), x, y - 0.1, z, k)); if (k > 0.4) colliders.addCircle(x, z, k * 1.05); }
  }
  for (let i = 0; i < 9500; i++) { const s = rand(24, ROAD_LENGTH - 60), side = rand() < 0.5 ? 1 : -1, p = alongRoad(s, side * (4.6 + rand() ** 1.7 * 26)); if (riverDistance(p.x, p.z) > 9 && !inField(p.x, p.z) && roadAt(p.x, p.z).d > 4.4 && p.x > 60 && (p.z < 36 || spurAt(p.x, p.z).d > 3.6)) grass(p.x, p.z, chunk(p.x).blades); }
  for (const [id, { parts, blades }] of chunks) {
    const x = (id + 0.5) * CHUNK;
    if (parts.length > 0) { const mesh = solid(parts); root.add(mesh); mesh.geometry.computeBoundingSphere(); nearby.add(mesh, x, mesh.geometry.boundingSphere?.center.z ?? -40, 330); }
    if (!blades.empty) { const g = blades.build(), n = g.getAttribute("normal"); for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); const tufts = solid([g], grassMaterial); tufts.castShadow = false; root.add(tufts); tufts.geometry.computeBoundingSphere(); nearby.add(tufts, x, tufts.geometry.boundingSphere?.center.z ?? -40, 120); }
  }
  // Bosque lejano en grupos, para que cada uno se descarte entero
  const farKinds = pines.slice(0, 2).map(() => merge([0, 1, 2].map((i) => { const t = i / 3, r = 7 * (0.23 - 0.15 * t); return paint(jitter(new ConeGeometry(r, 3, 6, 1, true), r * 0.1).translate(0, 7 * (0.28 + t * 0.62), 0), PAL.pine.clone().lerp(PAL.pineLit, t * 0.6), 0.1); }))), dummy = new Object3D();
  for (let c = 0; c < 4; c++) {
    const from = 200 + c * 165, spots: [number, number][] = [];
    for (let i = 0; i < 4000 && spots.length < 330; i++) { const x = rand(from, from + 165), z = rand(-250, 170); if (x > 280 && !coveredByFine(x, z) && roadAt(x, z).d > 50 && cityDistance(x, z) > 24 && riverDistance(x, z) > 14 && fbm(x * 0.03, z * 0.03) > 0.42) spots.push([x, z]); }
    farKinds.forEach((g, k) => {
      const mine = spots.filter((_, i) => i % 2 === k), mesh = new InstancedMesh(g, matteMaterial, mine.length);
      mine.forEach(([x, z], i) => { dummy.position.set(x, groundHeight(x, z) - 0.9, z); dummy.rotation.y = rand(0, 6); dummy.scale.setScalar(rand(0.8, 1.6)); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); });
      mesh.computeBoundingSphere();
      root.add(mesh);
      nearby.add(mesh, from + 82, -40, 420);
    });
  }
}
export const grassMaterial = finish(new MeshStandardMaterial({ vertexColors: true, side: 2 }), "grass", (shader) => { shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;"); });

/** Postes de luz con sus cables, uno cada cuarenta metros. */
function powerLine(): BufferGeometry[] {
  const parts: BufferGeometry[] = [], tops: Vector3[][] = [];
  for (let s = 30; s < ROAD_LENGTH - 20; s += 39) {
    const p = alongRoad(s, -7.2);
    if (riverDistance(p.x, p.z) < 9) continue;
    const y = groundHeight(p.x, p.z), c = Math.cos(p.yaw), n = -Math.sin(p.yaw);
    parts.push(cylinder(0.1, 0.15, 7.6, 7, [p.x, y + 3.6, p.z], PAL.trunk.clone().lerp(PAL.rock, 0.25)));
    const arm = (h: number, half: number): Vector3[] => { parts.push(beam(V(p.x - c * half, y + h, p.z - n * half), V(p.x + c * half, y + h, p.z + n * half), 0.055, 0.055, PAL.wood, 4)); return [-1, 0, 1].map((k) => V(p.x + c * half * 0.92 * k, y + h + 0.16, p.z + n * half * 0.92 * k)); };
    const ends = arm(6.9, 1);
    for (const e of ends) parts.push(cylinder(0.035, 0.05, 0.16, 6, [e.x, e.y - 0.06, e.z], PAL.teal));
    tops.push(ends);
  }
  tops.forEach((ends, i) => {
    const next = tops[i + 1];
    if (!next) return;
    ends.forEach((a, k) => {
      const b = next[k];
      if (!b) return;
      const sag = a.distanceTo(b) * 0.028;
      let last = a;
      for (let t = 1; t <= 6; t++) { const q = t / 6, at = a.clone().lerp(b, q).setY(MathUtils.lerp(a.y, b.y, q) - sag * 4 * q * (1 - q)); parts.push(beam(last, at, 0.014, 0.014, PAL.rockDark, 3)); last = at; }
    });
  });
  return parts;
}

/** Puente de piedra con barandal. La calzada pasa por encima; aquí van estribos, arco y muretes. */
function bridge(colliders: Colliders): BufferGeometry[] {
  const parts: BufferGeometry[] = [], { x, z, halfLength: half, y } = BRIDGE, wide = ROAD_HALF + 0.75;
  parts.push(box([half * 2 + 1, 0.5, wide * 2], [x, y - 0.27, z], STONE));
  // Tímpanos sobre un arco rebajado, por los dos lados
  for (const side of [-1, 1]) for (let i = 0; i < 22; i++) {
    const t = (i + 0.5) / 22, px = x - half + t * half * 2, arch = y - 0.7 - 3.5 * Math.max(0, 1 - Math.sqrt(Math.max(0, 1 - ((t - 0.5) / 0.44) ** 2))) - (Math.abs(t - 0.5) > 0.44 ? 5 : 0), low = Math.max(RIVER.bed - 1, arch - 0.2), top = y - 0.45;
    parts.push(box([half * 2 / 22 + 0.02, Math.max(0.35, top - low), 0.5], [px, (top + low) / 2, z + side * (wide - 0.25)], STONE.clone().multiplyScalar(rand(0.82, 1.08))));
  }
  parts.push(box([half * 0.95 * 2, 0.4, wide * 2 - 0.4], [x, y - 0.62, z], PAL.rockDark));
  for (const end of [-1, 1]) parts.push(box([2.4, 7, wide * 2 - 0.3], [x + end * (half - 0.9), y - 4, z], STONE.clone().multiplyScalar(0.85)));
  for (const side of [-1, 1]) {
    for (let i = 0; i < 12; i++) parts.push(box([half * 2 / 12 - 0.03, 0.62, 0.34], [x - half + (i + 0.5) * (half * 2 / 12), y + 0.3, z + side * (wide - 0.18)], STONE.clone().multiplyScalar(rand(0.9, 1.12))));
    parts.push(box([half * 2 + 0.4, 0.12, 0.46], [x, y + 0.67, z + side * (wide - 0.18)], GRAVEL));
    for (const end of [-1, 0, 1]) parts.push(box([0.6, 1.15, 0.6], [x + end * half, y + 0.5, z + side * (wide - 0.18)], STONE), box([0.72, 0.12, 0.72], [x + end * half, y + 1.12, z + side * (wide - 0.18)], GRAVEL));
    colliders.addBlock({ x, z: z + side * (wide - 0.18), yaw: 0, halfX: half + 0.3, halfZ: 0.24 });
  }
  colliders.addPlatform({ x, z, yaw: 0, halfX: half + 0.4, halfZ: wide - 0.3, top: y });
  return parts;
}

function guardRail(from: number, to: number, side: number, colliders: Colliders): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  for (let s = from; s < to; s += 3) {
    const a = alongRoad(s, side * 4.75), b = alongRoad(s + 3, side * 4.75), ya = groundHeight(a.x, a.z), yb = groundHeight(b.x, b.z);
    parts.push(box([0.12, 0.85, 0.12], [a.x, ya + 0.3, a.z], PAL.trunk, [0, a.yaw, 0]));
    for (const h of [0.5, 0.63]) parts.push(beam(V(a.x, ya + h, a.z), V(b.x, yb + h, b.z), 0.05, 0.05, PAL.cream.clone().lerp(PAL.metal, 0.45), 5));
    colliders.addBlock({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, yaw: Math.atan2(a.z - b.z, b.x - a.x), halfX: Math.hypot(b.x - a.x, b.z - a.z) / 2 + 0.05, halfZ: 0.1 });
  }
  return parts;
}

function cornField(): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  const plant = (): BufferGeometry => { const f = new Facets(), h = rand(1.5, 2.1); for (let i = 0; i < 7; i++) { const a = i * 2.3 + rand(0, 0.5), y = h * (0.2 + i * 0.1), r = rand(0.4, 0.6), dx = Math.cos(a), dz = Math.sin(a), c = PAL.leafA.clone().lerp(PAL.grassDry, rand(0, 0.45)); f.triangle([-dz * 0.04, y, dx * 0.04], [dz * 0.04, y, -dx * 0.04], [dx * r * 0.6, y + 0.34, dz * r * 0.6], c); f.triangle([-dz * 0.035 + dx * r * 0.5, y + 0.3, dx * 0.035 + dz * r * 0.5], [dz * 0.035 + dx * r * 0.5, y + 0.3, -dx * 0.035 + dz * r * 0.5], [dx * r, y + 0.08, dz * r], c); } return merge([f.build(), cylinder(0.012, 0.024, h, 3, [0, h / 2, 0], PAL.grassB), cylinder(0.004, 0.03, 0.26, 3, [0, h + 0.08, 0], PAL.straw)]); };
  const kinds = [plant(), plant(), plant()];
  for (let x = FIELD.x0 + 1; x < FIELD.x1; x += 1.45) for (let z = FIELD.z0 + 1; z < FIELD.z1; z += 0.95) { const px = x + rand(-0.12, 0.12), pz = z + rand(-0.2, 0.2); if (roadAt(px, pz).d < 7 || rand() < 0.05) continue; parts.push(put(kinds[Math.floor(rand(0, 3))] as BufferGeometry, px, groundHeight(px, pz) - 0.05, pz, rand(0.85, 1.1))); }
  return parts;
}

/** Altar de camino: nicho encalado con techo de teja, cruz y flores. */
function shrine(x: number, z: number, yaw: number): Mesh {
  const p: BufferGeometry[] = [box([1.5, 0.3, 1.4], [0, 0.1, 0], PAL.rock), box([1.1, 1.3, 0.2], [0, 0.9, -0.4], PAL.cream), box([0.16, 1.3, 0.8], [-0.48, 0.9, -0.05], PAL.cream), box([0.16, 1.3, 0.8], [0.48, 0.9, -0.05], PAL.cream), box([0.8, 0.5, 0.7], [0, 0.5, -0.05], PAL.teal), box([0.92, 0.1, 1.05], [-0.36, 1.68, -0.02], PAL.roof, [0, 0, 0.62]), box([0.92, 0.1, 1.05], [0.36, 1.68, -0.02], PAL.roof, [0, 0, -0.62]), box([0.07, 0.62, 0.07], [0, 2.2, 0.1], PAL.wood), box([0.36, 0.07, 0.07], [0, 2.3, 0.1], PAL.wood), box([0.1, 0.3, 0.1], [0, 0.95, -0.05], PAL.canvasCloth), box([0.09, 0.09, 0.09], [0, 1.15, -0.05], PAL.skin)];
  for (let i = 0; i < 12; i++) p.push(paint(jitter(new IcosahedronGeometry(0.075, 0), 0.02).translate(rand(-0.6, 0.6), rand(0.3, 0.42), rand(0.35, 0.6)), [PAL.red, PAL.straw, PAL.canvasCloth, PAL.cream][i % 4] as Color, 0.1));
  const mesh = solid(p);
  mesh.position.set(x, groundHeight(x, z) - 0.03, z);
  mesh.rotation.y = yaw;
  return mesh;
}

function bench(x: number, z: number, yaw: number): Mesh {
  const mesh = solid([box([1.7, 0.08, 0.42], [0, 0.46, 0], PAL.woodPale), box([1.7, 0.36, 0.06], [0, 0.78, -0.2], PAL.woodPale, [-0.12, 0, 0]), ...[-0.65, 0.65].map((k) => box([0.12, 0.46, 0.4], [k, 0.22, 0], PAL.rock))]);
  mesh.position.set(x, groundHeight(x, z), z);
  mesh.rotation.y = yaw;
  return mesh;
}

export const signMatrix = (x: number, y: number, z: number, yaw: number): Matrix4 => new Matrix4().compose(V(x, y, z), new Quaternion().setFromAxisAngle(V(0, 1, 0), yaw), V(1, 1, 1));

/** Todo lo que acompaña al viaje entre el valle y la ciudad. Devuelve los letreros para pintarlos juntos. */
export function createRoadside(root: Group, nearby: Nearby, colliders: Colliders): SignSpec[] {
  forest(root, nearby, colliders);
  const add = (mesh: Mesh, reach = 260): void => { mesh.geometry.computeBoundingSphere(); const at = mesh.geometry.boundingSphere; root.add(mesh); nearby.add(mesh, mesh.position.x + (at?.center.x ?? 0), mesh.position.z + (at?.center.z ?? 0), (at?.radius ?? 0) + reach); };
  add(solid(powerLine()), 60);
  add(solid(bridge(colliders)));
  add(solid([...guardRail(238, 294, 1, colliders), ...guardRail(318, 356, 1, colliders)]), 170);
  add(solid(cornField()), 170);
  const niche = alongRoad(332, -7.6), view = VIEWPOINT, look = Math.atan2(-Math.cos(view.yaw) * -1, Math.sin(view.yaw) * -1);
  add(shrine(niche.x, niche.z, niche.yaw + Math.PI / 2), 140);
  colliders.addCircle(niche.x, niche.z, 0.85);
  for (const k of [-2.6, 2.6]) { const p = alongRoad(306 + k, 11.5); add(bench(p.x, p.z, look), 120); colliders.addBlock({ x: p.x, z: p.z, yaw: look, halfX: 0.85, halfZ: 0.25 }); }

  const signs: SignSpec[] = [], posts: BufferGeometry[] = [];
  const post = (s: number, side: number, facing: 1 | -1, spec: Omit<SignSpec, "at">): void => {
    const p = alongRoad(s, side * 5.4), y = groundHeight(p.x, p.z), yaw = p.yaw + (facing === 1 ? Math.PI : 0), nx = Math.sin(yaw) * 0.05, nz = Math.cos(yaw) * 0.05, c = Math.cos(yaw), n = -Math.sin(yaw);
    for (const k of [-1, 1]) posts.push(cylinder(0.05, 0.05, 2.6, 6, [p.x + c * k * spec.width * 0.32 - nx, y + 1.2, p.z + n * k * spec.width * 0.32 - nz], PAL.metal));
    posts.push(box([spec.width + 0.08, spec.height + 0.08, 0.05], [0, 0, 0], PAL.metal).rotateY(yaw).translate(p.x, y + 2.05, p.z));
    signs.push({ ...spec, at: signMatrix(p.x + nx, y + 2.05, p.z + nz, yaw) });
    colliders.addCircle(p.x, p.z, 0.3);
  };
  const green = { background: "#2f5d4c", ink: "#f4ecd4", border: "#f4ecd4" }, warm = { background: "#d9a53a", ink: "#2f281e", border: "#2f281e" };
  post(296, -1, 1, { text: "La Sierra", small: "a la derecha, camino de tierra", width: 2.6, height: 1, ...green });
  post(340, 1, -1, { text: "La Sierra", small: "a la izquierda, camino de tierra", width: 2.6, height: 1, ...green });
  post(44, -1, 1, { text: "San Jacinto", small: "9 km", width: 2.4, height: 1, ...green });
  post(286, -1, 1, { text: "Mirador", small: "del Valle", width: 1.9, height: 0.85, ...green });
  post(330, 1, -1, { text: "Mirador", small: "del Valle", width: 1.9, height: 0.85, ...green });
  post(384, -1, 1, { text: "Curva", small: "Baje la velocidad", width: 1.7, height: 0.9, ...warm });
  post(200, 1, -1, { text: "Curva", small: "Baje la velocidad", width: 1.7, height: 0.9, ...warm });
  post(545, -1, 1, { text: "Río Hondo", small: "Puente angosto", width: 1.9, height: 0.85, ...green });
  post(628, 1, -1, { text: "El Valle", small: "y lago, 9 km", width: 2.2, height: 0.95, ...green });
  add(solid(posts), 170);
  return signs;
}
