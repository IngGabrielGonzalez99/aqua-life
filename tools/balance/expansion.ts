import { crew as rules, economy, farm as farmDef, market, ponds as pondDefs, species, vehicles as vehicleDefs } from "@aqua/content";
import type { RegionId, RoleId } from "@aqua/content";
import { createSimulation, parseGoods } from "@aqua/sim";
import type { OfferView, SaveFile, Simulation } from "@aqua/sim";

/**
 * El tramo final con la simulación completa y todo delegado al personal: cuánto gana cada camino,
 * en cuánto se paga y si alguno hace inútiles a los demás.
 */
const DAY = 24 * 60, WARMUP = 14, DAYS = 48, SEEDS = 12;
const VALLEY = ["site_old", "site_north", "site_east", "site_south", "site_plain"], SIERRA = ["race_a", "race_b", "race_c", "race_d"];
const SPECIES: Readonly<Record<string, string>> = { site_old: "tilapia", site_north: "carp", site_east: "catfish", site_south: "tilapia", site_plain: "catfish" };
type Truck = "pickup" | "truck" | "reefer" | "livehaul";
export interface Setup {
  readonly name: string;
  readonly valley: number;
  readonly sierra: number;
  readonly team: readonly RoleId[];
  readonly sierraTeam?: readonly RoleId[];
  readonly vehicles: readonly Truck[];
  readonly sierraVehicles?: readonly Truck[];
  readonly upgrades?: readonly string[];
  readonly seal?: boolean;
  readonly process?: boolean;
}
interface CrewDraft { workers: object[]; orders: { restock: Record<string, string>; process: boolean } }
interface FarmDraft { storeKg: number; ponds: Record<string, object> }
interface Draft {
  moneyCents: number;
  farm: FarmDraft;
  sierra: FarmDraft;
  travel: { owned: Record<string, object> };
  crew: CrewDraft;
  sierraCrew: CrewDraft;
  commerce: { delivered: number; upgrades: Record<string, number>; company: { level: number; highlands: boolean; seal: object | null } };
}

let nextId = 0;
const worker = (role: RoleId, skill = 0.5): object => ({
  id: `p${nextId}`, name: `Persona ${nextId++}`, bun: false, look: 1, role, trait: "steady", skills: { field: skill, water: skill, packing: skill, driving: skill, command: skill }, pace: 1, care: 0.6,
  wage: Math.round((economy.workerDailyWage[role] * (rules.wage.base + rules.wage.perSkill * skill)) / 5) * 5, shift: "morning", resting: false, tasks: rules.roles.find((r) => r.id === role)?.tasks ?? [],
  mood: 0.75, daysWorked: 0, hiredDay: 0, guidedUntil: 0, lateUntil: 0, workedToday: false, unpaidDays: 0, job: null, done: 0, mistakes: 0,
});
const pond = (speciesId: string, count: number, avgG: number, tempC: number): object => ({
  startedAt: 0, readyAt: 0, tempC, pollution: 0.05, speciesId, count, avgG, stress: 0.05, stocked: count, stockedAt: 0, gutKg: 0, feedKg: 0, sick: 0, treatedUntil: 0, deadCount: 0, deadKg: 0, aerator: false, feeder: null, exchangedAt: -DAY, costCents: 0,
});
const areaOf = (id: string): number => pondDefs.find((p) => p.id === farmDef.sites.find((k) => k.id === id)?.pondId)?.areaM2 ?? 0;

export interface Opening { readonly moneyCents: number; readonly level: number; readonly delivered: number }
export function prepare(s: Setup, seed: number, opening: Opening = { moneyCents: 5_000_000, level: 3, delivered: 20 }): Simulation {
  const save = structuredClone(createSimulation({ seed }).save()) as unknown as { state: Draft }, { state } = save;
  state.moneyCents = opening.moneyCents;
  state.farm.storeKg = state.sierra.storeKg = 250;
  VALLEY.slice(0, s.valley).forEach((id, i) => {
    const sp = SPECIES[id] ?? "tilapia";
    state.farm.ponds[id] = pond(sp, Math.floor(areaOf(id) * (sp === "carp" ? 1.9 : 2.85)), 60 + 90 * i, 26);
    state.crew.orders.restock[id] = sp;
  });
  SIERRA.slice(0, s.sierra).forEach((id, i) => {
    state.sierra.ponds[id] = pond("trout", Math.floor(areaOf(id) * 5.7), 40 + 70 * i, 14);
    state.sierraCrew.orders.restock[id] = "trout";
  });
  const own = (list: readonly Truck[], base: RegionId): void => {
    for (const id of list) state.travel.owned[id] = { fuelL: 40, condition: 1, km: 0, at: null, base, cargo: { sacks: 0, gear: {}, crates: [], fry: null } };
  };
  own(s.vehicles, "valley");
  own(s.sierraVehicles ?? [], "highlands");
  state.crew.workers = s.team.map((r) => worker(r));
  state.sierraCrew.workers = (s.sierraTeam ?? []).map((r) => worker(r));
  state.crew.orders.process = state.sierraCrew.orders.process = s.process ?? true;
  for (const id of s.upgrades ?? []) state.commerce.upgrades[id] = 0;
  state.commerce.delivered = opening.delivered;
  state.commerce.company = { ...state.commerce.company, level: opening.level, highlands: s.sierra > 0, seal: s.seal ? { nextAudit: 8, strikes: 0, last: null } : null };
  return createSimulation({ save: save as unknown as SaveFile });
}

/** Un dueño sensato: solo firma lo que su granja produce de sobra y su gente puede entregar. */
function worthSigning(s: Setup, sim: Simulation, o: OfferView): boolean {
  const { speciesId, form } = parseGoods(o.speciesId), mine = [...VALLEY.slice(0, s.valley).map((id) => [SPECIES[id], id, 2.85, 11] as const), ...SIERRA.slice(0, s.sierra).map((id) => ["trout", id, 5.7, 17] as const)];
  const perDay = mine.filter(([sp]) => sp === speciesId).reduce((sum, [sp, id, density, days]) => sum + (areaOf(id) * density * (species.find((k) => k.id === sp)?.farm?.harvestG ?? 0)) / 1000 / days, 0);
  const all = [...s.vehicles, ...(s.sierraVehicles ?? [])], far = all.some((v) => v !== "pickup"), works = form === undefined ? true : form === "live" ? all.includes("livehaul") : (s.upgrades ?? []).includes(form === "fillet" ? "plant" : "smokehouse");
  const raw = o.kg / (form ? market.forms[form].yield : 1), signed = sim.snapshot().commerce.contracts.filter((c) => parseGoods(c.speciesId).speciesId === speciesId).reduce((sum, c) => sum + c.kg / c.every, 0);
  return works && o.at !== "fonda" && (o.at !== "capital" || far) && raw / o.every + signed < perDay * 0.45;
}

export function signGoodOffers(s: Setup, sim: Simulation): void { for (const o of sim.market().offers) if (worthSigning(s, sim, o)) sim.dispatch("contract.sign", { offerId: o.id }); }

/** Paga lo justo a quien ya aprendió: así nadie se va. */
export function raiseWages(sim: Simulation): void {
  const { crew, sierra } = sim.snapshot();
  for (const w of [...crew.workers, ...sierra.crew.workers]) if (w.wage < w.fairWage * 0.92) sim.dispatch("crew.setWage", { workerId: w.id, wage: w.fairWage });
}

export interface Measure { readonly perDay: number; readonly spread: number; readonly costs: Readonly<Record<string, number>>; readonly sales: Readonly<Record<string, number>> }
export function measure(s: Setup, seeds = SEEDS): Measure {
  const costs: Record<string, number> = {}, sales: Record<string, number> = {}, results: number[] = [];
  const add = (to: Record<string, number>, from: Readonly<Record<string, number>>): void => { for (const [k, v] of Object.entries(from)) to[k] = (to[k] ?? 0) + v / 100 / DAYS / seeds; };
  for (let seed = 1; seed <= seeds; seed++) {
    const sim = prepare(s, seed), seen = new Set<number>();
    for (let i = 0; i < WARMUP; i++) sim.dispatch("time.sleep", {});
    const from = sim.snapshot().date.day, before = sim.snapshot().moneyCents;
    for (let i = 0; i < DAYS; i++) {
      signGoodOffers(s, sim);
      raiseWages(sim);
      sim.dispatch("time.sleep", {});
      if (i % 40 !== 39 && i !== DAYS - 1) continue;
      const { ledger, date } = sim.snapshot();
      for (const d of ledger.days) if (d.day >= from && d.day < date.day && !seen.has(d.day)) { seen.add(d.day); add(costs, d.costs as Readonly<Record<string, number>>); add(sales, d.sales); }
    }
    results.push((sim.snapshot().moneyCents - before) / 100 / DAYS);
  }
  const mean = results.reduce((a, b) => a + b, 0) / seeds;
  return { perDay: mean, costs, sales, spread: Math.sqrt(results.reduce((a, b) => a + (b - mean) ** 2, 0) / seeds) };
}

const BASE: readonly RoleId[] = ["helper", "technician", "driver", "manager"], BIG: readonly RoleId[] = ["helper", "helper", "technician", "driver", "manager"], HIGH: readonly RoleId[] = ["helper", "technician", "driver"];
const store = ["silo", "coldroom"] as const;
export const setups: readonly Setup[] = [
  { name: "Valle, 4 estanques y camioneta", valley: 4, sierra: 0, team: BASE, vehicles: ["pickup"], upgrades: store },
  { name: "Valle con estanque grande", valley: 5, sierra: 0, team: BIG, vehicles: ["pickup"], upgrades: store },
  { name: "Valle con camión", valley: 5, sierra: 0, team: BIG, vehicles: ["pickup", "truck"], upgrades: store },
  { name: "Valle con refrigerado", valley: 5, sierra: 0, team: BIG, vehicles: ["pickup", "reefer"], upgrades: store },
  { name: "Valle con fileteado", valley: 5, sierra: 0, team: BIG, vehicles: ["pickup"], upgrades: [...store, "plant"] },
  { name: "Valle con refrigerado y fileteado", valley: 5, sierra: 0, team: BIG, vehicles: ["pickup", "reefer"], upgrades: [...store, "plant"] },
  { name: "Valle con sello", valley: 5, sierra: 0, team: BIG, vehicles: ["pickup"], upgrades: store, seal: true },
  { name: "Sierra con camioneta", valley: 0, sierra: 4, team: [], sierraTeam: HIGH, vehicles: [], sierraVehicles: ["pickup"], upgrades: ["sierra_cold"] },
  { name: "Sierra con ahumadero", valley: 0, sierra: 4, team: [], sierraTeam: HIGH, vehicles: [], sierraVehicles: ["pickup"], upgrades: ["sierra_cold", "smokehouse"] },
  { name: "Sierra con refrigerado", valley: 0, sierra: 4, team: [], sierraTeam: HIGH, vehicles: [], sierraVehicles: ["reefer"], upgrades: ["sierra_cold"] },
  { name: "Sierra con peces vivos", valley: 0, sierra: 4, team: [], sierraTeam: HIGH, vehicles: [], sierraVehicles: ["pickup", "livehaul"], upgrades: ["sierra_cold"] },
  { name: "Las dos con todo", valley: 5, sierra: 4, team: BIG, sierraTeam: HIGH, vehicles: ["pickup", "reefer"], sierraVehicles: ["truck", "livehaul"], upgrades: [...store, "plant", "smokehouse", "sierra_cold"], seal: true },
];

const priceOf = (id: string): number =>
  vehicleDefs.find((v) => v.id === id)?.price ?? market.upgrades.find((u) => u.id === id)?.price ?? pondDefs.find((p) => p.id === farmDef.sites.find((s) => s.id === id)?.pondId)?.price ?? 0;
export const investedIn = (s: Setup): number =>
  [...VALLEY.slice(0, s.valley), ...SIERRA.slice(0, s.sierra), ...s.vehicles, ...(s.sierraVehicles ?? []), ...(s.upgrades ?? [])].reduce((sum, id) => sum + priceOf(id), 0) + (s.sierra > 0 ? economy.regionLicense : 0);

if (process.argv[1]?.endsWith("expansion.ts")) {
  const only = process.argv[2], money = (v: number): string => `$${Math.round(v).toLocaleString("es-MX")}`;
  const list = (r: Readonly<Record<string, number>>): string => Object.entries(r).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${Math.round(v)}`).join(", ");
  for (const s of setups) {
    if (only !== undefined && !s.name.includes(only)) continue;
    const { perDay, costs, sales, spread } = measure(s);
    console.log(`${s.name}: ${money(perDay)} al día (±${Math.round(spread)}), invertido ${money(investedIn(s))}\n   ventas: ${list(sales)}\n   gastos: ${list(costs)}`);
  }
}
