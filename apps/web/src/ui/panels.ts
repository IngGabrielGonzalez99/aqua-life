import { economy, fishing, items, market, species } from "@aqua/content";
import type { ItemDef, RegionId, TellerId } from "@aqua/content";
import { eventOn } from "@aqua/sim";
import type { CandidateView, CommandError, GameSnapshot, Place, SaleShares, Simulation, VehicleView } from "@aqua/sim";
import { DEFAULTS } from "../app/settings.ts";
import { assignable, keyLabel, keyShown, rebind } from "../player/keys.ts";
import type { KeyName } from "../player/keys.ts";
import type { Settings } from "../app/settings.ts";
import { h, money, weight } from "./dom.ts";
import { BagPanel, freshnessWord } from "./bag-panel.ts";
import { FarmPanels } from "./farm-panels.ts";
import type { PanelKit } from "./farm-panels.ts";
import { CrewPanels } from "./crew-panels.ts";
import { MarketPanels } from "./market-panels.ts";
import { TravelPanels } from "./travel-panels.ts";
import { CompanyPanels } from "./company-panels.ts";
import { legendOf, TELLERS } from "./words.ts";
import type { ShopId } from "../world/city.ts";

const NAMES = new Map(species.map((s) => [s.id, s.name]));
const WATERS = [["valley", "Lago del valle"], ["highlands", "Laguna de la sierra"]] as const;
const SEASONS = { spring: "Primavera", summer: "Verano", autumn: "Otoño", winter: "Invierno" } as const;
const hourRange = ([a, b]: readonly [number, number]): string => `de ${a}:00 a ${b}:00`;
const ERRORS: Readonly<Partial<Record<CommandError, string>>> = { closed: "A esta hora está cerrado.", not_enough_money: "Todavía no te alcanza.", already_owned: "Ya tienes una igual o mejor.", not_enough_space: "No hay espacio para tanto.", hands_full: "Tienes las manos ocupadas.", too_soon: "Hay que esperar un poco más.", no_vehicle: "Pesa demasiado para llevarlo a pie: acerca un vehículo.", vehicle_out: "Lo trae tu chofer: espera a que vuelva.", no_fuel: "No tiene combustible.", nothing_to_do: "No hay nada que hacer ahí.", too_little: "No alcanza para lo que pide.", too_many: "Ya llegaste al límite de tu nivel de empresa.", sick: "No acepta pescado enfermo.", not_fresh: "Lo quiere más fresco.", too_small: "Lo quiere más grande.", wrong_form: "No compra esa presentación.", no_papers: "Primero hay que subir de nivel la empresa.", not_available_here: "Aquí no se puede.", no_credit: "La cooperativa ya no te fía hasta la próxima cosecha." };

/** Cada renglón: acciones que se pueden cambiar, o teclas fijas, y lo que hacen. */
const CONTROLS: readonly (readonly [readonly string[], string])[] = [
  [["forward", "left", "back", "right"], "Caminar. Al manejar: acelerar, girar, frenar y dar reversa"], [["run"], "Correr"], [["Ratón", "Flechas"], "Mirar"], [["Rueda"], "Acercar o alejar la cámara"],
  [["Clic", "Espacio"], "Mantén para apuntar y suelta para lanzar. Al picar, clava y recoge. Al manejar, freno de mano"], [["interact"], "Hablar, entrar, revisar un estanque, guardar el pez, subir o bajar de un vehículo"],
  [["feed"], "Dar de comer, tomar el autobús al segundo destino, cargar gasolina o salir a la capital"], [["cancel"], "Recoger la línea, o dejar lo que cargas"], [["release"], "Soltar el pez"], [["1 a 5"], "Barra rápida: sacar la caña u otra cosa. La misma tecla la guarda"],
  [["bag"], "Mochila"], [["notebook"], "Libreta"], [["cargo"], "Ver y mover la carga del vehículo"], [["horn"], "Claxon o timbre"], [["speed"], "Velocidad del tiempo: normal, ×3 y ×6"], [["Esc"], "Menú"],
];
const PAD_CONTROLS = [
  ["Palanca izquierda", "Caminar. Al manejar, girar. Púlsala para correr"], ["Palanca derecha", "Mirar"], ["RT", "Lanzar, clavar y recoger. Al manejar, acelerar"], ["LT", "Al manejar, frenar y dar reversa"], ["A", "Hablar, entrar, guardar el pez, elegir"], ["B", "Recoger la línea, soltar el pez, cerrar. Al manejar, freno de mano"],
  ["X", "Dar de comer y segundo destino"], ["Y", "Mochila"], ["LB y RB", "Barra rápida. En un panel, cambiar de pestaña"], ["Cruceta", "Arriba, velocidad del tiempo. Abajo, carga. Izquierda, claxon"], ["Vista y Menú", "Libreta y pausa"],
] as const;

export interface PanelHost {
  readonly sim: () => Simulation;
  readonly thumbnails: ReadonlyMap<string, string>;
  readonly settings: () => Settings;
  readonly persistent: boolean;
  /** Si se juega la partida de prueba y no la del jugador. */
  trial(): boolean;
  changeSettings(patch: Partial<Settings>): void;
  close(): void;
  saveNow(): Promise<boolean>;
  toTitle(): void;
  resolveCatch(keep: boolean): void;
  sound(name: "tap" | "paper" | "refuse"): void;
  farmSound(name: "thud" | "dig" | "bag" | "fuel" | "wrench" | "horn"): void;
  /** Cierra el panel y arroja el alimento. */
  feed(siteId: string, kg: number): void;
  stock(siteId: string): void;
  harvest(siteId: string, share: number, live: boolean): void;
  poured(siteId: string): void;
  /** Vehículo propio estacionado cerca del jugador, para cargarle lo que compre. */
  vehicleNear(): VehicleView | null;
  /** El vehículo está junto a la bodega. */
  shedNear(vehicleId: string): boolean;
  /** Granja donde anda el jugador; en la ciudad y la carretera, el valle. */
  region(): RegionId;
  playerAt(): Place;
  /** Lugar libre donde entregan un vehículo nuevo. */
  delivery(): Place;
  tow(vehicleId: string, to: RegionId): void;
  capitalTrip(vehicleId: string, shares: SaleShares): void;
  portrait(who: CandidateView): string;
  showWorker(workerId: string, inPerson: boolean): void;
  showCrew(): void;
  /** Retrato del jugador como va vestido, y la pantalla para cambiarlo. */
  selfPortrait(): string;
  dressUp(): void;
}

export type PanelName = "shop" | "notebook" | "menu" | "pond" | "buyer" | "city" | "cargo" | "board" | "worker" | "plant";
export type BookTab = "pack" | "company" | "fish" | "ponds" | "crew" | "market" | "deals" | "vehicles" | "map" | "accounts" | "calendar";

/** Paneles que pausan el juego. Se redibujan completos: son pequeños y así nunca muestran datos viejos. */
export class Panels {
  readonly root = h("div");
  open: PanelName | null = null;
  readonly #host: PanelHost;
  #shopTab: "sell" | "buy" | "farm" = "sell";
  #bookTab: BookTab = "pack";
  readonly #bag: BagPanel;
  readonly #farm: FarmPanels;
  readonly #travel: TravelPanels;
  readonly #market: MarketPanels;
  readonly #crew: CrewPanels;
  readonly #company: CompanyPanels;
  #menuTab: "options" | "controls" = "options";
  readonly #unselected = new Set<string>();
  #message = "";

  constructor(host: PanelHost) {
    this.#host = host;
    const kit: PanelKit = { host, run: (r) => this.#run(r), redraw: () => { this.#draw(); }, picture: (id, name) => this.#picture(id, name), close: (text) => this.#close(text), itemRow: (id, s) => { const item = items.find((i) => i.id === id); return item ? this.#itemRow(item, s) : h("div"); }, message: () => this.#message, say: (text) => { this.#message = text; this.#draw(); } };
    this.#bag = new BagPanel(kit);
    this.#farm = new FarmPanels(kit);
    this.#market = new MarketPanels(kit);
    this.#company = new CompanyPanels(kit);
    this.#travel = new TravelPanels(kit, this.#market, this.#company);
    this.#crew = new CrewPanels(kit);
  }

  /** Hoja de un estanque o terreno. */
  showPond(siteId: string): void { this.#farm.open(siteId); this.show("pond"); }

  /** Sala de fileteado o ahumadero. */
  showPlant(region: RegionId): void { this.#farm.region = region; this.show("plant"); }

  showCity(shop: ShopId): void { this.#travel.shop = shop; this.show("city"); }
  showWorker(workerId: string, inPerson: boolean): void { this.#crew.workerId = workerId; this.#crew.inPerson = inPerson; this.show("worker"); }
  showCargo(vehicleId: string): void { this.#travel.vehicleId = vehicleId; this.show("cargo"); }

  show(name: PanelName, bookTab?: BookTab): void {
    this.open = name;
    this.#message = "";
    this.#unselected.clear();
    this.#bag.reset();
    this.#farm.reset();
    this.#travel.reset();
    this.#market.reset();
    this.#crew.reset();
    if (bookTab) this.#bookTab = bookTab;
    if (name === "shop") this.#shopTab = this.#host.sim().snapshot().inventory.catch.length > 0 ? "sell" : this.#shopTab === "sell" ? "buy" : this.#shopTab;
    this.#talk = this.#listenTo(name);
    this.#host.sound("paper");
    this.#draw(true);
  }

  /** Lo que cuenta el vecino en esta visita. */
  #talk: { readonly teller: TellerId; readonly lines: readonly string[] } | null = null;

  /** Al visitar a quien sabe de un pez legendario, cuenta su historia o paga lo prometido. */
  #listenTo(name: PanelName): { teller: TellerId; lines: string[] } | null {
    const sim = this.#host.sim(), s = sim.snapshot(), { shop } = this.#travel, fonda = market.buyers.find((b) => b.id === "fonda")?.hours ?? [9, 19];
    const teller: TellerId | null = name === "shop" ? (s.standOpen ? "meche" : null) : name === "buyer" ? (s.buyerHere ? "chuy" : null) : name !== "city" ? null
      : shop === "fish" && s.travel.cityOpen ? "perla" : shop === "gear" && s.travel.cityOpen ? "anzuelo" : shop === "fonda" && s.date.hour >= fonda[0] && s.date.hour < fonda[1] ? "fonda" : null;
    if (teller === null) return null;
    const heard = new Set(s.legends.filter((l) => l.heard).map((l) => l.id)), owed = new Set(s.legends.filter((l) => l.owed).map((l) => l.id)), lines: string[] = [];
    sim.dispatch("legend.talk", { teller });
    for (const l of sim.snapshot().legends) {
      const def = legendOf(l.id);
      if (def?.teller !== teller) continue;
      if (owed.has(l.id) && !l.owed) lines.push(`«${def.thanks}» Te da ${money(def.prize * 100)}.`);
      else if (l.heard && !heard.has(l.id)) lines.push(`«${def.tale}»`, `Si lo sacas, te promete ${money(def.prize * 100)}. Quedó anotado en tu libreta, en Peces.`);
    }
    return lines.length > 0 ? { teller, lines } : null;
  }

  /** Tecla de la barra con la mochila abierta. */
  slotKey(slot: number): void { if (this.open === "notebook" && this.#bookTab === "pack") this.#bag.assign(this.#host.sim().snapshot(), slot); }

  hide(): void { this.#stopListening(); this.open = null; this.root.replaceChildren(); }

  #listening: KeyName | null = null;
  #stopListening: () => void = () => undefined;

  #draw(first = false): void {
    if (this.open === null) return;
    const s = this.#host.sim().snapshot(), focused = document.activeElement?.getAttribute("data-focus"), scroll = this.root.querySelector(".body")?.scrollTop ?? 0;
    const panel = this.open === "shop" ? this.#shop(s) : this.open === "notebook" ? this.#notebook(s) : this.open === "pond" ? this.#farm.pond(s) : this.open === "buyer" ? this.#market.sale(s, "granja") : this.open === "city" ? this.#travel.draw(s) : this.open === "cargo" ? this.#travel.cargo(s) : this.open === "board" ? this.#crew.board(s) : this.open === "worker" ? this.#crew.sheet(s) : this.open === "plant" ? this.#farm.plant(s) : this.#menu();
    if (this.#talk) panel.querySelector(".body")?.prepend(h("div", { class: "tale" }, h("strong", {}, TELLERS[this.#talk.teller].name), ...this.#talk.lines.map((line) => h("p", {}, line))));
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    const layer = h("div", { class: "panel-layer", onclick: (e) => { if (e.target === layer) this.#host.close(); }, onkeydown: (e) => { this.#trapFocus(e as KeyboardEvent, panel); } }, panel);
    if (!first) { layer.style.animation = "none"; panel.style.animation = "none"; }
    this.root.replaceChildren(layer);
    const body = panel.querySelector(".body");
    if (body && !first) body.scrollTop = scroll;
    if (this.#farm.takeUnfolded()) panel.querySelector(".drawer")?.scrollIntoView({ block: "end" });
    const target = focused ? [...panel.querySelectorAll<HTMLElement>("[data-focus]")].find((el) => el.dataset["focus"] === focused && !(el instanceof HTMLButtonElement && el.disabled)) : undefined;
    (target ?? panel.querySelector<HTMLElement>(first ? "[data-first]" : "button:not(:disabled)") ?? panel.querySelector<HTMLElement>("button"))?.focus({ preventScroll: true });
  }

  #trapFocus(e: KeyboardEvent, panel: HTMLElement): void {
    if (e.key !== "Tab") return;
    const list = [...panel.querySelectorAll<HTMLElement>("button:not(:disabled), input")], at = list.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    list[(at + (e.shiftKey ? -1 : 1) + list.length) % list.length]?.focus();
  }

  #tabs<T extends string>(list: readonly (readonly [T, string])[], current: T, pick: (tab: T) => void): HTMLElement {
    return h("div", { class: "tabs", role: "tablist" }, ...list.map(([id, label]) => h("button", { role: "tab", "aria-selected": String(id === current), "data-focus": `tab-${id}`, "data-first": id === current, onclick: () => { this.#host.sound("tap"); this.#message = ""; pick(id); this.#draw(); } }, label)));
  }
  #close(text: string): HTMLButtonElement { return h("button", { "data-focus": "close", onclick: () => { this.#host.close(); } }, text); }
  #picture(id: string, name: string): HTMLImageElement { return h("img", { src: this.#host.thumbnails.get(id) ?? "", alt: name, draggable: "false" }); }

  #shop(s: GameSnapshot): HTMLElement {
    return h("section", { class: "panel paper", "aria-label": "Puesto de doña Meche" },
      h("header", {}, h("div", { style: "flex:1" }, h("h2", {}, "Puesto de doña Meche"), h("p", {}, `Traes ${money(s.moneyCents)}`)), this.#tabs([["sell", "Vender"], ["buy", "Comprar"], ["farm", "Granja"]], this.#shopTab, (tab) => { this.#shopTab = tab; })),
      ...(this.#shopTab === "sell" ? this.#sell(s) : this.#shopTab === "buy" ? this.#buy(s) : [...this.#farm.shop(s), h("footer", {}, h("span", { role: "status" }, this.#message || (s.standOpen ? "" : "El puesto ya cerró. Abre a las 6:00.")), this.#close("Volver al lago"))]));
  }

  #sell(s: GameSnapshot): HTMLElement[] {
    const { catch: fish } = s.inventory, sim = this.#host.sim();
    if (fish.length === 0) return [h("div", { class: "body" }, h("p", { class: "empty" }, "No traes pescado. Doña Meche paga por kilo, y paga mejor lo recién sacado.")), h("footer", {}, h("span", {}, this.#message), this.#close("Volver al lago"))];
    const chosen = fish.filter((c) => !this.#unselected.has(c.stackId)).map((c) => c.stackId), total = sim.quoteCatch(chosen);
    const rows = [...fish].sort((a, b) => a.speciesId.localeCompare(b.speciesId) || b.weightKg - a.weightKg).map((c) => {
      const name = NAMES.get(c.speciesId) ?? c.speciesId;
      return h("label", { class: "row sale" },
        h("input", { type: "checkbox", checked: !this.#unselected.has(c.stackId), "data-focus": `pick-${c.stackId}`, "aria-label": `Vender ${name}`, onchange: () => { if (!this.#unselected.delete(c.stackId)) this.#unselected.add(c.stackId); this.#host.sound("tap"); this.#draw(); } }),
        this.#picture(c.speciesId, name), h("div", {}, h("strong", {}, name), h("small", {}, freshnessWord(c.freshness))), h("span", { class: "num" }, weight(c.weightKg)), h("span", { class: "num" }, money(sim.quoteCatch([c.stackId]))));
    });
    return [
      h("div", { class: "body" }, h("div", { class: "rows" }, ...rows), h("p", { style: "margin-top:.8rem;color:var(--ink-soft)" }, "Si vendes mucho de una misma especie el precio baja, y se recupera con los días.")),
      h("footer", {}, h("div", { class: "total" }, h("small", {}, this.#message || `${chosen.length} de ${fish.length} piezas`), money(total)), h("div", { style: "display:flex;gap:.7rem" }, this.#close("Volver al lago"),
        h("button", { class: "main", "data-focus": "sell", "data-first": true, disabled: chosen.length === 0 || !s.standOpen, onclick: () => { this.#run(sim.dispatch("shop.sellCatch", { stackIds: chosen })); } }, s.standOpen ? "Vender" : "Cerrado"))),
    ];
  }

  #run(result: { ok: boolean; error?: CommandError }): boolean {
    this.#message = result.ok ? "" : (ERRORS[result.error ?? "wrong_state"] ?? "Ahora no se puede.");
    if (!result.ok) this.#host.sound("refuse");
    this.#draw();
    return result.ok;
  }

  #itemRow(item: ItemDef, s: GameSnapshot): HTMLElement {
    const tierOf = (id: string | null): number => { const item = items.find((i) => i.id === id); return item && "tier" in item ? item.tier : 0; };
      const spare = item.kind === "equipment" ? (s.farm.equipment[item.id] ?? 0) : 0, owned = (item.kind === "equipment" && item.role === "kit" && spare > 0) || (item.kind === "rod" && item.tier <= tierOf(s.gear.bestRodId)) || (item.kind === "backpack" && item.tier <= tierOf(s.gear.backpackId));
      const short = item.price * 100 - s.moneyCents, have = item.kind === "bait" ? (s.gear.baits[item.id] ?? 0) : 0;
      const label = owned ? "Ya lo tienes" : short > 0 ? `Te faltan ${money(short + 99)}` : `Comprar por $${item.price.toLocaleString("es-MX")}`;
      const detail = item.kind === "rod" ? ` Alcanza ${item.castM} m.` : have > 0 ? ` Te quedan ${have}.` : spare > 0 && !owned ? ` Tienes ${spare} sin instalar, junto a la bodega.` : "";
      return h("div", { class: "row item" }, this.#picture(item.id, item.name), h("div", {}, h("strong", {}, item.name, owned || short <= 0 ? "" : ` ($${item.price.toLocaleString("es-MX")})`), h("small", {}, item.description + detail)),
        h("button", { class: owned ? "" : "main", "data-focus": `buy-${item.id}`, disabled: owned || short > 0 || !s.standOpen, onclick: () => { this.#run(this.#host.sim().dispatch("shop.buy", { itemId: item.id })); } }, label));
  }

  #buy(s: GameSnapshot): HTMLElement[] {
    const row = (item: ItemDef): HTMLElement => this.#itemRow(item, s);
    return [
      h("div", { class: "body" }, h("h3", { class: "section" }, "Equipo"), ...items.filter((i) => (i.kind === "rod" || i.kind === "backpack") && i.price > 0).map(row), h("h3", { class: "section" }, "Carnada"), ...items.filter((i) => i.kind === "bait").map(row)),
      h("footer", {}, h("span", {}, this.#message || (s.standOpen ? "" : "El puesto ya cerró. Abre a las 6:00.")), this.#close("Volver al lago")),
    ];
  }

  #notebook(s: GameSnapshot): HTMLElement {
    const body = { pack: () => this.#bag.draw(s), company: () => this.#company.notebook(s), fish: () => this.#species(s), ponds: () => this.#farm.notebook(s), crew: () => this.#crew.notebook(s), market: () => this.#market.prices(s), deals: () => this.#market.deals(s), vehicles: () => this.#travel.vehicles(s), map: () => this.#travel.map(s), accounts: () => this.#market.accounts(s), calendar: () => this.#calendar(s) }[this.#bookTab]();
    return h("section", { class: "panel paper notebook", "aria-label": "Libreta" },
      h("header", {}, h("h2", {}, "Libreta"), this.#tabs([["pack", "Mochila"], ["company", "Empresa"], ["fish", "Peces"], ["ponds", "Estanques"], ["crew", "Personal"], ["market", "Mercado"], ["deals", "Pedidos"], ["vehicles", "Vehículos"], ["map", "Mapa"], ["accounts", "Cuentas"], ["calendar", "Calendario"]], this.#bookTab, (tab) => { this.#bookTab = tab; })),
      h("div", { class: "body" }, ...body), h("footer", {}, h("span", {}, this.#message), this.#close("Cerrar")));
  }

  #species(s: GameSnapshot): HTMLElement[] {
    return [...WATERS.flatMap(([region, title]) => [h("h3", { class: "section" }, title), h("div", { class: "species" }, ...species.filter((sp) => fishing.bite[sp.id] !== undefined && sp.region === region).map((sp) => {
      const record = s.log[sp.id], bite = fishing.bite[sp.id];
      if (record === undefined || bite === undefined) return h("div", { class: "entry unknown" }, this.#picture(sp.id, "Silueta de una especie sin descubrir"), h("div", {}, h("strong", {}, "Sin descubrir"), h("small", {}, bite && bite.depthM[0] > 1.2 ? "Vive en lo hondo." : "Se acerca a la orilla.")));
      return h("div", { class: "entry" }, this.#picture(sp.id, sp.name), h("div", {}, h("strong", {}, sp.name), h("small", {}, `${record.count === 1 ? "Una captura" : `${record.count} capturas`}, récord de ${weight(record.bestKg)}. Pica ${hourRange(bite.hours)}.`)));
    }))]), ...this.#legends(s)];
  }

  #legends(s: GameSnapshot): HTMLElement[] {
    const caught = s.legends.filter((l) => l.count > 0).length;
    return [h("h3", { class: "section" }, `Leyendas, ${caught} de ${s.legends.length}`), h("p", { class: "soft" }, "Peces únicos, con nombre. Busca una sombra grande que asoma el lomo y lanza cerca de ella. No se venden: se sueltan, y con los días vuelven más pesados."),
      h("div", { class: "species" }, ...s.legends.map((l) => {
        const def = legendOf(l.id), place = def ? TELLERS[def.teller].place : "";
        if (!def || (!l.heard && l.count === 0)) return h("div", { class: "entry unknown" }, this.#picture(l.id, "Silueta de un pez del que no has oído hablar"), h("div", {}, h("strong", {}, "Un rumor"), h("small", {}, `Cuando hayas pescado más, pregunta ${place}.`)));
        return h("div", { class: `entry${l.count === 0 ? " unknown" : ""}` }, this.#picture(l.id, def.name), h("div", {}, h("strong", {}, def.name), h("small", {}, `${def.kind}. ${def.clue}${l.count > 0 ? ` ${l.count === 1 ? "Un encuentro" : `${l.count} encuentros`}, ${weight(l.bestKg)}.` : ""}${l.owed ? ` Te deben un premio ${place}.` : ""}`)));
      }))];
  }

  #calendar(s: GameSnapshot): HTMLElement[] {
    const { dayOfSeason, season, year, day } = s.date, first = day - dayOfSeason, notes = (d: number): string[] => [...s.commerce.contracts.filter((c) => day + c.dueInDays === d).map((c) => `Entrega para ${c.client}`), ...(eventOn(d) ? [eventOn(d)?.name ?? ""] : [])];
    const peak = species.filter((sp) => sp.seasonPeak === season && (sp.region === "valley" || s.commerce.company.highlands)).map((sp) => sp.name.toLowerCase()), days = Array.from({ length: economy.calendar.daysPerSeason }, (_, i) => ({ i, notes: notes(first + i), fair: eventOn(first + i) !== null, due: s.commerce.contracts.some((c) => c.dueInDays === i - dayOfSeason) }));
    const event = market.events.find((e) => e.season === season);
    return [h("h3", { class: "section" }, `${SEASONS[season]}, año ${year + 1}`), h("div", { class: "calendar" }, ...days.map(({ i, notes: list, fair, due }) => h("span", { class: `${i < dayOfSeason ? "past" : i === dayOfSeason ? "today" : ""}${fair ? " fair" : ""}${due ? " due" : ""}`, title: list.join(". ") || undefined, "aria-current": i === dayOfSeason ? "date" : undefined }, String(i + 1)))),
      ...(event ? [h("p", {}, h("i", { class: "key fair" }), `${event.name}, días ${event.from + 1} a ${event.to + 1}. ${event.text}`)] : []), h("p", {}, h("i", { class: "key due" }), "Fecha límite de un pedido."), ...(peak.length > 0 ? [h("p", {}, `Es temporada de ${peak.join(" y ")}: se paga mejor.`)] : []),
      h("p", { class: "soft" }, `El puesto de doña Meche abre ${hourRange(fishing.standHours)}. Para adelantar la noche, duerme en tu casa${s.commerce.company.highlands ? " o en la cabaña de la sierra" : ""}.`)];
  }

  #menu(): HTMLElement {
    const settings = this.#host.settings();
    const slider = (key: "master" | "effects" | "ambient" | "music" | "sensitivity" | "textSize", label: string, min: number, max: number): HTMLElement[] => {
      const out = h("output", {}, `${Math.round(settings[key] * 100)}%`), input = h("input", { type: "range", id: `op-${key}`, min, max, step: 0.05, value: settings[key], "data-focus": key, oninput: () => { out.textContent = `${Math.round(Number(input.value) * 100)}%`; if (key !== "textSize") this.#host.changeSettings({ [key]: Number(input.value) }); }, onchange: () => { this.#host.changeSettings({ [key]: Number(input.value) }); } });
      return [h("label", { for: `op-${key}` }, label), input, out];
    };
    const options = (): HTMLElement[] => [h("div", { class: "options" },
      ...slider("master", "Volumen general", 0, 1), ...slider("effects", "Efectos", 0, 1), ...slider("ambient", "Naturaleza", 0, 1), ...slider("music", "Música", 0, 1), ...slider("sensitivity", "Giro de cámara", 0.3, 2.5), ...slider("textSize", "Tamaño del texto", 0.85, 1.4),
      h("span", {}, "Calidad gráfica"), h("div", { class: "choice" }, ...([["auto", "Automática"], ["low", "Ligera"], ["medium", "Media"], ["high", "Alta"]] as const).map(([id, label]) => h("button", { "aria-pressed": String(settings.quality === id), "data-focus": `q-${id}`, onclick: () => { this.#host.sound("tap"); this.#host.changeSettings(id === "auto" ? { quality: id, autoQuality: "high" } : { quality: id }); this.#draw(); } }, label))),
      h("span", {}, "Cuadros por segundo"), h("div", { class: "choice" }, ...([[false, "Ocultar"], [true, "Mostrar"]] as const).map(([on, label]) => h("button", { "aria-pressed": String(settings.showFps === on), "data-focus": `fps-${String(on)}`, onclick: () => { this.#host.sound("tap"); this.#host.changeSettings({ showFps: on }); this.#draw(); } }, label)))),
      h("p", { style: "margin-top:1rem" }, h("button", { class: "plain", onclick: () => { this.#host.changeSettings(DEFAULTS); this.#draw(); } }, "Restablecer opciones"))];
    const { keys } = settings, set = (name: KeyName): HTMLElement => h("button", { class: "bind", "data-focus": `key-${name}`, "aria-pressed": String(this.#listening === name), onclick: () => { this.#listen(name); } }, this.#listening === name ? "Presiona una tecla" : keyLabel(keys[name]));
    const controls = (): HTMLElement[] => [h("p", { class: "soft" }, "Haz clic en una tecla para cambiarla."),
      h("div", { class: "keys" }, ...CONTROLS.flatMap(([names, text]) => [h("span", { class: "set" }, ...names.map((k) => (k in keys ? set(k as KeyName) : h("kbd", {}, k)))), h("span", {}, text)])),
      h("h3", { class: "section" }, "Con mando"), h("p", { class: "soft" }, "Conéctalo y aprieta cualquier botón: el juego lo reconoce solo."),
      h("div", { class: "keys" }, ...PAD_CONTROLS.flatMap(([k, text]) => [h("span", {}, h("kbd", {}, k)), h("span", {}, text)]))];
    return h("section", { class: "panel paper", "aria-label": "Menú" },
      h("header", {}, h("h2", {}, "En pausa"), this.#tabs([["options", "Opciones"], ["controls", "Controles"]], this.#menuTab, (tab) => { this.#menuTab = tab; })),
      h("div", { class: "body" }, ...(this.#menuTab === "options" ? options() : controls())),
      h("footer", {}, h("span", { role: "status" }, this.#message || (this.#host.persistent ? (this.#host.trial() ? "Partida de prueba. Se guarda sola, aparte de la tuya." : "La partida se guarda sola.") : "Este navegador no permite guardar: la partida se pierde al cerrar.")), h("div", { style: "display:flex;gap:.7rem;flex-wrap:wrap;justify-content:flex-end" },
        h("button", { "data-focus": "title", onclick: () => { this.#host.toTitle(); } }, "Ir a la portada"),
        this.#host.persistent && h("button", { "data-focus": "save", onclick: () => { void this.#host.saveNow().then((ok) => { this.#message = ok ? "Partida guardada." : "No se pudo guardar."; this.#draw(); }); } }, "Guardar"),
        h("button", { class: "main", "data-focus": "close", onclick: () => { this.#host.close(); } }, "Seguir jugando"))));
  }

  /** Espera la siguiente tecla y la asigna. Escucha antes que nadie para que no abra ni cierre nada. */
  #listen(name: KeyName): void {
    this.#stopListening();
    this.#host.sound("tap");
    const hear = (e: KeyboardEvent): void => {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.#stopListening();
      if (assignable(e.code)) { this.#message = ""; this.#host.changeSettings({ keys: rebind(this.#host.settings().keys, name, e.code) }); }
      else this.#message = e.code === "Escape" ? "" : "Esa tecla ya tiene un uso fijo. Prueba con una letra.";
      this.#draw();
    };
    window.addEventListener("keydown", hear, { capture: true });
    this.#listening = name;
    this.#stopListening = () => { window.removeEventListener("keydown", hear, { capture: true }); this.#listening = null; this.#stopListening = () => undefined; };
    this.#draw();
  }

  /** Tarjeta de un pez legendario: no hay nada que decidir, solo se le mira y se le suelta. */
  static legendCard(host: PanelHost, { id, weightKg, isFirst, bestKg }: { id: string; weightKg: number; isFirst: boolean; bestKg: number }): HTMLElement {
    const def = legendOf(id), owner = def ? TELLERS[def.teller] : null, free = def?.name.startsWith("La ") ? "Suéltala" : "Suéltalo";
    return h("section", { class: "catch paper", "aria-label": "Captura legendaria" }, h("div", { class: "stamp" }, isFirst ? "Leyenda" : weightKg >= bestKg ? "Más grande que nunca" : "Otra vez tú"),
      h("h2", {}, def?.name ?? id), h("p", { class: "big num" }, weight(weightKg)),
      h("p", {}, isFirst ? `${def?.kind ?? "Pez"} de los que no hay dos. ${free} y ve a contarlo ${owner?.place ?? ""}: hay un premio esperando.` : `Volvió, y con más peso. ${free} para que siga creciendo.`),
      h("div", { class: "choices" }, h("button", { class: "main", onclick: () => { host.resolveCatch(false); } }, "Soltar", h("kbd", {}, keyShown("E")))));
  }

  /** Tarjeta del pez recién sacado. */
  static catchCard(host: PanelHost, fish: { speciesId: string; weightKg: number; fits: boolean; isNew: boolean; isRecord: boolean }): HTMLElement {
    return h("section", { class: "catch paper", "aria-label": "Captura" },
      fish.isNew ? h("div", { class: "stamp" }, "Especie nueva") : fish.isRecord ? h("div", { class: "stamp" }, "Tu récord") : null,
      h("h2", {}, NAMES.get(fish.speciesId) ?? fish.speciesId), h("p", { class: "big num" }, weight(fish.weightKg)),
      h("p", {}, fish.fits ? "Llévalo al puesto mientras esté fresco, o devuélvelo al agua." : "No cabe en la mochila. Vende algo antes de llenarla."),
      h("div", { class: "choices" }, h("button", { class: "main", disabled: !fish.fits, onclick: () => { host.resolveCatch(true); } }, "Guardar", h("kbd", {}, keyShown("E"))), h("button", { onclick: () => { host.resolveCatch(false); } }, "Soltar", h("kbd", {}, keyShown("R")))));
  }
}
