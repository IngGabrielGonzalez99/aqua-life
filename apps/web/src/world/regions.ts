import type { RegionId } from "@aqua/content";
import { fromLocal } from "./buildings.ts";
import { STAND, TRUCK_ROW } from "./heightfield.ts";
import { CABIN, inSierra } from "./sierra-layout.ts";

export interface Pose { readonly x: number; readonly z: number; readonly yaw: number }
/** Lo que cambia de una granja a otra para la gente y los vehículos. */
export interface RegionPlace {
  readonly id: RegionId;
  /** Centro aproximado, para saber si la cámara anda cerca. */
  readonly center: { readonly x: number; readonly z: number };
  /** Por aquí llega y se va el personal. */
  readonly gate: { readonly x: number; readonly z: number; readonly yaw: number };
  readonly board: Pose;
  /** Donde descansan entre una tarea y otra. */
  readonly rest: readonly Pose[];
  /** Zona donde se calculan caminos a pie. */
  readonly paths: { readonly x: number; readonly z: number; readonly cols: number; readonly rows: number; readonly cell: number };
  /** Dónde se guarda cada vehículo. */
  readonly homes: Readonly<Record<string, Pose>>;
  readonly spare: Pose;
}

export const REGIONS: Readonly<Record<RegionId, RegionPlace>> = {
  valley: {
    id: "valley", center: { x: 24, z: 4 }, gate: { x: 44, z: 2, yaw: Math.PI / 2 }, board: { ...fromLocal(STAND, -4.7, 1.5), yaw: 0.28 },
    rest: [{ x: 22.9, z: -8.9, yaw: 0.4 }, { x: 24.4, z: -8.4, yaw: -0.5 }, { x: 28.9, z: -9.3, yaw: -0.4 }, { x: 21.6, z: -9.9, yaw: 0.9 }, { x: 29.8, z: -8, yaw: -1.4 }, { x: 25.6, z: -7.2, yaw: -2.6 }],
    paths: { x: 4, z: -25, cols: 68, rows: 94, cell: 0.7 },
    homes: { bicycle: { x: 17.6, z: -7.7, yaw: 0.5 }, motorcycle: { x: 19.6, z: -7.3, yaw: 0.45 }, pickup: { x: 23.4, z: -5.9, yaw: 0.2 }, livehaul: { x: TRUCK_ROW.x - 4.3, z: TRUCK_ROW.z, yaw: Math.PI - 0.1 }, truck: { ...TRUCK_ROW, yaw: Math.PI + 0.1 }, reefer: { x: TRUCK_ROW.x + 4.3, z: TRUCK_ROW.z, yaw: Math.PI + 0.3 } },
    spare: { x: 21, z: -5, yaw: 0 },
  },
  highlands: {
    id: "highlands", center: { x: 322, z: 316 }, gate: { x: 312.6, z: 279, yaw: Math.PI }, board: { x: 303.2, z: 293.4, yaw: 1.35 },
    rest: [{ x: 320.6, z: 308.4, yaw: -2.4 }, { x: 327, z: 307.6, yaw: 2.7 }, { x: 318.4, z: 310.4, yaw: 1.4 }, { x: 325, z: 306.4, yaw: 0.2 }, { x: 321.6, z: 306.9, yaw: 0.6 }, { x: 328.4, z: 309.6, yaw: -1.9 }],
    paths: { x: 290, z: 274, cols: 72, rows: 92, cell: 0.9 },
    homes: { bicycle: { x: 303.4, z: 306.8, yaw: 2.7 }, motorcycle: { x: 305.4, z: 307.2, yaw: 2.8 }, pickup: { x: 320.4, z: 294.8, yaw: -Math.PI / 2 }, truck: { x: 319.2, z: 298.2, yaw: -Math.PI / 2 }, reefer: { x: 319.2, z: 301.5, yaw: -Math.PI / 2 }, livehaul: { x: 319.2, z: 304.8, yaw: -Math.PI / 2 } },
    spare: { x: 308, z: 305, yaw: Math.PI },
  },
};
/** Puerta de la cabaña de la sierra: ahí se duerme. */
export const CABIN_DOOR = fromLocal(CABIN, -1.1, 3.3);
export const homeOf = (region: RegionId, vehicleId: string): Pose => REGIONS[region].homes[vehicleId] ?? REGIONS[region].spare;
export const regionAt = (x: number, z: number): RegionId => (inSierra(x, z) ? "highlands" : "valley");
