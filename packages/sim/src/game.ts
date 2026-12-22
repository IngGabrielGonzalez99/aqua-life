import { economy, farm as farmDef, fishing as fishingDef, items, species } from "@aqua/content";
import type { BackpackDef, BaitDef, RodDef, SpeciesDef } from "@aqua/content";
import { farmableSpecies, FARM_STEP_MINUTES, farmView, getSite, harvest, maxCount, newFarm, newPond, pondOf, sackKg, stepFarm, stock, upkeepCents, volumeOf } from "./aquaculture/farm.ts";
import type { FarmState, PondState } from "./aquaculture/farm.ts";
import { MARKET_SHARE } from "./aquaculture/growth.ts";
import { MINUTES_PER_DAY, toCalendar } from "./core/clock.ts";
import { createEventBus } from "./core/events.ts";
import { fail, ok } from "./core/result.ts";
import type { Result } from "./core/result.ts";
import { createRng } from "./core/rng.ts";
import { quoteSale, stepMarket } from "./economy/market.ts";
import type { MarketSlot } from "./economy/market.ts";
import { rollFish } from "./fishing/bite.ts";
import type { HookedFish } from "./fishing/bite.ts";
import { startFight, stepFight } from "./fishing/fight.ts";
import type { FightState } from "./fishing/fight.ts";
import { airTemperature, rollWeather, WEATHER_BLOCK_HOURS } from "./world/weather.ts";
import type {
  CatchRecord, CatchStack, CommandError, Commands, FishingState, GameEvents, LostReason, MoneyReason, SaveFile, Simulation, TimeSpeed, Weather,
} from "./contracts/simulation.ts";

export const SAVE_VERSION = 2;
const STEP_SECONDS = 1 / 30;
/** Tope por llamada: si la pestaña estuvo dormida, el juego se pausa en vez de saltar horas. */
const MAX_ADVANCE_SECONDS = 0.5;
const START_MINUTE = 6.5 * 60;
const WAKE_HOUR = 6;
const HOOK_GRACE_SECONDS = 0.12;

type ActiveFishing =
  | { phase: "idle" }
  | { phase: "waiting"; distanceM: number; depthM: number; secondsLeft: number; nibbles: number[] }
  | { phase: "bite"; distanceM: number; secondsLeft: number; fish: HookedFish }
  | { phase: "reeling"; castM: number; fight: FightState; pulling: boolean; fish: HookedFish }
  | { phase: "landed"; fish: HookedFish };

/** Todo lo que define una partida. Es JSON puro: guardar es copiarlo. */
interface GameState {
  rng: number;
  totalMinutes: number;
  speed: TimeSpeed;
  weather: Weather;
  moneyCents: number;
  catch: CatchStack[];
  nextStackId: number;
  rodId: string;
  backpackId: string | null;
  baits: Record<string, number>;
  activeBait: string | null;
  log: Record<string, CatchRecord>;
  markets: Record<string, MarketSlot>;
  farm: FarmState;
  ledger: { earnedCents: number; spentCents: number; soldKg: number; today: { day: number; earnedCents: number; spentCents: number } };
}

function newState(seed: number): GameState {
  return {
    rng: seed, totalMinutes: START_MINUTE, speed: 1, weather: "clear", moneyCents: economy.startingMoney * 100,
    catch: [], nextStackId: 1, rodId: "rod_basic", backpackId: null, baits: {}, activeBait: null, log: {}, markets: {}, farm: newFarm(),
    ledger: { earnedCents: 0, spentCents: 0, soldKg: 0, today: { day: 0, earnedCents: 0, spentCents: 0 } },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Rechaza un guardado dañado antes de que contamine la partida. */
function parseSave(save: SaveFile): GameState {
  const fresh = newState(0);
  // La versión 1 es anterior a la granja: se añade vacía
  const state = save.version === 1 && isRecord(save.state) ? { ...save.state, farm: newFarm() } : save.state;
  if ((save.version !== SAVE_VERSION && save.version !== 1) || !isRecord(state)) throw new Error(`Guardado no compatible (versión ${String(save.version)})`);
  for (const key of Object.keys(fresh) as (keyof GameState)[]) {
    const expected = fresh[key];
    const actual = state[key];
    const nullable = key === "backpackId" || key === "activeBait";
    const valid = nullable ? actual === null || typeof actual === "string"
      : typeof actual === typeof expected && Array.isArray(actual) === Array.isArray(expected) && actual !== null;
    if (!valid || (typeof actual === "number" && !Number.isFinite(actual))) throw new Error(`Guardado dañado: ${key}`);
  }
  return structuredCloneJson(state as unknown as GameState);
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

export function createSimulation(options: { readonly seed: number } | { readonly save: SaveFile }): Simulation {
  const state = "save" in options ? parseSave(options.save) : newState(options.seed);
  const rng = createRng(state.rng);
  const bus = createEventBus<GameEvents>();
  let fishing: ActiveFishing = { phase: "idle" };
  let leftover = 0;

  const date = () => toCalendar(state.totalMinutes, economy.calendar);
  const rod = (): RodDef => {
    const item = itemById.get(state.rodId);
    if (item?.kind !== "rod") throw new Error(`Caña desconocida: ${state.rodId}`);
    return item;
  };
  const backpack = (): BackpackDef | null => {
    const item = state.backpackId === null ? undefined : itemById.get(state.backpackId);
    return item?.kind === "backpack" ? item : null;
  };
  const bait = (): BaitDef | null => {
    const item = state.activeBait === null ? undefined : itemById.get(state.activeBait);
    return item?.kind === "bait" ? item : null;
  };
  const capacityKg = (): number => backpack()?.capacityKg ?? fishingDef.backpackKg;
  const usedKg = (): number => state.catch.reduce((sum, c) => sum + c.weightKg, 0);
  const standOpen = (): boolean => {
    const [open, close] = fishingDef.standHours;
    const { hour } = date();
    return hour >= open && hour < close;
  };
  const inventoryChanged = (): void => bus.emit("inventory.changed", { usedKg: usedKg(), capacityKg: capacityKg() });

  function changeMoney(deltaCents: number, reason: MoneyReason): void {
    state.moneyCents += deltaCents;
    const { day } = date();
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
      const pesos = quoteSale(def, "wholesale", stack.weightKg, slot, date().season, economy.market) * fishingDef.villagePriceFactor * quality;
      cents += Math.round(pesos * 100);
      markets[stack.speciesId] = { ...slot, backlogKg: slot.backlogKg + stack.weightKg };
    }
    return { cents, markets };
  }

  const seasonTemp = (): number => economy.climateC.valley[date().season];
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
      stepFarm(state.farm, at, airTemperature(seasonTemp(), (at % MINUTES_PER_DAY) / 60, state.weather), rng, farmEvents);
    }
    const life = fishingDef.freshnessHours * 60 * (backpack()?.freshnessFactor ?? 1);
    if (state.catch.length > 0) state.catch = state.catch.map((c) => ({ ...c, freshness: Math.max(0, c.freshness - minutes / life) }));
    if (Math.floor(before.hour / WEATHER_BLOCK_HOURS) !== Math.floor(after.hour / WEATHER_BLOCK_HOURS) || before.day !== after.day) {
      const weather = rollWeather(after.season, after.hour, rng);
      if (weather !== state.weather) { state.weather = weather; bus.emit("weather.changed", { weather }); }
    }
    for (let day = before.day + 1; day <= after.day; day++) {
      for (const [id, slot] of Object.entries(state.markets)) state.markets[id] = stepMarket(slot, economy.market, rng.next());
      const upkeep = Math.min(state.moneyCents, upkeepCents(state.farm));
      if (upkeep > 0) changeMoney(-upkeep, "upkeep");
      bus.emit("time.dayStarted", { day, season: toCalendar(day * MINUTES_PER_DAY, economy.calendar).season });
    }
  }

  function lose(reason: LostReason): void {
    fishing = { phase: "idle" };
    bus.emit("fishing.lost", { reason });
  }

  function stepFishing(dt: number): void {
    if (fishing.phase === "waiting") {
      fishing.secondsLeft -= dt;
      const next = fishing.nibbles[0];
      if (next !== undefined && fishing.secondsLeft <= next) { fishing.nibbles.shift(); bus.emit("fishing.nibble", {}); }
      if (fishing.secondsLeft > 0) return;
      const fish = rollFish(catchable, { depthM: fishing.depthM, hour: date().hour, weather: state.weather, bait: bait() }, fishingDef, rng);
      if (fish === null) { fishing.secondsLeft = fishingDef.wait.maxSeconds; return; }
      spendBait();
      fishing = { phase: "bite", distanceM: fishing.distanceM, secondsLeft: fish.windowSeconds + HOOK_GRACE_SECONDS, fish };
      bus.emit("fishing.bite", { windowSeconds: fish.windowSeconds });
    } else if (fishing.phase === "bite") {
      fishing.secondsLeft -= dt;
      if (fishing.secondsLeft <= 0) lose("too_late");
    } else if (fishing.phase === "reeling") {
      const { fish } = fishing;
      const { state: fight, outcome } = stepFight(fishing.fight, fishing.pulling, fish.strength, rod(), fishing.castM, dt, rng);
      fishing.fight = fight;
      if (outcome === "line_snapped" || outcome === "escaped") lose(outcome);
      if (outcome !== "landed") return;
      const previous = state.log[fish.speciesId];
      const isRecordCatch = previous !== undefined && fish.weightKg > previous.bestKg;
      state.log[fish.speciesId] = { count: (previous?.count ?? 0) + 1, bestKg: Math.max(previous?.bestKg ?? 0, fish.weightKg) };
      fishing = { phase: "landed", fish };
      bus.emit("fishing.caught", { speciesId: fish.speciesId, weightKg: fish.weightKg, isRecord: isRecordCatch, isNew: previous === undefined });
    }
  }

  function spendBait(): void {
    if (state.activeBait === null) return;
    const left = (state.baits[state.activeBait] ?? 0) - 1;
    if (left > 0) { state.baits[state.activeBait] = left; return; }
    state.baits = Object.fromEntries(Object.entries(state.baits).filter(([id]) => id !== state.activeBait));
    state.activeBait = null;
  }

  const fishingView = (): FishingState => {
    switch (fishing.phase) {
      case "idle": return { phase: "idle" };
      case "waiting": return { phase: "waiting", distanceM: fishing.distanceM };
      case "bite": return { phase: "bite", distanceM: fishing.distanceM, secondsLeft: fishing.secondsLeft };
      case "reeling": return { phase: "reeling", tension: fishing.fight.tension, distanceM: fishing.fight.distanceM, running: fishing.fight.running, stamina: fishing.fight.stamina };
      case "landed": return { phase: "landed", speciesId: fishing.fish.speciesId, weightKg: fishing.fish.weightKg, fits: usedKg() + fishing.fish.weightKg <= capacityKg() };
    }
  };

  const buyerHere = (): boolean => { const [from, to] = farmDef.buyer.hours, { hour } = date(); return hour >= from && hour < to; };

  function priceCrates(share: number): { cents: number; markets: Record<string, MarketSlot> } {
    const markets = { ...state.markets };
    let cents = 0;
    for (const crate of state.farm.crates) {
      const def = getSpecies(crate.speciesId), key = `granja:${crate.speciesId}`, slot = markets[key] ?? { backlogKg: 0, trend: 1 }, kg = crate.kg * share;
      const size = Math.min(1, crate.avgG / ((def.farm?.harvestG ?? 1) * MARKET_SHARE)) ** 0.5, quality = (0.35 + 0.65 * crate.freshness) * (crate.sick ? farmDef.buyer.sickFactor : 1);
      cents += Math.round(100 * quoteSale(def, "wholesale", kg, slot, date().season, economy.market) * farmDef.buyer.priceFactor * size * quality);
      markets[key] = { ...slot, backlogKg: slot.backlogKg + kg };
    }
    return { cents, markets };
  }

  /** Descuenta alimento de la bodega y lo carga al costo del lote. */
  function useFeed(pond: PondState, kg: number): void {
    state.farm.storeKg = Math.max(0, state.farm.storeKg - kg);
    pond.costCents += Math.round((kg / sackKg) * farmDef.feed.villageSackPrice * 100);
  }

  function withPond(siteId: string, action: (pond: PondState, volumeM3: number) => Result<void, CommandError>): Result<void, CommandError> {
    const site = getSite(siteId), pond = state.farm.ponds[siteId];
    if (site === undefined || pond === undefined) return fail("unknown_id");
    return pond.readyAt > state.totalMinutes ? fail("wrong_state") : action(pond, volumeOf(pondOf(site)));
  }

  const handlers: { [K in keyof Commands]: (payload: Commands[K]) => Result<void, CommandError> } = {
    "time.setSpeed": ({ speed }) => {
      if (speed > 1 && fishing.phase !== "idle") return fail("wrong_state");
      state.speed = speed;
      return ok(undefined);
    },
    "time.sleep": () => {
      if (fishing.phase !== "idle") return fail("wrong_state");
      const minuteOfDay = state.totalMinutes % MINUTES_PER_DAY;
      const wake = WAKE_HOUR * 60;
      let left = minuteOfDay < wake ? wake - minuteOfDay : MINUTES_PER_DAY - minuteOfDay + wake;
      // Por horas, para que el clima y el mercado evolucionen igual que despierto.
      for (; left > 0; left -= 60) passMinutes(Math.min(60, left));
      return ok(undefined);
    },
    "fishing.cast": ({ distanceM, depthM }) => {
      if (fishing.phase !== "idle") return fail("wrong_state");
      if (state.farm.hands !== null) return fail("hands_full");
      if (!(depthM > 0.2) || !(distanceM > 0) || distanceM > rod().castM + 1) return fail("not_available_here");
      if (state.speed > 1) state.speed = 1;
      const { minSeconds, maxSeconds } = fishingDef.wait;
      const secondsLeft = rng.range(minSeconds, maxSeconds) * (bait() === null ? 1 : 0.7);
      const nibbles = Array.from({ length: Math.floor(rng.range(0, 3)) }, () => rng.range(1.2, secondsLeft - 1)).sort((a, b) => b - a);
      fishing = { phase: "waiting", distanceM, depthM, secondsLeft, nibbles };
      return ok(undefined);
    },
    "fishing.hook": () => {
      if (fishing.phase === "waiting") { lose("too_early"); return ok(undefined); }
      if (fishing.phase !== "bite") return fail("wrong_state");
      const { fish, distanceM } = fishing;
      fishing = { phase: "reeling", castM: distanceM, fight: startFight(distanceM), pulling: false, fish };
      bus.emit("fishing.hooked", { strength: fish.strength });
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
        if (usedKg() + fish.weightKg > capacityKg()) return fail("not_enough_space");
        state.catch.push({ stackId: `c${state.nextStackId++}`, speciesId: fish.speciesId, weightKg: fish.weightKg, freshness: 1 });
        inventoryChanged();
      }
      fishing = { phase: "idle" };
      return ok(undefined);
    },
    "fishing.cancel": () => {
      if (fishing.phase === "landed") return fail("wrong_state");
      fishing = { phase: "idle" };
      return ok(undefined);
    },
    "inventory.discard": ({ stackId }) => {
      const index = state.catch.findIndex((c) => c.stackId === stackId);
      if (index < 0) return fail("unknown_id");
      state.catch.splice(index, 1);
      inventoryChanged();
      return ok(undefined);
    },
    "inventory.useBait": ({ itemId }) => {
      if (itemId !== null && !(state.baits[itemId] ?? 0)) return fail("unknown_id");
      state.activeBait = itemId;
      return ok(undefined);
    },
    "shop.sellCatch": ({ stackIds }) => {
      if (!standOpen()) return fail("closed");
      const wanted = new Set(stackIds);
      const stacks = state.catch.filter((c) => wanted.has(c.stackId));
      if (stacks.length === 0 || stacks.length !== wanted.size) return fail("unknown_id");
      const { cents, markets } = priceCatch(stacks);
      state.markets = markets;
      state.catch = state.catch.filter((c) => !wanted.has(c.stackId));
      state.ledger.soldKg += stacks.reduce((sum, c) => sum + c.weightKg, 0);
      changeMoney(cents, "sale");
      inventoryChanged();
      return ok(undefined);
    },
    "shop.buy": ({ itemId }) => {
      if (!standOpen()) return fail("closed");
      const item = itemById.get(itemId);
      if (item === undefined) return fail("unknown_id");
      if (item.kind === "rod" && item.tier <= rod().tier) return fail("already_owned");
      if (item.kind === "backpack" && item.tier <= (backpack()?.tier ?? 0)) return fail("already_owned");
      if (item.kind === "equipment" && item.role === "kit" && state.farm.equipment[item.id]) return fail("already_owned");
      if (fishing.phase !== "idle") return fail("wrong_state");
      if (state.moneyCents < item.price * 100) return fail("not_enough_money");
      changeMoney(-item.price * 100, "purchase");
      if (item.kind === "rod") state.rodId = item.id;
      else if (item.kind === "backpack") state.backpackId = item.id;
      else if (item.kind === "equipment") state.farm.equipment = { ...state.farm.equipment, [item.id]: (state.farm.equipment[item.id] ?? 0) + 1 };
      else {
        state.baits = { ...state.baits, [item.id]: (state.baits[item.id] ?? 0) + item.uses };
        state.activeBait ??= item.id;
      }
      inventoryChanged();
      return ok(undefined);
    },
    "shop.buyFeed": ({ deliver, credit }) => {
      const { farm } = state, { feed } = farmDef, cost = (feed.villageSackPrice + (deliver ? feed.deliveryFee : 0)) * 100;
      if (!standOpen()) return fail("closed");
      if (deliver ? farm.storeKg + sackKg > feed.storeKg : farm.hands !== null) return fail(deliver ? "not_enough_space" : "hands_full");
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
      const s = farmableSpecies.find((f) => f.id === speciesId);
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
      if (state.farm.ponds[siteId]) return fail("already_owned");
      const cost = pondOf(site).price * 100;
      if (state.moneyCents < cost) return fail("not_enough_money");
      changeMoney(-cost, "farm");
      state.farm.ponds[siteId] = newPond(state.totalMinutes, site.buildHours, seasonTemp());
      return ok(undefined);
    },
    "farm.deposit": () => {
      const { farm } = state;
      if (farm.hands?.kind !== "feed") return fail("hands_empty");
      if (farm.storeKg + farm.hands.kg > farmDef.feed.storeKg) return fail("not_enough_space");
      farm.storeKg += farm.hands.kg;
      farm.hands = null;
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
      if (hands.count > maxCount(pondOf(site), s)) return fail("not_enough_space");
      stock(pond, hands, state.totalMinutes);
      state.farm.hands = null;
      return ok(undefined);
    }),
    "farm.feed": ({ siteId, kg }) => withPond(siteId, (pond) => {
      if (pond.speciesId === null || !(kg > 0)) return fail("nothing_to_do");
      if (kg > state.farm.storeKg + 1e-6) return fail("not_enough_space");
      useFeed(pond, kg);
      pond.feedKg += kg;
      return ok(undefined);
    }),
    "farm.exchangeWater": ({ siteId }) => withPond(siteId, (pond, volume) => {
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
    "farm.install": ({ siteId, itemId }) => withPond(siteId, (pond) => {
      const item = itemById.get(itemId), { equipment } = state.farm;
      if (item?.kind !== "equipment" || item.role === "kit" || !equipment[itemId]) return fail("unknown_id");
      if (item.role === "aerator" ? pond.aerator : pond.feeder !== null) return fail("already_owned");
      if (item.role === "aerator") pond.aerator = true;
      else pond.feeder = { kg: 0, hours: [7, 13, 19], ration: 1 };
      equipment[itemId] = (equipment[itemId] ?? 1) - 1;
      return ok(undefined);
    }),
    "farm.fillFeeder": ({ siteId }) => withPond(siteId, (pond) => {
      if (pond.feeder === null) return fail("unknown_id");
      const kg = Math.min(farmDef.feederKg - pond.feeder.kg, state.farm.storeKg);
      if (kg <= 0.01) return fail("nothing_to_do");
      useFeed(pond, kg);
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
    "farm.harvest": ({ siteId, share }) => withPond(siteId, (pond) => {
      if (!(share > 0)) return fail("nothing_to_do");
      const result = harvest(state.farm, pond, share);
      if (result === null) return fail("nothing_to_do");
      bus.emit("farm.harvested", { siteId, ...result });
      return ok(undefined);
    }),
    "farm.sellCrates": ({ share }) => {
      if (!buyerHere()) return fail("closed");
      if (state.farm.crates.length === 0 || !(share > 0)) return fail("nothing_to_do");
      const part = Math.min(1, share), { cents, markets } = priceCrates(part);
      state.markets = markets;
      state.ledger.soldKg += part * state.farm.crates.reduce((sum, c) => sum + c.kg, 0);
      state.farm.crates = part >= 1 ? [] : state.farm.crates.map((c) => ({ ...c, kg: c.kg * (1 - part) }));
      const debt = Math.min(state.farm.creditCents, cents);
      state.farm.creditCents -= debt;
      changeMoney(cents, "sale");
      if (debt > 0) { changeMoney(-debt, "farm"); bus.emit("farm.creditPaid", { cents: debt }); }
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
      return priceCatch(state.catch.filter((c) => wanted.has(c.stackId))).cents;
    },
    quoteCrates: (share) => priceCrates(Math.min(1, share)).cents,
    snapshot() {
      const now = date();
      return {
        totalMinutes: state.totalMinutes, date: now, speed: state.speed, weather: state.weather,
        airTempC: airTemperature(economy.climateC.valley[now.season], now.hour + now.minute / 60, state.weather),
        moneyCents: state.moneyCents, standOpen: standOpen(),
        inventory: { usedKg: usedKg(), capacityKg: capacityKg(), catch: state.catch },
        gear: { rodId: state.rodId, backpackId: state.backpackId, baits: state.baits, activeBait: state.activeBait },
        fishing: fishingView(), farm: farmView(state.farm, state.totalMinutes), buyerHere: buyerHere(), log: state.log,
        ledger: { ...state.ledger, today: state.ledger.today.day === now.day ? state.ledger.today : { day: now.day, earnedCents: 0, spentCents: 0 } },
      };
    },
    on: (type, handler) => bus.on(type, handler),
    save: () => ({ version: SAVE_VERSION, state: structuredCloneJson({ ...state, rng: rng.state }) }),
  };
}
