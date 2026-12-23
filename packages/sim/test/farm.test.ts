import { describe, expect, it } from "vitest";
import { items, species } from "@aqua/content";
import { createSimulation, speciesIn } from "@aqua/sim";
import type { GameEvents, PondView, SaveFile, Simulation } from "@aqua/sim";
import { flattenBag } from "./old-save.ts";

type Ready = Extract<PondView, { phase: "ready" }>;
const SITE = "site_old";

/** Partida con dinero de sobra: se edita el guardado, como haría una partida avanzada. */
function rich(seed: number, pesos = 5_000): Simulation {
  const save = structuredClone(createSimulation({ seed }).save()) as unknown as { state: { moneyCents: number } };
  save.state.moneyCents = pesos * 100;
  return createSimulation({ save: save as unknown as SaveFile });
}
function hours(sim: Simulation, count: number): void {
  const target = sim.snapshot().date, at = target.day * 24 + target.hour + count;
  for (let i = 0; i < 2e6; i++) { const { day, hour } = sim.snapshot().date; if (day * 24 + hour >= at) return; sim.advance(1); }
}
function pond(sim: Simulation, siteId = SITE): Ready {
  const view = sim.snapshot().farm.ponds.find((p) => p.siteId === siteId);
  if (view?.phase !== "ready") throw new Error("El estanque no está listo");
  return view;
}
/** Todo lo que hay en la bodega, a don Chuy. */
const ALL = Object.fromEntries(species.map((s) => [s.id, 1]));
const quoteGate = (sim: Simulation): number => sim.quoteSale("granja", "farm", ALL).cents;
const must = (result: { ok: boolean; error?: string }): void => { expect(result).toEqual({ ok: true, value: undefined }); };

function build(sim: Simulation, speciesId = "tilapia", count = 100): void {
  must(sim.dispatch("farm.build", { siteId: SITE }));
  hours(sim, 5);
  must(sim.dispatch("shop.buyFry", { speciesId, count }));
  must(sim.dispatch("farm.stock", { siteId: SITE }));
}
/** Un día de granja: sirve la fracción pedida en dos comidas y duerme. */
function farmDay(sim: Simulation, care: { ration: number; clean?: boolean; exchangeAbove?: number; treat?: boolean }): void {
  for (const wait of [2, 8]) {
    hours(sim, wait);
    const p = pond(sim);
    if (p.lot === null) return;
    const kg = (p.lot.dailyKg * care.ration) / 2;
    while (kg > sim.snapshot().farm.storeKg && sim.dispatch("shop.buyFeed", { deliver: true, credit: false }).ok);
    if (kg > 0) sim.dispatch("farm.feed", { siteId: SITE, kg: Math.min(kg, sim.snapshot().farm.storeKg) });
    if (care.clean !== false && p.dead > 0) sim.dispatch("farm.removeDead", { siteId: SITE });
    if (p.water.pollution > (care.exchangeAbove ?? 0.25)) sim.dispatch("farm.exchangeWater", { siteId: SITE });
    if (care.treat !== false && p.lot.sick > 0) sim.dispatch("farm.treat", { siteId: SITE });
  }
  sim.dispatch("time.sleep", {});
}

describe("granja", () => {
  it.each(speciesIn("valley").map((s) => [s.id, s] as const))("un lote cuidado de %s llega a talla, se vende y deja ganancia", (id, s) => {
    const sim = rich(11);
    const count = Math.floor(40 * s.farm.maxPerM2 * 0.85);
    build(sim, id, count);
    const start = sim.snapshot().moneyCents, fry = count * s.farm.fryPrice * 100;
    let days = 0;
    while (days < 40 && pond(sim).lot?.stage !== "market") { farmDay(sim, { ration: 1 }); days++; }
    const lot = pond(sim).lot;
    expect(days).toBeGreaterThanOrEqual(s.farm.growthDays * 0.8);
    expect(days).toBeLessThanOrEqual(s.farm.growthDays * 1.6);
    expect(lot?.count).toBeGreaterThan(count * 0.88);
    hours(sim, 4);
    must(sim.dispatch("farm.harvest", { siteId: SITE, share: 1 }));
    const quote = quoteGate(sim), before = sim.snapshot().moneyCents;
    must(sim.dispatch("market.sell", { buyerId: "granja", from: "farm", shares: ALL }));
    expect(sim.snapshot().moneyCents - before).toBe(quote);
    const profit = sim.snapshot().moneyCents - start - fry;
    console.info(id, days, "días", lot?.count, "de", count, Math.round(lot?.avgG ?? 0), "g; ganancia", profit / 100, "por día", profit / 100 / days);
    expect(profit).toBeGreaterThan(0);
  });

  it("los peces pasan por todas las etapas sin saltarse ninguna", () => {
    const sim = rich(3), seen: string[] = [];
    build(sim);
    for (let d = 0; d < 20 && seen.at(-1) !== "market"; d++) { const stage = pond(sim).lot?.stage ?? ""; if (seen.at(-1) !== stage) seen.push(stage); farmDay(sim, { ration: 1 }); }
    expect(seen).toEqual(["fry", "juvenile", "growout", "market"]);
  });

  it("dejarlos sin comer adelgaza, estresa y mata; volver a cuidarlos los recupera", () => {
    const sim = rich(7);
    build(sim);
    for (let d = 0; d < 4; d++) farmDay(sim, { ration: 1 });
    const fed = pond(sim).lot;
    for (let d = 0; d < 5; d++) farmDay(sim, { ration: 0, clean: false });
    const starved = pond(sim).lot;
    expect(starved?.avgG).toBeLessThan(fed?.avgG ?? 0);
    expect(starved?.stress).toBeGreaterThan((fed?.stress ?? 1) + 0.2);
    expect(starved?.count).toBeLessThan(fed?.count ?? 0);
    expect(starved?.count).toBeGreaterThan(20);
    for (let d = 0; d < 5; d++) farmDay(sim, { ration: 1 });
    const back = pond(sim).lot;
    expect(back?.stress).toBeLessThan((starved?.stress ?? 0) - 0.15);
    expect(back?.avgG).toBeGreaterThan((starved?.avgG ?? 0) * 1.5);
  });

  it("servir el doble cuesta más y ensucia el agua sin que crezcan más", () => {
    const [good, over] = [1, 2].map((ration) => {
      const sim = rich(7, 20_000);
      build(sim);
      for (let d = 0; d < 7; d++) farmDay(sim, { ration, exchangeAbove: 9 });
      return pond(sim);
    });
    expect(over?.water.pollution).toBeGreaterThan((good?.water.pollution ?? 1) * 2);
    expect(over?.lot?.avgG).toBeLessThan((good?.lot?.avgG ?? 0) * 1.05);
    expect(over?.lot?.costCents).toBeGreaterThan((good?.lot?.costCents ?? 0) * 1.3);
    expect(over?.lot?.stress).toBeGreaterThan(good?.lot?.stress ?? 1);
  });

  it("el oxígeno baja de madrugada y el aireador lo sube", () => {
    const sim = rich(5, 9_000);
    build(sim, "tilapia", 200);
    for (let d = 0; d < 6; d++) farmDay(sim, { ration: 1.2, exchangeAbove: 9 });
    const dawn = pond(sim).water.o2;
    hours(sim, 10);
    expect(pond(sim).water.o2).toBeGreaterThan(dawn + 0.6);
    const before = pond(sim).water.o2;
    must(sim.dispatch("shop.buy", { itemId: "aerator" }));
    must(sim.dispatch("farm.install", { siteId: SITE, itemId: "aerator" }));
    expect(pond(sim).water.o2).toBeGreaterThan(before + 1);
    expect(sim.dispatch("farm.install", { siteId: SITE, itemId: "aerator" }).ok).toBe(false);
  });

  it("el estrés enferma al lote y el tratamiento lo cura", () => {
    // Enfermar es cuestión de probabilidad: con el mismo maltrato debe pasar en varias de estas partidas
    const farms = [21, 22, 23, 24, 25, 26].map((seed) => {
      const sim = rich(seed, 20_000), count = { sick: 0, cured: 0 };
      sim.on("farm.sick", () => { count.sick++; });
      sim.on("farm.cured", () => { count.cured++; });
      build(sim, "carp", 110);
      for (let d = 0; d < 25 && count.sick === 0; d++) farmDay(sim, { ration: 0.3, clean: false, exchangeAbove: 9, treat: false });
      return { sim, count };
    }), ill = farms.filter((f) => f.count.sick === 1);
    expect(ill.length).toBeGreaterThanOrEqual(2);
    const { sim, count } = ill[0] ?? farms[0] as (typeof farms)[number];
    for (let d = 0; d < 5 && count.cured === 0; d++) farmDay(sim, { ration: 1 });
    expect(count.cured).toBe(1);
    expect(pond(sim).lot?.sick).toBe(0);
  });

  it("el comedero reparte solo a las horas pedidas y avisa al vaciarse", () => {
    const sim = rich(8, 9_000);
    build(sim);
    let empty = 0;
    sim.on("farm.feederEmpty", () => { empty++; });
    must(sim.dispatch("shop.buyFeed", { deliver: true, credit: false }));
    must(sim.dispatch("shop.buy", { itemId: "feeder" }));
    must(sim.dispatch("farm.install", { siteId: SITE, itemId: "feeder" }));
    must(sim.dispatch("farm.setFeeder", { siteId: SITE, hours: [8, 17], ration: 1 }));
    must(sim.dispatch("farm.fillFeeder", { siteId: SITE }));
    expect(pond(sim).feeder?.kg).toBe(25);
    const start = pond(sim).lot?.avgG ?? 0;
    for (let d = 0; d < 4; d++) sim.dispatch("time.sleep", {});
    expect(pond(sim).lot?.avgG).toBeGreaterThan(start * 3);
    expect(pond(sim).feeder?.kg).toBeLessThan(25);
    for (let d = 0; d < 8; d++) sim.dispatch("time.sleep", {});
    expect(empty).toBeGreaterThan(0);
    expect(sim.dispatch("farm.setFeeder", { siteId: SITE, hours: [8, 8], ration: 1 }).ok).toBe(false);
  });

  it("el crédito de la cooperativa se descuenta de la cosecha y tiene tope", () => {
    const sim = rich(4, 900);
    build(sim, "tilapia", 100);
    for (let i = 0; i < 3; i++) must(sim.dispatch("shop.buyFeed", { deliver: true, credit: true }));
    expect(sim.dispatch("shop.buyFeed", { deliver: true, credit: true })).toEqual({ ok: false, error: "no_credit" });
    const debt = sim.snapshot().farm.creditCents;
    expect(debt).toBe(66_000);
    for (let d = 0; d < 6; d++) farmDay(sim, { ration: 1 });
    hours(sim, 4);
    must(sim.dispatch("farm.harvest", { siteId: SITE, share: 1 }));
    const quote = quoteGate(sim), before = sim.snapshot().moneyCents, { creditCents } = sim.snapshot().farm;
    must(sim.dispatch("market.sell", { buyerId: "granja", from: "farm", shares: ALL }));
    expect(sim.snapshot().moneyCents).toBe(before + quote - Math.min(quote, creditCents));
    expect(sim.snapshot().farm.creditCents).toBe(Math.max(0, creditCents - quote));
  });

  it("la cosecha de emergencia se vende, pero cada kilo vale menos", () => {
    const sim = rich(6);
    build(sim);
    for (let d = 0; d < 5; d++) farmDay(sim, { ration: 1 });
    hours(sim, 4);
    expect(pond(sim).lot?.stage).not.toBe("market");
    must(sim.dispatch("farm.harvest", { siteId: SITE, share: 0.5 }));
    const crate = sim.snapshot().farm.crates[0];
    const perKg = quoteGate(sim) / 100 / (crate?.kg ?? 1), wholesale = species.find((s) => s.id === "tilapia")?.price.wholesale ?? 0;
    expect(perKg).toBeGreaterThan(wholesale * 0.2);
    expect(perKg).toBeLessThan(wholesale * 0.75);
    expect(pond(sim).lot?.count).toBeGreaterThan(40);
  });

  it("una cosecha madura completa deja crías en la bolsa y la bolsa no aguanta para siempre", () => {
    const sim = rich(11);
    build(sim);
    for (let d = 0; d < 13; d++) farmDay(sim, { ration: 1 });
    must(sim.dispatch("farm.harvest", { siteId: SITE, share: 1 }));
    const hands = sim.snapshot().farm.hands;
    expect(hands?.kind).toBe("fry");
    let lost = 0;
    sim.on("farm.fryLost", ({ count }) => { lost = count; });
    hours(sim, 20);
    expect(lost).toBe(hands?.kind === "fry" ? hands.count : -1);
    expect(sim.snapshot().farm.hands).toBeNull();
  });

  it("rechaza lo imposible sin cobrar", () => {
    const sim = rich(2, 700);
    expect(sim.dispatch("farm.feed", { siteId: SITE, kg: 1 }).ok).toBe(false);
    must(sim.dispatch("farm.build", { siteId: SITE }));
    expect(sim.dispatch("farm.build", { siteId: SITE })).toEqual({ ok: false, error: "already_owned" });
    expect(sim.dispatch("farm.build", { siteId: "site_north" })).toEqual({ ok: false, error: "not_enough_money" });
    expect(sim.dispatch("farm.stock", { siteId: SITE })).toEqual({ ok: false, error: "wrong_state" });
    must(sim.dispatch("shop.buyFry", { speciesId: "tilapia", count: 10 }));
    expect(sim.dispatch("shop.buyFeed", { deliver: false, credit: true })).toEqual({ ok: false, error: "hands_full" });
    expect(sim.dispatch("fishing.cast", { distanceM: 6, depthM: 1.4 })).toEqual({ ok: false, error: "hands_full" });
    expect(sim.dispatch("shop.buyFry", { speciesId: "trout", count: 10 }).ok).toBe(false);
    expect(sim.dispatch("market.sell", { buyerId: "granja", from: "farm", shares: ALL }).ok).toBe(false);
    expect(sim.snapshot().moneyCents).toBe(8_500);
  });

  it("guardar y cargar no cambia lo que pasa después", () => {
    const sim = rich(12);
    build(sim);
    farmDay(sim, { ration: 1 });
    const twin = createSimulation({ save: JSON.parse(JSON.stringify(sim.save())) as SaveFile });
    for (const s of [sim, twin]) for (let d = 0; d < 4; d++) farmDay(s, { ration: 0.7 });
    expect(twin.snapshot()).toEqual(sim.snapshot());
  });

  it("abre partidas de la versión 1, anteriores a la granja", () => {
    const current = structuredClone(createSimulation({ seed: 3 }).save()) as unknown as { version: number; state: Record<string, unknown> };
    current.version = 1;
    flattenBag(current.state);
    delete current.state["farm"];
    const sim = createSimulation({ save: current as unknown as SaveFile });
    expect(sim.snapshot().farm.ponds.every((p) => p.phase === "wild")).toBe(true);
    expect(sim.snapshot().moneyCents).toBe(60_000);
  });

  it("el mantenimiento diario nunca deja dinero negativo", () => {
    const sim = rich(2, 605);
    must(sim.dispatch("farm.build", { siteId: SITE }));
    const spent: GameEvents["money.changed"][] = [];
    sim.on("money.changed", (e) => spent.push(e));
    for (let d = 0; d < 4; d++) sim.dispatch("time.sleep", {});
    expect(sim.snapshot().moneyCents).toBe(0);
    expect(spent.map((e) => e.deltaCents)).toEqual([-300, -200]);
  });

  it("el estuche de medición se compra una sola vez", () => {
    const sim = rich(2);
    must(sim.dispatch("shop.buy", { itemId: "test_kit" }));
    expect(sim.dispatch("shop.buy", { itemId: "test_kit" })).toEqual({ ok: false, error: "already_owned" });
    expect(items.filter((i) => i.kind === "equipment")).toHaveLength(3);
  });
});
