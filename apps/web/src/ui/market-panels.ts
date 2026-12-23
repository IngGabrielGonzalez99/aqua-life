import { city, company, economy, market, species } from "@aqua/content";
import type { BuyerDef, ProductForm, StallLevel } from "@aqua/content";
import { goodsKey, parseGoods, readyKg } from "@aqua/sim";
import type { CommandError, ContractView, CrateView, DayAccount, DealView, GameSnapshot, MarketNews, MoneyReason, PriceView } from "@aqua/sim";
import { h, money, weight } from "./dom.ts";
import { grams } from "./farm-panels.ts";
import type { PanelKit } from "./farm-panels.ts";
import { goodsLabel, goodsName, goodsPicture, openRegions, theVehicle } from "./words.ts";

const SVG = "http://www.w3.org/2000/svg";
const nameOf = (id: string): string => species.find((s) => s.id === id)?.name ?? id;
const hours = ([a, b]: readonly [number, number]): string => `de ${a}:00 a ${b}:00`;
const kilos = (kg: number): string => `${kg < 10 ? kg.toFixed(1) : Math.round(kg)} kg`;
const perKg = (pesos: number): string => `$${pesos < 10 ? pesos.toFixed(1) : Math.round(pesos)}`;
const freshWord = (f: number): string => (f > 0.7 ? "bien fríos" : f > 0.35 ? "pierden frescura" : "ya casi no sirven");
const inDays = (n: number): string => (n <= 0 ? "hoy" : n === 1 ? "mañana" : `en ${n} días`);
const REFUSALS: Readonly<Partial<Record<CommandError, string>>> = { sick: "No acepta pescado enfermo", not_fresh: "Lo quiere más fresco", too_small: "Lo quiere de talla comercial", wrong_form: "No compra esa presentación" };
const LEVELS: readonly (readonly [StallLevel, string, string])[] = [["low", "Barato", "Se vende más, ganas menos por kilo"], ["fair", "Precio justo", "Lo que cobran los demás puestos"], ["high", "Caro", "Ganas más por kilo, se vende menos"]];
const GREETING: Readonly<Record<string, string>> = {
  granja: "«Cuando saques cosecha, aquí mismo te la peso y te la pago.»", ciudad: "«Tráigame su cosecha en hielo y se la pago a mayoreo, sin intermediario. También le compro lo que pesque.»",
  central: "«Aquí se mueve por tonelada. Si trae menos de ochenta kilos, mejor en el mercado.»", portal: "«Compro poquito, pero pago bien. Eso sí: fresco y de buen tamaño, que va directo al plato.»",
  fonda: "«Trucha del arroyo, fresca o ahumada, es lo que me piden los que suben a la sierra. Aquí se la compro.»",
};
const SOURCES: Readonly<Record<string, string>> = { granja: "Don Chuy", ciudad: "La Perla", central: "Central", portal: "El Portal", fonda: "La fonda", capital: "La capital", puesto: "Tu puesto", pedidos: "Pedidos", pueblo: "Doña Meche", leyendas: "Premios por leyendas", otros: "Otros" };
const REASONS: Readonly<Partial<Record<MoneyReason, string>>> = { purchase: "Pesca y carnada", farm: "Granja y alimento", upkeep: "Mantenimiento y luz", vehicle: "Vehículos y viajes", stall: "Renta y comisión del puesto", penalty: "Pedidos fallados", wages: "Salarios", company: "Trámites de la empresa", loan: "Abonos del préstamo", tax: "Impuestos" };
/** Compradores que todavía no están al alcance no se comparan. */
const reachable = (s: GameSnapshot): readonly BuyerDef[] => market.buyers.filter((b) => (b.id !== "fonda" || s.commerce.company.highlands) && (b.id !== "capital" || s.commerce.company.level >= city.capital.minLevel));

interface Group { readonly key: string; readonly form: ProductForm | undefined; readonly speciesId: string; readonly kg: number; readonly avgG: number; readonly freshness: number; readonly sick: boolean }
/** Junta las cajas de una misma especie y presentación: se venden como un solo montón. */
function groups(crates: readonly CrateView[]): Group[] {
  const out = new Map<string, Group>();
  for (const c of crates) {
    const key = goodsKey(c), g = out.get(key), kg = (g?.kg ?? 0) + c.kg;
    out.set(key, { key, form: c.form, speciesId: c.speciesId, kg, avgG: ((g?.avgG ?? 0) * (g?.kg ?? 0) + c.avgG * c.kg) / kg, freshness: ((g?.freshness ?? 0) * (g?.kg ?? 0) + c.freshness * c.kg) / kg, sick: (g?.sick ?? false) || c.sick });
  }
  return [...out.values()];
}

/** Hojas del comercio: compradores, puesto propio, precios, pedidos y cuentas. */
export class MarketPanels {
  readonly #kit: PanelKit;
  /** Parte de cada montón que se va a vender: "origen:especie:presentación". */
  readonly #shares = new Map<string, number>();
  readonly #stock = new Map<string, number>();

  constructor(kit: PanelKit) { this.#kit = kit; }
  reset(): void { this.#shares.clear(); this.#stock.clear(); }

  #button(label: string, focus: string, act: () => void, options: { main?: boolean; disabled?: boolean; pressed?: boolean } = {}): HTMLButtonElement {
    return h("button", { class: options.main ? "main" : "", "data-focus": focus, disabled: options.disabled ?? false, "aria-pressed": options.pressed === undefined ? undefined : String(options.pressed), onclick: () => { this.#kit.host.sound("tap"); act(); } }, label);
  }

  /** Al abrir, el teclado queda en la acción principal. */
  #lead(panel: HTMLElement): HTMLElement { panel.querySelector("button.main:not(:disabled)")?.setAttribute("data-first", ""); return panel; }

  // ---------- Vender a un comprador ----------

  sale(s: GameSnapshot, buyerId: string): HTMLElement {
    const buyer = market.buyers.find((b) => b.id === buyerId);
    if (!buyer) throw new Error(`Comprador desconocido: ${buyerId}`);
    const { host } = this.#kit, open = s.date.hour >= buyer.hours[0] && s.date.hour < buyer.hours[1], gate = buyerId === "granja", v = gate ? null : host.vehicleNear();
    const places: readonly (readonly [string, string, readonly CrateView[]])[] = gate ? [["farm", "", s.farm.crates]] : [
      ...(v && v.cargo.crates.length > 0 ? [[v.id, `Cosecha en ${theVehicle(v.id)}`, v.cargo.crates] as const] : []),
      ...(s.inventory.catch.length > 0 ? [["pack", "Pescado en tu mochila", s.inventory.catch.map((c) => ({ id: c.stackId, speciesId: c.speciesId, kg: c.weightKg, avgG: 1000 * c.weightKg, freshness: c.freshness, sick: false }))] as const] : [])];
    const prices = host.sim().market().prices, body = [...this.#deliveries(s, buyerId, v?.id ?? null, v?.cargo.crates ?? [], open), ...places.filter(([, , crates]) => crates.length > 0).map(([from, title, crates]) => h("div", { class: "lots" }, ...this.#lot(buyer, from, title, crates, prices, open, s)))];
    if (body.length === 0) body.push(h("p", { class: "empty" }, GREETING[buyerId] ?? ""), ...(!gate && !v ? [h("p", { class: "soft" }, "Para vender cosecha, estaciona tu vehículo aquí enfrente.")] : []));
    const forms = buyer.accepts.length > 1 ? `Acepta ${buyer.accepts.map((f) => (f === "whole" ? "entero" : market.forms[f].name)).join(", ").replace(/, ([^,]*)$/, " y $1")}.` : "", rules = [buyer.minKg > 0 ? `Compra desde ${buyer.minKg} kg.` : "", buyer.minFresh > 0.5 ? "Solo pescado fresco y de talla." : "", s.commerce.company.level > 0 || buyerId === "fonda" ? forms : ""].filter(Boolean).join(" ");
    return this.#lead(h("section", { class: "panel paper", "aria-label": buyer.name },
      h("header", {}, h("div", { style: "flex:1" }, h("h2", {}, gate ? "Don Chuy, acopiador" : buyer.name), h("p", {}, `${open ? "Compra" : "Ahora está cerrado. Compra"} ${hours(buyer.hours)}. ${rules}`)), h("p", { class: "purse num" }, money(s.moneyCents))),
      h("div", { class: "body" }, ...body, h("p", { class: "soft" }, buyer.depth > 2 ? "Aquí cabe mucho: el precio casi no baja aunque descargues el viaje completo." : buyer.depth < 0.5 ? "Con unos cuantos kilos se llena la cocina: después de eso paga menos que nadie." : "Cada kilo que vendes de una especie baja el precio del siguiente. Se recupera en unos días.")),
      h("footer", {}, h("span", { role: "status" }, this.#kit.message()), this.#kit.close(gate ? "Volver a la granja" : "Salir"))));
  }

  #lot(buyer: BuyerDef, from: string, title: string, crates: readonly CrateView[], prices: readonly PriceView[], open: boolean, s: GameSnapshot): HTMLElement[] {
    const sim = this.#kit.host.sim(), whole = from === "pack", list = groups(crates), shares: Record<string, number> = {};
    const rows = list.map((g) => {
      const key = `${from}:${g.key}`, probe = sim.quoteSale(buyer.id, from, { [g.key]: 1 }), why = probe.refused === null || probe.refused === "too_little" || probe.refused === "closed" ? undefined : REFUSALS[probe.refused], share = why ? 0 : this.#shares.get(key) ?? 1;
      if (share > 0) shares[g.key] = share;
      const quote = share > 0 ? sim.quoteSale(buyer.id, from, { [g.key]: share }) : null, normal = g.form ? undefined : prices.find((p) => p.speciesId === g.speciesId)?.buyers[buyer.id];
      const paid = quote && quote.cents > 0 ? `${money(quote.cents)}` : "", unit = quote && quote.cents > 0 ? `${perKg(quote.cents / 100 / quote.kg)} el kilo` : normal === undefined || why ? "" : `Desde ${perKg(normal)} el kilo`;
      return h("div", { class: "row lot" }, this.#kit.picture(goodsPicture(g.speciesId, g.form), goodsName(g.speciesId, g.form)),
        h("div", {}, h("strong", {}, `${goodsName(g.speciesId, g.form)}, ${whole ? weight(g.kg) : kilos(g.kg)}`), h("small", { class: why ? "alarm" : "" }, why ?? `${whole || g.form ? "" : `${grams(g.avgG)} por pieza, `}${g.form === "live" ? (g.freshness > 0.5 ? "nadan bien" : "se están cansando") : freshWord(g.freshness)}${g.sick ? ", vienen enfermos" : ""}`)),
        h("div", { class: "choice" }, ...((whole ? [[0, "No"], [1, "Sí"]] : [[0, "Nada"], [0.25, "¼"], [0.5, "½"], [0.75, "¾"], [1, "Todo"]]) as [number, string][]).map(([k, label]) => this.#button(label, `share-${key}-${k}`, () => { this.#shares.set(key, k); this.#kit.redraw(); }, { pressed: share === k, disabled: why !== undefined }))),
        h("div", { class: "pay" }, h("span", { class: "num" }, paid), h("small", {}, unit)));
    });
    const total = sim.quoteSale(buyer.id, from, shares), few = total.refused === "too_little", debt = Math.min(s.farm.creditCents, total.cents);
    return [...(title ? [h("h3", { class: "section" }, title)] : []), ...rows,
      h("div", { class: "serve sum" }, h("div", { class: "total" }, h("small", {}, total.kg > 0 ? `${kilos(total.kg)}${debt > 0 ? `, menos ${money(debt)} que debes a la cooperativa` : ""}` : "Elige cuánto vender"), money(total.cents)),
        this.#button(!open ? "Está cerrado" : few ? `Faltan ${Math.ceil(buyer.minKg - total.kg)} kg para el mínimo` : "Vender", `sell-${from}`, () => { if (this.#kit.run(sim.dispatch("market.sell", { buyerId: buyer.id, from, shares }))) this.#shares.clear(); }, { main: true, disabled: total.refused !== null }))];
  }

  // ---------- Pedidos ----------

  #deal(key: string): HTMLImageElement { const { speciesId, form } = parseGoods(key); return this.#kit.picture(goodsPicture(speciesId, form), goodsLabel(key)); }
  #dealText(d: DealView): string { return `Desde ${grams(d.minG)} por pieza y ${parseGoods(d.speciesId).form === "live" ? "vivo" : d.minFresh > 0.6 ? "bien fresco" : "en hielo"}. ${perKg(d.centsPerKg / 100)} el kilo, precio fijo.`; }

  /** Lo pactado con quien atiende este local, para entregarlo aquí mismo. */
  #deliveries(s: GameSnapshot, buyerId: string, vehicleId: string | null, crates: readonly CrateView[], open: boolean): HTMLElement[] {
    const sim = this.#kit.host.sim(), mine = s.commerce.contracts.filter((c) => c.at === buyerId), offers = sim.market().offers.filter((o) => o.at === buyerId), out: HTMLElement[] = [];
    if (mine.length > 0) out.push(h("h3", { class: "section" }, "Tus pedidos aquí"), ...mine.map((c) => {
      const ready = readyKg(c, crates), enough = ready >= c.kg - 0.05;
      return h("div", { class: "row deal" }, this.#deal(c.speciesId), h("div", {}, h("strong", {}, `${c.kg} kg de ${goodsLabel(c.speciesId).toLowerCase()} para ${c.client}`), h("small", {}, this.#dealText(c)), h("small", { class: c.dueInDays <= 1 ? "alarm" : "" }, `Entrega ${c.done + c.missed + 1} de ${c.deliveries}, a más tardar ${inDays(c.dueInDays)}. Traes ${kilos(ready)} que sirven.`)),
        this.#button(!c.open ? `Reciben ${inDays(c.dueInDays - market.contracts.earlyDays)}` : !open ? "Está cerrado" : enough ? `Entregar por ${money(c.kg * c.centsPerKg)}` : `Faltan ${kilos(c.kg - ready)}`, `deliver-${c.id}`, () => { if (vehicleId !== null && this.#kit.run(sim.dispatch("contract.deliver", { contractId: c.id, vehicleId }))) this.#kit.host.farmSound("bag"); }, { main: true, disabled: !c.open || !open || !enough || vehicleId === null }));
    }));
    if (offers.length > 0) out.push(h("h3", { class: "section" }, "Te proponen un pedido"), ...offers.map((o) => this.#offer(s, o, o.expiresInDays)));
    return out;
  }

  #offer(s: GameSnapshot, o: DealView, left: number): HTMLElement {
    const most = s.commerce.company.maxContracts, full = s.commerce.contracts.length >= most, first = Math.max(5, o.every);
    return h("div", { class: "row deal" }, this.#deal(o.speciesId), h("div", {}, h("strong", {}, `${o.client}: ${o.kg} kg de ${goodsLabel(o.speciesId).toLowerCase()} cada ${o.every} días`), h("small", {}, this.#dealText(o)), h("small", {}, `${o.at === "capital" ? "Se entrega en la capital. " : o.at === "fonda" ? "Se entrega en la sierra. " : ""}Son ${o.deliveries} entregas, la primera en ${first} días. ${left <= 0 ? "La oferta vence hoy." : `La oferta vence ${inDays(left)}.`}`)),
      h("div", { class: "stack" }, h("span", { class: "num" }, money(o.kg * o.centsPerKg * o.deliveries)), this.#button(full ? `Ya tienes ${most}` : "Aceptar", `sign-${o.id}`, () => { this.#kit.run(this.#kit.host.sim().dispatch("contract.sign", { offerId: o.id })); }, { main: true, disabled: full })));
  }

  deals(s: GameSnapshot): HTMLElement[] {
    const view = this.#kit.host.sim().market(), { contracts } = s.commerce, stock = [...s.farm.crates, ...s.sierra.farm.crates, ...s.travel.vehicles.flatMap((v) => v.cargo.crates)];
    const mine = contracts.map((c: ContractView) => { const ready = readyKg(c, stock); return h("div", { class: "row deal" }, this.#deal(c.speciesId), h("div", {}, h("strong", {}, `${c.kg} kg de ${goodsLabel(c.speciesId).toLowerCase()} para ${c.client}`), h("small", {}, this.#dealText(c)), h("small", {}, `Entrega ${c.done + c.missed + 1} de ${c.deliveries}. Se lleva a: ${market.buyers.find((b) => b.id === c.at)?.name ?? c.client}. ${ready >= c.kg ? "Ya tienes lo necesario." : `Tienes ${kilos(ready)} que sirven.`}`)), h("div", { class: "due" }, h("span", { class: `num${c.dueInDays <= 2 && ready < c.kg ? " alarm" : ""}` }, c.dueInDays <= 0 ? "Hoy" : c.dueInDays === 1 ? "Mañana" : `${c.dueInDays} días`), h("small", {}, money(c.kg * c.centsPerKg)))); });
    const firm = s.commerce.company, trust = market.clients.filter((c) => firm.level >= (c.minLevel ?? 0) && (c.region !== "highlands" || firm.highlands)).map((c) => { const r = view.reputation[c.id] ?? 0, locked = view.delivered < c.afterDeliveries; return h("div", { class: "trust" }, h("span", {}, c.name), h("span", { class: "bar" }, h("i", { style: `transform:scaleX(${(locked ? 0 : r / 100).toFixed(2)})` })), h("small", {}, locked ? `Te toma en cuenta con ${c.afterDeliveries} entregas cumplidas. Llevas ${view.delivered}.` : r < 15 ? "Ya no confía en ti. Dale tiempo." : r < 40 ? "Desconfía" : r < 65 ? "Te conoce" : r < 90 ? "Confía en ti y paga mejor" : "Eres de la casa")); });
    return [h("h3", { class: "section" }, "Lo que debes entregar"), ...(mine.length > 0 ? mine : [h("p", {}, "No tienes pedidos. Un pedido te asegura el precio aunque el mercado baje.")]),
      h("h3", { class: "section" }, "Propuestas"), ...(view.offers.length > 0 ? view.offers.map((o) => this.#offer(s, o, o.expiresInDays)) : [h("p", {}, "Nadie busca proveedor hoy. Llegan propuestas casi todos los días.")]),
      h("h3", { class: "section" }, "Lo que piensan de ti"), ...trust, h("p", { class: "soft" }, `Si no entregas a tiempo pagas ${Math.round(market.contracts.penalty * 100)}% del valor de esa entrega y pierdes su confianza. A la segunda falla se cancela el pedido. Reciben desde ${market.contracts.earlyDays} días antes.`)];
  }

  // ---------- Puesto en el mercado ----------

  stall(s: GameSnapshot): HTMLElement {
    const { host } = this.#kit, sim = host.sim(), { stall } = s.commerce, rules = market.stall, open = s.date.hour >= rules.hours[0] && s.date.hour < rules.hours[1], v = host.vehicleNear(), prices = sim.market().prices;
    const frame = (body: (HTMLElement | null)[], ...actions: HTMLElement[]): HTMLElement => this.#lead(h("section", { class: "panel paper", "aria-label": "Puesto 7 del mercado" }, h("header", {}, h("div", { style: "flex:1" }, h("h2", {}, "Puesto 7 del mercado"), h("p", {}, `Lo atiende doña Lupita, ${hours(rules.hours)}`)), h("p", { class: "purse num" }, money(s.moneyCents))),
      h("div", { class: "body" }, ...body), h("footer", {}, h("span", { role: "status" }, this.#kit.message()), h("div", { style: "display:flex;gap:.7rem" }, this.#kit.close("Salir"), ...actions))));
    if (!stall) return frame([h("p", { class: "lead" }, "«El puesto está libre. Usted trae el pescado y yo se lo vendo por kilo a la gente.»"),
      h("p", {}, `Al menudeo se cobra bastante más que en la pescadería, pero se vende poco a poco. La renta es de $${rules.rentPerDay} por cada día que abre y doña Lupita se queda con ${Math.round(rules.commission * 100)}% de las ventas.`), this.#counterPrices(prices, null)],
      this.#button(s.travel.cityOpen ? "Rentar el puesto" : "Se renta de día", "rent", () => { this.#kit.run(sim.dispatch("stall.rent", {})); }, { main: true, disabled: !s.travel.cityOpen }));
    const onTable = groups(stall.crates), load = v ? groups(v.cargo.crates.filter((c) => !c.sick && !c.form)) : [], room = stall.capacityKg - stall.kg;
    return frame([
      h("div", { class: "load" }, this.#kit.picture(onTable[0]?.speciesId ?? "tilapia", ""), h("div", {}, h("strong", {}, stall.kg > 0.05 ? `Hay ${onTable.map((g) => `${kilos(g.kg)} de ${nameOf(g.speciesId).toLowerCase()}`).join(" y ")}` : "La mesa está vacía"), h("div", { class: "bar wide" }, h("i", { style: `transform:scaleX(${(stall.kg / stall.capacityKg).toFixed(3)})` })), h("small", {}, stall.kg > 0.05 ? `Caben ${stall.capacityKg} kg. El pescado está ${onTable.some((g) => g.freshness < 0.45) ? "perdiendo frescura y así se vende menos" : "fresco"}.` : "Sin mercancía no se abre, y no pagas renta.")),
        this.#button("Recoger todo", "take-back", () => { if (v && this.#kit.run(sim.dispatch("stall.takeBack", { vehicleId: v.id }))) host.farmSound("bag"); }, { disabled: !v || stall.kg < 0.05 })),
      h("p", {}, stall.todayKg > 0 ? `Hoy van vendidos ${weight(stall.todayKg)} por ${money(stall.todayCents)}. ${open ? "Las cuentas se cierran a las 15:00." : ""}` : stall.last ? `La última vez se vendieron ${weight(stall.last.kg)}: ${money(stall.last.salesCents)}, menos ${money(stall.last.feesCents)} de renta y comisión.` : open && stall.kg > 0 ? "Doña Lupita ya está vendiendo. A las 15:00 cierra y te deposita." : "A las 15:00 cierra y te deposita la venta del día."),
      h("h3", { class: "section" }, "A cómo lo damos"), h("div", { class: "choice levels" }, ...LEVELS.map(([id, label, text]) => h("button", { "data-focus": `level-${id}`, "aria-pressed": String(stall.level === id), onclick: () => { host.sound("tap"); this.#kit.run(sim.dispatch("stall.setPrice", { level: id })); } }, label, h("small", {}, text)))), this.#counterPrices(prices, stall.level),
      h("h3", { class: "section" }, "Dejar pescado"), ...(load.length === 0 ? [h("p", {}, v ? `En ${theVehicle(v.id)} no traes pescado entero.` : "Estaciona tu vehículo con la cosecha frente al mercado.")] : load.map((g) => {
        const most = Math.floor(Math.min(g.kg, room)), asked = Math.min(most, this.#stock.get(g.speciesId) ?? Math.min(most, 40)), low = Math.min(5, most), set = (k: number) => (): void => { this.#stock.set(g.speciesId, Math.min(most, Math.max(low, k))); this.#kit.redraw(); };
        return h("div", { class: "row lot" }, this.#kit.picture(g.speciesId, nameOf(g.speciesId)), h("div", {}, h("strong", {}, `${nameOf(g.speciesId)}, ${kilos(g.kg)}`), h("small", {}, freshWord(g.freshness))), h("div", { class: "stepper" }, this.#button("−", `less-${g.speciesId}`, set(asked - 5), { disabled: asked <= low }), h("span", { class: "num" }, `${asked} kg`), this.#button("+", `more-${g.speciesId}`, set(asked + 5), { disabled: asked >= most })),
          this.#button(most < 1 ? "Ya no cabe" : "Dejar", `stock-${g.speciesId}`, () => { if (v && this.#kit.run(sim.dispatch("stall.stock", { vehicleId: v.id, speciesId: g.speciesId, kg: most - asked < 1 ? g.kg : asked }))) host.farmSound("bag"); }, { main: true, disabled: most < 1 }));
      })),
    ], this.#button("Dejar el puesto", "quit", () => { this.#kit.run(sim.dispatch("stall.quit", {})); }, { disabled: stall.kg > 0.05 || stall.todayCents > 0 }));
  }

  #counterPrices(prices: readonly PriceView[], level: StallLevel | null): HTMLElement {
    const more = level === null ? 1 : market.stall.levels[level].demand;
    return h("dl", { class: "facts small wide" }, ...prices.filter((p) => species.find((s) => s.id === p.speciesId)?.farm).flatMap((p) => [h("dt", {}, `${nameOf(p.speciesId)}: hoy se venden unos ${Math.round(p.stallKg * more)} kg`), h("dd", {}, `${perKg(p.stall)} el kilo`)]));
  }

  // ---------- Libreta: precios y noticias ----------

  prices(s: GameSnapshot): HTMLElement[] {
    const view = this.#kit.host.sim().market(), buyers = reachable(s), news = view.news.map((n) => this.#news(n));
    const rows = view.prices.filter((p) => s.commerce.company.highlands || species.find((x) => x.id === p.speciesId)?.region !== "highlands").sort((a, b) => Number(!species.find((x) => x.id === a.speciesId)?.farm) - Number(!species.find((x) => x.id === b.speciesId)?.farm)).map((p) => {
      const farmed = species.find((x) => x.id === p.speciesId)?.farm !== undefined, best = Math.max(...buyers.map((b) => p.buyers[b.id] ?? 0));
      return h("tr", {}, h("th", { scope: "row" }, nameOf(p.speciesId)), h("td", {}, this.#spark(p)), h("td", { class: "mood" }, p.level > 1.12 ? "Alto" : p.level < 0.88 ? "Bajo" : "Normal"), ...buyers.map((b) => h("td", { class: `num${(p.buyers[b.id] ?? 0) === best ? " best" : ""}` }, (!farmed && b.id === "granja") || !((p.buyers[b.id] ?? 0) > 0) ? "" : perKg(p.buyers[b.id] ?? 0))), h("td", { class: "num" }, farmed ? perKg(p.stall) : ""));
    });
    return [h("h3", { class: "section" }, "Lo que se oye"), ...(news.length > 0 ? news : [h("p", {}, "Todo tranquilo. Los precios se mueven solos de un día a otro.")]),
      h("h3", { class: "section" }, "Precio de hoy por kilo"), h("table", { class: "prices" }, h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", {}, "Dos semanas"), h("th", {}, ""), ...buyers.map((b) => h("th", { class: "num" }, SOURCES[b.id] ?? b.name)), h("th", { class: "num" }, "Tu puesto"))), h("tbody", {}, ...rows)),
      h("p", { class: "soft" }, `Es lo que pagan por el primer kilo, fresco y de talla. ${s.commerce.stall ? "" : "El puesto se renta en el mercado municipal. "}Si vendes mucho en un lugar baja ahí, no en los demás. En su temporada cada especie vale ${Math.round(economy.market.seasonSwing * 100)}% más.`),
      ...(s.commerce.company.level > 0 ? [h("h3", { class: "section" }, "Según cómo se venda"), h("dl", { class: "facts small wide" }, ...(["fillet", "smoked", "live"] as const).flatMap((id) => { const f = market.forms[id]; return [h("dt", {}, `${f.name.replace(/^./, (c) => c.toUpperCase())}: de cada 100 kg salen ${Math.round(f.yield * 100)}`), h("dd", {}, `${f.value.toFixed(2)} veces el kilo entero`)]; })), h("p", { class: "soft" }, "Cada presentación tiene su propio mercado: vender filete no baja el precio del pescado entero.")] : [])];
  }

  #news(n: MarketNews): HTMLElement { return h("div", { class: `news${n.good ? "" : " bad"}` }, h("strong", {}, n.title), h("span", {}, n.text), h("small", {}, n.kind === "rival" ? (n.inDays <= 0 ? "Mañana al amanecer" : inDays(n.inDays).replace(/^./, (c) => c.toUpperCase())) : n.inDays > 0 ? `Empieza ${inDays(n.inDays)} y dura ${n.lastDays} días` : n.lastDays <= 1 ? "Termina hoy" : `Quedan ${n.lastDays} días`)); }

  /** Mayoreo de las últimas dos semanas, con el precio normal de la especie como referencia. */
  #spark(p: PriceView): SVGSVGElement {
    const W = 132, H = 34, normal = p.today / p.level, values = p.history.length > 1 ? p.history : [p.today, p.today], low = Math.min(normal * 0.8, ...values), high = Math.max(normal * 1.2, ...values), x = (i: number): number => 4 + (i * (W - 12)) / (values.length - 1), y = (v: number): number => H - 5 - ((v - low) / (high - low)) * (H - 10);
    const svg = document.createElementNS(SVG, "svg"), add = (tag: string, attrs: Record<string, string | number>, title?: string): void => { const el = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); if (title) { const t = document.createElementNS(SVG, "title"); t.textContent = title; el.append(t); } svg.append(el); };
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("class", "spark"); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", `De ${perKg(values[0] ?? 0)} a ${perKg(values.at(-1) ?? 0)} por kilo; lo normal es ${perKg(normal)}`);
    add("line", { x1: 4, x2: W - 8, y1: y(normal), y2: y(normal), class: "normal" });
    add("polyline", { points: values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" "), class: "line" });
    add("circle", { cx: x(values.length - 1), cy: y(values.at(-1) ?? normal), r: 4, class: "dot" });
    values.forEach((v, i) => { add("rect", { x: x(i) - (W - 12) / (values.length - 1) / 2, y: 0, width: (W - 12) / (values.length - 1), height: H, class: "hit" }, `${i === values.length - 1 ? "Hoy" : `Hace ${values.length - 1 - i} días`}: ${perKg(v)} el kilo. Lo normal: ${perKg(normal)}`); });
    return svg;
  }

  // ---------- Libreta: cuentas ----------

  accounts(s: GameSnapshot): Element[] {
    const { ledger } = s, days = ledger.days.filter((d) => d.day > s.date.day - 14), sum = (rec: Readonly<Record<string, number>>): number => Object.values(rec).reduce((a, b) => a + b, 0);
    const tally = (pick: (d: DayAccount) => Readonly<Record<string, number>>): [string, number][] => { const out = new Map<string, number>(); for (const d of days) for (const [k, v] of Object.entries(pick(d))) out.set(k, (out.get(k) ?? 0) + v); return [...out].sort((a, b) => b[1] - a[1]); };
    const table = (list: readonly (readonly [string, string])[]): HTMLElement => h("dl", { class: "facts" }, ...list.flatMap(([k, v]) => [h("dt", {}, k), h("dd", { class: "num" }, v)])), signed = (cents: number): string => `${cents < 0 ? "−" : ""}${money(Math.abs(cents))}`;
    const sales = tally((d) => d.sales), costs = tally((d) => d.costs as Record<string, number>), earned = sales.reduce((a, [, v]) => a + v, 0), spent = costs.reduce((a, [, v]) => a + v, 0);
    return [h("h3", { class: "section" }, "Ganancia de cada día, últimas dos semanas"), this.#bars(s.date.day, new Map(days.map((d) => [d.day, sum(d.sales) - sum(d.costs as Record<string, number>)]))),
      h("div", { class: "columns" }, h("div", {}, h("h3", { class: "section" }, earned > 0 ? `Ventas, ${money(earned)}` : "Ventas"), sales.length > 0 ? table(sales.map(([k, v]) => [SOURCES[k] ?? k, money(v)])) : h("p", {}, "Todavía no vendes nada.")), h("div", {}, h("h3", { class: "section" }, spent > 0 ? `Gastos, ${money(spent)}` : "Gastos"), costs.length > 0 ? table(costs.map(([k, v]) => [REASONS[k as MoneyReason] ?? k, money(v)])) : h("p", {}, "Sin gastos."))),
      h("h3", { class: "section" }, "Desde que llegaste"), table([["Ventas", money(ledger.earnedCents)], ["Gastos", money(ledger.spentCents)], ["Pescado vendido", weight(ledger.soldKg)], ["Hoy", signed(ledger.today.earnedCents - ledger.today.spentCents)], ["Dinero en mano", money(s.moneyCents)]])];
  }

  #bars(today: number, net: ReadonlyMap<number, number>): SVGSVGElement {
    const W = 700, H = 150, days = Array.from({ length: 14 }, (_, i) => today - 13 + i).filter((d) => d >= 0), high = Math.max(10_000, ...net.values()), low = Math.min(0, ...net.values()), y = (v: number): number => 16 + ((high - v) / (high - low)) * (H - 46), step = W / 14;
    const svg = document.createElementNS(SVG, "svg"), add = (tag: string, attrs: Record<string, string | number>, text?: string, tip?: string): void => { const el = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); if (text !== undefined) el.textContent = text; if (tip) { const t = document.createElementNS(SVG, "title"); t.textContent = tip; el.append(t); } svg.append(el); };
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("class", "daily"); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "Ganancia diaria de las últimas dos semanas");
    const best = days.reduce((a, d) => ((net.get(d) ?? 0) > (net.get(a) ?? 0) ? d : a), days[0] ?? 0);
    days.forEach((d, i) => {
      const v = net.get(d) ?? 0, x = i * step + step * 0.22, w = step * 0.56, up = v >= 0, y0 = y(0), size = Math.max(v === 0 ? 0 : 2, Math.abs(y(v) - y0)), r = Math.min(4, size), top = up ? y0 - size : y0 + size, k = up ? 1 : -1;
      if (size > 0) add("path", { d: `M${x} ${y0}V${top + k * r}Q${x} ${top} ${x + r} ${top}H${x + w - r}Q${x + w} ${top} ${x + w} ${top + k * r}V${y0}Z`, class: up ? "gain" : "loss" });
      if (v !== 0 && (d === best || d === today)) add("text", { x: x + w / 2, y: up ? top - 4 : top + 14, class: "value" }, `${v < 0 ? "−" : ""}${money(Math.abs(v))}`);
      add("text", { x: x + w / 2, y: H - 3, class: "day" }, d === today ? "Hoy" : `${d + 1}`);
      add("rect", { x: i * step, y: 0, width: step, height: H, class: "hit" }, undefined, `Día ${d + 1}: ${v < 0 ? "perdiste" : "ganaste"} ${money(Math.abs(v))}`);
    });
    add("line", { x1: 0, x2: days.length * step, y1: y(0), y2: y(0), class: "zero" });
    return svg;
  }

  // ---------- Viaje a la capital ----------

  capital(s: GameSnapshot): HTMLElement {
    const { host } = this.#kit, sim = host.sim(), v = host.vehicleNear(), trip = city.capital, buyer = market.buyers.find((b) => b.id === "capital"), firm = s.commerce.company;
    const frame = (body: (HTMLElement | null)[], ...actions: HTMLElement[]): HTMLElement => this.#lead(h("section", { class: "panel paper", "aria-label": "Viaje a la capital" }, h("header", {}, h("div", { style: "flex:1" }, h("h2", {}, "Viaje a la capital"), h("p", {}, `Son ${trip.km} km de ida y otros tantos de vuelta. Se sale de ${trip.hours[0]}:00 a ${trip.hours[1]}:00 y se regresa el mismo día.`)), h("p", { class: "purse num" }, money(s.moneyCents))),
      h("div", { class: "body" }, ...body), h("footer", {}, h("span", { role: "status" }, this.#kit.message()), h("div", { style: "display:flex;gap:.7rem" }, this.#kit.close("Quedarse"), ...actions))));
    if (firm.level < trip.minLevel) return frame([h("p", { class: "lead" }, `En la capital solo compran con factura. Para darlas hay que ser ${(company.levels[trip.minLevel]?.name ?? "").toLowerCase()}.`), h("p", {}, "El trámite se hace en la caja popular, frente a la plaza.")]);
    if (!v?.longHaul) return frame([h("p", { class: "lead" }, v ? `Con ${theVehicle(v.id)} no se llega: hace falta un camión de carga.` : "Trae hasta aquí un camión con la carga."), h("p", {}, "En Vehículos Robles venden tres: el de carga, el refrigerado y el de peces vivos.")]);
    const list = groups(v.cargo.crates), shares: Record<string, number> = {}, prices = sim.market().prices;
    const rows = list.map((g) => {
      const key = `capital:${g.key}`, probe = sim.quoteCapital(v.id, { [g.key]: 1 }), why = probe.refused === null ? undefined : REFUSALS[probe.refused], share = why ? 0 : this.#shares.get(key) ?? 1;
      if (share > 0) shares[g.key] = share;
      const one = share > 0 ? sim.quoteCapital(v.id, { [g.key]: share }) : null, normal = prices.find((p) => p.speciesId === g.speciesId)?.buyers["capital"];
      return h("div", { class: "row lot" }, this.#kit.picture(goodsPicture(g.speciesId, g.form), goodsName(g.speciesId, g.form)), h("div", {}, h("strong", {}, `${goodsName(g.speciesId, g.form)}, ${kilos(g.kg)}`), h("small", { class: why ? "alarm" : "" }, why ? `${why}: no lo aceptarían al llegar` : `Llega con ${Math.round(probe.arrival * 100)}% de frescura`)),
        h("div", { class: "choice" }, ...([[0, "Nada"], [0.25, "¼"], [0.5, "½"], [0.75, "¾"], [1, "Todo"]] as [number, string][]).map(([k, label]) => this.#button(label, `share-${key}-${k}`, () => { this.#shares.set(key, k); this.#kit.redraw(); }, { pressed: share === k, disabled: why !== undefined }))),
        h("div", { class: "pay" }, h("span", { class: "num" }, one && one.cents > 0 ? money(one.cents) : ""), h("small", {}, one && one.kg > 0 ? `${perKg(one.cents / 100 / one.kg)} el kilo` : normal === undefined || g.form ? "" : `Desde ${perKg(normal)} el kilo`)));
    });
    const quote = sim.quoteCapital(v.id, shares), toll = trip.toll * 100, why = quote.refused;
    const block = why === "closed" ? `Se sale de ${trip.hours[0]}:00 a ${trip.hours[1]}:00` : why === "no_fuel" ? `Hacen falta ${Math.ceil(quote.fuelL)} litros` : why === "nothing_to_do" ? "Sin carga no hay viaje" : why === "too_little" ? `Compran desde ${buyer?.minKg ?? 60} kg` : s.moneyCents < toll ? "No alcanza para las casetas" : why !== null ? "Hay carga que no aceptarían" : "";
    return frame([h("div", { class: "load" }, this.#kit.picture(v.id, v.name), h("div", {}, h("strong", {}, `${v.name}, con ${Math.round(v.cargoKg)} de ${v.capacityKg} kg`), h("small", { class: v.fuelL < quote.fuelL ? "alarm" : "" }, `Tiene ${Math.round(v.fuelL)} litros y el viaje gasta ${Math.round(quote.fuelL)}. ${v.refrigerated ? "La caja fría conserva la carga." : v.liveWell ? "Los tanques llevan oxígeno." : "Sin frío, la carga pierde frescura en el camino."}`))),
      h("h3", { class: "section" }, "Qué se vende allá"), ...(rows.length > 0 ? rows : [h("p", {}, "El camión va vacío. Carga cosecha, filete, ahumado o peces vivos en la granja.")]),
      h("dl", { class: "facts" }, h("dt", {}, "Venta en el mercado"), h("dd", { class: "num" }, money(quote.cents)), ...(quote.dealsCents > 0 ? [h("dt", {}, "Pedidos que se entregan de paso"), h("dd", { class: "num" }, money(quote.dealsCents))] : []), h("dt", {}, "Combustible, casetas y desgaste"), h("dd", { class: "num" }, `−${money(quote.costCents)}`), h("dt", {}, "Te queda"), h("dd", { class: "num" }, `${quote.cents + quote.dealsCents < quote.costCents ? "−" : ""}${money(Math.abs(quote.cents + quote.dealsCents - quote.costCents))}`))],
    this.#button(block || "Salir a la capital", "go-capital", () => { host.capitalTrip(v.id, shares); }, { main: true, disabled: block !== "" }));
  }

  // ---------- Obras de almacén, en la ferretería ----------

  works(s: GameSnapshot): HTMLElement[] {
    const sim = this.#kit.host.sim(), firm = s.commerce.company, regions = openRegions(s);
    return market.upgrades.filter((u) => regions.includes(u.region ?? "valley")).map((u) => {
      const mine = s.commerce.upgrades.find((k) => k.id === u.id), short = u.price * 100 - s.moneyCents, papers = firm.level < (u.minLevel ?? 0) ? `Pide ser ${(company.levels[u.minLevel ?? 0]?.name ?? "").toLowerCase()}` : "";
      return h("div", { class: "row item" }, this.#kit.picture(u.id, u.name), h("div", {}, h("strong", {}, u.name), h("small", {}, `${u.description} Lo levantan en ${u.buildHours} horas, ${u.region === "highlands" ? "en la granja de la sierra" : u.id === "plant" ? "junto al camino de la granja" : "detrás de la bodega"}.${u.powerPerDay > 0 ? ` Gasta $${u.powerPerDay} de luz al día.` : ""}`)),
        this.#button(mine ? (mine.ready ? "Ya lo tienes" : `En obra, faltan ${Math.ceil(mine.hoursLeft)} h`) : papers || (short > 0 ? `Te faltan ${money(short + 99)}` : `Encargar por $${u.price.toLocaleString("es-MX")}`), `order-${u.id}`, () => { if (this.#kit.run(sim.dispatch("city.order", { upgradeId: u.id }))) this.#kit.host.farmSound("wrench"); }, { main: !mine, disabled: mine !== undefined || papers !== "" || short > 0 || !s.travel.cityOpen }));
    });
  }
}
