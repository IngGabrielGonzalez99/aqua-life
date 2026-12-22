import { economy, farm as farmDef, ponds, species } from "@aqua/content";
import type { FarmProfile, PondDef, SiteDef, SpeciesDef } from "@aqua/content";
import type { CrateView, FarmView, HandsView, PondView } from "../contracts/simulation.ts";
import type { Rng } from "../core/rng.ts";
import { MINUTES_PER_DAY } from "../core/clock.ts";
import { daysToHarvest, dissolvedOxygen, idealRationKg, MARKET_SHARE, stageOf, stepCohort, stepPollution, temperatureFactor } from "./growth.ts";
import type { Cohort, WaterState } from "./growth.ts";

/** La granja avanza en pasos de media hora: suficiente para la noche sin oxígeno y barato al dormir. */
export const FARM_STEP_MINUTES = 30;
const STEP_DAYS = FARM_STEP_MINUTES / MINUTES_PER_DAY;
/** Raciones diarias que caben en el estómago del lote. Lo que se sirva de más se queda en el agua. */
const GUT_DAYS = 1.25;
/** Acaban la ración del día en una hora. */
const EAT_RATE = 24;
const FEED_HALF_LIFE_DAYS = 6 / 24;
const NATURAL_RENEWAL = 0.15;
/** El fondo de tierra amortigua: el agua sigue al aire con retraso. */
const HEAT_PER_HOUR = 0.045;
const SICK_FROM_STRESS = 0.35;
const CURED = 0.03;
const MAX_CROWDING = 2;

export interface FeederState { kg: number; hours: number[]; ration: number }

export interface PondState {
  readyAt: number;
  startedAt: number;
  tempC: number;
  pollution: number;
  speciesId: string | null;
  count: number;
  avgG: number;
  stress: number;
  stocked: number;
  stockedAt: number;
  /** Alimento comido y sin digerir. */
  gutKg: number;
  /** Alimento que flota sin comer. */
  feedKg: number;
  sick: number;
  treatedUntil: number;
  deadCount: number;
  deadKg: number;
  aerator: boolean;
  feeder: FeederState | null;
  exchangedAt: number;
  /** Lo gastado en este lote, para saber si dejó ganancia. */
  costCents: number;
}

export type Hands = { kind: "feed"; kg: number } | { kind: "fry"; speciesId: string; count: number; packed: number; ageHours: number };
export interface Crate { id: string; speciesId: string; kg: number; avgG: number; freshness: number; sick: boolean }

export interface FarmState {
  hands: Hands | null;
  storeKg: number;
  creditCents: number;
  equipment: Record<string, number>;
  ponds: Record<string, PondState>;
  crates: Crate[];
  nextCrateId: number;
}

export const newFarm = (): FarmState => ({ hands: null, storeKg: 0, creditCents: 0, equipment: {}, ponds: {}, crates: [], nextCrateId: 1 });

export type FarmableSpecies = SpeciesDef & { readonly farm: FarmProfile };
export const farmableSpecies: readonly FarmableSpecies[] = species.filter((s): s is FarmableSpecies => s.farm !== undefined && s.region === "valley");

export const getSite = (id: string): SiteDef | undefined => farmDef.sites.find((s) => s.id === id);
export function pondOf(site: SiteDef): PondDef {
  const def = ponds.find((p) => p.id === site.pondId);
  if (def === undefined) throw new Error(`Estanque desconocido: ${site.pondId}`);
  return def;
}
export const volumeOf = (def: PondDef): number => def.areaM2 * def.depthM;

function speciesOf(id: string): FarmableSpecies {
  const found = farmableSpecies.find((s) => s.id === id);
  if (found === undefined) throw new Error(`Especie de cría desconocida: ${id}`);
  return found;
}

export function newPond(now: number, buildHours: number, tempC: number): PondState {
  return {
    startedAt: now, readyAt: now + buildHours * 60, tempC, pollution: 0.02, speciesId: null, count: 0, avgG: 0, stress: 0, stocked: 0, stockedAt: 0,
    gutKg: 0, feedKg: 0, sick: 0, treatedUntil: 0, deadCount: 0, deadKg: 0, aerator: false, feeder: null, exchangedAt: -MINUTES_PER_DAY, costCents: 0,
  };
}

const cohortOf = (p: PondState): Cohort => ({ count: p.count, avgG: p.avgG, stress: p.stress });

/** De día las algas producen oxígeno y de noche lo gastan: el peor momento es antes del amanecer. */
export function waterOf(p: PondState, def: PondDef, hour: number): WaterState {
  const swing = (0.5 + 0.9 * p.pollution) * Math.cos(((hour - 16) / 24) * 2 * Math.PI);
  const mean = dissolvedOxygen(p.tempC, (p.count * p.avgG) / 1000, volumeOf(def), p.pollution, p.aerator ? farmDef.aeratorO2 : 0);
  return { tempC: p.tempC, pollution: p.pollution, o2: Math.max(0, mean + swing) };
}

export interface FarmStepEvents {
  deaths(siteId: string, count: number, cause: DeathCause): void;
  sick(siteId: string): void;
  cured(siteId: string): void;
  sized(siteId: string): void;
  built(siteId: string): void;
  feederEmpty(siteId: string): void;
  fryLost(count: number): void;
}
export type DeathCause = "hunger" | "oxygen" | "temperature" | "dirty" | "disease" | "natural";

function deathCause(p: PondState, water: WaterState, profile: FarmProfile, fed: number): DeathCause {
  const { comfort, critical } = profile.o2;
  const weights: [DeathCause, number][] = [
    ["disease", 1.4 * p.sick], ["oxygen", 0.9 * Math.min(1, Math.max(0, (comfort - water.o2) / (comfort - critical)))],
    ["hunger", 0.5 * (1 - fed)], ["dirty", 0.7 * p.pollution], ["temperature", 0.5 * (1 - temperatureFactor(water.tempC, profile))], ["natural", 0.12],
  ];
  return weights.reduce((worst, entry) => (entry[1] > worst[1] ? entry : worst))[0];
}

/** Gasta el oxígeno de la bolsa. Devuelve `false` cuando ya no queda ninguno vivo. */
export function ageBag(bag: Extract<Hands, { kind: "fry" }>, hours: number): boolean {
  const { safeHours, lastHours } = farmDef.fryBag;
  bag.ageHours += hours;
  bag.count = Math.min(bag.count, Math.ceil(bag.packed * Math.max(0, 1 - Math.max(0, bag.ageHours - safeHours) / (lastHours - safeHours))));
  return bag.count > 0;
}

/** Avanza media hora toda la granja. `now` es el minuto en que termina el paso. */
export function stepFarm(state: FarmState, now: number, airTempC: number, rng: Rng, events: FarmStepEvents): void {
  const hour = (now % MINUTES_PER_DAY) / 60, hours = FARM_STEP_MINUTES / 60;
  if (state.hands?.kind === "fry" && !ageBag(state.hands, hours)) { events.fryLost(state.hands.packed); state.hands = null; }
  for (const crate of state.crates) crate.freshness = Math.max(0, crate.freshness - hours / farmDef.crateFreshnessHours);

  for (const site of farmDef.sites) {
    const p = state.ponds[site.id];
    if (p === undefined) continue;
    p.tempC += (airTempC - p.tempC) * HEAT_PER_HOUR * hours;
    if (p.readyAt > now) continue;
    if (p.readyAt > now - FARM_STEP_MINUTES) events.built(site.id);
    stepPond(p, site, now, hour, rng, events);
  }
}

function stepPond(p: PondState, site: SiteDef, now: number, hour: number, rng: Rng, events: FarmStepEvents): void {
  const def = pondOf(site), volume = volumeOf(def), water = waterOf(p, def, hour);
  let digestedKg = 0;
  if (p.speciesId !== null && p.count > 0) {
    const profile = speciesOf(p.speciesId).farm, before = cohortOf(p), dailyKg = idealRationKg(before, water, profile), needKg = idealRationKg(before, water, profile, STEP_DAYS);
    if (p.feeder?.hours.includes(hour)) {
      const want = (dailyKg * p.feeder.ration) / p.feeder.hours.length, served = Math.min(p.feeder.kg, want);
      p.feeder.kg -= served;
      p.feedKg += served;
      if (served < want) events.feederEmpty(site.id);
    }
    const eatenKg = Math.min(p.feedKg, Math.max(0, dailyKg * GUT_DAYS - p.gutKg), dailyKg * EAT_RATE * STEP_DAYS);
    p.feedKg -= eatenKg;
    p.gutKg += eatenKg;
    digestedKg = Math.min(p.gutKg, needKg);
    p.gutKg -= digestedKg;

    const step = stepCohort(before, water, digestedKg, profile, rng.next(), STEP_DAYS, p.sick);
    p.count = step.cohort.count; p.avgG = step.cohort.avgG; p.stress = step.cohort.stress;
    if (step.deaths > 0) {
      p.deadCount += step.deaths;
      p.deadKg += (step.deaths * p.avgG) / 1000;
      events.deaths(site.id, step.deaths, deathCause(p, water, profile, needKg > 0 ? digestedKg / needKg : 1));
    }
    if (before.avgG < profile.harvestG * MARKET_SHARE && p.avgG >= profile.harvestG * MARKET_SHARE) events.sized(site.id);
    stepDisease(p, site.id, profile, now, rng, events);
    if (p.count === 0) clearCohort(p);
  }
  const rottenKg = p.feedKg * (1 - 0.5 ** (STEP_DAYS / FEED_HALF_LIFE_DAYS));
  p.feedKg = p.feedKg < 0.001 ? 0 : p.feedKg - rottenKg;
  p.pollution = stepPollution(p.pollution, digestedKg, rottenKg + 0.35 * p.deadKg * STEP_DAYS, volume, 1 - (1 - NATURAL_RENEWAL) ** STEP_DAYS);
}

function stepDisease(p: PondState, siteId: string, profile: FarmProfile, now: number, rng: Rng, events: FarmStepEvents): void {
  if (p.sick === 0) {
    const odds = Math.max(0, p.stress - SICK_FROM_STRESS) * 1.2 * (1.3 - profile.diseaseResistance) * STEP_DAYS;
    if (now >= p.treatedUntil && rng.chance(odds)) { p.sick = 0.06; events.sick(siteId); }
    return;
  }
  const spread = now < p.treatedUntil ? -1.1 * STEP_DAYS : (1.1 * (0.35 + p.stress) * (1 - p.sick) * p.sick - 0.12 * (1 - p.stress) * p.sick) * STEP_DAYS;
  p.sick = Math.min(1, p.sick + spread);
  if (p.sick < CURED) { p.sick = 0; events.cured(siteId); }
}

function clearCohort(p: PondState): void { p.speciesId = null; p.count = 0; p.avgG = 0; p.stress = 0; p.gutKg = 0; p.sick = 0; p.stocked = 0; p.costCents = 0; }

/** Cuántos peces de esta especie admite el agua antes de estar apretados. */
export const comfortableCount = (def: PondDef, s: FarmableSpecies): number => Math.floor(def.areaM2 * s.farm.maxPerM2);
export const maxCount = (def: PondDef, s: FarmableSpecies): number => comfortableCount(def, s) * MAX_CROWDING;

export function stock(p: PondState, bag: Extract<Hands, { kind: "fry" }>, now: number): void {
  const s = speciesOf(bag.speciesId);
  p.speciesId = bag.speciesId; p.count = p.stocked = bag.count; p.avgG = s.farm.fryG; p.stress = 0.05; p.stockedAt = now; p.sick = 0;
  p.gutKg = 0;
  p.costCents = Math.round(bag.packed * s.farm.fryPrice * 100);
}

export interface Harvest { readonly count: number; readonly kg: number; readonly fry: number; readonly speciesId: string; readonly costCents: number }

/** Saca una parte del lote. Al vaciarlo salen también las crías nacidas en el estanque. */
export function harvest(state: FarmState, p: PondState, share: number): Harvest | null {
  if (p.speciesId === null || p.count === 0) return null;
  const { speciesId, avgG } = p, profile = speciesOf(speciesId).farm, count = share >= 1 ? p.count : Math.max(1, Math.round(p.count * share)), kg = (count * avgG) / 1000;
  const part = count / p.count, costCents = Math.round(p.costCents * part);
  state.crates.push({ id: `h${state.nextCrateId++}`, speciesId, kg, avgG, freshness: 1, sick: p.sick > 0 });
  const mature = Math.min(1, Math.max(0, avgG / profile.harvestG - 0.6) / 0.4), fry = part >= 1 && state.hands === null ? Math.floor(count * 0.3 * profile.reproduction * mature) : 0;
  p.count -= count;
  p.costCents -= costCents;
  p.gutKg *= 1 - part;
  if (p.count === 0) clearCohort(p);
  if (fry > 0) state.hands = { kind: "fry", speciesId, count: fry, packed: fry, ageHours: 0 };
  return { count, kg, fry, speciesId, costCents };
}

export function pondView(site: SiteDef, p: PondState | undefined, now: number): PondView {
  const def = pondOf(site), base = { siteId: site.id, name: site.name, pondId: def.id, areaM2: def.areaM2, volumeM3: volumeOf(def) };
  if (p === undefined) return { ...base, name: site.land, phase: "wild", price: def.price, buildHours: site.buildHours };
  if (p.readyAt > now) return { ...base, phase: "building", progress: Math.min(1, Math.max(0, (now - p.startedAt) / (p.readyAt - p.startedAt))), hoursLeft: (p.readyAt - now) / 60 };
  const water = waterOf(p, def, (now % MINUTES_PER_DAY) / 60);
  const lot = p.speciesId === null ? null : (() => {
    const s = speciesOf(p.speciesId), cohort = cohortOf(p), dailyKg = idealRationKg(cohort, water, s.farm);
    return {
      speciesId: s.id, count: p.count, stocked: p.stocked, avgG: p.avgG, stage: stageOf(p.avgG, s.farm), stress: p.stress, sick: p.sick, treated: now < p.treatedUntil,
      ageDays: (now - p.stockedAt) / MINUTES_PER_DAY, daysLeft: daysToHarvest(cohort, water, s.farm), dailyKg, hunger: dailyKg > 0 ? Math.min(1, Math.max(0, 1 - p.gutKg / dailyKg)) : 0,
      roomKg: Math.max(0, dailyKg * GUT_DAYS - p.gutKg - p.feedKg), crowding: p.count / comfortableCount(def, s), costCents: p.costCents,
    };
  })();
  return {
    ...base, phase: "ready", water, lot, feedKg: p.feedKg, dead: p.deadCount, aerator: p.aerator, feeder: p.feeder,
    exchangeInHours: Math.max(0, farmDef.exchange.cooldownHours - (now - p.exchangedAt) / 60), exchangeCents: Math.round(volumeOf(def) * farmDef.exchange.pricePerM3 * 100),
    treatmentCents: Math.round(volumeOf(def) * farmDef.treatment.pricePerM3 * 100),
  };
}

export function farmView(state: FarmState, now: number): FarmView {
  const hands: HandsView | null = state.hands?.kind === "fry" ? { kind: "fry", speciesId: state.hands.speciesId, count: state.hands.count, hoursLeft: Math.max(0, farmDef.fryBag.safeHours - state.hands.ageHours) } : state.hands;
  const crates: readonly CrateView[] = state.crates;
  return { hands, storeKg: state.storeKg, storeCapacityKg: farmDef.feed.storeKg, creditCents: state.creditCents, equipment: state.equipment, ponds: farmDef.sites.map((site) => pondView(site, state.ponds[site.id], now)), crates };
}

export const upkeepCents = (state: FarmState): number => farmDef.sites.reduce((sum, site) => sum + (state.ponds[site.id] ? pondOf(site).upkeepPerDay * 100 : 0), 0);
export const sackKg = economy.feed.sackKg;
