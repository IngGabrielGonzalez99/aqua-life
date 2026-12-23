import { describe, expect, it } from "vitest";
import { createSimulation, SAVE_VERSION } from "../src/index.ts";
import type { Commands, SaveFile, Simulation } from "../src/index.ts";
import { flattenBag } from "./old-save.ts";

type State = { moneyCents: number; bag: Record<string, unknown> };
const start = (edit: (s: State) => void = () => undefined): Simulation => {
  const save = createSimulation({ seed: 7 }).save(), state = save.state as State;
  state.moneyCents = 1_000_000;
  edit(state);
  return createSimulation({ save });
};
const gear = (sim: Simulation) => sim.snapshot().gear;
const run = <K extends keyof Commands>(sim: Simulation, type: K, payload: Commands[K]): string => { const r = sim.dispatch(type, payload); return r.ok ? "ok" : r.error; };
const cast = (sim: Simulation) => run(sim, "fishing.cast", { distanceM: 6, depthM: 2 });

describe("barra rápida", () => {
  it("empieza con la caña en la mano y permite guardarla", () => {
    const sim = start();
    expect(gear(sim)).toMatchObject({ held: 0, inHand: "rod_basic", bar: ["rod_basic", null, null, null, null] });
    expect(run(sim, "inventory.hold", { slot: 2 })).toBe("ok");
    expect(gear(sim).inHand).toBeNull();
    expect(cast(sim)).toBe("no_rod");
    expect(run(sim, "inventory.hold", { slot: 0 })).toBe("ok");
    expect(cast(sim)).toBe("ok");
  });
  it("no deja cambiar de mano con la línea en el agua", () => {
    const sim = start();
    cast(sim);
    expect(run(sim, "inventory.hold", { slot: null })).toBe("wrong_state");
    expect(run(sim, "inventory.arrange", { slot: 0, itemId: null })).toBe("wrong_state");
  });
  it("rechaza espacios y artículos que no existen o no se tienen", () => {
    const sim = start();
    for (const slot of [-1, 5, 1.5, NaN]) expect(run(sim, "inventory.hold", { slot })).toBe("unknown_id");
    expect(run(sim, "inventory.arrange", { slot: 1, itemId: "rod_carbon" })).toBe("unknown_id");
    expect(run(sim, "inventory.arrange", { slot: 9, itemId: null })).toBe("unknown_id");
  });
});

describe("cañas", () => {
  it("la nueva toma el lugar de la anterior, que se conserva", () => {
    const sim = start();
    expect(run(sim, "shop.buy", { itemId: "rod_fiber" })).toBe("ok");
    expect(gear(sim)).toMatchObject({ rodId: "rod_fiber", inHand: "rod_fiber", rods: ["rod_basic", "rod_fiber"], bar: ["rod_fiber", null, null, null, null] });
    expect(run(sim, "inventory.arrange", { slot: 1, itemId: "rod_basic" })).toBe("ok");
    expect(run(sim, "inventory.hold", { slot: 1 })).toBe("ok");
    expect(gear(sim)).toMatchObject({ rodId: "rod_basic", bestRodId: "rod_fiber" });
    expect(run(sim, "shop.buy", { itemId: "rod_fiber" })).toBe("already_owned");
  });
  it("lo que está en la mano la sigue al moverlo de espacio", () => {
    const sim = start();
    run(sim, "inventory.arrange", { slot: 3, itemId: "rod_basic" });
    expect(gear(sim)).toMatchObject({ held: 3, inHand: "rod_basic", bar: [null, null, null, "rod_basic", null] });
  });
});

describe("carnada y estuche", () => {
  it("la carnada va al anzuelo, no a la mano, y sale de la barra al acabarse", () => {
    const sim = start((s) => { s.bag["baits"] = { bait_corn: 1 }; s.bag["activeBait"] = "bait_corn"; });
    run(sim, "inventory.arrange", { slot: 1, itemId: "bait_corn" });
    expect(run(sim, "inventory.hold", { slot: 1 })).toBe("nothing_to_do");
    cast(sim);
    for (let i = 0; i < 4000 && gear(sim).baits["bait_corn"]; i++) { sim.advance(0.1); if (sim.snapshot().fishing.phase === "bite") sim.dispatch("fishing.hook", {}); }
    expect(gear(sim)).toMatchObject({ activeBait: null, bar: ["rod_basic", null, null, null, null] });
  });
  it("el estuche comprado toma un espacio libre", () => {
    const sim = start();
    run(sim, "shop.buy", { itemId: "test_kit" });
    expect(gear(sim).bar[1]).toBe("test_kit");
    expect(run(sim, "inventory.hold", { slot: 1 })).toBe("ok");
    expect(gear(sim).inHand).toBe("test_kit");
  });
});

describe("guardado", () => {
  it("conserva la barra", () => {
    const sim = start();
    run(sim, "inventory.arrange", { slot: 4, itemId: "rod_basic" });
    expect(createSimulation({ save: sim.save() }).snapshot().gear).toEqual(gear(sim));
  });
  it("abre las partidas de la versión 6 con su caña, su carnada y su pescado", () => {
    const old = createSimulation({ seed: 3 }).save().state as Record<string, unknown>;
    flattenBag(old);
    old["farm"] = { ...(old["farm"] as object), equipment: { test_kit: 1 } };
    Object.assign(old, { catch: [{ stackId: "c1", speciesId: "carp", weightKg: 2, freshness: 1 }], rodId: "rod_carbon", backpackId: "pack_large", baits: { bait_worm: 4 }, activeBait: "bait_worm" });
    const s = createSimulation({ save: { version: 6, state: old } as unknown as SaveFile }).snapshot();
    expect(s.gear).toMatchObject({ rodId: "rod_carbon", rods: ["rod_basic", "rod_carbon"], bar: ["rod_carbon", "test_kit", null, null, null], held: 0, backpackId: "pack_large", baits: { bait_worm: 4 }, activeBait: "bait_worm" });
    expect(s.inventory.usedKg).toBe(2);
  });
  it("rechaza una mochila dañada", () => {
    for (const bag of [{}, null, { ...(createSimulation({ seed: 1 }).save().state as State).bag, held: 12 }]) {
      const save = createSimulation({ seed: 1 }).save();
      expect(() => createSimulation({ save: { version: SAVE_VERSION, state: { ...(save.state as object), bag } } as unknown as SaveFile })).toThrow("dañado");
    }
  });
});
