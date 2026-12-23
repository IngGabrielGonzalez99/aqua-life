import type { Mesh} from "three";
import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry, SphereGeometry, TorusGeometry, Vector3 } from "three";
import { fishGeometry } from "../fishing/fish-model.ts";
import { beam, box, cylinder, jitter, paint, rand, solid } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";
import { hex, IRON, slab } from "./city-kit.ts";
import { WALL } from "./sierra-layout.ts";

const V = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
export const CONCRETE = hex("#a39d90"), WET = hex("#6f7169"), BRICK = hex("#a35a40");
const log = (): ReturnType<typeof hex> => PAL.wood.clone().lerp(PAL.trunk, rand(0.1, 0.6));
/** Grueso del muro de los canales. */
export const THICK = 0.2;

const gable = (x: number, w: number, y0: number, y1: number, flip: boolean): BufferGeometry => {
  const a = [x, y0, -w / 2], b = [x, y0, w / 2], c = [x, y1, 0];
  return new BufferGeometry().setAttribute("position", new Float32BufferAttribute((flip ? [...a, ...b, ...c] : [...b, ...a, ...c]), 3));
};

/** Cabaña de troncos con porche, chimenea de piedra y leña apilada. Mira hacia +Z. */
export function cabinModel(): { mesh: Mesh; panes: BufferGeometry[] } {
  const p: BufferGeometry[] = [], w = 5.6, d = 4.4, h = 2.5, front = d / 2;
  p.push(box([w + 0.5, 0.7, d + 0.5], [0, 0.02, 0], PAL.rock));
  const door = -1.1, hole = (x: number, y: number): boolean => (Math.abs(x - door) < 0.62 && y < 2.4) || (Math.abs(x - 1.2) < 0.62 && y > 1.1 && y < 2.05);
  for (let i = 0; i < 11; i++) {
    const y = 0.48 + i * 0.225, over = i % 2 ? 0.28 : 0.12;
    p.push(cylinder(0.115, 0.115, w + over * 2, 7, [0, y, -front], log(), [0, 0, Math.PI / 2]));
    for (const s of [-1, 1]) p.push(cylinder(0.115, 0.115, d + 0.5 - over * 2, 7, [s * (w / 2), y + 0.1, 0], log(), [Math.PI / 2, 0, 0]));
    // Al frente los troncos se cortan en la puerta y la ventana
    let from = -w / 2 - over;
    for (let x = from; x <= w / 2 + over + 0.01; x += 0.05) {
      const end = x >= w / 2 + over - 0.01;
      if (hole(x, y) || end) { if (x - from > 0.12) p.push(cylinder(0.115, 0.115, x - from, 7, [(from + x) / 2, y, front], log(), [0, 0, Math.PI / 2])); from = x + 0.05; }
    }
  }
  p.push(slab([w - 0.1, h, 0.06], [0, 1.6, -front + 0.08], PAL.trunk), slab([0.06, h, d - 0.1], [-w / 2 + 0.08, 1.6, 0], PAL.trunk), slab([0.06, h, d - 0.1], [w / 2 - 0.08, 1.6, 0], PAL.trunk));
  p.push(box([1.18, 2.02, 0.09], [door, 1.36, front + 0.02], PAL.teal), box([0.06, 0.12, 0.06], [door + 0.42, 1.35, front + 0.1], IRON));
  for (const y of [0.75, 1.95]) p.push(box([1.02, 0.09, 0.03], [door, y, front + 0.08], PAL.woodPale));
  p.push(box([1.4, 0.09, 0.2], [1.2, 1.08, front + 0.08], PAL.woodPale), box([1.4, 0.09, 0.14], [1.2, 2.1, front + 0.08], PAL.woodPale), box([0.06, 0.95, 0.07], [1.2, 1.6, front + 0.03], PAL.woodPale), box([1.2, 0.05, 0.07], [1.2, 1.62, front + 0.03], PAL.woodPale));
  // Techo de tejamanil a dos aguas, volado sobre el porche
  const ridge = 4.5, back = -front - 0.55, eave = front + 1.75;
  for (const [z1, run] of [[back, -back], [eave, eave]] as const) {
    const y1 = z1 < 0 ? 2.75 : 2.45, tilt = Math.atan2(ridge - y1, run), rows = z1 < 0 ? 7 : 9;
    for (let r = 0; r < rows; r++) for (let c = 0; c < 13; c++) {
      const t = (r + 0.5) / rows;
      p.push(box([0.52, 0.05, Math.hypot(run, ridge - y1) / rows + 0.13], [-3.12 + c * 0.52 + (r % 2) * 0.08, ridge + (y1 - ridge) * t + 0.05, z1 * t], PAL.trunk.clone().lerp(PAL.rock, rand(0.15, 0.6)), [z1 > 0 ? tilt : -tilt, 0, 0]));
    }
  }
  p.push(box([w + 1.1, 0.12, 0.26], [0, ridge + 0.1, 0], PAL.trunk));
  for (const s of [-1, 1]) p.push(paint(gable((s * w) / 2, d + 0.3, 2.75, ridge - 0.05, s < 0), PAL.wood, 0.06), paint(gable((s * w) / 2 - s * 0.03, d + 0.3, 2.75, ridge - 0.05, s > 0), PAL.trunk, 0.06));
  // Porche
  for (let i = 0; i < 12; i++) p.push(box([w / 12 - 0.02, 0.1, 1.75], [-w / 2 + (i + 0.5) * (w / 12), 0.33, front + 0.95], PAL.woodPale.clone().multiplyScalar(rand(0.82, 1.05))));
  for (const x of [-2.65, -0.2, 2.65]) p.push(cylinder(0.08, 0.1, 2.2, 7, [x, 1.4, front + 1.6], PAL.trunk));
  p.push(cylinder(0.05, 0.05, 2.8, 6, [1.22, 1.12, front + 1.6], PAL.wood, [0, 0, Math.PI / 2]), box([1.3, 0.18, 0.5], [door, 0.12, front + 2.05], PAL.rock));
  // Chimenea de piedra bola
  for (let i = 0; i < 46; i++) { const y = 0.2 + Math.floor(i / 4) * 0.42, a = (i % 4) * 1.57 + (Math.floor(i / 4) % 2) * 0.7; p.push(paint(jitter(new IcosahedronGeometry(0.33, 0), 0.05).scale(1, 0.75, 1).translate(w / 2 + 0.42 + Math.cos(a) * 0.24, y, -0.6 + Math.sin(a) * 0.3), rand() < 0.5 ? PAL.rock : PAL.rockDark, 0.1)); }
  for (let i = 0; i < 18; i++) p.push(cylinder(0.085, 0.085, 0.62, 7, [-w / 2 - 0.42, 0.42 + Math.floor(i / 6) * 0.17, -1.2 + (i % 6) * 0.19 + (Math.floor(i / 6) % 2) * 0.09], PAL.trunk.clone().lerp(PAL.woodPale, rand(0, 0.7)), [0, 0, Math.PI / 2]));
  p.push(box([1.3, 0.07, 0.38], [1.35, 0.78, front + 0.45], PAL.woodPale), box([0.08, 0.4, 0.34], [0.85, 0.57, front + 0.45], PAL.wood), box([0.08, 0.4, 0.34], [1.85, 0.57, front + 0.45], PAL.wood));
  return { mesh: solid(p), panes: [new BoxGeometry(1.18, 0.95, 0.03).translate(1.2, 1.53, front - 0.02)] };
}

/** Ahumador: horno de ladrillo con tiro alto y un tendedero donde cuelgan las truchas. Mira hacia +Z. */
export function smokehouseModel(): Mesh {
  const p: BufferGeometry[] = [], w = 2.6, d = 2.2, h = 2.3;
  p.push(box([w + 2.7, 0.16, d + 1.3], [0.95, 0.03, 0.25], PAL.rock));
  for (let row = 0; row < 12; row++) for (const [ax, az, len, turn] of [[0, -d / 2, w, 0], [-w / 2, 0, d, Math.PI / 2], [w / 2, 0, d, Math.PI / 2], [0, d / 2, w, 0]] as const) {
    const n = Math.round(len / 0.38);
    for (let i = 0; i < n; i++) {
      const u = -len / 2 + ((i + 0.5 + (row % 2) * 0.3) * len) / n, y = 0.2 + row * 0.18;
      if (az > 0 && Math.abs(u) < 0.55 && y < 1.75) continue;
      if (Math.abs(u) < len / 2) p.push(slab([len / n - 0.02, 0.16, 0.22], [turn ? ax : ax + u, y, turn ? u : az], BRICK.clone().multiplyScalar(rand(0.82, 1.1)), 0.05, [0, turn, 0]));
    }
  }
  p.push(slab([w - 0.2, h - 0.1, d - 0.2], [0, h / 2 + 0.05, -0.02], PAL.rockDark));
  // Puerta de tablas con herrajes, entreabierta la rejilla de abajo
  for (let i = 0; i < 5; i++) p.push(box([0.21, 1.42, 0.06], [-0.44 + i * 0.22, 1.03, d / 2 + 0.05], log()));
  for (const y of [0.6, 1.45]) p.push(slab([1.12, 0.07, 0.03], [0, y, d / 2 + 0.1], IRON));
  p.push(slab([0.9, 0.14, 0.05], [0, 0.22, d / 2 + 0.06], hex("#d8752f")), slab([1.5, 0.2, 0.3], [0, 1.9, d / 2 + 0.02], PAL.woodPale));
  // Techo de lámina y tiro con sombrerete
  for (let i = 0; i < 9; i++) p.push(box([0.36, 0.035, d + 0.8], [-1.45 + i * 0.362, h + 0.28 + (i % 2) * 0.012, 0.05], PAL.metal.clone().lerp(PAL.roof, rand(0.1, 0.5)), [-0.14, 0, 0]));
  p.push(cylinder(0.2, 0.26, 2.1, 10, [-0.6, h + 1.0, -0.5], BRICK), cylinder(0.3, 0.3, 0.1, 10, [-0.6, h + 2.05, -0.5], PAL.rock), cylinder(0.05, 0.36, 0.2, 10, [-0.6, h + 2.36, -0.5], PAL.roof), ...[0, 1, 2].map((i) => cylinder(0.02, 0.02, 0.25, 5, [-0.6 + Math.cos(i * 2.1) * 0.22, h + 2.2, -0.5 + Math.sin(i * 2.1) * 0.22], IRON)));
  // Tendedero cubierto: varas con trucha ahumada
  for (const x of [1.75, 3.05]) for (const z of [-0.75, 0.95]) p.push(cylinder(0.06, 0.07, 2.2, 6, [x, 1.15, z], PAL.trunk));
  for (let i = 0; i < 5; i++) p.push(box([0.4, 0.04, 2.2], [1.6 + i * 0.4, 2.3 + (i % 2) * 0.012, 0.1], PAL.metal.clone().multiplyScalar(rand(0.8, 1)), [0.08, 0, 0]));
  for (const [y, z] of [[1.95, -0.45], [1.95, 0.1], [1.95, 0.65]] as const) {
    p.push(cylinder(0.022, 0.022, 1.5, 5, [2.4, y, z], PAL.woodPale, [0, 0, Math.PI / 2]));
    for (let i = 0; i < 6; i++) p.push(paint(fishGeometry("trout").clone().scale(0.4, 0.4, 0.4).rotateZ(Math.PI / 2).rotateY(rand(-0.3, 0.3)).translate(1.8 + i * 0.24, y - 0.24, z), hex("#a8632c"), 0.14));
  }
  p.push(box([1.35, 0.06, 0.5], [2.4, 0.82, -0.72], PAL.woodPale), ...[1.85, 2.95].map((x) => box([0.07, 0.78, 0.42], [x, 0.42, -0.72], PAL.wood)));
  for (let i = 0; i < 10; i++) p.push(cylinder(0.075, 0.075, 0.6, 6, [-1.75, 0.2 + Math.floor(i / 4) * 0.15, -0.5 + (i % 4) * 0.17 + Math.floor(i / 4) * 0.07], PAL.trunk.clone().lerp(PAL.woodPale, rand(0, 0.6)), [0, 0, Math.PI / 2]));
  return solid(p);
}

/** Canal de concreto en tramos colados, con rebosadero, ranuras para la malla y pasillo de tablas. El agua entra por +X. */
export function canalModel(halfX: number, halfZ: number): Mesh {
  const p: BufferGeometry[] = [], n = Math.round(halfX), step = (halfX * 2) / n, top = WALL, tall = WALL + 0.3;
  for (let i = 0; i < n; i++) {
    const x = -halfX + (i + 0.5) * step, tone = CONCRETE.clone().multiplyScalar(rand(0.9, 1.06));
    for (const s of [-1, 1]) {
      const z = s * (halfZ + THICK / 2);
      p.push(slab([step - 0.012, tall, THICK], [x, top - tall / 2, z], tone, 0.03), slab([step - 0.012, 0.07, THICK + 0.09], [x, top + 0.02, z], tone.clone().multiplyScalar(1.1), 0.03));
      p.push(slab([step, 0.3, 0.012], [x, 0.4, z - s * (THICK / 2 + 0.003)], WET.clone().lerp(PAL.pineLit, 0.35), 0.1));
    }
    p.push(slab([step, 0.08, halfZ * 2], [x, -0.03, 0], WET.clone().multiplyScalar(rand(0.75, 0.95)), 0.05));
  }
  // Contrafuertes por fuera
  for (let i = 1; i < n; i += 3) for (const s of [-1, 1]) p.push(slab([0.18, top - 0.1, 0.16], [-halfX + i * step, (top - 0.1) / 2, s * (halfZ + THICK + 0.07)], CONCRETE.clone().multiplyScalar(0.86)));
  for (const s of [-1, 1]) p.push(slab([THICK, tall, halfZ * 2 + THICK * 2], [s * (halfX + THICK / 2), top - tall / 2 - (s < 0 ? 0 : 0), 0], CONCRETE, 0.03));
  // Mallas en los dos extremos y dos mamparas donde se separa por tallas
  for (const x of [-halfX + 0.5, halfX - 0.5]) {
    p.push(slab([0.05, 0.06, halfZ * 2], [x, top - 0.02, 0], PAL.woodPale), slab([0.05, 0.06, halfZ * 2], [x, 0.06, 0], PAL.wood));
    for (let i = 0; i <= Math.round(halfZ * 16); i++) p.push(cylinder(0.008, 0.008, top - 0.06, 3, [x, top / 2, -halfZ + (i * halfZ * 2) / Math.round(halfZ * 16)], IRON));
  }
  // Salida: tubo de nivel y registro
  p.push(slab([0.75, 0.42, 1.0], [-halfX - 0.55, 0.14, 0], CONCRETE.clone().multiplyScalar(0.9)), slab([0.55, 0.03, 0.8], [-halfX - 0.55, 0.36, 0], WET), cylinder(0.09, 0.09, 0.55, 9, [-halfX - 0.55, 0.42, 0.2], PAL.teal), cylinder(0.11, 0.11, 0.06, 9, [-halfX - 0.55, 0.7, 0.2], PAL.cream));
  // Pasillo de tablas del lado de abajo
  const planks = Math.round(halfX * 2 / 0.3);
  for (let i = 0; i < planks; i++) p.push(box([0.27, 0.045, 0.72], [-halfX + (i + 0.5) * (halfX * 2 / planks), 0.05, -halfZ - THICK - 0.58], PAL.wood.clone().lerp(PAL.woodPale, rand()), [0, rand(-0.03, 0.03), 0]));
  return solid(p);
}

/** Toma del arroyo: canaleta de madera sobre burros y compuerta de guillotina con su volante. Local: la boca queda en el origen y viene de +X. */
export function intakeModel(length: number): { mesh: Mesh; wheel: Mesh; board: Mesh } {
  const p: BufferGeometry[] = [], y = WALL + 0.24;
  p.push(box([length, 0.05, 0.5], [length / 2 - 0.15, y, 0], PAL.wood));
  for (const s of [-1, 1]) p.push(box([length, 0.24, 0.05], [length / 2 - 0.15, y + 0.1, s * 0.26], PAL.woodPale));
  for (let x = 0.7; x < length; x += 1.5) { for (const s of [-1, 1]) p.push(beam(V(x, y - 0.02, s * 0.2), V(x, -0.5, s * 0.36), 0.045, 0.045, PAL.trunk, 5)); p.push(box([0.08, 0.08, 0.72], [x, y - 0.06, 0], PAL.trunk)); }
  const gx = 1.15;
  for (const s of [-1, 1]) p.push(box([0.1, 1.05, 0.09], [gx, y + 0.42, s * 0.33], PAL.trunk));
  p.push(box([0.14, 0.09, 0.84], [gx, y + 0.97, 0], PAL.trunk), cylinder(0.02, 0.02, 1.0, 6, [gx, y + 0.72, 0], IRON));
  const ring = paint(new TorusGeometry(0.2, 0.022, 6, 16).rotateX(Math.PI / 2), PAL.red, 0.05), spokes = [0, 1, 2].map((i) => cylinder(0.013, 0.013, 0.4, 5, [0, 0, 0], PAL.red, [Math.PI / 2, (i * Math.PI) / 3, 0]));
  const wheel = solid([ring, ...spokes, cylinder(0.04, 0.04, 0.08, 8, [0, 0, 0], IRON)]), board = solid([box([0.045, 0.34, 0.5], [0, 0, 0], PAL.wood), box([0.055, 0.05, 0.5], [0, 0.1, 0], IRON)]);
  wheel.position.set(gx, y + 1.12, 0);
  board.position.set(gx, y + 0.17, 0);
  return { mesh: solid(p), wheel, board };
}

/** Cimbra y varilla mientras se cuela un canal. */
export function formworkModel(halfX: number, halfZ: number): Mesh {
  const p: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) p.push(box([halfX * 2, 0.24, 0.04], [0, 0.14 + i * 0.26, s * (halfZ + 0.3)], PAL.woodPale.clone().multiplyScalar(rand(0.8, 1.05))));
    for (let x = -halfX + 0.4; x < halfX; x += 1.5) p.push(box([0.07, 0.95, 0.07], [x, 0.42, s * (halfZ + 0.36)], PAL.wood), beam(V(x, 0.7, s * (halfZ + 0.38)), V(x, 0, s * (halfZ + 0.95)), 0.03, 0.03, PAL.wood, 5));
    for (let x = -halfX + 0.15; x < halfX; x += 0.42) p.push(cylinder(0.009, 0.009, 1.15, 4, [x, 0.55, s * (halfZ + 0.12)], PAL.roof));
    for (const y of [0.4, 0.75]) p.push(cylinder(0.009, 0.009, halfX * 2, 4, [0, y, s * (halfZ + 0.12)], PAL.roof, [0, 0, Math.PI / 2]));
  }
  p.push(paint(jitter(new SphereGeometry(0.75, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.2, 0.6, 1), 0.07).translate(-halfX - 1.2, 0, 0.3), PAL.sand, 0.1), paint(new CylinderGeometry(0.34, 0.26, 0.5, 9).rotateZ(0.6).translate(-halfX - 1.1, 0.75, -1), PAL.canvasCloth, 0.05), box([0.8, 0.5, 0.5], [-halfX - 1.1, 0.3, -1], IRON));
  return solid(p);
}

/** Muellecito de la laguna. Local: arranca en el origen y entra al agua hacia +X. */
export function pierModel(length: number, halfWidth: number): Mesh {
  const p: BufferGeometry[] = [], n = Math.round(length / 0.33);
  for (let i = 0; i < n; i++) p.push(box([0.3, 0.06, halfWidth * 2 + rand(-0.06, 0.06)], [(i + 0.5) * (length / n), -0.03, 0], PAL.wood.clone().lerp(PAL.woodPale, rand()), [0, rand(-0.02, 0.02), 0]));
  for (const z of [-halfWidth + 0.15, halfWidth - 0.15]) { p.push(box([length, 0.12, 0.1], [length / 2, -0.12, z], PAL.trunk)); for (let x = 0.5; x < length; x += 2) p.push(cylinder(0.07, 0.09, 3, 6, [x, -1.5 + (x > length - 2 ? 0.7 : 0), z * 1.12], PAL.trunk)); }
  p.push(cylinder(0.16, 0.12, 0.28, 10, [length - 0.6, 0.14, -halfWidth + 0.3], PAL.metal), box([0.9, 0.05, 0.34], [length * 0.55, 0.42, halfWidth - 0.24], PAL.woodPale), ...[-0.35, 0.35].map((k) => box([0.06, 0.4, 0.3], [length * 0.55 + k, 0.2, halfWidth - 0.24], PAL.wood)));
  return solid(p);
}

/** Aile de ribera: tronco delgado y copa clara. */
export function alder(): BufferGeometry[] {
  const h = rand(5, 7), p = [cylinder(0.07, 0.17, h * 0.8, 6, [0, h * 0.4, 0], PAL.cream.clone().lerp(PAL.trunk, 0.45))];
  for (let i = 0; i < 9; i++) { const a = i * 2.4, t = 0.42 + i * 0.062, d = h * 0.17 * (1.25 - t), r = h * (0.17 - t * 0.06); p.push(paint(jitter(new IcosahedronGeometry(r, 0), r * 0.2).scale(1.1, 0.9, 1.1).translate(Math.cos(a) * d, h * t, Math.sin(a) * d), PAL.leafB.clone().lerp(PAL.leafA, rand(0, 0.8)), 0.13)); }
  return p;
}
