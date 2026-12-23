import { describe, expect, it } from "vitest";
import { economy, items, legends } from "@aqua/content";
import type { LegendDef, RodDef } from "@aqua/content";
import { createRng, createSimulation, isHere, newLegends, SAVE_VERSION, startFight, stepFight } from "@aqua/sim";
import type { SaveFile, Simulation, Weather } from "@aqua/sim";

const rods = items.filter((i): i is RodDef => i.kind === "rod"), DAY = 1440;
const find = (id: string): LegendDef => { const l = legends.find((k) => k.id === id); if (!l) throw new Error(id); return l; };
interface Raw { totalMinutes: number; weather: Weather; log: Record<string, { count: number; bestKg: number }>; bag: { rods: string[]; rodId: string; bar: (string | null)[]; baits: Record<string, number>; activeBait: string | null }; legends: ReturnType<typeof newLegends> }

/** Partida en un momento en que el legendario anda en sus aguas, con caña de carbono y la carnada que se diga. */
function meet(def: LegendDef, bait: string | null = def.bait, seed = 5): Simulation {
  const save = createSimulation({ seed }).save() as { version: number; state: Raw }, s = save.state, [weather] = def.weather;
  if (weather === undefined) throw new Error("sin clima");
  const day = Array.from({ length: 40 }, (_, d) => d).find((d) => isHere(s.legends, def, d * DAY + def.hours[0] * 60 + 5, weather));
  Object.assign(s, { totalMinutes: (day ?? 0) * DAY + def.hours[0] * 60 + 5, weather });
  Object.assign(s.bag, { rods: ["rod_basic", "rod_carbon"], rodId: "rod_carbon", bar: ["rod_carbon", null, null, null, null], held: 0, baits: bait ? { [bait]: 10 } : {}, activeBait: bait });
  return createSimulation({ save });
}
const cast = (sim: Simulation, def: LegendDef, depthM = 2.4): void => { expect(sim.dispatch("fishing.cast", { distanceM: 12, depthM, region: def.region, legendId: def.id }).ok).toBe(true); };
const seen = (sim: Simulation, id: string) => { const l = sim.snapshot().legends.find((k) => k.id === id); if (!l) throw new Error(id); return l; };
/** Pesca dosificando la tensión hasta que algo termine. */
function land(sim: Simulation): string {
  for (let i = 0; i < 3000 && sim.snapshot().fishing.phase === "waiting"; i++) sim.advance(1 / 30);
  if (sim.snapshot().fishing.phase !== "bite") return sim.snapshot().fishing.phase;
  sim.dispatch("fishing.hook", {});
  let pull = true;
  for (let i = 0; i < 9000; i++) {
    const f = sim.snapshot().fishing;
    if (f.phase !== "reeling") return f.phase;
    pull = pull ? f.tension < 0.8 : f.tension < 0.45;
    sim.dispatch("fishing.reel", { pulling: pull });
    sim.advance(1 / 30);
  }
  return "eterna";
}

describe("peces legendarios", () => {
  it("cada uno tiene su momento: nunca coinciden dos en las mismas aguas", () => {
    for (const region of ["valley", "highlands"] as const) for (let hour = 0; hour < 24; hour += 0.25) for (const weather of ["clear", "cloudy", "rain", "storm", "fog"] as const) {
      const out = legends.filter((l) => l.region === region && isHere(newLegends(3), { ...l, chance: 1 }, 5 * DAY + hour * 60, weather));
      expect(out.length, `${region} ${hour} ${weather}`).toBeLessThan(2);
    }
    for (const l of legends) expect(items.find((i) => i.id === l.bait)?.kind).toBe("bait");
  });

  it.each(legends)("$name sale con la frecuencia prometida y no cambia de opinión a media salida", (def) => {
    const s = newLegends(77), [weather] = def.weather as [Weather], days = Array.from({ length: 600 }, (_, d) => d), start = def.hours[0] * 60, span = ((def.hours[1] - def.hours[0] + 24) % 24) * 60;
    const out = days.filter((d) => isHere(s, def, d * DAY + start + 1, weather));
    expect(out.length / 600).toBeGreaterThan(def.chance - 0.08);
    expect(out.length / 600).toBeLessThan(def.chance + 0.08 );
    for (const d of days) expect(isHere(s, def, d * DAY + start + 1, weather)).toBe(isHere(s, def, d * DAY + start + span - 1, weather));
  });

  it.each(legends)("$name se saca con caña de carbono, cuesta más que un pez común y pide mejor caña que la de bambú", (def) => {
    // Una persona: reacciona con un cuarto de segundo de retraso y no siempre suelta en el mismo punto
    const run = (rod: RodDef, strength: number, grit: number) => Array.from({ length: 200 }, (_, seed) => {
      const rng = createRng(seed + 1), hand = createRng(seed + 999), past: number[] = [];
      let state = startFight(13), pull = true, high = 0.75, low = 0.42, t = 0;
      for (; t < 240; t += 1 / 30) {
        past.push(state.tension);
        const seenNow = past[Math.max(0, past.length - 9)] ?? 0;
        if (pull && seenNow > high) { pull = false; low = 0.3 + 0.2 * hand.next(); } else if (!pull && seenNow < low) { pull = true; high = 0.62 + 0.2 * hand.next(); }
        const step = stepFight(state, pull, strength, rod, 13, 1 / 30, rng, grit);
        state = step.state;
        if (step.outcome !== "fighting") return { t, won: step.outcome === "landed" };
      }
      return { t, won: false };
    });
    const [bamboo, , carbon] = rods as [RodDef, RodDef, RodDef], wins = (l: { won: boolean }[]): number => l.filter((f) => f.won).length / 200, mean = (l: { t: number }[]): number => l.reduce((n, f) => n + f.t, 0) / 200;
    const best = run(carbon, def.strength, def.grit);
    expect(wins(best)).toBeGreaterThan(0.85);
    expect(mean(best)).toBeGreaterThan(mean(run(carbon, 0.92, 1)) * 2);
    expect(mean(best)).toBeLessThan(75);
    expect(wins(run(bamboo, def.strength, def.grit))).toBeLessThan(0.8);
  });

  it("solo hace caso a su carnada y a su profundidad; si no, pica un pez común", () => {
    const def = find("goyo"), why: string[] = [];
    for (const [bait, depth] of [["bait_corn", 2.4], [null, 2.4], [def.bait, 1]] as const) {
      const sim = meet(def, bait);
      sim.on("legend.ignored", (e) => { why.push(e.why); });
      cast(sim, def, depth);
      expect(land(sim)).not.toBe("eterna");
      expect(seen(sim, "goyo").count).toBe(0);
    }
    expect(why).toEqual(["bait", "bait", "depth"]);
  });

  it("se saca, no cabe en la mochila, cobra su premio una vez y vuelve más grande después de descansar", () => {
    const def = find("abuela");
    let sim = meet(def);
    for (let seed = 5; seed < 40; seed++) { sim = meet(def, def.bait, seed); cast(sim, def); if (land(sim) === "landed") break; }
    const f = sim.snapshot().fishing;
    expect(f).toMatchObject({ phase: "landed", speciesId: "abuela", fits: false, legend: true });
    expect(sim.dispatch("fishing.resolve", { keep: true }).ok).toBe(false);
    expect(sim.dispatch("fishing.resolve", { keep: false }).ok).toBe(true);
    expect(sim.snapshot().log).toEqual({});
    expect(seen(sim, "abuela")).toMatchObject({ count: 1, owed: true, here: false, heard: false });
    const before = sim.snapshot().moneyCents, best = seen(sim, "abuela").bestKg;
    sim.dispatch("legend.talk", { teller: "chuy" });
    expect(sim.snapshot().moneyCents).toBe(before);
    for (let i = 0; i < 2; i++) sim.dispatch("legend.talk", { teller: "meche" });
    expect(sim.snapshot().moneyCents - before).toBe(def.prize * 100);
    expect(seen(sim, "abuela")).toMatchObject({ owed: false, heard: true });
    // Descansa una estación entera y al volver pesa más
    const save = sim.save() as { version: number; state: Raw }, rest = save.state.legends.away["abuela"] ?? 0;
    expect(rest - save.state.totalMinutes).toBeGreaterThan((def.restDays - 1) * DAY);
    expect(isHere(save.state.legends, def, save.state.totalMinutes + DAY, "fog")).toBe(false);
    const day = Array.from({ length: 60 }, (_, d) => 15 + d).find((d) => isHere(save.state.legends, def, d * DAY + 306, "fog")) ?? 0;
    for (let seed = 1; seed < 40; seed++) {
      const again = createSimulation({ save: { version: save.version, state: { ...save.state, rng: seed, totalMinutes: day * DAY + 306, weather: "fog" } } });
      cast(again, def);
      if (land(again) !== "landed") continue;
      expect(seen(again, "abuela").count).toBe(2);
      expect(seen(again, "abuela").bestKg).toBeGreaterThan(best);
      return;
    }
    throw new Error("no volvió a picar");
  });

  it("si se escapa o se corta la pelea, no vuelve hasta otra salida", () => {
    const def = find("machete");
    for (const how of ["too_early", "cancel"] as const) {
      const sim = meet(def), fled: string[] = [];
      sim.on("legend.fled", (e) => { fled.push(e.legendId); });
      cast(sim, def);
      if (how === "too_early") sim.dispatch("fishing.hook", {});
      else { while (sim.snapshot().fishing.phase === "waiting") sim.advance(1 / 30); sim.dispatch("fishing.hook", {}); sim.dispatch("fishing.cancel", {}); }
      expect(fled).toEqual(["machete"]);
      expect(seen(sim, "machete").here).toBe(false);
    }
  });

  it("la historia se cuenta cuando ya se pescó bastante, y todo se conserva al guardar", () => {
    const sim = createSimulation({ seed: 9 }), heard: string[] = [];
    sim.on("legend.heard", (e) => { heard.push(e.legendId); });
    sim.dispatch("legend.talk", { teller: "meche" });
    expect(heard).toEqual([]);
    const save = sim.save() as { version: number; state: Raw };
    save.state.log = { tilapia: { count: 3, bestKg: 0.5 } };
    const later = createSimulation({ save });
    later.dispatch("legend.talk", { teller: "meche" });
    expect(seen(later, "abuela").heard).toBe(true);
    expect(createSimulation({ save: later.save() }).snapshot().legends).toEqual(later.snapshot().legends);
  });

  it("las partidas de antes se abren y un guardado dañado se rechaza", () => {
    const save = createSimulation({ seed: 4 }).save() as { version: number; state: Record<string, unknown> }, old = { ...save.state };
    delete old["legends"];
    expect(createSimulation({ save: { version: 7, state: old } }).snapshot().legends).toHaveLength(legends.length);
    for (const bad of [{}, { ...newLegends(1), heard: 3 }, { ...newLegends(1), caught: { abuela: { count: "uno" } } }]) expect(() => createSimulation({ save: { version: SAVE_VERSION, state: { ...save.state, legends: bad } } as unknown as SaveFile })).toThrow("dañado");
    expect(economy.calendar.daysPerSeason).toBe(12);
  });
});
