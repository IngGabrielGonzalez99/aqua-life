import { describe, expect, it } from "vitest";
import { play } from "../../../tools/balance/player.ts";
import type { PlayerProfile } from "../../../tools/balance/player.ts";

const steady: PlayerProfile = { name: "Constante", diligence: 0.9, hookRate: 0.65, feeding: 1, farms: true };
const seeds = Array.from({ length: 30 }, (_, i) => i + 1);
const runs = (over: Partial<PlayerProfile>, days: number) => seeds.map((seed) => play({ ...steady, ...over }, seed, days));
const median = (values: number[]): number => values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;
const wealth = (over: Partial<PlayerProfile>, days: number) => median(runs(over, days).map((r) => r.wealthByDay[days - 1] ?? 0));

// Protege las promesas del diseño: si un cambio de precios rompe el ritmo, falla aquí y no en manos del jugador.
describe("equilibrio económico", () => {
  it("la primera cosecha llega entre los días 11 y 18", () => {
    const day = median(runs({}, 60).map((r) => r.milestones.harvest ?? 999));
    expect(day).toBeGreaterThanOrEqual(11);
    expect(day).toBeLessThanOrEqual(18);
  });

  it("un jugador constante nunca se queda en números rojos", () => {
    for (const run of runs({}, 200)) expect(run.minCash).toBeGreaterThanOrEqual(0);
  });

  it("invertir supera con claridad a solo pescar", () => {
    expect(wealth({}, 120)).toBeGreaterThan(2 * wealth({ farms: false }, 120));
  });

  it("alimentar de más o de menos sale caro", () => {
    const good = wealth({}, 120);
    expect(wealth({ feeding: 1.5 }, 120)).toBeLessThan(good / 2);
    expect(wealth({ feeding: 0.2 }, 120)).toBeLessThan(good / 2);
  });

  it("la misma semilla produce la misma partida", () => {
    expect(play(steady, 5, 50)).toEqual(play(steady, 5, 50));
  });
});
