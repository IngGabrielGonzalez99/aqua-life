import { describe, expect, it } from "vitest";
import { createRng, createSimulation } from "@aqua/sim";
import type { SaveFile } from "@aqua/sim";
import { DEFAULTS, parseSettings } from "../src/app/settings.ts";
import { BrowserStorage } from "../src/app/storage.ts";
import { motif, note, songFor, SONGS } from "../src/audio/music.ts";
import { nearest, stick } from "../src/player/gamepad.ts";
import { assignable, DEFAULT_KEYS, device, KEY_NAMES, keyShown, rebind, withKeys } from "../src/player/keys.ts";
import { finishOf } from "../src/render/finish.ts";
import { PAL } from "../src/render/palette.ts";
import { currentGoal } from "../src/ui/goals.ts";
import { Colliders } from "../src/world/colliders.ts";
import { groundHeight, HOUSE, LAKE, pondLevel, setDug, SHED, SITES, siteShape, STAND, TRUCK } from "../src/world/heightfield.ts";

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

describe("respaldo de la partida", () => {
  const minutes = (sim: ReturnType<typeof createSimulation>, n: number): SaveFile => { for (let i = 0; i < n; i++) sim.advance(1); return sim.save(); };

  it("conserva la anterior y sirve cuando la última se daña", async () => {
    const store = new FakeStore(), storage = new BrowserStorage(store), sim = createSimulation({ seed: 3 }), first = minutes(sim, 5);
    await storage.write("a", first);
    expect(await storage.readBackup("a")).toBeNull();
    await storage.write("a", minutes(sim, 5));
    // Dentro de los siguientes minutos el respaldo no se mueve: si no, los dos quedarían dañados a la vez
    await storage.write("a", minutes(sim, 5));
    store.setItem("aqua-life/partida/a", '{"version":7,"sta');
    await expect(storage.read("a")).rejects.toThrow();
    expect(await storage.readBackup("a")).toEqual(JSON.parse(JSON.stringify(first)));
    expect(await storage.list()).toEqual(["a"]);
  });

  it("cada partida tiene el suyo: jugar una no toca la otra", async () => {
    const store = new FakeStore(), storage = new BrowserStorage(store), own = createSimulation({ seed: 3 }), trial = createSimulation({ seed: 3, trial: true });
    await storage.write("a", minutes(own, 5)); await storage.write("a", minutes(own, 5));
    const before = [await storage.read("a"), await storage.readBackup("a")];
    await storage.write("b", minutes(trial, 5)); await storage.write("b", minutes(trial, 5));
    expect((await storage.readBackup("b"))?.state).toMatchObject({ moneyCents: 1_000_000_000 });
    await storage.remove("b");
    expect([await storage.read("a"), await storage.readBackup("a")]).toEqual(before);
  });

  it("no aparta una partida ilegible y la borra junto con la partida", async () => {
    const store = new FakeStore(), storage = new BrowserStorage(store), save = createSimulation({ seed: 3 }).save();
    store.setItem("aqua-life/partida/a", "{");
    await storage.write("a", save);
    expect(await storage.readBackup("a")).toBeNull();
    await new BrowserStorage(store).write("a", save);
    await storage.remove("a");
    expect(store.length).toBe(0);
  });

  it("sin espacio, el respaldo cede su lugar a la partida de ahora", async () => {
    class Tight extends FakeStore { override setItem(k: string, v: string): void { if (k.includes("partida") && this.getItem("aqua-life/respaldo/a") !== null) throw new Error("lleno"); super.setItem(k, v); } }
    const store = new Tight(), storage = new BrowserStorage(store), sim = createSimulation({ seed: 3 });
    await storage.write("a", sim.save());
    const last = minutes(sim, 5);
    await storage.write("a", last);
    expect(await storage.read("a")).toEqual(JSON.parse(JSON.stringify(last)));
  });
});

describe("música", () => {
  it("cada lugar, hora y clima tiene su pieza", () => {
    const at = (place: "valley" | "city" | "sierra", hour: number, rain = 0): string => songFor({ place, hour, rain });
    expect([at("valley", 6), at("valley", 12), at("valley", 18), at("valley", 23), at("city", 12), at("sierra", 12), at("valley", 12, 0.7)]).toEqual(["dawn", "day", "dusk", "night", "town", "sierra", "rain"]);
  });

  it("ninguna melodía se sale de la escala, del compás ni del registro", () => {
    for (const song of Object.values(SONGS)) for (let seed = 1; seed <= 40; seed++) {
      const rng = createRng(seed);
      for (const part of [song.verse, song.bridge]) for (const n of motif(song, part.slice(0, 2), () => rng.range(0, 1))) {
        const midi = note(song, n.degree);
        expect(song.scale).toContain((((midi - song.root) % 12) + 12) % 12);
        expect(n.step).toBeLessThan(song.steps * 2);
        expect(midi - song.root).toBeGreaterThanOrEqual(7);
        expect(midi - song.root).toBeLessThanOrEqual(24);
      }
      expect(Math.max(...song.picking, ...song.bass)).toBeLessThan(song.steps);
    }
  });
});

describe("controles", () => {
  it("al cambiar una tecla ocupada se intercambian, y ninguna acción se queda sin tecla", () => {
    const keys = rebind(DEFAULT_KEYS, "feed", "KeyE");
    expect([keys.feed, keys.interact]).toEqual(["KeyE", "KeyF"]);
    expect(new Set(Object.values(keys)).size).toBe(KEY_NAMES.length);
    expect(["KeyG", "ShiftLeft", "Tab", "Escape", "Digit1", "Space", "ArrowUp", "Enter"].map(assignable)).toEqual([true, true, true, false, false, false, false, false]);
  });

  it("descarta mapas guardados con teclas repetidas, ausentes o fijas", () => {
    const good = rebind(DEFAULT_KEYS, "horn", "KeyG");
    expect(parseSettings(JSON.stringify({ keys: good })).keys).toEqual(good);
    for (const bad of [{ ...good, bag: "KeyG" }, { ...good, bag: "Escape" }, { horn: "KeyG" }, 4, null]) expect(parseSettings(JSON.stringify({ keys: bad })).keys).toEqual(DEFAULT_KEYS);
  });

  it("los avisos nombran la tecla que el jugador eligió, o el botón del mando", () => {
    device.keys = rebind(DEFAULT_KEYS, "feed", "KeyG");
    expect([keyShown("F"), keyShown("W A S D"), withKeys("Acércate y presiona F.")]).toEqual(["G", "W A S D", "Acércate y presiona G."]);
    device.pad = true;
    expect([keyShown("F"), keyShown("Clic"), keyShown("E"), withKeys("presiona C para descargar")]).toEqual(["X", "RT", "A", "presiona Cruceta ↓ para descargar"]);
    Object.assign(device, { keys: DEFAULT_KEYS, pad: false });
  });

  it("la palanca ignora su holgura y llega a fondo, y el foco va al control más cercano en esa dirección", () => {
    expect(stick(0.1, 0.1)).toEqual({ x: 0, y: 0 });
    expect(stick(1, 0).x).toBeCloseTo(1);
    expect(stick(0.5, 0).x).toBeLessThan(0.5);
    const at = (left: number, top: number): { getBoundingClientRect(): DOMRect } => ({ getBoundingClientRect: () => ({ left, top, width: 10, height: 10 }) as DOMRect }), [from, right, below, far] = [at(0, 0), at(30, 2), at(3, 30), at(60, 0)] as const;
    expect(nearest(from.getBoundingClientRect(), [far, below, right], 1, 0)).toBe(right);
    expect(nearest(from.getBoundingClientRect(), [far, below, right], 0, 1)).toBe(below);
    expect(nearest(from.getBoundingClientRect(), [far, below, right], -1, 0)).toBeNull();
  });
});

describe("acabados", () => {
  it("la madera se reconoce por su color aunque el tono sea derivado, y lo declarado manda", () => {
    expect(finishOf(PAL.trunk.clone().lerp(PAL.wood, 0.4))).toBe("wood");
    expect([finishOf(PAL.metal), finishOf(PAL.rock), finishOf(PAL.pine), finishOf(PAL.shirt), finishOf(PAL.cream)]).toEqual(["metal", "stone", "leaf", "matte", "matte"]);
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

  it("guía el primer lote y avisa cuando algo no puede esperar", () => {
    const save = structuredClone(createSimulation({ seed: 1 }).save()) as unknown as { state: { moneyCents: number; log: object; ledger: { soldKg: number } } };
    Object.assign(save.state, { moneyCents: 300_000, log: { tilapia: { count: 1, bestKg: 0.4 } } });
    save.state.ledger.soldKg = 1;
    const sim = createSimulation({ save: save as unknown as SaveFile }), title = (): string => currentGoal(sim.snapshot()).title, wait = (hours: number): void => { const end = sim.snapshot().totalMinutes + hours * 60; while (sim.snapshot().totalMinutes < end) sim.advance(1); };
    sim.dispatch("shop.buy", { itemId: "rod_fiber" });
    expect(title()).toBe("Restaura el estanque viejo");
    sim.dispatch("farm.build", { siteId: "site_old" });
    expect(title()).toBe("Prepárate para la siembra");
    sim.dispatch("shop.buyFeed", { deliver: false, credit: false });
    expect(title()).toBe("Lleva el costal a la bodega");
    sim.dispatch("farm.deposit", {});
    wait(5);
    expect(title()).toBe("Siembra tu estanque");
    sim.dispatch("shop.buyFry", { speciesId: "tilapia", count: 50 });
    expect(title()).toBe("Suelta los alevines");
    sim.dispatch("farm.stock", { siteId: "site_old" });
    expect(title()).toBe("Da de comer");
    sim.dispatch("farm.feed", { siteId: "site_old", kg: 0.6 });
    expect(title()).not.toBe("Da de comer");
    sim.dispatch("farm.harvest", { siteId: "site_old", share: 1 });
    expect(title()).toBe("Vende la cosecha");
  });
});

describe("terreno y obstáculos", () => {
  it("hay lago hondo, y la casa y el puesto están en seco", () => {
    expect(groundHeight(LAKE.x, LAKE.z)).toBeLessThan(-2);
    for (const place of [HOUSE, STAND]) expect(groundHeight(place.x, place.z)).toBeGreaterThan(0.5);
  });

  it("los terrenos no se enciman ni pisan otras construcciones, y excavarlos baja el suelo", () => {
    for (const site of SITES) {
      for (const other of SITES) if (other !== site) for (let a = 0; a < 6.28; a += 0.1) expect(siteShape(other, site.x + Math.cos(a) * site.rx, site.z + Math.sin(a) * site.rz)).toBeGreaterThan(1.1);
      for (const place of [HOUSE, STAND, SHED, TRUCK]) expect(siteShape(site, place.x, place.z)).toBeGreaterThan(1.3);
      setDug(site.id, 1);
      expect(groundHeight(site.x, site.z)).toBeLessThan(pondLevel(site) - 0.9);
      setDug(site.id, 0);
      if (site.id !== "site_old") expect(groundHeight(site.x, site.z)).toBeGreaterThan(1.2);
    }
  });

  it("un estanque con agua no se pisa, pero su tarima sí", () => {
    const colliders = new Colliders(), [site] = SITES;
    if (!site) throw new Error("Sin terrenos");
    setDug(site.id, 1);
    colliders.setFlooded(site.id, true);
    let at = { x: site.x - site.rx * 1.6, z: site.z };
    for (let i = 0; i < 300; i++) at = colliders.move(at.x, groundHeight(at.x, at.z), at.z, 0.05, 0);
    expect(siteShape(site, at.x, at.z)).toBeGreaterThan(1);
    colliders.addPlatform({ x: site.x - site.rx * 0.9, z: site.z, yaw: 0, halfX: 1.1, halfZ: 0.8, top: site.rim + 0.09 });
    for (let i = 0; i < 300; i++) at = colliders.move(at.x, colliders.floorAt(at.x, at.z), at.z, 0.05, 0);
    expect(siteShape(site, at.x, at.z)).toBeLessThan(0.9);
    setDug(site.id, 0);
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
