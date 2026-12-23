import { MathUtils } from "three";
import { spurAt } from "./route.ts";

const { clamp, lerp, smoothstep } = MathUtils;

/**
 * Trazo de la granja de la sierra: una hondonada con terrazas, el arroyo que las alimenta y la laguna donde termina.
 * Como en el camino, terreno, choques, dibujo y pesca salen de estas medidas.
 */
export interface Spot { readonly x: number; readonly z: number; readonly yaw: number }
export const BASIN = { x: 322, z: 316, rx: 48, rz: 46, y: 46 } as const;
/** Laguna de agua fría al pie de las terrazas. */
export const LAGOON = { x: 351, z: 292, rx: 15.5, rz: 11.5, level: 45.05, depth: 3.1 } as const;

/** Terrazas de los canales: desde dónde empieza cada una y a qué altura queda. */
const STEPS: readonly (readonly [z: number, y: number])[] = [[315.5, 0.9], [326.4, 2.1], [336.2, 3.2], [345.2, 4.3], [355.5, 6.2], [363, 9.5]];
/** Junto a los canales el escalón es un muro de piedra; hacia el poniente se tiende en rampa y por ahí se sube. */
export const TERRACE_WALLS = { x0: 326.6, x1: 350.8, thick: 0.8 } as const;
const terrace = (x: number, z: number): number => {
  const run = lerp(5.2, TERRACE_WALLS.thick, smoothstep(x, TERRACE_WALLS.x0 - 7, TERRACE_WALLS.x0));
  let y = 0;
  for (const [from, top] of STEPS) y = lerp(y, top, smoothstep(z, from, from + run));
  return y;
};
/** Muros de contención: dónde empiezan y entre qué alturas. */
export const RETAINING = STEPS.slice(0, 4).map(([z, top], i) => ({ z, low: BASIN.y + (STEPS[i - 1]?.[1] ?? 0), high: BASIN.y + top }));

/** Canales de concreto, largos en X. El agua entra por el oriente, del lado del arroyo. */
export interface Canal { readonly id: string; readonly x: number; readonly z: number; readonly halfX: number; readonly halfZ: number; /** Suelo de su terraza. */ readonly floor: number }
const canal = (id: string, x: number, z: number, halfX: number, halfZ: number): Canal => ({ id, x, z, halfX, halfZ, floor: BASIN.y + terrace(x, z) });
export const CANALS: readonly Canal[] = [canal("race_a", 341, 350.6, 6, 1.5), canal("race_b", 341, 341.2, 6, 1.5), canal("race_c", 338.5, 331.8, 8.5, 1.76), canal("race_d", 338.5, 321.6, 8.5, 1.76)];
/** Altura del muro sobre la terraza y del agua dentro. */
export const WALL = 0.82, CANAL_WATER = 0.66;

/** Eje del arroyo, de la cascada a la laguna: x, z y altura del agua. */
export const STREAM: readonly (readonly [number, number, number])[] = [
  [357.5, 371, 56.6], [357.4, 366, 56.2], [357.2, 363.4, 52.7], [356.6, 358, 51.9], [354.8, 351, 50.1], [355.2, 344, 49], [354.4, 336, 47.9], [355, 328, 46.8], [354, 319, 46.1], [352.6, 309, 45.5], [351.6, 302.5, 45.08],
];
export interface StreamPoint { readonly d: number; readonly y: number }
export function streamAt(x: number, z: number): StreamPoint {
  let best: StreamPoint = { d: Number.POSITIVE_INFINITY, y: 0 };
  for (let i = 0; i < STREAM.length - 1; i++) {
    const a = STREAM[i], b = STREAM[i + 1];
    if (!a || !b) continue;
    const vx = b[0] - a[0], vz = b[1] - a[1], t = clamp(((x - a[0]) * vx + (z - a[1]) * vz) / (vx * vx + vz * vz), 0, 1), d = Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t);
    if (d < best.d) best = { d, y: lerp(a[2], b[2], t) };
  }
  return best;
}
/** Agua del arroyo sobre la orilla: por la cascada no se puede subir. */
export const STREAM_HALF = 1.25;

/** Menor que 1 dentro de la laguna. */
export const lagoonShape = (x: number, z: number): number => { const dx = (x - LAGOON.x) / LAGOON.rx, dz = (z - LAGOON.z) / LAGOON.rz, a = Math.atan2(dz, dx); return Math.hypot(dx, dz) * (1 + 0.07 * Math.sin(3 * a + 1) + 0.04 * Math.sin(5 * a)); };
/** Cuánto cubre el agua del arroyo o de la laguna a quien pisa a la altura `y`. */
export function coldDepth(x: number, z: number, y: number): number {
  if (!inSierra(x, z)) return 0;
  const stream = streamAt(x, z);
  return Math.max(lagoonShape(x, z) < 1.1 ? LAGOON.level - y : 0, stream.d < STREAM_HALF ? stream.y - y : 0, 0);
}
/** Menor que 1 en el plano de la granja; crece hacia los cerros. */
export const basinShape = (x: number, z: number): number => Math.hypot((x - BASIN.x) / BASIN.rx, (z - BASIN.z) / BASIN.rz);
export const inSierra = (x: number, z: number): boolean => z > 252 && x > 200;
/** Negativo donde la malla fina de la sierra cubre el suelo. */
export const sierraEdge = (x: number, z: number): number => z < 44 || x < 230 ? 99 : Math.min(spurAt(x, z).d - 42, (basinShape(x, z) - 1.42) * 46);

// ---------- Lugares ----------

export const CABIN: Spot = { x: 296.5, z: 311, yaw: 1.15 };
export const SIERRA_SHED: Spot = { x: 323.5, z: 310.4, yaw: Math.PI - 0.12 };
export const SIERRA_COLD: Spot = { x: 314.8, z: 313.6, yaw: Math.PI + 0.06 };
export const SMOKEHOUSE: Spot = { x: 305.8, z: 318.2, yaw: 2.75 };
export const FONDA: Spot = { x: 294.2, z: 286.5, yaw: Math.PI / 2 };
export const SIERRA_STOP: Spot = { x: 317.4, z: 274.5, yaw: -Math.PI / 2 };
export const SIERRA_YARD = { x: 310, z: 299 } as const;
/** Arranca en tierra firme, a un paso de altura del pasto. */
export const PIER = { x: 334.2, z: 291.4, yaw: Math.PI, length: 10.4, top: 45.62 } as const;
export const pierDistance = (x: number, z: number): number => Math.hypot(x - Math.min(PIER.x + PIER.length, Math.max(PIER.x - 1, x)), z - PIER.z);
/** Por aquí entra y sale el personal. */
export const SIERRA_GATE = { x: 312.6, z: 279 } as const;

const flat = (h: number, y: number, x: number, z: number, at: { readonly x: number; readonly z: number }, inner: number, outer: number): number => lerp(y, h, smoothstep(Math.hypot(x - at.x, z - at.z), inner, outer));

/** Relieve de la sierra y de su camino, sobre el cerro natural. */
export function highlandHeight(natural: number, x: number, z: number, wobble: (x: number, z: number) => number): number {
  let h = natural;
  const road = spurAt(x, z);
  if (road.d < 46) h = lerp(road.y, h, 1 - (1 - smoothstep(road.d, 4.2, 44)) * smoothstep(road.s, 9, 24));
  const bowl = basinShape(x, z);
  if (bowl > 1.75) return h;
  // Alrededor suben los cerros; dentro, el terreno sigue las terrazas
  const rim = BASIN.y + 1 + Math.max(0, bowl - 0.98) * 34 * (0.7 + wobble(x * 0.05, z * 0.05)), south = smoothstep(BASIN.z - z, 26, 44) * smoothstep(46 - Math.abs(x - 309), 0, 30), inside = BASIN.y + terrace(x, z) * lerp(0.6, 1, smoothstep(x, 304, 320)) + (wobble(x * 0.13, z * 0.13) - 0.45) * 0.7 * smoothstep(bowl, 0.35, 0.8) * (1 - smoothstep(x, 318, 324) * (1 - smoothstep(x, 349, 352)));
  h = lerp(lerp(inside, Math.max(inside, rim), smoothstep(bowl, 0.86, 1.05) * (1 - south)), h, smoothstep(bowl, 1.3, 1.7));
  if (road.d < 30) h = lerp(road.y, h, smoothstep(road.d, 4.2, 16));
  // Donde se construye, plano
  h = flat(h, BASIN.y, x, z, SIERRA_YARD, 11, 17);
  for (const at of [CABIN, SIERRA_SHED, SIERRA_COLD, SMOKEHOUSE, FONDA, SIERRA_STOP]) h = flat(h, BASIN.y, x, z, at, at === FONDA ? 7 : 4, at === FONDA ? 11 : 7);
  const pool = lagoonShape(x, z);
  if (pool < 1.55) h = lerp(lerp(LAGOON.level - LAGOON.depth, LAGOON.level + 0.55, smoothstep(pool, 0.42, 1.14)), h, smoothstep(pool, 1.12, 1.5));
  const stream = streamAt(x, z);
  if (stream.d < 3.4 && pool > 0.8) h = lerp(stream.y - 0.55, h, smoothstep(stream.d, 0.7, 3.4));
  return h;
}
