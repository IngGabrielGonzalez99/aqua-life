import { play } from "./player.ts";
import type { Milestone, PlayerProfile } from "./player.ts";

const RUNS = 200;
const DAYS = 300;
const profiles: readonly PlayerProfile[] = [
  { name: "Constante", diligence: 0.9, hookRate: 0.65, feeding: 1, farms: true },
  { name: "Casual", diligence: 0.55, hookRate: 0.5, feeding: 0.85, farms: true },
  { name: "Solo pesca", diligence: 0.9, hookRate: 0.65, feeding: 1, farms: false },
  { name: "Alimenta de más (+50 %)", diligence: 0.9, hookRate: 0.65, feeding: 1.5, farms: true },
  { name: "Descuida el alimento", diligence: 0.9, hookRate: 0.65, feeding: 0.2, farms: true },
];
const order: readonly Milestone[] = ["pond", "harvest", "motorcycle", "helper", "mediumPond", "pickup", "fiveponds", "truck", "region"];

const quantile = (sorted: readonly number[], q: number): number => sorted[Math.floor(q * (sorted.length - 1))] ?? Number.NaN;

for (const profile of profiles) {
  const runs = Array.from({ length: RUNS }, (_, seed) => play(profile, seed + 1, DAYS));
  console.log(`\n${profile.name}: ${RUNS} partidas de ${DAYS} días`);
  for (const m of order) {
    const reached = runs.flatMap((r) => r.milestones[m] ?? []).sort((a, b) => a - b);
    if (reached.length === 0) { console.log(`  ${m.padEnd(11)} nunca`); continue; }
    console.log(`  ${m.padEnd(11)} día ${quantile(reached, 0.5)} (${quantile(reached, 0.1)} a ${quantile(reached, 0.9)}), ${Math.round((100 * reached.length) / RUNS)} % de partidas`);
  }
  for (const day of [30, 60, 120, 200, DAYS]) {
    const cash = runs.map((r) => r.wealthByDay[day - 1] ?? 0).sort((a, b) => a - b);
    console.log(`  patrimonio día ${day}: $${Math.round(quantile(cash, 0.5)).toLocaleString("es-MX")}`);
  }
  const mortality = runs.reduce((s, r) => s + r.fishDied, 0) / Math.max(1, runs.reduce((s, r) => s + r.fishStocked, 0));
  console.log(`  mortalidad ${(100 * mortality).toFixed(1)} %, partidas con caja negativa: ${runs.filter((r) => r.minCash < 0).length}, cosechas de emergencia por partida: ${(runs.reduce((s, r) => s + r.rescues, 0) / RUNS).toFixed(1)}`);
}
