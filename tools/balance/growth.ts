import { company as companyDef, economy, farm as farmDef, market, ponds as pondDefs, vehicles as vehicleDefs } from "@aqua/content";
import type { RegionId, RoleId } from "@aqua/content";
import type { Simulation } from "@aqua/sim";
import { prepare, raiseWages, signGoodOffers } from "./expansion.ts";
import type { Setup } from "./expansion.ts";

/**
 * Tres dueños parten de la misma granja del día 60 y crecen por caminos distintos, comprando con los
 * comandos reales del juego. Mide cuándo llega cada compra y si algún camino deja atrás a los demás.
 */
const START_DAY = 60, SEEDS = 8;
type Step = `site:${string}` | `vehicle:${string}` | `work:${string}` | `hire:${RoleId}` | `move:${RoleId}` | `carry:${string}` | "level" | "highlands" | "seal";
export interface Path { readonly name: string; readonly steps: readonly Step[] }

/** Abrir la sierra: concesión, primer canal, camión para bajar la trucha y, al final, quien la atienda. */
const openSierra: readonly Step[] = ["highlands", "site:race_c", "hire:helper", "move:helper", "site:race_d", "vehicle:truck", "carry:truck", "hire:driver", "move:driver", "work:smokehouse", "site:race_a", "site:race_b", "hire:technician", "move:technician", "work:sierra_cold"];
/** Arrancar barato: el chofer del valle pasa también por la sierra hasta que haya otro camión. */
const pickupSierra: readonly Step[] = ["highlands", "site:race_c", "hire:helper", "move:helper", "site:race_d", "work:smokehouse", "site:race_a", "site:race_b", "hire:technician", "move:technician", "work:sierra_cold"];
const plain: readonly Step[] = ["site:site_plain", "hire:helper"], last: readonly Step[] = ["level", "vehicle:livehaul", "carry:livehaul"];
export const paths: readonly Path[] = [
  { name: "Primero el valle", steps: ["level", "work:silo", "work:coldroom", ...plain, "work:plant", "level", "vehicle:reefer", ...openSierra, "seal", ...last] },
  { name: "Primero la sierra", steps: ["level", "work:silo", "level", ...pickupSierra, "work:coldroom", ...plain, "work:plant", "vehicle:truck", "carry:truck", "hire:driver", "move:driver", "vehicle:reefer", "seal", "level", "vehicle:livehaul", "carry:livehaul"] },
  { name: "Primero el comercio", steps: ["level", "work:coldroom", "work:plant", "level", "seal", "vehicle:reefer", "work:silo", ...plain, ...openSierra, ...last] },
];

/** Días de gasto corriente que un dueño prudente deja en la caja antes de invertir. */
const RUNWAY_DAYS = 7;
/** Salarios, alimento, luz y pagos de un día normal, en pesos. */
function runningCost(sim: Simulation): number {
  const { ledger, date } = sim.snapshot(), days = ledger.days.filter((d) => d.day >= date.day - 12 && d.day < date.day);
  return days.reduce((sum, { costs }) => sum + (costs.wages ?? 0) + (costs.purchase ?? 0) + (costs.upkeep ?? 0) + (costs.loan ?? 0), 0) / 100 / Math.max(1, days.length);
}

export interface Growth { readonly reached: Readonly<Partial<Record<string, number>>>; readonly wealth: readonly number[]; readonly low: number }

const cost = (step: Step, sim: Simulation): number => {
  const [kind, id = ""] = step.split(":");
  if (kind === "site") return pondDefs.find((p) => p.id === farmDef.sites.find((s) => s.id === id)?.pondId)?.price ?? 0;
  if (kind === "vehicle") return vehicleDefs.find((v) => v.id === id)?.price ?? 0;
  if (kind === "work") return market.upgrades.find((u) => u.id === id)?.price ?? 0;
  if (kind === "highlands") return economy.regionLicense;
  if (kind === "seal") return companyDef.seal.price;
  return kind === "level" ? (sim.snapshot().commerce.company.next?.priceCents ?? 0) / 100 : 0;
};

function attempt(step: Step, sim: Simulation): boolean {
  const [kind, id = ""] = step.split(":"), s = sim.snapshot();
  switch (kind) {
    case "site": {
      if (!sim.dispatch("farm.build", { siteId: id }).ok) return false;
      const region: RegionId = id.startsWith("race") ? "highlands" : "valley", orders = region === "valley" ? s.crew.orders : s.sierra.crew.orders;
      return sim.dispatch("crew.setOrders", { region, restock: { ...orders.restock, [id]: region === "valley" ? "catfish" : "trout" } }).ok;
    }
    case "vehicle": return sim.dispatch("vehicle.buy", { vehicleId: id, at: { x: 0, z: 0, yaw: 0 } }).ok;
    case "carry": return sim.dispatch("vehicle.tow", { vehicleId: id, to: "highlands" }).ok;
    case "work": return sim.dispatch("city.order", { upgradeId: id }).ok;
    case "hire": { const who = s.crew.board.find((c) => c.role === id); if (!who) { if (!s.crew.advertised) sim.dispatch("crew.advertise", {}); return false; } return sim.dispatch("crew.hire", { candidateId: who.id }).ok; }
    case "move": { const who = s.crew.workers.filter((w) => w.role === id).at(-1); return who !== undefined && sim.dispatch("crew.assign", { workerId: who.id, region: "highlands" }).ok; }
    case "highlands": return sim.dispatch("company.openHighlands", {}).ok;
    case "seal": return sim.dispatch("company.seal", {}).ok;
    default: return sim.dispatch("company.upgrade", {}).ok;
  }
}

/** El dinero más lo invertido a precio de compra. */
export function grow(path: Path, seed: number, days: number): Growth {
  const team: readonly RoleId[] = ["helper", "technician", "driver", "manager"], setup: Setup = { name: "", valley: 4, sierra: 0, team, vehicles: ["pickup"] }, sim = prepare(setup, seed, { moneyCents: 400_000, level: 0, delivered: 3 });
  const reached: Record<string, number> = {}, wealth: number[] = [], owned = { valley: 4, sierra: 0, vehicles: ["pickup"] as string[], upgrades: [] as string[] };
  let next = 0, invested = 0, low = Infinity;
  for (let day = 0; day < days; day++) {
    while (sim.snapshot().date.hour < 9) sim.advance(0.5);
    signGoodOffers({ ...setup, valley: owned.valley, sierra: owned.sierra, vehicles: owned.vehicles as Setup["vehicles"], upgrades: owned.upgrades }, sim);
    raiseWages(sim);
    // Con la caja en apuros pide prestado, si la caja popular le presta
    if (sim.snapshot().moneyCents < 150_000) for (const amount of [15000, 5000]) sim.dispatch("company.borrow", { amount });
    for (let i = 0; i < 4; i++) {
      const step = path.steps[next];
      if (step === undefined) break;
      const price = cost(step, sim);
      // Guarda para salarios y alimento; un estanque nuevo pide además sus crías y su engorda
      const reserve = Math.max(4500, RUNWAY_DAYS * runningCost(sim)) + (step.startsWith("site") ? price * 0.35 : 0);
      if (sim.snapshot().moneyCents / 100 < price + (price > 0 || step.startsWith("hire") ? reserve : 0) || !attempt(step, sim)) break;
      invested += price;
      const [kind, id = ""] = step.split(":");
      if (kind === "site") { if (id.startsWith("race")) owned.sierra++; else owned.valley++; }
      if (kind === "vehicle") owned.vehicles.push(id);
      if (kind === "work") owned.upgrades.push(id);
      reached[step === "level" ? `level${sim.snapshot().commerce.company.level}` : step] ??= START_DAY + day;
      next++;
    }
    if (next === path.steps.length) reached["todo"] ??= START_DAY + day;
    sim.dispatch("time.sleep", {});
    low = Math.min(low, sim.snapshot().moneyCents / 100);
    wealth.push(sim.snapshot().moneyCents / 100 + invested - (sim.snapshot().commerce.company.loan?.owedCents ?? 0) / 100);
  }
  return { reached, wealth, low };
}

const median = (list: readonly number[]): number => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? Number.NaN;
if (process.argv[1]?.endsWith("growth.ts")) {
  const only = process.argv[2], DAYS = 240;
  for (const path of paths) {
    if (only !== undefined && !path.name.includes(only)) continue;
    const runs = Array.from({ length: SEEDS }, (_, i) => grow(path, i + 1, DAYS)), keys = [...new Set(path.steps.map((s) => (s === "level" ? "level1" : s)))].filter((k) => !k.startsWith("hire") && !k.startsWith("move") && !k.startsWith("carry"));
    console.log(`\n${path.name}: patrimonio ${[120, 180, 240, 300].map((d) => `día ${d} $${Math.round(median(runs.map((r) => r.wealth[d - START_DAY - 1] ?? 0))).toLocaleString("es-MX")}`).join(", ")}; caja más baja $${Math.round(Math.min(...runs.map((r) => r.low)))}`);
    console.log("  " + [...keys, "level2", "level3", "todo"].map((k) => [k, median(runs.map((r) => r.reached[k] ?? 999))] as const).sort((a, b) => a[1] - b[1]).map(([k, d]) => `${k.split(":").at(-1)} ${d === 999 ? "nunca" : d}`).join(", "));
  }
}
