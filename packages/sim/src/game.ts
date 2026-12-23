import { city, company as companyDef, crew as crewDef, economy, farm as farmDef, fishing as fishingDef, items, legends as legendDefs, market as marketDef, species } from "@aqua/content";
import type { BackpackDef, BaitDef, LegendDef, Look, RegionId, RodDef, SpeciesDef } from "@aqua/content";
import { crateId, farmableSpecies, FARM_STEP_MINUTES, farmView, getSite, goodsKey, harvest, maxCount, newFarm, newPond, pondOf, regionOf, sackKg, sitesIn, speciesIn, stepFarm, stock, upkeepCents, volumeOf } from "./aquaculture/farm.ts";
import type { Crate, FarmState, PondState } from "./aquaculture/farm.ts";
import { MINUTES_PER_DAY, toCalendar } from "./core/clock.ts";
import { createEventBus } from "./core/events.ts";
import { fail, ok } from "./core/result.ts";
import type { Result } from "./core/result.ts";
import { createRng } from "./core/rng.ts";
import { createTradeHost } from "./crew/host.ts";
import { crewView, fairWage, hire, newCrew, payrollCents, refreshBoard, roleOf, stepCrew, stepCrewDay } from "./crew/crew.ts";
import type { CrewHost, CrewState, Worker } from "./crew/crew.ts";
import { ageStore, buyerOf, clientOf, closeStallDay, coldCapacityKg, feedCapacityKg, newCommerce, newsOf, newStall, pickForContract, plantIn, powerCents, priceCrates, recordDelivery, refusal, rivalSpecies, signOffer, stallDemand, stallKg, stallPrice, stepCommerceDay, stepStall, upgradeOf, wholesaleToday } from "./economy/commerce.ts";
import type { CommerceState, Deal } from "./economy/commerce.ts";
import { audit, companyView, levelOf, missing, newCompany, newLoan, nextAudit, seasonProfit } from "./economy/company.ts";
import type { Milestones } from "./economy/company.ts";
import { quoteSale, stepMarket } from "./economy/market.ts";
import type { MarketSlot } from "./economy/market.ts";
import { rollFish } from "./fishing/bite.ts";
import type { HookedFish } from "./fishing/bite.ts";
import { startFight, stepFight } from "./fishing/fight.ts";
import type { FightState } from "./fishing/fight.ts";
import { isHere, legendOf, legendsView, newLegends, recordLegend, scare, weigh } from "./fishing/legends.ts";
import type { LegendsState } from "./fishing/legends.ts";
import { addRod, heldItem, hold, isSlot, newBag, place, placeFree, prune } from "./inventory/bag.ts";
import type { Bag } from "./inventory/bag.ts";
import { fixLook, isLook, newLook } from "./player/look.ts";
import { ageCargo, canCarry, cargoKg, driveKm, gearKg, getVehicle, isAt, moveCrates, newTravel, newVehicle, serviceCents, travelView } from "./vehicles/vehicles.ts";
import type { TravelState, VehicleState } from "./vehicles/vehicles.ts";
import { airTemperature, rollWeather, WEATHER_BLOCK_HOURS } from "./world/weather.ts";
import type {
  CapitalQuote, CatchRecord, CatchStack, CommandError, Commands, CommerceView, DayAccount, DealView, FishingState, GameEvents, LostReason, MarketView, MoneyReason, SaleQuote, SaleShares, SaveFile, Simulation, TimeSpeed, Weather,
} from "./contracts/simulation.ts";

export const SAVE_VERSION = 9;
const STEP_SECONDS = 1 / 30;
/** Tope por llamada: si la pestaña estuvo dormida, el juego se pausa en vez de saltar horas. */
const MAX_ADVANCE_SECONDS = 0.5;
const START_MINUTE = 6.5 * 60;
const WAKE_HOUR = 6;
const HOOK_GRACE_SECONDS = 0.12;
/** Un pez legendario que ya vio el anzuelo no se hace esperar. */
const LEGEND_WAIT_SECONDS = [5, 9] as const;
/** Días de cuentas que se guardan: un año. */
const ACCOUNT_DAYS = 48;

type Hooked = HookedFish & { readonly legend?: LegendDef };
type ActiveFishing =
  | { phase: "idle" }
  | { phase: "waiting"; region: RegionId; distanceM: number; depthM: number; secondsLeft: number; nibbles: number[]; legend: LegendDef | null }
  | { phase: "bite"; distanceM: number; secondsLeft: number; fish: Hooked }
  | { phase: "reeling"; castM: number; fight: FightState; pulling: boolean; fish: Hooked }
  | { phase: "landed"; fish: Hooked };

/** Todo lo que define una partida. Es JSON puro: guardar es copiarlo. */
interface GameState {
  rng: number;
  totalMinutes: number;
  speed: TimeSpeed;
  weather: Weather;
  moneyCents: number;
  look: Look;
  bag: Bag;
  nextStackId: number;
  log: Record<string, CatchRecord>;
  legends: LegendsState;
  markets: Record<string, MarketSlot>;
  farm: FarmState;
  /** La granja de la sierra y su equipo. */
  sierra: FarmState;
  sierraCrew: CrewState;
  travel: TravelState;
  commerce: CommerceState;
  crew: CrewState;
  /** Últimas ventas de los competidores en la ciudad. */
  rivalSales: { speciesId: string; day: number }[];
  accounts: DayAccount[];
  ledger: { earnedCents: number; spentCents: number; soldKg: number; today: { day: number; earnedCents: number; spentCents: number } };
}

function newState(seed: number): GameState {
  return {
    rng: seed, totalMinutes: START_MINUTE, speed: 1, weather: "clear", moneyCents: economy.startingMoney * 100,
    look: newLook(), bag: newBag(), nextStackId: 1, log: {}, legends: newLegends(seed), markets: {}, farm: newFarm(), sierra: newFarm("highlands"), sierraCrew: newCrew(), travel: newTravel(), commerce: newCommerce(0), crew: newCrew(), rivalSales: [], accounts: [],
    ledger: { earnedCents: 0, spentCents: 0, soldKg: 0, today: { day: 0, earnedCents: 0, spentCents: 0 } },
  };
}

/** Partida de prueba: dinero de sobra y cumplido lo que solo se gana con días de trabajo. Comprar, contratar y construir le toca al jugador. */
function trialState(seed: number): GameState {
  const state = newState(seed), most = (id: keyof Milestones): number => Math.max(...companyDef.levels.map((l) => l.needs[id] ?? 0));
  state.moneyCents = economy.trialMoney * 100;
  state.ledger.soldKg = most("soldKg");
  state.commerce.delivered = Math.max(most("delivered"), ...marketDef.clients.map((c) => c.afterDeliveries));
  state.legends.heard = legendDefs.map((l) => l.id);
  state.travel.visitedCity = true;
  return state;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Las partidas anteriores a la versión 7 llevaban una sola caña y sus cosas sueltas. */
function oldBag(old: Record<string, unknown>): unknown {
  const bag = { ...newBag(), catch: old["catch"], backpackId: old["backpackId"], baits: old["baits"], activeBait: old["activeBait"] }, { rodId, farm } = old;
  if (typeof rodId !== "string") throw new Error("Guardado dañado: rodId");
  if (rodId !== bag.rodId) addRod(bag as Bag, rodId);
  if (isRecord(farm) && isRecord(farm["equipment"]) && farm["equipment"]["test_kit"]) placeFree(bag as Bag, "test_kit");
  return bag;
}

function checkBag(bag: Bag): void {
  const text = (v: unknown): boolean => v === null || typeof v === "string", good = Array.isArray(bag.catch) && Array.isArray(bag.rods) && bag.rods.includes(bag.rodId) && Array.isArray(bag.bar) && bag.bar.every(text)
    && isRecord(bag.baits) && text(bag.backpackId) && text(bag.activeBait) && (bag.held === null || isSlot(bag.held));
  if (!good) throw new Error("Guardado dañado: bag");
}

function checkLegends(l: LegendsState): void {
  const good = Number.isFinite(l.salt) && [l.heard, l.paid].every((list) => Array.isArray(list) && list.every((id) => typeof id === "string"))
    && isRecord(l.caught) && Object.values(l.caught).every((c) => isRecord(c) && Number.isFinite(c["count"]) && Number.isFinite(c["bestKg"])) && isRecord(l.away) && Object.values(l.away).every(Number.isFinite);
  if (!good) throw new Error("Guardado dañado: legends");
}

/** Rechaza un guardado dañado antes de que contamine la partida. */
function parseSave(save: SaveFile): GameState {
  const fresh = newState(0);
  // La versión 1 es anterior a la granja, la 2 a los vehículos, la 3 al comercio, la 4 al personal, la 5 a la sierra, la 6 al inventario, la 7 a los peces legendarios y la 8 al creador de personaje: se añade lo que falta
  const old = isRecord(save.state) ? { ...(save.version < 2 ? { farm: newFarm() } : {}), ...(save.version < 3 ? { travel: newTravel() } : {}),
    ...(save.version < 4 ? { commerce: newCommerce(Math.floor(Number(save.state.totalMinutes) / MINUTES_PER_DAY) || 0), rivalSales: [], accounts: [] } : {}), ...(save.version < 5 ? { crew: newCrew() } : {}), ...(save.version < 6 ? { sierra: newFarm("highlands"), sierraCrew: newCrew() } : {}), ...(save.version < 7 ? { bag: oldBag(save.state) } : {}), ...(save.version < 8 ? { legends: newLegends(Number(save.state["rng"]) || 0) } : {}), ...(save.version < 9 ? { look: newLook() } : {}) } : {};
  const state = isRecord(save.state) ? { ...save.state, ...old } : save.state;
  if (![1, 2, 3, 4, 5, 6, 7, 8, SAVE_VERSION].includes(save.version) || !isRecord(state)) throw new Error(`Guardado no compatible (versión ${String(save.version)})`);
  for (const key of Object.keys(fresh) as (keyof GameState)[]) {
    const expected = fresh[key];
    const actual = state[key];
    const valid = typeof actual === typeof expected && Array.isArray(actual) === Array.isArray(expected) && actual !== null;
    if (!valid || (typeof actual === "number" && !Number.isFinite(actual))) throw new Error(`Guardado dañado: ${key}`);
  }
  const clean = structuredCloneJson(state as unknown as GameState);
  checkBag(clean.bag);
  checkLegends(clean.legends);
  clean.look = fixLook(clean.look);
  if (save.version < 6) {
    // Campos que nacen con la segunda granja
    Object.assign(clean.farm, { region: "valley", batch: null, dryUntil: 0 });
    Object.assign(clean.commerce, { company: newCompany(), reputation: { ...newCommerce(0).reputation, ...clean.commerce.reputation }, rivals: { ...newCommerce(Math.floor(clean.totalMinutes / MINUTES_PER_DAY)).rivals, ...clean.commerce.rivals } });
    clean.crew.orders.process = true;
    for (const v of Object.values(clean.travel.owned)) v.base = "valley";
  }
  return clean;
}

const structuredCloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const speciesById = new Map(species.map((s) => [s.id, s]));
const catchable = species.filter((s) => fishingDef.bite[s.id] !== undefined);
const itemById = new Map(items.map((item) => [item.id, item]));

function getSpecies(id: string): SpeciesDef {
  const found = speciesById.get(id);
  if (found === undefined) throw new Error(`Especie desconocida: ${id}`);
  return found;
}

export function createSimulation(options: { readonly seed: number; readonly trial?: boolean } | { readonly save: SaveFile }): Simulation {
  const state = "save" in options ? parseSave(options.save) : options.trial ? trialState(options.seed) : newState(options.seed);
  const rng = createRng(state.rng);
  const bus = createEventBus<GameEvents>();
  let fishing: ActiveFishing = { phase: "idle" };
  let leftover = 0;

  const date = () => toCalendar(state.totalMinutes, economy.calendar);
  const rod = (): RodDef => {
    const item = itemById.get(state.bag.rodId);
    if (item?.kind !== "rod") throw new Error(`Caña desconocida: ${state.bag.rodId}`);
    return item;
  };
  const bestRod = (): RodDef => state.bag.rods.map((id) => itemById.get(id)).filter((item) => item?.kind === "rod").reduce((best, item) => (item.tier > best.tier ? item : best), rod());
  /** Lo que puede ir en la barra: cañas propias, carnada que quede y el estuche del agua. */
  const owns = (itemId: string): boolean => state.bag.rods.includes(itemId) || (state.bag.baits[itemId] ?? 0) > 0 || (itemId === "test_kit" && (state.farm.equipment[itemId] ?? 0) > 0);
  const holdable = (itemId: string | null): boolean => itemId === null || itemById.get(itemId)?.kind !== "bait";
  prune(state.bag, owns);
  if (!holdable(heldItem(state.bag))) state.bag.held = null;
  const backpack = (): BackpackDef | null => {
    const item = state.bag.backpackId === null ? undefined : itemById.get(state.bag.backpackId);
    return item?.kind === "backpack" ? item : null;
  };
  const bait = (): BaitDef | null => {
    const item = state.bag.activeBait === null ? undefined : itemById.get(state.bag.activeBait);
    return item?.kind === "bait" ? item : null;
  };
  const capacityKg = (): number => backpack()?.capacityKg ?? fishingDef.backpackKg;
  const usedKg = (): number => state.bag.catch.reduce((sum, c) => sum + c.weightKg, 0);
  const standOpen = (): boolean => {
    const [open, close] = fishingDef.standHours;
    const { hour } = date();
    return hour >= open && hour < close;
  };
  const inventoryChanged = (): void => bus.emit("inventory.changed", { usedKg: usedKg(), capacityKg: capacityKg() });

  function account(day: number): DayAccount {
    const last = state.accounts.at(-1);
    if (last?.day === day) return last;
    const fresh: DayAccount = { day, sales: {}, costs: {}, kg: 0 };
    state.accounts = [...state.accounts, fresh].slice(-ACCOUNT_DAYS);
    return fresh;
  }
  /** `source` dice a quién se vendió. */
  function changeMoney(deltaCents: number, reason: MoneyReason, source = "otros", kg = 0): void {
    state.moneyCents += deltaCents;
    const { day } = date(), row = account(day);
    state.accounts[state.accounts.length - 1] = deltaCents >= 0 ? { ...row, kg: row.kg + kg, sales: { ...row.sales, [source]: (row.sales[source] ?? 0) + deltaCents } } : { ...row, costs: { ...row.costs, [reason]: (row.costs[reason] ?? 0) - deltaCents } };
    if (state.ledger.today.day !== day) state.ledger.today = { day, earnedCents: 0, spentCents: 0 };
    if (deltaCents >= 0) { state.ledger.earnedCents += deltaCents; state.ledger.today.earnedCents += deltaCents; }
    else { state.ledger.spentCents -= deltaCents; state.ledger.today.spentCents -= deltaCents; }
    bus.emit("money.changed", { deltaCents, balanceCents: state.moneyCents, reason });
  }

  /** Vende sobre una copia del mercado y devuelve el resultado; quien llama decide si lo aplica. */
  function priceCatch(stacks: readonly CatchStack[]): { cents: number; markets: Record<string, MarketSlot> } {
    const markets = { ...state.markets };
    let cents = 0;
    for (const stack of stacks) {
      const def = getSpecies(stack.speciesId);
      const slot = markets[stack.speciesId] ?? { backlogKg: 0, trend: 1 };
      const quality = 0.35 + 0.65 * stack.freshness;
      const pesos = quoteSale(def, "wholesale", stack.weightKg, { ...slot, trend: state.commerce.trends[stack.speciesId] ?? 1 }, date().season, economy.market) * fishingDef.villagePriceFactor * quality;
      cents += Math.round(pesos * 100);
      markets[stack.speciesId] = { ...slot, backlogKg: slot.backlogKg + stack.weightKg };
    }
    return { cents, markets };
  }

  const seasonTemp = (region: RegionId = "valley"): number => economy.climateC[region][date().season];
  const farms = [state.farm, state.sierra] as const;
  const farmIn = (region: RegionId): FarmState => (region === "valley" ? state.farm : state.sierra);
  const feedRoomIn = (farm: FarmState): number => feedCapacityKg(state.commerce, state.totalMinutes, farm.region) - farm.storeKg;
  const newCrateId = (): string => crateId(state.farm);
  const company = (): CommerceState["company"] => state.commerce.company;
  const milestones = (): Milestones => ({ soldKg: state.ledger.soldKg, delivered: state.commerce.delivered, staff: state.crew.workers.length + state.sierraCrew.workers.length, highlandPonds: sitesIn("highlands").filter((s) => state.sierra.ponds[s.id] !== undefined).length });
  const farmEvents = {
    deaths: (siteId: string, count: number, cause: GameEvents["farm.deaths"]["cause"]): void => bus.emit("farm.deaths", { siteId, count, cause }),
    sick: (siteId: string): void => bus.emit("farm.sick", { siteId }), cured: (siteId: string): void => bus.emit("farm.cured", { siteId }),
    sized: (siteId: string): void => bus.emit("farm.sized", { siteId }), built: (siteId: string): void => bus.emit("farm.built", { siteId }),
    feederEmpty: (siteId: string): void => bus.emit("farm.feederEmpty", { siteId }), fryLost: (count: number): void => bus.emit("farm.fryLost", { count }),
  };

  function passMinutes(minutes: number): void {
    const before = date(), startedAt = state.totalMinutes;
    state.totalMinutes += minutes;
    const after = date();
    for (let step = Math.floor(startedAt / FARM_STEP_MINUTES) + 1; step * FARM_STEP_MINUTES <= state.totalMinutes; step++) {
      const at = step * FARM_STEP_MINUTES;
      for (const farm of farms) stepFarm(farm, at, airTemperature(seasonTemp(farm.region), (at % MINUTES_PER_DAY) / 60, state.weather), seasonTemp(farm.region), rng, farmEvents);
      for (const count of ageCargo(state.travel, FARM_STEP_MINUTES / 60)) farmEvents.fryLost(count);
      stepCommerce(at, FARM_STEP_MINUTES / 60);
      crewNow = at;
      stepCrew(state.crew, crewHost, at, rng);
      if (state.sierraCrew.workers.length > 0) stepCrew(state.sierraCrew, sierraHost, at, rng);
    }
    const life = fishingDef.freshnessHours * 60 * (backpack()?.freshnessFactor ?? 1);
    if (state.bag.catch.length > 0) state.bag.catch = state.bag.catch.map((c) => ({ ...c, freshness: Math.max(0, c.freshness - minutes / life) }));
    if (Math.floor(before.hour / WEATHER_BLOCK_HOURS) !== Math.floor(after.hour / WEATHER_BLOCK_HOURS) || before.day !== after.day) {
      const weather = rollWeather(after.season, after.hour, rng);
      if (weather !== state.weather) { state.weather = weather; bus.emit("weather.changed", { weather }); }
    }
    for (let day = before.day + 1; day <= after.day; day++) {
      for (const [id, slot] of Object.entries(state.markets)) state.markets[id] = stepMarket(slot, economy.market, rng.next());
      stepCommerceDay(state.commerce, state.markets, day, rng, commerceEvents);
      crewNow = day * MINUTES_PER_DAY;
      stepCrewDay(state.crew, crewHost, day, crewNow, rng, state.sierraCrew.workers);
      stepCrewDay(state.sierraCrew, sierraHost, day, crewNow, rng);
      stepCompanyDay(day);
      const upkeep = Math.min(state.moneyCents, upkeepCents(state.farm) + upkeepCents(state.sierra) + powerCents(state.commerce, day * MINUTES_PER_DAY));
      if (upkeep > 0) changeMoney(-upkeep, "upkeep");
      bus.emit("time.dayStarted", { day, season: toCalendar(day * MINUTES_PER_DAY, economy.calendar).season });
    }
  }

  // El primer tablón usa su propio azar para no alterar la secuencia de las partidas ya empezadas
  if (state.crew.boardDay < 0) refreshBoard(state.crew, Math.floor(state.totalMinutes / MINUTES_PER_DAY), createRng(state.rng ^ 0x5eed));
  let crewNow = state.totalMinutes;
  const hostFor = (farm: FarmState, crew: CrewState): CrewHost => ({
    farm,
    ...createTradeHost({
      world: state, farm, crew, other: () => {
        const other = farm === state.farm ? state.sierra : state.farm, crew = farm === state.farm ? state.sierraCrew : state.crew;
        return !company().highlands || Object.keys(other.ponds).length === 0 || crew.workers.some((w) => !w.resting && w.tasks.includes("haul")) ? null : { farm: other, crew, roomKg: feedCapacityKg(state.commerce, crewNow, other.region) - other.storeKg };
      },
      busy: (id) => vehiclesOut()[id] !== undefined, payroll: () => payrollCents(state.crew) + payrollCents(state.sierraCrew), startPlant: (speciesId, kg) => handlers["plant.start"]({ region: farm.region, speciesId, kg }).ok,
      now: () => crewNow, changeMoney, settleSale, feedCapacityKg: () => feedCapacityKg(state.commerce, crewNow, farm.region),
      delivered: (clientId, cents, finished) => bus.emit("contract.delivered", { clientId, cents, finished }),
    }),
    money: () => state.moneyCents,
    pay: (cents, reason) => changeMoney(-cents, reason),
    feedPond: (pond, kg) => useFeed(farm, pond, kg),
    exchangeWater: (siteId) => handlers["farm.exchangeWater"]({ siteId }).ok,
    treat: (siteId) => handlers["farm.treat"]({ siteId }).ok,
    standOpen: () => { const [open, close] = fishingDef.standHours, hour = (crewNow % MINUTES_PER_DAY) / 60; return hour >= open && hour < close; },
    report: (entry) => bus.emit("crew.report", entry),
    quit: ({ id, name }) => bus.emit("crew.quit", { workerId: id, name }),
  });
  const crewHost = hostFor(state.farm, state.crew), sierraHost = hostFor(state.sierra, state.sierraCrew);
  function withWorker(id: string, action: (w: Worker) => Result<void, CommandError>): Result<void, CommandError> {
    const w = [...state.crew.workers, ...state.sierraCrew.workers].find((o) => o.id === id);
    return w === undefined ? fail("unknown_id") : action(w);
  }
  /** Qué vehículos andan con alguien del personal. */
  const vehiclesOut = (): Record<string, string> => Object.fromEntries([...state.crew.workers, ...state.sierraCrew.workers].flatMap((w) => (w.job?.vehicleId ? [[w.job.vehicleId, w.name]] : [])));

  const commerceEvents = {
    rivalSold: (rivalId: string, speciesId: string, kg: number): void => {
      const { day } = date();
      state.rivalSales = [...state.rivalSales.filter((r) => day - r.day < marketDef.rivalry.stallDays), { speciesId, day }];
      bus.emit("market.rivalSold", { rivalId, speciesId, kg });
    },
    shock: (id: string): void => bus.emit("market.shock", { id }),
    offer: (clientId: string): void => bus.emit("contract.offered", { clientId }),
    missed: ({ clientId }: Deal, cents: number, cancelled: boolean): void => {
      const penaltyCents = Math.min(state.moneyCents, cents);
      if (penaltyCents > 0) changeMoney(-penaltyCents, "penalty");
      bus.emit("contract.missed", { clientId, penaltyCents, cancelled });
    },
  };

  /** Media hora de almacén y de puesto. `at` es el minuto en que termina. */
  function stepCommerce(at: number, hours: number): void {
    const { commerce } = state, start = at - hours * 60, day = Math.floor(start / MINUTES_PER_DAY), hour = (start % MINUTES_PER_DAY) / 60;
    for (const farm of farms) {
      ageStore(farm.crates, commerce, at, hours, farm.region);
      const { batch } = farm;
      if (batch === null || batch.doneAt > at) continue;
      farm.batch = null;
      farm.crates.push({ id: newCrateId(), speciesId: batch.speciesId, form: batch.form, kg: batch.outKg, avgG: batch.avgG, freshness: 1, sick: false });
      bus.emit("plant.done", { region: farm.region, speciesId: batch.speciesId, form: batch.form, kg: batch.outKg });
    }
    for (const [upgradeId, readyAt] of Object.entries(commerce.upgrades)) if (readyAt > start && readyAt <= at) bus.emit("upgrade.ready", { upgradeId });
    const { stall } = commerce;
    if (stall === null) return;
    stepStall(commerce, day, hour, hours, rivalSpecies(state.rivalSales, day), rng);
    // Sin mercancía el puesto no abre, y no se paga la renta
    if (hour + hours !== marketDef.stall.hours[1] || (stall.crates.length === 0 && stall.todayKg === 0)) return;
    const { salesCents, feesCents, kg } = closeStallDay(stall, day), fees = Math.min(feesCents, state.moneyCents + salesCents);
    if (salesCents > 0) settleSale(salesCents, kg, "puesto");
    if (fees > 0) changeMoney(-Math.min(fees, state.moneyCents), "stall");
    bus.emit("stall.closed", { kg, netCents: salesCents - feesCents });
  }

  /** Amanece en la oficina: préstamo, impuestos, inspección y arroyo. */
  function stepCompanyDay(day: number): void {
    const { commerce, sierra } = state, { company } = commerce, now = day * MINUTES_PER_DAY, { dry } = farmDef.stream, { season } = toCalendar(now, economy.calendar);
    if (company.loan) {
      const { loan } = company, due = Math.min(loan.owedCents, loan.perDayCents);
      if (state.moneyCents >= due) { changeMoney(-due, "loan"); loan.owedCents -= due; }
      else { const feeCents = Math.round(loan.principalCents * companyDef.loan.lateFee); loan.owedCents += feeCents; loan.late++; company.lateEver++; bus.emit("company.loanLate", { feeCents }); }
      if (loan.owedCents <= 0) { company.loan = null; bus.emit("company.loanPaid", {}); }
    }
    const { tax } = levelOf(company.level);
    if (tax > 0 && day % economy.calendar.daysPerSeason === 0) {
      const cents = Math.min(state.moneyCents, Math.max(0, Math.round(seasonProfit(state.accounts, day) * tax)));
      company.lastTax = { day, cents };
      if (cents > 0) { changeMoney(-cents, "tax"); bus.emit("company.tax", { cents }); }
    }
    if (company.seal && day >= company.seal.nextAudit) {
      const { fault, siteId } = audit(farms, now), { seal } = company, strikes = fault ? seal.strikes + 1 : Math.max(0, seal.strikes - 1), lost = strikes >= companyDef.seal.strikes;
      company.seal = lost ? null : { nextAudit: nextAudit(day, rng), strikes, last: { day, passed: fault === null, fault, siteId } };
      bus.emit("company.audit", { passed: fault === null, fault, siteId, lost });
    }
    if (company.highlands && season === "summer" && now >= sierra.dryUntil && rng.chance(dry.chance)) {
      const days = Math.round(rng.range(...dry.days));
      sierra.dryUntil = now + days * MINUTES_PER_DAY;
      bus.emit("farm.stream", { dry: true, days });
    } else if (sierra.dryUntil > 0 && now >= sierra.dryUntil) { sierra.dryUntil = 0; bus.emit("farm.stream", { dry: false, days: 0 }); }
  }

  function lose(reason: LostReason): void {
    const legend = fishing.phase === "waiting" ? fishing.legend : fishing.phase === "bite" || fishing.phase === "reeling" ? fishing.fish.legend : null;
    fishing = { phase: "idle" };
    if (legend) { scare(state.legends, legend, state.totalMinutes); bus.emit("legend.fled", { legendId: legend.id }); }
    bus.emit("fishing.lost", { reason });
  }

  function stepFishing(dt: number): void {
    if (fishing.phase === "waiting") {
      fishing.secondsLeft -= dt;
      const next = fishing.nibbles[0];
      if (next !== undefined && fishing.secondsLeft <= next) { fishing.nibbles.shift(); bus.emit("fishing.nibble", {}); }
      if (fishing.secondsLeft > 0) return;
      const { region, legend } = fishing, fish: Hooked | null = legend ? { legend, speciesId: legend.id, weightKg: weigh(state.legends, legend, rng), strength: legend.strength, windowSeconds: legend.windowSeconds } : rollFish(catchable.filter((s) => s.region === region), { depthM: fishing.depthM, hour: date().hour, weather: state.weather, bait: bait() }, fishingDef, rng);
      if (fish === null) { fishing.secondsLeft = fishingDef.wait.maxSeconds; return; }
      spendBait();
      fishing = { phase: "bite", distanceM: fishing.distanceM, secondsLeft: fish.windowSeconds + HOOK_GRACE_SECONDS, fish };
      bus.emit("fishing.bite", { windowSeconds: fish.windowSeconds });
    } else if (fishing.phase === "bite") {
      fishing.secondsLeft -= dt;
      if (fishing.secondsLeft <= 0) lose("too_late");
    } else if (fishing.phase === "reeling") {
      const { fish } = fishing;
      const { state: fight, outcome } = stepFight(fishing.fight, fishing.pulling, fish.strength, rod(), fishing.castM, dt, rng, fish.legend?.grit);
      fishing.fight = fight;
      if (outcome === "line_snapped" || outcome === "escaped") lose(outcome);
      if (outcome !== "landed") return;
      if (fish.legend) {
        const isFirst = recordLegend(state.legends, fish.legend, fish.weightKg, state.totalMinutes);
        fishing = { phase: "landed", fish };
        bus.emit("legend.caught", { legendId: fish.legend.id, weightKg: fish.weightKg, isFirst });
        return;
      }
      const previous = state.log[fish.speciesId];
      const isRecordCatch = previous !== undefined && fish.weightKg > previous.bestKg;
      state.log[fish.speciesId] = { count: (previous?.count ?? 0) + 1, bestKg: Math.max(previous?.bestKg ?? 0, fish.weightKg) };
      fishing = { phase: "landed", fish };
      bus.emit("fishing.caught", { speciesId: fish.speciesId, weightKg: fish.weightKg, isRecord: isRecordCatch, isNew: previous === undefined });
    }
  }

  /** El pez legendario que va por este lance, si el cliente dice que cayó a su lado y trae lo que le gusta. */
  function courted(legendId: string | null, region: RegionId, depthM: number): LegendDef | null {
    const def = legendId === null ? undefined : legendOf(legendId);
    if (def === undefined || def.region !== region || !isHere(state.legends, def, state.totalMinutes, state.weather)) return null;
    const why = bait()?.id !== def.bait ? "bait" as const : depthM < def.minDepthM ? "depth" as const : null;
    if (why) { bus.emit("legend.ignored", { legendId: def.id, why }); return null; }
    bus.emit("legend.lured", { legendId: def.id });
    return def;
  }

  function spendBait(): void {
    if (state.bag.activeBait === null) return;
    const left = (state.bag.baits[state.bag.activeBait] ?? 0) - 1;
    if (left > 0) { state.bag.baits[state.bag.activeBait] = left; return; }
    state.bag.baits = Object.fromEntries(Object.entries(state.bag.baits).filter(([id]) => id !== state.bag.activeBait));
    state.bag.activeBait = null;
    prune(state.bag, owns);
  }

  const fishingView = (): FishingState => {
    switch (fishing.phase) {
      case "idle": return { phase: "idle" };
      case "waiting": return { phase: "waiting", distanceM: fishing.distanceM };
      case "bite": return { phase: "bite", distanceM: fishing.distanceM, secondsLeft: fishing.secondsLeft };
      case "reeling": return { phase: "reeling", tension: fishing.fight.tension, distanceM: fishing.fight.distanceM, running: fishing.fight.running, stamina: fishing.fight.stamina };
      case "landed": return { phase: "landed", speciesId: fishing.fish.speciesId, weightKg: fishing.fish.weightKg, fits: !fishing.fish.legend && usedKg() + fishing.fish.weightKg <= capacityKg(), legend: fishing.fish.legend !== undefined };
    }
  };

  const during = ([from, to]: readonly [number, number]): boolean => { const { hour } = date(); return hour >= from && hour < to; };
  const buyerHere = (): boolean => buyerOpen("granja");
  const cityOpen = (): boolean => during(city.hours);
  const buyerOpen = (id: string): boolean => { const def = buyerOf(id); return def !== undefined && during(def.hours); };

  /** Cobra una venta y aparta lo que se debe a la cooperativa. */
  function settleSale(cents: number, kg: number, source: string): void {
    state.ledger.soldKg += kg;
    changeMoney(cents, "sale", source, kg);
    const debt = Math.min(state.farm.creditCents, cents);
    if (debt === 0) return;
    state.farm.creditCents -= debt;
    changeMoney(-debt, "farm");
    bus.emit("farm.creditPaid", { cents: debt });
  }

  /** Lo pescado en el lago se cotiza como cajas de una pieza y de buena talla. */
  function goodsAt(from: string): readonly Crate[] {
    if (from === "farm") return state.farm.crates;
    if (from === "sierra") return state.sierra.crates;
    if (from !== "pack") return state.travel.owned[from]?.cargo.crates ?? [];
    return state.bag.catch.map((c) => ({ id: c.stackId, speciesId: c.speciesId, kg: c.weightKg, avgG: getSpecies(c.speciesId).farm?.harvestG ?? c.weightKg * 1000, freshness: c.freshness, sick: false }));
  }
  /** Qué cajas se venden y cuáles se quedan. */
  function splitGoods(from: string, shares: SaleShares): { sold: Crate[]; left: Crate[] } {
    const sold: Crate[] = [], left: Crate[] = [];
    for (const crate of goodsAt(from)) {
      const share = Math.min(1, Math.max(0, shares[goodsKey(crate)] ?? 0)), kg = crate.kg * (from === "pack" ? Math.floor(share) : share);
      if (kg > 0.001) sold.push({ ...crate, kg });
      if (crate.kg - kg > 0.001) left.push({ ...crate, kg: crate.kg - kg });
    }
    return { sold, left };
  }
  /** Cotiza sin tocar nada; `market.sell` aplica el mismo resultado. */
  function offerFor(buyerId: string, from: string, shares: SaleShares) {
    const buyer = buyerOf(buyerId), { sold, left } = splitGoods(from, shares), kg = sold.reduce((sum, c) => sum + c.kg, 0), none = { cents: 0, kg, left, markets: state.markets };
    if (buyer === undefined || buyerId === "capital" || (from === "farm" ? buyerId !== "granja" : from === "sierra" ? buyerId !== "fonda" : buyerId === "granja")) return { ...none, refused: "unknown_id" as const };
    if (!buyerOpen(buyerId)) return { ...none, refused: "closed" as const };
    if (sold.length === 0) return { ...none, refused: "nothing_to_do" as const };
    for (const crate of sold) { const why = refusal(buyer, crate); if (why) return { ...none, refused: why }; }
    const priced = { ...priceCrates(state.commerce, buyer, sold, state.markets, date().day), kg, left };
    // Con menos del mínimo se dice cuánto pagaría, pero no compra
    return { ...priced, refused: kg < buyer.minKg - 0.01 ? "too_little" as const : null };
  }

  function withVehicle(vehicleId: string, action: (v: VehicleState, def: NonNullable<ReturnType<typeof getVehicle>>) => Result<void, CommandError>): Result<void, CommandError> {
    const v = state.travel.owned[vehicleId], def = getVehicle(vehicleId);
    return v === undefined || def === undefined ? fail("unknown_id") : vehiclesOut()[vehicleId] !== undefined ? fail("vehicle_out") : action(v, def);
  }
  const roomKg = (v: VehicleState, capacity: number): number => capacity - cargoKg(v.cargo) + 1e-6;
  const isPlace = (at: { x: number; z: number; yaw: number }): boolean => [at.x, at.z, at.yaw].every(Number.isFinite);

  /** Descuenta alimento de la bodega y lo carga al costo del lote. */
  function useFeed(farm: FarmState, pond: PondState, kg: number): void {
    farm.storeKg = Math.max(0, farm.storeKg - kg);
    pond.costCents += Math.round((kg / sackKg) * farmDef.feed.villageSackPrice * 100);
  }

  function withPond(siteId: string, action: (pond: PondState, volumeM3: number, farm: FarmState) => Result<void, CommandError>): Result<void, CommandError> {
    const site = getSite(siteId), farm = site && farmIn(regionOf(site)), pond = farm?.ponds[siteId];
    if (site === undefined || farm === undefined || pond === undefined) return fail("unknown_id");
    return pond.readyAt > state.totalMinutes ? fail("wrong_state") : action(pond, volumeOf(pondOf(site)), farm);
  }
  const hasLiveTank = (region: RegionId): boolean => Object.entries(state.travel.owned).some(([id, v]) => getVehicle(id)?.liveWell && state.travel.driving !== id && vehiclesOut()[id] === undefined && isAt(v, region));

  /** Viaje a la capital sobre una copia: qué se vende, qué pedidos se entregan y cuánto cuesta. */
  function planCapital(vehicleId: string, shares: SaleShares) {
    const v = state.travel.owned[vehicleId], def = getVehicle(vehicleId), buyer = buyerOf("capital"), { capital } = city, km = 2 * capital.km;
    if (v === undefined || def?.kmPerLiter == null || buyer === undefined) return null;
    const load = Math.min(1, cargoKg(v.cargo) / def.cargoKg), fuelL = (km / 2 / def.kmPerLiter) * (2 + city.fuelLoaded * load), hours = capital.outMinutes / 60;
    const [there] = [structuredCloneJson({ owned: { [vehicleId]: v }, driving: null, place: null, visitedCity: true } satisfies TravelState)];
    ageCargo(there, hours);
    let crates: Crate[] = there.owned[vehicleId]?.cargo.crates ?? [];
    const arrival = crates.reduce((sum, c) => sum + c.freshness * c.kg, 0) / Math.max(0.01, crates.reduce((sum, c) => sum + c.kg, 0)), deals: { contract: CommerceState["contracts"][number]; cents: number }[] = [];
    for (const contract of state.commerce.contracts) {
      if (clientOf(contract.clientId)?.at !== "capital" || contract.dueDay - date().day > marketDef.contracts.earlyDays) continue;
      const picked = pickForContract(contract, crates);
      if (picked) { crates = picked.left; deals.push({ contract, cents: Math.round(contract.kg * contract.centsPerKg) }); }
    }
    const sold: Crate[] = [], left: Crate[] = [];
    let refused: CommandError | null = null;
    for (const c of crates) {
      const share = Math.min(1, Math.max(0, shares[goodsKey(c)] ?? 0));
      if (share > 0.001) { refused ??= refusal(buyer, c); sold.push({ ...c, kg: c.kg * share }); }
      if (share < 0.999) left.push({ ...c, kg: c.kg * (1 - share) });
    }
    const kg = sold.reduce((sum, c) => sum + c.kg, 0), priced = priceCrates(state.commerce, buyer, sold, state.markets, date().day);
    if (company().level < capital.minLevel) refused = "no_papers";
    refused ??= !during(capital.hours) ? "closed" : v.fuelL < fuelL ? "no_fuel" : kg === 0 && deals.length === 0 ? "nothing_to_do" : kg > 0 && kg < buyer.minKg ? "too_little" : null;
    return { v, def, km, fuelL, left, kg, cents: priced.cents, markets: priced.markets, deals, arrival, refused, tollCents: capital.toll * 100 };
  }

  /** Compra de un artículo. El equipo pesado de estanque va a donde diga `store`; lo demás se lleva puesto. */
  function buyItem(itemId: string, factor: number, store: (itemId: string) => void): Result<void, CommandError> {
    const item = itemById.get(itemId);
    if (item === undefined) return fail("unknown_id");
    if (item.kind === "rod" && item.tier <= bestRod().tier) return fail("already_owned");
    if (item.kind === "backpack" && item.tier <= (backpack()?.tier ?? 0)) return fail("already_owned");
    if (item.kind === "equipment" && item.role === "kit" && state.farm.equipment[item.id]) return fail("already_owned");
    if (fishing.phase !== "idle") return fail("wrong_state");
    const cost = Math.round(item.price * factor) * 100;
    if (state.moneyCents < cost) return fail("not_enough_money");
    changeMoney(-cost, "purchase");
    if (item.kind === "rod") addRod(state.bag, item.id);
    else if (item.kind === "backpack") state.bag.backpackId = item.id;
    else if (item.kind === "equipment" && item.role === "kit") { state.farm.equipment = { ...state.farm.equipment, [item.id]: 1 }; placeFree(state.bag, item.id); }
    else if (item.kind === "equipment") store(item.id);
    else {
      state.bag.baits = { ...state.bag.baits, [item.id]: (state.bag.baits[item.id] ?? 0) + item.uses };
      state.bag.activeBait ??= item.id;
    }
    inventoryChanged();
    return ok(undefined);
  }

  const dealView = (d: Deal): DealView => { const client = clientOf(d.clientId); return { id: d.id, clientId: d.clientId, client: client?.name ?? d.clientId, at: client?.at ?? "", speciesId: d.speciesId, kg: d.kg, every: d.every, deliveries: d.deliveries, minG: d.minG, minFresh: d.minFresh, centsPerKg: d.centsPerKg }; };
  function commerceView(): CommerceView {
    const { commerce, totalMinutes } = state, { day } = date(), { stall } = commerce;
    return {
      contracts: commerce.contracts.map((c) => ({ ...dealView(c), dueInDays: c.dueDay - day, done: c.done, missed: c.missed, open: c.dueDay - day <= marketDef.contracts.earlyDays })),
      offers: commerce.offers.length, coldKg: coldCapacityKg(commerce, totalMinutes, "valley"), company: companyView(commerce.company, milestones(), day, state.accounts),
      stall: stall && { ...stall, kg: stallKg(stall), capacityKg: marketDef.stall.capacityKg },
      upgrades: marketDef.upgrades.flatMap((u) => { const at = commerce.upgrades[u.id]; return at === undefined ? [] : [{ id: u.id, ready: at <= totalMinutes, progress: Math.min(1, 1 - (at - totalMinutes) / (u.buildHours * 60)), hoursLeft: Math.max(0, (at - totalMinutes) / 60) }]; }),
    };
  }
  function marketView(): MarketView {
    const { commerce } = state, { day } = date(), recent = rivalSpecies(state.rivalSales, day);
    return {
      news: newsOf(commerce, day), reputation: commerce.reputation, delivered: commerce.delivered,
      offers: commerce.offers.map((o) => ({ ...dealView(o), expiresInDays: o.expiresDay - day })),
      prices: species.map((s) => {
        const today = wholesaleToday(commerce, s.id, day), probe = { id: "", speciesId: s.id, kg: 1, avgG: s.farm?.harvestG ?? 1000, freshness: 1, sick: false };
        return {
          speciesId: s.id, today, level: today / s.price.wholesale, history: commerce.history[s.id] ?? [],
          buyers: Object.fromEntries(marketDef.buyers.map((b) => [b.id, priceCrates(commerce, b, [probe], state.markets, day).cents / 100])),
          stall: stallPrice(commerce, s.id, commerce.stall?.level ?? "fair", day), stallKg: stallDemand(commerce, s.id, "fair", day, recent.has(s.id)),
        };
      }),
    };
  }

  const handlers: { [K in keyof Commands]: (payload: Commands[K]) => Result<void, CommandError> } = {
    "time.setSpeed": ({ speed }) => {
      if (speed > 1 && (fishing.phase !== "idle" || state.travel.driving !== null)) return fail("wrong_state");
      state.speed = speed;
      return ok(undefined);
    },
    "player.dress": ({ look }) => {
      if (!isLook(look)) return fail("unknown_id");
      state.look = { ...look };
      return ok(undefined);
    },
    "time.sleep": () => {
      if (fishing.phase !== "idle" || state.travel.driving !== null) return fail("wrong_state");
      const minuteOfDay = state.totalMinutes % MINUTES_PER_DAY;
      const wake = WAKE_HOUR * 60;
      let left = minuteOfDay < wake ? wake - minuteOfDay : MINUTES_PER_DAY - minuteOfDay + wake;
      // Por horas, para que el clima y el mercado evolucionen igual que despierto.
      for (; left > 0; left -= 60) passMinutes(Math.min(60, left));
      return ok(undefined);
    },
    "fishing.cast": ({ distanceM, depthM, region = "valley", legendId = null }) => {
      if (fishing.phase !== "idle") return fail("wrong_state");
      if (state.travel.driving !== null) return fail("wrong_state");
      if (state.farm.hands !== null) return fail("hands_full");
      if (heldItem(state.bag) !== state.bag.rodId) return fail("no_rod");
      if (!(depthM > 0.2) || !(distanceM > 0) || distanceM > rod().castM + 1) return fail("not_available_here");
      if (state.speed > 1) state.speed = 1;
      const { minSeconds, maxSeconds } = fishingDef.wait, legend = courted(legendId, region, depthM);
      const secondsLeft = legend ? rng.range(...LEGEND_WAIT_SECONDS) : rng.range(minSeconds, maxSeconds) * (bait() === null ? 1 : 0.7);
      const nibbles = Array.from({ length: Math.floor(rng.range(0, 3)) }, () => rng.range(1.2, secondsLeft - 1)).sort((a, b) => b - a);
      fishing = { phase: "waiting", region, distanceM, depthM, secondsLeft, nibbles, legend };
      return ok(undefined);
    },
    "fishing.hook": () => {
      if (fishing.phase === "waiting") { lose("too_early"); return ok(undefined); }
      if (fishing.phase !== "bite") return fail("wrong_state");
      const { fish, distanceM } = fishing;
      fishing = { phase: "reeling", castM: distanceM, fight: startFight(distanceM), pulling: false, fish };
      bus.emit("fishing.hooked", { strength: fish.strength, legendId: fish.legend?.id ?? null });
      return ok(undefined);
    },
    "fishing.reel": ({ pulling }) => {
      if (fishing.phase !== "reeling") return fail("wrong_state");
      fishing.pulling = pulling;
      return ok(undefined);
    },
    "fishing.resolve": ({ keep }) => {
      if (fishing.phase !== "landed") return fail("wrong_state");
      const { fish } = fishing;
      if (keep) {
        if (fish.legend) return fail("not_available_here");
        if (usedKg() + fish.weightKg > capacityKg()) return fail("not_enough_space");
        state.bag.catch.push({ stackId: `c${state.nextStackId++}`, speciesId: fish.speciesId, weightKg: fish.weightKg, freshness: 1 });
        inventoryChanged();
      }
      fishing = { phase: "idle" };
      return ok(undefined);
    },
    "fishing.cancel": () => {
      if (fishing.phase === "landed") return fail("wrong_state");
      // Cortar la línea a media pelea también lo espanta
      const legend = fishing.phase === "bite" || fishing.phase === "reeling" ? fishing.fish.legend : null;
      if (legend) { scare(state.legends, legend, state.totalMinutes); bus.emit("legend.fled", { legendId: legend.id }); }
      fishing = { phase: "idle" };
      return ok(undefined);
    },
    "inventory.discard": ({ stackId }) => {
      const index = state.bag.catch.findIndex((c) => c.stackId === stackId);
      if (index < 0) return fail("unknown_id");
      state.bag.catch.splice(index, 1);
      inventoryChanged();
      return ok(undefined);
    },
    "inventory.hold": ({ slot }) => {
      if (slot !== null && !isSlot(slot)) return fail("unknown_id");
      if (fishing.phase !== "idle") return fail("wrong_state");
      if (state.farm.hands !== null) return fail("hands_full");
      // La carnada va al anzuelo, no a la mano
      if (slot !== null && !holdable(state.bag.bar[slot] ?? null)) return fail("nothing_to_do");
      hold(state.bag, slot);
      return ok(undefined);
    },
    "inventory.arrange": ({ slot, itemId }) => {
      if (!isSlot(slot) || (itemId !== null && !owns(itemId))) return fail("unknown_id");
      if (fishing.phase !== "idle") return fail("wrong_state");
      place(state.bag, slot, itemId);
      if (!holdable(heldItem(state.bag))) hold(state.bag, null);
      return ok(undefined);
    },
    "inventory.useBait": ({ itemId }) => {
      if (itemId !== null && !(state.bag.baits[itemId] ?? 0)) return fail("unknown_id");
      state.bag.activeBait = itemId;
      return ok(undefined);
    },
    "shop.sellCatch": ({ stackIds }) => {
      if (!standOpen()) return fail("closed");
      const wanted = new Set(stackIds);
      const stacks = state.bag.catch.filter((c) => wanted.has(c.stackId));
      if (stacks.length === 0 || stacks.length !== wanted.size) return fail("unknown_id");
      const { cents, markets } = priceCatch(stacks);
      state.markets = markets;
      state.bag.catch = state.bag.catch.filter((c) => !wanted.has(c.stackId));
      const kg = stacks.reduce((sum, c) => sum + c.weightKg, 0);
      state.ledger.soldKg += kg;
      changeMoney(cents, "sale", "pueblo", kg);
      inventoryChanged();
      return ok(undefined);
    },
    "shop.buy": ({ itemId }) => (standOpen() ? buyItem(itemId, 1, (id) => { state.farm.equipment = { ...state.farm.equipment, [id]: (state.farm.equipment[id] ?? 0) + 1 }; }) : fail("closed")),
    "shop.buyFeed": ({ deliver, credit }) => {
      const { farm } = state, { feed } = farmDef, cost = (feed.villageSackPrice + (deliver ? feed.deliveryFee : 0)) * 100;
      if (!standOpen()) return fail("closed");
      if (deliver ? sackKg > feedRoomIn(farm) : farm.hands !== null) return fail(deliver ? "not_enough_space" : "hands_full");
      if (credit) {
        if (farm.creditCents + cost > feed.creditSacks * (feed.villageSackPrice + feed.deliveryFee) * 100) return fail("no_credit");
        farm.creditCents += cost;
      } else {
        if (state.moneyCents < cost) return fail("not_enough_money");
        changeMoney(-cost, "purchase");
      }
      if (deliver) farm.storeKg += sackKg;
      else farm.hands = { kind: "feed", kg: sackKg };
      return ok(undefined);
    },
    "shop.buyFry": ({ speciesId, count }) => {
      const s = speciesIn("valley").find((f) => f.id === speciesId);
      if (!standOpen()) return fail("closed");
      if (s === undefined || !Number.isInteger(count) || count < 1) return fail("unknown_id");
      if (state.farm.hands !== null) return fail("hands_full");
      const cost = Math.round(count * s.farm.fryPrice * 100);
      if (state.moneyCents < cost) return fail("not_enough_money");
      changeMoney(-cost, "purchase");
      state.farm.hands = { kind: "fry", speciesId, count, packed: count, ageHours: 0 };
      return ok(undefined);
    },
    "farm.build": ({ siteId }) => {
      const site = getSite(siteId);
      if (site === undefined) return fail("unknown_id");
      const region = regionOf(site), farm = farmIn(region);
      if (farm.ponds[siteId]) return fail("already_owned");
      if ((region === "highlands" && !company().highlands) || company().level < (site.minLevel ?? 0)) return fail("no_papers");
      const cost = pondOf(site).price * 100;
      if (state.moneyCents < cost) return fail("not_enough_money");
      changeMoney(-cost, "farm");
      farm.ponds[siteId] = newPond(state.totalMinutes, site.buildHours, seasonTemp(region));
      return ok(undefined);
    },
    "farm.deposit": ({ region = "valley" }) => {
      const farm = farmIn(region), { hands } = state.farm;
      if (hands?.kind !== "feed") return fail("hands_empty");
      if (hands.kg > feedRoomIn(farm)) return fail("not_enough_space");
      farm.storeKg += hands.kg;
      state.farm.hands = null;
      return ok(undefined);
    },
    "farm.dropHands": () => {
      if (state.farm.hands === null) return fail("hands_empty");
      state.farm.hands = null;
      return ok(undefined);
    },
    "farm.stock": ({ siteId }) => withPond(siteId, (pond) => {
      const { hands } = state.farm, site = getSite(siteId), s = farmableSpecies.find((f) => hands?.kind === "fry" && f.id === hands.speciesId);
      if (hands?.kind !== "fry" || site === undefined || s === undefined) return fail("hands_empty");
      if (pond.speciesId !== null) return fail("wrong_state");
      if (s.region !== regionOf(site)) return fail("not_available_here");
      if (hands.count > maxCount(pondOf(site), s)) return fail("not_enough_space");
      stock(pond, hands, state.totalMinutes);
      state.farm.hands = null;
      return ok(undefined);
    }),
    "farm.feed": ({ siteId, kg }) => withPond(siteId, (pond, _volume, farm) => {
      if (pond.speciesId === null || !(kg > 0)) return fail("nothing_to_do");
      if (kg > farm.storeKg + 1e-6) return fail("not_enough_space");
      useFeed(farm, pond, kg);
      pond.feedKg += kg;
      return ok(undefined);
    }),
    "farm.exchangeWater": ({ siteId }) => withPond(siteId, (pond, volume, farm) => {
      // Al canal le entra agua nueva todo el tiempo: ahí se mueve la compuerta
      if (farm.region === "highlands") return fail("not_available_here");
      const { share, pricePerM3, cooldownHours } = farmDef.exchange, cost = Math.round(volume * pricePerM3 * 100);
      if (state.totalMinutes - pond.exchangedAt < cooldownHours * 60) return fail("too_soon");
      if (state.moneyCents < cost) return fail("not_enough_money");
      changeMoney(-cost, "farm");
      pond.exchangedAt = state.totalMinutes;
      pond.pollution *= 1 - share;
      pond.feedKg *= 1 - share;
      pond.tempC += (seasonTemp() - pond.tempC) * share;
      return ok(undefined);
    }),
    "farm.treat": ({ siteId }) => withPond(siteId, (pond, volume) => {
      const cost = Math.round(volume * farmDef.treatment.pricePerM3 * 100);
      if (pond.sick === 0) return fail("nothing_to_do");
      if (state.totalMinutes < pond.treatedUntil) return fail("too_soon");
      if (state.moneyCents < cost) return fail("not_enough_money");
      changeMoney(-cost, "farm");
      pond.costCents += cost;
      pond.treatedUntil = state.totalMinutes + farmDef.treatment.hours * 60;
      return ok(undefined);
    }),
    "farm.removeDead": ({ siteId }) => withPond(siteId, (pond) => {
      if (pond.deadCount === 0) return fail("nothing_to_do");
      pond.deadCount = pond.deadKg = 0;
      return ok(undefined);
    }),
    "farm.install": ({ siteId, itemId }) => withPond(siteId, (pond, _volume, { equipment }) => {
      const item = itemById.get(itemId);
      if (item?.kind !== "equipment" || item.role === "kit" || !equipment[itemId]) return fail("unknown_id");
      if (item.role === "aerator" ? pond.aerator : pond.feeder !== null) return fail("already_owned");
      if (item.role === "aerator") pond.aerator = true;
      else pond.feeder = { kg: 0, hours: [7, 13, 19], ration: 1 };
      equipment[itemId] = (equipment[itemId] ?? 1) - 1;
      return ok(undefined);
    }),
    "farm.fillFeeder": ({ siteId }) => withPond(siteId, (pond, _volume, farm) => {
      if (pond.feeder === null) return fail("unknown_id");
      const kg = Math.min(farmDef.feederKg - pond.feeder.kg, farm.storeKg);
      if (kg <= 0.01) return fail("nothing_to_do");
      useFeed(farm, pond, kg);
      pond.feeder.kg += kg;
      return ok(undefined);
    }),
    "farm.setFeeder": ({ siteId, hours, ration }) => withPond(siteId, (pond) => {
      const clean = [...new Set(hours)].filter((h) => Number.isInteger(h) && h >= 0 && h < 24).sort((a, b) => a - b);
      if (pond.feeder === null || clean.length !== hours.length || !(ration >= 0.25 && ration <= 1.5)) return fail("unknown_id");
      pond.feeder.hours = clean;
      pond.feeder.ration = ration;
      return ok(undefined);
    }),
    "farm.setGate": ({ siteId, gate }) => withPond(siteId, (pond, _volume, farm) => {
      if (farm.region !== "highlands" || !(gate >= 0 && gate <= 1)) return fail("unknown_id");
      pond.gate = gate;
      return ok(undefined);
    }),
    "plant.start": ({ region, speciesId, kg }) => {
      const farm = farmIn(region), process = plantIn(state.commerce, state.totalMinutes, region)?.process;
      if (process === undefined || !process.species.includes(speciesId)) return fail("unknown_id");
      if (farm.batch !== null) return fail("wrong_state");
      const fit = farm.crates.filter((c) => c.speciesId === speciesId && !c.form && !c.sick && c.freshness > 0.5), have = fit.reduce((sum, c) => sum + c.kg, 0), inKg = Math.min(kg, process.maxKg, have);
      if (!(inKg >= 1)) return fail("nothing_to_do");
      const cost = Math.round(inKg * process.costPerKg * 100);
      if (state.moneyCents < cost) return fail("not_enough_money");
      changeMoney(-cost, "farm");
      const used: Crate[] = [], { left } = moveCrates(fit, used, inKg, newCrateId);
      farm.crates = [...farm.crates.filter((c) => !fit.includes(c)), ...left];
      farm.batch = { speciesId, form: process.form, inKg, outKg: inKg * marketDef.forms[process.form].yield, avgG: used.reduce((sum, c) => sum + c.avgG * c.kg, 0) / inKg, startedAt: state.totalMinutes, doneAt: state.totalMinutes + (process.hours + inKg * process.hoursPerKg) * 60 };
      return ok(undefined);
    },
    "farm.harvest": ({ siteId, share, live }) => withPond(siteId, (pond, _volume, farm) => {
      if (!(share > 0)) return fail("nothing_to_do");
      if (live && !hasLiveTank(farm.region)) return fail("no_vehicle");
      if (live && pond.sick > 0) return fail("sick");
      const result = harvest(farm, pond, share, live ? "live" : undefined);
      if (result === null) return fail("nothing_to_do");
      bus.emit("farm.harvested", { siteId, live: live ?? false, ...result });
      return ok(undefined);
    }),
    "vehicle.buy": ({ vehicleId, at }) => {
      const def = getVehicle(vehicleId);
      if (def === undefined || !city.forSale.includes(vehicleId) || !isPlace(at)) return fail("unknown_id");
      if (!cityOpen()) return fail("closed");
      if (state.travel.owned[vehicleId]) return fail("already_owned");
      if (state.moneyCents < def.price * 100) return fail("not_enough_money");
      changeMoney(-def.price * 100, "vehicle");
      state.travel.owned[vehicleId] = newVehicle(def, at);
      bus.emit("vehicle.bought", { vehicleId });
      return ok(undefined);
    },
    "vehicle.board": ({ vehicleId }) => withVehicle(vehicleId, () => {
      if (state.travel.driving !== null || fishing.phase !== "idle") return fail("wrong_state");
      if (state.farm.hands !== null) return fail("hands_full");
      state.travel.driving = vehicleId;
      if (state.speed > 1) state.speed = 1;
      return ok(undefined);
    }),
    "vehicle.leave": ({ at }) => {
      const { driving, owned } = state.travel, v = driving === null ? undefined : owned[driving];
      if (v === undefined || !isPlace(at)) return fail("wrong_state");
      v.at = { ...at };
      state.travel.driving = null;
      return ok(undefined);
    },
    "vehicle.drive": ({ km, offroad }) => {
      const { driving } = state.travel;
      if (driving === null) return fail("wrong_state");
      return withVehicle(driving, (v, def) => {
        if (!(km >= 0 && km <= 5)) return fail("unknown_id");
        if (def.kmPerLiter !== null && v.fuelL <= 0) return fail("no_fuel");
        const before = v.condition, { ranDry, stallOdds } = driveKm(def, v, km, offroad);
        if (ranDry) bus.emit("vehicle.empty", { vehicleId: driving });
        else if (stallOdds > 0 && rng.chance(stallOdds)) bus.emit("vehicle.stalled", { vehicleId: driving });
        if (before >= city.wear.weakBelow && v.condition < city.wear.weakBelow) bus.emit("vehicle.worn", { vehicleId: driving });
        return ok(undefined);
      });
    },
    "vehicle.bump": ({ speedKmh }) => {
      const { driving } = state.travel;
      if (driving === null) return fail("wrong_state");
      return withVehicle(driving, (v, def) => {
        if (def.lifeKm > 0 && speedKmh > 18) v.condition = Math.max(0, v.condition - Math.min(0.12, (speedKmh - 18) * 0.0025));
        return ok(undefined);
      });
    },
    "vehicle.refuel": ({ vehicleId, liters }) => withVehicle(vehicleId, (v, def) => {
      if (!during(city.fuelHours)) return fail("closed");
      const amount = Math.min(liters, def.tankL - v.fuelL), cost = Math.round(amount * economy.fuelPricePerLiter * 100);
      if (!(amount > 0.005)) return fail("nothing_to_do");
      if (state.moneyCents < cost) return fail("not_enough_money");
      changeMoney(-cost, "vehicle");
      v.fuelL = Math.min(def.tankL, v.fuelL + amount);
      return ok(undefined);
    }),
    "vehicle.service": ({ vehicleId }) => withVehicle(vehicleId, (v, def) => {
      const cost = serviceCents(def, v);
      if (!cityOpen()) return fail("closed");
      if (cost <= 0) return fail("nothing_to_do");
      if (state.moneyCents < cost) return fail("not_enough_money");
      changeMoney(-cost, "vehicle");
      v.condition = 1;
      return ok(undefined);
    }),
    "vehicle.tow": ({ vehicleId, to = "valley" }) => withVehicle(vehicleId, (v, def) => {
      if (state.travel.driving !== null && state.travel.driving !== vehicleId) return fail("wrong_state");
      if (fishing.phase !== "idle") return fail("wrong_state");
      if (to === "highlands" && !company().highlands) return fail("no_papers");
      const cost = Math.min(state.moneyCents, def.towPrice * 100);
      if (cost > 0) changeMoney(-cost, "vehicle");
      state.travel.driving = null;
      v.at = null;
      v.base = to;
      if (def.kmPerLiter !== null) v.fuelL = Math.max(v.fuelL, city.tow.reserveL * (28 / def.kmPerLiter));
      passMinutes(city.tow.minutes);
      return ok(undefined);
    }),
    "cargo.stow": ({ vehicleId }) => withVehicle(vehicleId, (v, def) => {
      const { hands } = state.farm;
      if (hands === null) return fail("hands_empty");
      if (def.liveWell) return fail("not_available_here");
      if ((hands.kind === "feed" ? hands.kg : city.fryBagKg) > roomKg(v, def.cargoKg) || (hands.kind === "fry" && v.cargo.fry !== null)) return fail("not_enough_space");
      if (hands.kind === "feed") v.cargo.sacks++;
      else v.cargo.fry = hands;
      state.farm.hands = null;
      return ok(undefined);
    }),
    "cargo.take": ({ vehicleId, what }) => withVehicle(vehicleId, ({ cargo }) => {
      if (state.farm.hands !== null) return fail("hands_full");
      if (what === "fry") {
        if (cargo.fry === null) return fail("nothing_to_do");
        state.farm.hands = cargo.fry;
        cargo.fry = null;
      } else {
        if (cargo.sacks < 1) return fail("nothing_to_do");
        cargo.sacks--;
        state.farm.hands = { kind: "feed", kg: sackKg };
      }
      return ok(undefined);
    }),
    "cargo.load": ({ vehicleId, what, amount, region = "valley" }) => withVehicle(vehicleId, (v, def) => {
      const farm = farmIn(region), room = roomKg(v, def.cargoKg);
      if (!(amount > 0)) return fail("nothing_to_do");
      if (def.liveWell && !what.startsWith("crates")) return fail("not_available_here");
      if (what === "feed") {
        const sacks = Math.min(Math.floor(amount), Math.floor(farm.storeKg / sackKg + 1e-6));
        if (sacks < 1) return fail("nothing_to_do");
        if (sacks * sackKg > room) return fail("not_enough_space");
        farm.storeKg = Math.max(0, farm.storeKg - sacks * sackKg);
        v.cargo.sacks += sacks;
      } else if (what.startsWith("crates")) {
        const wanted = farm.crates.filter((c) => (what === "crates" || what === `crates:${goodsKey(c)}`) && canCarry(def, c)), others = farm.crates.filter((c) => !wanted.includes(c));
        if (wanted.length === 0) return fail("nothing_to_do");
        const { left, movedKg } = moveCrates(wanted, v.cargo.crates, Math.min(amount, room), newCrateId);
        if (movedKg < 0.05) return fail("not_enough_space");
        farm.crates = [...others, ...left];
      } else {
        const have = farm.equipment[what] ?? 0;
        if (gearKg(what) <= city.handCarryKg || have < amount || !Number.isInteger(amount)) return fail("nothing_to_do");
        if (gearKg(what) * amount > room) return fail("not_enough_space");
        farm.equipment[what] = have - amount;
        v.cargo.gear[what] = (v.cargo.gear[what] ?? 0) + amount;
      }
      return ok(undefined);
    }),
    "cargo.unload": ({ vehicleId, what, amount, region = "valley" }) => withVehicle(vehicleId, ({ cargo }) => {
      const farm = farmIn(region);
      if (!(amount > 0)) return fail("nothing_to_do");
      if (what === "feed") {
        const fits = Math.floor(feedRoomIn(farm) / sackKg + 1e-6), sacks = Math.min(Math.floor(amount), cargo.sacks);
        if (sacks < 1) return fail("nothing_to_do");
        if (fits < 1) return fail("not_enough_space");
        farm.storeKg += Math.min(sacks, fits) * sackKg;
        cargo.sacks -= Math.min(sacks, fits);
      } else if (what.startsWith("crates")) {
        const wanted = cargo.crates.filter((c) => what === "crates" || what === `crates:${goodsKey(c)}`), others = cargo.crates.filter((c) => !wanted.includes(c));
        if (wanted.length === 0) return fail("nothing_to_do");
        cargo.crates = [...others, ...moveCrates(wanted, farm.crates, amount, newCrateId).left];
      } else {
        const have = cargo.gear[what] ?? 0;
        if (have < amount || !Number.isInteger(amount)) return fail("nothing_to_do");
        cargo.gear[what] = have - amount;
        farm.equipment[what] = (farm.equipment[what] ?? 0) + amount;
      }
      return ok(undefined);
    }),
    "city.buyFeed": ({ sacks, vehicleId }) => {
      if (!cityOpen()) return fail("closed");
      if (!Number.isInteger(sacks) || sacks < 1) return fail("unknown_id");
      const cost = sacks * (sacks >= city.feed.bulkSacks ? city.feed.bulkPrice : economy.feed.sackPrice) * 100, v = vehicleId === null ? null : state.travel.owned[vehicleId], def = vehicleId === null ? undefined : getVehicle(vehicleId);
      if (v === undefined) return fail("unknown_id");
      if (vehicleId !== null && vehiclesOut()[vehicleId] !== undefined) return fail("vehicle_out");
      if (def?.liveWell) return fail("not_available_here");
      if (v === null && sacks > 1) return fail("no_vehicle");
      if (v === null && state.farm.hands !== null) return fail("hands_full");
      if (v !== null && sacks * sackKg > roomKg(v, def?.cargoKg ?? 0)) return fail("not_enough_space");
      if (state.moneyCents < cost) return fail("not_enough_money");
      changeMoney(-cost, "purchase");
      if (v === null) state.farm.hands = { kind: "feed", kg: sackKg };
      else v.cargo.sacks += sacks;
      return ok(undefined);
    },
    "city.buyFry": ({ speciesId, count, vehicleId }) => {
      const s = farmableSpecies.find((f) => f.id === speciesId), v = vehicleId === null ? null : state.travel.owned[vehicleId], def = vehicleId === null ? undefined : getVehicle(vehicleId);
      if (!cityOpen()) return fail("closed");
      if (s === undefined || v === undefined || !Number.isInteger(count) || count < 1) return fail("unknown_id");
      if (vehicleId !== null && vehiclesOut()[vehicleId] !== undefined) return fail("vehicle_out");
      if (v === null ? state.farm.hands !== null : v.cargo.fry !== null) return fail(v === null ? "hands_full" : "not_enough_space");
      if (v !== null && city.fryBagKg > roomKg(v, def?.cargoKg ?? 0)) return fail("not_enough_space");
      const cost = Math.round(count * s.farm.fryPrice * city.fryFactor * 100);
      if (state.moneyCents < cost) return fail("not_enough_money");
      changeMoney(-cost, "purchase");
      const bag = { kind: "fry" as const, speciesId, count, packed: count, ageHours: 0 };
      if (v === null) state.farm.hands = bag;
      else v.cargo.fry = bag;
      return ok(undefined);
    },
    "city.buy": ({ itemId, vehicleId }) => {
      if (!cityOpen()) return fail("closed");
      const kg = gearKg(itemId);
      if (kg <= city.handCarryKg) return buyItem(itemId, city.gearFactor, () => undefined);
      if (vehicleId === null) return fail("no_vehicle");
      return withVehicle(vehicleId, (v, def) => (def.liveWell ? fail("not_available_here") : kg > roomKg(v, def.cargoKg) ? fail("not_enough_space") : buyItem(itemId, city.gearFactor, () => { v.cargo.gear[itemId] = (v.cargo.gear[itemId] ?? 0) + 1; })));
    },
    "city.order": ({ upgradeId }) => {
      const def = upgradeOf(upgradeId);
      if (def === undefined) return fail("unknown_id");
      if (!cityOpen()) return fail("closed");
      if (state.commerce.upgrades[upgradeId] !== undefined) return fail("already_owned");
      if (company().level < (def.minLevel ?? 0) || (def.region === "highlands" && !company().highlands)) return fail("no_papers");
      if (state.moneyCents < def.price * 100) return fail("not_enough_money");
      changeMoney(-def.price * 100, "farm");
      state.commerce.upgrades[upgradeId] = state.totalMinutes + def.buildHours * 60;
      return ok(undefined);
    },
    "market.sell": ({ buyerId, from, shares }) => {
      if (fishing.phase !== "idle") return fail("wrong_state");
      if (vehiclesOut()[from] !== undefined) return fail("vehicle_out");
      const offer = offerFor(buyerId, from, shares);
      if (offer.refused !== null) return fail(offer.refused);
      state.markets = offer.markets;
      if (from === "farm") state.farm.crates = offer.left;
      else if (from === "sierra") state.sierra.crates = offer.left;
      else if (from === "pack") { const kept = new Set(offer.left.map((c) => c.id)); state.bag.catch = state.bag.catch.filter((c) => kept.has(c.stackId)); inventoryChanged(); }
      else { const v = state.travel.owned[from]; if (v) v.cargo.crates = offer.left; }
      settleSale(offer.cents, offer.kg, buyerId);
      return ok(undefined);
    },
    "contract.sign": ({ offerId }) => {
      const { commerce } = state, offer = commerce.offers.find((o) => o.id === offerId);
      if (offer === undefined) return fail("unknown_id");
      if (commerce.contracts.length >= levelOf(company().level).contracts) return fail("too_many");
      signOffer(commerce, offer, date().day);
      return ok(undefined);
    },
    "contract.deliver": ({ contractId, vehicleId }) => withVehicle(vehicleId, (v) => {
      const { commerce } = state, contract = commerce.contracts.find((c) => c.id === contractId), client = contract && clientOf(contract.clientId);
      if (contract === undefined || client === undefined) return fail("unknown_id");
      if (client.at === "capital") return fail("not_available_here");
      if (!buyerOpen(client.at)) return fail("closed");
      if (contract.dueDay - date().day > marketDef.contracts.earlyDays) return fail("too_soon");
      const picked = pickForContract(contract, v.cargo.crates);
      if (picked === null) return fail("too_little");
      v.cargo.crates = picked.left;
      const cents = Math.round(contract.kg * contract.centsPerKg), finished = recordDelivery(commerce, contract);
      settleSale(cents, contract.kg, "pedidos");
      bus.emit("contract.delivered", { clientId: client.id, cents, finished });
      return ok(undefined);
    }),
    "stall.rent": () => {
      if (state.commerce.stall !== null) return fail("already_owned");
      if (!cityOpen()) return fail("closed");
      if (state.moneyCents < marketDef.stall.rentPerDay * 100) return fail("not_enough_money");
      state.commerce.stall = newStall();
      return ok(undefined);
    },
    "stall.quit": () => {
      const { stall } = state.commerce;
      if (stall === null) return fail("unknown_id");
      if (stall.crates.length > 0 || stall.todayCents > 0) return fail("wrong_state");
      state.commerce.stall = null;
      return ok(undefined);
    },
    "stall.stock": ({ vehicleId, speciesId, kg }) => withVehicle(vehicleId, (v) => {
      const { stall } = state.commerce, mine = v.cargo.crates.filter((c) => c.speciesId === speciesId && !c.sick && !c.form), room = marketDef.stall.capacityKg - (stall ? stallKg(stall) : 0);
      if (stall === null) return fail("unknown_id");
      if (mine.length === 0 || !(kg > 0)) return fail(v.cargo.crates.some((c) => c.speciesId === speciesId) ? "sick" : "nothing_to_do");
      if (room < 0.05) return fail("not_enough_space");
      const { left } = moveCrates(mine, stall.crates, Math.min(kg, room), newCrateId);
      v.cargo.crates = [...v.cargo.crates.filter((c) => !mine.includes(c)), ...left];
      return ok(undefined);
    }),
    "stall.takeBack": ({ vehicleId }) => withVehicle(vehicleId, (v, def) => {
      const { stall } = state.commerce;
      if (stall === null || stall.crates.length === 0) return fail("nothing_to_do");
      const { left, movedKg } = moveCrates(stall.crates, v.cargo.crates, roomKg(v, def.cargoKg), newCrateId);
      if (movedKg < 0.05) return fail("not_enough_space");
      stall.crates = left;
      return ok(undefined);
    }),
    "stall.setPrice": ({ level }) => {
      const { stall } = state.commerce;
      if (stall === null || !(level in marketDef.stall.levels)) return fail("unknown_id");
      stall.level = level;
      return ok(undefined);
    },
    "crew.hire": ({ candidateId }) => {
      const { crew } = state, candidate = crew.board.find((c) => c.id === candidateId);
      if (candidate === undefined) return fail("unknown_id");
      if (milestones().staff >= levelOf(company().level).staff) return fail("too_many");
      if (state.moneyCents < candidate.wage * 100) return fail("not_enough_money");
      hire(crew, candidate, date().day);
      return ok(undefined);
    },
    "crew.advertise": () => {
      const cost = crewDef.board.adPrice * 100;
      if (state.crew.advertised) return fail("already_owned");
      if (state.moneyCents < cost) return fail("not_enough_money");
      changeMoney(-cost, "wages");
      state.crew.advertised = true;
      return ok(undefined);
    },
    "crew.dismiss": ({ workerId }) => withWorker(workerId, (w) => {
      if (w.job?.task === "haul") return fail("wrong_state");
      const due = w.workedToday ? Math.min(state.moneyCents, Math.round(w.wage * crewDef.shifts[w.shift].pay) * 100) : 0;
      if (due > 0) changeMoney(-due, "wages");
      for (const crew of [state.crew, state.sierraCrew]) crew.workers = crew.workers.filter((o) => o !== w);
      return ok(undefined);
    }),
    "crew.assign": ({ workerId, region }) => withWorker(workerId, (w) => {
      const from = state.crew.workers.includes(w) ? state.crew : state.sierraCrew, to = region === "valley" ? state.crew : state.sierraCrew;
      if (region === "highlands" && !company().highlands) return fail("no_papers");
      if (from === to) return fail("nothing_to_do");
      if (w.job?.task === "haul") return fail("wrong_state");
      w.job = null;
      from.workers = from.workers.filter((o) => o !== w);
      to.workers.push(w);
      return ok(undefined);
    }),
    "crew.setShift": ({ workerId, shift }) => withWorker(workerId, (w) => {
      if (!(shift in crewDef.shifts)) return fail("unknown_id");
      w.shift = shift;
      return ok(undefined);
    }),
    "crew.setTasks": ({ workerId, tasks }) => withWorker(workerId, (w) => {
      const known = roleOf(w.role).tasks;
      if (new Set(tasks).size !== tasks.length || tasks.some((t) => !known.includes(t))) return fail("unknown_id");
      w.tasks = [...tasks];
      if (w.job && w.job.task !== "haul" && !tasks.includes(w.job.task)) w.job = null;
      return ok(undefined);
    }),
    "crew.setWage": ({ workerId, wage }) => withWorker(workerId, (w) => {
      const base = economy.workerDailyWage[w.role];
      if (!Number.isInteger(wage) || wage < base * crewDef.wage.least || wage > base * crewDef.wage.most) return fail("not_available_here");
      // Un aumento se agradece; un recorte se resiente
      w.mood = Math.min(1, Math.max(0.2, w.mood + ((wage - w.wage) / fairWage(w)) * 0.8));
      w.wage = wage;
      return ok(undefined);
    }),
    "crew.setResting": ({ workerId, resting }) => withWorker(workerId, (w) => {
      if (w.job?.task === "haul") return fail("wrong_state");
      w.resting = resting;
      if (resting) w.job = null;
      return ok(undefined);
    }),
    "crew.guide": ({ workerId }) => withWorker(workerId, (w) => {
      if (w.job?.task === "haul" || w.resting) return fail("not_available_here");
      const until = state.totalMinutes + crewDef.guide.playerHours * 60;
      if (w.guidedUntil > until - 6 * 60) return fail("too_soon");
      w.guidedUntil = until;
      return ok(undefined);
    }),
    "crew.setOrders": ({ region = "valley", ...change }) => {
      const crew = region === "valley" ? state.crew : state.sierraCrew, next = { ...crew.orders, ...change };
      if (!["best", "granja", "hold"].includes(next.sellTo) || !Number.isInteger(next.feedSacks) || next.feedSacks < 0 || next.feedSacks > 60 || !Number.isInteger(next.reserveCents) || next.reserveCents < 0 || typeof next.process !== "boolean") return fail("unknown_id");
      if (Object.entries(next.restock).some(([siteId, plan]) => getSite(siteId) === undefined || (plan !== "same" && plan !== "none" && !speciesIn(region).some((s) => s.id === plan)))) return fail("unknown_id");
      crew.orders = { ...next, restock: { ...next.restock } };
      return ok(undefined);
    },
    "company.upgrade": () => {
      const next = companyDef.levels[company().level + 1];
      if (next === undefined) return fail("already_owned");
      if (!cityOpen()) return fail("closed");
      if (missing(next, milestones())) return fail("no_papers");
      if (state.moneyCents < next.price * 100) return fail("not_enough_money");
      changeMoney(-next.price * 100, "company");
      company().level++;
      bus.emit("company.level", { level: company().level });
      return ok(undefined);
    },
    "company.borrow": ({ amount }) => {
      if (!cityOpen()) return fail("closed");
      if (company().loan !== null) return fail("already_owned");
      if (!companyDef.loan.amounts.includes(amount) || amount > levelOf(company().level).loan) return fail("no_papers");
      if (company().lateEver >= companyDef.loan.badAfter) return fail("no_credit");
      company().loan = newLoan(amount * 100);
      // No es una venta: entra al dinero sin contar como ingreso
      state.moneyCents += amount * 100;
      bus.emit("money.changed", { deltaCents: amount * 100, balanceCents: state.moneyCents, reason: "loan" });
      return ok(undefined);
    },
    "company.repay": ({ amountCents }) => {
      const { loan } = company(), cents = Math.min(amountCents, loan?.owedCents ?? 0);
      if (!cityOpen()) return fail("closed");
      if (loan === null || !(cents > 0)) return fail("nothing_to_do");
      if (state.moneyCents < cents) return fail("not_enough_money");
      changeMoney(-Math.round(cents), "loan");
      loan.owedCents -= Math.round(cents);
      if (loan.owedCents <= 0) { company().loan = null; bus.emit("company.loanPaid", {}); }
      return ok(undefined);
    },
    "company.seal": () => {
      const { seal } = companyDef;
      if (!cityOpen()) return fail("closed");
      if (company().level < seal.minLevel) return fail("no_papers");
      if (company().seal !== null) return fail("already_owned");
      if (state.moneyCents < seal.price * 100) return fail("not_enough_money");
      changeMoney(-seal.price * 100, "company");
      company().seal = { nextAudit: nextAudit(date().day, rng), strikes: 0, last: null };
      return ok(undefined);
    },
    "company.openHighlands": () => {
      if (company().highlands) return fail("already_owned");
      if (company().level < 2) return fail("no_papers");
      if (state.moneyCents < economy.regionLicense * 100) return fail("not_enough_money");
      changeMoney(-economy.regionLicense * 100, "company");
      company().highlands = true;
      return ok(undefined);
    },
    "travel.capital": ({ vehicleId, shares }) => withVehicle(vehicleId, (v, def) => {
      if (!def.longHaul) return fail("no_vehicle");
      if (fishing.phase !== "idle") return fail("wrong_state");
      const plan = planCapital(vehicleId, shares);
      if (plan === null) return fail("unknown_id");
      if (plan.refused !== null) return fail(plan.refused);
      if (state.moneyCents < plan.tollCents) return fail("not_enough_money");
      changeMoney(-plan.tollCents, "vehicle");
      driveKm(def, v, city.capital.km, false);
      state.markets = plan.markets;
      v.cargo.crates = plan.left;
      if (plan.kg > 0) settleSale(plan.cents, plan.kg, "capital");
      for (const { contract, cents } of plan.deals) {
        const finished = recordDelivery(state.commerce, contract);
        settleSale(cents, contract.kg, "pedidos");
        bus.emit("contract.delivered", { clientId: contract.clientId, cents, finished });
      }
      driveKm(def, v, city.capital.km, false);
      passMinutes(city.capital.outMinutes + city.capital.backMinutes + 30);
      return ok(undefined);
    }),
    "legend.talk": ({ teller }) => {
      const { legends: tales } = state, catches = Object.values(state.log).reduce((sum, c) => sum + c.count, 0);
      for (const def of legendDefs) {
        if (def.teller !== teller) continue;
        const caught = tales.caught[def.id] !== undefined;
        if (!tales.heard.includes(def.id) && (caught || catches >= def.afterCatches)) { tales.heard.push(def.id); bus.emit("legend.heard", { legendId: def.id }); }
        if (!caught || tales.paid.includes(def.id)) continue;
        tales.paid.push(def.id);
        changeMoney(def.prize * 100, "prize", "leyendas");
        bus.emit("legend.paid", { legendId: def.id, cents: def.prize * 100 });
      }
      return ok(undefined);
    },
    "travel.bus": ({ to }) => {
      if (state.travel.driving !== null || fishing.phase !== "idle") return fail("wrong_state");
      if (!during(city.bus.hours)) return fail("closed");
      if (state.moneyCents < city.bus.price * 100) return fail("not_enough_money");
      changeMoney(-city.bus.price * 100, "vehicle");
      passMinutes(city.bus.minutes);
      if (to === "city") state.travel.visitedCity = true;
      return ok(undefined);
    },
    "world.place": ({ at, inCity }) => {
      if (!isPlace(at)) return fail("unknown_id");
      state.travel.place = { ...at };
      if (inCity) state.travel.visitedCity = true;
      return ok(undefined);
    },
  };

  return {
    advance(realSeconds) {
      leftover += Math.min(MAX_ADVANCE_SECONDS, Math.max(0, realSeconds));
      while (leftover >= STEP_SECONDS) {
        leftover -= STEP_SECONDS;
        if (state.speed > 0) {
          passMinutes((STEP_SECONDS * state.speed * 60) / economy.calendar.realSecondsPerGameHour);
          stepFishing(STEP_SECONDS);
        }
      }
      bus.flush();
    },
    dispatch(type, payload) {
      const result = handlers[type](payload);
      bus.flush();
      return result;
    },
    quoteCatch(stackIds) {
      const wanted = new Set(stackIds);
      return priceCatch(state.bag.catch.filter((c) => wanted.has(c.stackId))).cents;
    },
    quoteSale(buyerId, from, shares): SaleQuote { const { cents, kg, refused } = offerFor(buyerId, from, shares); return { cents, kg, refused }; },
    quoteCapital(vehicleId, shares): CapitalQuote {
      const plan = planCapital(vehicleId, shares);
      if (plan === null) return { cents: 0, kg: 0, costCents: 0, fuelL: 0, dealsCents: 0, refused: "unknown_id", arrival: 0 };
      const { cents, kg, fuelL, refused, arrival, tollCents, deals } = plan;
      return { cents, kg, fuelL, refused, arrival, costCents: tollCents + Math.round(fuelL * economy.fuelPricePerLiter * 100), dealsCents: deals.reduce((sum, d) => sum + d.cents, 0) };
    },
    market: marketView,
    snapshot() {
      const now = date();
      return {
        totalMinutes: state.totalMinutes, date: now, speed: state.speed, weather: state.weather,
        airTempC: airTemperature(economy.climateC.valley[now.season], now.hour + now.minute / 60, state.weather),
        moneyCents: state.moneyCents, look: state.look, standOpen: standOpen(),
        inventory: { usedKg: usedKg(), capacityKg: capacityKg(), catch: state.bag.catch },
        gear: { rodId: state.bag.rodId, rods: state.bag.rods, bestRodId: bestRod().id, bar: state.bag.bar, held: state.bag.held, inHand: state.farm.hands === null ? heldItem(state.bag) : null, backpackId: state.bag.backpackId, baits: state.bag.baits, activeBait: state.bag.activeBait },
        fishing: fishingView(), farm: farmView(state.farm, state.totalMinutes, feedCapacityKg(state.commerce, state.totalMinutes, "valley"), hasLiveTank("valley")), crew: crewView(state.crew, "valley", now.day, state.totalMinutes),
        sierra: { farm: farmView(state.sierra, state.totalMinutes, feedCapacityKg(state.commerce, state.totalMinutes, "highlands"), hasLiveTank("highlands")), crew: crewView(state.sierraCrew, "highlands", now.day, state.totalMinutes), coldKg: coldCapacityKg(state.commerce, state.totalMinutes, "highlands"), airTempC: airTemperature(economy.climateC.highlands[now.season], now.hour + now.minute / 60, state.weather) },
        travel: travelView(state.travel, vehiclesOut(), cityOpen(), during(city.fuelHours)), buyerHere: buyerHere(), commerce: commerceView(), log: state.log, legends: legendsView(state.legends, state.totalMinutes, state.weather),
        ledger: { ...state.ledger, days: state.accounts, today: state.ledger.today.day === now.day ? state.ledger.today : { day: now.day, earnedCents: 0, spentCents: 0 } },
      };
    },
    on: (type, handler) => bus.on(type, handler),
    save: () => ({ version: SAVE_VERSION, state: structuredCloneJson({ ...state, rng: rng.state }) }),
  };
}
