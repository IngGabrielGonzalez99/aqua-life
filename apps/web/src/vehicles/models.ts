import { Box3, BoxGeometry, Color, CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshStandardMaterial, Object3D, SphereGeometry, TorusGeometry, Vector3 } from "three";
import type { BufferGeometry } from "three";
import type { ProductForm } from "@aqua/content";
import type { VehicleView } from "@aqua/sim";
import { made } from "../render/finish.ts";
import { beam, box, cylinder, paint, solid } from "../render/geometry.ts";
import type { Vec3 } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";
import { BED, heavyModel, isTruck } from "./trucks.ts";
import { aeratorModel, crateGeometry, extrude, feederModel, profile, sackGeometry } from "../world/farm-models.ts";

const V = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z), hex = (c: string): Color => new Color(c);
const RUBBER = hex("#1f1e1d"), STEEL = made(hex("#9aa4a6"), "metal"), BLACK = hex("#2b2b2d"), CHROME = made(hex("#c9ced0"), "metal");
const slab = (size: Vec3, at: Vec3, color: Color, rot: Vec3 = [0, 0, 0]): BufferGeometry => paint(new BoxGeometry(...size).rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]).translate(...at), color, 0.04);
/** Elipsoide facetado para tanques y asientos. */
const pod = (size: Vec3, at: Vec3, color: Color, detail = 2): BufferGeometry => paint(new IcosahedronGeometry(1, detail).scale(...size).translate(...at), color, 0.05);

export interface Wheel { readonly mesh: Object3D; readonly radius: number }
/** Puntos del cuerpo del conductor, en el espacio de la carrocería. */
export interface RiderSeat { readonly hips: Vector3; readonly lean: number; readonly hands: readonly [Object3D, Object3D]; readonly feet: readonly [Object3D, Object3D]; /** Pedales que giran, si los hay. */ readonly crank: Object3D | null }
export interface VehicleModel {
  /** Apoyo en el suelo, mirando a +Z. */
  readonly root: Group;
  /** Lo que se inclina y se mece. */
  readonly body: Group;
  /** Lo que gira con el volante. */
  readonly steer: readonly Object3D[];
  readonly wheels: readonly Wheel[];
  readonly rider: RiderSeat;
  readonly cargo: Group;
  readonly headlight: Vector3;
  readonly tail: MeshStandardMaterial;
  readonly lamp: MeshStandardMaterial;
  readonly wheelbase: number;
  readonly exhaust: Vector3;
}

const point = (parent: Object3D, x: number, y: number, z: number): Object3D => { const o = new Object3D(); o.position.set(x, y, z); parent.add(o); return o; };
const lampMaterial = (): MeshStandardMaterial => new MeshStandardMaterial({ color: "#f2ead2", emissive: "#ffe9b8", emissiveIntensity: 0.15, roughness: 0.2 });
const tailMaterial = (): MeshStandardMaterial => new MeshStandardMaterial({ color: "#8e2018", emissive: "#ff2a12", emissiveIntensity: 0.1, roughness: 0.3 });

/** Rueda de rayos con eje en X. */
function spokedWheel(radius: number, tyre: number, spokes: number, rim: Color): Mesh {
  const p: BufferGeometry[] = [paint(new TorusGeometry(radius - tyre, tyre, 7, 26).rotateY(Math.PI / 2), RUBBER), paint(new TorusGeometry(radius - tyre * 2.1, tyre * 0.42, 5, 26).rotateY(Math.PI / 2), rim), cylinder(tyre * 1.1, tyre * 1.1, tyre * 4, 8, [0, 0, 0], rim, [0, 0, Math.PI / 2])];
  for (let i = 0; i < spokes; i++) { const a = (i / spokes) * Math.PI * 2, side = i % 2 ? 1 : -1, r = radius - tyre * 2.1; p.push(beam(V(side * tyre * 1.6, 0, 0), V(0, Math.sin(a) * r, Math.cos(a) * r), 0.005, 0.005, CHROME, 3)); }
  return solid(p);
}
export function carWheel(radius: number): Mesh {
  const p = [cylinder(radius, radius, 0.2, 22, [0, 0, 0], RUBBER, [0, 0, Math.PI / 2]), cylinder(radius * 0.96, radius * 0.96, 0.225, 22, [0, 0, 0], RUBBER, [0, 0, Math.PI / 2]), cylinder(radius * 0.6, radius * 0.6, 0.235, 16, [0, 0, 0], PAL.cream, [0, 0, Math.PI / 2]), cylinder(radius * 0.24, radius * 0.24, 0.26, 10, [0, 0, 0], CHROME, [0, 0, Math.PI / 2])];
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; for (const s of [-1, 1]) p.push(cylinder(radius * 0.09, radius * 0.09, 0.012, 7, [s * 0.118, Math.sin(a) * radius * 0.42, Math.cos(a) * radius * 0.42], BLACK, [0, 0, Math.PI / 2])); }
  // Tacos: hacen visible el giro
  for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; p.push(slab([0.19, 0.02, 0.05], [0, radius + 0.004, 0], RUBBER).rotateX(a)); }
  return solid(p);
}

export function bicycleModel(): VehicleModel {
  const root = new Group(), body = new Group(), paintwork = made(hex("#2f7a6b"), "gloss"), r = 0.335, half = 0.53, p: BufferGeometry[] = [];
  const head = V(0, 0.83, 0.36), crown = V(0, 0.62, 0.42), seatTop = V(0, 0.8, -0.2), bottom = V(0, 0.29, -0.05), axle = V(0, r, -half);
  const tube = (a: Vector3, b: Vector3, k = 0.017, c = paintwork): void => { p.push(beam(a, b, k, k, c, 7)); };
  tube(head, seatTop, 0.016); tube(crown, bottom, 0.02); tube(seatTop, bottom, 0.017); tube(head, crown, 0.021);
  for (const s of [-1, 1]) { const off = V(s * 0.06, 0, 0); tube(bottom.clone().add(off.clone().multiplyScalar(0.6)), axle.clone().add(off), 0.01); tube(seatTop.clone().add(off.clone().multiplyScalar(0.3)), axle.clone().add(off), 0.009); }
  p.push(beam(seatTop, V(0, 0.93, -0.235), 0.012, 0.012, CHROME), pod([0.085, 0.04, 0.13], [0, 0.955, -0.24], PAL.leather, 1), pod([0.035, 0.03, 0.09], [0, 0.955, -0.11], PAL.leather, 1));
  // Salpicadera, parrilla trasera con tablas, cadena y cubrecadena
  p.push(paint(new TorusGeometry(r + 0.03, 0.022, 4, 16, Math.PI * 0.85).rotateY(Math.PI / 2).rotateX(-0.2).translate(0, r, -half), paintwork));
  for (const x of [-0.13, 0, 0.13]) p.push(slab([0.07, 0.02, 0.56], [x, 0.76, -0.62], PAL.woodPale));
  p.push(slab([0.36, 0.018, 0.03], [0, 0.745, -0.4], BLACK), slab([0.36, 0.018, 0.03], [0, 0.745, -0.86], BLACK), ...[-1, 1].map((s) => beam(V(s * 0.15, 0.74, -0.78), V(s * 0.07, r, -half), 0.008, 0.008, BLACK, 4)));
  p.push(slab([0.012, 0.07, 0.42], [0.055, 0.31, -0.28], paintwork), cylinder(0.02, 0.02, 0.11, 7, [0, 0.29, -0.05], CHROME, [0, 0, Math.PI / 2]));
  body.add(solid(p));
  const steer = new Group();
  steer.position.copy(head);
  const s: BufferGeometry[] = [];
  const st = (x: number, y: number, z: number): Vector3 => V(x, y, z).sub(head);
  for (const k of [-1, 1]) s.push(beam(st(k * 0.055, 0.66, 0.41), st(k * 0.055, r, half), 0.013, 0.01, paintwork, 6));
  s.push(beam(st(-0.06, 0.66, 0.41), st(0.06, 0.66, 0.41), 0.014, 0.014, paintwork, 5), beam(st(0, 0.8, 0.37), st(0, 1.0, 0.31), 0.014, 0.014, CHROME));
  for (const k of [-1, 1]) s.push(beam(st(0, 1.0, 0.31), st(k * 0.22, 1.04, 0.3), 0.012, 0.012, CHROME), beam(st(k * 0.22, 1.04, 0.3), st(k * 0.28, 1.02, 0.14), 0.012, 0.012, CHROME), beam(st(k * 0.282, 1.02, 0.17), st(k * 0.29, 1.018, 0.05), 0.017, 0.017, PAL.leather));
  s.push(paint(new TorusGeometry(r + 0.03, 0.02, 4, 14, Math.PI * 0.6).rotateY(Math.PI / 2).rotateX(-0.55).translate(0, r - head.y, half - head.z), paintwork));
  // Canasta de mimbre
  for (let k = 0; k < 4; k++) s.push(...[[0, 0.13, 0.36, 0.014], [0, -0.13, 0.36, 0.014], [0.17, 0, 0.014, 0.27], [-0.17, 0, 0.014, 0.27]].map(([x = 0, z = 0, w = 0, d = 0]) => slab([w + k * 0.012, 0.045, d + k * 0.012], [x * (1 + k * 0.03), 0.05 + k * 0.055, 0.3 + z * (1 + k * 0.03)], k % 2 ? PAL.straw : PAL.woodPale)));
  s.push(slab([0.34, 0.02, 0.26], [0, 0.02, 0.3], PAL.wood));
  steer.add(solid(s));
  const lamp = lampMaterial(), tail = tailMaterial(), bulb = new Mesh(new SphereGeometry(0.045, 8, 6), lamp), rear = new Mesh(new BoxGeometry(0.07, 0.04, 0.02), tail);
  bulb.position.copy(st(0, 0.72, 0.5)); rear.position.set(0, 0.72, -0.9);
  steer.add(bulb); body.add(rear, steer);
  const front = spokedWheel(r, 0.021, 18, CHROME), back = spokedWheel(r, 0.021, 18, CHROME);
  front.position.copy(st(0, r, half)); back.position.set(0, r, -half);
  steer.add(front); body.add(back);
  const crank = new Group();
  crank.position.copy(bottom);
  crank.add(solid([cylinder(0.075, 0.075, 0.012, 16, [0.045, 0, 0], CHROME, [0, 0, Math.PI / 2]), slab([0.018, 0.17, 0.024], [0.075, 0.085, 0], CHROME), slab([0.018, 0.17, 0.024], [-0.075, -0.085, 0], CHROME)]));
  body.add(crank);
  const hands = [point(steer, 0.285, 0.2, -0.25), point(steer, -0.285, 0.2, -0.25)] as const, feet = [point(crank, 0.12, 0.17, 0), point(crank, -0.12, -0.17, 0)] as const;
  for (const [i, f] of feet.entries()) { const pedal = solid([slab([0.09, 0.02, 0.08], [0, 0, 0], BLACK)]); pedal.name = "pedal"; f.add(pedal); void i; }
  const cargo = new Group();
  cargo.position.set(0, 0.775, -0.63);
  body.add(cargo); root.add(body);
  return { root, body, steer: [steer], wheels: [{ mesh: front, radius: r }, { mesh: back, radius: r }], rider: { hips: V(0, 1.03, -0.24), lean: 0.3, hands, feet, crank }, cargo, headlight: V(0, 0.75, 0.6), tail, lamp, wheelbase: half * 2, exhaust: V(0, 0, 0) };
}

export function motorcycleModel(): VehicleModel {
  const root = new Group(), body = new Group(), red = made(hex("#a8322a"), "gloss"), r = 0.31, half = 0.64, p: BufferGeometry[] = [];
  const tube = (a: Vector3, b: Vector3, k = 0.02, c = BLACK): void => { p.push(beam(a, b, k, k, c, 7)); };
  const head = V(0, 0.86, 0.42);
  // Bastidor y motor
  tube(head, V(0, 0.78, -0.1)); tube(V(0, 0.8, 0.4), V(0, 0.36, 0.26), 0.022); tube(V(0, 0.36, 0.26), V(0, 0.3, -0.12)); tube(V(0, 0.78, -0.1), V(0, 0.74, -0.72));
  for (const s of [-1, 1]) { tube(V(s * 0.09, 0.32, -0.12), V(s * 0.1, r, -half), 0.022); tube(V(s * 0.12, 0.72, -0.56), V(s * 0.115, r + 0.02, -half + 0.02), 0.03, CHROME); tube(V(s * 0.12, 0.62, -0.58), V(s * 0.12, 0.42, -0.62), 0.042, STEEL); }
  p.push(slab([0.22, 0.24, 0.3], [0, 0.38, 0.02], STEEL), pod([0.15, 0.12, 0.17], [0.03, 0.36, -0.06], STEEL, 1), pod([0.14, 0.1, 0.1], [-0.05, 0.36, 0.05], STEEL, 1));
  for (let i = 0; i < 6; i++) p.push(slab([0.2, 0.016, 0.2], [0, 0.51 + i * 0.03, 0.09 + i * 0.008], CHROME, [0.2, 0, 0]));
  p.push(slab([0.17, 0.05, 0.18], [0, 0.7, 0.14], STEEL, [0.2, 0, 0]));
  // Escape
  const pipe = [V(-0.06, 0.56, 0.2), V(-0.1, 0.42, 0.3), V(-0.13, 0.24, 0.16), V(-0.15, 0.24, -0.3)];
  pipe.slice(1).forEach((b, i) => { tube(pipe[i] as Vector3, b, 0.021, CHROME); });
  p.push(beam(V(-0.16, 0.25, -0.24), V(-0.18, 0.33, -0.86), 0.04, 0.052, CHROME, 10));
  // Tanque, tapas laterales y asiento largo
  p.push(pod([0.145, 0.125, 0.26], [0, 0.89, 0.13], red), pod([0.12, 0.1, 0.16], [0, 0.87, -0.05], red, 1), cylinder(0.03, 0.03, 0.02, 9, [0, 1.015, 0.16], CHROME));
  for (const s of [-1, 1]) p.push(slab([0.035, 0.2, 0.27], [s * 0.115, 0.64, -0.22], red, [0.15, 0, 0]), slab([0.012, 0.05, 0.22], [s * 0.142, 0.91, 0.13], PAL.cream));
  p.push(slab([0.25, 0.09, 0.56], [0, 0.835, -0.34], BLACK), pod([0.13, 0.055, 0.28], [0, 0.87, -0.32], BLACK, 1));
  // Salpicadera trasera y parrilla de carga
  p.push(paint(new TorusGeometry(r + 0.045, 0.05, 4, 14, Math.PI * 0.75).rotateY(Math.PI / 2).rotateX(0.35).translate(0, r, -half), red));
  for (let i = 0; i < 5; i++) p.push(slab([0.52, 0.02, 0.05], [0, 0.875, -0.63 - i * 0.12], BLACK));
  for (const s of [-1, 1]) p.push(slab([0.025, 0.025, 0.56], [s * 0.26, 0.875, -0.86], BLACK), beam(V(s * 0.24, 0.87, -1.0), V(s * 0.12, 0.62, -0.6), 0.012, 0.012, BLACK, 5), slab([0.12, 0.025, 0.045], [s * 0.2, 0.3, 0.05], BLACK), beam(V(s * 0.08, 0.3, 0.05), V(s * 0.24, 0.3, 0.05), 0.012, 0.012, BLACK, 5), slab([0.05, 0.03, 0.09], [s * 0.2, 0.74, -0.78], PAL.straw));
  p.push(beam(V(0.12, 0.28, -0.05), V(0.19, 0.05, -0.12), 0.012, 0.012, BLACK, 5), slab([0.2, 0.13, 0.012], [0, 0.56, -0.98], PAL.cream, [0.2, 0, 0]));
  body.add(solid(p));
  const steer = new Group(), s: BufferGeometry[] = [], st = (x: number, y: number, z: number): Vector3 => V(x, y, z).sub(head);
  steer.position.copy(head);
  for (const k of [-1, 1]) { s.push(beam(st(k * 0.09, 0.98, 0.39), st(k * 0.09, 0.6, 0.53), 0.024, 0.024, BLACK), beam(st(k * 0.09, 0.62, 0.525), st(k * 0.09, r, half), 0.018, 0.018, CHROME)); s.push(beam(st(0, 1.03, 0.37), st(k * 0.16, 1.1, 0.33), 0.013, 0.013, CHROME), beam(st(k * 0.16, 1.1, 0.33), st(k * 0.34, 1.07, 0.2), 0.013, 0.013, CHROME), beam(st(k * 0.27, 1.082, 0.25), st(k * 0.38, 1.062, 0.17), 0.02, 0.02, BLACK), beam(st(k * 0.2, 1.1, 0.31), st(k * 0.27, 1.27, 0.3), 0.006, 0.006, BLACK, 4), slab([0.11, 0.07, 0.02], [k * 0.29, 1.3 - head.y, 0.3 - head.z], BLACK)); }
  s.push(slab([0.22, 0.035, 0.07], [0, 0.985 - head.y, 0.39 - head.z], STEEL), slab([0.22, 0.035, 0.07], [0, 0.72 - head.y, 0.485 - head.z], BLACK), cylinder(0.1, 0.075, 0.13, 14, [0, 0.9 - head.y, 0.54 - head.z], BLACK, [Math.PI / 2, 0, 0]), cylinder(0.045, 0.045, 0.04, 10, [-0.05, 1.05 - head.y, 0.41 - head.z], BLACK, [0.7, 0, 0]), cylinder(0.045, 0.045, 0.04, 10, [0.05, 1.05 - head.y, 0.41 - head.z], BLACK, [0.7, 0, 0]));
  s.push(paint(new TorusGeometry(r + 0.05, 0.045, 4, 12, Math.PI * 0.6).rotateY(Math.PI / 2).rotateX(-0.5).translate(0, r - head.y, half - head.z), red));
  steer.add(solid(s));
  const lamp = lampMaterial(), tail = tailMaterial(), bulb = new Mesh(new CylinderGeometry(0.088, 0.088, 0.02, 14).rotateX(Math.PI / 2), lamp), rear = new Mesh(new BoxGeometry(0.11, 0.07, 0.04), tail);
  bulb.position.copy(st(0, 0.9, 0.612)); rear.position.set(0, 0.7, -0.94);
  steer.add(bulb); body.add(rear, steer);
  const front = spokedWheel(r, 0.045, 20, CHROME), back = spokedWheel(r, 0.055, 20, CHROME);
  front.position.copy(st(0, r, half)); back.position.set(0, r, -half);
  front.add(solid([cylinder(0.11, 0.11, 0.012, 16, [0.06, 0, 0], STEEL, [0, 0, Math.PI / 2])]));
  steer.add(front); body.add(back);
  const cargo = new Group();
  cargo.position.set(0, 0.89, -0.86);
  body.add(cargo); root.add(body);
  return { root, body, steer: [steer], wheels: [{ mesh: front, radius: r }, { mesh: back, radius: r }], rider: { hips: V(0, 0.97, -0.24), lean: 0.16, hands: [point(steer, 0.33, 0.215, -0.21), point(steer, -0.33, 0.215, -0.21)], feet: [point(body, 0.22, 0.33, 0.06), point(body, -0.22, 0.33, 0.06)], crank: null }, cargo, headlight: V(0, 0.9, 0.7), tail, lamp, wheelbase: half * 2, exhaust: V(-0.18, 0.34, -0.9) };
}

export function pickupModel(): VehicleModel {
  const root = new Group(), body = new Group(), blue = made(hex("#3f6f7c"), "gloss"), cream = made(hex("#e3d7bb"), "gloss"), half = 0.9, front = 1.5, rear = -1.42, r = 0.38, p: BufferGeometry[] = [];
  const turn = (g: BufferGeometry): BufferGeometry => g.rotateY(-Math.PI / 2), arch = 0.47, sill = 0.44;
  // Se arma a lo largo de X y al final se gira para mirar a +Z
  p.push(paint(extrude(profile([[-0.42, 0.44], [-0.42, 1.08], [0.98, 1.1], [1.1, 1.1], [2.22, 1.02], [2.32, 0.9], [2.34, 0.44]], [front], arch, sill), half * 2), blue, 0.04));
  p.push(slab([0.06, 0.16, half * 2 + 0.012], [0.4, 0.78, 0], cream), slab([1.5, 0.14, half * 2 + 0.008], [0.3, 0.84, 0], cream));
  // Cabina hueca: postes y techo
  p.push(paint(extrude(profile([[-0.42, 1.86], [-0.36, 1.95], [0.42, 1.95], [0.56, 1.86]], []), half * 2 - 0.14, 0.03), cream, 0.04));
  for (const z of [-1, 1]) { const e = z * (half - 0.1); p.push(beam(V(-0.4, 1.05, e), V(-0.38, 1.9, e * 0.97), 0.045, 0.045, blue, 5), beam(V(1.0, 1.06, e), V(0.5, 1.9, e * 0.97), 0.035, 0.035, blue, 5), beam(V(0.36, 1.06, e), V(0.3, 1.9, e * 0.97), 0.018, 0.018, BLACK, 4)); }
  // Tablero, asiento corrido y volante
  p.push(slab([0.3, 0.12, half * 2 - 0.3], [0.86, 1.12, 0], BLACK), slab([0.16, 0.62, half * 2 - 0.3], [-0.28, 1.2, 0], PAL.leather, [0, 0, 0.12]));
  p.push(paint(new TorusGeometry(0.19, 0.016, 5, 16).rotateY(Math.PI / 2).rotateZ(0.5).translate(0.6, 1.2, -0.4), BLACK));
  // Caja de carga
  for (const z of [-half + 0.045, half - 0.045]) p.push(paint(extrude(profile([[-2.34, 0.5], [-2.34, 1.08], [-0.46, 1.08], [-0.46, 0.44]], [rear], arch, sill), 0.09, 0.015).translate(0, 0, z), blue, 0.04), slab([1.9, 0.05, 0.12], [-1.4, 1.1, z], BLACK), slab([0.5, 0.14, 0.012], [-0.72, 0.84, z * 1.052], cream));
  p.push(slab([1.94, 0.06, half * 2 - 0.12], [-1.4, 0.66, 0], BLACK), slab([0.07, 0.56, half * 2 - 0.02], [-2.34, 0.8, 0], blue), slab([0.012, 0.3, 1], [-2.38, 0.84, 0], cream), slab([0.06, 0.5, half * 2 - 0.1], [-0.48, 0.84, 0], blue));
  for (const x of [front, rear]) for (const z of [-1, 1]) p.push(slab([0.96, 0.42, 0.05], [x, 0.66, z * (half - 0.33)], BLACK));
  for (let i = 0; i < 6; i++) p.push(slab([1.9, 0.012, 0.03], [-1.4, 0.695, -0.6 + i * 0.24], STEEL));
  // Bastidor, defensas, parrilla y detalles
  p.push(slab([4.4, 0.12, 0.9], [0, 0.4, 0], BLACK), slab([0.14, 0.18, half * 2 + 0.08], [2.42, 0.52, 0], CHROME), slab([0.12, 0.16, half * 2 + 0.04], [-2.45, 0.5, 0], CHROME), slab([0.05, 0.28, 1.1], [2.37, 0.8, 0], BLACK));
  for (let i = 0; i < 5; i++) p.push(slab([0.03, 0.022, 1.06], [2.4, 0.7 + i * 0.05, 0], CHROME));
  for (const z of [-0.7, 0.7]) p.push(cylinder(0.14, 0.14, 0.05, 14, [2.36, 0.8, z], CHROME, [0, 0, Math.PI / 2]), slab([0.04, 0.07, 0.2], [2.36, 0.62, z], hex("#e08a2c")));
  for (const z of [-1, 1]) p.push(slab([0.06, 0.15, 0.2], [0.88, 1.24, z * (half + 0.13)], BLACK), beam(V(0.86, 1.12, z * (half - 0.02)), V(0.88, 1.2, z * (half + 0.08)), 0.012, 0.012, BLACK, 4), slab([0.14, 0.025, 0.025], [0.02, 0.98, z * (half + 0.012)], CHROME), slab([0.012, 0.56, 0.01], [-0.36, 0.78, z * (half + 0.004)], BLACK), slab([0.012, 0.56, 0.01], [0.98, 0.78, z * (half + 0.004)], BLACK), slab([1.5, 0.07, 0.2], [0.3, 0.4, z * (half - 0.02)], BLACK));
  p.push(beam(V(-2.1, 0.32, -0.55), V(-2.5, 0.32, -0.55), 0.035, 0.035, STEEL, 8), slab([0.02, 0.12, 0.34], [-2.5, 0.64, 0], cream));
  body.add(solid(p.map(turn)));
  const glass = new MeshStandardMaterial({ color: "#a9c4c6", roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false });
  const pane = (g: BufferGeometry): void => { const m = new Mesh(turn(g), glass); m.renderOrder = 1; body.add(m); };
  for (const z of [-1, 1]) pane(extrude(profile([[-0.36, 1.1], [-0.34, 1.88], [0.48, 1.88], [0.94, 1.1]], []), 0.02, 0.004).translate(0, 0, z * (half - 0.09)));
  pane(new BoxGeometry(0.015, 0.94, half * 2 - 0.24).rotateZ(Math.atan2(0.5, 0.84)).translate(0.75, 1.48, 0)); pane(new BoxGeometry(0.015, 0.76, half * 2 - 0.26).translate(-0.39, 1.48, 0));
  const lamp = lampMaterial(), tail = tailMaterial();
  for (const x of [-0.7, 0.7]) { const bulb = new Mesh(new CylinderGeometry(0.115, 0.115, 0.03, 14).rotateX(Math.PI / 2), lamp), red = new Mesh(new BoxGeometry(0.09, 0.22, 0.03), tail); bulb.position.set(x, 0.8, 2.4); red.position.set(x * 1.18, 0.88, -2.39); body.add(bulb, red); }
  const steer: Object3D[] = [], wheels: Wheel[] = [];
  for (const z of [front, rear]) for (const x of [-1, 1]) { const wheel = carWheel(r), hub = new Group(); hub.position.set(x * (half - 0.13), r, z); hub.add(wheel); root.add(hub); wheels.push({ mesh: wheel, radius: r }); if (z === front) steer.push(hub); }
  const cargo = new Group();
  cargo.position.set(0, 0.7, -1.4);
  body.add(cargo); root.add(body);
  // El volante queda del lado izquierdo de quien maneja
  return { root, body, steer, wheels, rider: { hips: V(0.4, 1.0, 0.04), lean: -0.04, hands: [point(body, 0.53, 1.26, 0.6), point(body, 0.27, 1.26, 0.6)], feet: [point(body, 0.5, 0.62, 0.72), point(body, 0.3, 0.62, 0.72)], crank: null }, cargo, headlight: V(0, 0.85, 2.6), tail, lamp, wheelbase: front - rear, exhaust: V(-0.55, 0.32, -2.55) };
}

export function vehicleModel(id: string): VehicleModel { return isTruck(id) ? heavyModel(id) : id === "pickup" ? pickupModel() : id === "motorcycle" ? motorcycleModel() : bicycleModel(); }

// ---------- Carga a la vista ----------

const CRATE_KG = 20;
export const cargoKey = (c: VehicleView["cargo"]): string => `${c.sacks}|${Object.entries(c.gear).map(([id, n]) => `${id}${n}`).join()}|${c.crates.map((k) => `${k.speciesId}${k.form ?? ""}${Math.ceil(k.kg / CRATE_KG)}`).join()}|${c.fry?.speciesId ?? ""}`;
const flat = (object: Object3D): BufferGeometry[] => { object.updateMatrixWorld(true); const out: BufferGeometry[] = []; object.traverse((o) => { if (o instanceof Mesh) out.push((o.geometry as BufferGeometry).clone().applyMatrix4(o.matrixWorld)); }); return out; };

/** Clave de lo que va en una caja: especie y presentación. */
export const crateKind = (c: { readonly speciesId: string; readonly form?: ProductForm }): string => `${c.speciesId}|${c.form ?? ""}`;
export const kindOf = (kind: string): [string, ProductForm | undefined] => { const [id = "", form = ""] = kind.split("|"); return [id, form === "" ? undefined : form as ProductForm]; };

/** Carga del camión de redilas: tarimas de cuatro por fila, llenas de atrás hacia la cabina. Hasta dos y media toneladas. */
function stackedMesh(cargo: VehicleView["cargo"]): Mesh | null {
  const list = [...Array.from({ length: cargo.sacks }, () => "sack"), ...cargo.crates.flatMap((c) => Array.from({ length: Math.max(1, Math.ceil(c.kg / CRATE_KG)) }, () => crateKind(c)))], parts: BufferGeometry[] = [], shape = new Map<string, BufferGeometry>();
  const geometry = (kind: string): BufferGeometry => { let g = shape.get(kind); if (!g) { g = kind === "sack" ? sackGeometry() : crateGeometry(...kindOf(kind)); shape.set(kind, g); } return g.clone(); };
  // Con más de sesenta bultos cada pieza a la vista representa varios
  const shown = Math.min(60, list.length), long = BED.to - BED.from, tops = Array.from({ length: 15 }, () => 0);
  for (let i = 0; i < shown; i++) {
    const kind = list[Math.floor((i * list.length) / shown)] ?? "sack", cell = i % 15, row = Math.floor(cell / 3), y = tops[cell] ?? 0;
    parts.push(geometry(kind).rotateY(kind === "sack" ? (i % 4) * 0.02 : 0).translate(-0.7 + (cell % 3) * 0.7, y, -long / 2 + 0.5 + row * 0.86));
    tops[cell] = y + (kind === "sack" ? 0.19 : 0.29);
  }
  let gear = 0;
  for (const [id, n] of Object.entries(cargo.gear)) for (let i = 0; i < n && gear < 3; i++, gear++) parts.push(...(id === "aerator" ? flat(aeratorModel().group) : id === "feeder" ? flat(feederModel().group).map((g) => g.rotateX(-Math.PI / 2)) : [box([0.5, 0.35, 0.4], [0, 0.18, 0], PAL.teal)]).map((g) => g.scale(0.8, 0.8, 0.8).translate(-0.6 + gear * 0.6, Math.max(...tops) + 0.25, 1)));
  return parts.length === 0 ? null : solid(parts);
}

/** Acomoda costales, cajas y equipo sobre la parrilla o en la caja. */
export function cargoMesh(vehicleId: string, cargo: VehicleView["cargo"]): Mesh | null {
  if (isTruck(vehicleId)) return vehicleId === "truck" ? stackedMesh(cargo) : null;
  const parts: BufferGeometry[] = [], pickup = vehicleId === "pickup", crates = cargo.crates.flatMap((c) => Array.from({ length: Math.max(1, Math.ceil(c.kg / CRATE_KG)) }, () => crateKind(c)));
  const list = [...Array.from({ length: cargo.sacks }, () => "sack"), ...crates], shape = new Map<string, BufferGeometry>();
  const geometry = (kind: string): BufferGeometry => { let g = shape.get(kind); if (!g) { g = kind === "sack" ? sackGeometry() : crateGeometry(...kindOf(kind)); shape.set(kind, g); } return g.clone(); };
  let top = 0;
  if (pickup) {
    // Camas de seis: dos a lo largo por tres a lo ancho, sin tapar por completo el medallón
    for (let i = 0; i < Math.min(list.length, 30); i += 6) {
      const row = list.slice(i, i + 6);
      row.forEach((kind, k) => { parts.push(geometry(kind).rotateY(Math.PI / 2 + (kind === "sack" ? ((k * 7 + i) % 5) * 0.03 - 0.06 : 0)).translate(-0.54 + (k % 3) * 0.54, top, 0.43 - Math.floor(k / 3) * 0.88)); });
      top += row.some((k) => k !== "sack") ? 0.29 : 0.19;
    }
  } else {
    const narrow = vehicleId === "bicycle" ? 0.8 : 0.95;
    for (const kind of list.slice(0, 4)) { parts.push(geometry(kind).scale(narrow, 1, 0.95).rotateY(vehicleId === "bicycle" ? Math.PI / 2 : 0).translate(0, top, 0)); top += kind === "sack" ? 0.185 : 0.29; }
    if (parts.length > 0) for (const x of [-0.14, 0.14]) parts.push(slab([vehicleId === "bicycle" ? 0.42 : 0.015, top + 0.02, vehicleId === "bicycle" ? 0.015 : 0.42], [vehicleId === "bicycle" ? 0 : x, top / 2, vehicleId === "bicycle" ? x : 0], PAL.trunk));
  }
  let gear = 0;
  for (const [id, n] of Object.entries(cargo.gear)) for (let i = 0; i < n && gear < 3; i++, gear++) {
    const models = id === "aerator" ? flat(aeratorModel().group) : id === "feeder" ? flat(feederModel().group) : [box([0.5, 0.35, 0.4], [0, 0.18, 0], PAL.teal)], size = new Box3();
    for (const g of models) { g.computeBoundingBox(); if (g.boundingBox) size.union(g.boundingBox); }
    // A lo largo de la caja, y sin asomar por los costados
    const long = size.max.x - size.min.x > size.max.z - size.min.z, across = long ? size.max.z - size.min.z : size.max.x - size.min.x, k = Math.min(1, (pickup ? 0.74 : 0.5) / across), lift = -size.min.y;
    parts.push(...models.map((g) => g.translate(-(size.min.x + size.max.x) / 2, lift, -(size.min.z + size.max.z) / 2).scale(k, k, k).rotateY(long === pickup ? Math.PI / 2 : 0).translate(pickup ? -0.4 + (gear % 2) * 0.8 : 0, top + 0.08, pickup ? 0.35 - Math.floor(gear / 2) * 0.9 : 0)));
    if (!pickup) top += 0.4;
  }
  if (cargo.fry) parts.push(paint(new SphereGeometry(0.17, 12, 8).scale(1, 1.05, 1).translate(pickup ? 0.62 : 0, top + 0.18, pickup ? 0.7 : 0), hex("#9fcac8"), 0.04), cylinder(0.05, 0.03, 0.09, 8, [pickup ? 0.62 : 0, top + 0.38, pickup ? 0.7 : 0], PAL.cream), cylinder(0.036, 0.036, 0.03, 8, [pickup ? 0.62 : 0, top + 0.35, pickup ? 0.7 : 0], PAL.red));
  return parts.length === 0 ? null : solid(parts);
}
