import { MathUtils } from "three";
import type { RegionId } from "@aqua/content";
import type { Pose } from "../world/regions.ts";
import { alongRoad, alongSpur, JUNCTION, ROAD_LENGTH, SPUR_LENGTH } from "../world/route.ts";

const { clamp, lerp, smoothstep } = MathUtils;
interface Stop extends Pose { /** Momento del trayecto, de 0 a 1. */ readonly t: number; readonly reverse: boolean }
/** Metros por segundo reales: despacio en la granja y en las calles, a buen paso en la carretera. */
const FARM = 6.5, DIRT = 11, ROAD = 24, TOWN = 10, BACKING = 2.2, LANE = 1.6, STEP = 1.2;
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
/** Tramo de carretera por su carril, con la velocidad de cada parte. */
const road = (side: number, back: boolean, from = 6, to = ROAD_LENGTH - 4): Knot[] => {
  const list: Knot[] = [];
  for (let s = from; s < to; s += 9) { const p = alongRoad(s, side * LANE * smoothstep(s, 4, 40)); list.push([p.x, p.z, lerp(FARM, ROAD, smoothstep(s, 20, 80)) * lerp(1, TOWN / ROAD, smoothstep(s, ROAD_LENGTH - 60, ROAD_LENGTH - 10))]); }
  return back ? list.reverse() : list;
};
/** Camino de la sierra, de bajada o de subida. */
const spur = (up: boolean): Knot[] => { const list: Knot[] = []; for (let s = 9; s < SPUR_LENGTH - 5; s += 8) { const p = alongSpur(s, up ? -1.15 : 1.15); list.push([p.x, p.z, DIRT]); } return up ? list : list.reverse(); };
const FROM_VALLEY: readonly Knot[] = [[25.6, -0.5, 5], [31, -0.7, FARM], [36, -0.2, FARM]], TO_VALLEY: readonly Knot[] = [[36, -0.6, FARM], [30, -0.9, FARM], [25, -0.6, 4]];
/** Vuelta en el patio de la otra granja: ahí sube cajas y deja costales. */
const VALLEY_LOOP: readonly Knot[] = [[20, -0.7, 3], [16.9, 1.6, 2], [18.9, 5, 1.4], [21.2, 2.4, 2]], SIERRA_LOOP: readonly Knot[] = [[307.6, 289.5, 4], [303.6, 296.4, 2], [308, 302.6, 1.4], [312.4, 297, 2], [310.6, 289, 4]];
const INTO_TOWN: readonly Knot[] = [[648, -28.4, TOWN], [690, -28.4, TOWN], [728, -28.3, 7]], OUT_OF_TOWN: readonly Knot[] = [[712, -31.6, TOWN], [680, -31.6, TOWN], [648, -31.6, TOWN]];

/** Ida y vuelta entre el patio de una granja y la ciudad, siempre por su carril. Puede pasar por la otra granja o seguir hasta la capital. */
export class HaulRoute {
  readonly #out: readonly Stop[];
  readonly #back: readonly Stop[];
  constructor(home: Pose, region: RegionId, detour: boolean, capital: boolean) {
    const ahead = (d: number, speed = 3): Knot => [home.x + Math.sin(home.yaw) * d, home.z + Math.cos(home.yaw) * d, speed], start: Knot = [home.x, home.z, 1.6], sierra = region === "highlands", across = home.z > 6 && !sierra;
    const leave: Knot[] = sierra ? [start, ahead(4.5), [310.2, 291.5, 5]] : across ? [start, ahead(4), [21, 3.4, 3], [22.4, 0.4, 4], ...FROM_VALLEY] : [start, ahead(3), ...FROM_VALLEY];
    // Al llegar a la carretera desde la sierra se toma hacia la ciudad, o hacia el valle si hay que pasar por allá
    const toRoad: Knot[] = sierra ? (detour ? [...spur(false), ...road(1, true, 6, JUNCTION - 8), ...TO_VALLEY, ...VALLEY_LOOP, ...FROM_VALLEY, ...road(-1, false)] : [...spur(false), ...road(-1, false, JUNCTION + 9)])
      : detour ? [...road(-1, false, 6, JUNCTION - 8), ...spur(true), ...SIERRA_LOOP, ...spur(false), ...road(-1, false, JUNCTION + 9)] : road(-1, false);
    const arrive: Knot[] = capital ? [[741, -28.3, 7]] : [[736, -28.6, 4], [739.2, -31, 3], [736.4, -33, 3], [UNLOADING.x, UNLOADING.z, 1.4]];
    this.#out = chain({ ...trace([...leave, ...toRoad, ...INTO_TOWN, ...arrive]), reverse: false });
    const depart: Knot[] = capital ? [[741, -31.6, 7]] : [[UNLOADING.x, UNLOADING.z, 1.6], [724, -32.4, 5]];
    // De regreso se pasa de largo y se entra en reversa a su lugar
    const past: Knot = sierra ? [309.6, home.z + 6.6, 1.4] : across ? [17.2, 0.4, 1.4] : [19.8, -0.6, 1.4], swing: Knot = sierra ? [311.4, home.z + 1.3, BACKING] : across ? [home.x - 0.6, 3.4, BACKING] : [22.4, -1, BACKING];
    const inbound: Knot[] = sierra ? [...road(1, true, JUNCTION + 8), ...spur(true), [309, 293, 4]] : [...road(1, true), ...TO_VALLEY];
    this.#back = chain({ ...trace([...depart, ...OUT_OF_TOWN, ...inbound, past]), reverse: false }, { ...trace([[past[0], past[1], BACKING], swing, ahead(2.4), [home.x, home.z, 1.2]], true), reverse: true });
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
