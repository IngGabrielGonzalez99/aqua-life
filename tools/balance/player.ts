import { economy, market, ponds, species, vehicles } from "@aqua/content";
import type { FarmProfile, PondDef, SpeciesDef, VehicleDef } from "@aqua/content";
import {
  createRng, dissolvedOxygen, idealRationKg, quoteSale, stepCohort, stepMarket, stepPollution, toCalendar, MINUTES_PER_DAY,
} from "@aqua/sim";
import type { Cohort, MarketSlot, Rng, WaterState } from "@aqua/sim";

/**
 * Jugador automático que recorre la economía con las mismas reglas y datos que usará el juego.
 * Sirve para medir ritmo de progresión, no para representar una estrategia óptima.
 */
export interface PlayerProfile {
  readonly name: string;
  /** Parte del día que dedica a trabajar. */
  readonly diligence: number;
  readonly hookRate: number;
  /** 1 = da la ración ideal; 0 = no alimenta; 1.5 = se pasa un 50 %. */
  readonly feeding: number;
  /** false = solo pesca, nunca invierte. */
  readonly farms: boolean;
}

export type Milestone = "pond" | "harvest" | "motorcycle" | "helper" | "mediumPond" | "pickup" | "fiveponds" | "truck" | "region";

export interface RunResult {
  readonly milestones: Partial<Record<Milestone, number>>;
  readonly cashByDay: readonly number[];
  /** Caja más inversiones a precio de compra: compara a quien invierte con quien solo ahorra. */
  readonly wealthByDay: readonly number[];
  readonly minCash: number;
  readonly fishStocked: number;
  readonly fishDied: number;
  readonly rescues: number;
}

interface Pond {
  readonly def: PondDef;
  species: SpeciesDef & { readonly farm: FarmProfile };
  cohort: Cohort;
  pollution: number;
}

const AWAKE_HOURS = 14;
const HOURS_PER_CAST = 0.85;
const PONDS_PER_HELPER = 4;
const GATE_PRICE = 0.8;
const VILLAGE_PRICE = 0.65;
/** Media de lo que pide y paga un pedido con contrato. En moto solo se cumple uno chico, como los de El Portal. */
const CONTRACT = { kgPerDay: 9, smallKgPerDay: 4.5, priceFactor: 1.18 };
/** Lo vendido en el puesto lleva de media un día en hielo. */
const STALL_FRESHNESS = 0.85;
const MAX_PONDS = 12;
const CATCH_ODDS: Readonly<Record<string, number>> = { sunfish: 40, tilapia: 28, carp: 12, catfish: 12, bass: 7, gar: 1 };

const isFarmable = (s: SpeciesDef): s is SpeciesDef & { readonly farm: FarmProfile } => s.farm !== undefined && s.region === "valley";
const farmable = species.filter(isFarmable);
const feedPrice = economy.feed.sackPrice / economy.feed.sackKg;

function find<T extends { readonly id: string }>(list: readonly T[], id: string): T {
  const item = list.find((entry) => entry.id === id);
  if (item === undefined) throw new Error(`No existe "${id}" en los datos`);
  return item;
}
const CENTRAL = find(market.buyers, "central");

function rollCatch(rng: Rng): { fish: SpeciesDef; kg: number } {
  let roll = rng.range(0, Object.values(CATCH_ODDS).reduce((a, b) => a + b, 0));
  let id = "sunfish";
  for (const [candidate, odds] of Object.entries(CATCH_ODDS)) {
    id = candidate;
    roll -= odds;
    if (roll < 0) break;
  }
  const fish = find(species, id);
  const [min, max] = fish.wildWeightKg;
  return { fish, kg: min + (max - min) * rng.next() ** 2.2 };
}

const tripHours = (v: VehicleDef): number => (2 * economy.cityDistanceKm) / v.speedKmh + 0.8;
const tripCost = (v: VehicleDef): number => {
  const km = 2 * economy.cityDistanceKm;
  return v.servicePerKm * km + (v.kmPerLiter === null ? 0 : (km / v.kmPerLiter) * economy.fuelPricePerLiter);
};

export function play(profile: PlayerProfile, seed: number, days: number): RunResult {
  const rng = createRng(seed);
  const milestones: Partial<Record<Milestone, number>> = {};
  const cashByDay: number[] = [];
  const wealthByDay: number[] = [];
  let invested = 0;
  let contractKg = 0;
  /** Kilos que el puesto todavía puede vender de cada especie. */
  const stallRoom = new Map<string, number>();
  const farm: Pond[] = [];
  const markets = new Map<string, MarketSlot>();
  let cash = economy.startingMoney;
  let minCash = cash;
  let feedKg = 0;
  let helpers = 0;
  let vehicle = find(vehicles, "bicycle");
  let fishStocked = 0;
  let fishDied = 0;
  let rescues = 0;

  for (let day = 0; day < days; day++) {
    const reach = (m: Milestone): void => { milestones[m] ??= day + 1; };
    const { season } = toCalendar(day * MINUTES_PER_DAY, economy.calendar);
    const tempC = economy.climateC.valley[season] + rng.range(-2, 2);
    const slot = (key: string): MarketSlot => markets.get(key) ?? { backlogKg: 0, trend: 1 };
    const sell = (place: string, s: SpeciesDef, channel: "wholesale" | "retail", kg: number, factor = 1): void => {
      const key = `${place}:${channel}:${s.id}`, depth = place === "central" ? CENTRAL.depth : 1;
      cash += factor * quoteSale({ ...s, demandKgPerDay: s.demandKgPerDay * depth }, channel, kg, slot(key), season, economy.market);
      markets.set(key, { ...slot(key), backlogKg: slot(key).backlogKg + kg });
    };
    let hours = AWAKE_HOURS * profile.diligence;

    // Salarios y mantenimiento
    const fixedCosts = helpers * economy.workerDailyWage.helper + farm.reduce((sum, p) => sum + p.def.upkeepPerDay, 0);
    cash -= fixedCosts;

    // Pedidos: con motor y hielo ya se puede cumplir, y llegan más a medida que se cumplen
    if (milestones.motorcycle !== undefined && farm.length > 0) {
      const perDay = milestones.pickup === undefined ? CONTRACT.smallKgPerDay : Math.min(market.contracts.maxActive, Math.max(1, farm.length - 1)) * CONTRACT.kgPerDay;
      contractKg = Math.min(contractKg + perDay, perDay * 7);
    }
    // El puesto vende cada día y guarda hasta tres días de mercancía
    for (const s of farmable) stallRoom.set(s.id, Math.min(3, (stallRoom.get(s.id) ?? 3 * s.demandKgPerDay * market.stall.demandShare) / (s.demandKgPerDay * market.stall.demandShare) + 1) * s.demandKgPerDay * market.stall.demandShare);

    // Alimentar
    hours -= Math.max(0, farm.length - helpers * PONDS_PER_HELPER) * 0.4;
    const waters = farm.map((p): WaterState => {
      const volume = p.def.areaM2 * p.def.depthM;
      const biomass = (p.cohort.count * p.cohort.avgG) / 1000;
      return { tempC, pollution: p.pollution, o2: dissolvedOxygen(tempC, biomass, volume, p.pollution) };
    });
    const needs = farm.map((p, i) => idealRationKg(p.cohort, waters[i] as WaterState, p.species.farm) * profile.feeding);
    const needToday = needs.reduce((a, b) => a + b, 0);
    let trips = 0;
    while (feedKg < needToday * 1.5 && hours > tripHours(vehicle) && cash > economy.feed.sackPrice + tripCost(vehicle) && trips < 3) {
      const sacks = Math.min(
        Math.floor(vehicle.cargoKg / economy.feed.sackKg),
        Math.max(1, Math.floor((cash - tripCost(vehicle) - 2 * fixedCosts) / economy.feed.sackPrice)),
        Math.ceil((needToday * 6) / economy.feed.sackKg),
      );
      cash -= sacks * economy.feed.sackPrice + tripCost(vehicle);
      feedKg += sacks * economy.feed.sackKg;
      hours -= tripHours(vehicle);
      trips++;
    }
    const share = needToday > 0 ? Math.min(1, feedKg / needToday) : 0;

    // Crecer, y cosechar lo que llegó a talla
    let rescued = false;
    for (const [i, pond] of farm.entries()) {
      const given = (needs[i] ?? 0) * share;
      feedKg -= given;
      const volume = pond.def.areaM2 * pond.def.depthM;
      const step = stepCohort(pond.cohort, waters[i] as WaterState, given, pond.species.farm, rng.next());
      pond.cohort = step.cohort;
      fishDied += step.deaths;
      pond.pollution = stepPollution(pond.pollution, step.eatenKg, step.wastedKg, volume, 0.15);
      const size = pond.cohort.avgG / pond.species.farm.harvestG;
      // Cosecha de emergencia: vender pequeño y barato antes que perder el lote por hambre
      const rescue = share < 0.5 && profile.feeding > 0.5 && !rescued && size > 0.4;
      if (pond.cohort.count > 0 && size < 0.97 && !rescue) continue;
      const sizePrice = Math.min(1, size) ** 0.5;

      if (pond.cohort.count > 0) {
        if (rescue && size < 0.97) { rescued = true; rescues++; } else reach("harvest");
        let kg = (pond.cohort.count * pond.cohort.avgG) / 1000;
        for (let trip = 0; trip < 2 && kg > 1 && hours > tripHours(vehicle); trip++) {
          const load = Math.min(kg, vehicle.cargoKg);
          const contracted = Math.min(load, contractKg);
          contractKg -= contracted;
          cash += contracted * pond.species.price.wholesale * CONTRACT.priceFactor * sizePrice;
          const free = Math.min(load - contracted, stallRoom.get(pond.species.id) ?? 0), stall = free > 8 ? free : 0;
          stallRoom.set(pond.species.id, (stallRoom.get(pond.species.id) ?? 0) - stall);
          cash += stall * pond.species.price.retail * (1 - market.stall.commission) * sizePrice * STALL_FRESHNESS - market.stall.rentPerDay * Math.ceil(stall / (pond.species.demandKgPerDay * market.stall.demandShare));
          const rest = load - contracted - stall, bulk = rest >= CENTRAL.minKg ? rest * 0.6 : 0;
          if (bulk > 0) sell("central", pond.species, "wholesale", bulk, CENTRAL.factor * sizePrice);
          sell("city", pond.species, "wholesale", rest - bulk, sizePrice);
          cash -= tripCost(vehicle);
          hours -= tripHours(vehicle);
          kg -= load;
        }
        if (kg > 0) sell("gate", pond.species, "wholesale", kg, GATE_PRICE * sizePrice);
      }
      // Resembrar con la especie de menor excedente en el mercado
      const best = farmable.toSorted((a, b) =>
        a.farm.growthDays * (1 + slot(`city:wholesale:${a.id}`).backlogKg / 100) - b.farm.growthDays * (1 + slot(`city:wholesale:${b.id}`).backlogKg / 100),
      )[0];
      if (best !== undefined) pond.species = best;
      // Siembra solo lo que podrá alimentar, sin tocar tres días de salarios: gastar toda la caja en alevines condena al lote
      const { fryPrice, fryG, harvestG, fcr } = pond.species.farm;
      const costPerFish = fryPrice + ((harvestG - fryG) * fcr * feedPrice) / 1000;
      const count = Math.min(Math.floor(pond.def.areaM2 * pond.species.farm.maxPerM2), Math.floor((Math.max(0, cash - 3 * fixedCosts) * 0.8) / costPerFish));
      cash -= count * pond.species.farm.fryPrice;
      fishStocked += count;
      pond.cohort = { count, avgG: pond.species.farm.fryG, stress: 0 };
    }

    // Pescar con el tiempo que queda y vender en el puesto del pueblo
    for (; hours >= HOURS_PER_CAST; hours -= HOURS_PER_CAST) {
      if (!rng.chance(profile.hookRate)) continue;
      const { fish, kg } = rollCatch(rng);
      sell("village", fish, "wholesale", kg, VILLAGE_PRICE);
    }

    // Invertir
    // Alimento pendiente hasta la cosecha: invertir ese dinero dejaría lotes sin comer
    const feedToHarvest = farm.reduce((sum, { cohort, species: s }) =>
      sum + (cohort.count * Math.max(0, s.farm.harvestG - cohort.avgG) * s.farm.fcr * feedPrice) / 1000, 0);
    const reserve = 300 + Math.max(0, feedToHarvest - feedKg * feedPrice) + helpers * economy.workerDailyWage.helper * 3;
    const canPay = (price: number): boolean => cash - price >= reserve;
    const tilapia = find(farmable, "tilapia");
    const stockedPrice = (id: string): number => {
      const def = find(ponds, id);
      return def.price + Math.floor(def.areaM2 * tilapia.farm.maxPerM2) * tilapia.farm.fryPrice;
    };
    const canBuild = (id: string): boolean => {
      const kg = (find(ponds, id).areaM2 * tilapia.farm.maxPerM2 * tilapia.farm.harvestG) / 1000;
      return canPay(stockedPrice(id) + (farm.length === 0 ? 0 : 0.7 * kg * tilapia.farm.fcr * feedPrice));
    };
    const build = (id: string): void => {
      const def = find(ponds, id);
      const sp = tilapia;
      const count = Math.floor(def.areaM2 * sp.farm.maxPerM2);
      cash -= stockedPrice(id);
      invested += def.price;
      fishStocked += count;
      farm.push({ def, species: sp, cohort: { count, avgG: sp.farm.fryG, stress: 0 }, pollution: 0 });
    };
    const buyVehicle = (id: string): void => { vehicle = find(vehicles, id); cash -= vehicle.price; invested += vehicle.price; };
    if (profile.farms) {
      if (farm.length === 0) {
        if (canBuild("pond_inherited")) { build("pond_inherited"); reach("pond"); }
      } else if (vehicle.id === "bicycle") {
        if (canPay(find(vehicles, "motorcycle").price)) { buyVehicle("motorcycle"); reach("motorcycle"); }
      } else if (farm.length < 3) {
        if (canBuild("pond_small")) build("pond_small");
      } else if (helpers === 0) {
        if (canPay(1500)) { helpers = 1; reach("helper"); }
      } else if (milestones.mediumPond === undefined) {
        if (canBuild("pond_medium")) { build("pond_medium"); reach("mediumPond"); }
      } else if (vehicle.id === "motorcycle") {
        if (canPay(find(vehicles, "pickup").price)) { buyVehicle("pickup"); reach("pickup"); }
      } else if (vehicle.id === "pickup" && farm.length >= 8) {
        if (canPay(find(vehicles, "truck").price)) { buyVehicle("truck"); reach("truck"); }
      } else if (milestones.region === undefined && milestones.truck !== undefined) {
        if (canPay(economy.regionLicense)) { cash -= economy.regionLicense; invested += economy.regionLicense; reach("region"); }
      } else if (farm.length < MAX_PONDS && canBuild(farm.length < 5 ? "pond_medium" : "pond_large")) {
        build(farm.length < 5 ? "pond_medium" : "pond_large");
        helpers = Math.ceil(farm.length / PONDS_PER_HELPER);
        if (farm.length >= 5) reach("fiveponds");
      }
    }

    for (const [key, value] of markets) markets.set(key, stepMarket(value, economy.market, rng.next()));
    cashByDay.push(cash);
    wealthByDay.push(cash + invested);
    minCash = Math.min(minCash, cash);
  }
  return { milestones, cashByDay, wealthByDay, minCash, fishStocked, fishDied, rescues };
}
