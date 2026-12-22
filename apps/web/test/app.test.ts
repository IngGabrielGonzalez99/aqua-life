import { describe, expect, it } from "vitest";
import { createSimulation } from "@aqua/sim";
import { DEFAULTS, parseSettings } from "../src/app/settings.ts";
import { BrowserStorage } from "../src/app/storage.ts";
import { currentGoal } from "../src/ui/goals.ts";
import { Colliders } from "../src/world/colliders.ts";
import { groundHeight, HOUSE, LAKE, STAND } from "../src/world/heightfield.ts";

class FakeStore implements Storage {
  readonly #data = new Map<string, string>();
  get length(): number { return this.#data.size; }
  key(i: number): string | null { return [...this.#data.keys()][i] ?? null; }
  getItem(k: string): string | null { return this.#data.get(k) ?? null; }
  setItem(k: string, v: string): void { this.#data.set(k, v); }
  removeItem(k: string): void { this.#data.delete(k); }
  clear(): void { this.#data.clear(); }
}

describe("guardado en el navegador", () => {
  it.each([["con almacenamiento", new FakeStore()], ["bloqueado, en memoria", null]])("%s conserva la partida", async (_name, store) => {
    const storage = new BrowserStorage(store), sim = createSimulation({ seed: 3 });
    sim.dispatch("shop.buy", { itemId: "bait_corn" });
    await storage.write("a", sim.save());
    const read = await storage.read("a");
    expect(read && createSimulation({ save: read }).snapshot()).toEqual(sim.snapshot());
    expect(await storage.list()).toEqual(["a"]);
    expect(storage.persistent).toBe(store !== null);
    await storage.remove("a");
    expect(await storage.read("a")).toBeNull();
  });

  it("rechaza un guardado dañado", async () => {
    const store = new FakeStore();
    store.setItem("aqua-life/partida/a", "[1]");
    await expect(new BrowserStorage(store).read("a")).rejects.toThrow("ilegible");
  });
});

describe("opciones", () => {
  it("ignora valores imposibles y conserva los válidos", () => {
    expect(parseSettings('{"quality":"ultra","master":7,"music":0.2,"showFps":true}')).toEqual({ ...DEFAULTS, music: 0.2, showFps: true });
    for (const bad of [null, "null", "{", "3"]) expect(parseSettings(bad)).toEqual(DEFAULTS);
  });
});

describe("objetivo en pantalla", () => {
  it("empieza por pescar", () => { expect(currentGoal(createSimulation({ seed: 1 }).snapshot()).title).toBe("Saca tu primer pez"); });
});

describe("terreno y obstáculos", () => {
  it("hay lago hondo, y la casa y el puesto están en seco", () => {
    expect(groundHeight(LAKE.x, LAKE.z)).toBeLessThan(-2);
    for (const place of [HOUSE, STAND]) expect(groundHeight(place.x, place.z)).toBeGreaterThan(0.5);
  });

  it("nadie atraviesa una pared ni camina hacia lo hondo", () => {
    const colliders = new Colliders();
    colliders.addBlock({ x: 24, z: 8, yaw: 0, halfX: 2, halfZ: 0.2 });
    let at = { x: 24, z: 6 };
    for (let i = 0; i < 200; i++) at = colliders.move(at.x, groundHeight(at.x, at.z), at.z, 0, 0.05);
    expect(at.z).toBeLessThan(7.8);
    at = { x: 17, z: -6 };
    for (let i = 0; i < 800; i++) at = colliders.move(at.x, groundHeight(at.x, at.z), at.z, -0.05, 0);
    expect(groundHeight(at.x, at.z)).toBeGreaterThan(-0.55);
  });
});
