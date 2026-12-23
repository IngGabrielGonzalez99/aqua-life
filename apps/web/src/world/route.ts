import { MathUtils } from "three";
import { economy } from "@aqua/content";
import { highlandHeight } from "./sierra-layout.ts";

const { clamp, lerp, smoothstep } = MathUtils;

/**
 * Trazo del camino a la ciudad, del río que cruza y de las calles de San Jacinto. No dibuja nada:
 * terreno, choques, conducción y mapa salen de aquí y por eso siempre coinciden.
 */
export const CITY = { x: 680, z: -54, halfX: 72, halfZ: 56, y: 6, streetZ: -30 } as const;
export const RIVER = { level: 2.7, bed: 0.8, width: 6.2 } as const;
export const riverX = (z: number): number => 507 + 9 * Math.sin((z + 69) * 0.022);
export const riverDistance = (x: number, z: number): number => Math.abs(x - riverX(z));

/** Puntos de control: x, z y altura de la calzada. Los primeros siguen la vereda del valle. */
const CONTROL: readonly (readonly [number, number, number])[] = [
  [40, 0.4, 1.75], [46, 0.48, 1.8], [52, -0.9, 2], [58, -3.2, 2.3], [76, -9, 3.7], [100, -17, 6.4], [122, -31, 9.6], [148, -49, 13], [176, -58, 16], [206, -54, 18.6], [232, -36, 20.8], [252, -9, 22.6], [276, 18, 24], [306, 39, 24.6], [338, 47, 23.6],
  [370, 37, 21], [394, 14, 18], [414, -14, 15], [436, -42, 11.8], [460, -61, 8.6], [482, -68.6, 7.2], [495, -69, 7.1], [507, -69, 7.1], [519, -69, 7.1], [532, -67.6, 7], [556, -57, 6.8], [580, -42, 6.4], [600, -33, 6.1], [614, -30.4, 6], [626, -30, 6], [640, -30, 6],
];
/** Camino a la sierra: sale del puerto, frente al mirador, y sube por la cañada. */
const SPUR_CONTROL: readonly (readonly [number, number, number])[] = [
  [305, 38.5, 24.6], [301.4, 46, 24.8], [298, 60, 25.8], [299, 84, 28], [306, 106, 30.4], [312, 130, 33], [309, 154, 35.6], [301, 176, 38.2], [299, 200, 40.7], [305, 224, 43], [311, 246, 44.8], [311, 266, 45.8], [309, 284, 46], [309, 292, 46],
];
const STEP = 2.5;

export interface RoadSample { readonly x: number; readonly z: number; readonly y: number; /** Metros desde el inicio. */ readonly s: number; /** Dirección de avance, como `yaw`. */ readonly yaw: number }
export interface RoadPoint { /** Distancia al eje. */ readonly d: number; readonly s: number; readonly y: number; readonly yaw: number; /** Positivo a la izquierda de quien va a la ciudad. */ readonly side: number }
const NOWHERE: RoadPoint = { d: Number.POSITIVE_INFINITY, s: 0, y: 0, yaw: 0, side: 1 };
interface Cells { readonly x: number; readonly z: number; readonly cols: number; readonly rows: number }
const CELL = 12;

/** Un camino trazado con puntos de control: se consulta por cercanía o por metros recorridos. */
class Track {
  readonly samples: readonly RoadSample[];
  readonly length: number;
  readonly #cells: Cells;
  /** Para cada celda, la muestra más cercana a su centro: la búsqueda fina empieza ahí. */
  readonly #nearest: Int16Array;

  constructor(control: readonly (readonly [number, number, number])[], cells: Cells) {
    const spline = (a: number, b: number, c: number, d: number, t: number): number => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);
    const at = (i: number): readonly [number, number, number] => control[clamp(i, 0, control.length - 1)] as readonly [number, number, number];
    const out: { x: number; z: number; y: number; s: number; yaw: number }[] = [];
    let s = 0;
    for (let i = 0; i < control.length - 1; i++) {
      const p = [at(i - 1), at(i), at(i + 1), at(i + 2)] as const, length = Math.hypot(p[2][0] - p[1][0], p[2][1] - p[1][1]), n = Math.max(2, Math.round(length / STEP));
      for (let k = 0; k < n; k++) {
        const [x, z, y] = [0, 1, 2].map((c) => spline(p[0][c] ?? 0, p[1][c] ?? 0, p[2][c] ?? 0, p[3][c] ?? 0, k / n)) as [number, number, number], last = out.at(-1);
        if (last) s += Math.hypot(x - last.x, z - last.z);
        out.push({ x, z, y, s, yaw: 0 });
      }
    }
    out.forEach((p, i) => { const a = out[Math.max(0, i - 1)] ?? p, b = out[Math.min(out.length - 1, i + 1)] ?? p; p.yaw = Math.atan2(b.x - a.x, b.z - a.z); });
    this.samples = out;
    this.length = s;
    this.#cells = cells;
    this.#nearest = Int16Array.from({ length: cells.cols * cells.rows }, (_, i) => {
      const x = cells.x + ((i % cells.cols) + 0.5) * CELL, z = cells.z + (Math.floor(i / cells.cols) + 0.5) * CELL;
      let best = 0, far = Number.POSITIVE_INFINITY;
      out.forEach((p, k) => { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < far) { far = d; best = k; } });
      return best;
    });
  }

  near(x: number, z: number): RoadPoint {
    const { samples } = this, cells = this.#cells, c = Math.floor((x - cells.x) / CELL), r = Math.floor((z - cells.z) / CELL);
    if (c < 0 || r < 0 || c >= cells.cols || r >= cells.rows) return NOWHERE;
    const middle = this.#nearest[r * cells.cols + c] ?? 0;
    let best = NOWHERE;
    for (let i = Math.max(0, middle - 6); i < Math.min(samples.length - 1, middle + 6); i++) {
      const a = samples[i], b = samples[i + 1];
      if (!a || !b) continue;
      const vx = b.x - a.x, vz = b.z - a.z, t = clamp(((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz), 0, 1), dx = x - a.x - vx * t, dz = z - a.z - vz * t, d = Math.hypot(dx, dz);
      if (d < best.d) best = { d, s: lerp(a.s, b.s, t), y: lerp(a.y, b.y, t), yaw: a.yaw, side: vz * dx - vx * dz >= 0 ? 1 : -1 };
    }
    return best;
  }

  /** Punto del eje a tantos metros del inicio, desplazado hacia la izquierda. */
  along(s: number, offset = 0): RoadSample {
    const { samples, length } = this;
    let i = clamp(Math.floor((s / length) * (samples.length - 1)), 0, samples.length - 2);
    while (i > 0 && (samples[i]?.s ?? 0) > s) i--;
    while (i < samples.length - 2 && (samples[i + 1]?.s ?? 0) < s) i++;
    const a = samples[i] as RoadSample, b = samples[i + 1] as RoadSample, t = clamp((s - a.s) / Math.max(1e-6, b.s - a.s), 0, 1), turn = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)), yaw = a.yaw + turn * t;
    return { x: lerp(a.x, b.x, t) + Math.cos(yaw) * offset, z: lerp(a.z, b.z, t) - Math.sin(yaw) * offset, y: lerp(a.y, b.y, t), s, yaw };
  }
}

const MAIN = new Track(CONTROL, { x: 28, z: -150, cols: 54, rows: 24 }), HILL = new Track(SPUR_CONTROL, { x: 230, z: 30, cols: 13, rows: 28 });
export const ROAD: readonly RoadSample[] = MAIN.samples;
export const ROAD_LENGTH = MAIN.length;
export const ROAD_HALF = 3.4;
/** Desde aquí hay pavimento; antes es la vereda de tierra del valle. */
export const PAVED_FROM = 34;
/** El trayecto mide menos que en el mapa, igual que el día dura menos: cada metro cuenta como varios para combustible y desgaste. */
export const KM_PER_METER = economy.cityDistanceKm / ROAD_LENGTH;
export const roadAt = (x: number, z: number): RoadPoint => MAIN.near(x, z);
export const alongRoad = (s: number, offset = 0): RoadSample => MAIN.along(s, offset);

/** Terracería a la sierra. Metros de la carretera donde está el entronque. */
export const SPUR: readonly RoadSample[] = HILL.samples;
export const SPUR_LENGTH = HILL.length;
export const JUNCTION = 318;
export const SPUR_HALF = 2.9;
export const spurAt = (x: number, z: number): RoadPoint => HILL.near(x, z);
export const alongSpur = (s: number, offset = 0): RoadSample => HILL.along(s, offset);

/** El puente ocupa este tramo recto sobre el río. */
export const BRIDGE = { x: 507, z: -69, halfLength: 12.5, y: 7.1 } as const;
export const onBridgeSpan = (x: number): boolean => Math.abs(x - BRIDGE.x) < BRIDGE.halfLength;

// ---------- Calles ----------

interface Street { readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number }
/** Calle principal, vuelta a la plaza y patio de la gasolinera. */
export const STREETS: readonly Street[] = [
  { x0: 606, x1: 742, z0: -34.5, z1: -25.5 }, { x0: 654.5, x1: 661.5, z0: -79, z1: -34.5 }, { x0: 698.5, x1: 705.5, z0: -79, z1: -34.5 }, { x0: 654.5, x1: 705.5, z0: -79, z1: -72 },
  { x0: 617, x1: 641, z0: -25.5, z1: -10.5 }, { x0: 617, x1: 643, z0: -53, z1: -34.5 },
];
export const CURB = 0.13;
export const inStreet = (x: number, z: number): boolean => STREETS.some((s) => x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1);
/** Metros hasta el borde del terreno plano de la ciudad; 0 dentro. */
export const cityDistance = (x: number, z: number): number => Math.hypot(Math.max(0, Math.abs(x - CITY.x) - CITY.halfX), Math.max(0, Math.abs(z - CITY.z) - CITY.halfZ));
export const inCity = (x: number, z: number): boolean => cityDistance(x, z) === 0;

/** Bajo qué cielo se está: decide qué se dibuja y qué se oye. */
export type Zone = "valley" | "road" | "city" | "sierra";
export const zoneAt = (x: number, z: number): Zone => (z > 252 && x > 200 ? "sierra" : x < 62 ? "valley" : x < 606 ? "road" : "city");

/** Relieve al este del valle. Recibe la altura del valle y añade la sierra, el río, el camino y la ciudad. */
export function eastHeight(valley: number, x: number, z: number, wobble: (x: number, z: number) => number): number {
  const fromCity = Math.max(0, Math.hypot(x - CITY.x, (z - CITY.z) * 1.1) - 96), pass = 1 - 0.5 * smoothstep(x, 70, 170) * Math.exp(-(((z + 8) / 120) ** 2));
  const city = CITY.y + Math.pow(fromCity, 1.1) * 0.2 * (0.35 + wobble(x * 0.022 + 9, z * 0.022)) + (wobble(x * 0.09, z * 0.09) - 0.45) * 1.5;
  const low = 2 + (valley - 2) * pass, high = CITY.y + (city - CITY.y) * pass, k = 14, blend = clamp(0.5 + (0.5 * (high - low)) / k, 0, 1);
  let h = lerp(high, low, blend) - k * blend * (1 - blend);
  const river = riverDistance(x, z);
  if (river < 34) h = lerp(RIVER.bed, h, smoothstep(river, 3.5, 32));
  const road = roadAt(x, z);
  if (road.d < 50) h = lerp(road.y, h, 1 - (1 - smoothstep(road.d, 4.8, 48)) * smoothstep(road.s, 6, 34) * smoothstep(river, 8, 12));
  if (z > 36 && x > 230) h = highlandHeight(h, x, z, wobble);
  const outside = cityDistance(x, z);
  if (outside < 26) h = lerp(CITY.y, h, smoothstep(outside, 0, 26));
  if (outside === 0 && !inStreet(x, z)) h += CURB;
  return h;
}
