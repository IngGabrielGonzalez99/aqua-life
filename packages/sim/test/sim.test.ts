import { describe, expect, it, vi } from "vitest";
import { economy, species } from "@aqua/content";
import {
  createEventBus, createRng, dissolvedOxygen, idealRationKg, quoteSale, stepCohort, stepMarket, stepPollution, toCalendar, MINUTES_PER_DAY,
} from "@aqua/sim";
import type { Cohort } from "@aqua/sim";

const tilapia = species.find((s) => s.id === "tilapia");
if (tilapia?.farm === undefined) throw new Error("Falta la tilapia en los datos");
const farm = tilapia.farm;
const goodWater = { tempC: 28, o2: 6, pollution: 0 };

function raise(days: number, ration: number, water = goodWater): Cohort {
  let cohort: Cohort = { count: 1000, avgG: farm.fryG, stress: 0 };
  for (let d = 0; d < days; d++) cohort = stepCohort(cohort, water, idealRationKg(cohort, water, farm) * ration, farm).cohort;
  return cohort;
}

describe("crecimiento", () => {
  it("llega a talla de cosecha justo en growthDays con agua y ración ideales", () => {
    expect(raise(farm.growthDays, 1).avgG).toBeCloseTo(farm.harvestG, 0);
    expect(raise(farm.growthDays - 1, 1).avgG).toBeLessThan(farm.harvestG * 0.9);
  });

  it("nunca supera el tamaño máximo", () => {
    expect(raise(200, 1).avgG).toBeLessThanOrEqual(farm.maxG);
  });

  it("sin alimento adelgaza, se estresa y acaba muriendo", () => {
    const start: Cohort = { count: 1000, avgG: 200, stress: 0 };
    let cohort = start;
    for (let d = 0; d < 15; d++) cohort = stepCohort(cohort, goodWater, 0, farm).cohort;
    expect(cohort.avgG).toBeLessThan(start.avgG * 0.65);
    expect(cohort.stress).toBeGreaterThan(0.4);
    expect(cohort.count).toBeLessThan(start.count * 0.8);
  });

  it("con media ración crece más despacio que con ración completa", () => {
    expect(raise(8, 0.5).avgG).toBeLessThan(raise(8, 1).avgG * 0.6);
  });

  it("el alimento sobrante no engorda: se desperdicia y ensucia el agua", () => {
    const cohort: Cohort = { count: 100, avgG: 200, stress: 0 };
    const ideal = idealRationKg(cohort, goodWater, farm);
    const exact = stepCohort(cohort, goodWater, ideal, farm);
    const excess = stepCohort(cohort, goodWater, ideal * 2, farm);
    expect(excess.cohort.avgG).toBe(exact.cohort.avgG);
    expect(excess.wastedKg).toBeCloseTo(ideal);
    expect(stepPollution(0, excess.eatenKg, excess.wastedKg, 40, 0.15)).toBeGreaterThan(3 * stepPollution(0, exact.eatenKg, 0, 40, 0.15));
  });

  it("sin oxígeno el lote se pierde", () => {
    expect(raise(20, 1, { ...goodWater, o2: 1 }).count).toBeLessThan(100);
  });

  it("bajo el mínimo se asfixian: mucho peor que el estrés y peor cuanto menos oxígeno hay", () => {
    const lot: Cohort = { count: 1000, avgG: 200, stress: 0 }, left = (o2: number): number => stepCohort(lot, { ...goodWater, o2 }, idealRationKg(lot, goodWater, farm), farm).cohort.count, { critical } = farm.o2;
    expect(left(critical * 0.5)).toBeLessThan(left(critical) - 300);
    expect(left(0)).toBeLessThan(left(critical * 0.5));
  });
});

describe("agua", () => {
  it("el agua caliente, la densidad y la suciedad bajan el oxígeno", () => {
    const base = dissolvedOxygen(20, 40, 50, 0);
    expect(dissolvedOxygen(30, 40, 50, 0)).toBeLessThan(base);
    expect(dissolvedOxygen(20, 80, 50, 0)).toBeLessThan(base);
    expect(dissolvedOxygen(20, 40, 50, 0.5)).toBeLessThan(base);
    expect(dissolvedOxygen(20, 40, 50, 0, 1)).toBeGreaterThan(base);
  });
});

describe("mercado", () => {
  const empty = { backlogKg: 0, trend: 1 };
  const rules = economy.market;

  it("vender de golpe o en partes el mismo día paga lo mismo", () => {
    const whole = quoteSale(tilapia, "wholesale", 100, empty, "winter", rules);
    const half = quoteSale(tilapia, "wholesale", 50, empty, "winter", rules);
    const rest = quoteSale(tilapia, "wholesale", 50, { ...empty, backlogKg: 50 }, "winter", rules);
    expect(half + rest).toBeCloseTo(whole);
  });

  it("se satura al vender y se recupera con los días", () => {
    let slot = { backlogKg: 300, trend: 1 };
    const saturated = quoteSale(tilapia, "wholesale", 10, slot, "winter", rules);
    for (let d = 0; d < 14; d++) slot = stepMarket(slot, rules, 0.5);
    expect(quoteSale(tilapia, "wholesale", 10, slot, "winter", rules)).toBeGreaterThan(saturated * 1.5);
  });
});

describe("núcleo", () => {
  it("la misma semilla repite la secuencia y el estado permite continuarla", () => {
    const a = createRng(7);
    const b = createRng(7);
    expect([a.next(), a.next()]).toEqual([b.next(), b.next()]);
    const resumed = createRng(a.state);
    expect(resumed.next()).toBe(a.next());
  });

  it("el calendario cambia de estación y de año", () => {
    const date = (day: number) => toCalendar(day * MINUTES_PER_DAY + 61, economy.calendar);
    expect(date(0)).toMatchObject({ season: "spring", year: 0, hour: 1, minute: 1 });
    expect(date(12).season).toBe("summer");
    expect(date(48)).toMatchObject({ season: "spring", year: 1, dayOfSeason: 0 });
  });

  it("los eventos esperan a flush y se puede cancelar la suscripción", () => {
    const bus = createEventBus<{ tick: number }>();
    const seen = vi.fn();
    const off = bus.on("tick", seen);
    bus.emit("tick", 1);
    expect(seen).not.toHaveBeenCalled();
    bus.flush();
    expect(seen).toHaveBeenCalledExactlyOnceWith(1);
    off();
    bus.emit("tick", 2);
    bus.flush();
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
