import { city, economy, farm as farmDef, items, species, vehicles } from "@aqua/content";
import type { ItemDef } from "@aqua/content";
import { farmableSpecies, gearKg } from "@aqua/sim";
import type { GameSnapshot, VehicleView } from "@aqua/sim";
import type { ShopId } from "../world/city.ts";
import { inCity, CITY, ROAD, RIVER, riverX, STREETS } from "../world/route.ts";
import { LAKE, SITES } from "../world/heightfield.ts";
import { h, money } from "./dom.ts";
import type { MarketPanels } from "./market-panels.ts";
import { plural } from "./farm-panels.ts";
import type { PanelKit } from "./farm-panels.ts";

const SACK = economy.feed.sackKg, SVG = "http://www.w3.org/2000/svg";
const pick = <T,>(value: T, low: T, high: T): T => (value < low ? low : value > high ? high : value);
const count = (n: number, one: string, many: string): string => (n === 1 ? `un ${one}` : `${n} ${many}`);
export const conditionWord = (c: number): readonly [string, "good" | "fair" | "bad"] => (c > 0.75 ? ["Como nueva", "good"] : c > 0.5 ? ["Bien", "good"] : c > city.wear.weakBelow ? ["Pide servicio", "fair"] : ["Falla el motor", "bad"]);

/** Locales de la ciudad, en el orden en que se numeran en el plano. */
const STOPS = [[629, -17, "Gasolinera San Jacinto"], [630, -45, "Vehículos Robles y taller"], [657, -20.5, "Forrajera El Costal"], [670, -20.5, "Ferretería El Anzuelo"], [692, -20.5, "Pescadería La Perla"], [707.3, -19, "Mercado municipal"], [710.5, -51.3, "Restaurante El Portal"], [730.8, -42, "Central de Abastos"]] as const;
const PLAZA = { x: 663, y: -71, width: 34, height: 35 } as const;
type Draw = (tag: string, attrs: Record<string, string | number>, text?: string) => void;

/** Hojas de la ciudad, de los vehículos y de su carga. */
export class TravelPanels {
  shop: ShopId = "feed";
  vehicleId = "";
  #sacks = 1;
  #liters = 5;
  /** Mapa a la vista: null sigue al jugador. */
  #plan: boolean | null = null;
  readonly #fry = new Map<string, number>();
  readonly #kit: PanelKit;
  readonly #market: MarketPanels;

  constructor(kit: PanelKit, market: MarketPanels) { this.#kit = kit; this.#market = market; }

  reset(): void { this.#sacks = 1; this.#liters = 5; this.#fry.clear(); }

  #button(label: string, focus: string, act: () => void, options: { main?: boolean; disabled?: boolean; pressed?: boolean } = {}): HTMLButtonElement {
    return h("button", { class: options.main ? "main" : "", "data-focus": focus, disabled: options.disabled ?? false, "aria-pressed": options.pressed === undefined ? undefined : String(options.pressed), onclick: () => { this.#kit.host.sound("tap"); act(); } }, label);
  }
  #stepper(id: string, value: number, low: number, high: number, by: number, set: (v: number) => void, unit = ""): HTMLElement {
    const change = (d: number) => (): void => { set(pick(value + d, low, high)); this.#kit.redraw(); };
    return h("div", { class: "stepper" }, this.#button("−", `less-${id}`, change(-by), { disabled: value <= low }), h("span", { class: "num", "aria-live": "polite" }, `${value}${unit}`), this.#button("+", `more-${id}`, change(by), { disabled: value >= high }));
  }
  #frame(label: string, subtitle: string, body: (HTMLElement | null)[], actions: (HTMLElement | null)[], s: GameSnapshot, total: HTMLElement | null = null): HTMLElement {
    return h("section", { class: "panel paper", "aria-label": label }, h("header", {}, h("div", { style: "flex:1" }, h("h2", {}, label), h("p", {}, subtitle)), h("p", { class: "purse num" }, money(s.moneyCents))),
      h("div", { class: "body" }, ...body), h("footer", {}, total ?? h("span", { role: "status" }, this.#kit.message()), h("div", { style: "display:flex;gap:.7rem" }, this.#kit.close("Salir"), ...actions)));
  }
  /** Cuánto espacio queda en el vehículo estacionado afuera. */
  #outside(v: VehicleView | null): HTMLElement {
    if (!v) return h("p", { class: "alarm" }, "No hay ningún vehículo tuyo estacionado enfrente. A pie solo puedes llevar lo que quepa en los brazos.");
    return h("div", { class: "load" }, this.#kit.picture(v.id, v.name), h("div", {}, h("strong", {}, `${v.name}, estacionada enfrente`), h("div", { class: `bar wide${v.cargoKg > v.capacityKg * 0.92 ? " full" : ""}` }, h("i", { style: `transform:scaleX(${(v.cargoKg / v.capacityKg).toFixed(3)})` })), h("small", {}, `Lleva ${Math.round(v.cargoKg)} de ${v.capacityKg} kg. Le caben ${Math.floor(v.capacityKg - v.cargoKg + 1e-6)} kg más.`)));
  }
  get #hours(): string { return `Abre de ${city.hours[0]}:00 a ${city.hours[1]}:00.`; }

  draw(s: GameSnapshot): HTMLElement {
    return this.shop === "feed" ? this.#feed(s) : this.shop === "gear" ? this.#gear(s) : this.shop === "fuel" ? this.#fuel(s) : this.shop === "dealer" ? this.#dealer(s) : this.shop === "market" ? this.#market.stall(s) : this.#market.sale(s, this.shop === "fish" ? "ciudad" : this.shop);
  }

  // ---------- Forrajera ----------

  #feed(s: GameSnapshot): HTMLElement {
    const { host } = this.#kit, sim = host.sim(), v = host.vehicleNear(), open = s.travel.cityOpen, room = v ? Math.floor((v.capacityKg - v.cargoKg + 1e-6) / SACK) : 1, most = Math.max(1, room), n = pick(this.#sacks, 1, most), bulk = n >= city.feed.bulkSacks, each = bulk ? city.feed.bulkPrice : economy.feed.sackPrice, cost = n * each * 100, busy = !v && s.farm.hands !== null, short = cost - s.moneyCents;
    const presets = [1, 3, city.feed.bulkSacks, 16, 28].filter((k) => k <= most);
    const fry = farmableSpecies.map((sp) => {
      const amount = this.#fry.get(sp.id) ?? 60, price = Math.round(amount * sp.farm.fryPrice * city.fryFactor * 100), lack = price - s.moneyCents, blocked = v ? v.cargo.fry !== null || v.capacityKg - v.cargoKg < city.fryBagKg : s.farm.hands !== null;
      return h("div", { class: "row fry" }, this.#kit.picture(sp.id, sp.name), h("div", {}, h("strong", {}, sp.name), h("small", {}, `Con doña Meche costarían ${money(Math.round(amount * sp.farm.fryPrice * 100))}. La bolsa aguanta ${farmDef.fryBag.safeHours} horas.`)), this.#stepper(sp.id, amount, 10, 400, 10, (k) => { this.#fry.set(sp.id, k); }),
        this.#button(lack > 0 ? `Te faltan ${money(lack + 99)}` : blocked ? (v ? "Sin lugar" : "Manos ocupadas") : `Llevar por ${money(price)}`, `fry-${sp.id}`, () => { if (this.#kit.run(sim.dispatch("city.buyFry", { speciesId: sp.id, count: amount, vehicleId: v?.id ?? null }))) host.farmSound("bag"); }, { main: true, disabled: lack > 0 || blocked || !open }));
    });
    return this.#frame("Forrajera El Costal", `${open ? "" : "Está cerrado a esta hora. "}${this.#hours}`, [
      this.#outside(v), h("h3", { class: "section" }, "Alimento por costal"),
      h("div", { class: "row feed" }, this.#kit.picture("feed_sack", "Costal de alimento"), h("div", {}, h("strong", {}, `Costal de ${SACK} kg, $${each}`), h("small", {}, bulk ? "Precio de mayoreo." : `Desde ${city.feed.bulkSacks} costales, a $${city.feed.bulkPrice} cada uno. Con doña Meche cuesta $${farmDef.feed.villageSackPrice}.`)),
        h("div", { class: "stack" }, this.#stepper("sacks", n, 1, most, 1, (k) => { this.#sacks = k; }), h("div", { class: "choice" }, ...presets.map((k) => this.#button(`${k}`, `sacks-${k}`, () => { this.#sacks = k; this.#kit.redraw(); }, { pressed: n === k }))))),
      room < 1 ? h("p", { class: "alarm" }, `No cabe ni un costal más en la ${v?.name.toLowerCase() ?? ""}.`) : null,
      h("h3", { class: "section" }, "Alevines de criadero, más baratos"), ...fry,
    ], [this.#button(busy ? "Traes las manos ocupadas" : short > 0 ? `Te faltan ${money(short + 99)}` : v ? `Cargar ${count(n, "costal", "costales")}` : "Llevarlo en brazos", "buy-sacks", () => { if (this.#kit.run(sim.dispatch("city.buyFeed", { sacks: n, vehicleId: v?.id ?? null }))) host.farmSound("thud"); }, { main: true, disabled: busy || short > 0 || room < 1 || !open })], s, h("div", { class: "total" }, h("small", { role: "status" }, this.#kit.message() || count(n, "costal", "costales")), money(cost)));
  }

  // ---------- Ferretería ----------

  #gear(s: GameSnapshot): HTMLElement {
    const { host } = this.#kit, sim = host.sim(), v = host.vehicleNear(), open = s.travel.cityOpen, tier = (id: string | null): number => { const item = items.find((i) => i.id === id); return item && "tier" in item ? item.tier : 0; };
    const row = (item: ItemDef): HTMLElement => {
      const price = Math.round(item.price * city.gearFactor), kg = gearKg(item.id), heavy = kg > city.handCarryKg, short = price * 100 - s.moneyCents, room = v ? v.capacityKg - v.cargoKg >= kg : false;
      const owned = (item.kind === "rod" && item.tier <= tier(s.gear.rodId)) || (item.kind === "backpack" && item.tier <= tier(s.gear.backpackId)) || (item.kind === "equipment" && item.role === "kit" && (s.farm.equipment[item.id] ?? 0) > 0);
      const label = owned ? "Ya lo tienes" : short > 0 ? `Te faltan ${money(short + 99)}` : heavy && !v ? "Necesitas vehículo" : heavy && !room ? "No cabe" : `Comprar por $${price.toLocaleString("es-MX")}`;
      return h("div", { class: "row item" }, this.#kit.picture(item.id, item.name), h("div", {}, h("strong", {}, item.name), h("small", {}, `${item.description}${heavy ? ` Pesa ${kg} kg.` : ""}${item.price > price ? ` En el puesto cuesta $${item.price.toLocaleString("es-MX")}.` : ""}`)),
        this.#button(label, `buy-${item.id}`, () => { if (this.#kit.run(sim.dispatch("city.buy", { itemId: item.id, vehicleId: heavy ? v?.id ?? null : null })) && heavy) host.farmSound("thud"); }, { main: !owned, disabled: owned || short > 0 || (heavy && !room) || !open }));
    };
    return this.#frame("Ferretería El Anzuelo", `${open ? "" : "Está cerrado a esta hora. "}${this.#hours}`, [this.#outside(v), h("h3", { class: "section" }, "Equipo de estanque"), ...items.filter((i) => i.kind === "equipment").map(row), h("h3", { class: "section" }, "Obras de almacén"), ...this.#market.works(s), h("h3", { class: "section" }, "Pesca"), ...items.filter((i) => i.kind !== "equipment" && i.price > 0).map(row)], [], s);
  }

  // ---------- Gasolinera ----------

  #fuel(s: GameSnapshot): HTMLElement {
    const { host } = this.#kit, sim = host.sim(), v = host.vehicleNear(), open = s.travel.fuelOpen, def = vehicles.find((d) => d.id === v?.id), price = economy.fuelPricePerLiter, subtitle = `$${price} el litro. Abre de ${city.fuelHours[0]}:00 a ${city.fuelHours[1]}:00.`;
    if (!v || !def || def.kmPerLiter === null) return this.#frame("Gasolinera San Jacinto", subtitle, [h("p", { class: "empty" }, v ? "La bicicleta no gasta más que tus piernas. Cuando tengas moto o camioneta, aquí la llenas." : "Estaciona junto a las bombas para cargar combustible.")], [], s);
    const space = v.tankL - v.fuelL, liters = Math.min(this.#liters, space), cost = Math.round(liters * price * 100), range = (l: number): number => l * (def.kmPerLiter ?? 0);
    const options = [2, 5, 10, 20].filter((l) => l < space - 0.2);
    return this.#frame("Gasolinera San Jacinto", subtitle, [
      h("div", { class: "load" }, this.#kit.picture(v.id, v.name), h("div", {}, h("strong", {}, v.name), h("div", { class: "bar wide" }, h("i", { style: `transform:scaleX(${(v.fuelL / v.tankL).toFixed(3)})` })), h("small", {}, `Tiene ${v.fuelL.toFixed(1)} de ${v.tankL} litros: alcanza para unos ${Math.round(range(v.fuelL))} km. Ir y volver al valle son ${economy.cityDistanceKm * 2} km.`))),
      space < 0.05 ? h("p", { class: "calm" }, "El tanque está lleno.") : h("div", { class: "serve" }, h("div", { class: "choice" }, ...options.map((l) => this.#button(`${l} litros`, `l-${l}`, () => { this.#liters = l; this.#kit.redraw(); }, { pressed: this.#liters === l })), this.#button("Lleno", "l-full", () => { this.#liters = v.tankL; this.#kit.redraw(); }, { pressed: liters >= space - 0.01 })), h("span", { class: "num" }, `${liters.toFixed(1)} L`)),
    ], [this.#button(space < 0.05 ? "Tanque lleno" : cost > s.moneyCents ? `Te faltan ${money(cost - s.moneyCents + 99)}` : `Cargar por ${money(cost)}`, "fill", () => { if (this.#kit.run(sim.dispatch("vehicle.refuel", { vehicleId: v.id, liters }))) host.farmSound("fuel"); }, { main: true, disabled: !open || space < 0.05 || cost > s.moneyCents })], s);
  }

  // ---------- Agencia y taller ----------

  #dealer(s: GameSnapshot): HTMLElement {
    const { host } = this.#kit, sim = host.sim(), open = s.travel.cityOpen, near = host.vehicleNear();
    const sale = city.forSale.map((id) => {
      const def = vehicles.find((d) => d.id === id);
      if (!def) return null;
      const owned = s.travel.vehicles.some((v) => v.id === id), short = def.price * 100 - s.moneyCents, stat = (k: string, value: string): HTMLElement[] => [h("dt", {}, k), h("dd", {}, value)];
      return h("div", { class: "row vehicle" }, this.#kit.picture(id, def.name), h("div", {}, h("strong", {}, def.name), h("small", {}, def.description), h("dl", { class: "facts small" }, ...stat("Carga", `${def.cargoKg} kg, ${Math.floor(def.cargoKg / SACK)} costales`), ...stat("Velocidad", `${def.speedKmh} km/h`), ...stat("Consumo", `${def.kmPerLiter ?? 0} km por litro`), ...stat("Tanque", `${def.tankL} litros`), ...stat("Servicio", `$${def.servicePerKm.toFixed(2)} por km`))),
        h("div", { class: "stack" }, h("span", { class: "num" }, `$${def.price.toLocaleString("es-MX")}`), this.#button(owned ? "Ya es tuya" : short > 0 ? `Te faltan ${money(short + 99)}` : "Comprarla", `buy-${id}`, () => { if (this.#kit.run(sim.dispatch("vehicle.buy", { vehicleId: id, at: host.delivery() }))) host.farmSound("horn"); }, { main: !owned, disabled: owned || short > 0 || !open })));
    });
    const mine = s.travel.vehicles.filter((v) => (vehicles.find((d) => d.id === v.id)?.lifeKm ?? 0) > 0), here = near && mine.some((v) => v.id === near.id) ? near : null, [word, mood] = conditionWord(here?.condition ?? 1);
    return this.#frame("Vehículos Robles y taller", `${open ? "" : "Está cerrado a esta hora. "}${this.#hours}`, [
      h("h3", { class: "section" }, "Taller"),
      here ? h("div", { class: "load" }, this.#kit.picture(here.id, here.name), h("div", {}, h("strong", { class: mood === "bad" ? "alarm" : "" }, `${here.name}: ${word.toLowerCase()}`), h("div", { class: `bar wide${mood === "bad" ? " full" : ""}` }, h("i", { style: `transform:scaleX(${here.condition.toFixed(3)})` })), h("small", {}, `${Math.round(here.km)} km recorridos. El servicio la deja como nueva: aceite, frenos, llantas y afinación.`)),
        this.#button(here.serviceCents < 100 ? "No le hace falta" : here.serviceCents > s.moneyCents ? `Te faltan ${money(here.serviceCents - s.moneyCents + 99)}` : `Darle servicio por ${money(here.serviceCents)}`, "service", () => { if (this.#kit.run(sim.dispatch("vehicle.service", { vehicleId: here.id }))) host.farmSound("wrench"); }, { main: true, disabled: !open || here.serviceCents < 100 || here.serviceCents > s.moneyCents }))
        : h("p", {}, mine.length > 0 ? "Estaciona aquí tu vehículo para darle servicio." : "Aquí das servicio a tu moto o camioneta cuando el motor empieza a fallar."),
      h("h3", { class: "section" }, "En venta"), ...sale], [], s);
  }

  // ---------- Carga ----------

  cargo(s: GameSnapshot): HTMLElement {
    const { host } = this.#kit, sim = host.sim(), v = s.travel.vehicles.find((k) => k.id === this.vehicleId) ?? s.travel.vehicles[0];
    if (!v) throw new Error("Sin vehículo");
    const shed = host.shedNear(v.id), { farm } = s, { hands } = farm, room = v.capacityKg - v.cargoKg + 1e-6, stored = Math.floor(farm.storeKg / SACK + 1e-6), run = (r: ReturnType<typeof sim.dispatch>, sound: "thud" | "bag" = "thud"): void => { if (this.#kit.run(r)) host.farmSound(sound); }, id = v.id;
    const row = (image: string, title: string, there: string, here: string, down: HTMLElement[], up: HTMLElement[]): HTMLElement => h("div", { class: "row move" }, this.#kit.picture(image, title), h("div", {}, h("strong", {}, title), h("small", {}, here)), h("div", { class: "choice" }, ...down), shed ? h("div", { class: "store" }, h("small", {}, there), h("div", { class: "choice" }, ...up)) : h("span"));
    const rows: HTMLElement[] = [], fits = Math.floor(room / SACK), full = Math.floor((farm.storeCapacityKg - farm.storeKg) / SACK + 1e-6);
    if (v.cargo.sacks > 0 || (shed && stored > 0)) rows.push(row("feed_sack", "Costales de alimento", `${stored} en la bodega`, v.cargo.sacks > 0 ? `Lleva ${v.cargo.sacks}` : "No lleva", [
      ...(shed && v.cargo.sacks > 0 ? [this.#button(full < v.cargo.sacks && full > 0 ? `Bajar ${full}` : "Bajar todos", "un-feed", () => { run(sim.dispatch("cargo.unload", { vehicleId: id, what: "feed", amount: v.cargo.sacks })); }, { main: true, disabled: full < 1 })] : []), ...(v.cargo.sacks > 0 && !hands ? [this.#button("Tomar uno", "take-feed", () => { run(sim.dispatch("cargo.take", { vehicleId: id, what: "feed" })); host.close(); })] : [])],
      stored > 0 ? [this.#button("Subir 1", "up-feed", () => { run(sim.dispatch("cargo.load", { vehicleId: id, what: "feed", amount: 1 })); }, { disabled: fits < 1 })] : []));
    // Cada especie se carga aparte: no todas van al mismo comprador
    const kgOf = (list: readonly { speciesId: string; kg: number }[], sp: string): number => list.reduce((sum, c) => sum + (c.speciesId === sp ? c.kg : 0), 0), cold = s.commerce.coldKg > 0 ? "en el cuarto frío" : "junto a la bodega";
    for (const sp of species) {
      const inShed = kgOf(farm.crates, sp.id), aboard = kgOf(v.cargo.crates, sp.id), move = (what: "cargo.load" | "cargo.unload", amount: number) => (): void => { run(sim.dispatch(what, { vehicleId: id, what: `crates:${sp.id}`, amount }), "bag"); };
      if (aboard <= 0 && (!shed || inShed <= 0)) continue;
      rows.push(row(sp.id, `${sp.name} en hielo`, `${inShed.toFixed(0)} kg ${cold}`, aboard > 0 ? `Lleva ${aboard.toFixed(1)} kg` : "No lleva", shed && aboard > 0 ? [this.#button("Bajar", `un-${sp.id}`, move("cargo.unload", 99999))] : [],
        inShed > 0 ? [...(Math.min(inShed, room) > 45 ? [this.#button("20 kg", `up20-${sp.id}`, move("cargo.load", 20))] : []), this.#button(inShed <= room ? "Subir todo" : `Subir ${Math.floor(room)} kg`, `up-${sp.id}`, move("cargo.load", 99999), { main: true, disabled: room < 1 })] : []));
    }
    for (const item of items) {
      if (item.kind !== "equipment" || item.weightKg <= city.handCarryKg) continue;
      const on = v.cargo.gear[item.id] ?? 0, off = farm.equipment[item.id] ?? 0;
      if (on > 0 || (shed && off > 0)) rows.push(row(item.id, item.name, `${off} en la bodega`, on > 0 ? `Lleva ${on}, de ${item.weightKg} kg` : "No lleva", shed && on > 0 ? [this.#button("Bajar", `un-${item.id}`, () => { run(sim.dispatch("cargo.unload", { vehicleId: id, what: item.id, amount: on })); }, { main: true })] : [], off > 0 ? [this.#button("Subir 1", `up-${item.id}`, () => { run(sim.dispatch("cargo.load", { vehicleId: id, what: item.id, amount: 1 })); }, { disabled: room < item.weightKg })] : []));
    }
    if (v.cargo.fry) { const { fry } = v.cargo; rows.push(row(fry.speciesId, `Bolsa con ${fry.count} ${plural(fry.speciesId, fry.count)}`, "", `Le quedan ${Math.floor(fry.hoursLeft)} horas de oxígeno`, hands ? [] : [this.#button("Tomarla en brazos", "take-fry", () => { run(sim.dispatch("cargo.take", { vehicleId: id, what: "fry" }), "bag"); host.close(); }, { main: true })], [])); }
    return h("section", { class: "panel paper clipboard", "aria-label": `Carga de la ${v.name.toLowerCase()}` },
      h("header", {}, h("div", { style: "flex:1" }, h("h2", {}, v.name), h("p", {}, `Lleva ${Math.round(v.cargoKg)} de ${v.capacityKg} kg`)), this.#kit.picture(v.id, v.name)),
      h("div", { class: "body" }, h("div", { class: `bar wide${v.cargoKg > v.capacityKg * 0.92 ? " full" : ""}`, role: "img", "aria-label": `Carga ${Math.round((100 * v.cargoKg) / v.capacityKg)} por ciento` }, h("i", { style: `transform:scaleX(${Math.min(1, v.cargoKg / v.capacityKg).toFixed(3)})` })), v.cargoKg > v.capacityKg * 0.6 ? h("p", { class: "soft" }, "Con esta carga arranca lento, frena más largo y gasta más.") : null,
        ...(rows.length > 0 ? rows : [h("p", { class: "empty" }, shed ? "Vacía. No hay nada en la bodega para subirle." : "Vacía. Estaciónala junto a la bodega para cargar cosecha, o frente a una tienda para subirle lo que compres.")]),
        !shed && v.cargoKg > 0 ? h("p", { class: "soft" }, "Para descargar, estaciónala junto a la bodega de la granja.") : null),
      h("footer", {}, h("span", { role: "status" }, this.#kit.message()), h("div", { style: "display:flex;gap:.7rem" }, this.#kit.close("Cerrar"), hands ? this.#button(hands.kind === "feed" ? "Subir el costal que traes" : "Subir la bolsa que traes", "stow", () => { run(sim.dispatch("cargo.stow", { vehicleId: id })); }, { main: true, disabled: (hands.kind === "feed" ? hands.kg : city.fryBagKg) > room }) : null)));
  }

  // ---------- Libreta ----------

  vehicles(s: GameSnapshot): HTMLElement[] {
    const { host } = this.#kit;
    return [...s.travel.vehicles.map((v) => {
      const def = vehicles.find((d) => d.id === v.id), motor = def?.kmPerLiter != null, [word, mood] = conditionWord(v.condition), away = v.outWith === null && (v.at !== null || s.travel.driving === v.id), place = v.outWith !== null ? `Anda en San Jacinto con ${v.outWith}` : s.travel.driving === v.id ? "La vas manejando" : v.at === null ? "En el patio de tu casa" : Math.abs(v.at.x - CITY.x) < CITY.halfX ? `Estacionada en ${city.name}` : v.at.x < 60 ? "En el valle" : "En la carretera", fee = Math.min(v.towCents, s.moneyCents);
      return h("div", { class: "row vehicle" }, this.#kit.picture(v.id, v.name), h("div", {}, h("strong", {}, v.name), h("small", {}, `${place}. ${v.cargoKg > 0.5 ? `Lleva ${Math.round(v.cargoKg)} de ${v.capacityKg} kg.` : `Vacía, le caben ${v.capacityKg} kg.`}`),
        motor ? h("dl", { class: "facts small" }, h("dt", {}, "Combustible"), h("dd", { class: v.fuelL < 1 ? "alarm" : "" }, `${v.fuelL.toFixed(1)} de ${v.tankL} L`), h("dt", {}, "Estado"), h("dd", { class: mood === "bad" ? "alarm" : "" }, `${word}, ${Math.round(v.condition * 100)}%`), h("dt", {}, "Recorrido"), h("dd", {}, `${Math.round(v.km)} km`)) : null),
        h("div", { class: "stack" }, away ? this.#button(`Traerla a casa, ${money(fee)}`, `tow-${v.id}`, () => { host.tow(v.id); }) : h("small", {}, "")));
    }), s.travel.vehicles.length < 1 + city.forSale.length ? h("p", { class: "soft" }, `En ${city.name}, Vehículos Robles vende ${city.forSale.filter((id) => !s.travel.vehicles.some((v) => v.id === id)).map((id) => { const d = vehicles.find((k) => k.id === id); return d ? `${d.name.toLowerCase()} por $${d.price.toLocaleString("es-MX")}` : ""; }).join(" y ")}.`) : h("p", { class: "soft" }, `El combustible y el taller están en la entrada de ${city.name}.`),
    h("p", { class: "soft" }, `Si uno se queda sin gasolina o lejos, la grúa lo trae a casa en ${city.tow.minutes} minutos.`)];
  }

  map(s: GameSnapshot): HTMLElement[] {
    const me = this.#kit.host.playerAt(), plan = this.#plan ?? inCity(me.x, me.z), svg = document.createElementNS(SVG, "svg"), add: Draw = (tag, attrs, text) => { const el = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); if (text !== undefined) el.textContent = text; svg.append(el); };
    svg.setAttribute("viewBox", plan ? "602 -81 148 74" : "-60 -140 830 225"); svg.setAttribute("class", plan ? "map plan" : "map"); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", plan ? `Plano de ${city.name}` : `Mapa del valle a ${city.name}`);
    if (plan) this.#drawPlan(add); else this.#drawValley(add, s);
    const k = plan ? 0.42 : 1;
    for (const v of s.travel.vehicles) if (s.travel.driving !== v.id && v.at) add("rect", { x: -4, y: -4, width: 8, height: 8, class: "parked", transform: `translate(${v.at.x.toFixed(1)} ${v.at.z.toFixed(1)}) scale(${k}) rotate(45)` });
    add("path", { d: "M0 -9L6.5 7L0 3.4L-6.5 7Z", class: "me", transform: `translate(${me.x.toFixed(1)} ${me.z.toFixed(1)}) scale(${k}) rotate(${(180 - (me.yaw * 180) / Math.PI).toFixed(0)})` });
    const frame = h("div", { class: "map-frame" });
    frame.append(svg);
    return [h("div", { class: "choice view" }, ...([[false, "El valle"], [true, city.name]] as const).map(([on, label]) => this.#button(label, `map-${on ? "city" : "valley"}`, () => { this.#plan = on; this.#kit.redraw(); }, { pressed: plan === on }))), frame,
      ...(plan ? [h("ol", { class: "legend" }, ...STOPS.map(([, , text]) => h("li", {}, text)))] : []), h("p", { class: "soft" }, `La flecha eres tú y los rombos son tus vehículos. ${plan ? "" : `De la casa a ${city.name} hay ${economy.cityDistanceKm} km. `}El autobús pasa por los dos lados, de ${city.bus.hours[0]}:00 a ${city.bus.hours[1]}:00, y cuesta $${city.bus.price}.`)];
  }

  /** Cerros, lago, río, camino y calles: del mismo trazo que usa el terreno. */
  #drawValley(add: Draw, s: GameSnapshot): void {
    for (let i = 0; i < 34; i++) { const x = 70 + ((i * 197) % 520), z = i % 2 ? -128 + ((i * 37) % 34) : 44 + ((i * 53) % 34); if (ROAD.some((p) => Math.hypot(p.x - x, p.z - z) < 20) || Math.hypot(x - 548, z + 97) < 46 || Math.hypot(x - 310, z - 62) < 40) continue; add("path", { d: `M${x - 9} ${z + 6}L${x} ${z - 7}L${x + 9} ${z + 6}`, class: "hill" }); }
    add("path", { d: Array.from({ length: 24 }, (_, i) => { const z = -140 + i * 10; return `${i ? "L" : "M"}${riverX(z).toFixed(1)} ${z}`; }).join(""), class: "river", "stroke-width": RIVER.width * 1.3 });
    add("ellipse", { cx: LAKE.x, cy: LAKE.z, rx: LAKE.rx, ry: LAKE.rz, class: "lake" });
    const line = ROAD.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.z.toFixed(1)}`).join("");
    add("path", { d: line, class: "road-edge" }); add("path", { d: `M8 1L20 1L${ROAD[0]?.x ?? 40} ${ROAD[0]?.z ?? 0}`, class: "road" }); add("path", { d: line, class: "road" });
    for (const st of STREETS) add("rect", { x: st.x0, y: st.z0, width: st.x1 - st.x0, height: st.z1 - st.z0, class: "street" });
    add("rect", { ...PLAZA, class: "plaza" });
    for (const site of SITES) if (s.farm.ponds.some((p) => p.siteId === site.id && p.phase !== "wild")) add("ellipse", { cx: site.x, cy: site.z, rx: site.rx, ry: site.rz, class: "lake" });
    add("text", { x: -30, y: 34 }, "El Valle"); add("text", { x: 280, y: 66, class: "minor" }, "Mirador"); add("text", { x: 512, y: -92, class: "minor" }, "Río Hondo"); add("text", { x: 634, y: -88 }, city.name);
  }

  #drawPlan(add: Draw): void {
    for (const st of STREETS) add("rect", { x: st.x0, y: st.z0, width: st.x1 - st.x0, height: st.z1 - st.z0, class: "street" });
    // Las calles se cruzan: se borra la orilla de una sobre la otra
    for (const st of STREETS) add("rect", { x: st.x0 + 0.2, y: st.z0 + 0.2, width: st.x1 - st.x0 - 0.4, height: st.z1 - st.z0 - 0.4, class: "street clean" });
    add("rect", { ...PLAZA, class: "plaza" });
    add("text", { x: 680, y: -53, class: "minor" }, "Plaza"); add("text", { x: 613, y: -28.8, class: "minor" }, "Al valle");
    STOPS.forEach(([x, z], i) => { add("circle", { cx: x, cy: z, r: 2.7, class: "stop" }); add("text", { x, y: z + 1.2, class: "stop-label" }, String(i + 1)); });
  }
}
