import { BoxGeometry, BufferGeometry, CylinderGeometry, Color, Float32BufferAttribute, IcosahedronGeometry, Matrix4, Mesh, Vector3 } from "three";
import type { Group, MeshStandardMaterial } from "three";
import { made } from "../render/finish.ts";
import { box, cylinder, jitter, merge, paint, rand, solid } from "../render/geometry.ts";
import type { Vec3 } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";
import { fromLocal } from "./buildings.ts";
import type { Colliders } from "./colliders.ts";
import type { Nearby } from "./east-terrain.ts";
import type { Lamps } from "./lamps.ts";
import { broadleaf, signMatrix } from "./roadside.ts";
import { CITY, CURB } from "./route.ts";
import type { SignSpec } from "./signs.ts";

export const V = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
export const hex = (c: string): Color => new Color(c);
export const FLOOR = CITY.y + CURB;
/** Encalados del pueblo: muro y guardapolvo. */
const PAINT = {
  ochre: [hex("#d6a04a"), hex("#8c3f2b")], blue: [hex("#7fa7b5"), hex("#2f5470")], rose: [hex("#cf8f7c"), hex("#7c3a3a")], white: [hex("#e6dcc4"), hex("#a5492f")], green: [hex("#9bb07c"), hex("#4c6b45")],
  terracotta: [hex("#c4704a"), hex("#6d3524")], yellow: [hex("#e0bd68"), hex("#3f6a68")], lilac: [hex("#b3a0b4"), hex("#5d4866")], cream: [hex("#dcc9a0"), hex("#5f7a4c")],
} as const;
type PaintName = keyof typeof PAINT;
export const IRON = made(hex("#34363a"), "metal"), CANTERA = made(hex("#c9b08c"), "stone"), DARK = hex("#3a2f28"), TILE_ROOF = hex("#a8583a"), RUBBER = hex("#242321");

/** Bloque liso, sin las irregularidades de la madera. */
export const slab = (size: Vec3, at: Vec3, color: Color, vary = 0.035, rot: Vec3 = [0, 0, 0]): BufferGeometry => paint(new BoxGeometry(...size).rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]).translate(...at), color, vary);

export interface Place { readonly x: number; readonly z: number; readonly yaw: number }
export interface House { readonly x: number; readonly z: number; readonly yaw: number; readonly w: number; readonly depth?: number; readonly floors?: 1 | 2; readonly paint: PaintName; readonly roof?: "tile" | "flat"; readonly shop?: { readonly sign: string; readonly small: string } }

export class CityBuilder {
  /** Piezas por zona para que la cámara descarte lo que no mira. */
  readonly #sectors = new Map<number, BufferGeometry[]>();
  readonly #glass = new Map<number, BufferGeometry[]>();
  readonly signs: SignSpec[] = [];
  readonly colliders: Colliders;
  readonly lamps: Lamps;
  /** Altura del piso donde se construye. */
  readonly floor: number;
  constructor(colliders: Colliders, lamps: Lamps, floor = FLOOR) { this.colliders = colliders; this.lamps = lamps; this.floor = floor; }

  static sector(x: number, z: number): number { return Math.floor((x - 600) / 36) * 10 + (z < -56 ? 1 : 0); }
  #push(map: Map<number, BufferGeometry[]>, parts: readonly BufferGeometry[], at: Place, y: number): void {
    const m = new Matrix4().makeRotationY(at.yaw).setPosition(at.x, y, at.z), key = CityBuilder.sector(at.x, at.z), list = map.get(key) ?? [];
    map.set(key, list);
    for (const p of parts) list.push(p.applyMatrix4(m));
  }
  add(at: Place, parts: readonly BufferGeometry[], y = this.floor): void { this.#push(this.#sectors, parts, at, y); }
  glass(at: Place, parts: readonly BufferGeometry[]): void { this.#push(this.#glass, parts, at, this.floor); }
  block(at: Place, lx: number, lz: number, halfX: number, halfZ: number, height?: number): void { this.colliders.addBlock({ ...fromLocal(at, lx, lz), yaw: at.yaw, halfX, halfZ, ...(height === undefined ? {} : { viewHeight: this.floor + height }) }); }
  sign(at: Place, lx: number, y: number, lz: number, spec: Omit<SignSpec, "at">, turn = 0): void { const p = fromLocal(at, lx, lz); this.signs.push({ ...spec, at: signMatrix(p.x, this.floor + y, p.z, at.yaw + turn) }); }

  build(root: Group, nearby: Nearby, glow: MeshStandardMaterial): void {
    for (const parts of this.#sectors.values()) { const mesh = solid(parts); root.add(mesh); mesh.geometry.computeBoundingSphere(); const s = mesh.geometry.boundingSphere; if (s) nearby.add(mesh, s.center.x, s.center.z, s.radius + 250); }
    for (const parts of this.#glass.values()) { const mesh = new Mesh(merge(parts), glow); root.add(mesh); mesh.geometry.computeBoundingSphere(); const s = mesh.geometry.boundingSphere; if (s) nearby.add(mesh, s.center.x, s.center.z, s.radius + 170); }
  }

  /** Ventana con marco de cantera, reja y repisa. */
  #window(at: Place, p: BufferGeometry[], x: number, y: number, w: number, h: number, grille: boolean): void {
    p.push(slab([w + 0.3, 0.14, 0.14], [x, y + h / 2 + 0.07, 0.05], CANTERA), slab([w + 0.4, 0.12, 0.24], [x, y - h / 2 - 0.06, 0.08], CANTERA));
    for (const s of [-1, 1]) p.push(slab([0.14, h, 0.12], [x + s * (w / 2 + 0.07), y, 0.04], CANTERA));
    p.push(slab([0.05, h, 0.05], [x, y, 0.045], DARK), slab([w, 0.05, 0.05], [x, y + h * 0.18, 0.045], DARK));
    const pane = new BoxGeometry(w, h, 0.03).translate(x, y, 0.015);
    this.glass(at, [pane]);
    if (!grille) return;
    const bars = Math.round(w / 0.17);
    for (let i = 0; i <= bars; i++) p.push(cylinder(0.012, 0.012, h + 0.1, 4, [x - w / 2 + (i * w) / bars, y, 0.2], IRON));
    for (const k of [-0.45, 0, 0.45]) p.push(slab([w + 0.05, 0.03, 0.03], [x, y + k * h, 0.2], IRON));
  }
  #door(p: BufferGeometry[], x: number, w: number, h: number, color: Color): void {
    p.push(slab([w + 0.4, 0.2, 0.18], [x, h + 0.1, 0.06], CANTERA), slab([w + 0.5, 0.12, 0.5], [x, 0.03, 0.18], CANTERA));
    for (const s of [-1, 1]) p.push(slab([0.2, h, 0.16], [x + s * (w / 2 + 0.1), h / 2, 0.05], CANTERA));
    for (const s of [-1, 1]) { p.push(slab([w / 2 - 0.015, h, 0.05], [x + (s * w) / 4, h / 2, 0.02], color)); for (const k of [0.25, 0.72]) p.push(slab([w / 2 - 0.2, h * 0.34, 0.03], [x + (s * w) / 4, h * k, 0.055], color.clone().multiplyScalar(1.18))); p.push(paint(new IcosahedronGeometry(0.035, 0).translate(x + s * 0.09, h * 0.48, 0.08), PAL.straw)); }
  }
  /** Tejado de una o dos aguas con canales marcados. */
  #tiles(p: BufferGeometry[], x0: number, x1: number, zEave: number, yEave: number, zRidge: number, yRidge: number): void {
    const n = Math.round((x1 - x0) / 0.42), run = zRidge - zEave, rise = yRidge - yEave, length = Math.hypot(run, rise), tilt = Math.atan2(rise, -run);
    for (let i = 0; i < n; i++) {
      const x = x0 + ((i + 0.5) * (x1 - x0)) / n, tone = TILE_ROOF.clone().lerp(PAL.roof, rand(0, 0.6)).multiplyScalar(rand(0.88, 1.14)), g = new CylinderGeometry(0.15, 0.17, length, 5, 1, true, -Math.PI / 2, Math.PI);
      p.push(paint(g.rotateX(-Math.PI / 2).rotateX(-0).applyMatrix4(new Matrix4().makeRotationX(run < 0 ? tilt : Math.PI - tilt)).translate(x, (yEave + yRidge) / 2, (zEave + zRidge) / 2), tone, 0.05));
    }
    p.push(slab([x1 - x0, 0.08, length], [(x0 + x1) / 2, (yEave + yRidge) / 2 - 0.05, (zEave + zRidge) / 2], TILE_ROOF.clone().multiplyScalar(0.7), 0.05, [run < 0 ? tilt : Math.PI - tilt, 0, 0]));
  }

  house(h: House): void {
    const p: BufferGeometry[] = [], { w } = h, depth = h.depth ?? 8, floors = h.floors ?? 1, height = floors === 2 ? 6.3 : h.shop ? 4.35 : rand(3.5, 3.9), [wall, base] = PAINT[h.paint], open = h.shop ? 3.4 : 0, tile = (h.roof ?? "flat") === "tile";
    const doors = [hex("#5b3b28"), hex("#2f5a5a"), hex("#6b2f28"), hex("#3f5b3a")], door = doors[Math.floor(rand(0, 4))] as Color;
    // Cuerpo. Los locales tienen el frente abierto: se entra bajo el dintel
    const bodyZ = -open - (depth - open) / 2;
    p.push(slab([w, height, depth - open], [0, height / 2, bodyZ], wall), slab([w + 0.06, 0.95, depth - open + 0.06], [0, 0.475, bodyZ], base));
    if (h.shop) {
      const top = 2.75;
      p.push(slab([w, height - top, open + 0.1], [0, (height + top) / 2, -open / 2], wall), slab([w - 0.6, 0.12, 0.12], [0, top + 0.02, 0.02], CANTERA));
      for (const s of [-1, 1]) p.push(slab([0.45, top, open + 0.1], [s * (w / 2 - 0.225), top / 2, -open / 2], wall), slab([0.52, 0.95, open + 0.14], [s * (w / 2 - 0.225), 0.475, -open / 2], base), slab([0.6, 0.22, 0.6], [s * (w / 2 - 0.25), top - 0.1, -0.12], CANTERA));
      for (let i = 0; i < 6; i++) p.push(box([0.16, 0.18, open], [-w / 2 + 0.9 + (i * (w - 1.8)) / 5, top - 0.1, -open / 2], PAL.trunk));
      p.push(slab([w - 0.9, 0.03, open], [0, 0.01, -open / 2], hex("#a5674a"), 0.09));
      const width = Math.min(w - 1.6, 6.4);
      p.push(slab([width + 0.16, 0.98, 0.07], [0, top + 0.68, 0.05], PAL.trunk));
      this.sign(h, 0, top + 0.68, 0.1, { text: h.shop.sign, small: h.shop.small, width, height: 0.86, background: `#${base.getHexString()}`, ink: "#f6ead0", border: `#${wall.clone().lerp(PAL.cream, 0.4).getHexString()}` });
      this.block(h, -(w / 2 - 0.22), -open / 2, 0.26, open / 2, height); this.block(h, w / 2 - 0.22, -open / 2, 0.26, open / 2, height);
      this.block(h, 0, bodyZ, w / 2, (depth - open) / 2, height);
      this.lamps.add(V(fromLocal(h, 0, -1).x, this.floor + 2.4, fromLocal(h, 0, -1).z), 10);
    } else {
      const bays = Math.max(2, Math.round(w / 2.7)), step = w / bays, at = Math.floor(rand(0, bays));
      for (let i = 0; i < bays; i++) { const x = -w / 2 + (i + 0.5) * step; if (i === at) this.#door(p, x, 1.25, 2.35, door); else this.#window(h, p, x, 1.72, 1.05, 1.5, true); }
      this.block(h, 0, -depth / 2, w / 2, depth / 2, height);
    }
    if (floors === 2) {
      if (!h.shop) p.push(slab([w + 0.12, 0.16, 0.2], [0, 3.35, 0.04], CANTERA));
      const bays = Math.max(2, Math.round(w / 3));
      for (let i = 0; i < bays; i++) {
        const x = -w / 2 + ((i + 0.5) * w) / bays;
        if (h.shop && i !== Math.floor(bays / 2) && bays > 3) { this.#window(h, p, x, 5, 1, 1.35, false); continue; }
        this.#window(h, p, x, 4.95, 1, 1.8, false);
        p.push(slab([1.7, 0.1, 0.7], [x, 3.98, 0.34], CANTERA), slab([1.7, 0.04, 0.04], [x, 4.86, 0.66], IRON));
        for (let k = 0; k <= 9; k++) p.push(cylinder(0.012, 0.012, 0.86, 4, [x - 0.83 + k * 0.184, 4.43, 0.66], IRON));
        for (const s of [-1, 1]) p.push(slab([0.03, 0.86, 0.03], [x + s * 0.83, 4.43, 0.34], IRON), slab([0.04, 0.04, 0.66], [x + s * 0.83, 4.86, 0.34], IRON));
        for (let k = 0; k < 4; k++) p.push(paint(jitter(new IcosahedronGeometry(0.13, 0), 0.03).translate(x - 0.6 + k * 0.4, 4.16, 0.58), k % 2 ? PAL.leafA : [PAL.red, hex("#d77a9b"), PAL.straw][Math.floor(rand(0, 3))] as Color, 0.12));
      }
    }
    if (tile) {
      const ridge = height + 1.5;
      this.#tiles(p, -w / 2 - 0.15, w / 2 + 0.15, 0.6, height + 0.02, -depth / 2, ridge);
      this.#tiles(p, -w / 2 - 0.15, w / 2 + 0.15, -depth - 0.4, height + 0.02, -depth / 2, ridge);
      p.push(cylinder(0.16, 0.16, w + 0.4, 6, [0, ridge + 0.06, -depth / 2], TILE_ROOF, [0, 0, Math.PI / 2]));
      for (const s of [-1, 1]) p.push(paint(new BufferGeometry().setAttribute("position", new Float32BufferAttribute(s > 0 ? [w / 2, height, 0, w / 2, height, -depth, w / 2, ridge, -depth / 2] : [-w / 2, height, -depth, -w / 2, height, 0, -w / 2, ridge, -depth / 2], 3)), wall));
      for (let i = 0; i <= Math.floor(w / 0.9); i++) p.push(box([0.1, 0.14, 0.7], [-w / 2 + 0.2 + i * 0.88, height - 0.05, 0.25], PAL.trunk));
    } else {
      // Pretil con cornisa y gárgolas
      p.push(slab([w + 0.16, 0.14, 0.24], [0, height + 0.02, 0.02], CANTERA));
      for (const [lx, lz, sx, sz] of [[0, -0.1, w, 0.22], [0, -depth + 0.1, w, 0.22], [-w / 2 + 0.1, -depth / 2, 0.22, depth], [w / 2 - 0.1, -depth / 2, 0.22, depth]] as const) p.push(slab([sx, 0.55, sz], [lx, height + 0.32, lz], wall), slab([sx + 0.08, 0.08, sz + 0.08], [lx, height + 0.62, lz], CANTERA));
      for (let i = 0; i < 2; i++) p.push(cylinder(0.06, 0.06, 0.6, 6, [(i - 0.5) * w * 0.62, height - 0.12, 0.3], TILE_ROOF, [Math.PI / 2 + 0.12, 0, 0]));
      // Tinaco y varilla en la azotea
      if (rand() < 0.6) { const x = rand(-w / 4, w / 4); p.push(cylinder(0.55, 0.55, 0.95, 10, [x, height + 1.15, -depth * 0.6], IRON), cylinder(0.2, 0.55, 0.25, 10, [x, height + 1.75, -depth * 0.6], IRON), slab([1.4, 0.5, 1.4], [x, height + 0.4, -depth * 0.6], CANTERA)); }
    }
    this.add(h, p);
  }

  lampPost(x: number, z: number): void {
    const p = [cylinder(0.13, 0.17, 0.3, 8, [0, 0.12, 0], IRON), cylinder(0.05, 0.075, 3.1, 8, [0, 1.6, 0], IRON), cylinder(0.09, 0.09, 0.07, 8, [0, 2.4, 0], IRON), slab([0.34, 0.05, 0.34], [0, 3.12, 0], IRON), cylinder(0.05, 0.27, 0.2, 4, [0, 3.66, 0], IRON), ...[-1, 1].flatMap((a) => [-1, 1].map((b) => slab([0.025, 0.42, 0.025], [a * 0.13, 3.35, b * 0.13], IRON)))], at = { x, z, yaw: 0 };
    this.add(at, p);
    this.glass(at, [new BoxGeometry(0.2, 0.36, 0.2).translate(0, 3.35, 0)]);
    this.colliders.addCircle(x, z, 0.2);
    this.lamps.add(V(x, this.floor + 3.2, z), 13);
  }
  bench(at: Place): void {
    const p: BufferGeometry[] = [];
    for (const x of [-0.75, 0.75]) p.push(slab([0.06, 0.45, 0.46], [x, 0.22, 0], IRON), slab([0.06, 0.5, 0.05], [x, 0.66, -0.23], IRON, 0.03, [-0.14, 0, 0]));
    for (let i = 0; i < 4; i++) p.push(box([1.75, 0.04, 0.1], [0, 0.47, -0.16 + i * 0.12], hex("#3f6b4d")));
    for (let i = 0; i < 3; i++) p.push(box([1.75, 0.1, 0.035], [0, 0.6 + i * 0.13, -0.24 - i * 0.018], hex("#3f6b4d")));
    this.add(at, p);
    this.block(at, 0, 0, 0.88, 0.28);
  }
  tree(x: number, z: number, scale: number, trimmed: boolean): void {
    if (!trimmed) { this.add({ x, z, yaw: rand(0, 6) }, [broadleaf(rand() < 0.3 ? hex("#7a5a9a") : PAL.leafA).scale(scale, scale, scale)], CITY.y - 0.05); this.colliders.addCircle(x, z, 0.35, 1.6); return; }
    // Laurel recortado, como en las plazas
    const p = [cylinder(0.12, 0.18, 2.1, 7, [0, 1, 0], PAL.cream), cylinder(0.12, 0.12, 0.7, 7, [0, 2.3, 0], PAL.trunk), cylinder(0.75, 0.85, 0.42, 10, [0, 0.18, 0], CANTERA), cylinder(0.68, 0.68, 0.06, 10, [0, 0.4, 0], PAL.soil)];
    p.push(paint(jitter(new IcosahedronGeometry(1.45, 1), 0.12).scale(1, 0.82, 1).translate(0, 3.3, 0), PAL.pineLit.clone().lerp(PAL.leafA, 0.4), 0.13));
    this.add({ x, z, yaw: rand(0, 6) }, p.map((g) => g.scale(scale, scale, scale)));
    this.colliders.addCircle(x, z, 0.85 * scale);
  }
}

// ---------- Piezas de los locales ----------

/** Copia de un modelo, colocada y girada. */
export const local = (g: BufferGeometry, x: number, y: number, z: number, yaw = 0, k = 1): BufferGeometry => g.clone().scale(k, k, k).rotateY(yaw).translate(x, y, z);
export const counter = (w: number, z: number, wood: Color): BufferGeometry[] => [slab([w, 0.9, 0.5], [0, 0.45, z], wood), box([w + 0.16, 0.07, 0.66], [0, 0.94, z], PAL.woodPale), ...Array.from({ length: Math.round(w) }, (_, i) => slab([0.7, 0.62, 0.03], [-w / 2 + 0.5 + i * ((w - 1) / Math.max(1, Math.round(w) - 1)), 0.46, z + 0.26], wood.clone().multiplyScalar(1.2)))];
