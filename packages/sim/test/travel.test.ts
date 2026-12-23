import { describe, expect, it } from "vitest";
import { city, economy, farm, vehicles } from "@aqua/content";
import { createSimulation, performanceOf } from "@aqua/sim";
import type { GameEvents, GameSnapshot, SaveFile, Simulation, VehicleView } from "@aqua/sim";
import { flattenBag } from "./old-save.ts";

interface Draft { moneyCents: number; totalMinutes: number; farm: Record<string, unknown>; travel: { owned: Record<string, { fuelL: number; condition: number }> }; bag: { catch: unknown[] } }
const HERE = { x: 1, z: 2, yaw: 0 };

/** Partida a las 9 de la mañana con el dinero y los cambios que pida la prueba. */
function start(change: (state: Draft) => void = () => undefined, seed = 5): Simulation {
  const save = structuredClone(createSimulation({ seed }).save()) as unknown as { version: number; state: Draft };
  save.state.totalMinutes = 9 * 60;
  save.state.moneyCents = 5_000_000;
  change(save.state);
  return createSimulation({ save: save as unknown as SaveFile });
}
const vehicle = (s: GameSnapshot, id: string): VehicleView => { const v = s.travel.vehicles.find((x) => x.id === id); if (!v) throw new Error(`Sin ${id}`); return v; };
const crate = (kg: number, over: object = {}): object => ({ id: "h1", speciesId: "tilapia", kg, avgG: 500, freshness: 1, sick: false, ...over });
const wait = (sim: Simulation, hours: number): void => { const end = sim.snapshot().totalMinutes + hours * 60; while (sim.snapshot().totalMinutes < end) sim.advance(0.5); };
function drive(sim: Simulation, km: number, offroad = false): void { for (let i = 0; i < km * 10; i++) if (!sim.dispatch("vehicle.drive", { km: 0.1, offroad }).ok) return; }

describe("vehículos", () => {
  it("se empieza con la bicicleta y los demás se compran en la ciudad, en horario", () => {
    const sim = start();
    expect(sim.snapshot().travel.vehicles.map((v) => v.id)).toEqual(["bicycle"]);
    expect(sim.dispatch("vehicle.buy", { vehicleId: "tractor", at: HERE })).toEqual({ ok: false, error: "unknown_id" });
    const before = sim.snapshot().moneyCents;
    expect(sim.dispatch("vehicle.buy", { vehicleId: "motorcycle", at: HERE }).ok).toBe(true);
    expect(before - sim.snapshot().moneyCents).toBe((vehicles.find((v) => v.id === "motorcycle")?.price ?? 0) * 100);
    expect(vehicle(sim.snapshot(), "motorcycle").at).toEqual(HERE);
    expect(sim.dispatch("vehicle.buy", { vehicleId: "motorcycle", at: HERE })).toEqual({ ok: false, error: "already_owned" });
    wait(sim, 11);
    expect(sim.dispatch("vehicle.buy", { vehicleId: "pickup", at: HERE })).toEqual({ ok: false, error: "closed" });
    const poor = start((s) => { s.moneyCents = 1000; });
    expect(poor.dispatch("vehicle.buy", { vehicleId: "motorcycle", at: HERE })).toEqual({ ok: false, error: "not_enough_money" });
  });

  it("manejar gasta más combustible y desgasta más con carga o fuera del camino", () => {
    const used = (load: number, offroad: boolean): { fuel: number; wear: number } => {
      const sim = start();
      sim.dispatch("vehicle.buy", { vehicleId: "pickup", at: HERE });
      if (load) sim.dispatch("city.buyFeed", { sacks: load, vehicleId: "pickup" });
      const a = vehicle(sim.snapshot(), "pickup");
      sim.dispatch("vehicle.board", { vehicleId: "pickup" });
      drive(sim, 18, offroad);
      const b = vehicle(sim.snapshot(), "pickup");
      return { fuel: a.fuelL - b.fuelL, wear: a.condition - b.condition };
    };
    const empty = used(0, false), full = used(28, false), rough = used(0, true);
    expect(empty.fuel).toBeCloseTo(18 / 8, 1);
    expect(full.fuel).toBeCloseTo(empty.fuel * 1.5, 1);
    expect(rough.wear).toBeGreaterThan(empty.wear * 2);
    expect(full.wear).toBeGreaterThan(empty.wear * 1.4);
  });

  it("sin combustible no avanza; la grúa siempre saca del apuro, aunque no haya dinero", () => {
    const sim = start(), events: string[] = [];
    sim.on("vehicle.empty", ({ vehicleId }) => { events.push(vehicleId); });
    sim.dispatch("vehicle.buy", { vehicleId: "motorcycle", at: HERE });
    sim.dispatch("vehicle.board", { vehicleId: "motorcycle" });
    drive(sim, 200);
    expect(events).toEqual(["motorcycle"]);
    expect(sim.dispatch("vehicle.drive", { km: 0.1, offroad: false })).toEqual({ ok: false, error: "no_fuel" });
    const save = sim.save() as unknown as { state: Draft };
    save.state.moneyCents = 500;
    const broke = createSimulation({ save: save as unknown as SaveFile });
    expect(broke.dispatch("vehicle.tow", { vehicleId: "motorcycle" }).ok).toBe(true);
    const s = broke.snapshot(), home = vehicle(s, "motorcycle");
    expect(s.moneyCents).toBe(0);
    expect([s.travel.driving, home.at]).toEqual([null, null]);
    // Con la reserva se llega a la gasolinera
    expect(home.fuelL * 28).toBeGreaterThan(economy.cityDistanceKm * 1.6);
  });

  it("la gasolinera llena hasta el tope y cobra por litro", () => {
    const sim = start();
    sim.dispatch("vehicle.buy", { vehicleId: "motorcycle", at: HERE });
    const before = sim.snapshot(), need = 6 - vehicle(before, "motorcycle").fuelL;
    expect(sim.dispatch("vehicle.refuel", { vehicleId: "motorcycle", liters: 99 }).ok).toBe(true);
    expect(vehicle(sim.snapshot(), "motorcycle").fuelL).toBe(6);
    expect(before.moneyCents - sim.snapshot().moneyCents).toBe(Math.round(need * economy.fuelPricePerLiter * 100));
    expect(sim.dispatch("vehicle.refuel", { vehicleId: "motorcycle", liters: 1 })).toEqual({ ok: false, error: "nothing_to_do" });
    expect(sim.dispatch("vehicle.refuel", { vehicleId: "bicycle", liters: 1 }).ok).toBe(false);
  });

  it("descuidarlo le quita fuerza y lo apaga; el servicio lo deja como nuevo", () => {
    const moto = vehicles.find((v) => v.id === "motorcycle");
    if (!moto) throw new Error("Sin moto");
    expect(performanceOf(moto, 0, 1)).toEqual({ speed: 1, accel: 1, brake: 1 });
    expect(performanceOf(moto, 0, 0).speed).toBeLessThan(0.6);
    expect(performanceOf(moto, 1, 1).accel).toBeLessThan(0.6);
    const events: string[] = [], sim = start((s) => { s.travel.owned["motorcycle"] = { ...structuredClone(s.travel.owned["bicycle"] as { fuelL: number; condition: number }), fuelL: 6, condition: 0.36 }; });
    for (const name of ["vehicle.worn", "vehicle.stalled"] as const) sim.on(name, () => { events.push(name); });
    sim.dispatch("vehicle.board", { vehicleId: "motorcycle" });
    drive(sim, 120);
    expect(events[0]).toBe("vehicle.worn");
    expect(events.filter((e) => e === "vehicle.stalled").length).toBeGreaterThan(2);
    sim.dispatch("vehicle.bump", { speedKmh: 60 });
    sim.dispatch("vehicle.leave", { at: HERE });
    const { serviceCents } = vehicle(sim.snapshot(), "motorcycle"), before = sim.snapshot().moneyCents;
    expect(sim.dispatch("vehicle.service", { vehicleId: "motorcycle" }).ok).toBe(true);
    expect(before - sim.snapshot().moneyCents).toBe(serviceCents);
    expect(vehicle(sim.snapshot(), "motorcycle").condition).toBe(1);
  });

  it("al volante no se pesca, no se duerme ni se acelera el tiempo", () => {
    const sim = start();
    expect(sim.dispatch("vehicle.board", { vehicleId: "bicycle" }).ok).toBe(true);
    for (const r of [sim.dispatch("time.sleep", {}), sim.dispatch("time.setSpeed", { speed: 3 }), sim.dispatch("fishing.cast", { distanceM: 6, depthM: 2 }), sim.dispatch("travel.bus", { to: "city" })]) expect(r).toEqual({ ok: false, error: "wrong_state" });
    expect(sim.dispatch("vehicle.leave", { at: { x: Number.NaN, z: 0, yaw: 0 } }).ok).toBe(false);
    expect(sim.dispatch("vehicle.leave", { at: HERE }).ok).toBe(true);
  });
});

describe("carga", () => {
  it("la capacidad limita de verdad en la tienda y en la bodega", () => {
    const sim = start((s) => { s.farm["storeKg"] = 100; });
    expect(sim.dispatch("city.buyFeed", { sacks: 2, vehicleId: "bicycle" })).toEqual({ ok: false, error: "not_enough_space" });
    expect(sim.dispatch("city.buyFeed", { sacks: 1, vehicleId: "bicycle" }).ok).toBe(true);
    expect(sim.dispatch("cargo.load", { vehicleId: "bicycle", what: "feed", amount: 1 })).toEqual({ ok: false, error: "not_enough_space" });
    expect(sim.dispatch("cargo.unload", { vehicleId: "bicycle", what: "feed", amount: 9 }).ok).toBe(true);
    expect(sim.snapshot().farm.storeKg).toBe(125);
    expect(vehicle(sim.snapshot(), "bicycle").cargoKg).toBe(0);
  });

  it("comprar por mayoreo sale más barato, y a pie solo se carga un costal", () => {
    const sim = start();
    sim.dispatch("vehicle.buy", { vehicleId: "pickup", at: HERE });
    const paid = (sacks: number, vehicleId: string | null): number => { const before = sim.snapshot().moneyCents; expect(sim.dispatch("city.buyFeed", { sacks, vehicleId }).ok).toBe(true); return (before - sim.snapshot().moneyCents) / 100; };
    expect(paid(city.feed.bulkSacks, "pickup")).toBe(city.feed.bulkSacks * city.feed.bulkPrice);
    expect(paid(1, null)).toBe(economy.feed.sackPrice);
    expect(sim.dispatch("city.buyFeed", { sacks: 2, vehicleId: null })).toEqual({ ok: false, error: "no_vehicle" });
    expect(sim.dispatch("vehicle.board", { vehicleId: "bicycle" })).toEqual({ ok: false, error: "hands_full" });
    expect(sim.dispatch("cargo.stow", { vehicleId: "bicycle" }).ok).toBe(true);
    expect(sim.dispatch("cargo.take", { vehicleId: "bicycle", what: "feed" }).ok).toBe(true);
    expect(sim.snapshot().farm.hands).toEqual({ kind: "feed", kg: 25 });
  });

  it("subir y bajar cosecha conserva los kilos y parte la caja que no cabe", () => {
    const sim = start((s) => { s.farm["crates"] = [crate(60), crate(20, { id: "h2", speciesId: "carp", avgG: 1200 })]; s.farm["nextCrateId"] = 3; });
    sim.dispatch("vehicle.buy", { vehicleId: "motorcycle", at: HERE });
    const total = (): number => { const s = sim.snapshot(); return [...s.farm.crates, ...vehicle(s, "motorcycle").cargo.crates].reduce((sum, c) => sum + c.kg, 0); };
    expect(sim.dispatch("cargo.load", { vehicleId: "motorcycle", what: "crates", amount: 999 }).ok).toBe(true);
    expect(vehicle(sim.snapshot(), "motorcycle").cargoKg).toBeCloseTo(75);
    expect(total()).toBeCloseTo(80);
    expect(sim.dispatch("cargo.load", { vehicleId: "motorcycle", what: "crates", amount: 5 })).toEqual({ ok: false, error: "not_enough_space" });
    expect(sim.dispatch("cargo.unload", { vehicleId: "motorcycle", what: "crates", amount: 999 }).ok).toBe(true);
    expect(total()).toBeCloseTo(80);
    expect(sim.snapshot().farm.crates).toHaveLength(2);
    const ids = sim.snapshot().farm.crates.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("un aireador no cabe en la bicicleta; en la camioneta llega a la bodega", () => {
    const sim = start();
    sim.dispatch("vehicle.buy", { vehicleId: "pickup", at: HERE });
    expect(sim.dispatch("city.buy", { itemId: "aerator", vehicleId: null })).toEqual({ ok: false, error: "no_vehicle" });
    expect(sim.dispatch("city.buy", { itemId: "aerator", vehicleId: "bicycle" })).toEqual({ ok: false, error: "not_enough_space" });
    expect(sim.dispatch("city.buy", { itemId: "aerator", vehicleId: "pickup" }).ok).toBe(true);
    expect(sim.snapshot().farm.equipment["aerator"] ?? 0).toBe(0);
    expect(sim.dispatch("cargo.unload", { vehicleId: "pickup", what: "aerator", amount: 1 }).ok).toBe(true);
    expect(sim.snapshot().farm.equipment["aerator"]).toBe(1);
    // Lo ligero se lleva puesto
    expect(sim.dispatch("city.buy", { itemId: "rod_fiber", vehicleId: null }).ok).toBe(true);
    expect(sim.snapshot().gear.rodId).toBe("rod_fiber");
  });

  it("los alevines y el hielo se gastan también dentro del vehículo", () => {
    const sim = start((s) => { s.farm["crates"] = [crate(10)]; }), lost: GameEvents["farm.fryLost"][] = [];
    sim.on("farm.fryLost", (e) => { lost.push(e); });
    sim.dispatch("vehicle.buy", { vehicleId: "pickup", at: HERE });
    sim.dispatch("cargo.load", { vehicleId: "pickup", what: "crates", amount: 10 });
    sim.dispatch("city.buyFry", { speciesId: "tilapia", count: 40, vehicleId: "pickup" });
    wait(sim, 10);
    const { cargo } = vehicle(sim.snapshot(), "pickup");
    expect(cargo.fry?.count).toBeLessThan(40);
    expect(cargo.crates[0]?.freshness).toBeCloseTo(1 - 10 / farm.crateFreshnessHours, 1);
    wait(sim, 9);
    expect(lost).toHaveLength(1);
    expect(vehicle(sim.snapshot(), "pickup").cargo.fry).toBeNull();
  });
});

describe("ciudad", () => {
  it("la pescadería paga más que el acopiador, tiene su propia saturación y cobra la deuda", () => {
    const sim = start((s) => { s.farm["crates"] = [crate(50)]; s.farm["creditCents"] = 22_000; });
    sim.dispatch("vehicle.buy", { vehicleId: "pickup", at: HERE });
    const gate = sim.quoteSale("granja", "farm", { tilapia: 1 }).cents;
    sim.dispatch("cargo.load", { vehicleId: "pickup", what: "crates", amount: 50 });
    const quote = sim.quoteSale("ciudad", "pickup", { tilapia: 1 }).cents, before = sim.snapshot().moneyCents;
    expect(quote).toBeGreaterThan(gate * 1.1);
    expect(sim.dispatch("market.sell", { buyerId: "ciudad", from: "pickup", shares: { tilapia: 0.5 } }).ok).toBe(true);
    const half = sim.snapshot();
    expect(half.farm.creditCents).toBe(0);
    expect(half.moneyCents - before).toBeGreaterThan(quote / 2 - 22_000);
    expect(vehicle(half, "pickup").cargo.crates[0]?.kg).toBeCloseTo(25);
    // Lo ya vendido baja el precio de lo que queda
    expect(sim.quoteSale("ciudad", "pickup", { tilapia: 1 }).cents).toBeLessThan(quote / 2);
    expect(half.ledger.soldKg).toBeCloseTo(25);
  });

  it("también compra lo que se pesca en el lago", () => {
    const sim = start((s) => { s.bag.catch = [{ stackId: "c1", speciesId: "gar", weightKg: 3, freshness: 1 }]; });
    expect(sim.quoteSale("ciudad", "pack", { gar: 1 }).cents).toBeGreaterThan(sim.quoteCatch(["c1"]) * 1.3);
    expect(sim.dispatch("market.sell", { buyerId: "ciudad", from: "pack", shares: { gar: 1 } }).ok).toBe(true);
    expect(sim.snapshot().inventory.catch).toHaveLength(0);
    expect(sim.dispatch("market.sell", { buyerId: "ciudad", from: "pack", shares: { gar: 1 } })).toEqual({ ok: false, error: "nothing_to_do" });
  });

  it("el autobús cobra, tarda y no pasa de noche", () => {
    const sim = start(), before = sim.snapshot();
    expect(sim.dispatch("travel.bus", { to: "city" }).ok).toBe(true);
    const after = sim.snapshot();
    expect(after.totalMinutes - before.totalMinutes).toBeCloseTo(city.bus.minutes);
    expect(before.moneyCents - after.moneyCents).toBe(city.bus.price * 100);
    expect(after.travel.visitedCity).toBe(true);
    wait(sim, 13);
    expect(sim.dispatch("travel.bus", { to: "valley" })).toEqual({ ok: false, error: "closed" });
  });

  it("guardar en plena ciudad conserva vehículos, carga y lugar; las partidas viejas reciben la bicicleta", () => {
    const sim = start();
    sim.dispatch("vehicle.buy", { vehicleId: "motorcycle", at: HERE });
    sim.dispatch("city.buyFeed", { sacks: 3, vehicleId: "motorcycle" });
    sim.dispatch("vehicle.board", { vehicleId: "motorcycle" });
    sim.dispatch("world.place", { at: { x: 640, z: -30, yaw: 1 }, inCity: true });
    expect(createSimulation({ save: sim.save() }).snapshot()).toEqual(sim.snapshot());
    const old = structuredClone(createSimulation({ seed: 1 }).save()) as unknown as { version: number; state: Record<string, unknown> };
    old.version = 2;
    flattenBag(old.state);
    delete old.state["travel"];
    expect(createSimulation({ save: old as unknown as SaveFile }).snapshot().travel.vehicles.map((v) => v.id)).toEqual(["bicycle"]);
  });
});
