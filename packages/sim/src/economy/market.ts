import type { EconomyDef, Season, SpeciesDef } from "@aqua/content";

type MarketRules = EconomyDef["market"];

export interface MarketSlot {
  /** Kilos vendidos que el mercado aún no ha absorbido. */
  readonly backlogKg: number;
  readonly trend: number;
}

export type Channel = "wholesale" | "retail";

/** El menudeo paga más pero absorbe menos kilos. */
const RETAIL_DEPTH = 0.35;
/** Días de demanda que caben antes de que el precio caiga con fuerza. */
const DEPTH_DAYS = 6;

export function seasonFactor(species: SpeciesDef, season: Season, rules: MarketRules): number {
  return season === species.seasonPeak ? 1 + rules.seasonSwing : 1;
}

/**
 * Ingreso por vender `kg` de una vez. El precio cae de forma exponencial con lo ya vendido,
 * así que se integra la curva: partir una venta en trozos el mismo día no da más dinero.
 */
export function quoteSale(species: SpeciesDef, channel: Channel, kg: number, slot: MarketSlot, season: Season, rules: MarketRules): number {
  const depth = species.demandKgPerDay * (channel === "retail" ? RETAIL_DEPTH : 1);
  const k = rules.saturationK / (depth * DEPTH_DAYS);
  const top = species.price[channel] * seasonFactor(species, season, rules) * slot.trend;
  return (top / k) * (Math.exp(-k * slot.backlogKg) - Math.exp(-k * (slot.backlogKg + kg)));
}

/** Paso diario: se absorbe parte del excedente y la tendencia oscila volviendo siempre hacia 1. */
export function stepMarket(slot: MarketSlot, rules: MarketRules, noise: number): MarketSlot {
  return {
    backlogKg: slot.backlogKg * (1 - rules.dailyRecovery),
    trend: 1 + (slot.trend - 1) * 0.7 + (noise - 0.5) * 2 * rules.noise,
  };
}
