import { MathUtils } from "three";
import { alongRoad, ROAD_LENGTH } from "../world/route.ts";

const { clamp, lerp, smoothstep } = MathUtils;
interface Pose { readonly x: number; readonly z: number; /** Hacia dónde mira el vehículo. */ readonly yaw: number }
interface Stop extends Pose { /** Momento del trayecto, de 0 a 1. */ readonly t: number; readonly reverse: boolean }
/** Metros por segundo reales: despacio en la granja y en las calles, a buen paso en la carretera. */
const FARM = 6.5, ROAD = 24, TOWN = 10, BACKING = 2.2, LANE = 1.6, STEP = 1.2;
/** Cajón de carga frente a la central de abastos. */
export const UNLOADING: Pose = { x: 730, z: -33.2, yaw: -Math.PI / 2 };

type Knot = readonly [x: number, z: number, speed: number];
/** Suaviza los puntos y los reparte según la velocidad de cada tramo. */
function trace(knots: readonly Knot[], reverse = false): { points: { x: number; z: number; yaw: number }[]; seconds: number[] } {
  const spline = (a: number, b: number, c: number, d: number, t: number): number => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3), at = (i: number): Knot => knots[clamp(i, 0, knots.length - 1)] as Knot;
  const points: { x: number; z: number; yaw: number }[] = [], seconds: number[] = [];
  let clock = 0;
  for (let i = 0; i < knots.length - 1; i++) {
    const p = [at(i - 1), at(i), at(i + 1), at(i + 2)] as const, n = Math.max(1, Math.ceil(Math.hypot(p[2][0] - p[1][0], p[2][1] - p[1][1]) / STEP));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n, x = spline(p[0][0], p[1][0], p[2][0], p[3][0], t), z = spline(p[0][1], p[1][1], p[2][1], p[3][1], t), last = points.at(-1);
      if (last) clock += Math.hypot(x - last.x, z - last.z) / lerp(p[1][2], p[2][2], t);
      points.push({ x, z, yaw: 0 }); seconds.push(clock);
    }
  }
  points.forEach((p, i) => { const a = points[Math.max(0, i - 1)] ?? p, b = points[Math.min(points.length - 1, i + 1)] ?? p; p.yaw = Math.atan2(b.x - a.x, b.z - a.z) + (reverse ? Math.PI : 0); });
  return { points, seconds };
}
function chain(...parts: { points: { x: number; z: number; yaw: number }[]; seconds: number[]; reverse: boolean }[]): readonly Stop[] {
  const out: Stop[] = [];
  let base = 0;
  for (const part of parts) { part.points.forEach((p, i) => { out.push({ ...p, t: base + (part.seconds[i] ?? 0), reverse: part.reverse }); }); base += part.seconds.at(-1) ?? 0; }
  return out.map((s) => ({ ...s, t: s.t / base }));
}
const road = (side: number, back: boolean): Knot[] => {
  const list: Knot[] = [];
  for (let s = 6; s < ROAD_LENGTH - 4; s += 9) { const p = alongRoad(s, side * LANE * smoothstep(s, 4, 40)); list.push([p.x, p.z, lerp(FARM, ROAD, smoothstep(s, 20, 80)) * lerp(1, TOWN / ROAD, smoothstep(s, ROAD_LENGTH - 60, ROAD_LENGTH - 10))]); }
  return back ? list.reverse() : list;
};

/** Ida y vuelta entre el patio de la casa y la central, siempre por su carril. */
export class HaulRoute {
  readonly #out: readonly Stop[];
  readonly #back: readonly Stop[];
  constructor(home: Pose) {
    const ahead = (d: number): Knot => [home.x + Math.sin(home.yaw) * d, home.z + Math.cos(home.yaw) * d, 3];
    this.#out = chain({ ...trace([[home.x, home.z, 1.6], ahead(3), [25.6, -0.5, 5], [31, -0.7, FARM], [36, -0.2, FARM], ...road(-1, false), [648, -28.4, TOWN], [690, -28.4, TOWN], [728, -28.3, 7], [736, -28.6, 4], [739.2, -31, 3], [736.4, -33, 3], [UNLOADING.x, UNLOADING.z, 1.4]]), reverse: false });
    this.#back = chain({ ...trace([[UNLOADING.x, UNLOADING.z, 1.6], [724, -32.4, 5], [712, -31.6, TOWN], [680, -31.6, TOWN], [648, -31.6, TOWN], ...road(1, true), [36, -0.6, FARM], [30, -0.9, FARM], [25, -0.6, 4], [19.8, -0.6, 1.4]]), reverse: false },
      { ...trace([[19.8, -0.6, BACKING], [22.4, -1, BACKING], ahead(2.4), [home.x, home.z, 1.2]], true), reverse: true });
  }

  /** Dónde va a cierta parte del trayecto. */
  at(leg: "out" | "back", progress: number): Pose & { readonly reverse: boolean } {
    const list = leg === "out" ? this.#out : this.#back, t = clamp(progress, 0, 1);
    let low = 0, high = list.length - 1;
    while (high - low > 1) { const mid = (low + high) >> 1; if ((list[mid]?.t ?? 0) <= t) low = mid; else high = mid; }
    const a = list[low] as Stop, b = list[high] as Stop, k = clamp((t - a.t) / Math.max(1e-6, b.t - a.t), 0, 1);
    return { x: lerp(a.x, b.x, k), z: lerp(a.z, b.z, k), yaw: a.yaw + Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)) * k, reverse: b.reverse };
  }
}
