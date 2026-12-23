import { city, crew as rules, economy, farm as farmDef, market as marketDef } from "@aqua/content";
import type { BuyerDef, Range } from "@aqua/content";
import { crateId, goodsKey } from "../aquaculture/farm.ts";
import type { Crate, FarmState } from "../aquaculture/farm.ts";
import type { MoneyReason } from "../contracts/simulation.ts";
import { MINUTES_PER_DAY } from "../core/clock.ts";
import { buyerOf, clientOf, pickForContract, plantIn, priceCrates, recordDelivery, refusal, stallKg } from "../economy/commerce.ts";
import type { CommerceState } from "../economy/commerce.ts";
import type { MarketSlot } from "../economy/market.ts";
import { canCarry, cargoKg, driveKm, getVehicle, isAt, moveCrates, serviceCents } from "../vehicles/vehicles.ts";
import type { TravelState, VehicleState } from "../vehicles/vehicles.ts";
import { feedTargetKg } from "./crew.ts";
import type { CrewHost, CrewState, Errand, Worker } from "./crew.ts";

/** Las partes de la partida que toca el personal cuando compra, vende o maneja. */
interface World { readonly travel: TravelState; readonly commerce: CommerceState; markets: Record<string, MarketSlot>; moneyCents: number }
interface Deps {
  readonly world: World;
  /** La granja y el equipo que la atiende. */
  readonly farm: FarmState;
  readonly crew: CrewState;
  /** La otra granja, cuando nadie de ahí maneja: este chofer la atiende de paso. */
  other(): { readonly farm: FarmState; readonly crew: CrewState; readonly roomKg: number } | null;
  /** El vehículo anda con alguien de cualquiera de los equipos. */
  busy(vehicleId: string): boolean;
  /** Salarios de hoy de los dos equipos. */
  payroll(): number;
  startPlant(speciesId: string, kg: number): boolean;
  /** Minuto del paso que se está calculando: al dormir va por delante del reloj de la partida. */
  now(): number;
  changeMoney(cents: number, reason: MoneyReason): void;
  settleSale(cents: number, kg: number, source: string): void;
  delivered(clientId: string, cents: number, finished: boolean): void;
  feedCapacityKg(): number;
}
type TradeHost = Pick<CrewHost, "spare" | "otherHungry" | "liveTank" | "plantLot" | "startPlant" | "sellAtGate" | "dueKg" | "looseKg" | "freeVehicle" | "hasVehicle" | "depart" | "errands" | "comeBack" | "feedRoomKg">;

/** Kilómetros de más por subir a la otra granja. */
const DETOUR_KM = 7;
const { sackKg } = economy.feed, total = (crates: readonly Crate[]): number => crates.reduce((sum, c) => sum + c.kg, 0);

export function createTradeHost({ world, farm, crew, other, busy, payroll, startPlant, now, changeMoney, settleSale, delivered, feedCapacityKg }: Deps): TradeHost {
  const { travel, commerce } = world, { kmToCity } = farmDef.regions[farm.region], newId = (): string => crateId(farm);
  const day = (): number => Math.floor(now() / MINUTES_PER_DAY), hour = (): number => (now() % MINUTES_PER_DAY) / 60;
  /** Abierto en algún momento de las horas que pasa en la ciudad. */
  const open = ([from, to]: Range, hours = rules.haul.cityMinutes / 60): boolean => hour() - hours < to && hour() >= from;
  const isOpen = (c: { readonly dueDay: number }): boolean => c.dueDay - day() <= marketDef.contracts.earlyDays;
  const budget = (): number => world.moneyCents - Math.max(crew.orders.reserveCents, payroll());
  const roomIn = (id: string, v: VehicleState): number => (getVehicle(id)?.cargoKg ?? 0) - cargoKg(v.cargo);
  const motor = (id: string): boolean => getVehicle(id)?.kmPerLiter != null;

  /** Separa lo que ya se puede entregar, lo que conviene guardar para un pedido próximo y lo demás. */
  function plan(): { due: number; loose: Crate[]; kept: Crate[] } {
    let left: readonly Crate[] = [...farm.crates, ...(other()?.farm.crates ?? [])], due = 0;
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

  interface Plan { readonly sums: ReadonlyMap<string, { readonly cents: number; readonly kg: number }>; readonly left: Crate[]; readonly markets: Record<string, MarketSlot>; readonly cents: number }
  /** Reparte la carga entre compradores sin vender todavía: así se comparan destinos antes de salir. */
  function spread(goods: readonly Crate[], buyers: readonly BuyerDef[], rounds: number): Plan {
    const sums = new Map<string, { cents: number; kg: number }>();
    let left = [...goods], markets = world.markets;
    // Una caja que alguien rechaza se ofrece aparte: no arrastra a las buenas
    const lotOf = (c: Crate): string => `${goodsKey(c)}|${buyers.map((b) => (refusal(b, c) === null ? 1 : 0)).join("")}`;
    for (let round = 0; round < rounds; round++) for (const key of new Set(left.map(lotOf))) {
      const share = 1 / (rounds - round), lot = left.filter((c) => lotOf(c) === key).map((c) => ({ ...c, kg: c.kg * share })), kg = total(lot);
      let best: { buyer: BuyerDef; cents: number; markets: Record<string, MarketSlot> } | null = null;
      for (const buyer of buyers) {
        if (kg < buyer.minKg || lot.some((c) => refusal(buyer, c) !== null)) continue;
        const priced = priceCrates(commerce, buyer, lot, markets, day());
        if (best === null || priced.cents > best.cents) best = { buyer, ...priced };
      }
      if (best === null) continue;
      markets = best.markets;
      left = left.map((c) => (lotOf(c) === key ? { ...c, kg: c.kg * (1 - share) } : c)).filter((c) => c.kg > 0.01);
      const sum = sums.get(best.buyer.id) ?? { cents: 0, kg: 0 };
      sums.set(best.buyer.id, { cents: sum.cents + best.cents, kg: sum.kg + kg });
    }
    return { sums, left, markets, cents: [...sums.values()].reduce((n, s) => n + s.cents, 0) };
  }
  const inCity = marketDef.buyers.filter((b) => b.id !== "granja" && b.id !== "fonda" && b.id !== "capital"), capital = buyerOf("capital");

  function sell(v: VehicleState, bargain: number, rounds: number, buyers: readonly BuyerDef[], kind: "city_sale" | "capital_sale"): Errand | null {
    const plan = spread(v.cargo.crates, buyers, rounds);
    if (plan.sums.size === 0) return null;
    world.markets = plan.markets;
    v.cargo.crates = plan.left;
    let cents = 0, kg = 0;
    for (const [id, s] of plan.sums) { const paid = Math.round(s.cents * bargain); settleSale(paid, s.kg, id); cents += paid; kg += s.kg; }
    return { kind, kg, cents };
  }

  function leg(id: string, km = kmToCity): void {
    const v = travel.owned[id], def = getVehicle(id);
    if (v && def) driveKm(def, v, km, false);
  }
  /** Gasolina y casetas de ida y vuelta a la capital. */
  const capitalCost = (id: string): number => { const def = getVehicle(id); return def?.kmPerLiter ? Math.round(((2 * city.capital.km) / def.kmPerLiter * (1 + city.fuelLoaded * 0.4) * economy.fuelPricePerLiter + city.capital.toll + 2 * city.capital.km * def.servicePerKm) * 100) : Infinity; };
  /** Vale la pena seguir hasta la capital: paga más que la ciudad después del viaje, o hay un pedido esperando. */
  function capitalPays(id: string, v: VehicleState): boolean {
    const def = getVehicle(id);
    if (!def?.longHaul || capital === undefined || commerce.company.level < city.capital.minLevel || crew.orders.sellTo !== "best" || hour() >= rules.haul.capitalBefore || world.moneyCents < capitalCost(id)) return false;
    const due = commerce.contracts.some((c) => clientOf(c.clientId)?.at === "capital" && isOpen(c) && pickForContract(c, v.cargo.crates) !== null);
    if (due) return true;
    const lost = def.refrigerated || def.liveWell ? 0 : (city.capital.outMinutes / 60) / farmDef.crateFreshnessHours, there = v.cargo.crates.map((c) => ({ ...c, freshness: Math.max(0, c.freshness - lost) }));
    const rest = spread(there, [capital], 1);
    return rest.cents + spread(rest.left, inCity, 3).cents - capitalCost(id) > spread(v.cargo.crates, inCity, 5).cents * 1.03;
  }
  /** Kilos de cosecha que ese vehículo puede subir. */
  const fitting = (id: string, crates: readonly Crate[]): number => { const def = getVehicle(id); return def ? total(crates.filter((c) => canCarry(def, c))) : 0; };

  const otherNeedKg = (): number => { const o = other(); return o ? Math.max(0, Math.min(o.roomKg, feedTargetKg(o.crew, o.farm, now()) - o.farm.storeKg)) : 0; };

  return {
    spare: budget,
    otherHungry: () => { const o = other(); return o !== null && o.farm.storeKg < feedTargetKg(o.crew, o.farm, now()) * 0.5 && otherNeedKg() >= sackKg * 2 && budget() > economy.feed.sackPrice * 200; },
    startPlant,
    liveTank: () => Object.entries(travel.owned).some(([id, v]) => getVehicle(id)?.liveWell && !busy(id) && isAt(v, farm.region)),
    plantLot() {
      const process = plantIn(commerce, now(), farm.region)?.process;
      if (process === undefined || farm.batch !== null) return null;
      const mine = new Set(farm.crates.map((c) => c.id)), free = plan().loose.filter((c) => mine.has(c.id) && !c.form && !c.sick && c.freshness > 0.5 && process.species.includes(c.speciesId)), sums = new Map<string, number>();
      for (const c of free) sums.set(c.speciesId, (sums.get(c.speciesId) ?? 0) + c.kg);
      const best = [...sums].sort((a, b) => b[1] - a[1])[0];
      if (best === undefined || best[1] < 15) return null;
      const kg = Math.min(process.maxKg, best[1]);
      return budget() < kg * process.costPerKg * 100 ? null : { process, speciesId: best[0], kg };
    },
    feedRoomKg: () => feedCapacityKg() - farm.storeKg,
    dueKg: () => plan().due,
    looseKg: () => total(plan().loose),
    sellAtGate() {
      const buyer = buyerOf("granja");
      if (!buyer || farm.region !== "valley" || farm.crates.length === 0 || hour() < buyer.hours[0] || hour() >= buyer.hours[1]) return null;
      const mine = farm.crates.filter((c) => !c.form), kg = total(mine), { cents, markets } = priceCrates(commerce, buyer, mine, world.markets, day());
      if (kg < 0.05) return null;
      world.markets = markets;
      farm.crates = farm.crates.filter((c) => c.form);
      settleSale(cents, kg, buyer.id);
      return { cents, kg };
    },
    hasVehicle: () => Object.keys(travel.owned).some(motor),
    freeVehicle() {
      const free = Object.entries(travel.owned).filter(([id, v]) => {
        const def = getVehicle(id);
        if (!def || def.kmPerLiter === null || travel.driving === id || busy(id)) return false;
        return isAt(v, farm.region) && v.fuelL > (kmToCity / def.kmPerLiter) * 1.6 && roomIn(id, v) > sackKg && (!def.liveWell || (fitting(id, farm.crates) > 20 && hour() < rules.haul.capitalBefore));
      });
      // Los peces vivos no esperan; lo demás va en el más chico donde quepa, y a igual carga en el que enfría
      const load = Math.max(fitting(free.find(([id]) => !getVehicle(id)?.liveWell)?.[0] ?? "", [...farm.crates, ...(other()?.farm.crates ?? [])]), feedTargetKg(crew, farm, now()) - farm.storeKg + otherNeedKg()), rank = (id: string): number => { const def = getVehicle(id); return !def ? 9e9 : def.liveWell ? -1 : def.cargoKg >= load ? def.cargoKg - (def.refrigerated ? 400 : 0) : 1e6 - def.cargoKg; };
      return free.sort((a, b) => rank(a[0]) - rank(b[0]))[0]?.[0] ?? null;
    },
    depart(id: string) {
      const v = travel.owned[id], def = getVehicle(id);
      if (!v || !def) return { capital: false, detour: false };
      const o = other(), theirs = new Set(o?.farm.crates.map((c) => c.id)), rides = (c: Crate): boolean => canCarry(def, c), planned = plan(), { loose, kept } = planned, { sellTo } = crew.orders;
      let detour = o !== null && otherNeedKg() >= sackKg * 2;
      v.at = null;
      if (sellTo !== "granja" || farm.region !== "valley") {
        // Con la cosecha guardada solo salen los pedidos: van primero en la lista
        const aboard = loose.filter(rides), { left } = moveCrates(aboard.map((c) => ({ ...c, id: `${c.id}>` })), v.cargo.crates, Math.min(roomIn(id, v), sellTo === "hold" ? planned.due : Infinity), newId), stay = [...kept, ...loose.filter((c) => !rides(c)), ...left.map((c) => ({ ...c, id: c.id.replace(">", "") }))];
        detour ||= aboard.some((c) => theirs.has(c.id));
        // Lo que no sube se queda en la granja de donde es
        farm.crates = [];
        moveCrates(stay.filter((c) => !theirs.has(c.id)).map((c) => ({ ...c, id: newId() })), farm.crates, Infinity, newId);
        if (o) { o.farm.crates = []; moveCrates(stay.filter((c) => theirs.has(c.id)).map((c) => ({ ...c, id: crateId(o.farm) })), o.farm.crates, Infinity, () => crateId(o.farm)); }
        for (const c of v.cargo.crates) if (c.id.includes(">")) c.id = newId();
      }
      leg(id, kmToCity + (detour ? DETOUR_KM : 0));
      return { capital: capitalPays(id, v), detour };
    },
    errands(id: string, worker: Worker, slip: boolean, far: boolean) {
      const v = travel.owned[id], def = getVehicle(id), done: Errand[] = [], stay = (rules.haul.cityMinutes + (far ? city.capital.outMinutes + city.capital.backMinutes + 60 : 0)) / 60;
      if (!v || !def) return done;
      if (far) {
        const cost = Math.min(world.moneyCents, Math.round(city.capital.toll * 100));
        changeMoney(-cost, "vehicle");
        // Carga en San Jacinto antes de tomar la carretera
        const need = Math.max(0, Math.min(def.tankL, (2 * city.capital.km) / (def.kmPerLiter ?? 1) * 1.3 + 12) - v.fuelL), cents = Math.round(Math.min(world.moneyCents, need * economy.fuelPricePerLiter * 100));
        if (cents > 0) { changeMoney(-cents, "vehicle"); v.fuelL += cents / (economy.fuelPricePerLiter * 100); }
        leg(id, 2 * city.capital.km);
      }
      for (const c of [...commerce.contracts]) {
        const client = clientOf(c.clientId), at = client && buyerOf(client.at), picked = pickForContract(c, v.cargo.crates);
        if (!client || !at || !picked || !isOpen(c) || !open(at.hours, stay) || at.id === "fonda" || (at.id === "capital" && !far)) continue;
        v.cargo.crates = picked.left;
        const cents = Math.round(c.kg * c.centsPerKg), finished = recordDelivery(commerce, c);
        settleSale(cents, c.kg, "pedidos");
        delivered(client.id, cents, finished);
        done.push({ kind: "delivered", kg: c.kg, cents });
      }
      if (crew.orders.sellTo === "best") {
        const { stall } = commerce;
        if (stall && !slip && !far && open(marketDef.stall.hours)) {
          const fresh = v.cargo.crates.filter((c) => !c.sick && !c.form && c.freshness > 0.6), others = v.cargo.crates.filter((c) => !fresh.includes(c));
          v.cargo.crates = [...others, ...moveCrates(fresh, stall.crates, Math.max(0, Math.min(rules.haul.stallKg, marketDef.stall.capacityKg) - stallKg(stall)), newId).left];
        }
        const skill = worker.skills.driving ?? 0, [low, high] = rules.craft.bargain, bargain = low + (high - low) * skill, rounds = !slip && skill >= rules.haul.splitSkill ? 5 : 1;
        const farSale = far && capital ? sell(v, bargain, 1, [capital], "capital_sale") : null, sale = sell(v, bargain, rounds, inCity.filter((b) => open(b.hours, stay) && (!slip || b.id === "ciudad")), "city_sale");
        if (farSale) done.push(farSale);
        if (sale) done.push(sale);
      }
      if (open(city.fuelHours, stay) && v.fuelL < def.tankL * 0.8) {
        const liters = Math.min(def.tankL - v.fuelL, Math.max(0, world.moneyCents) / (economy.fuelPricePerLiter * 100)), cents = Math.floor(liters * economy.fuelPricePerLiter * 100);
        if (cents > 0) { changeMoney(-cents, "vehicle"); v.fuelL += liters; }
      }
      const repair = serviceCents(def, v);
      if (v.condition < rules.haul.serviceBelow && open(city.hours, stay) && budget() > repair) { changeMoney(-repair, "vehicle"); v.condition = 1; done.push({ kind: "serviced", kg: 0, cents: repair }); }
      if (!slip && !def.liveWell && open(city.hours, stay)) {
        const want = Math.floor(Math.min(Math.max(0, Math.min(feedTargetKg(crew, farm, now()), feedCapacityKg()) - farm.storeKg) + otherNeedKg() - v.cargo.sacks * sackKg, roomIn(id, v)) / sackKg + 1e-6), { bulkSacks, bulkPrice } = city.feed;
        const bulk = Math.min(want, Math.floor(budget() / (bulkPrice * 100))), sacks = bulk >= bulkSacks ? bulk : Math.min(want, bulkSacks - 1, Math.floor(budget() / (economy.feed.sackPrice * 100)));
        if (sacks > 0) { const cents = sacks * (sacks >= bulkSacks ? bulkPrice : economy.feed.sackPrice) * 100; changeMoney(-cents, "purchase"); v.cargo.sacks += sacks; done.push({ kind: "bought_feed", kg: sacks * sackKg, cents }); }
      }
      leg(id);
      return done;
    },
    comeBack(id: string) {
      const v = travel.owned[id];
      if (!v) return;
      const o = other(), drop = o ? Math.min(v.cargo.sacks, Math.floor(otherNeedKg() / sackKg + 1e-6)) : 0;
      if (o && drop > 0) { v.cargo.sacks -= drop; o.farm.storeKg += drop * sackKg; }
      const sacks = Math.min(v.cargo.sacks, Math.max(0, Math.floor((feedCapacityKg() - farm.storeKg) / sackKg + 1e-6)));
      v.cargo.sacks -= sacks;
      farm.storeKg += sacks * sackKg;
      moveCrates(v.cargo.crates, farm.crates, Infinity, newId);
      v.cargo.crates = [];
      v.at = null;
      v.base = farm.region;
    },
  };
}
