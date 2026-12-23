import { BoxGeometry, Color, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Object3D, TorusGeometry, Vector3 } from "three";
import type { BufferGeometry } from "three";
import { made } from "../render/finish.ts";
import { beam, box, cylinder, paint, solid } from "../render/geometry.ts";
import type { Vec3 } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";
import { extrude, profile } from "../world/farm-models.ts";
import { carWheel } from "./models.ts";
import type { VehicleModel, Wheel } from "./models.ts";

const V = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z), hex = (c: string): Color => new Color(c);
const STEEL = made(hex("#9aa4a6"), "metal"), BLACK = hex("#2b2b2d"), CHROME = made(hex("#c9ced0"), "metal"), AMBER = hex("#e08a2c");
const slab = (size: Vec3, at: Vec3, color: Color, rot: Vec3 = [0, 0, 0]): BufferGeometry => paint(new BoxGeometry(...size).rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]).translate(...at), color, 0.04);
const point = (parent: Object3D, x: number, y: number, z: number): Object3D => { const o = new Object3D(); o.position.set(x, y, z); parent.add(o); return o; };

export type TruckId = "truck" | "reefer" | "livehaul";
export const isTruck = (id: string): id is TruckId => id === "truck" || id === "reefer" || id === "livehaul";
/** Piso de la caja y largo útil, en metros desde el eje trasero de la carrocería. */
export const BED = { y: 1.12, from: -3.5, to: 0.95, half: 1.08 } as const;
const LOOK: Readonly<Record<TruckId, { readonly cab: Color; readonly band: Color }>> = { truck: { cab: made(hex("#b4532f"), "gloss"), band: hex("#e3d2a6") }, reefer: { cab: made(hex("#e6e2d6"), "gloss"), band: hex("#2f6f86") }, livehaul: { cab: made(hex("#2f6d5c"), "gloss"), band: hex("#e3d7bb") } };

/** Redilas de madera con sus fierros: abiertas por arriba para ver la carga. */
function stakeBed(p: BufferGeometry[]): void {
  const { y, from, to, half } = BED, mid = (from + to) / 2, long = to - from;
  for (let i = 0; i < 7; i++) p.push(box([long, 0.05, 0.3], [mid, y - 0.03, -half + 0.16 + i * 0.307], PAL.wood.clone().lerp(PAL.woodPale, (i % 3) * 0.35)));
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) p.push(slab([0.07, 1.32, 0.05], [from + 0.05 + (i * (long - 0.1)) / 5, y + 0.6, s * half], BLACK));
    for (let k = 0; k < 5; k++) p.push(box([long, 0.17, 0.035], [mid, y + 0.13 + k * 0.27, s * (half - 0.03)], PAL.woodPale.clone().multiplyScalar(0.86 + (k % 2) * 0.14)));
  }
  for (const x of [from, to]) for (let k = 0; k < 5; k++) p.push(box([0.035, 0.17, half * 2 - 0.06], [x, y + 0.13 + k * 0.27, 0], PAL.woodPale.clone().multiplyScalar(0.84 + (k % 2) * 0.12)));
  p.push(slab([0.06, 1.75, half * 2], [to + 0.08, y + 0.8, 0], BLACK), slab([0.5, 0.05, half * 2 - 0.1], [to - 0.12, y + 1.68, 0], BLACK));
}

/** Caja aislada con equipo de frío, puertas dobles y franja de color. */
function coldBox(p: BufferGeometry[], band: Color): void {
  const { y, from, to, half } = BED, mid = (from + to) / 2, long = to - from, h = 2.02, white = made(hex("#e9e7df"), "gloss"), wide = half + 0.07;
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) p.push(slab([long / 5 - 0.012, h, 0.07], [from + (i + 0.5) * (long / 5), y + h / 2, s * wide], white));
  p.push(slab([long, 0.09, wide * 2 + 0.07], [mid, y + h, 0], white.clone().multiplyScalar(0.96)), slab([0.08, h, wide * 2], [to, y + h / 2, 0], white), slab([long, 0.1, wide * 2], [mid, y - 0.02, 0], STEEL));
  for (const s of [-1, 1]) {
    p.push(slab([long - 0.2, 0.34, 0.012], [mid, y + 0.62, s * (wide + 0.04)], band), slab([long - 0.2, 0.05, 0.012], [mid, y + 0.86, s * (wide + 0.04)], hex("#d98a3a")), slab([long, 0.07, 0.03], [mid, y + 0.04, s * (wide + 0.045)], STEEL), slab([long, 0.07, 0.03], [mid, y + h - 0.02, s * (wide + 0.045)], STEEL));
    // Copo de nieve
    for (let i = 0; i < 3; i++) p.push(slab([0.62, 0.055, 0.012], [from + 1.1, y + 1.4, s * (wide + 0.04)], band, [0, 0, (i * Math.PI) / 3]));
    p.push(slab([0.07, h - 0.1, wide - 0.03], [from, y + h / 2, (s * wide) / 2], white.clone().multiplyScalar(0.93)), cylinder(0.018, 0.018, h - 0.15, 6, [from - 0.06, y + h / 2, s * 0.16], CHROME), slab([0.05, 0.05, 0.2], [from - 0.07, y + 0.8, s * 0.2], CHROME));
    for (const k of [0.25, 1, 1.75]) p.push(slab([0.03, 0.09, 0.16], [from - 0.045, y + k, s * (wide - 0.09)], STEEL));
  }
  // Equipo de frío sobre la cabina
  p.push(slab([0.52, 0.72, 1.5], [to + 0.3, y + 1.6, 0], white.clone().multiplyScalar(0.9)), slab([0.03, 0.46, 1.2], [to + 0.57, y + 1.6, 0], BLACK));
  for (const s of [-1, 1]) p.push(cylinder(0.2, 0.2, 0.05, 14, [to + 0.58, y + 1.6, s * 0.34], STEEL, [0, 0, Math.PI / 2]), cylinder(0.05, 0.05, 0.07, 8, [to + 0.6, y + 1.6, s * 0.34], BLACK, [0, 0, Math.PI / 2]));
}

/** Cuatro tanques de fibra con tapa, tubería de oxígeno y sus cilindros. */
function tanks(p: BufferGeometry[]): void {
  const { y, from, to, half } = BED, mid = (from + to) / 2, long = to - from, tank = hex("#7fb0b4"), lid = hex("#dfe7dc");
  p.push(slab([long, 0.12, half * 2], [mid, y - 0.05, 0], STEEL));
  for (let i = 0; i < 4; i++) {
    const x = from + 0.55 + i * 0.96;
    p.push(paint(extrude(profile([[-0.42, 0], [-0.45, 0.12], [-0.45, 1.12], [0.45, 1.12], [0.45, 0.12], [0.42, 0]], []), half * 2 - 0.12, 0.05).translate(x, y + 0.02, 0), tank, 0.05), slab([0.94, 0.07, half * 2 - 0.02], [x, y + 1.18, 0], lid), slab([0.6, 0.09, 0.7], [x, y + 1.25, -0.4], lid.clone().multiplyScalar(0.9)), slab([0.3, 0.03, 0.05], [x, y + 1.31, -0.4], BLACK));
    // Mirilla y válvula de descarga
    for (const s of [-1, 1]) p.push(slab([0.26, 0.4, 0.015], [x, y + 0.72, s * (half - 0.045)], hex("#2f6470")), cylinder(0.075, 0.075, 0.16, 9, [x, y + 0.2, s * (half + 0.03)], CHROME, [Math.PI / 2, 0, 0]), slab([0.16, 0.03, 0.03], [x, y + 0.3, s * (half + 0.09)], PAL.red));
  }
  for (const z of [0.36, 0.52]) p.push(cylinder(0.022, 0.022, long - 0.7, 6, [mid - 0.2, y + 1.3, z], z > 0.4 ? hex("#3f8f5a") : CHROME, [0, 0, Math.PI / 2]));
  for (let i = 0; i < 4; i++) { const z = -0.72 + i * 0.48; p.push(cylinder(0.14, 0.14, 1.2, 10, [to - 0.22, y + 0.65, z], hex("#3f8f5a")), cylinder(0.05, 0.13, 0.12, 10, [to - 0.22, y + 1.31, z], hex("#3f8f5a")), cylinder(0.03, 0.03, 0.1, 6, [to - 0.22, y + 1.41, z], CHROME)); }
  p.push(slab([0.04, 0.05, half * 2 - 0.2], [to - 0.06, y + 0.95, 0], BLACK), slab([0.04, 0.05, half * 2 - 0.2], [to - 0.38, y + 0.95, 0], BLACK), slab([0.06, 1.5, half * 2 - 0.1], [to + 0.05, y + 0.7, 0], BLACK));
}

/** Camión de trompa, de tres ejes a la vista: lo que lleva atrás cambia según el oficio. */
export function heavyModel(id: TruckId): VehicleModel {
  const root = new Group(), body = new Group(), p: BufferGeometry[] = [], { cab, band } = LOOK[id], half = 1.05, front = 2.42, rear = -1.95, r = 0.5;
  const turn = (g: BufferGeometry): BufferGeometry => g.rotateY(-Math.PI / 2), arch = 0.6, sill = 0.6;
  // Trompa y piso de la cabina, con el arco de la rueda recortado
  p.push(paint(extrude(profile([[1.12, 0.6], [1.12, 1.42], [2.1, 1.46], [2.24, 1.5], [3.28, 1.4], [3.44, 1.24], [3.46, 0.6]], [front], arch, sill), half * 2 - 0.2, 0.07), cab, 0.04));
  for (const s of [-1, 1]) p.push(paint(extrude(profile([[1.74, 0.62], [1.86, 1.12], [2.2, 1.24], [2.66, 1.24], [2.98, 1.12], [3.1, 0.62]], [front], arch - 0.02, 0.62), 0.26, 0.05).translate(0, 0, s * (half - 0.08)), cab.clone().multiplyScalar(0.92), 0.04));
  p.push(slab([2.2, 0.12, half * 2 - 0.17], [2.2, 1.28, 0], band), slab([1.0, 0.05, 0.1], [2.75, 1.47, 0], band));
  // Cabina hueca: techo, postes, respaldo y tablero
  p.push(paint(extrude(profile([[1.1, 2.36], [1.16, 2.47], [1.92, 2.47], [2.08, 2.36]], []), half * 2 - 0.22, 0.04), cab, 0.04), slab([0.07, 0.98, half * 2 - 0.24], [1.13, 1.88, 0], cab));
  for (const s of [-1, 1]) { const z = s * (half - 0.14); p.push(beam(V(1.13, 1.4, z), V(1.14, 2.4, z), 0.055, 0.055, cab, 5), beam(V(2.22, 1.44, z), V(2.02, 2.4, z), 0.045, 0.045, cab, 5)); }
  p.push(slab([0.34, 0.14, half * 2 - 0.3], [2.05, 1.5, 0], BLACK), slab([0.18, 0.66, half * 2 - 0.36], [1.3, 1.62, 0], PAL.leather, [0, 0, 0.1]), slab([0.5, 0.14, half * 2 - 0.36], [1.5, 1.34, 0], PAL.leather));
  p.push(paint(new TorusGeometry(0.23, 0.018, 5, 16).rotateY(Math.PI / 2).rotateZ(0.75).translate(1.83, 1.62, -0.48), BLACK));
  // Parrilla, defensa, faros, visera y luces de gálibo
  p.push(slab([0.06, 0.62, 1.1], [3.47, 1.0, 0], BLACK), slab([0.2, 0.24, half * 2 + 0.06], [3.52, 0.56, 0], CHROME), slab([0.36, 0.05, half * 2 - 0.26], [2.2, 2.42, 0], cab.clone().multiplyScalar(0.8), [0, 0, -0.2]));
  for (let i = 0; i < 7; i++) p.push(slab([0.03, 0.03, 1.08], [3.51, 0.76 + i * 0.08, 0], CHROME));
  for (const s of [-1, 1]) p.push(slab([0.09, 0.3, 0.32], [3.42, 1.02, s * 0.76], CHROME), slab([0.05, 0.08, 0.22], [3.45, 0.8, s * 0.78], AMBER), cylinder(0.05, 0.05, 0.5, 6, [2.05, 1.72, s * (half + 0.2)], CHROME), slab([0.09, 0.46, 0.26], [2.05, 1.86, s * (half + 0.2)], BLACK), beam(V(2.15, 1.5, s * (half - 0.05)), V(2.05, 1.62, s * (half + 0.2)), 0.016, 0.016, CHROME, 5), slab([0.13, 0.03, 0.03], [1.3, 1.36, s * (half - 0.07)], CHROME), slab([0.62, 0.06, 0.26], [1.5, 0.62, s * (half - 0.02)], STEEL), slab([0.62, 0.06, 0.26], [1.5, 0.95, s * (half - 0.08)], BLACK));
  for (let i = 0; i < 5; i++) p.push(slab([0.08, 0.05, 0.1], [1.98, 2.5, -0.7 + i * 0.35], AMBER));
  // Bastidor, tanques de diésel, escape vertical y salpicaderas
  for (const s of [-1, 1]) p.push(slab([6.9, 0.2, 0.12], [-0.08, 0.82, s * 0.42], BLACK), cylinder(0.24, 0.24, 1.0, 12, [0.35, 0.66, s * (half - 0.22)], CHROME, [0, 0, Math.PI / 2]), slab([0.05, 0.5, 0.05], [0.05, 0.66, s * (half - 0.22)], BLACK), slab([0.02, 0.44, 0.5], [rear - 0.72, 0.55, s * (half - 0.28)], BLACK), slab([0.05, 0.12, 0.3], [BED.from - 0.06, 0.92, s * 0.78], BLACK));
  p.push(cylinder(0.065, 0.065, 1.85, 9, [1.0, 1.95, half - 0.02], CHROME), cylinder(0.1, 0.1, 0.8, 9, [1.0, 1.75, half - 0.02], STEEL), slab([0.1, 0.12, half * 2], [BED.from - 0.05, 0.62, 0], BLACK), slab([0.02, 0.13, 0.36], [BED.from - 0.11, 0.78, 0], band), cylinder(0.12, 0.12, 0.9, 8, [rear, r, 0], BLACK, [Math.PI / 2, 0, 0]));
  if (id === "truck") stakeBed(p); else if (id === "reefer") coldBox(p, band); else tanks(p);
  body.add(solid(p.map(turn)));

  const glass = new MeshStandardMaterial({ color: "#a9c4c6", roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false });
  const pane = (g: BufferGeometry): void => { const m = new Mesh(turn(g), glass); m.renderOrder = 1; body.add(m); };
  for (const s of [-1, 1]) pane(extrude(profile([[1.18, 1.46], [1.18, 2.36], [2.0, 2.36], [2.18, 1.48]], []), 0.02, 0.004).translate(0, 0, s * (half - 0.13)));
  pane(new BoxGeometry(0.015, 0.94, half * 2 - 0.34).rotateZ(0.2).translate(2.13, 1.94, 0));
  const lamp = new MeshStandardMaterial({ color: "#f2ead2", emissive: "#ffe9b8", emissiveIntensity: 0.15, roughness: 0.2 }), tail = new MeshStandardMaterial({ color: "#8e2a20", emissive: "#ff3018", emissiveIntensity: 0.1, roughness: 0.4 });
  for (const s of [-1, 1]) { const bulb = new Mesh(new CylinderGeometry(0.12, 0.12, 0.04, 14).rotateX(Math.PI / 2), lamp), red = new Mesh(new BoxGeometry(0.2, 0.1, 0.03), tail); bulb.position.set(s * 0.76, 1.02, 3.48); red.position.set(s * 0.78, 0.92, BED.from - 0.1); body.add(bulb, red); }
  const steer: Object3D[] = [], wheels: Wheel[] = [];
  const add = (x: number, z: number, turns: boolean): void => { const wheel = carWheel(r), hub = new Group(); wheel.scale.x = 1.15; hub.position.set(x, r, z); hub.add(wheel); root.add(hub); wheels.push({ mesh: wheel, radius: r }); if (turns) steer.push(hub); };
  for (const s of [-1, 1]) { add(s * (half - 0.14), front, true); add(s * (half - 0.12), rear, false); add(s * (half - 0.42), rear, false); }
  const cargo = new Group();
  cargo.position.set(0, BED.y, (BED.from + BED.to) / 2);
  body.add(cargo); root.add(body);
  return { root, body, steer, wheels, rider: { hips: V(0.48, 1.5, 1.42), lean: -0.03, hands: [point(body, 0.64, 1.72, 1.78), point(body, 0.32, 1.72, 1.78)], feet: [point(body, 0.6, 1.0, 1.98), point(body, 0.36, 1.0, 1.98)], crank: null }, cargo, headlight: V(0, 1.05, 3.7), tail, lamp, wheelbase: front - rear, exhaust: V(half - 0.02, 2.9, 1.0) };
}
