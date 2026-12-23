import { Color, Group, MathUtils, Mesh, Vector3 } from "three";
import type { BufferGeometry, MeshStandardMaterial, Object3D } from "three";
import { beam, box, cylinder, jitter, merge, paint, rand, solid } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";
import type { Sky } from "../render/sky.ts";
import { fromLocal } from "./buildings.ts";
import { counter, CityBuilder, hex, IRON, slab } from "./city-kit.ts";
import { busStopParts } from "./city.ts";
import type { Colliders } from "./colliders.ts";
import { Facets, GRAVEL, groundMaterial, Nearby, RiverWater } from "./east-terrain.ts";
import { fbm, groundHeight } from "./heightfield.ts";
import type { Site } from "./heightfield.ts";
import type { Lamps } from "./lamps.ts";
import { PondWater } from "./pond-water.ts";
import { boulder, broadleaf, bush, grass, grassMaterial, pine, put, signMatrix } from "./roadside.ts";
import { alongSpur, roadAt, SPUR_HALF, SPUR_LENGTH, spurAt } from "./route.ts";
import { BASIN, basinShape, CABIN, CANALS, FONDA, LAGOON, lagoonShape, PIER, RETAINING, SIERRA_COLD, SIERRA_SHED, SIERRA_STOP, SIERRA_YARD, sierraEdge, SMOKEHOUSE, STREAM, STREAM_HALF, streamAt, TERRACE_WALLS } from "./sierra-layout.ts";
import { alder, cabinModel, pierModel } from "./sierra-models.ts";
import { signBoard } from "./signs.ts";
import type { SignSpec } from "./signs.ts";
import { DETAIL_LAYER } from "./vegetation.ts";

const { smoothstep } = MathUtils;
const V = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
const GREEN = { background: "#2f5d4c", ink: "#f4ecd4", border: "#f4ecd4" } as const;
const MOSS = PAL.pineLit.clone().lerp(PAL.grassB, 0.5);
/** Laguna vista como un estanque más: el agua se dibuja igual y siempre está limpia. Es honda: las sombras de los pinos casi no llegan al fondo y no se confunden con un pez. */
const LAGOON_SITE: Site = { id: "lagoon", x: LAGOON.x, z: LAGOON.z, rx: LAGOON.rx, rz: LAGOON.rz, rim: LAGOON.level };

function shade(x: number, y: number, z: number, normalY: number, c: Color): Color {
  const spur = spurAt(x, z).d, yard = Math.hypot((x - SIERRA_YARD.x) / 1.25, z - SIERRA_YARD.z), pool = lagoonShape(x, z), stream = streamAt(x, z), rough = fbm(x * 0.8, z * 0.8) - 0.5;
  c.copy(PAL.grassB).lerp(MOSS, smoothstep(fbm(x * 0.08, z * 0.08), 0.35, 0.65)).lerp(PAL.grassDry, smoothstep(fbm(x * 0.05 + 40, z * 0.05), 0.5, 0.75) * 0.65);
  c.lerp(PAL.pine, smoothstep(basinShape(x, z), 0.95, 1.2) * smoothstep(spur, 8, 24) * 0.5);
  c.lerp(PAL.rock, smoothstep(0.88 - normalY, 0, 0.12) * 0.9);
  c.lerp(GRAVEL, 0.88 * (1 - smoothstep(spur + rough * 1.3, SPUR_HALF - 0.5, SPUR_HALF + 1.5)));
  c.lerp(PAL.soil, 0.68 * (1 - smoothstep(yard + rough * 3, 7.5, 11.5)));
  // Pasillos pisados junto a cada canal y la vereda de la rampa
  for (const k of CANALS) c.lerp(PAL.soil, 0.55 * (1 - smoothstep(Math.max(Math.abs(x - k.x) - k.halfX - 1, Math.abs(z - k.z) - k.halfZ - 0.9) + rough, 0, 1)));
  if (z > 305 && z < 354) c.lerp(PAL.soil, 0.6 * (1 - smoothstep(Math.abs(x - 322.5 - Math.sin(z * 0.2)) + rough, 0.9, 1.9)));
  c.lerp(PAL.sand, 0.7 * (1 - smoothstep(pool, 1.08, 1.2)));
  if (y < LAGOON.level && pool < 1.2) c.lerp(PAL.rockDark, 0.55);
  c.lerp(PAL.rockDark, 0.75 * (1 - smoothstep(stream.d, STREAM_HALF - 0.1, STREAM_HALF + 0.9)));
  return c.multiplyScalar(rand(0.93, 1.07));
}

function sheet(x0: number, z0: number, cols: number, rows: number, step: number, use: (x: number, z: number) => boolean, sink: (x: number, z: number) => number, chunk: number): BufferGeometry[] {
  const w = cols + 1, points: ([number, number, number] | null)[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { const x = x0 + (i + rand(-0.27, 0.27)) * step, z = z0 + (j + rand(-0.27, 0.27)) * step; points.push(use(x, z) ? [x, groundHeight(x, z) - sink(x, z), z] : null); }
  const chunks = new Map<number, Facets>(), a = V(0, 0, 0), b = V(0, 0, 0), n = V(0, 0, 0), color = new Color();
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const q = [points[j * w + i], points[j * w + i + 1], points[(j + 1) * w + i + 1], points[(j + 1) * w + i]];
    for (const [u, v, k] of (i + j) % 2 ? [[0, 3, 1], [1, 3, 2]] as const : [[0, 3, 2], [0, 2, 1]] as const) {
      const A = q[u], B = q[v], C = q[k];
      if (!A || !B || !C) continue;
      const id = Math.floor(j / chunk) * 100 + Math.floor(i / chunk), facets = chunks.get(id) ?? new Facets();
      chunks.set(id, facets);
      n.crossVectors(a.set(B[0] - A[0], B[1] - A[1], B[2] - A[2]), b.set(C[0] - A[0], C[1] - A[1], C[2] - A[2])).normalize();
      facets.triangle(A, B, C, shade((A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3, (A[2] + B[2] + C[2]) / 3, n.y, color));
    }
  }
  return [...chunks.values()].map((f) => f.build());
}

/** Muro de piedra seca que sostiene una terraza. */
function retaining(z: number, low: number, high: number): BufferGeometry[] {
  const p: BufferGeometry[] = [], { x0, x1 } = TERRACE_WALLS, tall = high - low + 0.12, rows = Math.max(3, Math.round(tall / 0.3));
  for (let r = 0; r < rows; r++) for (let x = x0 + (r % 2) * 0.3; x < x1; ) {
    const w = rand(0.42, 0.85), h = tall / rows;
    p.push(paint(jitter(box([w - 0.03, h - 0.02, 0.52], [0, 0, 0], PAL.rock), 0.03).translate(x + w / 2, low + (r + 0.5) * h - 0.04, z + 0.26 + r * 0.07), (rand() < 0.6 ? PAL.rock : PAL.rockDark).clone().lerp(MOSS, rand(0, 0.28)), 0.08));
    x += w;
  }
  return p;
}

/** Plantas, piedras y árboles de la hondonada y del camino que sube. */
function woods(root: Group, nearby: Nearby, colliders: Colliders): void {
  const pines = Array.from({ length: 4 }, pine), alders = Array.from({ length: 3 }, () => merge(alder())), leafy = [broadleaf(PAL.leafA), broadleaf(PAL.leafWarm)], bushes = [bush(), bush()], rocks = [boulder(), boulder(), boulder()];
  const chunks = new Map<string, { parts: BufferGeometry[]; blades: Facets }>(), chunk = (x: number, z: number): { parts: BufferGeometry[]; blades: Facets } => { const id = `${String(Math.floor(x / 60))},${String(Math.floor(z / 56))}`, c = chunks.get(id) ?? { parts: [], blades: new Facets() }; chunks.set(id, c); return c; };
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand(0, list.length))] as T, trunks: [number, number][] = [];
  const places = [[CABIN, 6.5], [SIERRA_SHED, 5], [SIERRA_COLD, 4.5], [SMOKEHOUSE, 5.2], [FONDA, 10.5], [SIERRA_STOP, 3.5], [SIERRA_YARD, 14.5]] as const;
  const clear = (x: number, z: number, margin: number): boolean => spurAt(x, z).d > SPUR_HALF + 1.4 + margin && lagoonShape(x, z) > 1.12 + margin * 0.04 && streamAt(x, z).d > STREAM_HALF + 0.5 + margin * 0.6
    && places.every(([p, r]) => Math.hypot(x - p.x, z - p.z) > r + margin * 0.4) && !(x > 318 && x < 353.5 && z > 312 && z < 355) && Math.hypot(x - PIER.x, z - PIER.z) > 3;
  for (let i = 0; i < 5200; i++) {
    const x = rand(248, 388), z = rand(58, 384), edge = sierraEdge(x, z), roll = rand();
    if (edge > -5 || !clear(x, z, 1.5) || roadAt(x, z).d < 14) continue;
    const y = groundHeight(x, z), wooded = fbm(x * 0.05, z * 0.05), bowl = basinShape(x, z), inside = bowl < 0.93 ? 0.13 : 1;
    if (roll < 0.62 * inside) {
      if (wooded < 0.33 || trunks.some(([a, b]) => Math.hypot(a - x, b - z) < 2.9)) continue;
      const scale = rand(0.85, 1.45);
      chunk(x, z).parts.push(put(rand() < 0.86 ? pick(pines) : pick(leafy), x, y - 0.12, z, scale));
      colliders.addCircle(x, z, 0.36 * scale, 1.8 * scale);
      trunks.push([x, z]);
    } else if (roll < 0.8 && wooded > 0.4) chunk(x, z).parts.push(put(pick(bushes), x, y - 0.05, z, rand(0.6, 1.2)));
    else if (roll > 0.93 && Math.abs(groundHeight(x + 1.2, z) - y) + Math.abs(groundHeight(x, z + 1.2) - y) < 1.1) { const k = rand(0.3, 1.3); chunk(x, z).parts.push(put(pick(rocks), x, y - 0.12 * k, z, k)); if (k > 0.4) colliders.addCircle(x, z, k * 1.05); }
  }
  // Ailes y piedras de río a lo largo del arroyo
  for (let i = 0; i < 90; i++) {
    const at = STREAM[Math.floor(rand(3, STREAM.length))], side = rand() < 0.35 ? -1 : 1;
    if (!at) continue;
    const x = at[0] + side * rand(1.4, side > 0 ? 6 : 2.2), z = at[1] + rand(-4, 4);
    if (lagoonShape(x, z) < 1.14 || streamAt(x, z).d < 1.2) continue;
    if (side > 0 && streamAt(x, z).d > 2.6 && !trunks.some(([a, b]) => Math.hypot(a - x, b - z) < 3.4)) { const k = rand(0.8, 1.15); chunk(x, z).parts.push(put(pick(alders), x, groundHeight(x, z) - 0.1, z, k)); colliders.addCircle(x, z, 0.3, 1.6); trunks.push([x, z]); }
    else chunk(x, z).parts.push(put(pick(rocks), x, groundHeight(x, z) - 0.05, z, rand(0.18, 0.5)));
  }
  for (let i = 0; i < 46; i++) { const a = rand(0, 6.28), k = rand(0.2, 0.75), x = LAGOON.x + Math.cos(a) * LAGOON.rx * 1.08, z = LAGOON.z + Math.sin(a) * LAGOON.rz * 1.08; if (Math.hypot(x - PIER.x, z - PIER.z) > 3 && streamAt(x, z).d > 2) { chunk(x, z).parts.push(put(pick(rocks), x, LAGOON.level - 0.05, z, k)); if (k > 0.4) colliders.addCircle(x, z, k); } }
  // Paredón de la cascada
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) { const k = rand(0.9, 1.9), x = 357.3 + s * (1.7 + k * 0.8 + rand(0, 2.6)), z = 362.4 + rand(0, 3); chunk(x, z).parts.push(put(pick(rocks), x, groundHeight(x, z - 1.4) + rand(0.1, 2), z, k)); colliders.addCircle(x, z, k); }
  for (let i = 0; i < 9000; i++) { const x = rand(272, 372), z = rand(262, 362); if (basinShape(x, z) < 1 && clear(x, z, -0.6)) grass(x, z, chunk(x, z).blades); }
  for (let i = 0; i < 3600; i++) { const s = rand(14, SPUR_LENGTH - 20), p = alongSpur(s, (rand() < 0.5 ? 1 : -1) * (3.8 + rand() ** 1.7 * 16)); if (spurAt(p.x, p.z).d > 3.4 && p.z > 52) grass(p.x, p.z, chunk(p.x, p.z).blades); }
  for (const { parts, blades } of chunks.values()) {
    const add = (mesh: Mesh, reach: number): void => { root.add(mesh); mesh.geometry.computeBoundingSphere(); const s = mesh.geometry.boundingSphere; if (s) nearby.add(mesh, s.center.x, s.center.z, s.radius + reach); };
    if (parts.length > 0) add(solid(parts), 210);
    if (!blades.empty) { const g = blades.build(), n = g.getAttribute("normal"); for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); const tufts = solid([g], grassMaterial); tufts.castShadow = false; add(tufts, 60); }
  }
}

/** Fonda El Encinal: comedor abierto al patio con vista a la laguna. */
function fonda(c: CityBuilder): void {
  c.house({ ...FONDA, w: 9.4, depth: 8.4, paint: "terracotta", roof: "tile", shop: { sign: "Fonda El Encinal", small: "TRUCHA AL GUSTO" } });
  const p: BufferGeometry[] = [...counter(3.4, -1.95, hex("#5b3b28"))];
  // Fogón con comal, ollas de barro y trastes colgados
  for (let i = 0; i < 17; i++) for (let k = 0; k < 3; k++) p.push(slab([0.46, 0.46, 0.03], [-3.75 + i * 0.47, 1.1 + k * 0.47, -3.37], (i + k) % 2 ? PAL.cream : hex("#3f6a68"), 0.05));
  p.push(slab([5, 0.8, 0.5], [0, 0.4, -3.1], hex("#a35a40")), slab([5.1, 0.06, 0.56], [0, 0.83, -3.1], PAL.rock), cylinder(0.3, 0.3, 0.03, 14, [-1.5, 0.9, -3.1], IRON));
  for (const [x, r] of [[-0.6, 0.2], [0, 0.16], [0.7, 0.22]] as const) p.push(cylinder(r, r * 0.72, r * 1.3, 12, [x, 0.86 + r * 0.65, -3.1], hex("#8c4a2f")), cylinder(r * 0.4, r * 1.05, 0.05, 12, [x, 0.88 + r * 1.35, -3.1], hex("#6d3524")));
  for (let i = 0; i < 6; i++) p.push(cylinder(0.1 + (i % 3) * 0.03, 0.1 + (i % 3) * 0.03, 0.03, 12, [1.4 + i * 0.32, 1.9, -3.32], i % 2 ? hex("#b06a3a") : PAL.teal, [Math.PI / 2, 0, 0]));
  // Mesas de tablón con bancas y mantel
  for (const [x, z, tone] of [[-2.8, 1.8, PAL.red], [2.8, 1.8, PAL.teal]] as const) {
    p.push(box([1.7, 0.06, 0.8], [x, 0.74, z], PAL.woodPale), slab([0.9, 0.02, 0.84], [x, 0.78, z], tone), slab([0.92, 0.16, 0.02], [x, 0.7, z + 0.42], tone));
    for (const k of [-0.7, 0.7]) p.push(box([0.08, 0.72, 0.62], [x + k, 0.36, z], PAL.wood));
    for (const s of [-1, 1]) p.push(box([1.6, 0.05, 0.28], [x, 0.45, z + s * 0.72], PAL.woodPale), ...[-0.6, 0.6].map((k) => box([0.06, 0.43, 0.24], [x + k, 0.21, z + s * 0.72], PAL.wood)));
    p.push(cylinder(0.05, 0.04, 0.2, 8, [x + 0.3, 0.89, z], PAL.leafA), cylinder(0.13, 0.1, 0.03, 12, [x - 0.25, 0.8, z + 0.1], PAL.cream));
    c.block(FONDA, x, z, 0.9, 0.9);
  }
  c.block(FONDA, 0, -1.95, 1.8, 0.35);
  c.add(FONDA, p);
}

/** La sierra: el camino que sube, la hondonada con sus terrazas, el arroyo, la laguna y las construcciones. */
export class SierraWorld {
  readonly #root = new Group();
  readonly #nearby = new Nearby();
  readonly #stream: RiverWater;
  readonly lagoon: PondWater;

  constructor(scene: Object3D, colliders: Colliders, lamps: Lamps, glow: MeshStandardMaterial) {
    const root = this.#root, nearby = this.#nearby, y = BASIN.y;
    const add = (mesh: Mesh, reach: number): void => { root.add(mesh); mesh.geometry.computeBoundingSphere(); const s = mesh.geometry.boundingSphere; if (s) nearby.add(mesh, mesh.position.x + s.center.x, mesh.position.z + s.center.z, s.radius + reach); };
    const ground = (g: BufferGeometry): void => { const mesh = new Mesh(g, groundMaterial); mesh.receiveShadow = true; add(mesh, 260); };
    // El camino con malla gruesa y la hondonada con malla fina: comparten una franja donde la gruesa queda debajo
    sheet(236, 54, 45, 57, 3.6, (x, z) => (sierraEdge(x, z) < 0 || roadAt(x, z).d < 56) && z < 258, (_x, z) => (z > 248 ? 0.25 : z < 60 ? 0.12 : 0), 20).forEach(ground);
    sheet(246, 249, 96, 98, 1.45, (x, z) => basinShape(x, z) < 1.46 || spurAt(x, z).d < 40, () => 0, 33).forEach(ground);
    woods(root, nearby, colliders);

    const walls = RETAINING.flatMap((r) => retaining(r.z, r.low, r.high)), stream: BufferGeometry[] = [];
    add(solid(walls), 200);
    for (const r of RETAINING) colliders.addBlock({ x: (TERRACE_WALLS.x0 + TERRACE_WALLS.x1) / 2, z: r.z + 0.35, yaw: 0, halfX: (TERRACE_WALLS.x1 - TERRACE_WALLS.x0) / 2, halfZ: 0.4 });
    this.#stream = new RiverWater(STREAM.flatMap((a, i) => {
      const b = STREAM[i + 1], steps = b ? 5 : 1;
      return Array.from({ length: steps }, (_, k) => { const t = k / steps, z = b ? MathUtils.lerp(a[1], b[1], t) : a[1], fall = b ? (a[2] - b[2]) / Math.max(0.5, a[1] - b[1]) : 0; return { x: b ? MathUtils.lerp(a[0], b[0], t) : a[0], y: b ? MathUtils.lerp(a[2], b[2], t) : a[2], z, half: STREAM_HALF + 0.35, foam: MathUtils.clamp(fall * 1.4, 0.18, 1) }; });
    }));
    this.#stream.mesh.renderOrder = 1;
    root.add(this.#stream.mesh);
    nearby.add(this.#stream.mesh, 355, 335, 190);
    this.lagoon = new PondWater(LAGOON_SITE, lagoonShape, 0.86);
    this.lagoon.mesh.position.set(LAGOON.x, LAGOON.level, LAGOON.z);
    root.add(this.lagoon.mesh);
    nearby.add(this.lagoon.mesh, LAGOON.x, LAGOON.z, 230);
    // Pasarela sobre el arroyo, a la altura del patio
    const bridge = { x: 353, z: 311.5 };
    for (let i = 0; i < 14; i++) stream.push(box([0.3, 0.07, 1.4], [bridge.x - 2.4 + i * 0.37, y + 0.32, bridge.z], PAL.wood.clone().lerp(PAL.woodPale, rand())));
    for (const s of [-1, 1]) { stream.push(cylinder(0.09, 0.09, 5.4, 6, [bridge.x, y + 0.2, bridge.z + s * 0.5], PAL.trunk, [0, 0, Math.PI / 2]), cylinder(0.04, 0.04, 5.2, 5, [bridge.x, y + 1.2, bridge.z + s * 0.7], PAL.wood, [0, 0, Math.PI / 2])); for (const k of [-2.4, 0, 2.4]) stream.push(cylinder(0.05, 0.05, 1.1, 5, [bridge.x + k, y + 0.7, bridge.z + s * 0.7], PAL.trunk)); }
    colliders.addPlatform({ ...bridge, yaw: 0, halfX: 2.6, halfZ: 0.62, top: y + 0.36 });
    add(solid(stream), 130);

    const pier = pierModel(PIER.length, 0.85);
    pier.position.set(PIER.x, PIER.top, PIER.z); pier.rotation.y = PIER.yaw - Math.PI;
    add(pier, 150);
    colliders.addPlatform({ x: PIER.x + PIER.length / 2 - 0.3, z: PIER.z, yaw: 0, halfX: PIER.length / 2 + 0.4, halfZ: 0.85, top: PIER.top });

    const cabin = cabinModel(), c = new CityBuilder(colliders, lamps, y);
    cabin.mesh.position.set(CABIN.x, y - 0.05, CABIN.z); cabin.mesh.rotation.y = CABIN.yaw;
    add(cabin.mesh, 190);
    c.glass(CABIN, cabin.panes);
    colliders.addBlock({ x: CABIN.x, z: CABIN.z, yaw: CABIN.yaw, halfX: 2.95, halfZ: 2.35, viewHeight: y + 3 });
    colliders.addPlatform({ ...fromLocal(CABIN, 0, 3.15), yaw: CABIN.yaw, halfX: 2.8, halfZ: 0.88, top: y + 0.33 });
    const lampAt = fromLocal(CABIN, -0.2, 3.4);
    lamps.add(V(lampAt.x, y + 2.2, lampAt.z), 10);
    fonda(c);
    c.lampPost(318.6, 291.4); c.lampPost(302.4, 303.6);
    c.add(SIERRA_STOP, busStopParts());
    c.block(SIERRA_STOP, 0, -0.5, 1.5, 0.35);
    c.sign(SIERRA_STOP, 0, 2.62, 0.72, { text: "Autobús", small: "San Jacinto y El Valle", width: 2.3, height: 0.5, background: "#2f5d4c", ink: "#f4ecd4" });
    c.build(root, nearby, glow);

    // Portal de troncos a la entrada y letreros del camino
    const signs: SignSpec[] = [...c.signs], gate: BufferGeometry[] = [], entry = alongSpur(SPUR_LENGTH - 28);
    for (const s of [-1, 1]) { const p = alongSpur(SPUR_LENGTH - 28, s * 4.1), h = groundHeight(p.x, p.z); gate.push(cylinder(0.17, 0.21, 4.7, 8, [p.x, h + 2.2, p.z], PAL.trunk), paint(jitter(cylinder(0.6, 0.75, 0.7, 8, [0, 0, 0], PAL.rock), 0.08).translate(p.x, h + 0.3, p.z), PAL.rock, 0.1)); colliders.addCircle(p.x, p.z, 0.7); }
    const left = alongSpur(SPUR_LENGTH - 28, 4.9), right = alongSpur(SPUR_LENGTH - 28, -4.9), top = entry.y + 4.45;
    gate.push(beam(V(left.x, top, left.z), V(right.x, top, right.z), 0.15, 0.15, PAL.trunk, 7), beam(V(left.x, top + 0.95, left.z), V(right.x, top + 0.95, right.z), 0.09, 0.09, PAL.trunk, 6));
    for (const face of [0, Math.PI]) signs.push({ text: "Granja de la Sierra", small: "2,300 METROS", width: 5.6, height: 0.78, background: "#4a3626", ink: "#f4e6c4", border: "#b98a3c", at: signMatrix(entry.x + Math.sin(entry.yaw + face) * 0.12, top + 0.5, entry.z + Math.cos(entry.yaw + face) * 0.12, entry.yaw + face) });
    gate.push(box([5.7, 0.86, 0.14], [0, 0, 0], PAL.trunk).rotateY(entry.yaw).translate(entry.x, top + 0.5, entry.z));
    for (const [s, side, facing, text, small] of [[16, 1, 1, "La Sierra", "Granja y fonda, 2 km"], [22, -1, -1, "Carretera", "Valle a la derecha"]] as const) {
      const p = alongSpur(s, side * 4.6), h = groundHeight(p.x, p.z), yaw = p.yaw + (facing === 1 ? Math.PI : 0);
      gate.push(cylinder(0.06, 0.06, 2.5, 6, [p.x, h + 1.15, p.z], PAL.trunk), box([2.2, 0.9, 0.06], [0, 0, 0], PAL.trunk).rotateY(yaw).translate(p.x, h + 2, p.z));
      signs.push({ text, small, width: 2.1, height: 0.82, ...GREEN, at: signMatrix(p.x + Math.sin(yaw) * 0.06, h + 2, p.z + Math.cos(yaw) * 0.06, yaw) });
      colliders.addCircle(p.x, p.z, 0.25);
    }
    add(solid(gate), 220);
    const boards = signBoard(signs);
    root.add(boards);
    nearby.add(boards, 312, 200, 300);
    root.traverse((o) => { o.layers.set(DETAIL_LAYER); });
    scene.add(root);
  }

  /** `flow` va de 0 a 1: cuánta agua trae el arroyo respecto a la primavera. */
  update(time: number, sky: Sky, camera: Vector3, flow: number): void {
    this.#root.visible = camera.x > 150 && camera.z > -120;
    if (!this.#root.visible) return;
    this.#nearby.update(camera);
    if (this.#stream.mesh.visible) { this.#stream.update(time, sky); this.#stream.mesh.position.y = -0.22 * (1 - flow); }
    if (this.lagoon.mesh.visible) this.lagoon.update(time, sky, sky.wind * 0.6, sky.rain, 0.03, 1.12);
  }
}
