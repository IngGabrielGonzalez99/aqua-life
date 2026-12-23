import { blend, one } from "./skin-builder.ts";
import type { Point, Surface, Weights } from "./skin-builder.ts";

/** Medidas de una persona. La ropa se corta sobre estas superficies: por eso queda a la medida de cualquier cuerpo. */
export interface Shape {
  /** Complexión: 1 es la media. */
  readonly build: number;
  /** De 0 (recta) a 1 (con curvas). */
  readonly curve: number;
  readonly face: FaceShape;
}
/** Rasgos que cambian de un rostro a otro, sobre las mismas medidas base. */
export interface FaceShape { readonly jaw: number; readonly cheek: number; readonly chin: number; readonly nose: number; readonly brow: number; readonly lips: number }

const { PI, sin, cos, sign, abs, exp } = Math;
export const FRONT = 0, LEFT = PI / 2, BACK = PI, RIGHT = -PI / 2;
export type Side = "L" | "R";
export const SIDES: readonly Side[] = ["L", "R"];
export const sideSign = (side: Side): number => (side === "L" ? 1 : -1);

/** Interpola una tabla de medidas ordenada de arriba abajo. */
function measure<N extends number>(table: readonly (readonly [number, ...number[]])[], y: number, count: N): number[] {
  const first = table[0], last = table.at(-1);
  if (!first || !last) return [];
  if (y >= first[0]) return first.slice(1, count + 1);
  for (let i = 1; i < table.length; i++) {
    const hi = table[i - 1], lo = table[i];
    if (!hi || !lo || y < lo[0]) continue;
    const t = (hi[0] - y) / (hi[0] - lo[0]);
    return Array.from({ length: count }, (_, k) => (hi[k + 1] ?? 0) * (1 - t) + (lo[k + 1] ?? 0) * t);
  }
  return last.slice(1, count + 1);
}
const bump = (d: number, size: number): number => exp(-(d * d) / (2 * size * size));
const power = (v: number, k: number): number => sign(v) * abs(v) ** k;
export const wrap = (angle: number): number => Math.atan2(sin(angle), cos(angle));

// ---------- Torso ----------

/** Altura, medio ancho, frente y espalda. */
const TORSO = [
  [1.512, 0.058, 0.052, 0.064], [1.49, 0.074, 0.058, 0.074], [1.473, 0.112, 0.068, 0.086], [1.453, 0.158, 0.082, 0.098], [1.41, 0.182, 0.105, 0.114], [1.36, 0.186, 0.123, 0.122], [1.3, 0.183, 0.131, 0.122],
  [1.23, 0.172, 0.127, 0.114], [1.16, 0.161, 0.119, 0.105], [1.09, 0.154, 0.114, 0.101], [1.03, 0.156, 0.115, 0.106], [0.98, 0.163, 0.118, 0.117], [0.92, 0.17, 0.12, 0.128], [0.87, 0.171, 0.117, 0.127], [0.82, 0.158, 0.106, 0.112],
] as const;

export function torsoOf({ build: k, curve }: Shape): Surface {
  return (angle, y, off) => {
    const [w = 0, front = 0, back = 0] = measure(TORSO, y, 3), thick = 1 + (k - 1) * Math.min(1, Math.max(0, (1.47 - y) / 0.09)), belly = Math.max(0, k - 1) * 0.34 * bump(y - 1.1, 0.1);
    const across = w * thick * (1 + curve * (-0.07 * bump(y - 1.42, 0.05) - 0.13 * bump(y - 1.13, 0.09) + 0.06 * bump(y - 0.9, 0.08))) + belly * 0.2, c = cos(angle), s = sin(angle);
    const x = power(s, 0.82) * across, depth = (c > 0 ? front * thick + belly : back * thick) * (1 - curve * 0.07 * bump(y - 1.13, 0.1));
    const bust = c > 0 ? curve * 0.027 * k * bump(y - 1.315, 0.042) * bump(abs(x) - 0.07, 0.042) : 0, chest = c > 0 ? (1 - curve) * 0.006 * bump(y - 1.35, 0.035) * bump(abs(x) - 0.08, 0.04) : 0;
    const z = power(c, 0.82) * depth + bust + chest;
    return [x + s * off, y, z + c * off];
  };
}
/** El torso por alturas: caderas, cintura, pecho y cuello. */
export const torsoRig = ([, y]: Point): Weights => (y > 1.48 ? blend("chest", "neck", (y - 1.48) / 0.05 * 0.6) : y > 1.24 ? one("chest") : y > 1.1 ? blend("spine", "chest", (y - 1.1) / 0.14) : y > 1.04 ? one("spine") : y > 0.97 ? blend("hips", "spine", (y - 0.97) / 0.07) : one("hips"));
/** Faldones y bolsas largas: siguen a la cadera y ceden un poco con el muslo que se adelanta. */
export const skirtRig = ([x, y]: Point): Weights => (y > 0.93 ? torsoRig([x, y, 0]) : blend("hips", x > 0 ? "thighL" : "thighR", Math.min(0.55, (0.93 - y) * 3.4)));

// ---------- Brazos y piernas ----------

const ARM = [[1.4735, 0.142, 0.001, 0.001], [1.469, 0.15, 0.022, 0.03], [1.461, 0.159, 0.036, 0.043], [1.445, 0.172, 0.05, 0.056], [1.41, 0.19, 0.056, 0.063], [1.35, 0.205, 0.055, 0.061], [1.26, 0.213, 0.05, 0.055], [1.17, 0.215, 0.044, 0.049], [1.12, 0.215, 0.042, 0.047], [1.06, 0.215, 0.043, 0.047], [0.98, 0.215, 0.036, 0.041], [0.91, 0.215, 0.026, 0.032], [0.88, 0.215, 0.0245, 0.034]] as const;
export function armOf(side: Side, { build, curve }: Shape): Surface {
  const s = sideSign(side), k = (1 + (build - 1) * 0.75) * (1 - 0.15 * curve);
  return (angle, y, off) => { const [x = 0, rx = 0, rz = 0] = measure(ARM, y, 3), t = y < 0.95 ? 1 + (k - 1) * 0.4 : k; return [s * (x - curve * 0.01 * bump(y - 1.43, 0.05) + (build - 1) * 0.1) + sin(angle) * (rx * t + off), y, cos(angle) * (rz * t + off)]; };
}
export const armRig = (side: Side) => ([, y]: Point): Weights => (y > 1.36 ? blend(`upperArm${side}`, "chest", Math.min(0.65, (y - 1.36) / 0.14)) : y > 1.18 ? one(`upperArm${side}`) : y > 1.1 ? blend(`foreArm${side}`, `upperArm${side}`, (y - 1.1) / 0.08) : y > 0.93 ? one(`foreArm${side}`) : blend(`hand${side}`, `foreArm${side}`, (y - 0.87) / 0.06));

const LEG = [[0.92, 0.078, 0.092, 0.117, -0.009], [0.86, 0.082, 0.0935, 0.119, -0.01], [0.8, 0.088, 0.0885, 0.11, -0.005], [0.76, 0.092, 0.0835, 0.099, 0], [0.7, 0.095, 0.077, 0.09, 0.002], [0.6, 0.095, 0.066, 0.076, 0.004], [0.52, 0.095, 0.057, 0.066, 0.005], [0.46, 0.095, 0.053, 0.061, 0.002], [0.38, 0.095, 0.054, 0.064, -0.009], [0.28, 0.095, 0.046, 0.054, -0.009], [0.18, 0.095, 0.037, 0.044, -0.003], [0.12, 0.095, 0.037, 0.046, 0]] as const;
export function legOf(side: Side, { build, curve }: Shape): Surface {
  const s = sideSign(side);
  return (angle, y, off) => { const [x = 0, rx = 0, rz = 0, z = 0] = measure(LEG, y, 4), k = 1 + (build - 1) * Math.min(1, Math.max(0.25, (y - 0.4) / 0.35)) + curve * 0.05 * bump(y - 0.8, 0.09); return [s * x + sin(angle) * (rx * k + off), y, z + cos(angle) * (rz * k + off)]; };
}
export const legRig = (side: Side) => ([, y]: Point): Weights => (y > 0.8 ? blend(`thigh${side}`, "hips", Math.min(0.6, (y - 0.8) / 0.16)) : y > 0.55 ? one(`thigh${side}`) : y > 0.43 ? blend(`shin${side}`, `thigh${side}`, (y - 0.43) / 0.12) : y > 0.12 ? one(`shin${side}`) : blend(`foot${side}`, `shin${side}`, (y - 0.07) / 0.05));

// ---------- Cabeza ----------

/** Altura, medio ancho, frente y nuca (hacia atrás es positivo). */
const HEAD = [
  [1.795, 0.0005, -0.0115, 0.0125], [1.7915, 0.03, 0.021, 0.046], [1.78, 0.052, 0.047, 0.07], [1.762, 0.0665, 0.069, 0.0865], [1.74, 0.0745, 0.0835, 0.0955], [1.718, 0.0775, 0.091, 0.099], [1.7, 0.078, 0.0945, 0.0995], [1.688, 0.0768, 0.093, 0.099], [1.674, 0.0758, 0.0905, 0.097],
  [1.658, 0.0755, 0.0905, 0.093], [1.642, 0.074, 0.0915, 0.087], [1.628, 0.0712, 0.093, 0.08], [1.616, 0.0685, 0.0935, 0.072], [1.606, 0.066, 0.0932, 0.064], [1.596, 0.063, 0.0918, 0.055], [1.584, 0.0575, 0.0908, 0.041], [1.572, 0.0485, 0.0895, 0.024], [1.561, 0.036, 0.082, 0.004], [1.553, 0.021, 0.067, -0.014], [1.5495, 0.001, 0.041, -0.039],
] as const;

export function headOf({ face: f, curve }: Shape): Surface {
  return (angle, y, off) => {
    const [w = 0, front = 0, back = 0] = measure(HEAD, y, 3), c = cos(angle), s = sin(angle), low = Math.min(1, Math.max(0, (1.645 - y) / 0.05));
    const width = w * (1 + f.jaw * 0.13 * low * bump(y - 1.59, 0.03) + f.cheek * 0.06 * bump(y - 1.64, 0.022) - curve * 0.05 * low), middle = (front - back) / 2, half = (front + back) / 2;
    const x = power(s, 0.9) * width;
    let z = middle + power(c, 0.86) * half;
    if (c > 0) {
      const ax = abs(x), g = (x0: number, y0: number, sx: number, sy: number, amount: number): number => amount * bump(ax - x0, sx) * bump(y - y0, sy);
      const nose = 1 + f.nose * 0.3, lips = 1 + f.lips * 0.45 + curve * 0.2;
      z += g(0.031, 1.676, 0.0135, 0.0095, -0.0125) + g(0.029, 1.6975, 0.019, 0.006, 0.0042 * (1 + f.brow * 0.6 - curve * 0.6)) + g(0.047, 1.652, 0.014, 0.011, 0.0045 * (1 + f.cheek * 0.7))
        + g(0, 1.69, 0.0065, 0.012, 0.004) + g(0, 1.666, 0.0068 * nose, 0.014, 0.0115) + g(0, 1.6435, 0.0085 * nose, 0.0085, 0.0215 * nose) + g(0.012 * nose, 1.6385, 0.0052, 0.0052, 0.0095)
        + g(0, 1.6225, 0.004, 0.005, -0.0018) + g(0, 1.6135, 0.0155, 0.0036, 0.0048 * lips) + g(0, 1.6005, 0.0135, 0.0042, 0.0058 * lips) + g(0, 1.6072, 0.018, 0.0022, -0.0024) + g(0.0245, 1.607, 0.005, 0.005, -0.0022)
        + g(0, 1.589, 0.014, 0.0035, -0.0032) + g(0, 1.5735, 0.0145 * (1 + f.jaw * 0.3), 0.0085, 0.0055 * (1 + f.chin));
    }
    // En la coronilla y bajo la barbilla la separación va hacia arriba y hacia abajo
    const up = Math.min(1, Math.max(0, (y - 1.735) / 0.06)) - Math.min(1, Math.max(0, (1.568 - y) / 0.0185)), side = Math.sqrt(Math.max(0, 1 - up * up));
    return [x + s * off * side, y + off * up, z + c * off * side];
  };
}
export const headRig = one("head");

/** Punto de la cara a cierta distancia del centro: para cejas, lentes y bigote. */
export function facePoint(head: Surface, x: number, y: number, off: number): Point {
  let lo = 0, hi = PI / 2;
  for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; if (head(mid, y, 0)[0] < abs(x)) lo = mid; else hi = mid; }
  const p = head(lo, y, off);
  return [x === 0 ? 0 : sign(x) * p[0], p[1], p[2]];
}
