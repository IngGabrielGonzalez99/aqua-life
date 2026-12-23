import type { BaitDef, FishingDef, SpeciesDef } from "@aqua/content";
import type { Weather } from "../contracts/simulation.ts";
import type { Rng } from "../core/rng.ts";

export interface BiteContext {
  readonly depthM: number;
  readonly hour: number;
  readonly weather: Weather;
  readonly bait: BaitDef | null;
}

/** Fuera de su horario o de su profundidad un pez es raro, no imposible. */
const OFF_HOURS = 0.2;
const DEPTH_FALLOFF_M = 0.6;

export function inHours(hour: number, [from, to]: readonly [number, number]): boolean {
  return from <= to ? hour >= from && hour < to : hour >= from || hour < to;
}

export function biteWeight(speciesId: string, context: BiteContext, def: FishingDef): number {
  const profile = def.bite[speciesId];
  if (profile === undefined) return 0;
  const [min, max] = profile.depthM;
  const outside = Math.max(0, min - context.depthM, context.depthM - max);
  const depth = Math.max(0, 1 - outside / DEPTH_FALLOFF_M);
  const rain = context.weather === "rain" || context.weather === "storm" ? profile.rain : 1;
  return profile.weight * depth * (inHours(context.hour, profile.hours) ? 1 : (profile.offHours ?? OFF_HOURS)) * rain * (context.bait?.attracts[speciesId] ?? 1);
}

export interface HookedFish {
  readonly speciesId: string;
  readonly weightKg: number;
  readonly strength: number;
  readonly windowSeconds: number;
}

export function rollFish(species: readonly SpeciesDef[], context: BiteContext, def: FishingDef, rng: Rng): HookedFish | null {
  const weighted = species.map((s) => ({ s, weight: biteWeight(s.id, context, def) }));
  const total = weighted.reduce((sum, { weight }) => sum + weight, 0);
  if (total <= 0) return null;
  let roll = rng.range(0, total);
  const chosen = weighted.find(({ weight }) => (roll -= weight) < 0) ?? weighted.findLast(({ weight }) => weight > 0);
  const profile = chosen && def.bite[chosen.s.id];
  if (chosen === undefined || profile === undefined) return null;
  const [min, max] = chosen.s.wildWeightKg;
  // El exponente hace comunes los chicos y memorables los grandes.
  const size = rng.next() ** 2.2;
  return {
    speciesId: chosen.s.id,
    weightKg: Math.round((min + (max - min) * size) * 100) / 100,
    strength: Math.min(1, profile.strength * (0.75 + 0.6 * size)),
    windowSeconds: profile.windowSeconds,
  };
}
