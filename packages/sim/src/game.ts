import { economy, fishing as fishingDef, items, species } from "@aqua/content";
import type { BackpackDef, BaitDef, RodDef, SpeciesDef } from "@aqua/content";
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
  CatchRecord, CatchStack, CommandError, Commands, FishingState, GameEvents, LostReason, SaveFile, Simulation, TimeSpeed, Weather,
} from "./contracts/simulation.ts";

export const SAVE_VERSION = 1;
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
  ledger: { earnedCents: number; spentCents: number; soldKg: number; today: { day: number; earnedCents: number; spentCents: number } };
}

function newState(seed: number): GameState {
  return {
    rng: seed, totalMinutes: START_MINUTE, speed: 1, weather: "clear", moneyCents: economy.startingMoney * 100,
    catch: [], nextStackId: 1, rodId: "rod_basic", backpackId: null, baits: {}, activeBait: null, log: {}, markets: {},
    ledger: { earnedCents: 0, spentCents: 0, soldKg: 0, today: { day: 0, earnedCents: 0, spentCents: 0 } },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Rechaza un guardado dañado antes de que contamine la partida. */
function parseSave(save: SaveFile): GameState {
  const fresh = newState(0);
  const state = save.state;
  if (save.version !== SAVE_VERSION || !isRecord(state)) throw new Error(`Guardado no compatible (versión ${String(save.version)})`);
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

  function changeMoney(deltaCents: number, reason: "sale" | "purchase"): void {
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

  function passMinutes(minutes: number): void {
    const before = date();
    state.totalMinutes += minutes;
    const after = date();
    const life = fishingDef.freshnessHours * 60 * (backpack()?.freshnessFactor ?? 1);
    if (state.catch.length > 0) state.catch = state.catch.map((c) => ({ ...c, freshness: Math.max(0, c.freshness - minutes / life) }));
    if (Math.floor(before.hour / WEATHER_BLOCK_HOURS) !== Math.floor(after.hour / WEATHER_BLOCK_HOURS) || before.day !== after.day) {
      const weather = rollWeather(after.season, after.hour, rng);
      if (weather !== state.weather) { state.weather = weather; bus.emit("weather.changed", { weather }); }
    }
    for (let day = before.day + 1; day <= after.day; day++) {
      for (const [id, slot] of Object.entries(state.markets)) state.markets[id] = stepMarket(slot, economy.market, rng.next());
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
      if (fishing.phase !== "idle") return fail("wrong_state");
      if (state.moneyCents < item.price * 100) return fail("not_enough_money");
      changeMoney(-item.price * 100, "purchase");
      if (item.kind === "rod") state.rodId = item.id;
      else if (item.kind === "backpack") state.backpackId = item.id;
      else {
        state.baits = { ...state.baits, [item.id]: (state.baits[item.id] ?? 0) + item.uses };
        state.activeBait ??= item.id;
      }
      inventoryChanged();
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
    snapshot() {
      const now = date();
      return {
        totalMinutes: state.totalMinutes, date: now, speed: state.speed, weather: state.weather,
        airTempC: airTemperature(economy.climateC.valley[now.season], now.hour + now.minute / 60, state.weather),
        moneyCents: state.moneyCents, standOpen: standOpen(),
        inventory: { usedKg: usedKg(), capacityKg: capacityKg(), catch: state.catch },
        gear: { rodId: state.rodId, backpackId: state.backpackId, baits: state.baits, activeBait: state.activeBait },
        fishing: fishingView(), log: state.log,
        ledger: { ...state.ledger, today: state.ledger.today.day === now.day ? state.ledger.today : { day: now.day, earnedCents: 0, spentCents: 0 } },
      };
    },
    on: (type, handler) => bus.on(type, handler),
    save: () => ({ version: SAVE_VERSION, state: structuredCloneJson({ ...state, rng: rng.state }) }),
  };
}
