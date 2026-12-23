import { BoxGeometry, BufferGeometry, ConeGeometry, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry, MathUtils, Mesh, SphereGeometry } from "three";
import type { Color, Group, Object3D, Vector3, MeshStandardMaterial } from "three";
import { made } from "../render/finish.ts";
import { beam, box, cylinder, jitter, paint, rand } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";
import { fromLocal } from "./buildings.ts";
import { CityBuilder, counter, FLOOR, hex, IRON, local, slab, V } from "./city-kit.ts";
import type { Place } from "./city-kit.ts";
import type { Colliders } from "./colliders.ts";
import { central, marketHall, restaurant, STALL } from "./commerce-places.ts";
import type { Nearby } from "./east-terrain.ts";
import { aeratorModel, crateGeometry, feederModel, sackGeometry } from "./farm-models.ts";
import type { Lamps } from "./lamps.ts";
import { CITY, CURB } from "./route.ts";
import { FONDA } from "./sierra-layout.ts";
import type { SignSpec } from "./signs.ts";

export type { Place } from "./city-kit.ts";
const DARK = hex("#3a2f28"), CANTERA = made(hex("#c9b08c"), "stone"), RUBBER = hex("#242321");

/** `office` es la caja popular, `fonda` está en la sierra y `capital` es la salida a la carretera. */
export type ShopId = "feed" | "gear" | "fish" | "fuel" | "dealer" | "market" | "portal" | "central" | "office" | "fonda" | "capital";
export type KeeperId = Exclude<ShopId, "capital">;
export interface CitySpots {
  /** Donde se para el cliente. */
  readonly shops: Readonly<Record<ShopId, Place & { readonly name: string; readonly reach: number }>>;
  readonly keepers: Readonly<Record<KeeperId, Place>>;
  /** Mesa del puesto propio en el mercado. */
  readonly stall: Place;
  /** Demás vendedores del mercado. */
  readonly vendors: readonly Place[];
  readonly bus: Place;
  /** Dónde aparece lo recién comprado. */
  readonly delivery: Place;
  /** Vehículos en exhibición mientras no se compran. */
  readonly display: Readonly<Record<string, Place>>;
}

// ---------- Lo que se ve en cada local ----------

const sack = (x: number, y: number, z: number, yaw = 0): BufferGeometry => sackGeometry().rotateY(yaw).translate(x, y, z);
/** Las mallas de los modelos de la granja, como una sola pieza. */
function flatten(root: Object3D): BufferGeometry[] { root.updateMatrixWorld(true); const out: BufferGeometry[] = []; root.traverse((o) => { if (o instanceof Mesh) out.push((o.geometry as BufferGeometry).clone().applyMatrix4(o.matrixWorld)); }); return out; }

function feedStore(c: CityBuilder, at: Place): void {
  const p = [...counter(3.4, -1.75, hex("#7a4a30"))];
  for (const side of [-1, 1]) {
    p.push(...[0, 1, 2].map((i) => box([1.5, 0.04, 0.2], [side * 4.1, 0.14, -2.6 + i * 0.4], PAL.woodPale)), box([1.4, 0.1, 0.1], [side * 4.1, 0.07, -2.5], PAL.wood), box([1.4, 0.1, 0.1], [side * 4.1, 0.07, -1.9], PAL.wood));
    for (let layer = 0; layer < 6; layer++) for (let k = 0; k < 3; k++) p.push(sack(side * 4.1 + rand(-0.03, 0.03) + (layer % 2 ? (k - 1) * 0.44 : (k % 2 ? 0.36 : -0.36)), 0.17 + layer * 0.19, layer % 2 ? -2.2 : -2.6 + k * 0.36, layer % 2 ? Math.PI / 2 : rand(-0.05, 0.05)));
  }
  // Costales abiertos con pala, báscula de plataforma
  for (const [x, tone] of [[-2.45, PAL.leather], [2.45, PAL.straw]] as const) p.push(cylinder(0.27, 0.24, 0.5, 9, [x, 0.25, -0.75], PAL.cream), cylinder(0.25, 0.25, 0.05, 9, [x, 0.5, -0.75], tone));
  p.push(slab([0.7, 0.12, 0.5], [3.3, 0.08, -0.7], IRON), slab([0.06, 1.1, 0.06], [3.3, 0.6, -0.95], IRON), slab([0.6, 0.1, 0.08], [3.3, 1.15, -0.95], PAL.teal));
  // Peceras de alevines con su bomba
  p.push(slab([3.4, 0.08, 0.5], [0, 1.02, -3.05], PAL.woodPale), slab([3.4, 1, 0.42], [0, 0.5, -3.05], PAL.wood));
  for (let i = 0; i < 3; i++) { const x = -1.12 + i * 1.12; p.push(slab([1, 0.05, 0.42], [x, 1.08, -3.05], IRON), slab([1, 0.05, 0.42], [x, 1.62, -3.05], IRON), slab([0.94, 0.42, 0.36], [x, 1.32, -3.05], hex("#4c9a9a"), 0.05)); for (const s of [-1, 1]) p.push(slab([0.03, 0.55, 0.03], [x + s * 0.48, 1.34, -2.86], IRON)); for (let k = 0; k < 9; k++) p.push(paint(new IcosahedronGeometry(0.035, 0).scale(1.8, 0.8, 0.5).translate(x + rand(-0.4, 0.4), rand(1.18, 1.46), -2.865), [PAL.metal, PAL.straw, PAL.rockDark][i] as Color, 0.1)); }
  for (let i = 0; i < 4; i++) p.push(slab([0.7, 0.24, 0.2], [-1.2 + i * 0.8, 2.05, -3.2], [PAL.canvasCloth, PAL.teal, PAL.straw, PAL.leafA][i] as Color));
  p.push(slab([3.5, 0.05, 0.32], [0, 1.9, -3.2], PAL.woodPale));
  c.add(at, p);
  c.block(at, 0, -1.75, 1.8, 0.35); c.block(at, -4.1, -2.2, 0.95, 0.75); c.block(at, 4.1, -2.2, 0.95, 0.75); c.block(at, -2.45, -0.75, 0.25, 0.25); c.block(at, 2.9, -0.75, 0.75, 0.3);
}

function gearStore(c: CityBuilder, at: Place): void {
  const p = [...counter(3, -1.85, hex("#2f5a5a"))];
  p.push(slab([8, 1.9, 0.05], [0, 1.7, -3.36], PAL.wood));
  for (let i = 0; i < 8; i++) p.push(beam(V(-3.4 + i * 0.34, 0.75, -3.25), V(-3.3 + i * 0.34, 2.6, -3.3), 0.022, 0.007, [PAL.straw, PAL.teal, PAL.rockDark, PAL.red][i % 4] as Color, 5), cylinder(0.05, 0.05, 0.05, 8, [-3.38 + i * 0.34, 1.05, -3.2], IRON, [Math.PI / 2, 0, 0]));
  for (let i = 0; i < 5; i++) { const x = -0.3 + i * 0.36; p.push(beam(V(x, 1.2, -3.3), V(x, 2.2, -3.3), 0.018, 0.018, PAL.woodPale, 5), slab([0.18, 0.28, 0.03], [x, 1.15, -3.29], PAL.metal)); }
  for (let row = 0; row < 3; row++) { p.push(slab([2, 0.05, 0.36], [2.9, 0.9 + row * 0.62, -3.15], PAL.woodPale)); for (let i = 0; i < 6; i++) p.push(rand() < 0.5 ? cylinder(0.1, 0.1, 0.24, 9, [2.1 + i * 0.32, 1.05 + row * 0.62, -3.15], [PAL.red, PAL.teal, PAL.cream, PAL.straw][Math.floor(rand(0, 4))] as Color) : slab([0.24, 0.26, 0.22], [2.1 + i * 0.32, 1.06 + row * 0.62, -3.15], [PAL.canvasCloth, PAL.leafA, PAL.metal][Math.floor(rand(0, 3))] as Color)); }
  // Equipo de estanque a la vista
  p.push(...flatten(aeratorModel().group).map((g) => local(g, -3.2, 0.16, -1.2, 1.4)), ...flatten(feederModel().group).map((g) => local(g, 3.5, 0.13, -1.3, -0.5)));
  for (let i = 0; i < 4; i++) p.push(cylinder(0.17, 0.13, 0.28, 10, [-2.3 + i * 0.02, 0.14 + i * 0.1, -0.5], i % 2 ? PAL.metal : PAL.red));
  for (let i = 0; i < 4; i++) p.push(cylinder(0.24 - i * 0.01, 0.25, 0.06, 12, [2.3, 0.06 + i * 0.06, -0.55], PAL.straw));
  c.add(at, p);
  c.block(at, 0, -1.85, 1.6, 0.35); c.block(at, -3.2, -1.2, 0.6, 0.75); c.block(at, 3.5, -1.3, 0.55, 0.55); c.block(at, -2.3, -0.5, 0.2, 0.2);
}

function fishStore(c: CityBuilder, at: Place): void {
  const tile = hex("#cfe0de"), p: BufferGeometry[] = [];
  for (let i = 0; i < 18; i++) for (let k = 0; k < 5; k++) p.push(slab([0.47, 0.47, 0.03], [-4.05 + i * 0.477, 0.35 + k * 0.48, -3.37], (i + k) % 2 ? tile : hex("#4f8791"), 0.05));
  p.push(slab([5.2, 0.86, 0.95], [0, 0.43, -1.55], tile), slab([5.3, 0.06, 1.05], [0, 0.88, -1.55], PAL.metal), slab([5.2, 0.12, 0.05], [0, 0.96, -1.03], PAL.metal));
  for (let i = 0; i < 120; i++) p.push(paint(jitter(new IcosahedronGeometry(0.075, 0), 0.015).translate(rand(-2.5, 2.5), 0.93, rand(-1.95, -1.12)), PAL.cream.clone().lerp(hex("#bcd8e2"), rand(0.2, 0.9)), 0.05));
  const kinds = [PAL.metal, hex("#b06a5a"), PAL.rockDark, hex("#c9a86a"), PAL.teal];
  for (let i = 0; i < 26; i++) p.push(paint(new IcosahedronGeometry(0.1, 1).scale(0.42, 0.42, 2.1).rotateY(rand(-0.15, 0.15)).translate(-2.4 + i * 0.19, 1.0, -1.5 + (i % 2) * 0.1), kinds[Math.floor(i / 5.3)] as Color, 0.12));
  p.push(cylinder(0.01, 0.01, 0.7, 4, [1.7, 2.3, -1.4], IRON), cylinder(0.15, 0.15, 0.08, 12, [1.7, 1.9, -1.4], PAL.cream, [Math.PI / 2, 0, 0]), cylinder(0.24, 0.17, 0.08, 12, [1.7, 1.45, -1.4], PAL.metal), ...[-1, 1].map((s) => beam(V(1.7, 1.82, -1.4), V(1.7 + s * 0.2, 1.48, -1.4), 0.006, 0.006, IRON, 3)));
  p.push(local(crateGeometry("tilapia"), -3.7, 0.02, -0.8, 0.3), local(crateGeometry("carp"), -3.7, 0.34, -0.8, 0.2), local(crateGeometry("catfish"), 3.7, 0.02, -0.9, -0.2));
  // Toldo a rayas
  for (let i = 0; i < 16; i++) p.push(slab([0.52, 0.035, 1.5], [-3.9 + i * 0.52, 2.62, 0.72], i % 2 ? PAL.cream : hex("#2f6b7a"), 0.03, [0.24, 0, 0]), slab([0.52, 0.22, 0.03], [-3.9 + i * 0.52, 2.34, 1.45], i % 2 ? PAL.cream : hex("#2f6b7a")));
  c.add(at, p);
  c.block(at, 0, -1.55, 2.7, 0.55); c.block(at, -3.7, -0.8, 0.45, 0.32); c.block(at, 3.7, -0.9, 0.45, 0.3);
}

/** Caja popular y ventanilla de trámites: mostrador con rejas, archivero y la caja fuerte al fondo. */
function office(c: CityBuilder, at: Place): void {
  const wood = hex("#5b3b28"), brass = hex("#c9a04a"), p: BufferGeometry[] = [...counter(4.4, -1.9, wood)];
  // Ventanillas de barrotes
  p.push(slab([4.5, 0.1, 0.12], [0, 2.3, -1.9], wood), slab([4.5, 0.06, 0.1], [0, 1.02, -1.9], wood));
  for (const x of [-2.2, -0.75, 0.75, 2.2]) p.push(slab([0.1, 1.3, 0.12], [x, 1.65, -1.9], wood));
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) p.push(cylinder(0.012, 0.012, 1.24, 5, [s * 1.48 + (i - 4) * 0.15, 1.65, -1.9], brass));
  // Caja fuerte
  p.push(slab([1.05, 1.35, 0.7], [-2.6, 0.7, -3.0], IRON), slab([0.9, 1.18, 0.06], [-2.6, 0.72, -2.63], hex("#4a5257")), cylinder(0.14, 0.14, 0.06, 14, [-2.72, 0.8, -2.58], brass, [Math.PI / 2, 0, 0]), slab([0.34, 0.035, 0.035], [-2.38, 0.8, -2.57], brass), slab([0.035, 0.34, 0.035], [-2.38, 0.8, -2.57], brass));
  // Archiveros, reloj de péndulo y banca de espera
  for (const x of [1.75, 2.4, 3.05]) { p.push(slab([0.6, 1.4, 0.6], [x, 0.7, -3.05], hex("#6f7d6a"))); for (let k = 0; k < 4; k++) p.push(slab([0.52, 0.3, 0.02], [x, 0.2 + k * 0.34, -2.74], hex("#7f8f79")), slab([0.16, 0.03, 0.03], [x, 0.24 + k * 0.34, -2.72], brass)); }
  p.push(slab([0.42, 1.5, 0.2], [0.2, 2.0, -3.28], wood), cylinder(0.16, 0.16, 0.04, 14, [0.2, 2.45, -3.17], PAL.cream, [Math.PI / 2, 0, 0]), cylinder(0.08, 0.08, 0.03, 12, [0.2, 1.7, -3.17], brass, [Math.PI / 2, 0, 0]), slab([0.015, 0.5, 0.015], [0.2, 1.98, -3.17], brass));
  p.push(box([0.42, 0.06, 1.7], [-3.35, 0.46, -1.1], PAL.wood), box([0.05, 0.5, 1.7], [-3.55, 0.78, -1.1], PAL.wood), ...[-1.8, -0.4].map((z) => slab([0.4, 0.44, 0.06], [-3.35, 0.22, z], wood)));
  p.push(slab([0.34, 0.03, 0.24], [0.2, 0.99, -1.72], PAL.cream), cylinder(0.05, 0.06, 0.07, 8, [0.6, 1.01, -1.75], DARK), slab([0.24, 0.16, 0.03], [-0.35, 1.06, -1.72], brass));
  c.add(at, p);
  c.sign(at, -0.9, 2.45, -3.3, { text: "Caja Popular", small: "PRÉSTAMOS Y REGISTRO DE EMPRESAS", width: 1.9, height: 0.55, background: "#2f5470", ink: "#f6ead0", border: "#c9a04a" });
  c.block(at, 0, -1.9, 2.3, 0.35); c.block(at, -2.6, -3, 0.55, 0.4); c.block(at, 2.4, -3.05, 1, 0.35); c.block(at, -3.4, -1.1, 0.3, 0.9);
}

/** Pórtico donde la calle principal se vuelve carretera a la capital. */
function capitalRoad(c: CityBuilder): void {
  const at: Place = { x: 741.2, z: CITY.streetZ, yaw: -Math.PI / 2 }, p: BufferGeometry[] = [];
  for (const s of [-1, 1]) { p.push(slab([0.7, 0.7, 0.7], [s * 5, 0.35, 0], CANTERA), slab([0.3, 5.6, 0.3], [s * 5, 2.8, 0], hex("#7d868a"))); c.block(at, s * 5, 0, 0.4, 0.4); }
  for (const y of [4.4, 5.5]) p.push(slab([10.3, 0.16, 0.16], [0, y, 0], hex("#7d868a")));
  for (let i = 0; i < 12; i++) p.push(beam(V(-4.8 + i * 0.8, i % 2 ? 4.4 : 5.5, 0), V(-4 + i * 0.8, i % 2 ? 5.5 : 4.4, 0), 0.035, 0.035, hex("#7d868a"), 4));
  c.add(at, p);
  c.sign(at, 0, 4.95, 0.14, { text: "La capital", small: "135 KILÓMETROS. SOLO CAMIONES DE CARGA", width: 6.4, height: 1.3, background: "#2f5d4c", ink: "#f4ecd4", border: "#f4ecd4" });
}

function church(c: CityBuilder): void {
  const at: Place = { x: CITY.x, z: -92, yaw: 0 }, wall = hex("#e3c58d"), trim = hex("#a9604a"), p: BufferGeometry[] = [], w = 11, h = 8.2, depth = 17;
  for (let i = 0; i < 3; i++) p.push(slab([w + 7 - i * 1, 0.15, 1.2], [0, 0.05 + i * 0.14, 2 - i * 0.4], CANTERA));
  p.push(slab([w, h, depth], [0, h / 2, -depth / 2], wall), slab([w + 0.1, 1.1, depth + 0.1], [0, 0.55, -depth / 2], trim));
  // Portada: dos cuerpos, columnas, nicho y remate curvo
  p.push(slab([5.2, 5, 0.3], [0, 2.5, 0.12], CANTERA), slab([5.8, 0.3, 0.55], [0, 5.05, 0.2], CANTERA), slab([3.6, 2.4, 0.26], [0, 6.35, 0.1], CANTERA), slab([4.2, 0.24, 0.48], [0, 7.6, 0.18], CANTERA));
  for (const x of [-2.2, -1.65, 1.65, 2.2]) p.push(cylinder(0.17, 0.2, 4.4, 9, [x, 2.5, 0.4], CANTERA), slab([0.5, 0.3, 0.5], [x, 0.4, 0.4], CANTERA), slab([0.46, 0.2, 0.46], [x, 4.8, 0.4], CANTERA));
  const arch = new CylinderGeometry(1.22, 1.22, 0.1, 18, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2);
  p.push(paint(arch.clone().scale(1.15, 1.15, 1).translate(0, 3.0, 0.27), CANTERA.clone().multiplyScalar(0.8)), paint(arch.clone().translate(0, 3.0, 0.31), hex("#4a2f22")), slab([2.44, 2.8, 0.1], [0, 1.6, 0.31], hex("#4a2f22")));
  for (let i = 0; i < 4; i++) for (let k = 0; k < 5; k++) p.push(slab([0.46, 0.42, 0.05], [-0.87 + i * 0.58, 0.55 + k * 0.52, 0.38], hex("#6b4530"), 0.08));
  p.push(cylinder(0.62, 0.62, 0.14, 18, [0, 6.4, 0.26], trim, [Math.PI / 2, 0, 0]));
  c.glass(at, [new CylinderGeometry(0.46, 0.46, 0.16, 18).rotateX(Math.PI / 2).translate(0, 6.4, 0.29)]);
  p.push(paint(new CylinderGeometry(1.9, 1.9, 0.5, 20, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, 8.1, -0.1), wall), paint(new CylinderGeometry(2.05, 2.05, 0.3, 20, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, 8.1, -0.1), trim), slab([0.12, 1.1, 0.12], [0, 10.6, -0.1], IRON), slab([0.6, 0.12, 0.12], [0, 10.75, -0.1], IRON));
  // Torres
  for (const s of [-1, 1]) {
    const x = s * (w / 2 + 1.2), tall = s < 0 ? 1 : 0;
    p.push(slab([3.1, 9.2, 3.1], [x, 4.6, -1.3], wall), slab([3.2, 1.1, 3.2], [x, 0.55, -1.3], trim), slab([3.5, 0.3, 3.5], [x, 9.3, -1.3], CANTERA));
    for (const a of [-1, 1]) p.push(slab([0.4, 8, 0.1], [x + a * 1.3, 5.2, 0.28], trim));
    if (!tall) { p.push(paint(new SphereGeometry(1.45, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, 9.45, -1.3), trim)); continue; }
    // Campanario
    for (const a of [-1, 1]) for (const b of [-1, 1]) p.push(slab([0.62, 2.6, 0.62], [x + a * 1.15, 10.75, -1.3 + b * 1.15], wall));
    p.push(slab([3.1, 0.55, 3.1], [x, 12.3, -1.3], wall), slab([3.5, 0.22, 3.5], [x, 12.65, -1.3], CANTERA), paint(new SphereGeometry(1.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.15, 1).translate(x, 12.75, -1.3), hex("#4f8791"), 0.1), cylinder(0.2, 0.2, 0.5, 8, [x, 14.6, -1.3], CANTERA), slab([0.1, 0.9, 0.1], [x, 15.2, -1.3], IRON), slab([0.5, 0.1, 0.1], [x, 15.35, -1.3], IRON));
    p.push(cylinder(0.25, 0.55, 0.85, 12, [x, 11.1, -1.3], PAL.straw.clone().multiplyScalar(0.7)), cylinder(0.1, 0.1, 2.4, 6, [x, 11.75, -1.3], PAL.trunk, [0, 0, Math.PI / 2]));
  }
  // Cúpula y contrafuertes
  p.push(cylinder(3, 3, 1.6, 12, [0, h + 0.7, -11.5], wall), cylinder(3.2, 3.2, 0.2, 12, [0, h + 1.5, -11.5], CANTERA), paint(new SphereGeometry(3, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, h + 1.55, -11.5), hex("#4f8791"), 0.1), cylinder(0.5, 0.5, 1, 8, [0, h + 4.9, -11.5], wall), cylinder(0.05, 0.62, 0.5, 8, [0, h + 5.6, -11.5], trim));
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { p.push(slab([0.8, 5.4, 0.8], [s * (w / 2 + 0.35), 2.7, -5 - i * 3.4], trim)); if (i < 3) c.glass(at, [new BoxGeometry(0.06, 1.7, 0.9).translate(s * (w / 2 + 0.02), 5.6, -6.7 - i * 3.4)]); }
  c.add(at, p);
  c.block(at, 0, -depth / 2, w / 2 + 0.7, depth / 2, h); c.block(at, -(w / 2 + 1.2), -1.3, 1.6, 1.6, 13); c.block(at, w / 2 + 1.2, -1.3, 1.6, 1.6, 10);
}

function kiosk(c: CityBuilder): void {
  const at: Place = { x: CITY.x, z: -53, yaw: Math.PI / 8 }, p: BufferGeometry[] = [], green = hex("#2f6b5a");
  p.push(cylinder(3.5, 3.6, 0.85, 8, [0, 0.42, 0], CANTERA), cylinder(3.7, 3.7, 0.12, 8, [0, 0.88, 0], hex("#a5492f")));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8, b = a + Math.PI / 4, x = Math.sin(a) * 3.2, z = Math.cos(a) * 3.2, nx = Math.sin(b) * 3.2, nz = Math.cos(b) * 3.2;
    p.push(cylinder(0.06, 0.08, 3.1, 7, [x, 2.4, z], green), cylinder(0.14, 0.06, 0.2, 7, [x, 3.9, z], green));
    for (const h of [1.1, 1.8]) if (i !== 7) p.push(beam(V(x, h, z), V(nx, h, nz), 0.03, 0.03, green, 5));
    if (i !== 7) for (let k = 1; k < 9; k++) p.push(cylinder(0.013, 0.013, 0.7, 4, [MathUtils.lerp(x, nx, k / 9), 1.45, MathUtils.lerp(z, nz, k / 9)], green));
    p.push(beam(V(x, 3.95, z), V(nx, 3.95, nz), 0.06, 0.06, green, 5));
    for (let k = 1; k < 7; k++) p.push(cylinder(0.05, 0.004, 0.22, 4, [MathUtils.lerp(x, nx, k / 7), 3.8, MathUtils.lerp(z, nz, k / 7)], green));
  }
  p.push(paint(new ConeGeometry(4, 1.5, 8, 1).translate(0, 4.75, 0), hex("#a5492f"), 0.12), cylinder(0.7, 0.85, 0.5, 8, [0, 5.4, 0], green), paint(new ConeGeometry(0.95, 0.7, 8).translate(0, 6, 0), hex("#a5492f")), cylinder(0.02, 0.05, 0.6, 5, [0, 6.6, 0], green));
  for (let i = 0; i < 4; i++) p.push(slab([1.3, 0.2, 0.34], [0, 0.12 + i * 0.2, 4.35 - i * 0.28], CANTERA).rotateY(0));
  c.add(at, p);
  c.colliders.addCircle(at.x, at.z, 3.6);
  c.lamps.add(V(at.x, FLOOR + 3.4, at.z), 13);
}

function station(c: CityBuilder): void {
  const at: Place = { x: 629, z: -15.6, yaw: Math.PI }, p: BufferGeometry[] = [], red = hex("#b8402e"), low = -CURB;
  // Techo con dos columnas e isla de bombas
  p.push(slab([10.5, 0.55, 6.4], [0, 4.75, 1.2], PAL.cream), slab([10.6, 0.3, 6.5], [0, 4.75, 1.2], red), slab([10.2, 0.05, 6.1], [0, 4.45, 1.2], hex("#efe8d6")));
  for (const x of [-3.4, 3.4]) { p.push(slab([0.36, 4.6, 0.36], [x, 2.2 + low, 1.2], PAL.cream), slab([0.4, 0.9, 0.4], [x, 0.5 + low, 1.2], red)); c.block(at, x, 1.2, 0.25, 0.25); }
  p.push(slab([8.6, 0.16, 1.1], [0, 0.08 + low, 1.2], CANTERA));
  for (const x of [-1.6, 1.6]) {
    p.push(slab([0.75, 1.5, 0.5], [x, 0.9 + low, 1.2], red), slab([0.8, 0.45, 0.55], [x, 1.85 + low, 1.2], PAL.cream), slab([0.55, 0.26, 0.57], [x, 1.85 + low, 1.2], IRON), slab([0.5, 0.4, 0.52], [x, 1.2 + low, 1.2], PAL.cream), slab([0.8, 0.08, 0.55], [x, 2.12 + low, 1.2], red));
    for (const s of [-1, 1]) { const pts = [V(x + s * 0.39, 1.5 + low, 1.3), V(x + s * 0.62, 0.9 + low, 1.38), V(x + s * 0.55, 0.45 + low, 1.4), V(x + s * 0.42, 1.0 + low, 1.44)]; pts.slice(1).forEach((b, i) => p.push(beam(pts[i] as Vector3, b, 0.022, 0.022, RUBBER, 5))); p.push(slab([0.08, 0.2, 0.05], [x + s * 0.42, 1.1 + low, 1.44], IRON)); }
    c.block(at, x, 1.2, 0.5, 0.35);
  }
  c.lamps.add(V(629, FLOOR + 4.1, -16.8), 15, "#ffe2b0");
  c.glass(at, [new BoxGeometry(1.6, 0.05, 0.5).translate(-2, 4.41, 1.2), new BoxGeometry(1.6, 0.05, 0.5).translate(2, 4.41, 1.2)]);
  c.add(at, p);
  // Caseta
  c.house({ x: 629, z: -10.2, yaw: Math.PI, w: 8.5, depth: 5, paint: "white" });
  c.sign(at, 0, 4.75, 4.47, { text: "Gasolinera San Jacinto", width: 7.6, height: 0.5, background: "#efe8d6", ink: "#b8402e" });
  c.sign(at, 0, 4.75, -2.07, { text: "Gasolinera San Jacinto", width: 7.6, height: 0.5, background: "#efe8d6", ink: "#b8402e" }, Math.PI);
  // Tótem con el precio, junto a la calle
  const totem: Place = { x: 615.2, z: -23.2, yaw: 0 };
  c.add(totem, [slab([0.16, 5.4, 0.16], [0, 2.7, -0.7], PAL.cream), slab([0.16, 5.4, 0.16], [0, 2.7, 0.7], PAL.cream), slab([0.3, 1.9, 1.9], [0, 4.4, 0], red), slab([0.24, 0.8, 1.6], [0, 2.9, 0], PAL.cream)]);
  for (const s of [-1, 1]) { c.sign(totem, s * 0.17, 4.4, 0, { text: "Gas", small: "24 PESOS EL LITRO", width: 1.7, height: 1.6, background: "#b8402e", ink: "#f6ead0", border: "#f6ead0" }, (s * Math.PI) / 2); }
  c.colliders.addBlock({ x: totem.x, z: totem.z, yaw: 0, halfX: 0.2, halfZ: 0.9 });
}

function workshop(c: CityBuilder): void {
  const at: Place = { x: 630, z: -53.4, yaw: 0 }, p: BufferGeometry[] = [], w = 22, h = 4.4, open = 6;
  // Nave de lámina con dos bahías
  p.push(slab([w, h, 0.25], [0, h / 2, -open - 0.1], hex("#7d9196")), slab([0.25, h, open], [-w / 2, h / 2, -open / 2], hex("#7d9196")), slab([0.25, h, open], [w / 2, h / 2, -open / 2], hex("#7d9196")), slab([0.25, h, open], [2.6, h / 2, -open / 2], hex("#7d9196")));
  for (let i = 0; i < 44; i++) p.push(slab([0.5, 0.06, open + 1.4], [-w / 2 + 0.25 + i * 0.5, h + 0.35 + (i % 2) * 0.03, -open / 2 + 0.4], PAL.metal.clone().lerp(PAL.roof, rand(0, 0.22)), 0.05, [0.07, 0, 0]));
  p.push(slab([w + 0.2, 0.7, 0.2], [0, h + 0.05, 0.05], hex("#2f5470")), slab([w - 0.3, 0.04, open], [0, 0.02, -open / 2], hex("#8b8680"), 0.06));
  for (const x of [-w / 2, 2.6, w / 2]) p.push(slab([0.4, h, 0.4], [x, h / 2, 0], hex("#2f5470")));
  // Taller: banco, tablero de herramienta, llantas, gato y tambos
  p.push(box([4.4, 0.1, 0.8], [6.4, 0.95, -5.4], PAL.woodPale), ...[4.4, 8.4].map((x) => slab([0.12, 0.9, 0.7], [x, 0.45, -5.4], IRON)), slab([4.4, 1.5, 0.06], [6.4, 2.1, -5.92], PAL.wood));
  for (let i = 0; i < 12; i++) p.push(slab([0.05, rand(0.2, 0.5), 0.03], [4.6 + i * 0.32, 2.15 + rand(-0.2, 0.3), -5.86], i % 3 ? PAL.metal : PAL.red), slab([0.12, 0.05, 0.03], [4.6 + i * 0.32, 2.4, -5.85], PAL.metal));
  p.push(slab([0.5, 0.3, 0.3], [5, 1.15, -5.4], PAL.red), slab([0.3, 0.25, 0.25], [7.6, 1.13, -5.4], PAL.teal));
  const tyre = (x: number, y: number, z: number, r = 0.34, up = false): BufferGeometry[] => [cylinder(r, r, 0.2, 14, [x, y, z], RUBBER, up ? [Math.PI / 2, 0, 0] : [0, 0, 0]), cylinder(r * 0.55, r * 0.55, 0.21, 10, [x, y, z], IRON, up ? [Math.PI / 2, 0, 0] : [0, 0, 0])];
  for (let i = 0; i < 5; i++) p.push(...tyre(10, 0.12 + i * 0.21, -4.9)); for (let i = 0; i < 3; i++) p.push(...tyre(10.1, 0.12 + i * 0.21, -4));
  for (const [x, color] of [[3.4, PAL.red], [4.05, PAL.teal]] as const) p.push(cylinder(0.29, 0.29, 0.85, 12, [x, 0.44, -5.3], color), cylinder(0.3, 0.3, 0.04, 12, [x, 0.6, -5.3], color), cylinder(0.3, 0.3, 0.04, 12, [x, 0.3, -5.3], color));
  p.push(slab([0.7, 0.9, 0.45], [9, 0.45, -1.2], PAL.red), ...[0, 1, 2, 3].map((i) => slab([0.6, 0.15, 0.02], [9, 0.2 + i * 0.2, -0.97], PAL.red.clone().multiplyScalar(0.8))));
  // Agencia: escritorio y banderines
  p.push(...counter(2.4, -4.6, hex("#2f5470")).map((g) => g.translate(-9, 0, 0)));
  // Muro encalado con guardapolvo, repisa de aceites y cascos, llantas y calendario
  p.push(slab([13.3, h - 1.1, 0.05], [-4.2, 1.1 + (h - 1.1) / 2, -5.93], PAL.cream, 0.05), slab([13.3, 1.1, 0.07], [-4.2, 0.55, -5.92], hex("#2f5470")), slab([13.3, 0.08, 0.1], [-4.2, 1.12, -5.9], PAL.woodPale), slab([0.05, h - 1.1, 5.7], [-w / 2 + 0.16, 1.1 + (h - 1.1) / 2, -3], PAL.cream, 0.05), slab([0.07, 1.1, 5.7], [-w / 2 + 0.17, 0.55, -3], hex("#2f5470")));
  for (const y of [1.75, 2.35]) p.push(slab([3.6, 0.06, 0.34], [-4.6, y, -5.72], PAL.wood), ...[-1.6, 0, 1.6].map((x) => slab([0.05, 0.22, 0.28], [-4.6 + x, y - 0.13, -5.74], IRON)));
  for (let i = 0; i < 11; i++) p.push(slab([0.17, 0.27, 0.12], [-6.2 + i * 0.32, 1.92, -5.7], [PAL.red, PAL.straw, PAL.teal, PAL.metal][i % 4] as Color), slab([0.06, 0.07, 0.06], [-6.2 + i * 0.32, 2.09, -5.7], DARK));
  for (const [i, color] of [PAL.red, PAL.cream, PAL.teal, PAL.straw].entries()) p.push(paint(new IcosahedronGeometry(0.17, 1).translate(-6 + i * 0.9, 2.54, -5.7), color), slab([0.26, 0.09, 0.05], [-6 + i * 0.9, 2.53, -5.54], DARK));
  for (let i = 0; i < 4; i++) p.push(...tyre(1.6, 0.12 + i * 0.21, -5.2), ...(i < 3 ? tyre(0.7, 0.12 + i * 0.21, -5.3, 0.3) : []));
  p.push(slab([0.9, 0.9, 0.8], [-1, 0.45, -5.3], PAL.wood), slab([0.7, 0.02, 0.5], [-1, 0.92, -5.3], PAL.cream));
  for (const x of [-9, -4.2, 0.6]) { p.push(cylinder(0.015, 0.015, 0.7, 5, [x, h - 0.35, -3.6], DARK), cylinder(0.12, 0.34, 0.2, 10, [x, h - 0.78, -3.6], PAL.teal)); c.glass(at, [new IcosahedronGeometry(0.13, 1).translate(x, h - 0.9, -3.6)]); }
  for (let i = 0; i < 26; i++) p.push(paint(new BufferGeometry().setAttribute("position", new Float32BufferAttribute([-w / 2 + i * 0.52, 3.9 - Math.sin((i / 26) * Math.PI) * 0.5, 0.3, -w / 2 + i * 0.52 + 0.4, 3.9 - Math.sin((i / 26) * Math.PI) * 0.5, 0.3, -w / 2 + i * 0.52 + 0.2, 3.5 - Math.sin((i / 26) * Math.PI) * 0.5, 0.3, -w / 2 + i * 0.52 + 0.4, 3.9 - Math.sin((i / 26) * Math.PI) * 0.5, 0.3, -w / 2 + i * 0.52, 3.9 - Math.sin((i / 26) * Math.PI) * 0.5, 0.3, -w / 2 + i * 0.52 + 0.2, 3.5 - Math.sin((i / 26) * Math.PI) * 0.5, 0.3], 3)), [PAL.red, PAL.straw, PAL.teal, PAL.cream][i % 4] as Color));
  c.add(at, p);
  c.sign(at, -4.2, h + 0.05, 0.17, { text: "Vehículos Robles", width: 6.2, height: 0.6, background: "#2f5470", ink: "#f6ead0" });
  c.sign(at, -9, 2.45, -5.85, { text: "Robles", small: "VENTA Y SERVICIO", width: 2.4, height: 0.9, background: "#b8402e", ink: "#f6ead0", border: "#f6ead0" });
  c.sign(at, 0.2, 2.35, -5.85, { text: "28 km", small: "POR LITRO EN MOTO", width: 1.7, height: 1.2, background: "#e0b84a", ink: "#3a2a1c", border: "#3a2a1c" });
  c.sign(at, 6.8, h + 0.05, 0.17, { text: "Taller mecánico", width: 5.4, height: 0.6, background: "#2f5470", ink: "#f0c65a" });
  c.block(at, 0, -open - 0.1, w / 2, 0.2, h); for (const x of [-w / 2, 2.6, w / 2]) c.block(at, x, -open / 2, 0.2, open / 2 + 0.2, h);
  c.block(at, 6.4, -5.4, 2.3, 0.45); c.block(at, 10, -4.6, 0.5, 0.9); c.block(at, 3.7, -5.3, 0.7, 0.35); c.block(at, 9, -1.2, 0.4, 0.3); c.block(at, -9, -4.6, 1.3, 0.35); c.block(at, 1.1, -5.2, 0.9, 0.5); c.block(at, -1, -5.3, 0.45, 0.4);
  c.lamps.add(V(621, FLOOR + 3.3, -56.4), 14, "#ffd9a0", 1.6); c.lamps.add(V(628, FLOOR + 3.3, -56.4), 14, "#ffd9a0", 1.6); c.lamps.add(V(637, FLOOR + 3.6, -56), 14, "#ffd9a0", 1.6);
}

/** Papel picado de lado a lado de la calle. */
function bunting(c: CityBuilder, x: number, z0: number, z1: number): void {
  const p: BufferGeometry[] = [], n = 16, y = (t: number): number => 4.5 - 0.6 * 4 * t * (1 - t), colors = [PAL.red, PAL.straw, hex("#4f8791"), hex("#d77a9b"), PAL.leafA, hex("#8a6aa8")];
  let last = V(0, y(0), z0);
  for (let i = 1; i <= n; i++) {
    const at = V(0, y(i / n), MathUtils.lerp(z0, z1, i / n)), m = last.clone().lerp(at, 0.5), half = Math.abs(z1 - z0) / n / 2 - 0.05, drop = 0.42;
    p.push(beam(last, at, 0.008, 0.008, PAL.cream, 3));
    const q = [[0, m.y, m.z - half], [0, m.y, m.z + half], [0, m.y - drop, m.z + half], [0, m.y - drop - 0.1, m.z], [0, m.y - drop, m.z - half]] as const, tri = (a: number, b: number, d: number): number[] => [...(q[a] ?? []), ...(q[b] ?? []), ...(q[d] ?? [])];
    p.push(paint(new BufferGeometry().setAttribute("position", new Float32BufferAttribute([...tri(0, 1, 2), ...tri(0, 2, 3), ...tri(0, 3, 4), ...tri(2, 1, 0), ...tri(3, 2, 0), ...tri(4, 3, 0)], 3)), colors[i % 6] as Color));
    last = at;
  }
  c.add({ x, z: 0, yaw: 0 }, p.map((g) => g), FLOOR);
}

function fruitCart(c: CityBuilder, at: Place): void {
  const p: BufferGeometry[] = [box([1.7, 0.08, 0.95], [0, 0.85, 0], PAL.woodPale), box([1.7, 0.3, 0.05], [0, 0.72, 0.46], PAL.teal), box([1.7, 0.3, 0.05], [0, 0.72, -0.46], PAL.teal)];
  for (const x of [-0.6, 0.6]) for (const z of [-0.5, 0.5]) p.push(cylinder(0.34, 0.34, 0.05, 14, [x, 0.34, z], PAL.wood, [Math.PI / 2, 0, 0]), cylinder(0.27, 0.27, 0.055, 14, [x, 0.34, z], PAL.canvasCloth, [Math.PI / 2, 0, 0]));
  for (const x of [-0.8, 0.8]) for (const z of [-0.42, 0.42]) p.push(cylinder(0.025, 0.025, 1.4, 5, [x, 1.55, z], PAL.wood));
  for (let i = 0; i < 6; i++) p.push(slab([0.32, 0.03, 1.35], [-0.8 + i * 0.32, 2.28, 0], i % 2 ? PAL.cream : PAL.canvasCloth, 0.03, [0, 0, 0]), slab([0.32, 0.18, 0.02], [-0.8 + i * 0.32, 2.18, 0.67], i % 2 ? PAL.cream : PAL.canvasCloth), slab([0.32, 0.18, 0.02], [-0.8 + i * 0.32, 2.18, -0.67], i % 2 ? PAL.cream : PAL.canvasCloth));
  const fruit = [hex("#d88a2a"), PAL.red, PAL.leafA, hex("#e0bd3a")];
  for (let k = 0; k < 4; k++) for (let i = 0; i < 16; i++) p.push(paint(new IcosahedronGeometry(0.062, 0).translate(-0.62 + k * 0.41 + rand(-0.15, 0.15), 0.95 + (i > 10 ? 0.08 : 0), rand(-0.34, 0.34)), fruit[k] as Color, 0.12));
  c.add(at, p);
  c.block(at, 0, 0, 0.9, 0.62);
}

function busStop(c: CityBuilder, at: Place): void {
  const p = [...busStopParts()];
  c.add(at, p);
  c.sign(at, 0, 2.62, 0.72, { text: "Autobús", small: "El Valle y La Sierra, 15 pesos", width: 2.3, height: 0.5, background: "#2f5d4c", ink: "#f4ecd4" });
  c.block(at, 0, -0.5, 1.5, 0.35);
}
export const busStopParts = (): BufferGeometry[] => [
  ...[-1.4, 1.4].flatMap((x) => [-0.7, 0.6].map((z) => slab([0.09, 2.6, 0.09], [x, 1.3, z], PAL.teal))), slab([3.2, 0.08, 1.7], [0, 2.9, -0.05], PAL.roof, 0.05, [0.08, 0, 0]), slab([2.5, 0.62, 0.07], [0, 2.62, 0.66], PAL.teal), slab([2.8, 1.5, 0.05], [0, 1.6, -0.72], PAL.wood, 0.08), box([2.4, 0.08, 0.42], [0, 0.48, -0.4], PAL.woodPale), slab([0.1, 0.46, 0.36], [-0.9, 0.23, -0.4], IRON), slab([0.1, 0.46, 0.36], [0.9, 0.23, -0.4], IRON),
];

export function createCity(root: Group, nearby: Nearby, colliders: Colliders, lamps: Lamps, glow: MeshStandardMaterial): { spots: CitySpots; signs: readonly SignSpec[] } {
  const c = new CityBuilder(colliders, lamps), S = Math.PI, south = -22, north = -37.9;
  const feed: Place = { x: 657, z: south, yaw: S }, gear: Place = { x: 669.6, z: south, yaw: S }, fish: Place = { x: 692, z: south, yaw: S };
  const hall: Place = { x: 707.3, z: south, yaw: S }, portal: Place = { x: 708.9, z: -51.3, yaw: -S / 2 }, bulk: Place = { x: 730.8, z: -38.2, yaw: 0 }, caja: Place = { x: 651.1, z: -51.3, yaw: S / 2 };
  c.house({ x: 646.4, z: south, yaw: S, w: 8.4, paint: "blue", roof: "tile" });
  c.house({ ...feed, w: 12, depth: 9, paint: "ochre", roof: "tile", shop: { sign: "El Costal", small: "FORRAJES Y ALEVINES" } });
  c.house({ ...gear, w: 9.6, depth: 9, paint: "yellow", floors: 2, shop: { sign: "El Anzuelo", small: "FERRETERÍA Y PESCA" } });
  c.house({ x: 680.2, z: south, yaw: S, w: 9.8, floors: 2, paint: "rose", roof: "tile" });
  c.house({ ...fish, w: 10.4, depth: 9, paint: "white", shop: { sign: "La Perla", small: "PESCADERÍA. COMPRAMOS SU COSECHA" } });
  for (const [x, w, floors, name, roof] of [[721.6, 8.6, 1, "lilac", "flat"], [730.4, 8.4, 1, "cream", "tile"], [738.6, 7.4, 2, "blue", "flat"]] as const) c.house({ x, z: south, yaw: S, w, floors, paint: name, roof });
  for (const [z, w, floors, name, roof] of [[-42.4, 8.6, 2, "lilac", "flat"], [-60.2, 8.6, 2, "green", "tile"], [-69, 8.6, 1, "terracotta", "flat"]] as const) c.house({ x: 651.1, z, yaw: S / 2, w, depth: 7.4, floors, paint: name, roof });
  for (const [z, w, floors, name, roof] of [[-42.4, 8.6, 1, "cream", "tile"], [-60.2, 8.6, 1, "ochre", "flat"], [-69, 8.6, 2, "rose", "tile"]] as const) c.house({ x: 708.9, z, yaw: -S / 2, w, floors, paint: name, roof });
  for (const [x, w, floors, name, roof] of [[648.6, 9.2, 1, "yellow", "tile"], [657.4, 7.8, 2, "terracotta", "tile"], [702.6, 7.8, 2, "cream", "flat"], [711.4, 9.2, 1, "green", "tile"]] as const) c.house({ x, z: -82.4, yaw: 0, w, floors, paint: name, roof });
  c.house({ ...caja, w: 8.8, depth: 7.4, paint: "white", roof: "tile", shop: { sign: "Caja Popular", small: "PRÉSTAMOS Y TRÁMITES" } });
  office(c, caja); capitalRoad(c);
  feedStore(c, feed); gearStore(c, gear); fishStore(c, fish);
  marketHall(c, hall); restaurant(c, portal); central(c, bulk);
  church(c); kiosk(c); station(c); workshop(c);

  for (const [x, z] of [[665.5, -39], [665.5, -53], [665.5, -67.5], [694.5, -39], [694.5, -53], [694.5, -67.5], [673, -67.5], [687, -67.5], [673, -39], [687, -39]] as const) c.tree(x, z, rand(0.95, 1.1), true);
  for (const [x, z, yaw] of [[669, -44, S / 4], [691, -44, -S / 4], [669, -62, (3 * S) / 4], [691, -62, (-3 * S) / 4], [680, -44.5, 0], [680, -61.8, S]] as const) c.bench({ x, z, yaw: yaw + (z > -50 ? S : S) });
  for (const [x, z] of [[664, -36.4], [680, -36.4], [696, -36.4], [664, -70.4], [696, -70.4], [650, -23.8], [663.4, -23.8], [675.2, -23.8], [686.2, -23.8], [698, -23.8], [716.8, -23.8], [718.4, -36.2], [735, -23.8], [671, -79.8], [689, -79.8], [652.6, -47], [652.6, -64.6], [707.4, -47], [707.4, -64.6], [644.8, -36.2]] as const) c.lampPost(x, z);
  for (const x of [655, 667, 683, 697, 712]) bunting(c, x, south, x > 661 && x < 699 ? -36.4 : north);
  fruitCart(c, { x: 673.6, z: -36.9, yaw: 0.1 });
  const stop: Place = { x: 648.4, z: -37.5, yaw: 0 };
  busStop(c, stop);
  // Jacarandas y árboles en los patios de atrás
  for (let i = 0; i < 46; i++) { const back = i % 3 === 0, x = rand(612, 750), z = back ? rand(-108, -98) : rand(-9, 0.5); if (!(back && Math.abs(x - 680) < 12) && !(x < 640 && !back)) c.tree(x, z, rand(0.8, 1.2), false); }
  c.build(root, nearby, glow);

  const front = (at: Place, lx: number, lz: number): Place => ({ ...fromLocal(at, lx, lz), yaw: at.yaw });
  return {
    signs: c.signs,
    spots: {
      shops: {
        feed: { ...front(feed, 0, -0.9), name: "Forrajera El Costal", reach: 2.3 }, gear: { ...front(gear, 0, -1), name: "Ferretería El Anzuelo", reach: 2.2 }, fish: { ...front(fish, 0, -0.5), name: "Pescadería La Perla", reach: 2.4 },
        fuel: { x: 629, z: -16.8, yaw: 0, name: "Gasolinera San Jacinto", reach: 5.2 }, dealer: { x: 621, z: -57, yaw: 0, name: "Vehículos Robles", reach: 2.6 },
        market: { ...front(hall, STALL.x, STALL.z + 1.7), name: "Mercado municipal", reach: 2.2 }, portal: { ...front(portal, 0, -0.9), name: "Restaurante El Portal", reach: 2.2 }, central: { ...front(bulk, -1, -2.6), name: "Central de Abastos", reach: 3 },
        office: { ...front(caja, 0, -0.9), name: "Caja Popular", reach: 2.2 }, fonda: { ...front(FONDA, 0, -0.9), name: "Fonda El Encinal", reach: 2.3 }, capital: { x: 735, z: CITY.streetZ, yaw: S / 2, name: "Carretera a la capital", reach: 5.5 },
      },
      keepers: { feed: front(feed, 0.4, -2.4), gear: front(gear, 0.3, -2.5), fish: front(fish, -0.6, -2.5), fuel: { x: 629, z: -15.7, yaw: S }, dealer: { x: 621, z: -58.9, yaw: 0 }, market: front(hall, STALL.x + 0.5, STALL.z - 1.05), portal: front(portal, 0.5, -2.55), central: front(bulk, -1, -4.75), office: front(caja, 1.4, -2.7), fonda: front(FONDA, 0, -2.7) },
      stall: front(hall, STALL.x, STALL.z), vendors: [front(hall, 5.2, -7.75), front(hall, 5.9, -4.05), front(hall, 0.9, -5.05)],
      bus: { x: 648.4, z: -36, yaw: 0 }, delivery: { x: 639, z: -44, yaw: 0 },
      display: { motorcycle: { x: 625.4, z: -56.2, yaw: 0.6 }, pickup: { x: 632, z: -49.4, yaw: 0.45 }, truck: { x: 621.6, z: -48.9, yaw: S / 2 }, reefer: { x: 621.6, z: -45.4, yaw: S / 2 }, livehaul: { x: 621.6, z: -41.9, yaw: S / 2 } },
    },
  };
}
