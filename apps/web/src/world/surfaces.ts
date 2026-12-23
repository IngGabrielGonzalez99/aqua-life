import { inCity, PAVED_FROM, roadAt, SPUR_HALF, spurAt } from "./route.ts";
import { inSierra, SIERRA_YARD } from "./sierra-layout.ts";
import { pathDistance } from "./heightfield.ts";
import type { Surface } from "../vehicles/drive.ts";

/** Qué pisan las ruedas: pavimento y empedrado, camino de tierra o campo. */
export function surfaceAt(x: number, z: number): Surface {
  if (inCity(x, z)) return "paved";
  const road = roadAt(x, z), spur = z > 36 ? spurAt(x, z).d : 99;
  if (road.d > 4.1 && (spur < SPUR_HALF + 0.9 || (inSierra(x, z) && Math.hypot(x - SIERRA_YARD.x, z - SIERRA_YARD.z) < 13))) return "dirt";
  if (road.d < 4.1) return road.s > PAVED_FROM + 8 ? "paved" : "dirt";
  return (x < 50 && x > 4 && pathDistance(x, z) < 2.6) || road.d < 5.4 ? "dirt" : "field";
}
