import { describe, expect, it } from "vitest";
import { city, company as companyDef, economy, farm as farmDef, items, legends, market } from "@aqua/content";
import { createSimulation } from "@aqua/sim";
import type { Simulation } from "@aqua/sim";

const YARD = { x: 0, z: 0, yaw: 0 };
/** Deja pasar el tiempo hasta las diez de la mañana de otro día, con la ciudad abierta. */
const morning = (sim: Simulation): void => { const { day } = sim.snapshot().date; do sim.advance(30); while (sim.snapshot().date.day === day || sim.snapshot().date.hour !== 10); };
const all = (results: readonly { ok: boolean }[]): void => { for (const r of results) expect(r).toMatchObject({ ok: true }); };

describe("partida de prueba", () => {
  it("empieza con diez millones y las historias contadas, sin nada comprado", () => {
    const s = createSimulation({ seed: 4, trial: true }).snapshot(), fresh = createSimulation({ seed: 4 }).snapshot();
    expect(s.moneyCents).toBe(economy.trialMoney * 100);
    expect(s.legends.map((l) => [l.id, l.heard, l.count])).toEqual(legends.map((l) => [l.id, true, 0]));
    expect(s.gear).toEqual(fresh.gear);
    expect(s.travel.vehicles).toEqual(fresh.travel.vehicles);
    expect(s.commerce.company.level).toBe(0);
    expect(fresh.moneyCents).toBe(economy.startingMoney * 100);
  });

  it("deja comprar, contratar y construir todo hasta el último nivel", () => {
    const sim = createSimulation({ seed: 4, trial: true });
    morning(sim);
    all(items.filter((i) => i.id !== "rod_basic").map((i) => sim.dispatch("shop.buy", { itemId: i.id })));
    all(city.forSale.map((vehicleId) => sim.dispatch("vehicle.buy", { vehicleId, at: YARD })));
    all([sim.dispatch("company.upgrade", {})]);
    // Dos contratados: lo pide el tercer nivel
    all(sim.snapshot().crew.board.slice(0, 2).map((c) => sim.dispatch("crew.hire", { candidateId: c.id })));
    expect(sim.snapshot().crew.workers).toHaveLength(2);
    all([sim.dispatch("company.upgrade", {}), sim.dispatch("company.openHighlands", {}), sim.dispatch("company.seal", {})]);
    all(farmDef.sites.map((site) => sim.dispatch("farm.build", { siteId: site.id })));
    all(market.upgrades.map((u) => sim.dispatch("city.order", { upgradeId: u.id })));
    for (let i = 0; i < 3; i++) morning(sim);
    all([sim.dispatch("company.upgrade", {})]);
    const s = sim.snapshot();
    expect(s.commerce.company.level).toBe(companyDef.levels.length - 1);
    expect(s.travel.vehicles).toHaveLength(city.forSale.length + 1);
    expect([...s.farm.ponds, ...s.sierra.farm.ponds].every((p) => p.phase !== "wild" && p.phase !== "building")).toBe(true);
    expect(s.moneyCents).toBeGreaterThan(9_500_000 * 100);
  });

  it("se guarda y se abre como cualquier otra", () => {
    const sim = createSimulation({ seed: 9, trial: true });
    sim.advance(180);
    expect(createSimulation({ save: sim.save() }).snapshot()).toEqual(sim.snapshot());
  });
});
