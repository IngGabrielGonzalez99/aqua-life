import { describe, expect, it } from "vitest";
import { company, crew as rules, economy, species } from "@aqua/content";
import type { RoleId, ShiftId, TaskId } from "@aqua/content";
import { createSimulation } from "@aqua/sim";
import type { CrewLogEntry, CrewLogKind, GameSnapshot, SaveFile, Simulation } from "@aqua/sim";
import { flattenBag } from "./old-save.ts";

interface Person { id: string; name: string; role: RoleId; trait: string; skills: Record<string, number>; pace: number; care: number; wage: number; shift: ShiftId; resting: boolean; tasks: TaskId[]; mood: number; guidedUntil: number; workedToday: boolean; job: { task: TaskId; siteId: string | null; until: number } | null; mistakes: number; done: number }
interface Pond { readyAt: number; tempC: number; pollution: number; speciesId: string | null; count: number; avgG: number; stress: number; stocked: number; gutKg: number; feedKg: number; sick: number; deadCount: number; exchangedAt: number; [key: string]: unknown }
interface Draft {
  moneyCents: number; totalMinutes: number;
  farm: { storeKg: number; ponds: Record<string, Pond>; crates: object[] };
  travel: { owned: Record<string, { fuelL: number; condition: number; km: number; at: object | null; cargo: { sacks: number; gear: object; crates: object[]; fry: null } }>; driving: string | null };
  crew: { workers: Person[]; orders: { sellTo: string; feedSacks: number; reserveCents: number; restock: Record<string, string> }; board: object[] };
  commerce: { contracts: object[]; rivals: Record<string, { day: number }> };
}
const DAY = 24 * 60, tilapia = species.find((s) => s.id === "tilapia")?.farm;
let nextId = 0;
const roleTasks = (role: RoleId): TaskId[] => [...(rules.roles.find((r) => r.id === role)?.tasks ?? [])];
const person = (role: RoleId, over: Partial<Person> = {}): Person & Record<string, unknown> => ({
  id: `p${nextId++}`, name: `Persona ${nextId}`, bun: false, look: 1, role, trait: "steady", skills: { field: 0.6, water: 0.6, packing: 0.6, driving: 0.6, command: 0.6 }, pace: 1, care: 0.7, wage: economy.workerDailyWage[role],
  shift: "morning", resting: false, tasks: roleTasks(role), mood: 0.75, daysWorked: 0, hiredDay: 0, guidedUntil: 0, lateUntil: 0, workedToday: false, unpaidDays: 0, job: null, done: 0, mistakes: 0, ...over,
});
const pond = (over: Partial<Pond> = {}): Pond => ({
  startedAt: 0, readyAt: 0, tempC: 27, pollution: 0.05, speciesId: "tilapia", count: 120, avgG: 150, stress: 0.05, stocked: 120, stockedAt: 0, gutKg: 0, feedKg: 0, sick: 0, treatedUntil: 0, deadCount: 0, deadKg: 0, aerator: true, feeder: null, exchangedAt: -DAY, costCents: 0, ...over,
});
function start(change: (s: Draft) => void, seed = 7, at = 5 * 60): Simulation {
  const save = structuredClone(createSimulation({ seed }).save()) as unknown as { state: Draft }, { state } = save;
  state.totalMinutes = at; state.moneyCents = 2_000_000; state.farm.storeKg = 200; state.farm.ponds["site_old"] = pond();
  for (const r of Object.values(state.commerce.rivals)) r.day = 9_999;
  change(state);
  return createSimulation({ save: save as unknown as SaveFile });
}
const until = (sim: Simulation, minutes: number): void => { while (sim.snapshot().totalMinutes < minutes) sim.advance(0.5); };
const watch = (sim: Simulation): CrewLogEntry[] => { const log: CrewLogEntry[] = []; sim.on("crew.report", (e) => { log.push(e); }); return log; };
const kinds = (log: readonly CrewLogEntry[], kind: CrewLogKind): CrewLogEntry[] => log.filter((e) => e.kind === kind);
const readyPond = (s: GameSnapshot, siteId = "site_old") => { const p = s.farm.ponds.find((o) => o.siteId === siteId); if (p?.phase !== "ready") throw new Error("El estanque no está listo"); return p; };
const truck = () => ({ fuelL: 30, condition: 1, km: 0, at: null, base: "valley", cargo: { sacks: 0, gear: {}, crates: [], fry: null } });
const crate = (kg: number, over: object = {}) => ({ id: `t${nextId++}`, speciesId: "tilapia", kg, avgG: 500, freshness: 1, sick: false, ...over });
const perfect = { field: 1, water: 1, packing: 1, driving: 1, command: 1 };

describe("contratación", () => {
  it("el tablón siempre ofrece un ayudante y cambia cada pocos días o con un anuncio", () => {
    const sim = createSimulation({ seed: 3 }), first = sim.snapshot().crew;
    expect(first.board).toHaveLength(rules.board.size);
    expect(first.board[0]?.role).toBe("helper");
    expect(new Set(first.board.map((c) => c.name)).size).toBe(first.board.length);
    expect(sim.dispatch("crew.advertise", {}).ok).toBe(true);
    expect(sim.dispatch("crew.advertise", {})).toEqual({ ok: false, error: "already_owned" });
    sim.dispatch("time.sleep", {});
    expect(sim.snapshot().crew.board.map((c) => c.id)).not.toEqual(first.board.map((c) => c.id));
    const second = sim.snapshot().crew.board.map((c) => c.id);
    for (let i = 0; i < rules.board.days; i++) sim.dispatch("time.sleep", {});
    expect(sim.snapshot().crew.board.map((c) => c.id)).not.toEqual(second);
  });

  it("contratar quita el papelito, tiene cupo y pide poder pagar el primer día", () => {
    const poor = start((s) => { s.moneyCents = 100; }), id = poor.snapshot().crew.board[0]?.id ?? "";
    expect(poor.dispatch("crew.hire", { candidateId: id })).toEqual({ ok: false, error: "not_enough_money" });
    const sim = start(() => undefined), who = sim.snapshot().crew.board[0]?.id ?? "";
    expect(sim.dispatch("crew.hire", { candidateId: who }).ok).toBe(true);
    expect(sim.snapshot().crew.workers.map((w) => w.id)).toEqual([who]);
    expect(sim.dispatch("crew.hire", { candidateId: who })).toEqual({ ok: false, error: "unknown_id" });
    const full = start((s) => { s.crew.workers = Array.from({ length: rules.maxStaff }, () => person("helper")); });
    expect(full.dispatch("crew.hire", { candidateId: full.snapshot().crew.board[0]?.id ?? "" })).toEqual({ ok: false, error: "too_many" });
  });

  it("quien sabe más pide más, alrededor del salario de su puesto", () => {
    const wages: [number, number][] = [];
    for (let seed = 1; seed <= 60; seed++) for (const c of createSimulation({ seed }).snapshot().crew.board) {
      expect(c.wage).toBeGreaterThanOrEqual(economy.workerDailyWage[c.role] * 0.8);
      expect(c.wage).toBeLessThanOrEqual(economy.workerDailyWage[c.role] * 1.3);
      if (c.role === "helper") wages.push([c.skills.field ?? 0, c.wage]);
    }
    const mean = (list: [number, number][]): number => list.reduce((sum, [, w]) => sum + w, 0) / list.length;
    expect(mean(wages.filter(([s]) => s > 0.55))).toBeGreaterThan(mean(wages.filter(([s]) => s < 0.35)));
  });
});

describe("turnos y salarios", () => {
  it("solo trabaja en su turno y se le paga cada día trabajado, más caro de noche", () => {
    const sim = start((s) => { s.crew.workers = [person("helper", { id: "a" }), person("helper", { id: "b", shift: "night" }), person("helper", { id: "c", resting: true })]; });
    const present = (): string[] => sim.snapshot().crew.workers.filter((w) => w.present).map((w) => w.id);
    until(sim, 10 * 60);
    expect(present()).toEqual(["a"]);
    until(sim, 17 * 60);
    expect(present()).toEqual([]);
    until(sim, 23 * 60);
    expect(present()).toEqual(["b"]);
    const paid: number[] = [];
    sim.on("money.changed", (e) => { if (e.reason === "wages") paid.push(-e.deltaCents); });
    until(sim, DAY + 5);
    expect(paid).toEqual([100_00, 125_00]);
  });

  it("si no se le paga se desanima y se va; pagar de menos también cansa", () => {
    const sim = start((s) => { s.moneyCents = 0; s.crew.workers = [person("helper")]; }), log = watch(sim), left: string[] = [];
    sim.on("crew.quit", (e) => { left.push(e.name); });
    until(sim, 4 * DAY);
    expect(kinds(log, "unpaid").length).toBeGreaterThan(0);
    expect(left).toHaveLength(1);
    expect(sim.snapshot().crew.workers).toHaveLength(0);
    const cheap = start((s) => { s.crew.workers = [person("helper", { id: "poco", wage: 62 }), person("helper", { id: "justo", wage: 140 })]; });
    until(cheap, 5 * DAY);
    const mood = (id: string): number => cheap.snapshot().crew.workers.find((w) => w.id === id)?.mood ?? 0;
    expect(mood("poco")).toBeLessThan(0.75);
    expect(mood("justo")).toBeGreaterThan(0.75);
  });

  it("subir el salario anima, bajarlo desanima, y tiene límites", () => {
    const sim = start((s) => { s.crew.workers = [person("helper", { id: "a" })]; }), mood = (): number => sim.snapshot().crew.workers[0]?.mood ?? 0, before = mood();
    expect(sim.dispatch("crew.setWage", { workerId: "a", wage: 150 }).ok).toBe(true);
    expect(mood()).toBeGreaterThan(before);
    sim.dispatch("crew.setWage", { workerId: "a", wage: 80 });
    expect(mood()).toBeLessThan(before);
    expect(sim.dispatch("crew.setWage", { workerId: "a", wage: 10 }).ok).toBe(false);
  });

  it("despedir liquida el día empezado", () => {
    const sim = start((s) => { s.crew.workers = [person("helper", { id: "a" })]; });
    until(sim, 9 * 60);
    const before = sim.snapshot().moneyCents;
    expect(sim.dispatch("crew.dismiss", { workerId: "a" }).ok).toBe(true);
    expect(before - sim.snapshot().moneyCents).toBe(100_00);
    expect(sim.snapshot().crew.workers).toHaveLength(0);
  });
});

describe("tareas", () => {
  it("el ayudante alimenta, retira muertos y cosecha en la talla; el lote crece casi como con un buen jugador", () => {
    const sim = start((s) => { s.crew.workers = [person("helper", { skills: perfect, care: 1, guidedUntil: 1e9 })]; s.farm.ponds["site_old"] = pond({ deadCount: 3, avgG: 380 }); }), log = watch(sim);
    until(sim, 14 * 60);
    expect(readyPond(sim.snapshot()).dead).toBe(0);
    expect(sim.snapshot().farm.storeKg).toBeLessThan(200);
    sim.dispatch("crew.setOrders", { restock: { site_old: "none" } });
    until(sim, 6 * DAY);
    const [harvested] = kinds(log, "harvested");
    expect(harvested?.kg).toBeGreaterThan(40);
    expect(readyPond(sim.snapshot()).lot).toBeNull();
    expect(sim.snapshot().farm.crates.length).toBeGreaterThan(0);
  });

  it("vuelve a sembrar lo que se le pidió y respeta no sembrar y no cosechar", () => {
    const empty = (plan: string) => { const sim = start((s) => { s.crew.workers = [person("helper", { skills: perfect, care: 1 })]; s.farm.ponds["site_old"] = pond({ speciesId: null, count: 0, avgG: 0 }); s.crew.orders.restock = { site_old: plan }; }); until(sim, 14 * 60); return readyPond(sim.snapshot()).lot; };
    expect(empty("catfish")?.speciesId).toBe("catfish");
    expect(empty("catfish")?.crowding).toBeLessThanOrEqual(1);
    expect(empty("none")).toBeNull();
    const sim = start((s) => { s.crew.workers = [person("helper")]; s.farm.ponds["site_old"] = pond({ avgG: 600 }); });
    sim.dispatch("crew.setOrders", { harvest: false });
    until(sim, 14 * 60);
    expect(readyPond(sim.snapshot()).lot?.count).toBeGreaterThan(100);
  });

  it("el técnico cambia el agua sucia, trata enfermos y clasifica la cosecha", () => {
    const sim = start((s) => { s.crew.workers = [person("technician", { skills: perfect, care: 1 })]; s.farm.ponds["site_old"] = pond({ pollution: 0.5, sick: 0.2 }); s.farm.crates = [crate(60)]; }), log = watch(sim);
    until(sim, 12 * 60);
    expect(kinds(log, "exchanged")).toHaveLength(1);
    expect(kinds(log, "treated")).toHaveLength(1);
    const p = readyPond(sim.snapshot());
    expect(p.water.pollution).toBeLessThan(0.45);
    expect(p.lot?.treated).toBe(true);
    expect(sim.snapshot().farm.crates.every((c) => c.packed)).toBe(true);
    expect(sim.snapshot().crew.readings["site_old"]).toBeGreaterThan(0);
  });

  it("la cosecha empacada vale más y aguanta más", () => {
    const sim = (packed: boolean) => start((s) => { s.farm.crates = [crate(40, packed ? { packed } : {})]; }, 7, 9 * 60), value = (s: Simulation): number => s.quoteSale("granja", "farm", { tilapia: 1 }).cents, plain = sim(false), packed = sim(true);
    expect(value(packed)).toBeGreaterThan(value(plain) * 1.03);
    until(plain, DAY); until(packed, DAY);
    expect(packed.snapshot().farm.crates[0]?.freshness).toBeGreaterThan((plain.snapshot().farm.crates[0]?.freshness ?? 1) + 0.1);
  });

  it("solo hace lo que tiene asignado, en el orden pedido", () => {
    const sim = start((s) => { s.crew.workers = [person("helper", { id: "a", skills: perfect, care: 1 })]; s.farm.ponds["site_old"] = pond({ deadCount: 5 }); });
    expect(sim.dispatch("crew.setTasks", { workerId: "a", tasks: ["clean"] }).ok).toBe(true);
    expect(sim.dispatch("crew.setTasks", { workerId: "a", tasks: ["haul"] })).toEqual({ ok: false, error: "unknown_id" });
    until(sim, 14 * 60);
    expect(readyPond(sim.snapshot()).dead).toBe(0);
    expect(sim.snapshot().farm.storeKg).toBe(200);
  });

  it("el encargado orienta al equipo, pide alimento y vende a don Chuy si nadie maneja", () => {
    const sim = start((s) => { s.crew.workers = [person("helper", { id: "a" }), person("manager", { skills: perfect, care: 1 })]; s.farm.storeKg = 3; s.farm.crates = [crate(50)]; }), log = watch(sim);
    until(sim, 12 * 60);
    expect(sim.snapshot().crew.workers.find((w) => w.id === "a")?.guided).toBe(true);
    expect(kinds(log, "ordered").length).toBeGreaterThan(0);
    expect(kinds(log, "sold")[0]?.cents).toBeGreaterThan(0);
    expect(sim.snapshot().farm.storeKg).toBeGreaterThan(50);
    const keep = start((s) => { s.crew.workers = [person("manager")]; s.crew.orders.sellTo = "hold"; s.farm.crates = [crate(50)]; });
    until(keep, 13 * 60);
    expect(keep.snapshot().farm.crates.reduce((n, c) => n + c.kg, 0)).toBeCloseTo(50);
  });

  it("nadie gasta la reserva que pide el jugador", () => {
    const sim = start((s) => { s.moneyCents = 50_000; s.crew.orders.reserveCents = 50_000; s.crew.workers = [person("technician"), person("manager")]; s.farm.storeKg = 0; s.farm.ponds["site_old"] = pond({ pollution: 0.6, sick: 0.2 }); }), log = watch(sim);
    until(sim, 13 * 60);
    expect(sim.snapshot().moneyCents).toBe(50_000);
    expect(kinds(log, "no_money")).toHaveLength(1);
  });
});

describe("chofer", () => {
  const withTruck = (change: (s: Draft) => void = () => undefined): Simulation => start((s) => { s.travel.owned["pickup"] = truck(); s.farm.crates = [crate(200)]; s.farm.storeKg = 40; s.crew.workers = [person("driver", { id: "d", skills: perfect, care: 1 })]; change(s); });

  it("lleva la cosecha, vende, carga gasolina y regresa con alimento; mientras tanto el vehículo no está", () => {
    const sim = withTruck(), log = watch(sim), before = sim.snapshot().moneyCents, pickup = () => sim.snapshot().travel.vehicles.find((v) => v.id === "pickup");
    until(sim, 8 * 60);
    expect(pickup()?.outWith).toBeTruthy();
    expect(sim.dispatch("vehicle.board", { vehicleId: "pickup" })).toEqual({ ok: false, error: "vehicle_out" });
    expect(sim.dispatch("cargo.unload", { vehicleId: "pickup", what: "crates", amount: 10 })).toEqual({ ok: false, error: "vehicle_out" });
    expect(sim.dispatch("crew.dismiss", { workerId: "d" })).toEqual({ ok: false, error: "wrong_state" });
    until(sim, 13 * 60);
    expect(kinds(log, "back")).toHaveLength(1);
    expect(pickup()?.outWith).toBeNull();
    expect(pickup()?.km).toBeCloseTo(2 * economy.cityDistanceKm);
    expect(sim.snapshot().moneyCents).toBeGreaterThan(before);
    expect(sim.snapshot().farm.storeKg).toBeGreaterThan(150);
    expect(sim.snapshot().farm.crates).toHaveLength(0);
  });

  it("entrega los pedidos abiertos antes de vender y aparta lo de los próximos", () => {
    const contract = (id: string, dueDay: number) => ({ id, clientId: "perla", speciesId: "tilapia", kg: 60, every: 5, deliveries: 3, minG: 440, minFresh: 0.4, centsPerKg: 5_500, dueDay, done: 0, missed: 0 });
    const sim = withTruck((s) => { s.commerce.contracts = [contract("hoy", 1), contract("luego", 5)]; }), log = watch(sim);
    until(sim, 13 * 60);
    expect(kinds(log, "delivered")).toHaveLength(1);
    expect(sim.snapshot().commerce.contracts.find((c) => c.id === "hoy")?.done).toBe(1);
    expect(sim.snapshot().farm.crates.reduce((n, c) => n + c.kg, 0)).toBeCloseTo(60, 0);
    expect(kinds(log, "city_sale")[0]?.kg).toBeCloseTo(80, 0);
  });

  it("con experiencia reparte entre compradores y saca más", () => {
    const earned = (driving: number): number => { const sim = withTruck((s) => { s.farm.crates = [crate(500)]; s.crew.workers = [person("driver", { skills: { ...perfect, driving }, care: 1, guidedUntil: 1e9 })]; }), log = watch(sim); until(sim, 14 * 60); return kinds(log, "city_sale").reduce((n, e) => n + e.cents, 0); };
    expect(earned(1)).toBeGreaterThan(earned(0.4));
  });

  it("no toma el vehículo que usa el jugador ni uno sin gasolina o lejos de la granja", () => {
    const trips = (change: (s: Draft) => void): number => { const sim = withTruck(change), log = watch(sim); until(sim, 12 * 60); return kinds(log, "left").length; }, pickup = (s: Draft) => s.travel.owned["pickup"] ?? truck();
    expect(trips(() => undefined)).toBe(1);
    expect(trips((s) => { s.travel.driving = "pickup"; })).toBe(0);
    expect(trips((s) => { pickup(s).fuelL = 0.2; })).toBe(0);
    expect(trips((s) => { pickup(s).at = { x: 680, z: -54, yaw: 0 }; })).toBe(0);
  });
});

describe("errores y supervisión", () => {
  const seeds = Array.from({ length: 40 }, (_, i) => i + 1);
  /** Fallas de una semana, sumando varias partidas. */
  const mistakes = (over: Partial<Person>, extra: Person[] = [], ponds = 1): number => seeds.reduce((sum, seed) => {
    const sim = start((s) => { s.crew.workers = [person("helper", { id: "a", ...over }), ...extra.map((p) => ({ ...p }))]; ["site_old", "site_north", "site_east", "site_south"].slice(0, ponds).forEach((id) => { s.farm.ponds[id] = pond(); }); s.farm.storeKg = 300; }, seed);
    for (let i = 0; i < 4; i++) sim.dispatch("time.sleep", {});
    return sum + (sim.snapshot().crew.workers.find((w) => w.id === "a")?.mistakes ?? 0);
  }, 0);

  it("falla más quien sabe poco y quien trabaja sin que nadie lo oriente", () => {
    const green = mistakes({ skills: { field: 0.1, packing: 0.1 }, care: 0.4 }), expert = mistakes({ skills: { field: 0.95, packing: 0.95 }, care: 0.9 }), guided = mistakes({ skills: { field: 0.1, packing: 0.1 }, care: 0.4, guidedUntil: 1e9 });
    expect(green).toBeGreaterThan(expert * 3);
    expect(green).toBeGreaterThan(guided * 1.6);
  });

  it("orientar dura un día, solo sirve con quien está, y con práctica aprende", () => {
    const sim = start((s) => { s.crew.workers = [person("helper", { id: "a", skills: { field: 0.2, packing: 0.2 } })]; });
    expect(sim.dispatch("crew.guide", { workerId: "a" }).ok).toBe(true);
    expect(sim.snapshot().crew.workers[0]?.guided).toBe(true);
    expect(sim.dispatch("crew.guide", { workerId: "a" })).toEqual({ ok: false, error: "too_soon" });
    until(sim, 5 * 60 + DAY + 30);
    expect(sim.snapshot().crew.workers[0]?.guided).toBe(false);
    until(sim, 8 * DAY);
    expect(sim.snapshot().crew.workers[0]?.skills.field).toBeGreaterThan(0.22);
  });

  it("los errores dejan huella: ración doble en el agua o un estanque sin comer", () => {
    const log: CrewLogEntry[] = [];
    let forgotten = 0, overfed = 0;
    for (const seed of seeds) {
      const sim = start((s) => { s.crew.workers = [person("helper", { skills: { field: 0, packing: 0 }, care: 0, tasks: ["feed"] })]; }, seed);
      sim.on("crew.report", (e) => { log.push(e); if (e.kind === "slip_overfed" && readyPond(sim.snapshot()).feedKg > (readyPond(sim.snapshot()).lot?.dailyKg ?? 99)) overfed++; });
      until(sim, 13 * 60);
      if (kinds(log.splice(0), "slip_forgot").length > 0 && readyPond(sim.snapshot()).feedKg === 0 && (readyPond(sim.snapshot()).lot?.hunger ?? 0) > 0.9) forgotten++;
    }
    expect(overfed).toBeGreaterThan(0);
    expect(forgotten).toBeGreaterThan(0);
  });
});

describe("la granja sin el jugador", () => {
  const team = (): Person[] => [person("helper"), person("technician"), person("driver"), person("manager")];
  const farmOf = (workers: Person[], seed: number): Simulation => start((s) => {
    s.moneyCents = 600_000; s.crew.workers = workers; s.farm.storeKg = 300; s.travel.owned["pickup"] = truck();
    s.farm.ponds["site_old"] = pond({ count: 130, avgG: 430 }); s.farm.ponds["site_north"] = pond({ count: 190, avgG: 200 }); s.farm.ponds["site_east"] = pond({ count: 190, avgG: 60, speciesId: "carp" }); s.farm.ponds["site_south"] = pond({ count: 600, avgG: 260 });
  }, seed);
  const wealth = (sim: Simulation): number => { const s = sim.snapshot(); return s.moneyCents + s.farm.ponds.reduce((sum, p) => sum + (p.phase === "ready" && p.lot ? p.lot.count * p.lot.avgG * 3 : 0), 0); };

  it("opera una semana entera: se alimenta, se cosecha, se vende y se resiembra", () => {
    const growth: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const sim = farmOf(team(), seed), log = watch(sim), before = wealth(sim);
      until(sim, 5 * 60 + 7 * DAY);
      const s = sim.snapshot();
      expect(kinds(log, "harvested").length).toBeGreaterThan(0);
      expect(kinds(log, "city_sale").length).toBeGreaterThan(0);
      expect(kinds(log, "stocked").length).toBeGreaterThan(0);
      for (const p of s.farm.ponds) if (p.phase === "ready" && p.lot) expect(p.lot.count / p.lot.stocked).toBeGreaterThan(0.75);
      expect(s.crew.workers).toHaveLength(4);
      growth.push(wealth(sim) / before);
    }
    // Una semana suelta puede cerrar con la cosecha todavía en la bodega; la racha tiene que ganar
    expect(Math.min(...growth)).toBeGreaterThan(0.7);
    expect(growth.reduce((a, b) => a + b, 0) / growth.length).toBeGreaterThan(1.05);
  });

  it("sin nadie, esa misma semana se pierde", () => {
    const alone = farmOf([], 1);
    until(alone, 5 * 60 + 7 * DAY);
    const crew = farmOf(team(), 1);
    until(crew, 5 * 60 + 7 * DAY);
    expect(wealth(alone)).toBeLessThan(wealth(crew) * 0.8);
  }, 20_000);

  it("también trabajan mientras el jugador duerme, y guardar a media jornada no cambia nada", () => {
    const sleeper = farmOf(team(), 4), log = watch(sleeper);
    for (let i = 0; i < 7; i++) sleeper.dispatch("time.sleep", {});
    expect(kinds(log, "city_sale").length).toBeGreaterThan(0);
    const a = farmOf(team(), 5);
    until(a, 9 * 60);
    const b = createSimulation({ save: JSON.parse(JSON.stringify(a.save())) as SaveFile });
    until(a, 3 * DAY); until(b, 3 * DAY);
    expect(b.save()).toEqual(a.save());
  });

  it("abre partidas de la versión 4, anteriores al personal", () => {
    const save = structuredClone(createSimulation({ seed: 2 }).save()) as unknown as { version: number; state: Record<string, unknown> };
    save.version = 4;
    flattenBag(save.state);
    delete save.state["crew"];
    const { crew } = createSimulation({ save: save as unknown as SaveFile }).snapshot();
    expect(crew.workers).toEqual([]);
    expect(crew.board).toHaveLength(rules.board.size);
  });
});

it("los datos del personal son coherentes", () => {
  for (const role of rules.roles) { expect(economy.workerDailyWage[role.id]).toBeGreaterThan(0); for (const t of role.tasks) expect(rules.tasks.some((d) => d.id === t)).toBe(true); }
  for (const t of rules.tasks) expect(rules.roles.some((r) => r.tasks.includes(t.id))).toBe(true);
  expect(rules.names.length).toBeGreaterThanOrEqual(Math.max(...company.levels.map((l) => l.staff)) + rules.board.size);
  expect(tilapia?.harvestG).toBe(500);
});
