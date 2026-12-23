import { MathUtils } from "three";
import { eastHeight } from "./route.ts";
import { CANAL_WATER, CANALS } from "./sierra-layout.ts";

const { lerp, smoothstep } = MathUtils;
const hash = (x: number, y: number): number => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
function noise(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), u = smoothstep(x - i, 0, 1), v = smoothstep(y - j, 0, 1);
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}
export const fbm = (x: number, y: number): number => noise(x, y) * 0.55 + noise(x * 2.1, y * 2.1) * 0.28 + noise(x * 4.3, y * 4.3) * 0.17;

export const LAKE = { x: -9, z: -7, rx: 25, rz: 19 } as const;
/** Lugar de cada estanque de la granja. El viejo ya es un hoyo de lodo; los demás son terreno plano hasta que se excavan. */
export interface Site { readonly id: string; readonly x: number; readonly z: number; readonly rx: number; readonly rz: number; /** Borde medio del terreno. */ readonly rim: number; /** Canal de concreto sobre el suelo: rectangular y con el agua a esta altura. */ readonly canal?: { readonly level: number } }
export const SITES: readonly Site[] = [
  { id: "site_old", x: 30.5, z: -6, rx: 4.8, rz: 3.3, rim: 1.95 },
  { id: "site_north", x: 33.5, z: -14.8, rx: 5, rz: 3.7, rim: 1.95 },
  { id: "site_east", x: 42.2, z: -7.2, rx: 4.6, rz: 3.9, rim: 1.95 },
  { id: "site_south", x: 36, z: 12.5, rx: 9.2, rz: 6.6, rim: 2.05 },
  { id: "site_plain", x: 16.6, z: 29.6, rx: 11.6, rz: 8, rim: 2.05 },
];
/** Los canales de la sierra no se excavan: se construyen sobre su terraza. */
export const CANAL_SITES: readonly Site[] = CANALS.map((c) => ({ id: c.id, x: c.x, z: c.z, rx: c.halfX, rz: c.halfZ, rim: c.floor, canal: { level: c.floor + CANAL_WATER } }));
/** Del borde a la superficie del agua. */
const FREEBOARD = 0.42;
const DUG_DEPTH = 1.7, MUD_DEPTH = 1.05;
export const pondLevel = (site: Site): number => site.canal?.level ?? site.rim - FREEBOARD;
export const HOUSE = { x: 19.5, z: -14.2, yaw: -0.32 } as const;
export const STAND = { x: 24.5, z: 3.9, yaw: 0.1 } as const;
/** Bodega de la granja y camioneta del acopiador. */
export const SHED = { x: 26, z: -11.9, yaw: -0.2 } as const;
/** Cuarto frío y silo, detrás de la bodega. */
export const COLD_ROOM = { x: 25.4, z: -17.3, yaw: 0.12 } as const;
export const SILO = { x: 22.6, z: -20.2, yaw: 0.3 } as const;
export const TRUCK = { x: 30.6, z: 3.1, yaw: 0.06 } as const;
/** Sala de proceso, entre el potrero y el llano. */
export const PLANT = { x: 37.2, z: 26.4, yaw: Math.PI - 0.1 } as const;
/** Donde se estacionan los camiones, del otro lado de la vereda: con siete metros libres al frente para salir de una vez. */
export const TRUCK_ROW = { x: 14.9, z: 15 } as const;
/** Claro donde nunca crece nada alto. No se mueve con la fila: así el resto del monte conserva su lugar. */
export const CLEARING = { x: 20.4, z: 12 } as const;
export const inTruckRow = (x: number, z: number, margin = 0): boolean => Math.hypot((x - TRUCK_ROW.x) / 1.6, z - TRUCK_ROW.z + 1.5) < 5 + margin;
/** Patio frente a la casa donde se guardan los vehículos. */
export const YARD = { x: 21, z: -5.6 } as const;
export const WATER_LEVEL = 0;

/** Menor que 1 dentro del lago, mayor fuera. */
export const lakeShape = (x: number, z: number): number =>
  Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) + (fbm(x * 0.07 + 3, z * 0.07) - 0.5) * 0.45;
export const pathCenterZ = (x: number): number => 3.2 + Math.sin(x * 0.17) * 1.6 - (x - 10) * 0.12;
export const pathDistance = (x: number, z: number): number => Math.abs(z - pathCenterZ(x));
/** Menor que 1 dentro del estanque. */
export const siteShape = (site: Site, x: number, z: number): number => {
  const dx = (x - site.x) / site.rx, dz = (z - site.z) / site.rz;
  if (site.canal) return Math.max(Math.abs(dx), Math.abs(dz));
  return Math.hypot(dx, dz) * (1 + 0.05 * Math.sin(3 * Math.atan2(dz, dx) + site.x));
};
/** Distancia relativa al estanque o terreno más cercano. */
export const nearestSite = (x: number, z: number): { readonly site: Site | null; readonly shape: number } => {
  let site: Site | null = null, shape = Number.POSITIVE_INFINITY;
  for (const s of SITES) { const q = siteShape(s, x, z); if (q < shape) { shape = q; site = s; } }
  return { site, shape };
};

/** Excavación de cada terreno, de 0 a 1. Cambia durante la partida y todo el suelo la obedece. */
const dug = new Map<string, number>();
export const dugShare = (id: string): number => dug.get(id) ?? 0;
export function setDug(id: string, share: number): void { dug.set(id, share); }

/** Altura del terreno en metros. Todo (malla, colisiones, profundidad) sale de esta función. */
export function groundHeight(x: number, z: number): number {
  const d = lakeShape(x, z);
  let h = d < 1 ? -2.9 * smoothstep(1 - d, 0, 0.52) : 2.1 * smoothstep(d, 1, 1.6);
  h += (fbm(x * 0.09, z * 0.09) - 0.45) * 1.5 * smoothstep(d, 1.05, 1.6);
  const far = Math.max(0, Math.hypot(x * 0.8, z) - 48);
  h += Math.pow(far, 1.1) * 0.2 * (0.35 + fbm(x * 0.022 + 9, z * 0.022)) * (z < 10 ? 1 : 1 - 0.5 * smoothstep(z, 10, 40));
  const farm = smoothstep(26 - Math.hypot(x - 27, (z + 6) * 1.3), 0, 9);
  h = lerp(h, 1.75, farm * smoothstep(d, 1.1, 1.7));
  if (x > 44) h = eastHeight(h, x, z, fbm);
  if (x > 56) return h;
  for (const site of SITES) {
    if (Math.abs(x - site.x) > site.rx * 1.6 || Math.abs(z - site.z) > site.rz * 1.6) continue;
    const share = dugShare(site.id), depth = site.id === "site_old" ? lerp(MUD_DEPTH, DUG_DEPTH, share) : DUG_DEPTH * share, flat = site.id === "site_old" ? 1 : smoothstep(share, 0, 0.12);
    if (flat <= 0) continue;
    const q = siteShape(site, x, z);
    if (q < 1.5) h = lerp(h, site.rim - depth * smoothstep(1.12 - q, 0, 0.55), flat * (1 - smoothstep(q, 1.2, 1.5)));
  }
  return h;
}
