import { MathUtils } from "three";

const { lerp, smoothstep } = MathUtils;
const hash = (x: number, y: number): number => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
function noise(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), u = smoothstep(x - i, 0, 1), v = smoothstep(y - j, 0, 1);
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}
export const fbm = (x: number, y: number): number => noise(x, y) * 0.55 + noise(x * 2.1, y * 2.1) * 0.28 + noise(x * 4.3, y * 4.3) * 0.17;

export const LAKE = { x: -9, z: -7, rx: 25, rz: 19 } as const;
/** Estanque abandonado de la propiedad: se restaura en la Fase 2. */
export const OLD_POND = { x: 30.5, z: -6, rx: 4.8, rz: 3.3 } as const;
export const HOUSE = { x: 19.5, z: -14.2, yaw: -0.32 } as const;
export const STAND = { x: 24.5, z: 3.9, yaw: 0.1 } as const;
export const WATER_LEVEL = 0;

/** Menor que 1 dentro del lago, mayor fuera. */
export const lakeShape = (x: number, z: number): number =>
  Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) + (fbm(x * 0.07 + 3, z * 0.07) - 0.5) * 0.45;
export const pathCenterZ = (x: number): number => 3.2 + Math.sin(x * 0.17) * 1.6 - (x - 10) * 0.12;
export const pathDistance = (x: number, z: number): number => Math.abs(z - pathCenterZ(x));
export const pondShape = (x: number, z: number): number => Math.hypot((x - OLD_POND.x) / OLD_POND.rx, (z - OLD_POND.z) / OLD_POND.rz);

/** Altura del terreno en metros. Todo (malla, colisiones, profundidad) sale de esta función. */
export function groundHeight(x: number, z: number): number {
  const d = lakeShape(x, z);
  let h = d < 1 ? -2.9 * smoothstep(1 - d, 0, 0.52) : 2.1 * smoothstep(d, 1, 1.6);
  h += (fbm(x * 0.09, z * 0.09) - 0.45) * 1.5 * smoothstep(d, 1.05, 1.6);
  const far = Math.max(0, Math.hypot(x * 0.8, z) - 48);
  h += Math.pow(far, 1.1) * 0.2 * (0.35 + fbm(x * 0.022 + 9, z * 0.022)) * (z < 10 ? 1 : 1 - 0.5 * smoothstep(z, 10, 40));
  const farm = smoothstep(26 - Math.hypot(x - 27, (z + 6) * 1.3), 0, 9);
  h = lerp(h, 1.75, farm * smoothstep(d, 1.1, 1.7));
  const q = pondShape(x, z);
  if (q < 1.5) h = lerp(1.95 - 1.5 * smoothstep(1.12 - q, 0, 0.6), h, smoothstep(q, 1.2, 1.5));
  return h;
}
