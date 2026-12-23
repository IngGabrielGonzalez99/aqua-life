import { economy, farm as farmDef, ponds, species } from "@aqua/content";
import type { FarmProfile, PondDef, ProductForm, RegionId, SiteDef, SpeciesDef } from "@aqua/content";
import type { CrateView, FarmView, HandsView, PondView } from "../contracts/simulation.ts";
import type { Rng } from "../core/rng.ts";
import { MINUTES_PER_DAY, toCalendar } from "../core/clock.ts";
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
  /** Compuerta del canal, de 0 a 1. */
  gate?: number;
}

export type Hands = { kind: "feed"; kg: number } | { kind: "fry"; speciesId: string; count: number; packed: number; ageHours: number };
export interface Crate { id: string; speciesId: string; kg: number; avgG: number; freshness: number; sick: boolean; /** Clasificada y con hielo nuevo por el personal. */ packed?: boolean; /** Presentación. Sin ella es pescado entero. */ form?: ProductForm }
/** Tanda en la sala de proceso. */
export interface Batch { speciesId: string; form: ProductForm; inKg: number; outKg: number; avgG: number; startedAt: number; doneAt: number }

/** Una granja por región. Lo que se lleva en las manos y el crédito de la cooperativa viven siempre en la del valle. */
export interface FarmState {
  region: RegionId;
  hands: Hands | null;
  storeKg: number;
  creditCents: number;
  equipment: Record<string, number>;
  ponds: Record<string, PondState>;
  crates: Crate[];
  nextCrateId: number;
  batch: Batch | null;
  /** Minuto en que el arroyo se recupera de la sequía. */
  dryUntil: number;
}

export const newFarm = (region: RegionId = "valley"): FarmState => ({ region, batch: null, dryUntil: 0, hands: null, storeKg: 0, creditCents: 0, equipment: {}, ponds: {}, crates: [], nextCrateId: 1 });

/** Las cajas de la sierra llevan otra letra: pueden viajar juntas en el mismo camión. */
export const crateId = (state: FarmState): string => `${state.region === "valley" ? "h" : "s"}${state.nextCrateId++}`;

export type FarmableSpecies = SpeciesDef & { readonly farm: FarmProfile };
export const farmableSpecies: readonly FarmableSpecies[] = species.filter((s): s is FarmableSpecies => s.farm !== undefined);
/** Lo que se cría en una región: la trucha no aguanta el valle ni la tilapia el agua fría. */
export const speciesIn = (region: RegionId): readonly FarmableSpecies[] => farmableSpecies.filter((s) => s.region === region);
export const regionOf = (site: SiteDef): RegionId => site.region ?? "valley";
export const sitesIn = (region: RegionId): readonly SiteDef[] => farmDef.sites.filter((s) => regionOf(s) === region);
/** Mercancía distinta para el mercado: la misma especie en filete no compite con la entera. */
export const goodsKey = (c: { readonly speciesId: string; readonly form?: ProductForm }): string => (c.form ? `${c.speciesId}:${c.form}` : c.speciesId);
export function parseGoods(key: string): { speciesId: string; form?: ProductForm } { const [speciesId = "", form] = key.split(":"); return form === undefined ? { speciesId } : { speciesId, form: form as ProductForm }; }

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

// ---------- El arroyo de la sierra ----------

/** Litros por segundo que trae hoy el arroyo. */
export function streamLps(state: FarmState, now: number): number {
  const { flowLps, dry } = farmDef.stream;
  return flowLps[toCalendar(now, economy.calendar).season] * (now < state.dryUntil ? dry.factor : 1);
}
/** El agua se reparte según el tamaño y la compuerta de cada canal, sin pasar de lo que admite. */
export function flowsOf(state: FarmState, now: number): Readonly<Record<string, number>> {
  if (state.region !== "highlands") return {};
  const open = sitesIn(state.region).flatMap((site) => { const p = state.ponds[site.id], def = pondOf(site); return p && p.readyAt <= now ? [{ id: site.id, want: def.areaM2 * (p.gate ?? 1), most: (def.maxLps ?? 0) * (p.gate ?? 1) }] : []; });
  const flows: Record<string, number> = {};
  let left = streamLps(state, now), rest = open;
  // Lo que un canal lleno ya no admite pasa a los demás
  for (let round = 0; round < open.length && rest.length > 0; round++) {
    const total = rest.reduce((sum, o) => sum + o.want, 0), full = rest.filter((o) => total > 0 && (left * o.want) / total >= o.most);
    if (full.length === 0) { for (const o of rest) flows[o.id] = total > 0 ? (left * o.want) / total : 0; break; }
    for (const o of full) { flows[o.id] = o.most; left -= o.most; }
    rest = rest.filter((o) => !full.includes(o));
  }
  return flows;
}
/** Vueltas completas de agua por hora. */
const turnsPerHour = (lps: number, def: PondDef): number => (lps * 3.6) / volumeOf(def);

/** De día las algas producen oxígeno y de noche lo gastan: el peor momento es antes del amanecer. */
export function waterOf(p: PondState, def: PondDef, hour: number, lps = 0): WaterState {
  if (def.maxLps !== undefined) {
    // El agua entra casi saturada; los peces gastan el oxígeno según cuánta pasa
    const fresh = (0.96 * 468) / (31.6 + p.tempC), used = (farmDef.stream.o2PerKg * p.count * p.avgG) / 1000 / Math.max(0.4, lps);
    return { tempC: p.tempC, pollution: p.pollution, o2: Math.min(fresh, Math.max(0, fresh - used - 1.2 * p.pollution + (p.aerator ? farmDef.aeratorO2 : 0))) };
  }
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
export function stepFarm(state: FarmState, now: number, airTempC: number, seasonTempC: number, rng: Rng, events: FarmStepEvents): void {
  const hour = (now % MINUTES_PER_DAY) / 60, hours = FARM_STEP_MINUTES / 60;
  if (state.hands?.kind === "fry" && !ageBag(state.hands, hours)) { events.fryLost(state.hands.packed); state.hands = null; }

  const flows = flowsOf(state, now), { airShare } = farmDef.stream;
  for (const site of sitesIn(state.region)) {
    const p = state.ponds[site.id];
    if (p === undefined) continue;
    const lps = flows[site.id] ?? 0, stream = seasonTempC + (airTempC - seasonTempC) * airShare;
    p.tempC += (airTempC - p.tempC) * HEAT_PER_HOUR * hours;
    if (lps > 0) p.tempC += (stream - p.tempC) * Math.min(1, turnsPerHour(lps, pondOf(site)) * hours);
    if (p.readyAt > now) continue;
    if (p.readyAt > now - FARM_STEP_MINUTES) events.built(site.id);
    stepPond(p, site, now, hour, lps, rng, events);
  }
}

function stepPond(p: PondState, site: SiteDef, now: number, hour: number, lps: number, rng: Rng, events: FarmStepEvents): void {
  const def = pondOf(site), volume = volumeOf(def), water = waterOf(p, def, hour, lps);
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
  p.pollution = stepPollution(p.pollution, digestedKg, rottenKg + 0.35 * p.deadKg * STEP_DAYS, volume, def.maxLps === undefined ? 1 - (1 - NATURAL_RENEWAL) ** STEP_DAYS : 1 - Math.exp(-turnsPerHour(lps, def) * farmDef.stream.renewal * (FARM_STEP_MINUTES / 60)));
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
export function harvest(state: FarmState, p: PondState, share: number, form?: ProductForm): Harvest | null {
  if (p.speciesId === null || p.count === 0) return null;
  const { speciesId, avgG } = p, profile = speciesOf(speciesId).farm, count = share >= 1 ? p.count : Math.max(1, Math.round(p.count * share)), kg = (count * avgG) / 1000;
  const part = count / p.count, costCents = Math.round(p.costCents * part);
  state.crates.push({ id: crateId(state), speciesId, kg, avgG, freshness: 1, sick: p.sick > 0, ...(form ? { form } : {}) });
  const mature = Math.min(1, Math.max(0, avgG / profile.harvestG - 0.6) / 0.4), fry = part >= 1 && state.hands === null ? Math.floor(count * 0.3 * profile.reproduction * mature) : 0;
  p.count -= count;
  p.costCents -= costCents;
  p.gutKg *= 1 - part;
  if (p.count === 0) clearCohort(p);
  if (fry > 0) state.hands = { kind: "fry", speciesId, count: fry, packed: fry, ageHours: 0 };
  return { count, kg, fry, speciesId, costCents };
}

export function pondView(site: SiteDef, p: PondState | undefined, now: number, lps = 0): PondView {
  const def = pondOf(site), base = { region: regionOf(site), siteId: site.id, name: site.name, pondId: def.id, areaM2: def.areaM2, volumeM3: volumeOf(def) };
  if (p === undefined) return { ...base, name: site.land, phase: "wild", price: def.price, buildHours: site.buildHours, minLevel: site.minLevel ?? 0 };
  if (p.readyAt > now) return { ...base, phase: "building", progress: Math.min(1, Math.max(0, (now - p.startedAt) / (p.readyAt - p.startedAt))), hoursLeft: (p.readyAt - now) / 60 };
  const water = waterOf(p, def, (now % MINUTES_PER_DAY) / 60, lps);
  const lot = p.speciesId === null ? null : (() => {
    const s = speciesOf(p.speciesId), cohort = cohortOf(p), dailyKg = idealRationKg(cohort, water, s.farm);
    return {
      speciesId: s.id, count: p.count, stocked: p.stocked, avgG: p.avgG, stage: stageOf(p.avgG, s.farm), stress: p.stress, sick: p.sick, treated: now < p.treatedUntil,
      ageDays: (now - p.stockedAt) / MINUTES_PER_DAY, daysLeft: daysToHarvest(cohort, water, s.farm), dailyKg, hunger: dailyKg > 0 ? Math.min(1, Math.max(0, 1 - p.gutKg / dailyKg)) : 0,
      roomKg: Math.max(0, dailyKg * GUT_DAYS - p.gutKg - p.feedKg), crowding: p.count / comfortableCount(def, s), costCents: p.costCents,
    };
  })();
  return {
    ...base, phase: "ready", flow: def.maxLps === undefined ? null : { lps, maxLps: def.maxLps, gate: p.gate ?? 1 }, water, lot, feedKg: p.feedKg, dead: p.deadCount, aerator: p.aerator, feeder: p.feeder,
    exchangeInHours: Math.max(0, farmDef.exchange.cooldownHours - (now - p.exchangedAt) / 60), exchangeCents: Math.round(volumeOf(def) * farmDef.exchange.pricePerM3 * 100),
    treatmentCents: Math.round(volumeOf(def) * farmDef.treatment.pricePerM3 * 100),
  };
}

export function farmView(state: FarmState, now: number, storeCapacityKg: number, liveTank: boolean): FarmView {
  const hands: HandsView | null = state.hands?.kind === "fry" ? { kind: "fry", speciesId: state.hands.speciesId, count: state.hands.count, hoursLeft: Math.max(0, farmDef.fryBag.safeHours - state.hands.ageHours) } : state.hands;
  const crates: readonly CrateView[] = state.crates, flows = flowsOf(state, now), { batch } = state;
  return { region: state.region, liveTank, streamLps: state.region === "highlands" ? streamLps(state, now) : 0, dry: now < state.dryUntil,
    batch: batch && { speciesId: batch.speciesId, form: batch.form, inKg: batch.inKg, outKg: batch.outKg, progress: Math.min(1, Math.max(0, (now - batch.startedAt) / (batch.doneAt - batch.startedAt))), hoursLeft: Math.max(0, (batch.doneAt - now) / 60) },
    hands, storeKg: state.storeKg, storeCapacityKg, creditCents: state.creditCents, equipment: state.equipment, ponds: sitesIn(state.region).map((site) => pondView(site, state.ponds[site.id], now, flows[site.id])), crates };
}

export const upkeepCents = (state: FarmState): number => sitesIn(state.region).reduce((sum, site) => sum + (state.ponds[site.id] ? pondOf(site).upkeepPerDay * 100 : 0), 0);
export const sackKg = economy.feed.sackKg;
