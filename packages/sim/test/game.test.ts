import { describe, expect, it } from "vitest";
import { createSimulation } from "@aqua/sim";
import type { GameEvents, SaveFile, Simulation } from "@aqua/sim";

function run(sim: Simulation, seconds: number): void {
  for (let t = 0; t < seconds; t += 0.1) sim.advance(0.1);
}

/** Pesca con reflejos perfectos hasta tener `count` peces guardados. */
function fish(sim: Simulation, count: number): void {
  let pull = true;
  for (let i = 0; i < 40_000 && sim.snapshot().inventory.catch.length < count; i++) {
    const f = sim.snapshot().fishing;
    if (f.phase === "idle") sim.dispatch("fishing.cast", { distanceM: 8, depthM: 1.4 });
    else if (f.phase === "bite") sim.dispatch("fishing.hook", {});
    else if (f.phase === "reeling") sim.dispatch("fishing.reel", { pulling: (pull = pull ? f.tension < 0.8 : f.tension < 0.45) });
    else if (f.phase === "landed") sim.dispatch("fishing.resolve", { keep: f.fits });
    sim.advance(1 / 30);
  }
}

describe("partida", () => {
  it("recorrido completo: pescar, vender, comprar caña y pescar más lejos", () => {
    const sim = createSimulation({ seed: 4 });
    expect(sim.dispatch("fishing.cast", { distanceM: 16, depthM: 2 })).toEqual({ ok: false, error: "not_available_here" });
    fish(sim, 5);
    const ids = sim.snapshot().inventory.catch.map((c) => c.stackId);
    expect(ids).toHaveLength(5);
    const quote = sim.quoteCatch(ids);
    const before = sim.snapshot().moneyCents;
    if (!sim.snapshot().standOpen) sim.dispatch("time.sleep", {});
    expect(sim.dispatch("shop.sellCatch", { stackIds: ids }).ok).toBe(true);
    expect(sim.snapshot().moneyCents).toBe(before + quote);
    expect(sim.snapshot().inventory.usedKg).toBe(0);
    // La caña cuesta más que el dinero inicial: hay que pescar para comprarla
    expect(sim.dispatch("shop.buy", { itemId: "rod_fiber" })).toEqual({ ok: false, error: "not_enough_money" });
    for (let trip = 0; trip < 12 && sim.snapshot().moneyCents < 75_000; trip++) {
      fish(sim, 5);
      if (!sim.snapshot().standOpen) sim.dispatch("time.sleep", {});
      sim.dispatch("shop.sellCatch", { stackIds: sim.snapshot().inventory.catch.map((c) => c.stackId) });
    }
    const saved = sim.snapshot().moneyCents;
    expect(sim.dispatch("shop.buy", { itemId: "rod_fiber" }).ok).toBe(true);
    expect(sim.snapshot().moneyCents).toBe(saved - 75_000);
    expect(sim.dispatch("shop.buy", { itemId: "rod_fiber" })).toEqual({ ok: false, error: "already_owned" });
    expect(sim.dispatch("fishing.cast", { distanceM: 16, depthM: 2 }).ok).toBe(true);
  });

  it("no vende dos veces la misma pieza ni piezas inexistentes", () => {
    const sim = createSimulation({ seed: 9 });
    fish(sim, 1);
    const [one] = sim.snapshot().inventory.catch;
    expect(sim.dispatch("shop.sellCatch", { stackIds: [one?.stackId ?? "", "x"] }).ok).toBe(false);
    expect(sim.dispatch("shop.sellCatch", { stackIds: [one?.stackId ?? ""] }).ok).toBe(true);
    expect(sim.dispatch("shop.sellCatch", { stackIds: [one?.stackId ?? ""] }).ok).toBe(false);
  });

  it("tirar antes de la picada espanta al pez y no reaccionar también lo pierde", () => {
    const sim = createSimulation({ seed: 2 });
    const reasons: string[] = [];
    sim.on("fishing.lost", ({ reason }) => reasons.push(reason));
    sim.dispatch("fishing.cast", { distanceM: 8, depthM: 1.4 });
    sim.dispatch("fishing.hook", {});
    sim.dispatch("fishing.cast", { distanceM: 8, depthM: 1.4 });
    run(sim, 20);
    expect(reasons).toEqual(["too_early", "too_late"]);
  });

  it("dormir despierta a las 6:00, cierra el día y el pescado pierde frescura", () => {
    const sim = createSimulation({ seed: 5 });
    fish(sim, 1);
    const days: number[] = [];
    sim.on("time.dayStarted", ({ day }) => days.push(day));
    const fresh = sim.snapshot().inventory.catch[0]?.freshness ?? 0;
    sim.dispatch("time.sleep", {});
    expect(sim.snapshot().date).toMatchObject({ day: 1, hour: 6, minute: 0 });
    expect(days).toEqual([1]);
    expect(sim.snapshot().inventory.catch[0]?.freshness).toBeLessThan(fresh - 0.4);
  });

  it("una hora dura 45 segundos, la pausa detiene todo y pescar impide acelerar", () => {
    const sim = createSimulation({ seed: 1 });
    const start = sim.snapshot().totalMinutes;
    run(sim, 45);
    expect(sim.snapshot().totalMinutes - start).toBeCloseTo(60, 0);
    sim.dispatch("time.setSpeed", { speed: 0 });
    const paused = sim.snapshot().totalMinutes;
    run(sim, 5);
    expect(sim.snapshot().totalMinutes).toBe(paused);
    sim.dispatch("time.setSpeed", { speed: 1 });
    sim.dispatch("fishing.cast", { distanceM: 8, depthM: 1.4 });
    expect(sim.dispatch("time.setSpeed", { speed: 3 }).ok).toBe(false);
  });

  it("guardar y cargar conserva la partida y continúa con el mismo azar", () => {
    const a = createSimulation({ seed: 8 });
    fish(a, 2);
    a.dispatch("shop.buy", { itemId: "bait_worm" });
    const save = JSON.parse(JSON.stringify(a.save())) as SaveFile;
    const b = createSimulation({ save });
    expect(b.snapshot()).toEqual(a.snapshot());
    a.dispatch("time.sleep", {});
    b.dispatch("time.sleep", {});
    expect(b.snapshot()).toEqual(a.snapshot());
  });

  it("rechaza guardados dañados o de otra versión", () => {
    const save = createSimulation({ seed: 1 }).save();
    expect(() => createSimulation({ save: { ...save, version: 99 } })).toThrow("no compatible");
    expect(() => createSimulation({ save: { ...save, state: { ...(save.state as object), moneyCents: null } } })).toThrow("moneyCents");
  });

  it("lleva las cuentas del día", () => {
    const sim = createSimulation({ seed: 6 });
    const events: GameEvents["money.changed"][] = [];
    sim.on("money.changed", (e) => events.push(e));
    sim.dispatch("shop.buy", { itemId: "bait_corn" });
    expect(events).toEqual([{ deltaCents: -2500, balanceCents: 57_500, reason: "purchase" }]);
    expect(sim.snapshot().ledger.today.spentCents).toBe(2500);
    expect(sim.snapshot().gear).toMatchObject({ baits: { bait_corn: 10 }, activeBait: "bait_corn" });
    sim.dispatch("time.sleep", {});
    expect(sim.snapshot().ledger.today.spentCents).toBe(0);
  });
});
