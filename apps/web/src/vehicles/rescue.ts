import { alongRoad, alongSpur, CITY, ROAD_LENGTH, SPUR_LENGTH } from "../world/route.ts";
import type { Pose } from "../world/regions.ts";
import type { Drive } from "./drive.ts";

const LANE = 1.5, EVERY = 5;
/** Lugares con espacio para seguir el viaje: los dos carriles de cada camino, la calle principal y los patios. */
const PLACES: readonly Pose[] = (() => {
  const out: Pose[] = [{ x: 22, z: 0, yaw: Math.PI / 2 }, { x: 29, z: 0.4, yaw: Math.PI / 2 }, { x: 309, z: 297, yaw: Math.PI }, { x: 309, z: 288, yaw: Math.PI }];
  const both = (p: Pose, back: Pose): void => { out.push({ x: p.x, z: p.z, yaw: p.yaw }, { x: back.x, z: back.z, yaw: back.yaw + Math.PI }); };
  for (let s = 6; s < ROAD_LENGTH - 6; s += EVERY) both(alongRoad(s, -LANE), alongRoad(s, LANE));
  for (let s = 12; s < SPUR_LENGTH - 6; s += EVERY) both(alongSpur(s, -LANE * 0.8), alongSpur(s, LANE * 0.8));
  for (let x = 614; x < 732; x += EVERY) both({ x, z: CITY.streetZ - 1.8, yaw: Math.PI / 2 }, { x, z: CITY.streetZ + 1.8, yaw: Math.PI / 2 });
  return out;
})();

/** El lugar libre más cercano para devolver al camino un vehículo que ya no puede moverse. */
export function backOnRoad(drive: Drive): Pose | null {
  const { x, z } = drive, far = (p: Pose): number => Math.hypot(p.x - x, p.z - z);
  return [...PLACES].sort((a, b) => far(a) - far(b)).find((p) => drive.fits(p.x, p.z, p.yaw)) ?? null;
}
