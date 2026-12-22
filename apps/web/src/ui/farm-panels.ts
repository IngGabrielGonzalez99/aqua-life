import { economy, farm as farmDef, items, species } from "@aqua/content";
import type { FarmProfile, SpeciesDef } from "@aqua/content";
import { farmableSpecies } from "@aqua/sim";
import type { CommandError, GameSnapshot, LotView, PondView } from "@aqua/sim";
import { h, money, weight } from "./dom.ts";
import type { PanelHost } from "./panels.ts";

export type ReadyPond = Extract<PondView, { phase: "ready" }>;
type Mood = "good" | "fair" | "bad";
type Reading = readonly [word: string, mood: Mood, advice?: string];

/** Lo que las hojas de la granja usan del panel que las contiene. */
export interface PanelKit {
  readonly host: PanelHost;
  run(result: { ok: boolean; error?: CommandError }): boolean;
  redraw(): void;
  picture(id: string, name: string): HTMLImageElement;
  close(text: string): HTMLButtonElement;
  itemRow(id: string, s: GameSnapshot): HTMLElement;
  message(): string;
}

const speciesOf = (id: string): SpeciesDef | undefined => species.find((s) => s.id === id);
const nameOf = (id: string): string => speciesOf(id)?.name ?? id;
const STAGES = { fry: "Alevines", juvenile: "Juveniles", growout: "En engorda", market: "Talla comercial" } as const;
const PLURAL: Readonly<Record<string, string>> = { tilapia: "tilapias", catfish: "bagres", carp: "carpas" };
export const plural = (id: string, count: number): string => (count === 1 ? nameOf(id).toLowerCase() : PLURAL[id] ?? nameOf(id).toLowerCase());
export const grams = (g: number): string => (g < 1000 ? `${g < 100 ? g.toFixed(0) : Math.round(g / 5) * 5} g` : `${(g / 1000).toFixed(2)} kg`);
const kilos = (kg: number): string => (kg > 0 && kg < 1 ? `${Math.max(10, Math.round(kg * 100) * 10)} g` : `${kg.toFixed(1)} kg`);
const days = (n: number): string => (!Number.isFinite(n) || n > 99 ? "no crecen así" : n < 0.05 ? "listos" : n < 1 ? "menos de un día" : `unos ${Math.round(n)} días`);

const FEED_HOURS = [5, 7, 9, 11, 13, 15, 17, 19] as const, RATIONS = [0.5, 0.75, 1, 1.25] as const;

export const oxygenReading = (o2: number, p: FarmProfile | undefined): Reading => {
  const comfort = p?.o2.comfort ?? 4;
  return o2 >= comfort ? ["Suficiente", "good"] : o2 > comfort * 0.75 ? ["Justo", "fair", "Baja más antes del amanecer. Un aireador lo sube."] : ["Muy bajo", "bad", "Boquean arriba. Cambia agua, cosecha una parte o pon un aireador."];
};
export const dirtReading = (v: number): Reading => (v < 0.15 ? ["Clara", "good"] : v < 0.3 ? ["Algo verde", "good"] : v < 0.5 ? ["Turbia", "fair", "Conviene recambiar agua y no servir de más."] : ["Sucia", "bad", "Frena el crecimiento y enferma. Recambia agua cuanto antes."]);
const temperatureReading = (t: number, p: FarmProfile | undefined): Reading => {
  if (!p) return [t < 20 ? "Fría" : t < 27 ? "Templada" : "Tibia", "good"];
  const [low, high] = p.tempC.optimal;
  return t < low - 4 ? ["Demasiado fría", "bad", "Comen y crecen muy poco."] : t < low ? ["Algo fría", "fair", "Crecen más despacio."] : t > high + 3 ? ["Demasiado caliente", "bad", "Un recambio la refresca."] : t > high ? ["Algo caliente", "fair"] : ["A su gusto", "good"];
};
/** Con comida suficiente a la vista ya no hace falta servirles. */
export const isEating = (l: LotView, floating: number): boolean => floating > l.dailyKg * 0.2 && l.hunger > 0.2;
const hungerReading = (l: LotView, floating: number): Reading => (isEating(l, floating) ? ["Comiendo", "good"] : floating > l.dailyKg * 0.06 && l.hunger < 0.2 ? ["Dejan alimento", "fair", "Lo que sobra se pudre en el agua."] : l.hunger < 0.35 ? ["Satisfechos", "good"] : l.hunger < 0.8 ? ["Con apetito", "good"] : ["Hambrientos", "bad", "Si no comen, adelgazan y mueren."]);
const healthReading = (l: LotView): Reading => (l.sick > 0 ? [`Enfermos, ${Math.max(1, Math.round(l.sick * 100))} de cada 100`, l.sick > 0.25 ? "bad" : "fair", l.treated ? "El tratamiento ya está haciendo efecto." : "Trátalos o cosecha antes de que se contagien."] : l.stress > 0.45 ? ["Muy estresados", "bad", "Así se enferman pronto."] : l.stress > 0.22 ? ["Inquietos", "fair"] : ["Sanos y tranquilos", "good"]);
const densityReading = (l: LotView): Reading => (l.crowding <= 0.95 ? ["Con espacio", "good"] : l.crowding <= 1.1 ? ["Al límite", "fair"] : ["Apretados", "bad", "Gastan el oxígeno y ensucian más. Cosecha una parte."]);

/** Hojas de la granja: estanque, compras, acopiador y resumen de la libreta. */
export class FarmPanels {
  siteId = "";
  #ration: number | null = null;
  #harvest = 1;
  #share = 1;
  #tool: "none" | "harvest" | "feeder" = "none";
  readonly #fry = new Map<string, number>();
  readonly #kit: PanelKit;

  constructor(kit: PanelKit) { this.#kit = kit; }

  /** Una hoja recién desplegada debe quedar a la vista. */
  #unfolded = false;
  takeUnfolded(): boolean { const value = this.#unfolded; this.#unfolded = false; return value; }
  #unfold(tool: "harvest" | "feeder"): void { this.#tool = this.#tool === tool ? "none" : tool; this.#unfolded = this.#tool !== "none"; this.#kit.redraw(); }

  open(siteId: string): void { this.siteId = siteId; this.#ration = null; this.#harvest = 1; this.#tool = "none"; }
  reset(): void { this.#share = 1; this.#fry.clear(); }

  #button(label: string, focus: string, act: () => void, options: { main?: boolean; disabled?: boolean; pressed?: boolean } = {}): HTMLButtonElement {
    return h("button", { class: options.main ? "main" : "", "data-focus": focus, disabled: options.disabled ?? false, "aria-pressed": options.pressed === undefined ? undefined : String(options.pressed), onclick: () => { this.#kit.host.sound("tap"); act(); } }, label);
  }
  #reading(label: string, [word, mood, advice]: Reading, exact?: string | false): HTMLElement {
    return h("div", { class: `reading ${mood}` }, h("dt", {}, label), h("dd", {}, h("strong", {}, word), exact ? h("span", { class: "num" }, exact) : null, advice ? h("small", {}, advice) : null));
  }

  pond(s: GameSnapshot): HTMLElement {
    const view = s.farm.ponds.find((p) => p.siteId === this.siteId);
    if (!view) throw new Error(`Terreno desconocido: ${this.siteId}`);
    const lot = view.phase === "ready" ? view.lot : null;
    const subtitle = view.phase === "wild" ? `${view.areaM2} m² de terreno` : view.phase === "building" ? "En obra" : lot ? `${nameOf(lot.speciesId)}, ${STAGES[lot.stage].toLowerCase()}, día ${Math.floor(lot.ageDays) + 1}` : "Con agua y sin peces";
    return h("section", { class: "panel paper clipboard", "aria-label": view.name },
      h("header", {}, h("div", { style: "flex:1" }, h("h2", {}, view.name), h("p", {}, subtitle)), lot ? this.#kit.picture(lot.speciesId, nameOf(lot.speciesId)) : null),
      h("div", { class: "body" }, ...(view.phase === "wild" ? this.#wild(view) : view.phase === "building" ? this.#building(view) : this.#ready(s, view))),
      h("footer", {}, h("span", { role: "status" }, this.#kit.message() || this.#money(s)), h("div", { style: "display:flex;gap:.7rem" }, this.#kit.close("Volver a la granja"), this.#footer(s, view))));
  }
  #money(s: GameSnapshot): string { return `Traes ${money(s.moneyCents)}. En la bodega hay ${Math.round(s.farm.storeKg)} kg de alimento.`; }

  #footer(s: GameSnapshot, view: PondView): HTMLElement | null {
    const sim = this.#kit.host.sim(), { hands } = s.farm;
    if (view.phase === "wild") {
      const short = view.price * 100 - s.moneyCents;
      return this.#button(short > 0 ? `Te faltan ${money(short + 99)}` : `${view.siteId === "site_old" ? "Restaurar" : "Excavar"} por ${money(view.price * 100)}`, "build", () => { if (this.#kit.run(sim.dispatch("farm.build", { siteId: view.siteId }))) this.#kit.host.farmSound("dig"); }, { main: true, disabled: short > 0 });
    }
    if (view.phase === "ready" && !view.lot && hands?.kind === "fry") return this.#button(`Soltar ${hands.count} ${plural(hands.speciesId, hands.count)}`, "stock", () => { this.#kit.host.stock(view.siteId); }, { main: true });
    return null;
  }

  #capacity(view: PondView): HTMLElement {
    return h("dl", { class: "facts" }, ...farmableSpecies.flatMap((sp) => [h("dt", {}, sp.name), h("dd", { class: "num" }, `hasta ${Math.floor(view.areaM2 * sp.farm.maxPerM2)} peces`)]));
  }
  #wild(view: Extract<PondView, { phase: "wild" }>): HTMLElement[] {
    return [h("p", { class: "lead" }, view.siteId === "site_old" ? "El estanque de tu abuelo. Quedó un hoyo de lodo y juncos, pero la forma ya está hecha: es el más barato para empezar." : "Terreno parejo, bueno para excavar. Cabe un estanque nuevo con su tarima y su toma de agua."),
      h("p", {}, `La obra tarda ${view.buildHours} horas y el agua entra sola al final. Después, cada estanque cuesta unos pesos diarios de mantenimiento.`), h("h3", { class: "section" }, "Lo que cabe con holgura"), this.#capacity(view)];
  }
  #building(view: Extract<PondView, { phase: "building" }>): HTMLElement[] {
    return [h("p", { class: "lead" }, view.progress < 0.7 ? "Están sacando la tierra." : "El agua ya está entrando."), h("div", { class: "bar wide" }, h("i", { style: `transform:scaleX(${view.progress.toFixed(3)})` })), h("p", {}, `Faltan ${Math.max(1, Math.ceil(view.hoursLeft))} horas. Mientras, consigue alimento y alevines con doña Meche.`)];
  }

  #ready(s: GameSnapshot, view: ReadyPond): HTMLElement[] {
    const { lot, water } = view, profile = lot ? speciesOf(lot.speciesId)?.farm : undefined, kit = (s.farm.equipment["test_kit"] ?? 0) > 0, { hands } = s.farm;
    const waterCard = h("div", {}, h("h3", { class: "section" }, "Agua"), h("dl", { class: "readings" },
      this.#reading("Limpieza", dirtReading(water.pollution), kit && `${Math.round(water.pollution * 100)} de 100`), this.#reading("Oxígeno", oxygenReading(water.o2, profile), kit && `${water.o2.toFixed(1)} mg/L`), this.#reading("Temperatura", temperatureReading(water.tempC, profile), kit && `${water.tempC.toFixed(1)} °C`)));
    if (!lot) {
      const text = hands?.kind === "fry" ? `Traes ${hands.count} ${plural(hands.speciesId, hands.count)} en la bolsa.` : "Ya se puede sembrar. Los alevines se compran en el puesto de doña Meche y viajan en una bolsa con oxígeno.";
      const over = hands?.kind === "fry" ? hands.count / Math.max(1, view.areaM2 * (speciesOf(hands.speciesId)?.farm?.maxPerM2 ?? 1)) : 0;
      return [h("div", { class: "columns" }, waterCard, h("div", {}, h("h3", { class: "section" }, "Siembra"), h("p", {}, text), over > 1 ? h("p", { class: "alarm" }, over > 2 ? "No caben tantos aquí." : "Son más de los que viven con holgura: vas a necesitar aireador.") : null, h("h3", { class: "section" }, "Lo que cabe con holgura"), this.#capacity(view))), this.#upkeep(view)];
    }
    const lotCard = h("div", {}, h("h3", { class: "section" }, "Peces"), h("dl", { class: "readings" },
      this.#reading("Hambre", hungerReading(lot, view.feedKg)), this.#reading("Salud", healthReading(lot)), this.#reading("Espacio", densityReading(lot)))) ;
    const growth = Math.min(1, lot.avgG / (profile?.harvestG ?? 1));
    return [
      h("div", { class: "growth" }, h("div", { class: "total" }, h("small", {}, "Peso promedio"), grams(lot.avgG)), h("div", { class: "total" }, h("small", {}, "Peces"), `${lot.count}`), h("div", { class: "total" }, h("small", {}, "Para la talla comercial"), h("span", {}, days(lot.daysLeft))),
        h("div", { class: "stages", role: "img", "aria-label": `Etapa: ${STAGES[lot.stage]}` }, h("div", { class: "bar" }, h("i", { style: `transform:scaleX(${Math.cbrt(growth).toFixed(3)})` })), ...(["fry", "juvenile", "growout", "market"] as const).map((st) => h("span", { class: st === lot.stage ? "on" : "" }, STAGES[st])))),
      h("div", { class: "columns" }, waterCard, lotCard), this.#feeding(s, view, lot), this.#upkeep(view), ...(this.#tool === "harvest" ? [this.#harvesting(view, lot, profile)] : []), ...(this.#tool === "feeder" ? [this.#schedule(s, view)] : []),
    ];
  }

  #feeding(s: GameSnapshot, view: ReadyPond, lot: LotView): HTMLElement {
    const top = Math.max(0.02, lot.dailyKg * 2), store = s.farm.storeKg, suggested = Math.min(lot.roomKg, lot.dailyKg), kg = Math.min(this.#ration ?? suggested, store, top), step = top / 40;
    const out = h("output", { class: "num" }, kilos(kg)), note = h("small", {}), say = (v: number): void => { note.textContent = store <= 0 ? "No queda alimento en la bodega. Lo venden en el puesto." : v > lot.roomKg * 1.12 + 0.02 ? "Es más de lo que van a comer: lo que sobre ensucia el agua." : v <= 0.005 || lot.roomKg < lot.dailyKg * 0.3 ? "Ya tienen lo suficiente por ahora." : v < lot.roomKg * 0.6 ? "Se quedarán con hambre." : `Lo recomendado para un día es ${kilos(lot.dailyKg)}.`; };
    const button = this.#button("Darles de comer", "feed", () => { this.#kit.host.feed(view.siteId, Number(slider.value)); }, { main: true, disabled: kg <= 0.005 });
    const slider = h("input", { type: "range", min: 0, max: top, step, "data-focus": "ration", "aria-label": "Kilos de alimento", oninput: () => { const v = Math.min(Number(slider.value), store); if (v < Number(slider.value)) slider.value = String(v); this.#ration = v; out.textContent = kilos(v); button.disabled = v <= 0.005; say(v); } });
    slider.value = String(kg);
    say(kg);
    return h("div", { class: "feeding" }, h("h3", { class: "section" }, "Alimento"), h("div", { class: "serve" }, slider, out, button), note);
  }

  #upkeep(view: ReadyPond): HTMLElement {
    const sim = this.#kit.host.sim(), s = sim.snapshot(), { siteId, lot } = view, run = (r: { ok: boolean; error?: CommandError }): boolean => this.#kit.run(r), cannotPay = (cents: number): boolean => s.moneyCents < cents;
    const buttons: (HTMLElement | null)[] = [
      view.dead > 0 ? this.#button(`Sacar ${view.dead === 1 ? "el pez muerto" : `${view.dead} peces muertos`}`, "dead", () => { if (run(sim.dispatch("farm.removeDead", { siteId }))) this.#kit.host.farmSound("bag"); }) : null,
      this.#button(view.exchangeInHours > 0 ? `Recambio de agua en ${Math.ceil(view.exchangeInHours)} h` : `Recambiar agua, ${money(view.exchangeCents)}`, "exchange", () => { if (run(sim.dispatch("farm.exchangeWater", { siteId }))) this.#kit.host.poured(siteId); }, { disabled: view.exchangeInHours > 0 || cannotPay(view.exchangeCents) }),
      lot && lot.sick > 0 ? this.#button(lot.treated ? "Tratamiento en curso" : `Tratar la enfermedad, ${money(view.treatmentCents)}`, "treat", () => { run(sim.dispatch("farm.treat", { siteId })); }, { disabled: lot.treated || cannotPay(view.treatmentCents) }) : null,
      ...(["aerator", "feeder"] as const).map((id) => (s.farm.equipment[id] ?? 0) > 0 && !(id === "aerator" ? view.aerator : view.feeder) ? this.#button(`Instalar ${(items.find((i) => i.id === id)?.name ?? id).toLowerCase()}`, `install-${id}`, () => { if (run(sim.dispatch("farm.install", { siteId, itemId: id }))) { this.#kit.host.farmSound("thud"); if (id === "feeder") this.#unfold("feeder"); } }) : null),
      view.feeder ? this.#button("Comedero", "feeder", () => { this.#unfold("feeder"); }, { pressed: this.#tool === "feeder" }) : null,
      lot ? this.#button("Cosechar", "harvest", () => { this.#unfold("harvest"); }, { pressed: this.#tool === "harvest" }) : null,
    ];
    return h("div", { class: "actions" }, ...buttons);
  }

  #harvesting(view: ReadyPond, lot: LotView, profile: FarmProfile | undefined): HTMLElement {
    const count = this.#harvest >= 1 ? lot.count : Math.max(1, Math.round(lot.count * this.#harvest)), kg = (count * lot.avgG) / 1000;
    const advice = lot.stage === "market" ? "Ya dan la talla: te pagan el kilo completo." : `Todavía no llegan a ${grams(profile?.harvestG ?? 0)}. Don Chuy los compra, pero paga menos por kilo.`;
    return h("div", { class: "drawer" }, h("h3", { class: "section" }, "Cosechar"), h("div", { class: "serve" }, h("div", { class: "choice" }, ...([[0.25, "Un cuarto"], [0.5, "La mitad"], [1, "Todo"]] as const).map(([v, label]) => this.#button(label, `share-${v}`, () => { this.#harvest = v; this.#kit.redraw(); }, { pressed: this.#harvest === v }))),
      h("span", { class: "num" }, `${count} peces, ${kilos(kg)}`), this.#button("Sacar con la red", "net", () => { this.#kit.host.harvest(view.siteId, this.#harvest); }, { main: true })), h("small", {}, `${advice} Se guardan en hielo junto a la bodega y aguantan día y medio.`));
  }

  #schedule(s: GameSnapshot, view: ReadyPond): HTMLElement {
    const { feeder } = view, sim = this.#kit.host.sim();
    if (!feeder) return h("div");
    const set = (hours: readonly number[], ration: number): void => { this.#kit.run(sim.dispatch("farm.setFeeder", { siteId: view.siteId, hours, ration })); };
    return h("div", { class: "drawer" }, h("h3", { class: "section" }, "Comedero automático"),
      h("p", {}, "Horas a las que reparte"), h("div", { class: "choice" }, ...FEED_HOURS.map((hour) => this.#button(`${hour}:00`, `hour-${hour}`, () => { set(feeder.hours.includes(hour) ? feeder.hours.filter((x) => x !== hour) : [...feeder.hours, hour], feeder.ration); }, { pressed: feeder.hours.includes(hour) }))),
      h("p", {}, "Cantidad al día respecto a lo recomendado"), h("div", { class: "choice" }, ...RATIONS.map((r) => this.#button(`${r * 100}%`, `ration-${r}`, () => { set(feeder.hours, r); }, { pressed: feeder.ration === r }))),
      h("div", { class: "serve" }, h("span", {}, `La tolva tiene ${feeder.kg.toFixed(1)} de ${farmDef.feederKg} kg`, view.lot && feeder.hours.length > 0 && view.lot.dailyKg > 0 ? `, alcanza para ${days(feeder.kg / (view.lot.dailyKg * feeder.ration)).replace("listos", "nada")}.` : "."),
        this.#button("Llenar la tolva", "fill", () => { if (this.#kit.run(sim.dispatch("farm.fillFeeder", { siteId: view.siteId }))) this.#kit.host.farmSound("bag"); }, { main: true, disabled: s.farm.storeKg <= 0 || feeder.kg >= farmDef.feederKg - 0.05 })));
  }

  // ---------- Puesto ----------

  shop(s: GameSnapshot): HTMLElement[] {
    const sim = this.#kit.host.sim(), { feed } = farmDef, { farm } = s, sack = feed.villageSackPrice * 100, delivered = sack + feed.deliveryFee * 100, busy = farm.hands !== null, full = farm.storeKg + economy.feed.sackKg > farm.storeCapacityKg;
    const buy = (deliver: boolean, credit: boolean) => (): void => { if (this.#kit.run(sim.dispatch("shop.buyFeed", { deliver, credit })) && (deliver || credit)) this.#kit.host.farmSound("thud"); };
    const creditLeft = Math.floor((feed.creditSacks * delivered - farm.creditCents) / delivered + 1e-6);
    const target = farm.ponds.find((p) => p.phase === "ready" && !p.lot) ?? farm.ponds.find((p) => p.phase === "building") ?? farm.ponds[0];
    const fry = farmableSpecies.map((sp) => {
      const room = Math.floor((target?.areaM2 ?? 40) * sp.farm.maxPerM2), count = this.#fry.get(sp.id) ?? Math.floor((room * 0.85) / 10) * 10, cost = Math.round(count * sp.farm.fryPrice * 100), short = cost - s.moneyCents;
      const change = (by: number) => (): void => { this.#fry.set(sp.id, Math.max(10, Math.min(room * 2, count + by))); this.#kit.redraw(); };
      return h("div", { class: "row fry" }, this.#kit.picture(sp.id, sp.name), h("div", {}, h("strong", {}, sp.name), h("small", {}, `${grams(sp.farm.harvestG)} en unos ${sp.farm.growthDays} a ${Math.ceil(sp.farm.growthDays * 1.4)} días. Agua de ${sp.farm.tempC.optimal[0]} a ${sp.farm.tempC.optimal[1]} °C.`)),
        h("div", { class: "stepper" }, this.#button("−", `less-${sp.id}`, change(-10), { disabled: count <= 10 }), h("span", { class: "num", "aria-live": "polite" }, `${count}`), this.#button("+", `more-${sp.id}`, change(10), { disabled: count >= room * 2 })),
        this.#button(short > 0 ? `Te faltan ${money(short + 99)}` : `Llevar por ${money(cost)}`, `fry-${sp.id}`, () => { if (this.#kit.run(sim.dispatch("shop.buyFry", { speciesId: sp.id, count }))) this.#kit.host.close(); }, { main: true, disabled: busy || short > 0 || !s.standOpen }));
    });
    return [h("div", { class: "body" },
      busy ? h("p", { class: "alarm" }, farm.hands?.kind === "feed" ? "Traes un costal en los brazos. Déjalo en la bodega antes de cargar otra cosa." : "Traes alevines en los brazos. Suéltalos en un estanque antes de cargar otra cosa.") : null,
      h("h3", { class: "section" }, "Alimento"),
      h("div", { class: "row feed" }, this.#kit.picture("feed_sack", "Costal de alimento"), h("div", {}, h("strong", {}, `Costal de ${economy.feed.sackKg} kg`), h("small", {}, `En la bodega hay ${Math.round(farm.storeKg)} de ${farm.storeCapacityKg} kg. ${farm.creditCents > 0 ? `Debes ${money(farm.creditCents)} a la cooperativa.` : "La cooperativa fía y se cobra de la cosecha."}`)),
        h("div", { class: "stack" }, this.#button(`Cargarlo por ${money(sack)}`, "sack-carry", () => { if (this.#kit.run(sim.dispatch("shop.buyFeed", { deliver: false, credit: false }))) { this.#kit.host.farmSound("thud"); this.#kit.host.close(); } }, { main: true, disabled: busy || s.moneyCents < sack || !s.standOpen }),
          this.#button(`Que lo lleven por ${money(delivered)}`, "sack-deliver", buy(true, false), { disabled: full || s.moneyCents < delivered || !s.standOpen }), this.#button(creditLeft > 0 ? `Fiado, ${money(delivered)}` : "Ya no te fían más", "sack-credit", buy(true, true), { disabled: full || creditLeft <= 0 || !s.standOpen }))),
      h("h3", { class: "section" }, "Alevines"), h("p", { class: "soft" }, `Cantidad sugerida para el ${target?.name.toLowerCase() ?? "estanque"}. En la bolsa aguantan ${farmDef.fryBag.safeHours} horas.`), ...fry,
      h("h3", { class: "section" }, "Equipo de estanque"), ...items.filter((i) => i.kind === "equipment").map((i) => this.#kit.itemRow(i.id, s)))];
  }

  // ---------- Acopiador ----------

  buyer(s: GameSnapshot): HTMLElement {
    const sim = this.#kit.host.sim(), { crates, creditCents } = s.farm, total = sim.quoteCrates(this.#share), kg = crates.reduce((sum, c) => sum + c.kg, 0) * this.#share;
    const rows = crates.map((c) => { const target = speciesOf(c.speciesId)?.farm?.harvestG ?? 1; return h("div", { class: "row crate" }, this.#kit.picture(c.speciesId, nameOf(c.speciesId)), h("div", {}, h("strong", {}, nameOf(c.speciesId)), h("small", {}, [c.avgG >= target * 0.97 ? "Buena talla" : "Chicos", c.freshness > 0.7 ? "bien fríos" : c.freshness > 0.35 ? "pierden frescura" : "ya casi no sirven", ...(c.sick ? ["vienen enfermos"] : [])].join(", "))), h("span", { class: "num" }, grams(c.avgG)), h("span", { class: "num" }, weight(c.kg))); });
    return h("section", { class: "panel paper", "aria-label": "Don Chuy, acopiador" },
      h("header", {}, h("div", { style: "flex:1" }, h("h2", {}, "Don Chuy, acopiador"), h("p", {}, `Compra cosecha en la granja de ${farmDef.buyer.hours[0]}:00 a ${farmDef.buyer.hours[1]}:00`))),
      h("div", { class: "body" }, ...(crates.length === 0 ? [h("p", { class: "empty" }, "«Cuando saques tu primera cosecha, aquí mismo te la peso y te la pago.»")] : [h("div", { class: "rows" }, ...rows), h("div", { class: "choice", style: "margin-top:1rem" }, ...([[0.25, "Un cuarto"], [0.5, "La mitad"], [1, "Todo"]] as const).map(([v, label]) => this.#button(label, `sell-${v}`, () => { this.#share = v; this.#kit.redraw(); }, { pressed: this.#share === v }))),
        h("p", { class: "soft" }, "Vender mucho de golpe baja el precio de esa especie. Puedes guardar una parte en hielo para mañana."), creditCents > 0 ? h("p", { class: "alarm" }, `De aquí se descuentan ${money(Math.min(creditCents, total))} que debes a la cooperativa.`) : null])),
      h("footer", {}, crates.length === 0 ? h("span", {}, this.#kit.message()) : h("div", { class: "total" }, h("small", {}, this.#kit.message() || kilos(kg)), money(total)), h("div", { style: "display:flex;gap:.7rem" }, this.#kit.close("Volver a la granja"),
        crates.length > 0 && this.#button(s.buyerHere ? "Vender" : "Ya se fue", "sell-crates", () => { this.#kit.run(sim.dispatch("farm.sellCrates", { share: this.#share })); }, { main: true, disabled: !s.buyerHere }))));
  }

  // ---------- Libreta ----------

  notebook(s: GameSnapshot): HTMLElement[] {
    const { farm } = s, built = farm.ponds.filter((p) => p.phase !== "wild");
    const line = (p: PondView): HTMLElement => {
      if (p.phase !== "ready") return h("div", { class: "row pondline" }, h("div", {}, h("strong", {}, p.name), h("small", {}, p.phase === "building" ? `En obra, faltan ${Math.ceil(p.hoursLeft)} horas` : "")), h("span"));
      const { lot } = p, profile = lot ? speciesOf(lot.speciesId)?.farm : undefined, alarms = [dirtReading(p.water.pollution), oxygenReading(p.water.o2, profile), ...(lot ? [hungerReading(lot, p.feedKg), healthReading(lot)] : [])].filter(([, mood]) => mood !== "good").map(([word]) => word.toLowerCase());
      return h("div", { class: "row pondline" }, h("div", {}, h("strong", {}, p.name), h("small", {}, lot ? `${lot.count} ${plural(lot.speciesId, lot.count)} de ${grams(lot.avgG)}. ${lot.stage === "market" ? "Listas para cosechar" : `Talla comercial en ${days(lot.daysLeft)}`}. Van gastados ${money(lot.costCents)}.` : "Con agua y sin peces.")), h("span", { class: alarms.length ? "alarm" : "calm" }, alarms.length ? `Atención: ${alarms.join(", ")}` : "Todo en orden"));
    };
    const water = (sp: SpeciesDef, f: FarmProfile): readonly (readonly [string, string])[] => [["Talla comercial", grams(f.harvestG)], ["Tamaño máximo", grams(f.maxG)], ["Crecimiento", `${f.growthDays} días en agua ideal`], ["Alimento por kilo ganado", `${f.fcr} kg`], ["Temperatura", `${f.tempC.optimal[0]} a ${f.tempC.optimal[1]} °C`], ["Oxígeno", `más de ${f.o2.comfort} mg/L`], ["Resistencia a enfermedades", f.diseaseResistance > 0.85 ? "Alta" : f.diseaseResistance > 0.7 ? "Buena" : "Baja"], ["Crías al cosechar", f.reproduction > 0.7 ? "Muchas" : f.reproduction > 0.4 ? "Algunas" : "Pocas"], ["Precio de mayoreo", `$${sp.price.wholesale} el kilo`], ["Alevín", `$${f.fryPrice.toFixed(2)}`]];
    return [h("h3", { class: "section" }, "Tus estanques"), ...(built.length === 0 ? [h("p", {}, "Todavía ninguno. El estanque viejo está detrás de la casa, hacia el este, y se puede restaurar.")] : built.map(line)),
      h("p", { class: "soft" }, `Bodega: ${Math.round(farm.storeKg)} de ${farm.storeCapacityKg} kg de alimento.${farm.creditCents > 0 ? ` Debes ${money(farm.creditCents)} a la cooperativa.` : ""}`),
      h("h3", { class: "section" }, "Especies de cría"), h("div", { class: "species" }, ...farmableSpecies.map((sp) => h("div", { class: "sheet" }, this.#kit.picture(sp.id, sp.name), h("strong", {}, sp.name), h("dl", { class: "facts small" }, ...water(sp, sp.farm).flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])))))];
  }
}
