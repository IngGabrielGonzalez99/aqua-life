import type { FarmProfile } from "@aqua/content";

export interface WaterState {
  readonly tempC: number;
  readonly o2: number;
  /** 0 = limpia, 1 = tóxica. Resume amoniaco y materia orgánica. */
  readonly pollution: number;
}

export interface Cohort {
  readonly count: number;
  readonly avgG: number;
  /** 0 = tranquilos, 1 = colapso. */
  readonly stress: number;
}

export interface GrowthStep {
  readonly cohort: Cohort;
  readonly deaths: number;
  readonly eatenKg: number;
  readonly wastedKg: number;
}

/** Fracción de la ración ideal que solo mantiene el peso; por debajo, el pez adelgaza. */
export const MAINTENANCE_RATION = 0.25;
const MAX_DAILY_LOSS = 0.04;
const BASE_DAILY_MORTALITY = 0.0025;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Parte del lote que muere en un día sin nada de oxígeno. */
const SUFFOCATION = 0.9;

/** 1 dentro del rango óptimo y descenso lineal hasta 0 en los límites de supervivencia. */
export function temperatureFactor(tempC: number, profile: FarmProfile): number {
  const [low, high] = profile.tempC.optimal;
  const [min, max] = profile.tempC.limits;
  if (tempC < low) return clamp01((tempC - min) / (low - min));
  if (tempC > high) return clamp01((max - tempC) / (max - high));
  return 1;
}

export function oxygenFactor(o2: number, profile: FarmProfile): number {
  return clamp01((o2 - profile.o2.critical) / (profile.o2.comfort - profile.o2.critical));
}

/** Aumento diario de la raíz cúbica del peso, calibrado para llegar a la talla de cosecha en growthDays. */
function growthCoefficient(profile: FarmProfile): number {
  return (Math.cbrt(profile.harvestG) - Math.cbrt(profile.fryG)) / profile.growthDays;
}

function potentialGainG(avgG: number, profile: FarmProfile, factor: number): number {
  const grown = (Math.cbrt(avgG) + growthCoefficient(profile) * factor) ** 3;
  return Math.max(0, Math.min(grown, profile.maxG) - avgG);
}

/** Ración recomendada para los próximos `days` días, en kilos. */
export function idealRationKg(cohort: Cohort, water: WaterState, profile: FarmProfile, days = 1): number {
  const factor = temperatureFactor(water.tempC, profile) * oxygenFactor(water.o2, profile);
  return (potentialGainG(cohort.avgG, profile, factor * days) * profile.fcr * cohort.count) / 1000;
}

/**
 * Avanza un lote `days` días. `sickness` es la parte enferma, de 0 a 1. Crecimiento por raíz cúbica del peso (el modelo TGC usado en piscicultura):
 * los alevines multiplican su peso rápido y los adultos ganan más gramos pero menos porcentaje.
 */
export function stepCohort(cohort: Cohort, water: WaterState, feedKg: number, profile: FarmProfile, noise = 0.5, days = 1, sickness = 0): GrowthStep {
  if (cohort.count <= 0) return { cohort, deaths: 0, eatenKg: 0, wastedKg: feedKg };
  const idealKg = idealRationKg(cohort, water, profile, days);
  const eatenKg = Math.min(feedKg, idealKg);
  const ration = idealKg > 0 ? eatenKg / idealKg : 1;

  const tempF = temperatureFactor(water.tempC, profile);
  const o2F = oxygenFactor(water.o2, profile);
  const appetite = tempF * o2F * (1 - 0.6 * water.pollution) * (1 - 0.5 * sickness);
  const fed = (ration - MAINTENANCE_RATION) / (1 - MAINTENANCE_RATION);
  const avgG =
    fed >= 0
      ? cohort.avgG + potentialGainG(cohort.avgG, profile, appetite * days) * fed
      : cohort.avgG * (1 + days * MAX_DAILY_LOSS * fed / (MAINTENANCE_RATION / (1 - MAINTENANCE_RATION)));

  const pressure = clamp01(0.5 * (1 - ration) + 0.5 * (1 - tempF) + 0.9 * (1 - o2F) + 0.7 * water.pollution + 0.4 * sickness);
  const stress = clamp01(cohort.stress + (1 - 0.65 ** days) * (pressure - cohort.stress));
  // Bajo el mínimo de la especie ya no es estrés: se asfixian, y más mientras menos oxígeno queda
  const choking = clamp01((profile.o2.critical - water.o2) / profile.o2.critical);
  const mortality = days * (BASE_DAILY_MORTALITY + 0.35 * stress ** 3 * (1.4 - profile.diseaseResistance) + 0.15 * sickness + SUFFOCATION * choking);
  // El ruido decide el redondeo, así un lote pequeño también pierde peces enteros con la frecuencia correcta.
  const deaths = Math.min(cohort.count, Math.floor(cohort.count * mortality + noise));

  return { cohort: { count: cohort.count - deaths, avgG, stress }, deaths, eatenKg, wastedKg: feedKg - eatenKg };
}

/** Contaminación del día siguiente: sube con desechos y alimento sobrante, baja con recambio de agua. */
export function stepPollution(pollution: number, eatenKg: number, wastedKg: number, volumeM3: number, exchange: number): number {
  const load = (0.1 * eatenKg + 0.8 * wastedKg) / volumeM3;
  return clamp01((pollution + load) * (1 - exchange));
}

/**
 * Oxígeno medio del día en mg/L. El agua caliente retiene menos (468 / (31.6 + T) aproxima la saturación)
 * y lo consumen los peces y la materia orgánica. La aireación suma directamente.
 */
export function dissolvedOxygen(tempC: number, biomassKg: number, volumeM3: number, pollution: number, aeration = 0): number {
  const saturation = 468 / (31.6 + tempC);
  return Math.max(0, Math.min(saturation, 0.85 * saturation - 1.6 * (biomassKg / volumeM3) - 2 * pollution + aeration));
}

export type Stage = "fry" | "juvenile" | "growout" | "market";

export function stageOf(avgG: number, profile: FarmProfile): Stage {
  const share = avgG / profile.harvestG;
  return share < 0.1 ? "fry" : share < 0.4 ? "juvenile" : share < MARKET_SHARE ? "growout" : "market";
}
/** Desde aquí el comprador paga la talla completa. */
export const MARKET_SHARE = 0.97;

/** Días que faltan para la talla comercial si el agua sigue igual y no falta alimento. */
export function daysToHarvest(cohort: Cohort, water: WaterState, profile: FarmProfile): number {
  const pace = growthCoefficient(profile) * temperatureFactor(water.tempC, profile) * oxygenFactor(water.o2, profile) * (1 - 0.6 * water.pollution);
  const left = Math.cbrt(profile.harvestG * MARKET_SHARE) - Math.cbrt(cohort.avgG);
  return left <= 0 ? 0 : pace <= 0 ? Number.POSITIVE_INFINITY : left / pace;
}
