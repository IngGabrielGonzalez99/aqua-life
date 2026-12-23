import type { Color} from "three";
import { Bone, BufferAttribute, BufferGeometry, MeshStandardMaterial, Skeleton, SkinnedMesh } from "three";
import { rand } from "../render/geometry.ts";
import { finish } from "../render/surface.ts";
import { PAL } from "../render/palette.ts";

export const BONES = {
  hips: [null, 0, 0.95, 0], spine: ["hips", 0, 1.08, 0], chest: ["spine", 0, 1.25, 0], neck: ["chest", 0, 1.48, 0], head: ["neck", 0, 1.55, 0],
  upperArmL: ["chest", 0.2, 1.42, 0], foreArmL: ["upperArmL", 0.215, 1.14, 0], handL: ["foreArmL", 0.215, 0.89, 0],
  upperArmR: ["chest", -0.2, 1.42, 0], foreArmR: ["upperArmR", -0.215, 1.14, 0], handR: ["foreArmR", -0.215, 0.89, 0],
  thighL: ["hips", 0.095, 0.91, 0], shinL: ["thighL", 0.095, 0.49, 0], footL: ["shinL", 0.095, 0.09, 0],
  thighR: ["hips", -0.095, 0.91, 0], shinR: ["thighR", -0.095, 0.49, 0], footR: ["shinR", -0.095, 0.09, 0],
} as const satisfies Record<string, readonly [string | null, number, number, number]>;
export type BoneName = keyof typeof BONES;
const BONE_NAMES = Object.keys(BONES) as BoneName[];

export interface Outfit {
  readonly shirt: Color; readonly trousers: Color; readonly boots: Color; readonly skin: Color; readonly hair: Color;
  readonly hat: Color | null; readonly apron: Color | null; readonly bun: boolean; readonly build: number;
}

type Weights = readonly (readonly [BoneName, number])[];
/** Anillo horizontal: el cuerpo se modela de pie, con los brazos colgando. */
interface Ring { readonly y: number; readonly x?: number; readonly z?: number; readonly rx: number; readonly rz: number; readonly w: Weights; readonly c: Color; readonly square?: number }

class SkinBuilder {
  readonly #position: number[] = [];
  readonly #color: number[] = [];
  readonly #index: number[] = [];
  readonly #weight: number[] = [];

  #vertex(p: readonly number[], w: Weights, c: Color): void {
    this.#position.push(...p);
    this.#color.push(c.r, c.g, c.b);
    for (let i = 0; i < 4; i++) { const entry = w[i]; this.#index.push(entry ? BONE_NAMES.indexOf(entry[0]) : 0); this.#weight.push(entry ? entry[1] : 0); }
  }

  triangle(a: readonly number[], b: readonly number[], c: readonly number[], wa: Weights, wb: Weights, wc: Weights, color: Color): void {
    const tint = color.clone().multiplyScalar(rand(0.955, 1.045));
    this.#vertex(a, wa, tint); this.#vertex(b, wb, tint); this.#vertex(c, wc, tint);
  }

  /** Une anillos de arriba abajo. El color de cada tramo es el del anillo superior. */
  loft(rings: readonly Ring[], sides: number): this {
    const points = rings.map((r) => Array.from({ length: sides }, (_, i) => {
      const a = ((i + 0.5) / sides) * Math.PI * 2, k = r.square ?? 1, cx = Math.cos(a), cz = Math.sin(a);
      return [(r.x ?? 0) + Math.sign(cx) * Math.abs(cx) ** k * r.rx, r.y, (r.z ?? 0) + Math.sign(cz) * Math.abs(cz) ** k * r.rz];
    }));
    const at = (r: number, i: number): number[] => points[r]?.[i % sides] ?? [0, 0, 0];
    rings.forEach((ring, r) => {
      const next = rings[r + 1];
      if (next) for (let i = 0; i < sides; i++) {
        this.triangle(at(r, i), at(r, i + 1), at(r + 1, i), ring.w, ring.w, next.w, ring.c);
        this.triangle(at(r, i + 1), at(r + 1, i + 1), at(r + 1, i), ring.w, next.w, next.w, ring.c);
      }
      const first = r === 0, last = r === rings.length - 1;
      if (first || last) for (let i = 0; i < sides; i++) {
        const mid = [ring.x ?? 0, ring.y, ring.z ?? 0], color = last ? (rings[r - 1]?.c ?? ring.c) : ring.c;
        if (first) this.triangle(mid, at(r, i + 1), at(r, i), ring.w, ring.w, ring.w, color);
        else this.triangle(mid, at(r, i), at(r, i + 1), ring.w, ring.w, ring.w, color);
      }
    });
    return this;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.#position), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(this.#color), 3));
    g.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(this.#index), 4));
    g.setAttribute("skinWeight", new BufferAttribute(new Float32Array(this.#weight), 4));
    g.computeVertexNormals();
    return g;
  }
}

function buildGeometry(o: Outfit): BufferGeometry {
  const b = new SkinBuilder(), k = o.build, one = (name: BoneName): Weights => [[name, 1]], mix = (a: BoneName, x: number, c: BoneName): Weights => [[a, 1 - x], [c, x]];
  const dark = (c: Color, f = 0.8): Color => c.clone().multiplyScalar(f);
  const shirtFold = dark(o.shirt, 0.86);
  // Torso
  b.loft([
    { y: 1.5, rx: 0.07, rz: 0.066, w: mix("chest", 0.4, "neck"), c: dark(o.shirt) },
    { y: 1.475, rx: 0.105, rz: 0.078, w: one("chest"), c: o.shirt },
    { y: 1.445, rx: 0.165, rz: 0.098, w: one("chest"), c: o.shirt, square: 0.85 },
    { y: 1.38, rx: 0.192 * k, rz: 0.12 * k, z: 0.004, w: one("chest"), c: o.shirt, square: 0.8 },
    { y: 1.28, rx: 0.184 * k, rz: 0.13 * k, z: 0.008, w: one("chest"), c: o.shirt, square: 0.8 },
    { y: 1.17, rx: 0.165 * k, rz: 0.12 * k, w: mix("chest", 0.5, "spine"), c: o.shirt, square: 0.82 },
    { y: 1.07, rx: 0.158 * k, rz: 0.115 * k, w: one("spine"), c: shirtFold, square: 0.82 },
    { y: 1.005, rx: 0.17 * k, rz: 0.125 * k, w: mix("spine", 0.6, "hips"), c: o.boots, square: 0.82 },
    { y: 0.965, rx: 0.167 * k, rz: 0.122 * k, w: one("hips"), c: o.trousers, square: 0.82 },
    { y: 0.89, rx: 0.176 * k, rz: 0.13 * k, z: -0.006, w: one("hips"), c: o.trousers, square: 0.8 },
    { y: 0.83, rx: 0.165 * k, rz: 0.12 * k, z: -0.004, w: one("hips"), c: o.trousers, square: 0.8 },
  ], 12);
  // Piezas planas cosidas: hebilla y botonadura
  const patch = (x: number, y: number, z: number, w: number, h: number, bone: BoneName, color: Color): void => {
    const q = (dx: number, dy: number, dz: number): number[] => [x + dx * w, y + dy * h, z + dz * 0.012];
    b.triangle(q(-1, -1, 1), q(1, -1, 1), q(1, 1, 1), one(bone), one(bone), one(bone), color);
    b.triangle(q(-1, -1, 1), q(1, 1, 1), q(-1, 1, 1), one(bone), one(bone), one(bone), color);
    for (const s of [-1, 1]) { b.triangle(q(s, -s, 1), q(s, -s, -1), q(s, s, 1), one(bone), one(bone), one(bone), dark(color)); b.triangle(q(s, -s, -1), q(s, s, -1), q(s, s, 1), one(bone), one(bone), one(bone), dark(color)); }
    b.triangle(q(-1, 1, 1), q(1, 1, 1), q(1, 1, -1), one(bone), one(bone), one(bone), color); b.triangle(q(-1, 1, 1), q(1, 1, -1), q(-1, 1, -1), one(bone), one(bone), one(bone), color);
  };
  patch(0, 0.985, 0.13 * k, 0.026, 0.018, "hips", PAL.straw);
  // Botonadura
  if (o.apron === null) patch(0, 1.25, 0.132 * k, 0.014, 0.17, "chest", shirtFold);
  else b.loft([
    { y: 1.36, z: 0.03, rx: 0.12 * k, rz: 0.115 * k, w: one("chest"), c: o.apron, square: 0.7 }, { y: 1.18, z: 0.03, rx: 0.155 * k, rz: 0.116 * k, w: mix("chest", 0.5, "spine"), c: o.apron, square: 0.7 },
    { y: 1.0, z: 0.03, rx: 0.172 * k, rz: 0.125 * k, w: one("hips"), c: o.apron, square: 0.7 }, { y: 0.62, z: 0.05, rx: 0.19 * k, rz: 0.13 * k, w: one("hips"), c: o.apron, square: 0.7 },
  ], 10);
  for (const [side, s] of [["L", 1], ["R", -1]] as const) {
    const thigh = `thigh${side}` as const, shin = `shin${side}` as const, foot = `foot${side}` as const, x = 0.095 * s;
    b.loft([
      { x: x * 0.92, y: 0.9, rx: 0.088 * k, rz: 0.112 * k, w: mix(thigh, 0.45, "hips"), c: o.trousers }, { x, y: 0.78, rx: 0.09 * k, rz: 0.108 * k, w: one(thigh), c: o.trousers },
      { x, y: 0.64, rx: 0.078, rz: 0.09, w: one(thigh), c: o.trousers }, { x, y: 0.53, rx: 0.067, rz: 0.075, z: 0.004, w: mix(thigh, 0.3, shin), c: dark(o.trousers, 0.9) },
      { x, y: 0.46, rx: 0.064, rz: 0.072, z: 0.004, w: mix(shin, 0.3, thigh), c: o.trousers }, { x, y: 0.34, rx: 0.064, rz: 0.075, z: -0.008, w: one(shin), c: o.trousers },
      { x, y: 0.2, rx: 0.06, rz: 0.067, z: -0.004, w: one(shin), c: dark(o.trousers, 0.85) }, { x, y: 0.165, rx: 0.064, rz: 0.071, w: one(shin), c: dark(o.trousers, 0.7) },
    ], 9);
    b.loft([
      { x, y: 0.19, rx: 0.053, rz: 0.06, w: one(shin), c: o.boots }, { x, y: 0.11, rx: 0.05, rz: 0.066, z: 0.004, w: mix(shin, 0.6, foot), c: o.boots },
      { x, y: 0.075, rx: 0.05, rz: 0.115, z: 0.045, w: one(foot), c: o.boots, square: 0.75 }, { x, y: 0.028, rx: 0.053, rz: 0.142, z: 0.052, w: one(foot), c: dark(o.boots, 0.55), square: 0.75 },
      { x, y: 0, rx: 0.053, rz: 0.142, z: 0.052, w: one(foot), c: dark(o.boots, 0.5), square: 0.75 },
    ], 10);
    const upper = `upperArm${side}` as const, fore = `foreArm${side}` as const, hand = `hand${side}` as const, ax = 0.215 * s;
    b.loft([
      { x: 0.175 * s, y: 1.462, rx: 0.045, rz: 0.055, w: mix("chest", 0.35, upper), c: o.shirt }, { x: 0.205 * s, y: 1.425, rx: 0.06 * k, rz: 0.066, w: mix(upper, 0.25, "chest"), c: o.shirt },
      { x: ax, y: 1.34, rx: 0.058 * k, rz: 0.063 * k, w: one(upper), c: o.shirt }, { x: ax, y: 1.23, rx: 0.051 * k, rz: 0.056 * k, w: one(upper), c: o.shirt },
      { x: ax, y: 1.165, rx: 0.049, rz: 0.053, w: mix(upper, 0.25, fore), c: shirtFold }, { x: ax, y: 1.115, rx: 0.049, rz: 0.053, w: mix(fore, 0.25, upper), c: dark(o.shirt, 0.75) }, { x: ax, y: 1.085, rx: 0.049, rz: 0.053, w: one(fore), c: dark(o.shirt, 0.75) },
    ], 9);
    b.loft([
      { x: ax, y: 1.11, rx: 0.039, rz: 0.043, w: one(fore), c: o.skin }, { x: ax, y: 1.02, rx: 0.038, rz: 0.043, w: one(fore), c: o.skin }, { x: ax, y: 0.91, rx: 0.027, rz: 0.032, w: mix(fore, 0.4, hand), c: o.skin },
      { x: ax, y: 0.872, rx: 0.026, rz: 0.041, z: 0.004, w: one(hand), c: o.skin }, { x: ax, y: 0.82, rx: 0.026, rz: 0.043, z: 0.006, w: one(hand), c: dark(o.skin, 0.95) }, { x: ax - 0.012 * s, y: 0.765, rx: 0.02, rz: 0.034, z: 0.006, w: one(hand), c: dark(o.skin, 0.92) },
    ], 8);
    b.loft([{ x: ax - 0.012 * s, y: 0.87, z: 0.036, rx: 0.013, rz: 0.014, w: one(hand), c: o.skin }, { x: ax - 0.022 * s, y: 0.81, z: 0.055, rx: 0.011, rz: 0.012, w: one(hand), c: o.skin }], 5);
  }
  // Cuello y cabeza
  b.loft([{ y: 1.58, z: 0.004, rx: 0.049, rz: 0.053, w: one("head"), c: dark(o.skin, 0.88) }, { y: 1.52, rx: 0.05, rz: 0.053, w: mix("neck", 0.3, "head"), c: dark(o.skin, 0.88) }, { y: 1.46, rx: 0.062, rz: 0.062, w: mix("neck", 0.5, "chest"), c: o.skin }], 9);
  const head = one("head");
  b.loft([
    { y: 1.775, z: -0.004, rx: 0.036, rz: 0.048, w: head, c: o.hair }, { y: 1.755, z: -0.004, rx: 0.062, rz: 0.08, w: head, c: o.hair }, { y: 1.712, z: 0, rx: 0.076, rz: 0.098, w: head, c: o.skin },
    { y: 1.672, z: 0.002, rx: 0.077, rz: 0.099, w: head, c: o.skin }, { y: 1.628, z: 0.006, rx: 0.072, rz: 0.093, w: head, c: o.skin }, { y: 1.585, z: 0.016, rx: 0.058, rz: 0.078, w: head, c: o.skin }, { y: 1.555, z: 0.03, rx: 0.036, rz: 0.052, w: head, c: o.skin },
  ], 12);
  // Pelo por detrás, orejas, nariz, cejas y ojos
  b.loft([{ y: 1.752, z: -0.03, rx: 0.07, rz: 0.07, w: head, c: o.hair }, { y: 1.7, z: -0.034, rx: 0.083, rz: 0.078, w: head, c: o.hair }, { y: 1.63, z: -0.036, rx: 0.08, rz: 0.07, w: head, c: o.hair }, { y: 1.585, z: -0.034, rx: 0.06, rz: 0.05, w: head, c: o.hair }], 10);
  if (o.bun) b.loft([{ y: 1.77, z: -0.105, rx: 0.025, rz: 0.025, w: head, c: o.hair }, { y: 1.75, z: -0.115, rx: 0.045, rz: 0.042, w: head, c: o.hair }, { y: 1.71, z: -0.115, rx: 0.045, rz: 0.042, w: head, c: o.hair }, { y: 1.69, z: -0.105, rx: 0.02, rz: 0.02, w: head, c: o.hair }], 8);
  for (const s of [-1, 1]) {
    b.loft([{ x: 0.08 * s, y: 1.69, z: 0.002, rx: 0.01, rz: 0.017, w: head, c: dark(o.skin, 0.92) }, { x: 0.081 * s, y: 1.645, z: 0.006, rx: 0.007, rz: 0.011, w: head, c: dark(o.skin, 0.92) }], 6);
    const ex = 0.031 * s, z = 0.094;
    b.loft([{ x: ex, y: 1.6795, z, rx: 0.0125, rz: 0.004, w: head, c: PAL.cream }, { x: ex, y: 1.667, z, rx: 0.0125, rz: 0.004, w: head, c: PAL.cream }], 6);
    b.loft([{ x: ex, y: 1.6798, z: z + 0.002, rx: 0.0062, rz: 0.0045, w: head, c: o.hair }, { x: ex, y: 1.6665, z: z + 0.002, rx: 0.0062, rz: 0.0045, w: head, c: o.hair }], 6);
    b.loft([{ x: ex, y: 1.698, z: z + 0.001, rx: 0.02, rz: 0.006, w: head, c: o.hair }, { x: ex, y: 1.691, z: z + 0.001, rx: 0.018, rz: 0.006, w: head, c: o.hair }], 6);
  }
  b.loft([{ y: 1.685, z: 0.096, rx: 0.008, rz: 0.008, w: head, c: o.skin }, { y: 1.645, z: 0.108, rx: 0.014, rz: 0.017, w: head, c: dark(o.skin, 0.95) }, { y: 1.636, z: 0.1, rx: 0.011, rz: 0.012, w: head, c: dark(o.skin, 0.9) }], 6);
  b.loft([{ y: 1.609, z: 0.09, rx: 0.02, rz: 0.006, w: head, c: dark(o.skin, 0.62) }, { y: 1.604, z: 0.09, rx: 0.018, rz: 0.006, w: head, c: dark(o.skin, 0.62) }], 6);
  if (o.hat !== null) {
    b.loft([{ y: 1.842, z: -0.006, rx: 0.05, rz: 0.066, w: head, c: o.hat }, { y: 1.83, z: -0.006, rx: 0.074, rz: 0.092, w: head, c: o.hat }, { y: 1.755, z: -0.002, rx: 0.09, rz: 0.11, w: head, c: dark(o.hat, 0.45) }, { y: 1.735, z: -0.002, rx: 0.091, rz: 0.111, w: head, c: o.hat }, { y: 1.728, z: 0, rx: 0.092, rz: 0.112, w: head, c: o.hat }], 14);
    b.loft([{ y: 1.738, rx: 0.09, rz: 0.11, w: head, c: o.hat }, { y: 1.722, rx: 0.205, rz: 0.222, w: head, c: dark(o.hat, 0.85) }, { y: 1.714, rx: 0.205, rz: 0.222, w: head, c: dark(o.hat, 0.8) }, { y: 1.728, rx: 0.088, rz: 0.108, w: head, c: o.hat }], 16);
  }
  return b.build();
}

const material = finish(new MeshStandardMaterial({ vertexColors: true, flatShading: true }), "cloth");

export interface Body { readonly mesh: SkinnedMesh; readonly bones: Readonly<Record<BoneName, Bone>> }

export function createBody(outfit: Outfit): Body {
  const bones = Object.fromEntries(BONE_NAMES.map((name) => { const bone = new Bone(); bone.name = name; return [name, bone]; })) as Record<BoneName, Bone>;
  for (const name of BONE_NAMES) {
    const [parent, x, y, z] = BONES[name];
    if (parent === null) { bones[name].position.set(x, y, z); continue; }
    const [, px, py, pz] = BONES[parent];
    bones[name].position.set(x - px, y - py, z - pz);
    bones[parent].add(bones[name]);
  }
  const mesh = new SkinnedMesh(buildGeometry(outfit), material);
  mesh.add(bones.hips);
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(BONE_NAMES.map((n) => bones[n])));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return { mesh, bones };
}
