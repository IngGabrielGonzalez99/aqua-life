import { describe, expect, it } from "vitest";
import { economy, farm, market, species } from "@aqua/content";
import { createSimulation } from "@aqua/sim";
import type { GameEvents, SaveFile, Simulation } from "@aqua/sim";
import { flattenBag } from "./old-save.ts";

interface Deal { id: string; clientId: string; speciesId: string; kg: number; every: number; deliveries: number; minG: number; minFresh: number; centsPerKg: number }
interface Draft {
  moneyCents: number; totalMinutes: number; farm: { crates: object[]; storeKg: number; creditCents: number };
  travel: { owned: Record<string, object> };
  commerce: { trends: Record<string, number>; rivals: Record<string, { speciesId: string; kg: number; day: number }>; shock: object | null; offers: (Deal & { expiresDay: number })[]; contracts: (Deal & { dueDay: number; done: number; missed: number })[]; upgrades: Record<string, number>; reputation: Record<string, number>; delivered: number };
}
const DAY = 24 * 60, FAR = 9_999;
let nextId = 0;
const crate = (kg: number, over: object = {}): object => ({ id: `t${nextId++}`, speciesId: "tilapia", kg, avgG: 500, freshness: 1, sick: false, ...over });
const deal = (over: Partial<Deal> = {}): Deal => ({ id: "p1", clientId: "perla", speciesId: "tilapia", kg: 40, every: 5, deliveries: 3, minG: 440, minFresh: 0.5, centsPerKg: 5_500, ...over });

/** Partida con camioneta cargada, sin competidores ni noticias al azar salvo que la prueba los pida. */
function start(crates: object[], change: (s: Draft) => void = () => undefined, at = 9 * 60, seed = 7): Simulation {
  const save = structuredClone(createSimulation({ seed }).save()) as unknown as { state: Draft }, { state } = save;
  state.totalMinutes = at;
  state.moneyCents = 5_000_000;
  state.travel.owned["pickup"] = { fuelL: 40, condition: 1, km: 0, at: null, base: "valley", cargo: { sacks: 0, gear: {}, crates, fry: null } };
  for (const r of Object.values(state.commerce.rivals)) r.day = FAR;
  change(state);
  return createSimulation({ save: save as unknown as SaveFile });
}
const until = (sim: Simulation, minutes: number): void => { while (sim.snapshot().totalMinutes < minutes) sim.advance(0.5); };
const quote = (sim: Simulation, buyerId: string, share = 1, speciesId = "tilapia") => sim.quoteSale(buyerId, buyerId === "granja" ? "farm" : "pickup", { [speciesId]: share });
const must = (r: { ok: boolean; error?: string }): void => { expect(r).toEqual({ ok: true, value: undefined }); };
const cargo = (sim: Simulation) => sim.snapshot().travel.vehicles.find((v) => v.id === "pickup")?.cargo.crates ?? [];
const kgOf = (list: readonly { kg: number }[]): number => list.reduce((sum, c) => sum + c.kg, 0);

describe("compradores", () => {
  it("cada uno paga y aguanta distinto: al restaurante conviene poco y a la central mucho", () => {
    const noon = 12 * 60, small = start([crate(5)], undefined, noon), big = start([crate(400)], undefined, noon);
    expect(quote(small, "portal").cents).toBeGreaterThan(quote(small, "ciudad").cents * 1.25);
    expect(quote(small, "central").refused).toBe("too_little");
    expect(quote(big, "central").cents).toBeGreaterThan(quote(big, "ciudad").cents * 1.25);
    expect(quote(big, "ciudad").cents).toBeGreaterThan(quote(big, "portal").cents * 1.5);
  });

  it("los exigentes rechazan lo enfermo, lo pasado y lo chico, y todos respetan su horario", () => {
    const noon = 12 * 60, portal = (over: object) => quote(start([crate(10, over)], undefined, noon), "portal").refused;
    expect(portal({})).toBeNull();
    expect(portal({ sick: true })).toBe("sick");
    expect(portal({ freshness: 0.5 })).toBe("not_fresh");
    expect(portal({ avgG: 350 })).toBe("too_small");
    expect(quote(start([crate(10)]), "portal").refused).toBe("closed");
    expect(quote(start([crate(100)], undefined, 15 * 60), "central").refused).toBe("closed");
    expect(quote(start([crate(10)]), "granja").refused).toBe("nothing_to_do");
    const sim = start([crate(10)]), before = sim.snapshot().moneyCents;
    expect(sim.dispatch("market.sell", { buyerId: "granja", from: "pickup", shares: { tilapia: 1 } })).toEqual({ ok: false, error: "unknown_id" });
    expect(sim.dispatch("market.sell", { buyerId: "nadie", from: "pickup", shares: { tilapia: 1 } }).ok).toBe(false);
    expect(sim.snapshot().moneyCents).toBe(before);
  });

  it("se elige cuánto de cada especie, se cobra lo cotizado y vender en partes no da más", () => {
    const sim = start([crate(60), crate(30, { speciesId: "carp", avgG: 1200 })]), before = sim.snapshot().moneyCents, whole = quote(sim, "ciudad").cents;
    const first = quote(sim, "ciudad", 0.5);
    must(sim.dispatch("market.sell", { buyerId: "ciudad", from: "pickup", shares: { tilapia: 0.5 } }));
    expect(sim.snapshot().moneyCents - before).toBe(first.cents);
    const second = quote(sim, "ciudad").cents;
    expect(Math.abs(first.cents + second - whole)).toBeLessThan(5);
    expect(cargo(sim).find((c) => c.speciesId === "carp")?.kg).toBe(30);
    expect(sim.snapshot().ledger.days.at(-1)?.sales).toEqual({ ciudad: first.cents });
  });
});

describe("precios", () => {
  it("la temporada, el humor del mercado y las noticias mueven el precio", () => {
    const at = (day: number, change: (s: Draft) => void = () => undefined) => quote(start([crate(20)], change, day * DAY + 9 * 60), "ciudad").cents, normal = at(1);
    const lent = market.events.find((e) => e.id === "lent");
    expect(at(lent?.from ?? 0)).toBeGreaterThan(normal * 1.15);
    expect(at(13)).toBeGreaterThan(normal * 1.1); // verano, el mejor momento de la tilapia
    expect(at(1, (s) => { s.commerce.trends["tilapia"] = 0.8; })).toBeLessThan(normal * 0.82);
    expect(at(1, (s) => { s.commerce.shock = { id: "norther", untilDay: 3 }; })).toBeGreaterThan(normal * 1.2);
    expect(at(1, (s) => { s.commerce.shock = { id: "ban", untilDay: 3 }; })).toBe(normal);
  });

  it("el precio varía de un día a otro sin salirse de lo razonable y queda registrado", () => {
    const sim = start([]), seen: number[] = [];
    for (let d = 0; d < 96; d++) { sim.dispatch("time.sleep", {}); seen.push(sim.market().prices.find((p) => p.speciesId === "tilapia")?.today ?? 0); }
    const base = species.find((s) => s.id === "tilapia")?.price.wholesale ?? 0, low = Math.min(...seen) / base, high = Math.max(...seen) / base;
    console.info("tilapia en dos años:", low.toFixed(2), "a", high.toFixed(2), "veces el precio base");
    expect(low).toBeGreaterThan(0.5);
    expect(high).toBeLessThan(2.2);
    expect(high / low).toBeGreaterThan(1.4);
    expect(sim.market().prices[0]?.history).toHaveLength(market.trend.historyDays);
  });

  it("la cosecha de un competidor se anuncia, tira el precio en la ciudad y se recupera", () => {
    const sim = start([crate(40)], (s) => { s.commerce.rivals["sauces"] = { speciesId: "tilapia", kg: 280, day: 2 }; }), sold: GameEvents["market.rivalSold"][] = [];
    sim.on("market.rivalSold", (e) => { sold.push(e); });
    expect(sim.market().news.find((n) => n.kind === "rival")).toMatchObject({ inDays: 2, speciesId: "tilapia" });
    const share = (): number => { const p = sim.market().prices.find((x) => x.speciesId === "tilapia"); return (p?.buyers["ciudad"] ?? 0) / (p?.today ?? 1); }, before = share();
    until(sim, 2 * DAY + 9 * 60);
    expect(sold).toHaveLength(1);
    expect(share()).toBeLessThan(before * 0.75);
    until(sim, 8 * DAY);
    expect(share()).toBeGreaterThan(before * 0.93);
  });
});

describe("pedidos con contrato", () => {
  it("llegan ofertas, se firman y se cumplen a precio fijo", () => {
    const sim = start([]), offered: string[] = [];
    sim.on("contract.offered", (e) => { offered.push(e.clientId); });
    for (let d = 0; d < 3; d++) sim.dispatch("time.sleep", {});
    const offer = sim.market().offers[0];
    if (!offer) throw new Error("Sin pedidos");
    expect(offered.length).toBeGreaterThan(0);
    expect(offered).not.toContain("super");
    must(sim.dispatch("contract.sign", { offerId: offer.id }));
    expect(sim.market().offers.some((o) => o.id === offer.id)).toBe(false);
    expect(sim.snapshot().commerce.contracts[0]).toMatchObject({ id: offer.id, done: 0, open: false });
  });

  it("entregar cobra, suma confianza y da la fecha siguiente; al terminar deja mejor nombre", () => {
    const sim = start([crate(100), crate(20, { avgG: 300 })], (s) => { s.commerce.contracts = [{ ...deal({ deliveries: 2, every: 1 }), dueDay: 1, done: 0, missed: 0 }]; s.farm.creditCents = 10_000; }), before = sim.snapshot().moneyCents, delivered: boolean[] = [];
    sim.on("contract.delivered", (e) => { delivered.push(e.finished); });
    must(sim.dispatch("contract.deliver", { contractId: "p1", vehicleId: "pickup" }));
    expect(sim.snapshot().moneyCents - before).toBe(40 * 5_500 - 10_000);
    expect(sim.snapshot().commerce.contracts[0]).toMatchObject({ done: 1, dueInDays: 2 });
    must(sim.dispatch("contract.deliver", { contractId: "p1", vehicleId: "pickup" }));
    expect(delivered).toEqual([false, true]);
    expect(sim.snapshot().commerce.contracts).toHaveLength(0);
    expect(sim.market().reputation["perla"]).toBe(market.contracts.startReputation + 2 * market.contracts.deliverReputation + market.contracts.doneReputation);
    expect(kgOf(cargo(sim))).toBeCloseTo(40);
  });

  it("no acepta de menos, chico, pasado, antes de tiempo ni a deshoras", () => {
    const sign = (crates: object[], dueDay = 1, at = 9 * 60) => start(crates, (s) => { s.commerce.contracts = [{ ...deal(), dueDay, done: 0, missed: 0 }]; }, at).dispatch("contract.deliver", { contractId: "p1", vehicleId: "pickup" });
    expect(sign([crate(39)])).toEqual({ ok: false, error: "too_little" });
    expect(sign([crate(60, { avgG: 300 })])).toEqual({ ok: false, error: "too_little" });
    expect(sign([crate(60, { freshness: 0.4 })])).toEqual({ ok: false, error: "too_little" });
    expect(sign([crate(60)], 6)).toEqual({ ok: false, error: "too_soon" });
    expect(sign([crate(60)], 1, 21 * 60)).toEqual({ ok: false, error: "closed" });
  });

  it("fallar cuesta dinero y confianza, y a la segunda se cancela", () => {
    const missed: GameEvents["contract.missed"][] = [], sim = start([], (s) => { s.commerce.contracts = [{ ...deal({ deliveries: 4, every: 2 }), dueDay: 1, done: 0, missed: 0 }]; }), before = sim.snapshot().moneyCents;
    sim.on("contract.missed", (e) => { missed.push(e); });
    until(sim, 2 * DAY + 60);
    expect(missed).toEqual([{ clientId: "perla", penaltyCents: 40 * 5_500 * market.contracts.penalty, cancelled: false }]);
    expect(before - sim.snapshot().moneyCents).toBeGreaterThanOrEqual(missed[0]?.penaltyCents ?? Infinity);
    until(sim, 4 * DAY + 60);
    expect(missed.at(-1)?.cancelled).toBe(true);
    expect(sim.snapshot().commerce.contracts).toHaveLength(0);
    expect(sim.market().reputation["perla"]).toBeLessThan(15);
  });

  it("no se firman más de los que caben y el cliente grande espera a que tengas historial", () => {
    const many = Array.from({ length: market.contracts.maxActive }, (_, i) => ({ ...deal({ id: `c${i}` }), dueDay: 9, done: 0, missed: 0 }));
    const sim = start([], (s) => { s.commerce.contracts = many; s.commerce.offers = [{ ...deal({ id: "x" }), expiresDay: 5 }]; });
    expect(sim.dispatch("contract.sign", { offerId: "x" })).toEqual({ ok: false, error: "too_many" });
    const known = start([], (s) => { s.commerce.delivered = 10; }), clients = new Set<string>();
    known.on("contract.offered", (e) => { clients.add(e.clientId); });
    for (let d = 0; d < 30; d++) known.dispatch("time.sleep", {});
    expect([...clients].sort()).toEqual(["perla", "portal", "super"]);
  });
});

describe("puesto en el mercado", () => {
  /** Un día de mercado completo con el precio dado. */
  function marketDay(level: "low" | "fair" | "high", stock = 100, day = 1): { kg: number; netCents: number } {
    const sim = start([crate(stock)], undefined, day * DAY + 6 * 60 + 30), closed: GameEvents["stall.closed"][] = [];
    sim.on("stall.closed", (e) => { closed.push(e); });
    until(sim, day * DAY + 8 * 60);
    must(sim.dispatch("stall.rent", {}));
    must(sim.dispatch("stall.setPrice", { level }));
    must(sim.dispatch("stall.stock", { vehicleId: "pickup", speciesId: "tilapia", kg: stock }));
    until(sim, day * DAY + 15 * 60 + 5);
    expect(closed).toHaveLength(1);
    return closed[0] ?? { kg: 0, netCents: 0 };
  }

  it("vende poco a poco al menudeo; barato sale más y caro deja más por kilo", () => {
    const low = marketDay("low"), fair = marketDay("fair"), high = marketDay("high");
    expect(low.kg).toBeGreaterThan(fair.kg * 1.2);
    expect(fair.kg).toBeGreaterThan(high.kg * 1.4);
    expect(high.netCents / high.kg).toBeGreaterThan(low.netCents / low.kg);
    expect(fair.kg).toBeGreaterThan(10);
    expect(fair.kg).toBeLessThan(40);
  });

  it("en días de fiesta vende mucho más", () => {
    const summer = market.events.find((e) => e.id === "holidays");
    expect(marketDay("fair", 100, 12 + (summer?.from ?? 0)).kg).toBeGreaterThan(marketDay("fair", 100, 13).kg * 1.3);
  });

  it("deja más por kilo que la pescadería después de comisión y renta", () => {
    const day = marketDay("fair"), shop = quote(start([crate(day.kg)]), "ciudad").cents;
    expect(day.netCents).toBeGreaterThan(shop);
  });

  it("tiene cupo, se recoge lo que sobra y no se deja con mercancía", () => {
    const sim = start([crate(200), crate(10, { sick: true })]);
    must(sim.dispatch("stall.rent", {}));
    expect(sim.dispatch("stall.rent", {})).toEqual({ ok: false, error: "already_owned" });
    must(sim.dispatch("stall.stock", { vehicleId: "pickup", speciesId: "tilapia", kg: 200 }));
    expect(sim.snapshot().commerce.stall?.kg).toBeCloseTo(market.stall.capacityKg);
    expect(sim.dispatch("stall.stock", { vehicleId: "pickup", speciesId: "tilapia", kg: 5 })).toEqual({ ok: false, error: "not_enough_space" });
    expect(sim.dispatch("stall.quit", {})).toEqual({ ok: false, error: "wrong_state" });
    must(sim.dispatch("stall.takeBack", { vehicleId: "pickup" }));
    expect(kgOf(cargo(sim))).toBeCloseTo(210);
    must(sim.dispatch("stall.quit", {}));
    expect(sim.snapshot().commerce.stall).toBeNull();
  });
});

describe("almacén y logística", () => {
  it("el cuarto frío conserva la cosecha y gasta luz; el silo guarda más alimento", () => {
    const freshAfter = (built: boolean) => { const sim = start([], (s) => { s.farm.crates = [crate(200)]; if (built) s.commerce.upgrades = { coldroom: 0 }; }); until(sim, 9 * 60 + 36 * 60); return sim.snapshot(); };
    const ice = freshAfter(false), cold = freshAfter(true);
    expect(ice.farm.crates[0]?.freshness).toBeCloseTo(1 - 36 / farm.crateFreshnessHours, 1);
    expect(cold.farm.crates[0]?.freshness).toBeGreaterThan(0.8);
    expect(ice.moneyCents - cold.moneyCents).toBeGreaterThan(0);
    const sim = start([]), ready: string[] = [];
    sim.on("upgrade.ready", (e) => { ready.push(e.upgradeId); });
    expect(sim.snapshot().farm.storeCapacityKg).toBe(farm.feed.storeKg);
    must(sim.dispatch("city.order", { upgradeId: "silo" }));
    expect(sim.dispatch("city.order", { upgradeId: "silo" })).toEqual({ ok: false, error: "already_owned" });
    expect(sim.snapshot().commerce.upgrades[0]).toMatchObject({ id: "silo", ready: false });
    until(sim, 9 * 60 + 8 * 60 + 31);
    expect(ready).toEqual(["silo"]);
    expect(sim.snapshot().farm.storeCapacityKg).toBe(farm.feed.storeKg + 900);
  });

  it("lo que no cabe en el cuarto frío se estropea casi igual que en hielo", () => {
    const sim = start([], (s) => { s.farm.crates = [crate(400), crate(100, { speciesId: "carp", avgG: 1200 })]; s.commerce.upgrades = { coldroom: 0 }; });
    until(sim, 9 * 60 + 20 * 60);
    const [inside, outside] = sim.snapshot().farm.crates;
    expect((inside?.freshness ?? 0) - (outside?.freshness ?? 1)).toBeGreaterThan(0.35);
  });

  it("se carga y descarga una sola especie", () => {
    const sim = start([], (s) => { s.farm.crates = [crate(50), crate(30, { speciesId: "carp", avgG: 1200 })]; });
    must(sim.dispatch("cargo.load", { vehicleId: "pickup", what: "crates:carp", amount: 20 }));
    expect(cargo(sim)).toMatchObject([{ speciesId: "carp", kg: 20 }]);
    expect(sim.dispatch("cargo.load", { vehicleId: "pickup", what: "crates:catfish", amount: 5 })).toEqual({ ok: false, error: "nothing_to_do" });
    must(sim.dispatch("cargo.unload", { vehicleId: "pickup", what: "crates:carp", amount: 20 }));
    expect(kgOf(sim.snapshot().farm.crates)).toBeCloseTo(80);
  });
});

describe("guardado y cuentas", () => {
  it("guardar y cargar conserva puesto, pedidos, precios y sigue igual", () => {
    const sim = start([crate(80)]);
    must(sim.dispatch("stall.rent", {}));
    must(sim.dispatch("stall.stock", { vehicleId: "pickup", speciesId: "tilapia", kg: 50 }));
    until(sim, 3 * DAY + 12 * 60);
    const twin = createSimulation({ save: structuredClone(sim.save()) });
    for (const s of [sim, twin]) for (let d = 0; d < 3; d++) s.dispatch("time.sleep", {});
    expect(twin.snapshot()).toEqual(sim.snapshot());
    expect(twin.market()).toEqual(sim.market());
  });

  it("una partida de la fase anterior abre con mercado nuevo y conserva lo suyo", () => {
    const old = structuredClone(createSimulation({ seed: 1 }).save()) as unknown as { version: number; state: Record<string, unknown> };
    old.version = 3;
    flattenBag(old.state);
    old.state["moneyCents"] = 123_400;
    old.state["totalMinutes"] = 20 * DAY + 9 * 60;
    delete old.state["commerce"]; delete old.state["rivalSales"]; delete old.state["accounts"];
    const sim = createSimulation({ save: old as unknown as SaveFile });
    expect(sim.snapshot().moneyCents).toBe(123_400);
    expect(sim.market().news.every((n) => n.kind !== "rival")).toBe(true);
    for (let d = 0; d < 20; d++) sim.dispatch("time.sleep", {});
    expect(sim.market().offers.length).toBeGreaterThan(0);
  });

  it("las cuentas del día cuadran con el dinero", () => {
    const sim = start([crate(80)]), before = sim.snapshot().moneyCents;
    must(sim.dispatch("market.sell", { buyerId: "ciudad", from: "pickup", shares: { tilapia: 0.5 } }));
    must(sim.dispatch("stall.rent", {}));
    must(sim.dispatch("stall.stock", { vehicleId: "pickup", speciesId: "tilapia", kg: 40 }));
    must(sim.dispatch("city.buyFeed", { sacks: 2, vehicleId: "pickup" }));
    for (let d = 0; d < 4; d++) sim.dispatch("time.sleep", {});
    const total = sim.snapshot().ledger.days.reduce((sum, d) => sum + Object.values(d.sales).reduce((a, b) => a + b, 0) - Object.values(d.costs).reduce((a, b) => a + b, 0), 0);
    expect(total).toBe(sim.snapshot().moneyCents - before);
  });
});

/** Criterio de cierre de la fase: la misma cosecha da resultados distintos según dónde y cuándo se venda. */
describe("dónde y cuándo vender cambia el resultado", () => {
  const harvest = (): object[] => [crate(130), crate(70, { speciesId: "carp", avgG: 1200 })], all = { tilapia: 1, carp: 1 };

  it("dónde: repartir la cosecha paga mucho más que rematarla en la granja", () => {
    const ratios: number[] = [];
    for (let seed = 1; seed <= 9; seed++) {
      const quick = start([], (s) => { s.farm.crates = harvest(); }, 9 * 60, seed), q0 = quick.snapshot().moneyCents;
      must(quick.dispatch("market.sell", { buyerId: "granja", from: "farm", shares: all }));
      const dumped = quick.snapshot().moneyCents - q0;

      const plan = start(harvest(), (s) => { s.commerce.contracts = [{ ...deal(), dueDay: 1, done: 0, missed: 0 }]; }, 9 * 60, seed), p0 = plan.snapshot().moneyCents;
      must(plan.dispatch("contract.deliver", { contractId: "p1", vehicleId: "pickup" }));
      must(plan.dispatch("stall.rent", {}));
      must(plan.dispatch("stall.stock", { vehicleId: "pickup", speciesId: "tilapia", kg: 40 }));
      must(plan.dispatch("stall.stock", { vehicleId: "pickup", speciesId: "carp", kg: 30 }));
      must(plan.dispatch("market.sell", { buyerId: "ciudad", from: "pickup", shares: { tilapia: 0.7, carp: 0.7 } }));
      until(plan, 11 * 60 + 5);
      must(plan.dispatch("market.sell", { buyerId: "portal", from: "pickup", shares: all }));
      until(plan, 2 * DAY + 16 * 60);
      const spread = plan.snapshot().moneyCents - p0;
      ratios.push(spread / dumped);
    }
    ratios.sort((x, y) => x - y);
    console.info("misma cosecha de 200 kg, repartida contra rematada:", ratios.map((r) => r.toFixed(2)).join(" "));
    expect(ratios[0]).toBeGreaterThan(1.2);
    expect(ratios[4]).toBeGreaterThan(1.32);
  });

  it("cuándo: con cuarto frío, esperar a que pase la cosecha del vecino paga más que vender ese día", () => {
    const setup = (seed: number): Simulation => start([], (s) => { s.farm.crates = harvest(); s.commerce.upgrades = { coldroom: 0 }; s.commerce.rivals["sauces"] = { speciesId: "tilapia", kg: 280, day: 2 }; }, DAY + 9 * 60, seed);
    // Media de varias partidas: el precio también se mueve por azar
    const sell = (day: number): number => {
      const seeds = Array.from({ length: 16 }, (_, i) => i + 1);
      return Math.round(seeds.reduce((sum, seed) => {
        const sim = setup(seed);
        until(sim, day * DAY + 9 * 60);
        must(sim.dispatch("cargo.load", { vehicleId: "pickup", what: "crates:tilapia", amount: 130 }));
        return sum + quote(sim, "ciudad").cents / 100;
      }, 0) / seeds.length);
    };
    const early = sell(1), same = sell(2), later = sell(6);
    console.info("130 kg de tilapia, media de 16 partidas: antes de la competencia", early, "el mismo día", same, "cuatro días después", later);
    expect(early).toBeGreaterThan(same * 1.3);
    expect(later).toBeGreaterThan(same * 1.15);
  });

  it("ningún comprador es siempre el mejor", () => {
    const best = (kg: number, minute: number): string => { const sim = start([crate(kg)], (s) => { s.farm.crates = [crate(kg)]; }, minute); return market.buyers.map((b) => ({ id: b.id, ...quote(sim, b.id) })).filter((b) => b.refused === null).sort((a, b) => b.cents - a.cents)[0]?.id ?? "ninguno"; };
    expect(new Set([best(10, 12 * 60), best(60, 9 * 60), best(250, 9 * 60), best(10, 8 * 60)]).size).toBeGreaterThanOrEqual(3);
    expect(economy.market.seasonSwing).toBeGreaterThan(0);
  });
});
