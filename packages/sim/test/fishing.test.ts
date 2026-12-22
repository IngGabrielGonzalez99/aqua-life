import { describe, expect, it } from "vitest";
import { fishing, items, species } from "@aqua/content";
import type { BaitDef, RodDef } from "@aqua/content";
import { biteWeight, createRng, rollFish, startFight, stepFight } from "@aqua/sim";
import type { BiteContext, FightOutcome } from "@aqua/sim";

const rods = items.filter((i): i is RodDef => i.kind === "rod");
const basic = rods[0] as RodDef;
const carbon = rods[2] as RodDef;
type Hand = (tension: number, running: boolean) => boolean;
const skilled = (): Hand => { let pull = true; return (t) => (pull = pull ? t < 0.8 : t < 0.45); };

function fight(strength: number, rod: RodDef, hand: Hand, seed: number): { outcome: FightOutcome; seconds: number } {
  const rng = createRng(seed);
  let state = startFight(9);
  for (let t = 0; t < 120; t += 1 / 30) {
    const step = stepFight(state, hand(state.tension, state.running), strength, rod, 9, 1 / 30, rng);
    if (step.outcome !== "fighting") return { outcome: step.outcome, seconds: t };
    state = step.state;
  }
  return { outcome: "fighting", seconds: 120 };
}
function rate(strength: number, rod: RodDef, hand: () => Hand): { landed: number; seconds: number } {
  const all = Array.from({ length: 200 }, (_, i) => fight(strength, rod, hand(), i + 1));
  return { landed: all.filter((f) => f.outcome === "landed").length / 200, seconds: all.reduce((s, f) => s + f.seconds, 0) / 200 };
}

describe("forcejeo", () => {
  it("quien dosifica la tensión saca casi todo lo que su caña aguanta", () => {
    expect(rate(0.22, basic, skilled).landed).toBeGreaterThan(0.95);
    expect(rate(0.55, basic, skilled).landed).toBeGreaterThan(0.85);
    expect(rate(0.9, carbon, skilled).landed).toBeGreaterThan(0.85);
  });
  it("tirar siempre rompe la línea con un pez fuerte y soltar siempre lo deja ir", () => {
    expect(rate(0.75, basic, () => () => true).landed).toBeLessThan(0.1);
    expect(rate(0.4, basic, () => () => false).landed).toBe(0);
  });
  it("dura entre unos segundos y menos de un minuto, y una caña mejor acorta la pelea", () => {
    const small = rate(0.22, basic, skilled).seconds;
    const big = rate(0.65, basic, skilled).seconds;
    expect(small).toBeGreaterThan(2.5);
    expect(big).toBeGreaterThan(small * 1.5);
    expect(big).toBeLessThan(45);
    expect(rate(0.65, carbon, skilled).seconds).toBeLessThan(big);
  });
});

describe("picada", () => {
  const noon: BiteContext = { depthM: 1.5, hour: 12, weather: "clear", bait: null };
  it("la hora, la lluvia, la profundidad y la carnada cambian qué pica", () => {
    const w = (id: string, c: Partial<BiteContext> = {}) => biteWeight(id, { ...noon, ...c }, fishing);
    const worm = items.find((i): i is BaitDef => i.id === "bait_worm") ?? null;
    expect(w("catfish", { hour: 23 })).toBeGreaterThan(w("catfish"));
    expect(w("catfish", { hour: 2 })).toBeGreaterThan(w("catfish"));
    expect(w("catfish", { weather: "rain" })).toBeGreaterThan(w("catfish"));
    expect(w("catfish", { depthM: 0.4 })).toBe(0);
    expect(w("catfish", { bait: worm })).toBeGreaterThan(w("catfish"));
  });
  it("respeta el peso posible de cada especie y en la orilla no sale pejelagarto", () => {
    const rng = createRng(3);
    for (let i = 0; i < 500; i++) {
      const fish = rollFish(species, { ...noon, depthM: 0.5, hour: 19 }, fishing, rng);
      const def = species.find((s) => s.id === fish?.speciesId);
      expect(fish?.speciesId).not.toBe("gar");
      expect(fish?.weightKg).toBeGreaterThanOrEqual(def?.wildWeightKg[0] ?? 99);
      expect(fish?.weightKg).toBeLessThanOrEqual(def?.wildWeightKg[1] ?? 0);
    }
  });
});
