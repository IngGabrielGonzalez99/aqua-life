import { company, economy, farm as farmDef, items, market, species } from "@aqua/content";
import type { FarmProfile, RegionId, SpeciesDef } from "@aqua/content";
import { farmableSpecies, speciesIn } from "@aqua/sim";
import type { CommandError, GameSnapshot, LotView, PondView } from "@aqua/sim";
import { h, money } from "./dom.ts";
import type { PanelHost } from "./panels.ts";
import { farmIn, goodsName, goodsPicture, openRegions, pondIn, REGION_NAME } from "./words.ts";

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
  /** Escribe algo al pie de la hoja. */
  say(text: string): void;
}

const speciesOf = (id: string): SpeciesDef | undefined => species.find((s) => s.id === id);
const nameOf = (id: string): string => speciesOf(id)?.name ?? id;
const STAGES = { fry: "Alevines", juvenile: "Juveniles", growout: "En engorda", market: "Talla comercial" } as const;
const PLURAL: Readonly<Record<string, string>> = { tilapia: "tilapias", catfish: "bagres", carp: "carpas", trout: "truchas" };
export const plural = (id: string, count: number): string => (count === 1 ? nameOf(id).toLowerCase() : PLURAL[id] ?? nameOf(id).toLowerCase());
export const grams = (g: number): string => (g < 1000 ? `${g < 100 ? g.toFixed(0) : Math.round(g / 5) * 5} g` : `${(g / 1000).toFixed(2)} kg`);
const kilos = (kg: number): string => (kg > 0 && kg < 1 ? `${Math.max(10, Math.round(kg * 100) * 10)} g` : `${kg.toFixed(1)} kg`);
const days = (n: number): string => (!Number.isFinite(n) || n > 99 ? "no crecen así" : n < 0.05 ? "listos" : n < 1 ? "menos de un día" : `unos ${Math.round(n)} días`);

const FEED_HOURS = [5, 7, 9, 11, 13, 15, 17, 19] as const, RATIONS = [0.5, 0.75, 1, 1.25] as const;

export const oxygenReading = (o2: number, p: FarmProfile | undefined, canal = false): Reading => {
  const comfort = p?.o2.comfort ?? 4;
  return o2 >= comfort ? ["Suficiente", "good"] : o2 > comfort * 0.75 ? ["Justo", "fair", canal ? "Dale más agua del arroyo. Un aireador también ayuda." : "Baja más antes del amanecer. Un aireador lo sube."] : ["Muy bajo", "bad", canal ? "Boquean arriba. Abre la compuerta, cosecha una parte o pon un aireador." : "Boquean arriba. Cambia agua, cosecha una parte o pon un aireador."];
};
const CANAL_DIRT = "Pasa poca agua para tanto pez. Abre la compuerta o cosecha una parte.";
export const dirtReading = (v: number, canal = false): Reading => (v < 0.15 ? ["Clara", "good"] : v < 0.3 ? ["Algo verde", "good"] : v < 0.5 ? ["Turbia", "fair", canal ? CANAL_DIRT : "Conviene recambiar agua y no servir de más."] : ["Sucia", "bad", canal ? CANAL_DIRT : "Frena el crecimiento y enferma. Recambia agua cuanto antes."]);
const temperatureReading = (t: number, p: FarmProfile | undefined, canal = false): Reading => {
  if (!p) return [t < 20 ? "Fría" : t < 27 ? "Templada" : "Tibia", "good"];
  const [low, high] = p.tempC.optimal;
  return t < low - 4 ? ["Demasiado fría", "bad", "Comen y crecen muy poco."] : t < low ? ["Algo fría", "fair", "Crecen más despacio."] : t > high + 3 ? ["Demasiado caliente", "bad", canal ? "Con más agua del arroyo se refresca." : "Un recambio la refresca."] : t > high ? ["Algo caliente", "fair"] : ["A su gusto", "good"];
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
  #live = false;
  /** Sala de proceso abierta y lo que se le va a meter. */
  region: RegionId = "valley";
  #batchOf = "";
  #batchKg: number | null = null;
  #tool: "none" | "harvest" | "feeder" = "none";
  readonly #fry = new Map<string, number>();
  readonly #kit: PanelKit;

  constructor(kit: PanelKit) { this.#kit = kit; }

  /** Una hoja recién desplegada debe quedar a la vista. */
  #unfolded = false;
  takeUnfolded(): boolean { const value = this.#unfolded; this.#unfolded = false; return value; }
  #unfold(tool: "harvest" | "feeder"): void { this.#tool = this.#tool === tool ? "none" : tool; this.#unfolded = this.#tool !== "none"; this.#kit.redraw(); }

  open(siteId: string): void { this.siteId = siteId; this.#ration = null; this.#harvest = 1; this.#tool = "none"; }
  reset(): void { this.#fry.clear(); this.#batchOf = ""; this.#batchKg = null; }

  #button(label: string, focus: string, act: () => void, options: { main?: boolean; disabled?: boolean; pressed?: boolean } = {}): HTMLButtonElement {
    return h("button", { class: options.main ? "main" : "", "data-focus": focus, disabled: options.disabled ?? false, "aria-pressed": options.pressed === undefined ? undefined : String(options.pressed), onclick: () => { this.#kit.host.sound("tap"); act(); } }, label);
  }
  #reading(label: string, [word, mood, advice]: Reading, exact?: string | false): HTMLElement {
    return h("div", { class: `reading ${mood}` }, h("dt", {}, label), h("dd", {}, h("strong", {}, word), exact ? h("span", { class: "num" }, exact) : null, advice ? h("small", {}, advice) : null));
  }

  pond(s: GameSnapshot): HTMLElement {
    const view = pondIn(s, this.siteId);
    if (!view) throw new Error(`Terreno desconocido: ${this.siteId}`);
    const lot = view.phase === "ready" ? view.lot : null;
    const subtitle = view.phase === "wild" ? `${view.areaM2} m² de terreno` : view.phase === "building" ? "En obra" : lot ? `${nameOf(lot.speciesId)}, ${STAGES[lot.stage].toLowerCase()}, día ${Math.floor(lot.ageDays) + 1}` : "Con agua y sin peces";
    return h("section", { class: "panel paper clipboard", "aria-label": view.name },
      h("header", {}, h("div", { style: "flex:1" }, h("h2", {}, view.name), h("p", {}, subtitle)), lot ? this.#kit.picture(lot.speciesId, nameOf(lot.speciesId)) : null),
      h("div", { class: "body" }, ...(view.phase === "wild" ? this.#wild(view) : view.phase === "building" ? this.#building(view) : this.#ready(s, view))),
      h("footer", {}, h("span", { role: "status" }, this.#kit.message() || this.#money(s, view.region)), h("div", { style: "display:flex;gap:.7rem" }, this.#kit.close("Volver a la granja"), this.#footer(s, view))));
  }
  #money(s: GameSnapshot, region: RegionId): string { return `Traes ${money(s.moneyCents)}. En la bodega hay ${Math.round(farmIn(s, region).storeKg)} kg de alimento.`; }

  #footer(s: GameSnapshot, view: PondView): HTMLElement | null {
    const sim = this.#kit.host.sim(), { hands } = s.farm;
    if (view.phase === "wild") {
      const short = view.price * 100 - s.moneyCents, missing = this.#papers(s, view);
      if (missing) return this.#button(missing, "build", () => undefined, { main: true, disabled: true });
      return this.#button(short > 0 ? `Te faltan ${money(short + 99)}` : `${view.siteId === "site_old" ? "Restaurar" : view.region === "highlands" ? "Colar" : "Excavar"} por ${money(view.price * 100)}`, "build", () => { if (this.#kit.run(sim.dispatch("farm.build", { siteId: view.siteId }))) this.#kit.host.farmSound("dig"); }, { main: true, disabled: short > 0 });
    }
    if (view.phase === "ready" && !view.lot && hands?.kind === "fry") return this.#button(`Soltar ${hands.count} ${plural(hands.speciesId, hands.count)}`, "stock", () => { this.#kit.host.stock(view.siteId); }, { main: true });
    return null;
  }

  #capacity(view: PondView): HTMLElement {
    return h("dl", { class: "facts" }, ...speciesIn(view.region).flatMap((sp) => [h("dt", {}, sp.name), h("dd", { class: "num" }, `hasta ${Math.floor(view.areaM2 * sp.farm.maxPerM2)} peces`)]));
  }
  /** Lo que falta en los papeles de la empresa para construir ahí. */
  #papers(s: GameSnapshot, view: Extract<PondView, { phase: "wild" }>): string {
    const firm = s.commerce.company;
    return view.region === "highlands" && !firm.highlands ? "Falta la concesión de agua" : firm.level < view.minLevel ? `Pide ser ${(company.levels[view.minLevel]?.name ?? "").toLowerCase()}` : "";
  }
  #wild(view: Extract<PondView, { phase: "wild" }>): HTMLElement[] {
    return [h("p", { class: "lead" }, view.siteId === "site_old" ? "El estanque de tu abuelo. Quedó un hoyo de lodo y juncos, pero la forma ya está hecha: es el más barato para empezar." : view.region === "highlands" ? "Terraza firme junto al arroyo. Aquí se cuela un canal de concreto: el agua entra por un lado, sale por el otro y la trucha crece en la corriente." : view.areaM2 > 300 ? "El terreno más grande del valle. Va revestido, para que el agua no se filtre." : "Terreno parejo, bueno para excavar. Cabe un estanque nuevo con su tarima y su toma de agua."),
      h("p", {}, `La obra tarda ${view.buildHours} horas y el agua entra sola al final. Después, ${view.region === "highlands" ? "cada canal" : "cada estanque"} cuesta unos pesos diarios de mantenimiento.`), h("h3", { class: "section" }, "Lo que cabe con holgura"), this.#capacity(view)];
  }
  #building(view: Extract<PondView, { phase: "building" }>): HTMLElement[] {
    return [h("p", { class: "lead" }, view.progress < 0.7 ? (view.region === "highlands" ? "Están armando la cimbra y colando el concreto." : "Están sacando la tierra.") : "El agua ya está entrando."), h("div", { class: "bar wide" }, h("i", { style: `transform:scaleX(${view.progress.toFixed(3)})` })), h("p", {}, `Faltan ${Math.max(1, Math.ceil(view.hoursLeft))} horas. ${view.region === "highlands" ? "Las crías de trucha se compran en la Forrajera El Costal, en la ciudad." : "Mientras, consigue alimento y alevines con doña Meche."}`)];
  }

  #ready(s: GameSnapshot, view: ReadyPond): HTMLElement[] {
    const { lot, water } = view, profile = lot ? speciesOf(lot.speciesId)?.farm : undefined, kit = (s.farm.equipment["test_kit"] ?? 0) + (s.sierra.farm.equipment["test_kit"] ?? 0) > 0, canal = view.flow !== null, { hands } = s.farm;
    const waterCard = h("div", {}, h("h3", { class: "section" }, "Agua"), h("dl", { class: "readings" },
      this.#reading("Limpieza", dirtReading(water.pollution, canal), kit && `${Math.round(water.pollution * 100)} de 100`), this.#reading("Oxígeno", oxygenReading(water.o2, profile, canal), kit && `${water.o2.toFixed(1)} mg/L`), this.#reading("Temperatura", temperatureReading(water.tempC, profile, canal), kit && `${water.tempC.toFixed(1)} °C`)), ...this.#gate(s, view));
    if (!lot) {
      const text = hands?.kind === "fry" ? `Traes ${hands.count} ${plural(hands.speciesId, hands.count)} en la bolsa.` : canal ? "Ya se puede sembrar. Las crías de trucha se compran en la Forrajera El Costal, en la ciudad, y viajan en una bolsa con oxígeno." : "Ya se puede sembrar. Los alevines se compran en el puesto de doña Meche y viajan en una bolsa con oxígeno.";
      const over = hands?.kind === "fry" ? hands.count / Math.max(1, view.areaM2 * (speciesOf(hands.speciesId)?.farm?.maxPerM2 ?? 1)) : 0;
      return [h("div", { class: "columns" }, waterCard, h("div", {}, h("h3", { class: "section" }, "Siembra"), h("p", {}, text), hands?.kind === "fry" && speciesOf(hands.speciesId)?.region !== view.region ? h("p", { class: "alarm" }, canal ? "Esos peces son de agua templada: aquí no viven." : "La trucha necesita agua fría y corriente: aquí no vive.") : over > 1 ? h("p", { class: "alarm" }, over > 2 ? "No caben tantos aquí." : "Son más de los que viven con holgura: vas a necesitar aireador.") : null, h("h3", { class: "section" }, "Lo que cabe con holgura"), this.#capacity(view))), this.#upkeep(view)];
    }
    const lotCard = h("div", {}, h("h3", { class: "section" }, "Peces"), h("dl", { class: "readings" },
      this.#reading("Hambre", hungerReading(lot, view.feedKg)), this.#reading("Salud", healthReading(lot)), this.#reading("Espacio", densityReading(lot)))) ;
    const growth = Math.min(1, lot.avgG / (profile?.harvestG ?? 1));
    return [
      h("div", { class: "growth" }, h("div", { class: "total" }, h("small", {}, "Peso promedio"), grams(lot.avgG)), h("div", { class: "total" }, h("small", {}, "Peces"), `${lot.count}`), h("div", { class: "total" }, h("small", {}, "Para la talla comercial"), h("span", {}, days(lot.daysLeft))),
        h("div", { class: "stages", role: "img", "aria-label": `Etapa: ${STAGES[lot.stage]}` }, h("div", { class: "bar" }, h("i", { style: `transform:scaleX(${Math.cbrt(growth).toFixed(3)})` })), ...(["fry", "juvenile", "growout", "market"] as const).map((st) => h("span", { class: st === lot.stage ? "on" : "" }, STAGES[st])))),
      h("div", { class: "columns" }, waterCard, lotCard), this.#feeding(s, view, lot), this.#upkeep(view), ...(this.#tool === "harvest" ? [this.#harvesting(s, view, lot, profile)] : []), ...(this.#tool === "feeder" ? [this.#schedule(s, view)] : []),
    ];
  }

  #feeding(s: GameSnapshot, view: ReadyPond, lot: LotView): HTMLElement {
    const top = Math.max(0.02, lot.dailyKg * 2), store = farmIn(s, view.region).storeKg, suggested = Math.min(lot.roomKg, lot.dailyKg), kg = Math.min(this.#ration ?? suggested, store, top), step = top / 40;
    const out = h("output", { class: "num" }, kilos(kg)), note = h("small", {}), say = (v: number): void => { note.textContent = store <= 0 ? "No queda alimento en esta bodega. Hay que traerlo." : v > lot.roomKg * 1.12 + 0.02 ? "Es más de lo que van a comer: lo que sobre ensucia el agua." : v <= 0.005 || lot.roomKg < lot.dailyKg * 0.3 ? "Ya tienen lo suficiente por ahora." : v < lot.roomKg * 0.6 ? "Se quedarán con hambre." : `Lo recomendado para un día es ${kilos(lot.dailyKg)}.`; };
    const button = this.#button("Darles de comer", "feed", () => { this.#kit.host.feed(view.siteId, Number(slider.value)); }, { main: true, disabled: kg <= 0.005 });
    const slider = h("input", { type: "range", min: 0, max: top, step, "data-focus": "ration", "aria-label": "Kilos de alimento", oninput: () => { const v = Math.min(Number(slider.value), store); if (v < Number(slider.value)) slider.value = String(v); this.#ration = v; out.textContent = kilos(v); button.disabled = v <= 0.005; say(v); } });
    slider.value = String(kg);
    say(kg);
    return h("div", { class: "feeding" }, h("h3", { class: "section" }, "Alimento"), h("div", { class: "serve" }, slider, out, button), note);
  }

  /** Compuerta del canal: el arroyo es uno solo y se reparte. */
  #gate(s: GameSnapshot, view: ReadyPond): HTMLElement[] {
    const { flow } = view, farm = farmIn(s, view.region);
    if (!flow) return [];
    const taken = farm.ponds.reduce((sum, p) => sum + (p.phase === "ready" ? p.flow?.lps ?? 0 : 0), 0);
    return [h("h3", { class: "section" }, "Compuerta"), h("div", { class: "choice" }, ...[0, 0.25, 0.5, 0.75, 1].map((v) => this.#button(v === 0 ? "Cerrada" : v === 1 ? "Abierta" : `${v * 100}%`, `gate-${v}`, () => { if (this.#kit.run(this.#kit.host.sim().dispatch("farm.setGate", { siteId: view.siteId, gate: v }))) this.#kit.host.farmSound("wrench"); }, { pressed: Math.abs(flow.gate - v) < 0.01 }))),
      h("p", { class: farm.dry ? "alarm" : "soft" }, `Le entran ${flow.lps.toFixed(1)} de ${flow.maxLps} litros por segundo. El arroyo trae ${farm.streamLps.toFixed(1)}${farm.dry ? ", viene bajo," : ""} y tus canales usan ${taken.toFixed(1)}.`)];
  }

  #upkeep(view: ReadyPond): HTMLElement {
    const sim = this.#kit.host.sim(), s = sim.snapshot(), { siteId, lot } = view, run = (r: { ok: boolean; error?: CommandError }): boolean => this.#kit.run(r), cannotPay = (cents: number): boolean => s.moneyCents < cents;
    const buttons: (HTMLElement | null)[] = [
      view.dead > 0 ? this.#button(`Sacar ${view.dead === 1 ? "el pez muerto" : `${view.dead} peces muertos`}`, "dead", () => { if (run(sim.dispatch("farm.removeDead", { siteId }))) this.#kit.host.farmSound("bag"); }) : null,
      view.flow ? null : this.#button(view.exchangeInHours > 0 ? `Recambio de agua en ${Math.ceil(view.exchangeInHours)} h` : `Recambiar agua, ${money(view.exchangeCents)}`, "exchange", () => { if (run(sim.dispatch("farm.exchangeWater", { siteId }))) this.#kit.host.poured(siteId); }, { disabled: view.exchangeInHours > 0 || cannotPay(view.exchangeCents) }),
      lot && lot.sick > 0 ? this.#button(lot.treated ? "Tratamiento en curso" : `Tratar la enfermedad, ${money(view.treatmentCents)}`, "treat", () => { run(sim.dispatch("farm.treat", { siteId })); }, { disabled: lot.treated || cannotPay(view.treatmentCents) }) : null,
      ...(["aerator", "feeder"] as const).map((id) => (farmIn(s, view.region).equipment[id] ?? 0) > 0 && !(id === "aerator" ? view.aerator : view.feeder) ? this.#button(`Instalar ${(items.find((i) => i.id === id)?.name ?? id).toLowerCase()}`, `install-${id}`, () => { if (run(sim.dispatch("farm.install", { siteId, itemId: id }))) { this.#kit.host.farmSound("thud"); if (id === "feeder") this.#unfold("feeder"); } }) : null),
      view.feeder ? this.#button("Comedero", "feeder", () => { this.#unfold("feeder"); }, { pressed: this.#tool === "feeder" }) : null,
      lot ? this.#button("Cosechar", "harvest", () => { this.#unfold("harvest"); }, { pressed: this.#tool === "harvest" }) : null,
    ];
    return h("div", { class: "actions" }, ...buttons);
  }

  #harvesting(s: GameSnapshot, view: ReadyPond, lot: LotView, profile: FarmProfile | undefined): HTMLElement {
    const count = this.#harvest >= 1 ? lot.count : Math.max(1, Math.round(lot.count * this.#harvest)), kg = (count * lot.avgG) / 1000;
    const canLive = farmIn(s, view.region).liveTank, live = canLive && this.#live && lot.sick === 0;
    const advice = lot.stage === "market" ? "Ya dan la talla: te pagan el kilo completo." : `Todavía no llegan a ${grams(profile?.harvestG ?? 0)}. Te los compran, pero pagan menos por kilo.`;
    return h("div", { class: "drawer" }, h("h3", { class: "section" }, "Cosechar"), canLive ? h("div", { class: "choice" }, this.#button("En hielo", "kind-ice", () => { this.#live = false; this.#kit.redraw(); }, { pressed: !live }), this.#button("Vivos", "kind-live", () => { this.#live = true; this.#kit.redraw(); }, { pressed: live, disabled: lot.sick > 0 })) : null, h("div", { class: "serve" }, h("div", { class: "choice" }, ...([[0.25, "Un cuarto"], [0.5, "La mitad"], [1, "Todo"]] as const).map(([v, label]) => this.#button(label, `share-${v}`, () => { this.#harvest = v; this.#kit.redraw(); }, { pressed: this.#harvest === v }))),
      h("span", { class: "num" }, `${count} peces, ${kilos(kg)}`), this.#button("Sacar con la red", "net", () => { this.#kit.host.harvest(view.siteId, this.#harvest, live); }, { main: true })), h("small", {}, `${advice} ${live ? "Pasan a la tina de espera: súbelos pronto al camión de peces vivos, que es donde respiran." : "Se guardan en hielo junto a la bodega y aguantan día y medio."}`));
  }

  #schedule(s: GameSnapshot, view: ReadyPond): HTMLElement {
    const { feeder } = view, sim = this.#kit.host.sim();
    if (!feeder) return h("div");
    const set = (hours: readonly number[], ration: number): void => { this.#kit.run(sim.dispatch("farm.setFeeder", { siteId: view.siteId, hours, ration })); };
    return h("div", { class: "drawer" }, h("h3", { class: "section" }, "Comedero automático"),
      h("p", {}, "Horas a las que reparte"), h("div", { class: "choice" }, ...FEED_HOURS.map((hour) => this.#button(`${hour}:00`, `hour-${hour}`, () => { set(feeder.hours.includes(hour) ? feeder.hours.filter((x) => x !== hour) : [...feeder.hours, hour], feeder.ration); }, { pressed: feeder.hours.includes(hour) }))),
      h("p", {}, "Cantidad al día respecto a lo recomendado"), h("div", { class: "choice" }, ...RATIONS.map((r) => this.#button(`${r * 100}%`, `ration-${r}`, () => { set(feeder.hours, r); }, { pressed: feeder.ration === r }))),
      h("div", { class: "serve" }, h("span", {}, `La tolva tiene ${feeder.kg.toFixed(1)} de ${farmDef.feederKg} kg`, view.lot && feeder.hours.length > 0 && view.lot.dailyKg > 0 ? `, alcanza para ${days(feeder.kg / (view.lot.dailyKg * feeder.ration)).replace("listos", "nada")}.` : "."),
        this.#button("Llenar la tolva", "fill", () => { if (this.#kit.run(sim.dispatch("farm.fillFeeder", { siteId: view.siteId }))) this.#kit.host.farmSound("bag"); }, { main: true, disabled: farmIn(s, view.region).storeKg <= 0 || feeder.kg >= farmDef.feederKg - 0.05 })));
  }

  // ---------- Puesto ----------

  shop(s: GameSnapshot): HTMLElement[] {
    const sim = this.#kit.host.sim(), { feed } = farmDef, { farm } = s, sack = feed.villageSackPrice * 100, delivered = sack + feed.deliveryFee * 100, busy = farm.hands !== null, full = farm.storeKg + economy.feed.sackKg > farm.storeCapacityKg;
    const buy = (deliver: boolean, credit: boolean) => (): void => { if (this.#kit.run(sim.dispatch("shop.buyFeed", { deliver, credit })) && (deliver || credit)) this.#kit.host.farmSound("thud"); };
    const creditLeft = Math.floor((feed.creditSacks * delivered - farm.creditCents) / delivered + 1e-6);
    const target = farm.ponds.find((p) => p.phase === "ready" && !p.lot) ?? farm.ponds.find((p) => p.phase === "building") ?? farm.ponds[0];
    const fry = speciesIn("valley").map((sp) => {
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

  // ---------- Libreta ----------

  notebook(s: GameSnapshot): HTMLElement[] {
    const { farm } = s, regions = openRegions(s), built = (region: RegionId): readonly PondView[] => farmIn(s, region).ponds.filter((p) => p.phase !== "wild");
    const line = (p: PondView): HTMLElement => {
      if (p.phase !== "ready") return h("div", { class: "row pondline" }, h("div", {}, h("strong", {}, p.name), h("small", {}, p.phase === "building" ? `En obra, faltan ${Math.ceil(p.hoursLeft)} horas` : "")), h("span"));
      const { lot } = p, profile = lot ? speciesOf(lot.speciesId)?.farm : undefined, canal = p.flow !== null, alarms = [dirtReading(p.water.pollution, canal), oxygenReading(p.water.o2, profile, canal), ...(lot ? [hungerReading(lot, p.feedKg), healthReading(lot)] : [])].filter(([, mood]) => mood !== "good").map(([word]) => word.toLowerCase());
      return h("div", { class: "row pondline" }, h("div", {}, h("strong", {}, p.name), h("small", {}, lot ? `${lot.count} ${plural(lot.speciesId, lot.count)} de ${grams(lot.avgG)}. ${lot.stage === "market" ? "Listas para cosechar" : `Talla comercial en ${days(lot.daysLeft)}`}. Van gastados ${money(lot.costCents)}.` : "Con agua y sin peces.")), h("span", { class: alarms.length ? "alarm" : "calm" }, alarms.length ? `Atención: ${alarms.join(", ")}` : "Todo en orden"));
    };
    const water = (sp: SpeciesDef, f: FarmProfile): readonly (readonly [string, string])[] => [["Talla comercial", grams(f.harvestG)], ["Tamaño máximo", grams(f.maxG)], ["Crecimiento", `${f.growthDays} días en agua ideal`], ["Alimento por kilo ganado", `${f.fcr} kg`], ["Temperatura", `${f.tempC.optimal[0]} a ${f.tempC.optimal[1]} °C`], ["Oxígeno", `más de ${f.o2.comfort} mg/L`], ["Resistencia a enfermedades", f.diseaseResistance > 0.85 ? "Alta" : f.diseaseResistance > 0.7 ? "Buena" : "Baja"], ["Crías al cosechar", f.reproduction > 0.7 ? "Muchas" : f.reproduction > 0.4 ? "Algunas" : "Pocas"], ["Precio de mayoreo", `$${sp.price.wholesale} el kilo`], ["Alevín", `$${f.fryPrice.toFixed(2)}`]];
    const store = (region: RegionId): HTMLElement[] => {
      const { storeKg, storeCapacityKg, crates, batch, streamLps, dry } = farmIn(s, region), kg = crates.reduce((sum, c) => sum + c.kg, 0);
      return [h("p", { class: "soft" }, `Bodega: ${Math.round(storeKg)} de ${storeCapacityKg} kg de alimento y ${Math.round(kg)} kg de cosecha.${region === "highlands" ? ` El arroyo trae ${streamLps.toFixed(1)} litros por segundo${dry ? ", viene bajo" : ""}.` : ""}${batch ? ` En proceso: ${goodsName(batch.speciesId, batch.form).toLowerCase()}, faltan ${Math.max(1, Math.ceil(batch.hoursLeft))} horas.` : ""}`)];
    };
    if (regions.length > 1) return [...regions.flatMap((region) => [h("h3", { class: "section" }, REGION_NAME[region]), ...(built(region).length === 0 ? [h("p", {}, region === "highlands" ? "Todavía ningún canal. Las terrazas están al fondo, junto al arroyo." : "Todavía ningún estanque.")] : built(region).map(line)), ...store(region)]), ...this.#breeds(water)];
    return [h("h3", { class: "section" }, "Tus estanques"), ...(built("valley").length === 0 ? [h("p", {}, "Todavía ninguno. El estanque viejo está detrás de la casa, hacia el este, y se puede restaurar.")] : built("valley").map(line)),
      h("p", { class: "soft" }, `Bodega: ${Math.round(farm.storeKg)} de ${farm.storeCapacityKg} kg de alimento.${farm.creditCents > 0 ? ` Debes ${money(farm.creditCents)} a la cooperativa.` : ""}`),
      ...this.#breeds(water)];
  }
  #breeds(facts: (sp: SpeciesDef, f: FarmProfile) => readonly (readonly [string, string])[]): HTMLElement[] {
    return [h("h3", { class: "section" }, "Especies de cría"), h("div", { class: "species" }, ...farmableSpecies.map((sp) => h("div", { class: "sheet" }, this.#kit.picture(sp.id, sp.name), h("strong", {}, sp.name), h("dl", { class: "facts small" }, h("dt", {}, "Se cría en"), h("dd", {}, REGION_NAME[sp.region]), ...facts(sp, sp.farm).flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])))))];
  }

  // ---------- Sala de fileteado y ahumadero ----------

  plant(s: GameSnapshot): HTMLElement {
    const { region } = this, farm = farmIn(s, region), def = market.upgrades.find((u) => u.process && (u.region ?? "valley") === region), process = def?.process;
    if (!def || !process) throw new Error(`Sin sala de proceso en ${region}`);
    const form = market.forms[process.form], { batch } = farm, fit = process.species.map((id) => { const crates = farm.crates.filter((c) => c.speciesId === id && !c.form && !c.sick && c.freshness > 0.5); return { id, kg: crates.reduce((sum, c) => sum + c.kg, 0) }; }), stock = fit.filter((f) => f.kg >= 1), pick = stock.find((f) => f.id === this.#batchOf) ?? stock[0];
    const most = pick ? Math.floor(Math.min(pick.kg, process.maxKg)) : 0, kg = Math.min(most, this.#batchKg ?? most), cost = Math.round(kg * process.costPerKg * 100), short = cost - s.moneyCents, hours = process.hours + kg * process.hoursPerKg, prices = pick ? this.#kit.host.sim().market().prices : [], raw = prices.find((p) => p.speciesId === pick?.id)?.today ?? 0;
    const change = (by: number) => (): void => { this.#batchKg = Math.max(1, Math.min(most, kg + by)); this.#kit.redraw(); };
    const body = batch
      ? [h("div", { class: "load" }, this.#kit.picture(goodsPicture(batch.speciesId, batch.form), goodsName(batch.speciesId, batch.form)), h("div", {}, h("strong", {}, `${Math.round(batch.inKg)} kg de ${nameOf(batch.speciesId).toLowerCase()} en proceso`), h("div", { class: "bar wide" }, h("i", { style: `transform:scaleX(${batch.progress.toFixed(3)})` })), h("small", {}, `Saldrán ${Math.round(batch.outKg)} kg de ${form.name}. Faltan ${Math.max(1, Math.ceil(batch.hoursLeft))} horas.`)))]
      : !pick ? [h("p", { class: "empty" }, `No hay ${process.species.map((id) => nameOf(id).toLowerCase()).join(", ").replace(/, ([^,]*)$/, " ni $1")} sana y fresca en la bodega. Cosecha primero, o baja la carga del vehículo.`)]
        : [h("h3", { class: "section" }, "Qué entra"), h("div", { class: "choice" }, ...stock.map((f) => this.#button(`${nameOf(f.id)}, ${Math.round(f.kg)} kg`, `of-${f.id}`, () => { this.#batchOf = f.id; this.#batchKg = null; this.#kit.redraw(); }, { pressed: f.id === pick.id }))),
          h("div", { class: "load" }, this.#kit.picture(goodsPicture(pick.id, process.form), goodsName(pick.id, process.form)), h("div", { class: "serve" }, h("div", { class: "stepper" }, this.#button("−", "less-batch", change(-10), { disabled: kg <= 1 }), h("span", { class: "num", "aria-live": "polite" }, `${kg} kg`), this.#button("+", "more-batch", change(10), { disabled: kg >= most })), h("span", {}, `Salen ${Math.round(kg * form.yield)} kg de ${goodsName(pick.id, process.form).toLowerCase()} en unas ${Math.round(hours)} horas.`))),
          h("dl", { class: "facts" }, h("dt", {}, "Vale entero, a mayoreo"), h("dd", { class: "num" }, money(raw * kg * 100)), h("dt", {}, "Vale procesado, a mayoreo"), h("dd", { class: "num" }, money(raw * form.value * form.yield * kg * 100)), h("dt", {}, "Cuesta procesarlo"), h("dd", { class: "num" }, money(cost)))];
    return h("section", { class: "panel paper", "aria-label": def.name }, h("header", {}, h("div", { style: "flex:1" }, h("h2", {}, def.name), h("p", {}, `Hasta ${process.maxKg} kg por tanda. ${process.form === "smoked" ? "Lo ahumado dura semanas." : "El filete dura más que el pescado entero y se vende en otro mercado."}`)), h("p", { class: "purse num" }, money(s.moneyCents))),
      h("div", { class: "body" }, ...body, h("p", { class: "soft" }, process.form === "smoked" ? "Lo compran La Perla, El Portal, la fonda y la capital." : "Lo compran La Perla, El Portal y la capital. Don Chuy y la central solo quieren pescado entero.")),
      h("footer", {}, h("span", { role: "status" }, this.#kit.message()), h("div", { style: "display:flex;gap:.7rem" }, this.#kit.close("Volver a la granja"), batch || !pick ? null : this.#button(short > 0 ? `Te faltan ${money(short + 99)}` : `${process.form === "smoked" ? "Encender el ahumadero" : "Filetear"} por ${money(cost)}`, "start-batch", () => { if (this.#kit.run(this.#kit.host.sim().dispatch("plant.start", { region, speciesId: pick.id, kg }))) { this.#batchKg = null; this.#kit.host.farmSound("bag"); } }, { main: true, disabled: short > 0 }))));
  }
}
