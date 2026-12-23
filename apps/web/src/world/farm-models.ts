import type { BufferGeometry} from "three";
import type { ProductForm } from "@aqua/content";
import { Color, CylinderGeometry, ExtrudeGeometry, Group, IcosahedronGeometry, Mesh, MeshStandardMaterial, Shape, SphereGeometry, TorusGeometry, Vector3 } from "three";
import { fishGeometry } from "../fishing/fish-model.ts";
import { made } from "../render/finish.ts";
import { beam, box, cylinder, jitter, merge, paint, rand, solid } from "../render/geometry.ts";
import type { Vec3 } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";

const V = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

/** Costal de 25 kg acostado, con las orejas cosidas y una franja de color. */
export function sackGeometry(): BufferGeometry {
  const body = new SphereGeometry(1, 14, 8), p = body.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const soft = (v: number, k: number): number => Math.sign(v) * Math.abs(v) ** k;
    p.setXYZ(i, soft(p.getX(i), 0.5) * 0.34, soft(p.getY(i), 0.75) * 0.105 + 0.105, soft(p.getZ(i), 0.55) * 0.21);
  }
  const cloth = paint(jitter(body, 0.006), PAL.cream, 0.05);
  // Franja impresa a media tela
  const at = cloth.getAttribute("position"), color = cloth.getAttribute("color");
  for (let i = 0; i < at.count; i += 3) if (Math.abs((at.getX(i) + at.getX(i + 1) + at.getX(i + 2)) / 3) < 0.13) for (let k = i; k < i + 3; k++) color.setXYZ(k, PAL.teal.r, PAL.teal.g, PAL.teal.b);
  return merge([cloth, box([0.05, 0.03, 0.36], [0.35, 0.11, 0], PAL.straw), box([0.05, 0.03, 0.36], [-0.35, 0.11, 0], PAL.straw)]);
}

/** Filetes en charola blanca con hielo: la caja de la sala de proceso. */
function filletBox(speciesId: string): BufferGeometry {
  const foam = new Color("#eef0ea"), flesh = new Color(speciesId === "trout" ? "#e08a63" : "#e7c3ae"), p: BufferGeometry[] = [box([0.78, 0.03, 0.5], [0, 0.03, 0], foam)];
  for (const z of [-0.24, 0.24]) p.push(box([0.8, 0.23, 0.035], [0, 0.14, z], foam));
  for (const x of [-0.385, 0.385]) p.push(box([0.035, 0.23, 0.5], [x, 0.14, 0], foam));
  p.push(box([0.3, 0.09, 0.012], [0, 0.15, 0.262], PAL.teal), box([0.3, 0.09, 0.012], [0, 0.15, -0.262], PAL.teal));
  for (let i = 0; i < 14; i++) p.push(paint(jitter(new IcosahedronGeometry(0.045, 0), 0.01).translate(rand(-0.33, 0.33), 0.2, rand(-0.19, 0.19)), foam, 0.05));
  for (let i = 0; i < 8; i++) p.push(paint(jitter(new SphereGeometry(1, 8, 5), 0.05).scale(0.05, 0.02, 0.105).rotateY(rand(-0.2, 0.2)).translate(-0.28 + (i % 4) * 0.19, 0.245, i < 4 ? -0.11 : 0.11), flesh, 0.08));
  return merge(p);
}
/** Trucha ahumada: caja baja con papel estraza. */
function smokedBox(): BufferGeometry {
  const p: BufferGeometry[] = [box([0.78, 0.03, 0.5], [0, 0.03, 0], PAL.wood)];
  for (const z of [-0.25, 0.25]) p.push(box([0.8, 0.2, 0.025], [0, 0.13, z], PAL.trunk.clone().lerp(PAL.wood, 0.5)));
  for (const x of [-0.39, 0.39]) p.push(box([0.025, 0.2, 0.5], [x, 0.13, 0], PAL.trunk.clone().lerp(PAL.wood, 0.5)));
  p.push(box([0.76, 0.02, 0.47], [0, 0.19, 0], PAL.straw));
  for (let i = 0; i < 6; i++) p.push(paint(fishGeometry("trout").clone().scale(0.4, 0.4, 0.4).rotateX(Math.PI / 2).rotateY(Math.PI / 2 + (i % 2) * Math.PI).translate(-0.3 + i * 0.12, 0.235, 0), new Color("#a8632c"), 0.14));
  return merge(p);
}
/** Tina con agua para pez vivo. */
function liveTub(speciesId: string): BufferGeometry {
  const tub = new Color("#3f7f8c"), p: BufferGeometry[] = [box([0.76, 0.03, 0.48], [0, 0.03, 0], tub)];
  for (const z of [-0.24, 0.24]) p.push(box([0.8, 0.26, 0.03], [0, 0.15, z], tub));
  for (const x of [-0.385, 0.385]) p.push(box([0.03, 0.26, 0.5], [x, 0.15, 0], tub));
  p.push(box([0.73, 0.02, 0.45], [0, 0.22, 0], new Color("#6fb0ae")));
  for (let i = 0; i < 4; i++) p.push(fishGeometry(speciesId).clone().scale(0.32, 0.32, 0.32).rotateY(rand(0, 6)).translate(rand(-0.2, 0.2), 0.225, rand(-0.1, 0.1)));
  return merge(p);
}

/** Caja de cosecha: madera, hielo y pescado encima. Cada presentación tiene la suya. */
export function crateGeometry(speciesId: string, form?: ProductForm): BufferGeometry {
  if (form === "fillet") return filletBox(speciesId);
  if (form === "smoked") return smokedBox();
  if (form === "live") return liveTub(speciesId);
  const p: BufferGeometry[] = [box([0.78, 0.03, 0.5], [0, 0.03, 0], PAL.wood)];
  for (const z of [-0.25, 0.25]) for (const y of [0.09, 0.21]) p.push(box([0.8, 0.1, 0.025], [0, y, z], PAL.woodPale));
  for (const x of [-0.39, 0.39]) for (const y of [0.09, 0.21]) p.push(box([0.025, 0.1, 0.5], [x, y, 0], PAL.woodPale));
  for (let i = 0; i < 22; i++) p.push(paint(jitter(new IcosahedronGeometry(0.05, 0), 0.012).translate(rand(-0.34, 0.34), 0.21, rand(-0.2, 0.2)), PAL.cream.clone().lerp(PAL.metal, rand(0, 0.35)), 0.05));
  for (let i = 0; i < 5; i++) p.push(fishGeometry(speciesId).clone().scale(0.42, 0.42, 0.42).rotateX(Math.PI / 2 + rand(-0.2, 0.2)).rotateY(Math.PI / 2 + rand(-0.25, 0.25) + (i % 2) * Math.PI).translate(-0.27 + i * 0.135, 0.27, rand(-0.03, 0.03)));
  return merge(p);
}

/** Aireador de paletas: dos flotadores, motor y dos ruedas. Devuelve también el eje que gira. */
export function aeratorModel(): { group: Group; wheel: Mesh } {
  const p: BufferGeometry[] = [];
  for (const z of [-0.34, 0.34]) p.push(cylinder(0.11, 0.11, 1.15, 10, [0, 0.02, z], PAL.teal, [0, 0, Math.PI / 2]), cylinder(0.02, 0.11, 0.16, 10, [0.65, 0.02, z], PAL.teal, [0, 0, -Math.PI / 2]), cylinder(0.02, 0.11, 0.16, 10, [-0.65, 0.02, z], PAL.teal, [0, 0, Math.PI / 2]));
  for (const x of [-0.36, 0.36]) p.push(box([0.06, 0.05, 0.86], [x, 0.14, 0], PAL.metal));
  p.push(box([0.32, 0.2, 0.24], [-0.36, 0.27, 0], PAL.straw), cylinder(0.075, 0.075, 0.24, 10, [-0.36, 0.42, 0], PAL.rockDark, [Math.PI / 2, 0, 0]), box([0.36, 0.03, 0.3], [-0.36, 0.5, 0], PAL.metal));
  for (const z of [-0.16, 0.16]) p.push(box([0.05, 0.16, 0.04], [0.16, 0.22, z], PAL.metal));
  const w: BufferGeometry[] = [cylinder(0.018, 0.018, 1.36, 7, [0, 0, 0], PAL.metal, [Math.PI / 2, 0, 0])];
  for (const z of [-0.57, 0.57]) {
    w.push(cylinder(0.075, 0.075, 0.07, 10, [0, 0, z], PAL.rockDark, [Math.PI / 2, 0, 0]));
    for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; w.push(box([0.21, 0.018, 0.13], [0.17, 0, 0], PAL.cream).rotateZ(a).translate(0, 0, z)); }
  }
  const wheel = solid(w), group = new Group().add(solid(p), wheel);
  wheel.position.set(0.16, 0.24, 0);
  return { group, wheel };
}

/** Comedero automático: tolva sobre tres patas, mirilla de nivel y plato que esparce. */
export function feederModel(): { group: Group; level: Mesh } {
  const p: BufferGeometry[] = [cylinder(0.33, 0.33, 0.62, 14, [0, 1.32, 0], PAL.teal), cylinder(0.33, 0.08, 0.3, 14, [0, 0.86, 0], PAL.metal), cylinder(0.06, 0.36, 0.13, 14, [0, 1.695, 0], PAL.roof), cylinder(0.05, 0.05, 0.06, 8, [0, 1.78, 0], PAL.rockDark)];
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.5; p.push(beam(V(Math.cos(a) * 0.3, 1.1, Math.sin(a) * 0.3), V(Math.cos(a) * 0.5, -0.12, Math.sin(a) * 0.5), 0.026, 0.026, PAL.metal), beam(V(Math.cos(a) * 0.43, 0.32, Math.sin(a) * 0.43), V(Math.cos(a + 2.094) * 0.43, 0.32, Math.sin(a + 2.094) * 0.43), 0.014, 0.014, PAL.metal, 5)); }
  p.push(box([0.2, 0.16, 0.14], [0, 0.64, 0], PAL.straw), cylinder(0.15, 0.15, 0.025, 12, [0, 0.54, 0], PAL.rockDark), box([0.11, 0.52, 0.02], [0, 1.32, 0.325], PAL.trunk));
  for (const y of [1.1, 1.54]) p.push(cylinder(0.338, 0.338, 0.03, 14, [0, y, 0], PAL.metal));
  const level = solid([box([0.07, 0.48, 0.02], [0, 0.24, 0], PAL.straw)]), group = new Group().add(solid(p), level);
  level.position.set(0, 1.08, 0.334);
  return { group, level };
}

/** Maletín abierto con tubos y termómetro. */
export function kitModel(): Mesh {
  const p: BufferGeometry[] = [box([0.62, 0.12, 0.4], [0, 0, 0], PAL.teal), box([0.56, 0.02, 0.34], [0, 0.065, 0], PAL.cream), box([0.62, 0.4, 0.05], [0, 0.24, -0.24], PAL.teal, [-0.25, 0, 0]), box([0.54, 0.33, 0.02], [0, 0.25, -0.205], PAL.cream, [-0.25, 0, 0])];
  for (const [i, c] of [PAL.metal, PAL.leafA, PAL.straw, PAL.roof, PAL.red].entries()) p.push(cylinder(0.027, 0.027, 0.2, 9, [-0.21 + i * 0.075, 0.15, 0.02], c), cylinder(0.031, 0.031, 0.045, 9, [-0.21 + i * 0.075, 0.27, 0.02], PAL.rockDark));
  p.push(box([0.14, 0.05, 0.24], [0.2, 0.1, 0], PAL.rockDark), box([0.1, 0.01, 0.09], [0.2, 0.13, -0.04], PAL.pineLit), cylinder(0.012, 0.012, 0.3, 6, [0.06, 0.09, 0.14], PAL.metal, [0, 0, 1.57]));
  return solid(p);
}

/** El mismo estuche cerrado, colgando de la mano. */
export function kitCaseModel(): Mesh {
  return solid([box([0.1, 0.22, 0.34], [0, -0.17, 0], PAL.teal), box([0.106, 0.02, 0.345], [0, -0.12, 0], PAL.cream), box([0.02, 0.05, 0.02], [0, -0.04, -0.06], PAL.trunk), box([0.02, 0.05, 0.02], [0, -0.04, 0.06], PAL.trunk), box([0.024, 0.022, 0.15], [0, -0.012, 0], PAL.trunk)]);
}

/** Bolsa de oxígeno con alevines, para llevar en brazos. */
export function fryBagModel(speciesId: string): Group {
  const plastic = new MeshStandardMaterial({ color: "#cfe6e4", transparent: true, opacity: 0.34, roughness: 0.12, depthWrite: false }), group = new Group();
  const shape = jitter(new SphereGeometry(0.19, 14, 10).scale(1, 1.15, 0.86), 0.004);
  shape.computeVertexNormals();
  const bag = new Mesh(shape, plastic), water = new Mesh(new SphereGeometry(0.175, 14, 8, 0, Math.PI * 2, Math.PI * 0.46, Math.PI * 0.54).scale(1, 1.15, 0.86), new MeshStandardMaterial({ color: "#5e8f8c", transparent: true, opacity: 0.5, roughness: 0.2, depthWrite: false }));
  bag.renderOrder = 2;
  const fry = Array.from({ length: 16 }, () => fishGeometry(speciesId).clone().scale(0.055, 0.055, 0.055).rotateY(rand(0, 6.28)).translate(rand(-0.1, 0.1), rand(-0.14, 0), rand(-0.08, 0.08)));
  group.add(water, bag, solid([...fry, cylinder(0.05, 0.03, 0.09, 8, [0, 0.25, 0], PAL.cream), cylinder(0.036, 0.036, 0.025, 8, [0, 0.215, 0], PAL.red)]));
  return group;
}

/** Bodega: cobertizo abierto al frente con techo de lámina y tarimas. */
export function shedModel(): Mesh {
  const p: BufferGeometry[] = [], w = 3.5, d = 2.2;
  for (const [x, h] of [[-w / 2, 0], [w / 2, 0], [0, 0]] as const) p.push(box([0.13, 2.5, 0.13], [x, 1.25 + h, d / 2], PAL.wood), box([0.13, 2.05, 0.13], [x, 1.02, -d / 2], PAL.wood));
  for (let i = 0; i < 9; i++) p.push(box([w, 0.2, 0.04], [0, 0.15 + i * 0.215, -d / 2 - 0.05], PAL.wood.clone().lerp(PAL.woodPale, rand())));
  for (const x of [-w / 2 - 0.05, w / 2 + 0.05]) for (let i = 0; i < 6; i++) p.push(box([0.04, 0.2, d], [x, 0.15 + i * 0.215, 0], PAL.wood.clone().lerp(PAL.woodPale, rand())));
  for (let i = 0; i < 11; i++) p.push(box([0.365, 0.035, d + 1], [-w / 2 - 0.08 + i * 0.366, 2.42 + (i % 2) * 0.012, 0.1], PAL.metal.clone().lerp(PAL.roof, rand(0, 0.28)), [-0.17, 0, 0]));
  p.push(box([w + 0.3, 0.12, 0.09], [0, 2.46, d / 2], PAL.trunk));
  // Dos tarimas para los costales
  for (const x of [-0.95, 0.35]) { for (let i = 0; i < 5; i++) p.push(box([1.15, 0.03, 0.16], [x, 0.16, -0.62 + i * 0.22], PAL.woodPale)); for (const z of [-0.58, -0.18, 0.22]) p.push(box([1.1, 0.1, 0.08], [x, 0.09, z], PAL.wood)); }
  // Repisa, cubetas, red y herramienta
  p.push(box([1.5, 0.05, 0.3], [-0.9, 1.55, -0.9], PAL.woodPale), cylinder(0.14, 0.11, 0.24, 10, [-1.35, 1.7, -0.88], PAL.red), cylinder(0.14, 0.11, 0.24, 10, [-0.98, 1.7, -0.88], PAL.metal), cylinder(0.07, 0.07, 0.18, 8, [-0.6, 1.67, -0.88], PAL.teal));
  p.push(beam(V(1.45, 0.05, -0.75), V(1.6, 1.75, -0.98), 0.02, 0.02, PAL.woodPale), box([0.22, 0.3, 0.03], [1.44, 0.14, -0.73], PAL.metal, [0.13, 0, 0]));
  p.push(beam(V(1.2, 0.05, -0.8), V(1.28, 1.6, -1), 0.017, 0.017, PAL.woodPale));
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2, b = ((i + 1) / 9) * Math.PI * 2; p.push(beam(V(1.28 + Math.cos(a) * 0.2, 1.8 + Math.sin(a) * 0.2, -0.99), V(1.28 + Math.cos(b) * 0.2, 1.8 + Math.sin(b) * 0.2, -0.99), 0.012, 0.012, PAL.metal, 5), beam(V(1.28 + Math.cos(a) * 0.2, 1.8 + Math.sin(a) * 0.2, -0.99), V(1.28, 1.76, -0.86), 0.004, 0.004, PAL.cream, 3)); }
  return solid(p);
}

/** Silueta lateral de una carrocería, con los arcos de las ruedas recortados abajo. */
export function profile(points: readonly (readonly [number, number])[], arches: readonly number[], arch = 0.44, sill = 0.42): Shape {
  const s = new Shape();
  s.moveTo(points[0]?.[0] ?? 0, points[0]?.[1] ?? 0);
  for (const [x, y] of points.slice(1)) s.lineTo(x, y);
  for (const x of arches) { s.lineTo(x + arch, sill); s.absarc(x, sill, arch, 0, Math.PI, false); }
  s.closePath();
  return s;
}
export const extrude = (s: Shape, width: number, bevel = 0.05): BufferGeometry => new ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 9 }).translate(0, 0, -width / 2 + bevel);

/** Camioneta vieja del acopiador. El costado se recorta de una silueta para que tenga salpicaderas y cofre de verdad. */
export function truckModel(): Group {
  const paintwork = made(PAL.roof.clone().lerp(PAL.canvasCloth, 0.5), "gloss"), half = 0.86;
  const front = 1.42, rear = -1.4, p: BufferGeometry[] = [];
  // Cofre y cabina baja
  p.push(paint(extrude(profile([[0.0, 0.42], [0.0, 1.02], [0.72, 1.04], [0.95, 1.02], [2.1, 0.93], [2.22, 0.8], [2.22, 0.42]], [front]), half * 2), paintwork, 0.05));
  // Cabina: techo y postes
  p.push(paint(extrude(profile([[0.0, 1.0], [0.06, 1.62], [0.2, 1.7], [0.62, 1.7], [0.95, 1.0]], []), half * 2 - 0.16, 0.06), paintwork.clone().multiplyScalar(0.92), 0.05));
  // Caja abierta
  for (const z of [-half + 0.04, half - 0.04]) p.push(paint(extrude(profile([[-2.2, 0.48], [-2.2, 0.98], [-0.04, 0.98], [-0.04, 0.42]], [rear]), 0.08, 0.015).translate(0, 0, z), paintwork, 0.05));
  p.push(box([2.16, 0.05, half * 2 - 0.12], [-1.12, 0.62, 0], PAL.trunk), box([0.06, 0.5, half * 2 - 0.1], [-2.2, 0.73, 0], paintwork), box([0.06, 0.52, half * 2 - 0.1], [-0.05, 0.76, 0], paintwork));
  for (const x of [front, rear]) for (const z of [-1, 1]) p.push(box([0.9, 0.36, 0.05], [x, 0.62, z * (half - 0.34)], PAL.trunk));
  // Defensas, parrilla y faros
  p.push(box([0.12, 0.16, half * 2 + 0.06], [2.32, 0.46, 0], PAL.metal), box([0.1, 0.14, half * 2], [-2.3, 0.44, 0], PAL.metal), box([0.05, 0.22, 0.86], [2.28, 0.74, 0], PAL.rockDark));
  for (let i = 0; i < 4; i++) p.push(box([0.03, 0.02, 0.82], [2.31, 0.67 + i * 0.05, 0], PAL.metal));
  for (const z of [-0.62, 0.62]) p.push(cylinder(0.1, 0.1, 0.06, 12, [2.28, 0.75, z], PAL.cream, [0, 0, Math.PI / 2]), cylinder(0.125, 0.125, 0.04, 12, [2.265, 0.75, z], PAL.metal, [0, 0, Math.PI / 2]), box([0.04, 0.12, 0.08], [-2.25, 0.72, z * 1.22], PAL.red));
  for (const z of [-1, 1]) p.push(box([0.05, 0.11, 0.15], [0.86, 1.16, z * (half + 0.1)], PAL.rockDark), box([0.12, 0.02, 0.02], [0.3, 0.92, z * (half + 0.01)], PAL.metal), box([0.86, 0.012, 0.01], [0.5, 0.98, z * (half + 0.004)], PAL.trunk), box([0.012, 0.5, 0.01], [0.08, 0.72, z * (half + 0.004)], PAL.trunk), box([0.9, 0.05, 0.2], [0.46, 0.36, z * (half - 0.02)], PAL.trunk));
  // Redilas de madera e hieleras en la caja
  for (const z of [-half + 0.05, half - 0.05]) { for (const x of [-2.05, -1.12, -0.18]) p.push(box([0.06, 0.62, 0.05], [x, 1.22, z], PAL.wood)); for (const y of [1.14, 1.4]) p.push(box([1.98, 0.09, 0.035], [-1.12, y, z], PAL.woodPale)); }
  p.push(box([0.7, 0.4, 0.62], [-0.52, 0.86, -0.36], PAL.teal), box([0.74, 0.07, 0.66], [-0.52, 1.09, -0.36], PAL.cream), box([0.7, 0.4, 0.62], [-0.52, 0.86, 0.36], PAL.metal), box([0.74, 0.07, 0.66], [-0.52, 1.09, 0.36], PAL.cream));
  for (const x of [front, rear]) for (const z of [-1, 1]) {
    p.push(cylinder(0.34, 0.34, 0.2, 18, [x, 0.34, z * (half - 0.12)], PAL.rockDark.clone().multiplyScalar(0.35), [Math.PI / 2, 0, 0]), cylinder(0.19, 0.19, 0.215, 12, [x, 0.34, z * (half - 0.12)], PAL.cream, [Math.PI / 2, 0, 0]), cylinder(0.07, 0.07, 0.235, 8, [x, 0.34, z * (half - 0.12)], PAL.metal, [Math.PI / 2, 0, 0]));
  }
  const group = new Group().add(solid(p)), glass = new MeshStandardMaterial({ color: "#46585c", roughness: 0.12, metalness: 0.2 });
  const pane = (g: BufferGeometry): void => { const m = new Mesh(g, glass); m.castShadow = true; group.add(m); };
  for (const z of [-1, 1]) pane(extrude(profile([[0.14, 1.08], [0.16, 1.58], [0.6, 1.58], [0.8, 1.08]], []), 0.03, 0.005).translate(0, 0, z * (half - 0.075)));
  const slant = Math.atan2(0.33, 0.7);
  pane(new CylinderGeometry(0.62 / Math.SQRT2 * 2, 0.68 / Math.SQRT2 * 2, 0.6, 4, 1).rotateY(Math.PI / 4).scale(0.02, 1, 1).rotateZ(slant).translate(0.835, 1.36, 0));
  return group;
}

/** Estacas con hilo que marcan un terreno por excavar. Las posiciones son locales al centro. */
export function stakesModel(points: readonly Vec3[]): Mesh {
  const p: BufferGeometry[] = [];
  points.forEach(([x, y, z], i) => {
    p.push(beam(V(x, y - 0.2, z), V(x + rand(-0.03, 0.03), y + 0.62, z + rand(-0.03, 0.03)), 0.026, 0.032, PAL.woodPale, 5), box([0.07, 0.09, 0.02], [x + 0.03, y + 0.52, z], i % 3 === 0 ? PAL.red : PAL.cream, [0, rand(0, 3), 0]));
    const next = points[(i + 1) % points.length];
    if (next) { const mid = V((x + next[0]) / 2, (y + next[1]) / 2 + 0.4, (z + next[2]) / 2); p.push(beam(V(x, y + 0.5, z), mid, 0.005, 0.005, PAL.cream, 3), beam(mid, V(next[0], next[1] + 0.5, next[2]), 0.005, 0.005, PAL.cream, 3)); }
  });
  return solid(p);
}

/** Obra en marcha: carretilla, pala y montones de tierra. */
export function worksModel(): Mesh {
  const p: BufferGeometry[] = [];
  const heap = (x: number, z: number, r: number): void => { p.push(paint(jitter(new SphereGeometry(r, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.62, 1), r * 0.1).translate(x, -0.05, z), PAL.soil, 0.12)); };
  heap(-0.9, 0.2, 0.85); heap(0.1, 0.55, 0.6); heap(-0.4, -0.7, 0.5);
  p.push(beam(V(-0.75, 0.35, 0.3), V(-0.35, 1.45, 0.75), 0.02, 0.02, PAL.woodPale), box([0.2, 0.28, 0.03], [-0.8, 0.28, 0.24], PAL.metal, [0.4, 0.7, 0]));
  // Carretilla
  p.push(paint(new CylinderGeometry(0.52, 0.3, 0.32, 4, 1).rotateY(Math.PI / 4).scale(1.25, 1, 0.85).translate(1.35, 0.52, -0.2), PAL.teal, 0.06), paint(jitter(new SphereGeometry(0.38, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.1, 0.5, 0.75), 0.03).translate(1.35, 0.64, -0.2), PAL.soil, 0.12), cylinder(0.17, 0.17, 0.07, 14, [2.0, 0.17, -0.2], PAL.rockDark, [Math.PI / 2, 0, 0]));
  for (const z of [-0.2, 0.2]) p.push(beam(V(2.02, 0.17, -0.2 + z * 0.3), V(0.35, 0.62, -0.2 + z * 1.3), 0.02, 0.02, PAL.woodPale), beam(V(0.95, 0.42, -0.2 + z), V(0.85, 0, -0.2 + z), 0.018, 0.018, PAL.metal, 5));
  return solid(p);
}

/** Orilla de un estanque terminado: piedras de borde y matas de junco. `at` da puntos locales sobre la orilla. */
export function shoreModel(at: (angle: number, shape: number) => Vec3, skip: number): Mesh {
  const p: BufferGeometry[] = [], free = (a: number): boolean => Math.abs(Math.atan2(Math.sin(a - skip), Math.cos(a - skip))) > 0.42;
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2 + rand(-0.08, 0.08);
    if (!free(a) || rand() < 0.25) continue;
    const [x, y, z] = at(a, rand(0.9, 0.99)), r = rand(0.12, 0.3);
    p.push(paint(jitter(new IcosahedronGeometry(r, 1), r * 0.16).scale(1.25, 0.62, 1).rotateY(rand(0, 6)).translate(x, y, z), rand() < 0.6 ? PAL.rock : PAL.rockDark, 0.08));
  }
  for (let i = 0; i < 9; i++) {
    const a = rand(0, 6.28);
    if (!free(a) || !free(a + 0.3)) continue;
    const [x, y, z] = at(a, 0.9);
    for (let k = 0; k < 11; k++) {
      const dx = rand(-0.28, 0.28), dz = rand(-0.28, 0.28), h = rand(0.7, 1.35), lean = rand(-0.14, 0.14);
      p.push(beam(V(x + dx, y - 0.15, z + dz), V(x + dx + lean, y + h, z + dz + rand(-0.14, 0.14)), 0.014, 0.003, k % 3 ? PAL.leafA : PAL.grassB, 3));
      if (k % 5 === 0) p.push(cylinder(0.026, 0.026, 0.17, 6, [x + dx + lean * 0.9, y + h * 0.93, z + dz], PAL.leather));
    }
  }
  return solid(p);
}

/** Tarima de tablas que entra al agua, con su tubo de llenado y válvula. Mira hacia +Z. */
export function deckModel(): Mesh {
  const p: BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) p.push(box([1.5 + rand(-0.05, 0.05), 0.06, 0.24], [0, 0, -0.95 + i * 0.262], PAL.wood.clone().lerp(PAL.woodPale, rand())));
  for (const x of [-0.6, 0.6]) { p.push(box([0.1, 0.12, 2.1], [x, -0.09, 0], PAL.trunk)); for (const z of [-0.2, 0.85]) p.push(cylinder(0.06, 0.07, 1.9, 7, [x, -0.95, z], PAL.trunk)); }
  p.push(cylinder(0.055, 0.055, 0.75, 7, [0.66, 0.36, 0.85], PAL.trunk), cylinder(0.075, 0.075, 0.05, 7, [0.66, 0.7, 0.85], PAL.cream));
  p.push(beam(V(-1.15, 0.12, -1.4), V(-1.15, 0.12, 0.55), 0.06, 0.06, PAL.metal, 9), beam(V(-1.15, 0.12, 0.52), V(-1.15, -0.1, 0.72), 0.06, 0.06, PAL.metal, 9), cylinder(0.085, 0.085, 0.06, 9, [-1.15, 0.12, -0.35], PAL.rockDark, [Math.PI / 2, 0, 0]), beam(V(-1.15, 0.12, -0.35), V(-1.15, 0.34, -0.35), 0.018, 0.018, PAL.rockDark, 6), cylinder(0.1, 0.1, 0.025, 10, [-1.15, 0.35, -0.35], PAL.red));
  return solid(p);
}

/** Cuarto frío de paneles blancos, con la puerta corrida, cortina de tiras y su compresor. */
export function coldRoomModel(): Mesh {
  const p: BufferGeometry[] = [], w = 3.6, d = 2.7, h = 2.55, panel = PAL.cream.clone().lerp(PAL.metal, 0.3), frame = PAL.teal;
  p.push(box([w + 0.5, 0.18, d + 0.9], [0, 0.05, 0.2], PAL.rockDark), box([w - 0.2, 0.04, d - 0.2], [0, 0.16, 0], PAL.metal));
  // Paneles con sus juntas: fondo, costados y frente con el vano de la puerta
  for (let i = 0; i < 4; i++) p.push(box([w / 4 - 0.02, h, 0.12], [-w / 2 + (i + 0.5) * (w / 4), h / 2 + 0.14, -d / 2], panel));
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) p.push(box([0.12, h, d / 3 - 0.02], [s * (w / 2 - 0.06), h / 2 + 0.14, -d / 2 + (i + 0.5) * (d / 3)], panel));
  for (const s of [-1, 1]) p.push(box([0.72, h, 0.12], [s * (w / 2 - 0.36), h / 2 + 0.14, d / 2], panel), box([0.09, 2.12, 0.18], [s * 1.06, 1.2, d / 2], frame));
  p.push(box([2.2, h - 2.1, 0.12], [0, h - (h - 2.1) / 2 + 0.14, d / 2], panel), box([2.24, 0.09, 0.18], [0, 2.28, d / 2], frame));
  // Techo volado, riel y puerta corrida
  p.push(box([w + 0.5, 0.12, d + 0.9], [0, h + 0.22, 0.2], frame), box([w + 0.3, 0.05, d + 0.7], [0, h + 0.3, 0.2], PAL.metal), box([3.5, 0.07, 0.07], [-0.65, 2.42, d / 2 + 0.13], PAL.rockDark));
  p.push(box([1.12, 2.1, 0.1], [-1.42, 1.24, d / 2 + 0.15], panel.clone().multiplyScalar(1.06)), box([1.14, 0.1, 0.12], [-1.42, 1.9, d / 2 + 0.15], frame), box([1.14, 0.1, 0.12], [-1.42, 0.55, d / 2 + 0.15], frame), box([0.05, 0.42, 0.07], [-0.98, 1.25, d / 2 + 0.24], PAL.rockDark));
  for (let i = 0; i < 4; i++) p.push(box([0.14, 2.0, 0.015], [0.5 + i * 0.13, 1.24, d / 2 - 0.02 - (i % 2) * 0.03], PAL.cream.clone().lerp(PAL.teal, 0.25), [0, 0.12 * (i % 3), 0]));
  // Lámpara, termómetro y rótulo de hielo
  p.push(cylinder(0.1, 0.14, 0.12, 8, [0, h + 0.08, d / 2 + 0.36], PAL.rockDark), box([0.2, 0.3, 0.06], [1.42, 1.5, d / 2 + 0.09], PAL.rockDark), box([0.13, 0.12, 0.02], [1.42, 1.56, d / 2 + 0.13], PAL.straw));
  for (let i = 0; i < 3; i++) p.push(box([0.5, 0.05, 0.02], [1.42, 2.0, d / 2 + 0.08], PAL.teal, [0, 0, (i * Math.PI) / 3]));
  // Compresor sobre su base, con aspas y tubería
  const cx = w / 2 + 0.52;
  p.push(box([0.72, 0.12, 1], [cx, 0.1, -0.35], PAL.rockDark), box([0.6, 0.75, 0.86], [cx, 0.55, -0.35], PAL.metal), cylinder(0.3, 0.3, 0.04, 14, [cx, 0.95, -0.35], PAL.rockDark), cylinder(0.05, 0.05, 0.07, 8, [cx, 0.97, -0.35], PAL.metal));
  for (let i = 0; i < 4; i++) p.push(box([0.24, 0.015, 0.09], [cx + Math.cos((i * Math.PI) / 2) * 0.14, 0.98, -0.35 + Math.sin((i * Math.PI) / 2) * 0.14], PAL.cream, [0.3, (-i * Math.PI) / 2, 0]));
  for (let i = 0; i < 6; i++) p.push(box([0.02, 0.05, 0.74], [cx + 0.31, 0.3 + i * 0.1, -0.35], PAL.rockDark));
  p.push(beam(V(cx - 0.28, 0.8, 0), V(w / 2 - 0.05, 1.5, 0), 0.03, 0.03, PAL.straw, 6), beam(V(cx - 0.28, 0.7, -0.15), V(w / 2 - 0.05, 1.4, -0.15), 0.02, 0.02, PAL.rockDark, 6));
  return solid(p);
}

/** Silo de lámina para alimento a granel: cilindro con anillos, tolva, patas y escalera. */
export function siloModel(): Mesh {
  const p: BufferGeometry[] = [], r = 1.05, skirt = 1.45, top = 4.3;
  for (let i = 0; i < 8; i++) p.push(cylinder(r + (i % 2) * 0.015, r + (i % 2) * 0.015, (top - skirt) / 8 + 0.005, 20, [0, skirt + (i + 0.5) * ((top - skirt) / 8), 0], PAL.metal.clone().multiplyScalar(i % 2 ? 0.94 : 1.05)));
  for (let i = 0; i <= 4; i++) p.push(cylinder(r + 0.035, r + 0.035, 0.05, 20, [0, skirt + (i * (top - skirt)) / 4, 0], PAL.metal.clone().multiplyScalar(0.8)));
  p.push(cylinder(0.14, r + 0.06, 0.62, 20, [0, top + 0.31, 0], PAL.roof), cylinder(0.17, 0.17, 0.14, 12, [0, top + 0.66, 0], PAL.metal), cylinder(r, 0.2, 0.85, 20, [0, skirt - 0.42, 0], PAL.metal.clone().multiplyScalar(0.88)), cylinder(0.16, 0.13, 0.28, 10, [0, 0.5, 0], PAL.rockDark), box([0.34, 0.05, 0.08], [0.16, 0.47, 0.14], PAL.red));
  for (let i = 0; i < 4; i++) { const a = (i + 0.5) * (Math.PI / 2), b = a + Math.PI / 2, at = (angle: number, y: number, k = 1): Vector3 => V(Math.cos(angle) * r * k, y, Math.sin(angle) * r * k); p.push(beam(at(a, 0, 1.08), at(a, 1.75, 1.0), 0.055, 0.055, PAL.trunk, 5), beam(at(a, 0.25, 1.06), at(b, 1.2, 1.02), 0.018, 0.018, PAL.trunk, 4), cylinder(0.15, 0.17, 0.08, 8, [Math.cos(a) * r * 1.08, 0.03, Math.sin(a) * r * 1.08], PAL.rockDark)); }
  for (const x of [-0.17, 0.17]) p.push(beam(V(x, 0.1, r + 0.17), V(x, top + 0.2, r + 0.17), 0.016, 0.016, PAL.trunk, 4));
  for (let i = 0; i < 14; i++) p.push(beam(V(-0.17, 0.35 + i * 0.29, r + 0.17), V(0.17, 0.35 + i * 0.29, r + 0.17), 0.012, 0.012, PAL.trunk, 4));
  // Franja pintada con el pez de la granja
  p.push(cylinder(r + 0.022, r + 0.022, 0.42, 20, [0, 3.2, 0], PAL.teal), fishGeometry("tilapia").clone().scale(0.75, 0.75, 0.2).rotateY(0).translate(0, 3.2, r + 0.05));
  return solid(p);
}

/** Sala de proceso: nave blanca con zócalo de azulejo, andén, cortina de tiras y mesa de fileteo a la vista. Mira hacia +Z. */
export function plantModel(): Mesh {
  const p: BufferGeometry[] = [], w = 8, d = 4.8, h = 3, front = d / 2, wall = PAL.cream.clone().lerp(new Color("#ffffff"), 0.35), tile = new Color("#8fb9b8"), steel = PAL.metal.clone().lerp(PAL.cream, 0.35);
  const panel = (size: Vec3, at: Vec3, color: Color): void => { p.push(box(size, at, color)); };
  panel([w + 0.9, 0.34, d + 2.1], [0, 0.02, 0.55], PAL.rock);
  for (let i = 0; i < 8; i++) panel([w / 8 - 0.015, h, 0.16], [-w / 2 + (i + 0.5) * (w / 8), h / 2 + 0.16, -front], wall);
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) panel([0.16, h, d / 5 - 0.015], [s * (w / 2), h / 2 + 0.16, -front + (i + 0.5) * (d / 5)], wall);
  // Frente: dos paños y un claro ancho por donde se ve el trabajo
  for (const [x, wide] of [[-3.1, 1.8], [3.3, 1.4]] as const) panel([wide, h, 0.16], [x, h / 2 + 0.16, front], wall);
  panel([w, 0.72, 0.16], [0, h - 0.2, front], wall);
  for (let i = 0; i < 16; i++) { const x = -w / 2 + (i + 0.5) * (w / 16); if (x < -2.2 || x > 2.6) for (let k = 0; k < 2; k++) panel([w / 16 - 0.03, 0.42, 0.04], [x, 0.42 + k * 0.45, front + 0.1], (i + k) % 2 ? tile : PAL.cream); for (let k = 0; k < 3; k++) panel([w / 16 - 0.03, 0.5, 0.03], [x, 0.5 + k * 0.53, -front + 0.1], (i + k) % 2 ? tile : PAL.cream); }
  panel([w - 0.2, 0.05, d - 0.2], [0, 0.2, 0], new Color("#a99f8e"));
  // Lámina a un agua con canalón y ventilas
  for (let i = 0; i < 19; i++) panel([0.47, 0.045, d + 1.7], [-w / 2 - 0.2 + i * 0.468, h + 0.48 + (i % 2) * 0.018, 0.35], PAL.teal.clone().lerp(PAL.metal, rand(0.1, 0.5)));
  for (const x of [-2, 1.6]) p.push(cylinder(0.24, 0.3, 0.5, 9, [x, h + 0.75, -0.6], steel), cylinder(0.08, 0.36, 0.22, 9, [x, h + 1.12, -0.6], PAL.metal));
  p.push(cylinder(0.07, 0.07, w + 0.8, 7, [0, h + 0.38, front + 1.05], PAL.metal, [0, 0, Math.PI / 2]));
  for (const x of [-3.9, 0.2, 3.9]) p.push(cylinder(0.06, 0.07, h + 0.2, 7, [x, h / 2 + 0.25, front + 1.0], PAL.metal));
  // Mesa de acero con filetes, tarja, básculas y cortina de tiras
  panel([3.5, 0.07, 0.95], [0.1, 1.05, 0.5], steel); for (const x of [-1.5, 1.7]) for (const z of [0.15, 0.85]) p.push(cylinder(0.03, 0.03, 0.85, 6, [x, 0.62, z], PAL.metal));
  for (let i = 0; i < 7; i++) p.push(fishGeometry(i % 2 ? "trout" : "tilapia").clone().scale(0.42, 0.42, 0.42).rotateX(Math.PI / 2).rotateY(1.4 + rand(-0.2, 0.2)).translate(-1.3 + i * 0.24, 1.12, 0.5 + rand(-0.1, 0.1)));
  for (let i = 0; i < 5; i++) p.push(paint(jitter(new SphereGeometry(1, 8, 5), 0.05).scale(0.07, 0.025, 0.15).translate(0.65 + i * 0.2, 1.12, 0.5), new Color(i % 2 ? "#e08a63" : "#e7c3ae"), 0.07));
  panel([0.5, 0.02, 0.36], [0.4, 1.1, 0.5], PAL.woodPale); panel([0.42, 0.1, 0.36], [-2.6, 1.2, -1.7], steel); panel([1.5, 0.95, 0.7], [-2.7, 0.68, -1.75], steel); panel([1.7, 1.9, 0.75], [2.7, 1.15, -1.75], steel);
  for (const x of [2.3, 3.1]) panel([0.03, 0.5, 0.05], [x, 1.3, -1.35], PAL.rockDark);
  for (let i = 0; i < 9; i++) panel([0.15, 2.05, 0.012], [1.35 + i * 0.145, 1.3, front - 0.05 - (i % 2) * 0.03], PAL.cream.clone().lerp(tile, 0.4));
  // Andén con cajas listas y manguera
  for (let i = 0; i < 4; i++) p.push(filletBox("trout").translate(-3.1 + (i % 2) * 0.05, 0.19 + i * 0.27, front + 0.6));
  for (let i = 0; i < 3; i++) p.push(paint(new TorusGeometry(0.23 - i * 0.02, 0.028, 5, 14).rotateX(Math.PI / 2).translate(3.3, 0.22 + i * 0.05, front + 0.55), PAL.red, 0.06));
  p.push(cylinder(0.09, 0.16, 0.14, 9, [0.2, h + 0.1, front + 0.55], PAL.rockDark));
  return solid(p);
}
