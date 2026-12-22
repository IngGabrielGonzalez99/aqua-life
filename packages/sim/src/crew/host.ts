import { city, crew as rules, economy, market as marketDef } from "@aqua/content";
import type { BuyerDef, Range } from "@aqua/content";
import type { Crate, FarmState } from "../aquaculture/farm.ts";
import type { MoneyReason } from "../contracts/simulation.ts";
import { MINUTES_PER_DAY } from "../core/clock.ts";
import { buyerOf, clientOf, pickForContract, priceCrates, recordDelivery, refusal, stallKg } from "../economy/commerce.ts";
import type { CommerceState } from "../economy/commerce.ts";
import type { MarketSlot } from "../economy/market.ts";
import { cargoKg, driveKm, getVehicle, moveCrates, serviceCents } from "../vehicles/vehicles.ts";
import type { TravelState, VehicleState } from "../vehicles/vehicles.ts";
import { feedTargetKg } from "./crew.ts";
import type { CrewHost, CrewState, Errand, Worker } from "./crew.ts";

/** Las partes de la partida que toca el personal cuando compra, vende o maneja. */
interface World { readonly farm: FarmState; readonly travel: TravelState; readonly commerce: CommerceState; readonly crew: CrewState; markets: Record<string, MarketSlot>; moneyCents: number }
interface Deps {
  readonly world: World;
  /** Minuto del paso que se está calculando: al dormir va por delante del reloj de la partida. */
  now(): number;
  changeMoney(cents: number, reason: MoneyReason): void;
  settleSale(cents: number, kg: number, source: string): void;
  delivered(clientId: string, cents: number, finished: boolean): void;
  feedCapacityKg(): number;
}
type TradeHost = Pick<CrewHost, "sellAtGate" | "dueKg" | "looseKg" | "freeVehicle" | "hasVehicle" | "depart" | "errands" | "comeBack" | "feedRoomKg">;

const { sackKg } = economy.feed, total = (crates: readonly Crate[]): number => crates.reduce((sum, c) => sum + c.kg, 0);

export function createTradeHost({ world, now, changeMoney, settleSale, delivered, feedCapacityKg }: Deps): TradeHost {
  const { farm, travel, commerce, crew } = world, newId = (): string => `h${farm.nextCrateId++}`;
  const day = (): number => Math.floor(now() / MINUTES_PER_DAY), hour = (): number => (now() % MINUTES_PER_DAY) / 60;
  /** Abierto en algún momento de las horas que pasa en la ciudad. */
  const open = ([from, to]: Range, hours = rules.haul.cityMinutes / 60): boolean => hour() - hours < to && hour() >= from;
  const isOpen = (c: { readonly dueDay: number }): boolean => c.dueDay - day() <= marketDef.contracts.earlyDays;
  const budget = (): number => world.moneyCents - crew.orders.reserveCents;
  const roomIn = (id: string, v: VehicleState): number => (getVehicle(id)?.cargoKg ?? 0) - cargoKg(v.cargo);
  const motor = (id: string): boolean => getVehicle(id)?.kmPerLiter != null;

  /** Separa lo que ya se puede entregar, lo que conviene guardar para un pedido próximo y lo demás. */
  function plan(): { due: number; loose: Crate[]; kept: Crate[] } {
    let left: readonly Crate[] = farm.crates, due = 0;
    const kept: Crate[] = [], dueCrates: Crate[] = [], split = (before: readonly Crate[], after: readonly Crate[], into: Crate[]): void => {
      for (const c of before) { const kg = c.kg - (after.find((o) => o.id === c.id)?.kg ?? 0); if (kg > 0.01) into.push({ ...c, kg }); }
    };
    for (const c of [...commerce.contracts].sort((a, b) => a.dueDay - b.dueDay)) {
      const picked = pickForContract(c, left);
      if (!picked) continue;
      split(left, picked.left, isOpen(c) ? dueCrates : kept);
      if (isOpen(c)) due += picked.kg;
      left = picked.left;
    }
    return { due, loose: [...dueCrates, ...left], kept };
  }

  function sell(v: VehicleState, bargain: number, rounds: number, onlyTo: string | null): Errand | null {
    const buyers = marketDef.buyers.filter((b) => b.id !== "granja" && open(b.hours) && (onlyTo === null || b.id === onlyTo)), sums = new Map<string, { cents: number; kg: number }>();
    for (let round = 0; round < rounds; round++) for (const speciesId of new Set(v.cargo.crates.map((c) => c.speciesId))) {
      const share = 1 / (rounds - round), lot = v.cargo.crates.filter((c) => c.speciesId === speciesId).map((c) => ({ ...c, kg: c.kg * share })), kg = total(lot);
      let best: { buyer: BuyerDef; cents: number; markets: Record<string, MarketSlot> } | null = null;
      for (const buyer of buyers) {
        if (kg < buyer.minKg || lot.some((c) => refusal(buyer, c) !== null)) continue;
        const priced = priceCrates(commerce, buyer, lot, world.markets, day());
        if (best === null || priced.cents > best.cents) best = { buyer, ...priced };
      }
      if (best === null) continue;
      world.markets = best.markets;
      v.cargo.crates = v.cargo.crates.map((c) => (c.speciesId === speciesId ? { ...c, kg: c.kg * (1 - share) } : c)).filter((c) => c.kg > 0.01);
      const sum = sums.get(best.buyer.id) ?? { cents: 0, kg: 0 };
      sums.set(best.buyer.id, { cents: sum.cents + best.cents, kg: sum.kg + kg });
    }
    if (sums.size === 0) return null;
    for (const s of sums.values()) s.cents = Math.round(s.cents * bargain);
    for (const [id, s] of sums) settleSale(s.cents, s.kg, id);
    const all = [...sums.values()];
    return { kind: "city_sale", kg: all.reduce((n, s) => n + s.kg, 0), cents: all.reduce((n, s) => n + s.cents, 0) };
  }

  function leg(id: string): void {
    const v = travel.owned[id], def = getVehicle(id);
    if (v && def) driveKm(def, v, economy.cityDistanceKm, false);
  }

  return {
    feedRoomKg: () => feedCapacityKg() - farm.storeKg,
    dueKg: () => plan().due,
    looseKg: () => total(plan().loose),
    sellAtGate() {
      const buyer = buyerOf("granja");
      if (!buyer || farm.crates.length === 0 || hour() < buyer.hours[0] || hour() >= buyer.hours[1]) return null;
      const kg = total(farm.crates), { cents, markets } = priceCrates(commerce, buyer, farm.crates, world.markets, day());
      world.markets = markets;
      farm.crates = [];
      settleSale(cents, kg, buyer.id);
      return { cents, kg };
    },
    hasVehicle: () => Object.keys(travel.owned).some(motor),
    freeVehicle() {
      const free = Object.entries(travel.owned).filter(([id, v]) => {
        const def = getVehicle(id);
        if (!def || def.kmPerLiter === null || travel.driving === id || crew.workers.some((w) => w.job?.vehicleId === id)) return false;
        return (v.at === null || Math.hypot(v.at.x, v.at.z) < rules.haul.reachM) && v.fuelL > (economy.cityDistanceKm / def.kmPerLiter) * 1.6 && roomIn(id, v) > sackKg;
      });
      return free.sort((a, b) => (getVehicle(b[0])?.cargoKg ?? 0) - (getVehicle(a[0])?.cargoKg ?? 0))[0]?.[0] ?? null;
    },
    depart(id: string) {
      const v = travel.owned[id];
      if (!v) return;
      const planned = plan(), loose = planned.loose.map((c) => ({ ...c, id: newId() })), kept = planned.kept.map((c) => ({ ...c, id: newId() })), { sellTo } = crew.orders;
      v.at = null;
      if (sellTo !== "granja") {
        // Con la cosecha guardada solo salen los pedidos: van primero en la lista
        const { left } = moveCrates(loose, v.cargo.crates, Math.min(roomIn(id, v), sellTo === "hold" ? planned.due : Infinity), newId);
        farm.crates = [];
        moveCrates([...kept, ...left], farm.crates, Infinity, newId);
      }
      leg(id);
    },
    errands(id: string, worker: Worker, slip: boolean) {
      const v = travel.owned[id], def = getVehicle(id), done: Errand[] = [];
      if (!v || !def) return done;
      for (const c of [...commerce.contracts]) {
        const client = clientOf(c.clientId), at = client && buyerOf(client.at), picked = pickForContract(c, v.cargo.crates);
        if (!client || !at || !picked || !isOpen(c) || !open(at.hours)) continue;
        v.cargo.crates = picked.left;
        const cents = Math.round(c.kg * c.centsPerKg), finished = recordDelivery(commerce, c);
        settleSale(cents, c.kg, "pedidos");
        delivered(client.id, cents, finished);
        done.push({ kind: "delivered", kg: c.kg, cents });
      }
      if (crew.orders.sellTo === "best") {
        const { stall } = commerce;
        if (stall && !slip && open(marketDef.stall.hours)) {
          const fresh = v.cargo.crates.filter((c) => !c.sick && c.freshness > 0.6), others = v.cargo.crates.filter((c) => !fresh.includes(c));
          v.cargo.crates = [...others, ...moveCrates(fresh, stall.crates, Math.max(0, Math.min(rules.haul.stallKg, marketDef.stall.capacityKg) - stallKg(stall)), newId).left];
        }
        const skill = worker.skills.driving ?? 0, [low, high] = rules.craft.bargain, sale = sell(v, low + (high - low) * skill, !slip && skill >= rules.haul.splitSkill ? 5 : 1, slip ? "ciudad" : null);
        if (sale) done.push(sale);
      }
      if (open(city.fuelHours) && v.fuelL < def.tankL * 0.8) {
        const liters = Math.min(def.tankL - v.fuelL, Math.max(0, world.moneyCents) / (economy.fuelPricePerLiter * 100)), cents = Math.floor(liters * economy.fuelPricePerLiter * 100);
        if (cents > 0) { changeMoney(-cents, "vehicle"); v.fuelL += liters; }
      }
      const repair = serviceCents(def, v);
      if (v.condition < rules.haul.serviceBelow && open(city.hours) && budget() > repair) { changeMoney(-repair, "vehicle"); v.condition = 1; done.push({ kind: "serviced", kg: 0, cents: repair }); }
      if (!slip && open(city.hours)) {
        const want = Math.floor(Math.min(feedTargetKg(crew, farm, now()) - farm.storeKg - v.cargo.sacks * sackKg, roomIn(id, v), feedCapacityKg() - farm.storeKg - v.cargo.sacks * sackKg) / sackKg + 1e-6), { bulkSacks, bulkPrice } = city.feed;
        const bulk = Math.min(want, Math.floor(budget() / (bulkPrice * 100))), sacks = bulk >= bulkSacks ? bulk : Math.min(want, bulkSacks - 1, Math.floor(budget() / (economy.feed.sackPrice * 100)));
        if (sacks > 0) { const cents = sacks * (sacks >= bulkSacks ? bulkPrice : economy.feed.sackPrice) * 100; changeMoney(-cents, "purchase"); v.cargo.sacks += sacks; done.push({ kind: "bought_feed", kg: sacks * sackKg, cents }); }
      }
      leg(id);
      return done;
    },
    comeBack(id: string) {
      const v = travel.owned[id];
      if (!v) return;
      const sacks = Math.min(v.cargo.sacks, Math.max(0, Math.floor((feedCapacityKg() - farm.storeKg) / sackKg + 1e-6)));
      v.cargo.sacks -= sacks;
      farm.storeKg += sacks * sackKg;
      moveCrates(v.cargo.crates, farm.crates, Infinity, newId);
      v.cargo.crates = [];
      v.at = null;
    },
  };
}
