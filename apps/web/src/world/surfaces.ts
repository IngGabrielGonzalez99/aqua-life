import { inCity, PAVED_FROM, roadAt } from "./route.ts";
import { pathDistance } from "./heightfield.ts";
import type { Surface } from "../vehicles/drive.ts";

/** Qué pisan las ruedas: pavimento y empedrado, camino de tierra o campo. */
export function surfaceAt(x: number, z: number): Surface {
  if (inCity(x, z)) return "paved";
  const road = roadAt(x, z);
  if (road.d < 4.1) return road.s > PAVED_FROM + 8 ? "paved" : "dirt";
  return (x < 50 && x > 4 && pathDistance(x, z) < 2.6) || road.d < 5.4 ? "dirt" : "field";
}
