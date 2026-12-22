import { BoxGeometry, ExtrudeGeometry, Group, IcosahedronGeometry, InstancedMesh, Object3D, Shape } from "three";
import type { BufferGeometry, Color, Object3D as Root } from "three";
import { species } from "@aqua/content";
import type { StallView } from "@aqua/sim";
import { fishGeometry } from "../fishing/fish-model.ts";
import { beam, box, cylinder, jitter, matteMaterial, paint, rand, solid } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";
import { counter, FLOOR, hex, IRON, local, slab, V } from "./city-kit.ts";
import type { CityBuilder, Place } from "./city-kit.ts";
import { crateGeometry, sackGeometry } from "./farm-models.ts";

const STONE = hex("#c9b08c"), LIME = hex("#e2cfa3"), BRICK = hex("#9c4a33"), TILE = hex("#cfe0de"), BLUE = hex("#3f7a86"), GREEN = hex("#3b6b52");
/** El puesto del jugador, dentro del mercado. */
export const STALL = { x: -4.9, z: -6.3 } as const;

/** Muro con vanos en arco, de una sola pieza. */
function arcade(width: number, height: number, openings: readonly number[], w: number, spring: number, depth: number): BufferGeometry {
  const wall = new Shape().moveTo(-width / 2, 0);
  for (const x of openings) { wall.lineTo(x - w / 2, 0); wall.lineTo(x - w / 2, spring); wall.absarc(x, spring, w / 2, Math.PI, 0, true); wall.lineTo(x + w / 2, 0); }
  wall.lineTo(width / 2, 0).lineTo(width / 2, height).lineTo(-width / 2, height).closePath();
  return new ExtrudeGeometry(wall, { depth, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -depth);
}
const pile = (p: BufferGeometry[], kinds: readonly Color[], x: number, y: number, z: number, w: number, d: number, n: number, r = 0.06): void => {
  for (let i = 0; i < n; i++) { const u = rand(-1, 1), v = rand(-1, 1); p.push(paint(new IcosahedronGeometry(r * rand(0.85, 1.15), 0).translate(x + (u * w) / 2, y + (1 - Math.max(Math.abs(u), Math.abs(v))) * r * 2.6, z + (v * d) / 2), kinds[i % kinds.length] as Color, 0.12)); }
};
/** Lona a rayas sobre dos aguas, sostenida por cuatro tubos. */
function awning(p: BufferGeometry[], x: number, z: number, w: number, d: number, tone: Color): void {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.push(cylinder(0.025, 0.025, 2.35, 6, [x + (sx * w) / 2, 1.17, z + (sz * d) / 2], IRON));
  const n = Math.round(w / 0.36);
  for (let i = 0; i < n; i++) {
    const at = x - w / 2 + ((i + 0.5) * w) / n, color = i % 2 ? PAL.cream : tone;
    for (const s of [-1, 1]) p.push(slab([w / n, 0.025, d / 2 + 0.2], [at, 2.5, z + s * (d / 4 + 0.03)], color, 0.03, [s * 0.26, 0, 0]), slab([w / n, 0.17, 0.02], [at, 2.29, z + s * (d / 2 + 0.12)], color));
  }
}
const lampShade = (p: BufferGeometry[], c: CityBuilder, at: Place, x: number, top: number, y: number, z: number, tone = GREEN): void => {
  p.push(cylinder(0.012, 0.012, top - y, 4, [x, (top + y) / 2, z], IRON), cylinder(0.08, 0.3, 0.2, 12, [x, y, z], tone));
  c.glass(at, [new IcosahedronGeometry(0.11, 1).translate(x, y - 0.1, z)]);
};

/** Mercado municipal: arquería de cantera, armadura de madera y puestos. */
export function marketHall(c: CityBuilder, at: Place): void {
  const p: BufferGeometry[] = [], w = 19, depth = 11, h = 4.9, bays = [-7.2, -3.6, 0, 3.6, 7.2], ridge = 7.1;
  p.push(paint(arcade(w, h, bays, 2.7, 2.35, 0.55), LIME, 0.03));
  for (const x of [-9, -5.4, -1.8, 1.8, 5.4, 9]) p.push(slab([0.62, 0.9, 0.72], [x, 0.45, -0.24], BRICK), slab([0.5, 0.22, 0.68], [x, 2.35, -0.24], STONE));
  for (const x of bays) for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI; p.push(slab([0.3, 0.16, 0.12], [x + Math.cos(a) * 1.44, 2.35 + Math.sin(a) * 1.44, 0.03], i % 2 ? STONE : BRICK, 0.05, [0, 0, a - Math.PI / 2])); }
  p.push(slab([w + 0.3, 0.24, 0.8], [0, h + 0.02, -0.22], STONE), slab([7.4, 1.1, 0.5], [0, h + 0.6, -0.25], LIME), slab([7.7, 0.16, 0.66], [0, h + 1.2, -0.25], STONE));
  c.sign(at, 0, h + 0.6, 0.03, { text: "Mercado municipal", small: "SAN JACINTO, 1928", width: 6.8, height: 0.92, background: "#9c4a33", ink: "#f6ead0", border: "#e0bd68" });
  // Muros y piso ajedrezado
  p.push(slab([0.35, h, depth - 0.5], [-w / 2 + 0.17, h / 2, -depth / 2 - 0.25], LIME), slab([0.35, h, depth - 0.5], [w / 2 - 0.17, h / 2, -depth / 2 - 0.25], LIME), slab([w, h, 0.35], [0, h / 2, -depth], LIME));
  p.push(slab([w - 0.7, 1.35, 0.05], [0, 0.68, -depth + 0.2], BLUE, 0.05), slab([w - 0.7, 0.1, 0.09], [0, 1.4, -depth + 0.21], PAL.cream));
  for (const s of [-1, 1]) p.push(slab([0.05, 1.35, depth - 1], [s * (w / 2 - 0.37), 0.68, -depth / 2 - 0.2], BLUE, 0.05), slab([0.09, 0.1, depth - 1], [s * (w / 2 - 0.38), 1.4, -depth / 2 - 0.2], PAL.cream));
  for (let i = 0; i < 18; i++) for (let k = 0; k < 10; k++) p.push(slab([1.02, 0.02, 1.02], [-w / 2 + 0.86 + i * 1.017, 0.012, -0.85 - k * 1.017], (i + k) % 2 ? hex("#b9a88a") : hex("#8f5240"), 0.05));
  // Armadura y techo de lámina con dos tiras de tragaluz
  for (let i = 0; i < 5; i++) { const x = -7.6 + i * 3.8; p.push(box([0.16, 0.22, depth - 0.3], [x, h, -depth / 2], PAL.trunk), box([0.14, ridge - h, 0.14], [x, (h + ridge) / 2, -depth / 2], PAL.trunk)); for (const s of [-1, 1]) p.push(beam(V(x, h + 0.05, -depth / 2 + s * (depth / 2 - 0.2)), V(x, ridge - 0.05, -depth / 2), 0.09, 0.09, PAL.trunk, 5), beam(V(x, h + 0.1, -depth / 2 + s * 0.2), V(x, h + 1.15, -depth / 2 + s * 2.6), 0.06, 0.06, PAL.trunk, 4)); }
  const run = depth / 2 + 0.5, tilt = Math.atan2(ridge - h, run), slope = Math.hypot(run, ridge - h);
  for (let i = 0; i < 38; i++) for (const s of [-1, 1]) {
    const x = -w / 2 + 0.25 + i * 0.5, sky = i % 13 === 6, y = (h + ridge) / 2 + 0.12, z = -depth / 2 + s * (run / 2);
    if (sky) c.glass(at, [new BoxGeometry(0.52, 0.05, slope).rotateX(s * tilt).translate(x, y + 0.02, z)]);
    else p.push(slab([0.5, 0.05, slope], [x, y + (i % 2) * 0.03, z], PAL.roof.clone().lerp(PAL.metal, rand(0, 0.3)), 0.05, [s * tilt, 0, 0]));
  }
  p.push(slab([w, 0.1, 0.5], [0, ridge + 0.2, -depth / 2], BRICK));
  for (const s of [-1, 1]) { const gable = new Shape().moveTo(-depth / 2, 0).lineTo(depth / 2, 0).lineTo(0, ridge - h).closePath(); p.push(paint(new ExtrudeGeometry(gable, { depth: 0.3, bevelEnabled: false }).rotateY(Math.PI / 2).translate(s > 0 ? w / 2 - 0.33 : -w / 2 + 0.03, h, -depth / 2), LIME, 0.03)); }

  // Puesto del jugador: mesa de azulejo, báscula colgante y lona
  const s = STALL;
  p.push(slab([3.4, 0.82, 0.9], [s.x, 0.41, s.z], TILE), slab([3.5, 0.05, 1], [s.x, 0.85, s.z], PAL.metal), slab([3.4, 0.1, 0.04], [s.x, 0.92, s.z + 0.48], PAL.metal));
  for (let i = 0; i < 7; i++) p.push(slab([0.44, 0.3, 0.02], [s.x - 1.44 + i * 0.48, 0.5, s.z + 0.46], i % 2 ? BLUE : PAL.cream, 0.05));
  awning(p, s.x, s.z - 0.35, 3.7, 2.2, BLUE);
  p.push(cylinder(0.01, 0.01, 0.55, 4, [s.x + 1.35, 2.05, s.z], IRON), cylinder(0.14, 0.14, 0.07, 12, [s.x + 1.35, 1.72, s.z], PAL.cream, [Math.PI / 2, 0, 0]), cylinder(0.22, 0.15, 0.07, 12, [s.x + 1.35, 1.32, s.z], PAL.metal), ...[-1, 1].map((k) => beam(V(s.x + 1.35, 1.66, s.z), V(s.x + 1.35 + k * 0.18, 1.35, s.z), 0.005, 0.005, IRON, 3)));
  p.push(slab([0.7, 0.75, 0.5], [s.x - 1.5, 0.38, s.z - 1.5], PAL.teal), slab([0.74, 0.08, 0.54], [s.x - 1.5, 0.78, s.z - 1.5], PAL.cream));
  c.sign(at, s.x, 2.72, s.z + 0.86, { text: "Puesto 7", small: "PESCADO DE GRANJA", width: 2.2, height: 0.62, background: "#2f5470", ink: "#f6ead0", border: "#cfe0de" });
  p.push(slab([2.3, 0.7, 0.04], [s.x, 2.72, s.z + 0.83], PAL.trunk));
  // Verduras, flores y ollas
  for (const [x, z, tone] of [[5.6, -6.6, BRICK], [5.6, -2.9, GREEN], [0.4, -8.7, hex("#b0637c")]] as const) {
    awning(p, x, z - 0.2, 3.5, 2, tone);
    for (let i = 0; i < 3; i++) p.push(box([3.2, 0.06, 0.42], [x, 0.5 + i * 0.17, z + 0.45 - i * 0.42], PAL.woodPale), box([3.2, 0.12, 0.03], [x, 0.55 + i * 0.17, z + 0.66 - i * 0.42], PAL.wood));
    for (const k of [-1.5, 1.5]) p.push(box([0.08, 0.8, 1.2], [x + k, 0.4, z], PAL.wood));
    c.block(at, x, z, 1.8, 0.85);
  }
  const crops = [[PAL.red, hex("#c2452e")], [hex("#7fa04a"), hex("#5d8a3c")], [hex("#d88a2a"), hex("#e2a13c")], [hex("#6b3a55"), hex("#54304a")], [hex("#e0c64a"), hex("#d3b53a")], [hex("#8b5a34"), hex("#a06a3e")]] as const;
  for (const [x, z, shift] of [[5.6, -6.6, 0], [5.6, -2.9, 2]] as const) for (let row = 0; row < 3; row++) for (let k = 0; k < 4; k++) pile(p, crops[(row * 2 + k + shift) % 6] ?? [PAL.red], x - 1.15 + k * 0.77, 0.58 + row * 0.17, z + 0.45 - row * 0.42, 0.6, 0.3, 13);
  for (let row = 0; row < 3; row++) for (let k = 0; k < 7; k++) {
    const x = 0.4 - 1.35 + k * 0.45, y = 0.53 + row * 0.17, z = -8.25 - row * 0.42, tone = [PAL.red, hex("#d77a9b"), PAL.cream, PAL.straw, hex("#8a6aa8")][(k + row * 2) % 5] as Color;
    p.push(cylinder(0.11, 0.08, 0.2, 8, [x, y + 0.1, z], k % 2 ? PAL.metal : BRICK), paint(jitter(new IcosahedronGeometry(0.16, 0), 0.03).translate(x, y + 0.3, z), PAL.leafA, 0.1));
    for (let i = 0; i < 6; i++) p.push(paint(new IcosahedronGeometry(0.05, 0).translate(x + rand(-0.13, 0.13), y + 0.4 + rand(-0.03, 0.09), z + rand(-0.12, 0.12)), tone, 0.12));
  }
  // Cocina económica con su barra y bancos
  p.push(slab([2.6, 0.95, 0.6], [-4.9, 0.47, -2.5], BRICK), box([2.8, 0.07, 0.8], [-4.9, 0.98, -2.5], PAL.woodPale));
  for (let i = 0; i < 3; i++) { p.push(cylinder(0.16, 0.16, 0.05, 10, [-5.8 + i * 0.9, 0.62, -1.75], PAL.red), cylinder(0.03, 0.05, 0.6, 6, [-5.8 + i * 0.9, 0.3, -1.75], IRON), cylinder(0.19, 0.16, 0.26, 12, [-5.7 + i * 0.75, 1.15, -2.6], [PAL.teal, BRICK, IRON][i] as Color), cylinder(0.2, 0.2, 0.03, 12, [-5.7 + i * 0.75, 1.3, -2.6], PAL.metal)); c.block(at, -5.8 + i * 0.9, -1.75, 0.18, 0.18); }
  c.sign(at, -4.9, 0.52, -2.19, { text: "Caldo de pescado", width: 2.2, height: 0.42, background: "#e0bd68", ink: "#5b2a1c" });
  // Costales, huacales y papel picado
  for (let i = 0; i < 3; i++) p.push(local(sackGeometry(), 8.3, 0.03 + i * 0.19, -9.7, 0.2 * i), local(crateGeometry("tilapia"), -8.5, 0.02 + i * 0.29, -9.8, 0.1 * i));
  const colors = [PAL.red, PAL.straw, BLUE, hex("#d77a9b"), PAL.leafA];
  for (const z of [-3.6, -7.6]) for (let i = 0; i < 34; i++) { const t = i / 33, y = 4.45 - Math.sin(t * Math.PI * 3) ** 2 * 0.4; p.push(slab([0.42, 0.34, 0.012], [-w / 2 + 0.7 + t * (w - 1.4), y, z], colors[i % 5] as Color)); }
  for (const x of [-4.9, 0.4, 5.6]) lampShade(p, c, at, x, h, 3.35, -4.9);
  c.add(at, p);

  for (const x of [-9, -5.4, -1.8, 1.8, 5.4, 9]) c.block(at, x, -0.27, 0.34, 0.34);
  c.block(at, -w / 2 + 0.17, -depth / 2, 0.2, depth / 2, h); c.block(at, w / 2 - 0.17, -depth / 2, 0.2, depth / 2, h); c.block(at, 0, -depth, w / 2, 0.2, h);
  c.block(at, s.x, s.z, 1.75, 0.52); c.block(at, s.x - 1.5, s.z - 1.5, 0.38, 0.28); c.block(at, -4.9, -2.5, 1.4, 0.42); c.block(at, 8.3, -9.7, 0.4, 0.3); c.block(at, -8.5, -9.8, 0.45, 0.3);
  for (const [x, z] of [[-4.9, -4.9], [0.4, -4.9], [5.6, -4.9]] as const) { const q = worldOf(at, x, z); c.lamps.add(V(q.x, FLOOR + 3.1, q.z), 11, "#ffe0ae", 1.1); }
}

const worldOf = (at: Place, x: number, z: number): { x: number; z: number } => ({ x: at.x + x * Math.cos(at.yaw) + z * Math.sin(at.yaw), z: at.z - x * Math.sin(at.yaw) + z * Math.cos(at.yaw) });

function diningTable(c: CityBuilder, at: Place, p: BufferGeometry[], x: number, z: number, shade: Color | null): void {
  p.push(cylinder(0.46, 0.46, 0.04, 12, [x, 0.74, z], PAL.woodPale), cylinder(0.47, 0.5, 0.16, 12, [x, 0.67, z], shade ?? BRICK), cylinder(0.04, 0.04, 0.7, 6, [x, 0.36, z], IRON), cylinder(0.24, 0.28, 0.04, 10, [x, 0.04, z], IRON));
  p.push(cylinder(0.14, 0.11, 0.025, 12, [x - 0.18, 0.78, z + 0.1], PAL.cream), paint(fishGeometry("tilapia").clone().scale(0.3, 0.3, 0.3).rotateX(Math.PI / 2).translate(x - 0.18, 0.81, z + 0.1), PAL.leather, 0.1), cylinder(0.035, 0.03, 0.12, 8, [x + 0.12, 0.82, z - 0.12], BLUE), cylinder(0.05, 0.05, 0.05, 8, [x + 0.2, 0.79, z + 0.1], PAL.red));
  for (const s of [-1, 1]) { const cx = x + s * 0.78; p.push(box([0.4, 0.05, 0.4], [cx, 0.45, z], PAL.straw), box([0.05, 0.5, 0.4], [cx + s * 0.19, 0.72, z], GREEN)); for (const a of [-1, 1]) for (const b of [-1, 1]) p.push(box([0.04, 0.45, 0.04], [cx + a * 0.16, 0.22, z + b * 0.16], GREEN)); }
  if (shade) { p.push(cylinder(0.025, 0.025, 2.3, 6, [x, 1.2, z], PAL.woodPale), cylinder(0.05, 1.15, 0.42, 8, [x, 2.4, z], shade)); }
  c.block(at, x, z, 0.98, 0.42);
}

/** Restaurante de la plaza: dos mesas en la banqueta, barra con pase a la cocina y comedor. */
export function restaurant(c: CityBuilder, at: Place): void {
  c.house({ ...at, w: 8.8, depth: 9, floors: 2, paint: "blue", shop: { sign: "El Portal", small: "COCINA DE RÍO Y GRANJA" } });
  const p: BufferGeometry[] = [...counter(3.6, -1.95, hex("#6d3524"))];
  // Cocina detrás de la barra: azulejo, repisa de platos y campana de cobre
  for (let i = 0; i < 16; i++) for (let k = 0; k < 4; k++) p.push(slab([0.47, 0.47, 0.03], [-3.6 + i * 0.48, 0.95 + k * 0.48, -3.37], (i + k) % 2 ? PAL.cream : hex("#c9893c"), 0.05));
  p.push(slab([5.4, 0.85, 0.5], [0, 0.42, -3.1], BRICK), slab([5.5, 0.05, 0.55], [0, 0.87, -3.1], STONE), cylinder(0.25, 0.75, 0.55, 4, [-1.3, 2.35, -3.1], hex("#b06a3a"), [0, Math.PI / 4, 0]));
  for (const [x, tone] of [[-1.6, IRON], [-1.05, hex("#b06a3a")], [0.5, BRICK]] as const) p.push(cylinder(0.2, 0.17, 0.2, 12, [x, 1.0, -3.1], tone));
  p.push(box([2.2, 0.05, 0.26], [1.8, 1.85, -3.22], PAL.trunk));
  for (let i = 0; i < 7; i++) p.push(cylinder(0.13, 0.13, 0.02, 12, [0.95 + i * 0.28, 2.0, -3.28], i % 2 ? BLUE : PAL.cream, [Math.PI / 2 - 0.15, 0, 0]));
  for (let i = 0; i < 5; i++) p.push(cylinder(0.03, 0.04, 0.26, 8, [-1.4 + i * 0.16, 1.1, -1.95], [GREEN, PAL.leather, hex("#5b2a1c")][i % 3] as Color));
  c.sign(at, -3.25, 1.75, -1.0, { text: "Hoy", small: "MOJARRA, BAGRE Y CARPA", width: 1.2, height: 0.8, background: "#2c3a33", ink: "#f4ecd4", border: "#8a6a3c" }, Math.PI / 2);
  diningTable(c, at, p, 2.6, -0.75, null);
  diningTable(c, at, p, 2.75, 1.55, hex("#b8402e")); diningTable(c, at, p, -2.75, 1.55, hex("#b8402e"));
  // Macetas a los lados de la entrada
  for (const x of [-4.05, 4.05]) p.push(cylinder(0.26, 0.19, 0.42, 9, [x, 0.21, 0.5], BRICK), paint(jitter(new IcosahedronGeometry(0.4, 1), 0.06).scale(1, 1.25, 1).translate(x, 0.8, 0.5), PAL.leafA, 0.12));
  for (const x of [-1.4, 1.4]) lampShade(p, c, at, x, 2.7, 2.15, -1.2, hex("#b06a3a"));
  for (const [x, z] of [[-1.6, -1], [1.8, -1], [0, 1.6]] as const) { const q = worldOf(at, x, z); c.lamps.add(V(q.x, FLOOR + 2.5, q.z), 10, "#ffe0ae", 1.2); }
  c.add(at, p);
  c.block(at, 0, -1.95, 1.9, 0.38);
}

/** Central de abastos: nave de lámina con andenes, tarimas y báscula de piso. */
export function central(c: CityBuilder, at: Place): void {
  const p: BufferGeometry[] = [], w = 24, h = 5.2, open = 9, wall = hex("#cfc8b0"), yellow = hex("#d9a92f");
  p.push(slab([w, h, 0.25], [0, h / 2, -open], wall), slab([0.25, h, open], [-w / 2, h / 2, -open / 2], wall), slab([0.25, h, open], [w / 2, h / 2, -open / 2], wall), slab([w - 0.3, 0.04, open], [0, 0.02, -open / 2], hex("#96918a"), 0.06));
  for (let i = 0; i < 48; i++) { const x = -w / 2 + 0.25 + i * 0.5; if (i % 12 === 6) c.glass(at, [new BoxGeometry(0.5, 0.05, open + 0.6).rotateX(-0.05).translate(x, h + 0.78, -open / 2 + 0.6)]); else p.push(slab([0.5, 0.06, open + 2], [x, h + 0.76 + (i % 2) * 0.03, -open / 2 + 0.6], PAL.metal.clone().lerp(PAL.roof, rand(0, 0.18)), 0.05, [-0.05, 0, 0])); }
  p.push(slab([w - 0.3, 1.3, 0.05], [0, 0.65, -open + 0.15], GREEN, 0.05), slab([w + 0.2, 1, 0.22], [0, h + 0.05, 0.06], GREEN));
  for (const x of [-w / 2, -4, 4, w / 2]) { p.push(slab([0.42, h, 0.42], [x, h / 2, 0], GREEN)); for (let k = 0; k < 4; k++) p.push(slab([0.45, 0.16, 0.45], [x, 0.2 + k * 0.32, 0], k % 2 ? IRON : yellow)); c.block(at, x, 0, 0.26, 0.26); }
  c.sign(at, 0, h + 0.05, 0.19, { text: "Central de Abastos", small: "SOLO MAYOREO, DESDE 80 KILOS", width: 9, height: 0.92, background: "#e4c25a", ink: "#2f4a3a", border: "#2f4a3a" });
  for (const [i, x] of [-8, 0, 8].entries()) c.sign(at, x, 3.9, -open + 0.15, { text: `Bodega ${i + 1}`, width: 2.4, height: 0.6, background: "#d9a92f", ink: "#2c2a22" });
  // Tarimas de costales, huacales de fruta y cajas de pescado
  const pallet = (x: number, z: number): void => { for (let i = 0; i < 5; i++) p.push(box([1.3, 0.03, 0.17], [x, 0.14, z - 0.44 + i * 0.22], PAL.woodPale)); for (const k of [-0.45, 0, 0.45]) p.push(box([1.25, 0.09, 0.09], [x, 0.08, z + k], PAL.wood)); c.block(at, x, z, 0.72, 0.58); };
  for (const [x, z, n] of [[-10.6, -7.9, 6], [-9, -7.9, 5], [-10.6, -6.4, 4]] as const) { pallet(x, z); for (let k = 0; k < n; k++) for (const s of [-1, 1]) p.push(local(sackGeometry(), x + (k % 2 ? s * 0.24 : s * 0.33), 0.16 + k * 0.19, z + (k % 2 ? 0 : 0), k % 2 ? Math.PI / 2 : 0.04 * s)); }
  for (const [x, z, n] of [[9, -7.9, 4], [10.5, -7.9, 5], [10.5, -6.3, 3]] as const) { pallet(x, z); for (let k = 0; k < n; k++) p.push(local(crateGeometry(["tilapia", "catfish", "carp"][(k + Math.round(x)) % 3] ?? "tilapia"), x, 0.17 + k * 0.29, z, 0.04 * (k - 2), 1.15)); }
  for (const [x, z] of [[-6.6, -8], [-5.2, -8], [-5.2, -6.5], [6, -8]] as const) { pallet(x, z); const tone = [[hex("#d88a2a")], [PAL.red], [hex("#7fa04a")], [hex("#e0c64a")]][Math.round(x + 7) % 4] as Color[]; for (let k = 0; k < 3; k++) { for (const s of [-1, 1]) p.push(box([1.2, 0.26, 0.03], [x, 0.3 + k * 0.32, z + s * 0.45], PAL.woodPale), box([0.03, 0.26, 0.9], [x + s * 0.6, 0.3 + k * 0.32, z], PAL.wood)); p.push(box([1.18, 0.04, 0.88], [x, 0.36 + k * 0.32, z], PAL.wood)); } pile(p, tone, x, 1.02, z, 1.05, 0.75, 34, 0.075); }
  // Báscula de piso, escritorio y diablito
  p.push(slab([1.5, 0.1, 1.3], [-1, 0.08, -3.4], PAL.metal), slab([1.6, 0.04, 1.4], [-1, 0.05, -3.4], yellow), slab([0.1, 1.35, 0.1], [-0.1, 0.72, -4.05], IRON), slab([0.5, 0.34, 0.14], [-0.1, 1.45, -4.05], GREEN), slab([0.4, 0.2, 0.02], [-0.1, 1.46, -3.97], hex("#cfe0c4")));
  p.push(...counter(2.2, -4.55, hex("#6b5a3c")).map((g) => g.translate(-2.6, 0, 0)), slab([0.34, 0.03, 0.26], [-2.5, 1.0, -4.5], PAL.cream), slab([0.24, 0.12, 0.2], [-3.1, 1.03, -4.55], IRON));
  p.push(beam(V(3, 0.12, -4.6), V(3, 1.35, -5), 0.025, 0.025, PAL.red, 5), beam(V(3.4, 0.12, -4.6), V(3.4, 1.35, -5), 0.025, 0.025, PAL.red, 5), box([0.5, 0.03, 0.3], [3.2, 0.06, -4.45], IRON), beam(V(3, 1.35, -5), V(3.4, 1.35, -5), 0.025, 0.025, PAL.red, 5), ...[2.92, 3.48].map((x) => cylinder(0.14, 0.14, 0.06, 12, [x, 0.14, -4.7], IRON, [0, 0, Math.PI / 2])));
  for (let i = 0; i < 4; i++) p.push(cylinder(0.05, 0.05, 0.02, 6, [-w / 2 + 1.5, 0.05, -1 - i], yellow));
  for (const x of [-8, 0, 8]) lampShade(p, c, at, x, h + 0.3, 3.7, -4.4);
  c.add(at, p);
  c.block(at, 0, -open, w / 2, 0.2, h); c.block(at, -w / 2, -open / 2, 0.2, open / 2, h); c.block(at, w / 2, -open / 2, 0.2, open / 2, h);
  c.block(at, -2.6, -4.55, 1.2, 0.36); c.block(at, -0.1, -4.05, 0.28, 0.12); c.block(at, 3.2, -4.75, 0.35, 0.35);
  for (const x of [-8, 0, 8]) { const q = worldOf(at, x, -4.4); c.lamps.add(V(q.x, FLOOR + 3.5, q.z), 15, "#ffe0ae", 1.9); }
}

const SHOWN = 26;
/** Lo que hay sobre la mesa del puesto: hielo y tantos peces como kilos quedan. */
export class StallScene {
  readonly #root = new Group();
  readonly #ice: Root;
  readonly #fish = new Map<string, InstancedMesh>();
  readonly #dummy = new Object3D();
  #key = "";

  constructor(scene: Root, at: Place) {
    const ice: BufferGeometry[] = [];
    for (let i = 0; i < 90; i++) ice.push(paint(jitter(new IcosahedronGeometry(0.06, 0), 0.012).translate(rand(-1.62, 1.0), 0.02, rand(-0.42, 0.4)), PAL.cream.clone().lerp(hex("#bcd8e2"), rand(0.2, 0.9)), 0.05));
    this.#ice = solid(ice);
    this.#root.add(this.#ice);
    this.#root.position.set(at.x, FLOOR + 0.88, at.z);
    this.#root.rotation.y = at.yaw;
    scene.add(this.#root);
  }

  update(stall: StallView | null, visible: boolean): void {
    this.#root.visible = visible && stall !== null;
    if (!stall || !visible) return;
    const kilos = new Map<string, number>();
    for (const c of stall.crates) kilos.set(c.speciesId, (kilos.get(c.speciesId) ?? 0) + c.kg);
    const wanted = [...kilos].map(([id, kg]) => [id, Math.max(1, Math.round((kg / 60) * SHOWN))] as const), key = wanted.map(([id, n]) => `${id}${n}`).join();
    if (key === this.#key) return;
    this.#key = key;
    for (const mesh of this.#fish.values()) mesh.count = 0;
    let slot = 0;
    for (const [id, n] of wanted) {
      let mesh = this.#fish.get(id);
      if (!mesh) { const long = species.find((s) => s.id === id)?.farm ? 0.62 : 0.5; mesh = new InstancedMesh(fishGeometry(id).clone().scale(long, long, long).rotateX(Math.PI / 2), matteMaterial, SHOWN); mesh.castShadow = true; mesh.layers.mask = this.#root.layers.mask; this.#fish.set(id, mesh); this.#root.add(mesh); }
      let k = 0;
      for (; k < n && slot < SHOWN; k++, slot++) {
        this.#dummy.position.set(-1.5 + (slot % 13) * 0.2, 0.08 + Math.floor(slot / 13) * 0.02, slot < 13 ? 0.18 : -0.2);
        this.#dummy.rotation.set(0, Math.PI / 2 + ((slot * 37) % 10) * 0.03 - 0.15, 0);
        this.#dummy.updateMatrix();
        mesh.setMatrixAt(k, this.#dummy.matrix);
      }
      mesh.count = k;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }
}
