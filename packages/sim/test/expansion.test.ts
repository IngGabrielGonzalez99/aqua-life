import { describe, expect, it } from "vitest";
import { city, company as companyDef, economy, farm as farmDef, market, species } from "@aqua/content";
import type { ProductForm } from "@aqua/content";
import { createSimulation } from "@aqua/sim";
import type { GameSnapshot, SaveFile, Simulation } from "@aqua/sim";
import { flattenBag } from "./old-save.ts";

interface Crate { id: string; speciesId: string; kg: number; avgG: number; freshness: number; sick: boolean; form?: ProductForm }
interface Farm { storeKg: number; ponds: Record<string, Record<string, unknown>>; crates: Crate[]; dryUntil: number; batch: object | null }
interface Draft {
  moneyCents: number; totalMinutes: number; farm: Farm; sierra: Farm;
  travel: { owned: Record<string, { fuelL: number; base: string; at: object | null; cargo: { crates: Crate[] } }> };
  crew: { workers: object[] }; sierraCrew: { workers: object[] };
  commerce: { delivered: number; upgrades: Record<string, number>; contracts: object[]; rivals: Record<string, { day: number }>; company: { level: number; highlands: boolean; loan: { owedCents: number; late: number } | null; lateEver: number; seal: { nextAudit: number; strikes: number; last: object | null } | null } };
  ledger: { soldKg: number }; accounts: { day: number; sales: Record<string, number>; costs: Record<string, number>; kg: number }[];
}
const DAY = 24 * 60, SEASON = economy.calendar.daysPerSeason;
let nextId = 0;
const crate = (speciesId: string, kg: number, over: Partial<Crate> = {}): Crate => ({ id: `x${nextId++}`, speciesId, kg, avgG: species.find((s) => s.id === speciesId)?.farm?.harvestG ?? 500, freshness: 1, sick: false, ...over });
const canal = (over: object = {}) => ({
  startedAt: 0, readyAt: 0, tempC: 14, pollution: 0.05, speciesId: "trout", count: 200, avgG: 200, stress: 0.05, stocked: 200, stockedAt: 0, gutKg: 0, feedKg: 0, sick: 0, treatedUntil: 0, deadCount: 0, deadKg: 0, aerator: false, feeder: null, exchangedAt: -DAY, costCents: 0, ...over,
});
const vehicle = (base = "valley", crates: Crate[] = []) => ({ fuelL: 80, condition: 1, km: 0, at: null, base, cargo: { sacks: 0, gear: {}, crates, fry: null } });

function start(change: (s: Draft) => void, { seed = 5, at = 9 * 60 } = {}): Simulation {
  const save = structuredClone(createSimulation({ seed }).save()) as unknown as { state: Draft }, { state } = save;
  state.totalMinutes = at; state.moneyCents = 10_000_000;
  for (const r of Object.values(state.commerce.rivals)) r.day = 9_999;
  change(state);
  return createSimulation({ save: save as unknown as SaveFile });
}
/** Con la sierra ya abierta. */
const highlands = (change: (s: Draft) => void = () => undefined, options = {}): Simulation => start((s) => { s.commerce.company.level = 2; s.commerce.company.highlands = true; change(s); }, options);
const until = (sim: Simulation, minutes: number): void => { while (sim.snapshot().totalMinutes < minutes) sim.advance(0.5); };
const race = (s: GameSnapshot, id: string) => { const p = s.sierra.farm.ponds.find((o) => o.siteId === id); if (p?.phase !== "ready") throw new Error("El canal no está listo"); return p; };

describe("empresa", () => {
  it("cada nivel pide logros reales y dinero, y abre más gente, contratos y crédito", () => {
    const sim = start(() => undefined);
    expect(sim.dispatch("company.upgrade", {})).toEqual({ ok: false, error: "no_papers" });
    const ready = start((s) => { s.ledger.soldKg = 400; }), before = ready.snapshot();
    expect(before.commerce.company.next?.ready).toBe(true);
    expect(ready.dispatch("company.upgrade", {}).ok).toBe(true);
    const after = ready.snapshot();
    expect(before.moneyCents - after.moneyCents).toBe((companyDef.levels[1]?.price ?? 0) * 100);
    expect(after.commerce.company.maxStaff).toBeGreaterThan(before.commerce.company.maxStaff);
    expect(after.commerce.company.loanLimitCents).toBeGreaterThan(before.commerce.company.loanLimitCents);
    expect(ready.dispatch("company.upgrade", {})).toEqual({ ok: false, error: "no_papers" });
  });

  it("el préstamo entra de golpe, se paga cada mañana y no cuenta como venta", () => {
    const sim = start((s) => { s.commerce.company.level = 1; }), before = sim.snapshot().moneyCents;
    expect(sim.dispatch("company.borrow", { amount: 40_000 })).toEqual({ ok: false, error: "no_papers" });
    expect(sim.dispatch("company.borrow", { amount: 15_000 }).ok).toBe(true);
    expect(sim.dispatch("company.borrow", { amount: 5_000 })).toEqual({ ok: false, error: "already_owned" });
    const taken = sim.snapshot(), owed = taken.commerce.company.loan?.owedCents ?? 0;
    expect(taken.moneyCents).toBe(before + 1_500_000);
    expect(taken.ledger.today.earnedCents).toBe(0);
    expect(owed).toBeGreaterThan(1_500_000);
    sim.dispatch("time.sleep", {});
    expect(sim.snapshot().commerce.company.loan?.owedCents).toBe(owed - (taken.commerce.company.loan?.perDayCents ?? 0));
    expect(sim.dispatch("company.repay", { amountCents: owed })).toEqual({ ok: false, error: "closed" });
    until(sim, DAY + 10 * 60);
    expect(sim.dispatch("company.repay", { amountCents: owed }).ok).toBe(true);
    expect(sim.snapshot().commerce.company.loan).toBeNull();
  });

  it("fallar pagos cuesta recargo y a la larga cierra el crédito", () => {
    const sim = start((s) => { s.commerce.company.level = 1; });
    sim.dispatch("company.borrow", { amount: 15_000 });
    const save = sim.save() as unknown as { state: Draft };
    save.state.moneyCents = 0;
    const broke = createSimulation({ save: save as unknown as SaveFile }), owed = broke.snapshot().commerce.company.loan?.owedCents ?? 0;
    for (let i = 0; i < companyDef.loan.badAfter; i++) broke.dispatch("time.sleep", {});
    const { loan, loanLimitCents } = broke.snapshot().commerce.company;
    expect(loan?.late).toBe(companyDef.loan.badAfter);
    expect(loan?.owedCents).toBeGreaterThan(owed);
    expect(loanLimitCents).toBe(0);
  });

  it("los impuestos son una parte de la ganancia de la estación y con pérdidas no se paga", () => {
    const at = (SEASON - 1) * DAY + 20 * 60, paid = (sales: number, costs: number, level = 2): number => {
      const sim = start((s) => { s.commerce.company.level = level; s.accounts = [{ day: 3, sales: { pescaderia: sales }, costs: { wages: costs }, kg: 10 }]; }, { at });
      let cents = 0;
      sim.on("company.tax", (e) => { cents = e.cents; });
      sim.dispatch("time.sleep", {});
      return cents;
    };
    expect(paid(1_000_000, 400_000)).toBeCloseTo(600_000 * (companyDef.levels[2]?.tax ?? 0), -3);
    expect(paid(400_000, 1_000_000)).toBe(0);
    expect(paid(1_000_000, 400_000, 1)).toBe(0);
  });

  it("el sello mejora el precio y se pierde al fallar dos inspecciones", () => {
    const goods = [crate("tilapia", 60)], sealed = start((s) => { s.commerce.company.level = 2; s.travel.owned.truck = vehicle("valley", goods); });
    const before = sealed.quoteSale("ciudad", "truck", { tilapia: 1 });
    expect(before.refused).toBeNull();
    expect(sealed.dispatch("company.seal", {}).ok).toBe(true);
    expect(sealed.quoteSale("ciudad", "truck", { tilapia: 1 }).cents / before.cents).toBeCloseTo(1 + companyDef.seal.bonus, 2);
    const dirty = start((s) => { s.commerce.company.level = 2; s.commerce.company.seal = { nextAudit: 1, strikes: 1, last: null }; s.farm.ponds.site_old = canal({ speciesId: "tilapia", tempC: 27, pollution: 0.95, count: 50 }); }), results: boolean[] = [];
    dirty.on("company.audit", (e) => { results.push(e.lost); expect(e.fault).toBe("dirty"); expect(e.siteId).toBe("site_old"); });
    dirty.dispatch("time.sleep", {});
    expect(results).toEqual([true]);
    expect(dirty.snapshot().commerce.company.seal).toBeNull();
  });
});

describe("la sierra", () => {
  it("se abre con papeles y ahí solo se crían especies de agua fría", () => {
    const small = start(() => undefined);
    expect(small.dispatch("company.openHighlands", {})).toEqual({ ok: false, error: "no_papers" });
    expect(small.dispatch("farm.build", { siteId: "race_c" }).ok).toBe(false);
    const sim = start((s) => { s.commerce.company.level = 2; s.farm.ponds.site_old = canal({ speciesId: null, count: 0, tempC: 26 }); });
    expect(sim.dispatch("company.openHighlands", {}).ok).toBe(true);
    expect(sim.dispatch("farm.build", { siteId: "race_c" }).ok).toBe(true);
    until(sim, 3 * DAY + 10 * 60);
    expect(sim.dispatch("city.buyFry", { speciesId: "tilapia", count: 50, vehicleId: null }).ok).toBe(true);
    expect(sim.dispatch("farm.stock", { siteId: "race_c" })).toEqual({ ok: false, error: "not_available_here" });
    expect(sim.dispatch("farm.stock", { siteId: "site_old" }).ok).toBe(true);
    expect(sim.dispatch("city.buyFry", { speciesId: "trout", count: 50, vehicleId: null }).ok).toBe(true);
    expect(sim.dispatch("farm.stock", { siteId: "race_c" }).ok).toBe(true);
    expect(race(sim.snapshot(), "race_c").lot?.speciesId).toBe("trout");
    expect(sim.dispatch("farm.exchangeWater", { siteId: "race_c" })).toEqual({ ok: false, error: "not_available_here" });
  });

  it("las compuertas reparten el agua del arroyo sin pasar de lo que trae", () => {
    const summer = SEASON * DAY + 9 * 60, sim = highlands((s) => { s.sierra.ponds.race_c = canal(); s.sierra.ponds.race_d = canal(); }, { at: summer });
    const { streamLps } = sim.snapshot().sierra.farm, flows = () => ["race_c", "race_d"].map((id) => race(sim.snapshot(), id).flow?.lps ?? 0) as [number, number];
    const [c, d] = flows();
    expect(c + d).toBeLessThanOrEqual(streamLps + 1e-6);
    expect(sim.dispatch("farm.setGate", { siteId: "race_d", gate: 0.2 }).ok).toBe(true);
    const [more, less] = flows();
    expect(more).toBeGreaterThan(c);
    expect(less).toBeLessThan(d);
    expect(sim.dispatch("farm.setGate", { siteId: "race_c", gate: 2 }).ok).toBe(false);
  });

  it("un canal lleno con la compuerta cerrada se queda sin oxígeno; abierto está bien", () => {
    const run = (gate: number) => { const sim = highlands((s) => { s.sierra.ponds.race_c = canal({ count: 330, stocked: 330, avgG: 320, gate }); s.sierra.storeKg = 100; }); until(sim, 3 * DAY); return race(sim.snapshot(), "race_c"); };
    const open = run(1), shut = run(0.02);
    expect(open.water.o2).toBeGreaterThan(shut.water.o2 + 1);
    expect(shut.lot?.count ?? 0).toBeLessThan((open.lot?.count ?? 0) * 0.95);
  });

  it("en verano el arroyo a veces baja unos días y luego se recupera", () => {
    let dry = 0, back = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const sim = highlands((s) => { s.sierra.ponds.race_c = canal({ speciesId: null, count: 0 }); }, { seed, at: SEASON * DAY + 6 * 60 }), normal = sim.snapshot().sierra.farm.streamLps;
      sim.on("farm.stream", (e) => { if (e.dry) dry++; else back++; });
      for (let day = 0; day < 20; day++) { sim.dispatch("time.sleep", {}); const { farm } = sim.snapshot().sierra; if (farm.dry) expect(farm.streamLps).toBeCloseTo(normal * farmDef.stream.dry.factor); }
    }
    expect(dry).toBeGreaterThan(3);
    expect(back).toBeGreaterThan(dry - 6);
  });

  it("una partida de la Fase 5 abre con la sierra cerrada y lo suyo intacto", () => {
    const old = structuredClone(start((s) => { s.farm.crates = [crate("carp", 12)]; s.travel.owned.pickup = vehicle(); }).save()) as unknown as { version: number; state: Record<string, unknown> & Draft };
    old.version = 5;
    flattenBag(old.state);
    for (const key of ["sierra", "sierraCrew"]) Reflect.deleteProperty(old.state, key);
    for (const key of ["batch", "dryUntil", "region"]) Reflect.deleteProperty(old.state.farm, key);
    Reflect.deleteProperty(old.state.commerce, "company");
    for (const v of Object.values(old.state.travel.owned)) Reflect.deleteProperty(v, "base");
    const s = createSimulation({ save: old as unknown as SaveFile }).snapshot();
    expect(s.commerce.company.level).toBe(0);
    expect(s.commerce.company.highlands).toBe(false);
    expect(s.farm.crates.map((c) => c.kg)).toEqual([12]);
    expect(s.travel.vehicles.find((v) => v.id === "pickup")?.base).toBe("valley");
    expect(s.sierra.farm.ponds.every((p) => p.phase === "wild")).toBe(true);
  });
});

describe("proceso, camiones y la capital", () => {
  it("la planta convierte pescado entero en filete: menos kilos, más precio por kilo", () => {
    const sim = start((s) => { s.farm.crates = [crate("tilapia", 60)]; }), form = market.forms.fillet;
    expect(sim.dispatch("plant.start", { region: "valley", speciesId: "tilapia", kg: 60 }).ok).toBe(false);
    const built = start((s) => { s.farm.crates = [crate("tilapia", 60)]; s.commerce.upgrades.plant = 0; });
    expect(built.dispatch("plant.start", { region: "valley", speciesId: "tilapia", kg: 60 }).ok).toBe(true);
    expect(built.dispatch("plant.start", { region: "valley", speciesId: "tilapia", kg: 10 })).toEqual({ ok: false, error: "wrong_state" });
    expect(built.snapshot().farm.crates).toHaveLength(0);
    until(built, DAY + 12 * 60);
    const [out] = built.snapshot().farm.crates;
    expect(out?.form).toBe("fillet");
    expect(out?.kg).toBeCloseTo(60 * form.yield);
    const quote = (goods: Crate[], key: string) => start((s) => { s.travel.owned.truck = vehicle("valley", goods); }, { at: 12 * 60 }).quoteSale("portal", "truck", { [key]: 1 });
    const whole = quote([crate("tilapia", 20)], "tilapia"), fillet = quote([crate("tilapia", 20 * form.yield, { form: "fillet" })], "tilapia:fillet");
    expect(fillet.refused).toBeNull();
    expect(fillet.cents).toBeGreaterThan(whole.cents);
  });

  it("la caja fría conserva mejor que la batea", () => {
    const age = (id: string): number => { const sim = start((s) => { s.travel.owned[id] = vehicle("valley", [crate("trout", 50)]); }); until(sim, 21 * 60); return sim.snapshot().travel.vehicles.find((v) => v.id === id)?.cargo.crates[0]?.freshness ?? 0; };
    expect(age("reefer")).toBeGreaterThan(age("truck") + 0.05);
  });

  it("el pez vivo necesita su camión y solo viaja en él", () => {
    const pond = { count: 100, avgG: 400 }, without = highlands((s) => { s.sierra.ponds.race_c = canal(pond); });
    expect(without.dispatch("farm.harvest", { siteId: "race_c", share: 1, live: true })).toEqual({ ok: false, error: "no_vehicle" });
    const sim = highlands((s) => { s.sierra.ponds.race_c = canal(pond); s.travel.owned.livehaul = vehicle("highlands"); s.travel.owned.truck = vehicle("highlands"); });
    expect(sim.dispatch("farm.harvest", { siteId: "race_c", share: 1, live: true }).ok).toBe(true);
    expect(sim.snapshot().sierra.farm.crates.every((c) => c.form === "live")).toBe(true);
    expect(sim.dispatch("cargo.load", { vehicleId: "truck", what: "crates", amount: 999, region: "highlands" })).toEqual({ ok: false, error: "nothing_to_do" });
    expect(sim.dispatch("cargo.load", { vehicleId: "livehaul", what: "crates", amount: 999, region: "highlands" }).ok).toBe(true);
    expect(sim.snapshot().sierra.farm.crates).toHaveLength(0);
  });

  it("el viaje a la capital cobra lo cotizado, gasta tiempo y pide camión y horario", () => {
    const load = () => [crate("trout", 300)], small = start((s) => { s.travel.owned.pickup = vehicle("valley", load()); });
    expect(small.dispatch("travel.capital", { vehicleId: "pickup", shares: { trout: 1 } }).ok).toBe(false);
    const papers = start((s) => { s.travel.owned.reefer = vehicle("valley", load()); });
    expect(papers.dispatch("travel.capital", { vehicleId: "reefer", shares: { trout: 1 } })).toEqual({ ok: false, error: "no_papers" });
    const sim = start((s) => { s.commerce.company.level = 2; s.travel.owned.reefer = vehicle("valley", load()); }), quote = sim.quoteCapital("reefer", { trout: 1 }), before = sim.snapshot();
    expect(quote.refused).toBeNull();
    expect(quote.arrival).toBeLessThan(1);
    expect(sim.dispatch("travel.capital", { vehicleId: "reefer", shares: { trout: 1 } }).ok).toBe(true);
    const after = sim.snapshot(), v = after.travel.vehicles.find((o) => o.id === "reefer");
    expect(after.moneyCents - before.moneyCents).toBe(quote.cents - city.capital.toll * 100);
    expect(after.totalMinutes - before.totalMinutes).toBeGreaterThanOrEqual(city.capital.outMinutes + city.capital.backMinutes);
    expect(v?.cargo.crates).toHaveLength(0);
    expect(80 - (v?.fuelL ?? 0)).toBeCloseTo(quote.fuelL, 0);
    const late = start((s) => { s.commerce.company.level = 2; s.travel.owned.reefer = vehicle("valley", load()); }, { at: 19 * 60 });
    expect(late.quoteCapital("reefer", { trout: 1 }).refused).toBe("closed");
  });

  it("la capital paga mejor que la ciudad con el camión lleno; con poca carga casi no se nota", () => {
    const net = (kg: number) => {
      const sim = start((s) => { s.commerce.company.level = 2; s.travel.owned.reefer = vehicle("valley", [crate("trout", kg)]); }), capital = sim.quoteCapital("reefer", { trout: 1 });
      return { capital: capital.refused ? 0 : capital.cents - capital.costCents, town: sim.quoteSale("ciudad", "reefer", { trout: 1 }).cents };
    };
    const big = net(500), little = net(65);
    expect(big.capital).toBeGreaterThan(big.town);
    expect(little.capital / little.town).toBeLessThan(1.1);
  });
});
