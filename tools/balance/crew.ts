import { crew as rules, economy } from "@aqua/content";
import type { RoleId } from "@aqua/content";
import { createSimulation } from "@aqua/sim";
import type { SaveFile } from "@aqua/sim";

/**
 * Deja una granja real en manos del personal, sin jugador, y mide cuánto gana al día.
 * Usa la simulación completa: si aquí un equipo pierde dinero, en el juego también.
 */
const WARMUP = 12, DAYS = 36, SEEDS = 40, DAY = 24 * 60;
const PONDS = ["site_old", "site_north", "site_east", "site_south"], COUNTS = [130, 190, 190, 600], PLANS = ["tilapia", "carp", "catfish", "tilapia"];
interface Case { readonly name: string; readonly ponds: number; readonly team: readonly RoleId[]; readonly vehicle: "motorcycle" | "pickup" | null; readonly skill: number }
interface Draft { moneyCents: number; farm: { storeKg: number; ponds: Record<string, object> }; travel: { owned: Record<string, object> }; crew: { workers: object[]; orders: { restock: Record<string, string> } } }
interface CrewRun { readonly perDay: number; readonly sales: number; readonly wages: number; readonly other: number; readonly mistakes: number; readonly harvests: number; readonly quits: number }

function runCrew({ ponds, team, vehicle, skill }: Case, seed: number): CrewRun {
  const save = structuredClone(createSimulation({ seed }).save()) as unknown as { state: Draft }, { state } = save;
  state.moneyCents = 1_000_000;
  state.farm.storeKg = 200;
  PONDS.slice(0, ponds).forEach((id, i) => {
    const count = COUNTS[i] ?? 100;
    state.farm.ponds[id] = { startedAt: 0, readyAt: 0, tempC: 26, pollution: 0.05, speciesId: "tilapia", count, avgG: 60 + 110 * i, stress: 0.05, stocked: count, stockedAt: 0, gutKg: 0, feedKg: 0, sick: 0, treatedUntil: 0, deadCount: 0, deadKg: 0, aerator: false, feeder: null, exchangedAt: -DAY, costCents: 0 };
    state.crew.orders.restock[id] = PLANS[i] ?? "same";
  });
  if (vehicle) state.travel.owned[vehicle] = { fuelL: 6, condition: 1, km: 0, at: null, base: "valley", cargo: { sacks: 0, gear: {}, crates: [], fry: null } };
  state.crew.workers = team.map((role, i) => ({
    id: `p${i}`, name: `Persona ${i}`, bun: false, look: i, role, trait: "steady", skills: { field: skill, water: skill, packing: skill, driving: skill, command: skill }, pace: 1, care: 0.6,
    wage: Math.round((economy.workerDailyWage[role] * (rules.wage.base + rules.wage.perSkill * skill)) / 5) * 5, shift: "morning", resting: false, tasks: rules.roles.find((r) => r.id === role)?.tasks ?? [],
    mood: 0.75, daysWorked: 0, hiredDay: 0, guidedUntil: 0, lateUntil: 0, workedToday: false, unpaidDays: 0, job: null, done: 0, mistakes: 0,
  }));
  const sim = createSimulation({ save: save as unknown as SaveFile });
  let harvests = 0, quits = 0;
  sim.on("crew.report", (e) => { if (e.kind === "harvested") harvests++; });
  sim.on("crew.quit", () => { quits++; });
  for (let i = 0; i < WARMUP; i++) sim.dispatch("time.sleep", {});
  const start = sim.snapshot().moneyCents, from = sim.snapshot().date.day;
  for (let i = 0; i < DAYS; i++) sim.dispatch("time.sleep", {});
  const { moneyCents, crew, ledger } = sim.snapshot(), rows = ledger.days.filter((d) => d.day >= from);
  const total = (values: Readonly<Record<string, number>>): number => Object.values(values).reduce((a, b) => a + b, 0), daily = (cents: number): number => cents / 100 / DAYS;
  const wages = daily(rows.reduce((n, d) => n + (d.costs.wages ?? 0), 0));
  return {
    perDay: daily(moneyCents - start), sales: daily(rows.reduce((n, d) => n + total(d.sales), 0)), wages, other: daily(rows.reduce((n, d) => n + total(d.costs as Record<string, number>), 0)) - wages,
    mistakes: crew.workers.reduce((n, w) => n + w.mistakes, 0) / (WARMUP + DAYS), harvests, quits,
  };
}

const FULL: readonly RoleId[] = ["helper", "technician", "driver", "manager"];
const cases: readonly Case[] = [
  { name: "2 estanques, ayudante y encargado", ponds: 2, team: ["helper", "manager"], vehicle: null, skill: 0.45 },
  { name: "3 estanques, ayudante y encargado", ponds: 3, team: ["helper", "manager"], vehicle: null, skill: 0.45 },
  { name: "3 estanques, ayudante y chofer con moto", ponds: 3, team: ["helper", "driver"], vehicle: "motorcycle", skill: 0.45 },
  { name: "3 estanques, ayudante y chofer con camioneta", ponds: 3, team: ["helper", "driver"], vehicle: "pickup", skill: 0.45 },
  { name: "4 estanques, ayudante y chofer", ponds: 4, team: ["helper", "driver"], vehicle: "pickup", skill: 0.45 },
  { name: "4 estanques, los cuatro puestos", ponds: 4, team: FULL, vehicle: "pickup", skill: 0.45 },
  { name: "4 estanques, equipo novato", ponds: 4, team: FULL, vehicle: "pickup", skill: 0.2 },
  { name: "4 estanques, equipo experto", ponds: 4, team: FULL, vehicle: "pickup", skill: 0.85 },
];
for (const c of cases) {
  const runs = Array.from({ length: SEEDS }, (_, i) => runCrew(c, i + 1)), mean = (pick: (r: CrewRun) => number): number => runs.reduce((n, r) => n + pick(r), 0) / SEEDS, money = (v: number): string => `$${Math.round(v).toLocaleString("es-MX")}`;
  console.log(`${c.name}: ${money(mean((r) => r.perDay))} al día (ventas ${money(mean((r) => r.sales))}, salarios ${money(mean((r) => r.wages))}, lo demás ${money(mean((r) => r.other))}), ${mean((r) => r.mistakes).toFixed(2)} errores al día, ${mean((r) => r.harvests).toFixed(1)} cosechas en ${WARMUP + DAYS} días, ${mean((r) => r.quits).toFixed(1)} renuncias`);
}
