import { items, species } from "@aqua/content";
import type { CatchStack, GameSnapshot } from "@aqua/sim";
import type { PanelKit } from "./farm-panels.ts";
import { h, icon, ICONS, weight } from "./dom.ts";

const NAMES = new Map([...species, ...items].map((s) => [s.id, s.name]));
const CELLS = 18;
export const freshnessWord = (f: number): string => (f > 0.8 ? "Recién sacado" : f > 0.5 ? "Fresco" : f > 0.2 ? "Pierde frescura" : "Ya casi no sirve");

/** Casilla con su imagen y su cantidad. La usan la mochila y la barra de la pantalla. */
export const slotFace = (id: string | null, pictures: ReadonlyMap<string, string>, count: number | null): Node[] => [id === null ? null : h("img", { src: pictures.get(id) ?? "", alt: "", draggable: "false", class: id.startsWith("rod_") ? "long" : "" }), count === null ? null : h("span", { class: "count num" }, String(count))].filter((n) => n !== null);

interface Tile { readonly id: string; readonly count: number | null; readonly fish: readonly CatchStack[] }
/** De dónde salió lo que se arrastra: un espacio de la barra o la mochila. */
interface Dragged { readonly id: string; readonly slot: number | null }

/** Pestaña de la mochila: casillas que se arrastran, o que se eligen y se colocan con clic o con las teclas 1 a 5. */
export class BagPanel {
  readonly #kit: PanelKit;
  #picked: string | null = null;
  #dragged: Dragged | null = null;
  #hovered: string | null = null;

  constructor(kit: PanelKit) { this.#kit = kit; }

  reset(): void { this.#picked = this.#dragged = this.#hovered = null; }

  draw(s: GameSnapshot): HTMLElement[] {
    const { gear, inventory } = s, inBar = new Set(gear.bar), stacks = new Map<string, CatchStack[]>();
    for (const c of inventory.catch) stacks.set(c.speciesId, [...(stacks.get(c.speciesId) ?? []), c]);
    const count = (id: string): number | null => gear.baits[id] ?? null;
    const loose = [...gear.rods, ...Object.keys(gear.baits), ...((s.farm.equipment["test_kit"] ?? 0) > 0 ? ["test_kit"] : [])].filter((id) => !inBar.has(id));
    const tiles: Tile[] = [...[...stacks].map(([id, fish]) => ({ id, count: fish.length, fish })), ...loose.map((id) => ({ id, count: count(id), fish: [] }))];
    const pack = items.find((i) => i.id === gear.backpackId), blanks = Math.max(0, CELLS - tiles.length);
    if (this.#picked !== null && !tiles.some((t) => t.id === this.#picked) && !inBar.has(this.#picked)) this.#picked = null;
    return [h("div", { class: "bag" },
      h("div", { class: "worn" }, h("div", { class: "self" }, h("img", { class: "face", src: this.#kit.host.selfPortrait(), alt: "Tú" }), h("button", { "data-focus": "dress", onclick: () => { this.#kit.host.dressUp(); } }, "Cambiar de aspecto")), h("h3", { class: "section" }, "Equipado"),
        this.#worn("Caña", gear.rodId, null, (id) => { if (gear.rods.includes(id)) this.#useRod(s, id); }),
        this.#worn("Carnada", gear.activeBait, gear.activeBait === null ? null : count(gear.activeBait), (id) => { if (id in gear.baits) this.#useBait(id); }),
        h("div", { class: "worn-row" }, h("div", { class: "slot" }, ...(pack ? this.#face(pack.id, null) : [icon(ICONS.pack)])), h("p", {}, h("strong", {}, "Mochila"), pack ? pack.name : "De lona"))),
      h("div", {}, h("h3", { class: "section" }, "Lo que llevas", h("span", { class: "num" }, `${inventory.usedKg.toFixed(1)} de ${inventory.capacityKg} kg`)),
        this.#dropZone(h("div", { class: "grid" }, ...tiles.map((t) => this.#tile(t)), ...Array.from({ length: blanks }, () => h("div", { class: "slot" }))), (d) => { if (d.slot !== null) this.#arrange(d.slot, null); }))),
      h("h3", { class: "section" }, "Barra rápida"),
      h("div", { class: "bar-row" }, ...gear.bar.map((id, slot) => this.#barSlot(s, id, slot, id === null ? null : count(id)))),
      h("div", { class: "about" }, ...this.#about(s, tiles.find((t) => t.id === this.#picked) ?? null)),
    ];
  }

  /** Tecla 1 a 5 con el panel abierto: pone ahí lo que se señala o lo elegido. */
  assign(s: GameSnapshot, slot: number): void {
    const id = this.#hovered ?? this.#picked;
    if (id !== null) this.#put(s, slot, id);
  }

  #face(id: string | null, count: number | null): Node[] { return slotFace(id, this.#kit.host.thumbnails, count); }
  #fits(s: GameSnapshot, id: string): boolean { return s.gear.rods.includes(id) || id in s.gear.baits || id === "test_kit"; }

  #put(s: GameSnapshot, slot: number, id: string): void {
    if (!this.#fits(s, id)) { this.#kit.host.sound("refuse"); this.#kit.say("El pescado no va en la barra. Véndelo antes de que pierda frescura."); return; }
    this.#picked = null;
    this.#arrange(slot, id);
  }
  #arrange(slot: number, itemId: string | null): void { this.#kit.host.sound("tap"); this.#kit.run(this.#kit.host.sim().dispatch("inventory.arrange", { slot, itemId })); }
  #useBait(itemId: string | null): void { this.#kit.host.sound("tap"); this.#kit.run(this.#kit.host.sim().dispatch("inventory.useBait", { itemId })); }
  /** La saca: si no está en la barra, toma el lugar de la caña en uso. */
  #useRod(s: GameSnapshot, id: string): void {
    const { bar, rodId } = s.gear, sim = this.#kit.host.sim(), at = [bar.indexOf(id), bar.indexOf(rodId), bar.indexOf(null)].find((i) => i >= 0) ?? 0;
    this.#kit.host.sound("tap");
    if (bar[at] !== id && !this.#kit.run(sim.dispatch("inventory.arrange", { slot: at, itemId: id }))) return;
    this.#kit.run(sim.dispatch("inventory.hold", { slot: at }));
  }

  #drag(el: HTMLElement, dragged: Dragged): HTMLElement {
    el.draggable = true;
    el.addEventListener("dragstart", (e) => { this.#dragged = dragged; e.dataTransfer?.setData("text/plain", dragged.id); if (e.dataTransfer) e.dataTransfer.effectAllowed = "move"; });
    el.addEventListener("dragend", () => { this.#dragged = null; });
    el.addEventListener("pointerenter", () => { this.#hovered = dragged.id; });
    el.addEventListener("pointerleave", () => { this.#hovered = null; });
    return el;
  }
  #dropZone(el: HTMLElement, take: (dragged: Dragged) => void): HTMLElement {
    el.addEventListener("dragover", (e) => { if (this.#dragged) { e.preventDefault(); el.classList.add("over"); } });
    el.addEventListener("dragleave", (e) => { if (!el.contains(e.relatedTarget as Node | null)) el.classList.remove("over"); });
    el.addEventListener("drop", (e) => { e.preventDefault(); el.classList.remove("over"); const dragged = this.#dragged; this.#dragged = null; if (dragged) take(dragged); });
    return el;
  }
  #pick(id: string): void { this.#kit.host.sound("tap"); this.#picked = this.#picked === id ? null : id; this.#kit.say(""); }

  #tile({ id, count, fish }: Tile): HTMLElement {
    const name = NAMES.get(id) ?? id, fresh = fish.length === 0 ? null : fish.reduce((sum, c) => sum + c.freshness, 0) / fish.length;
    const fill = fresh === null ? null : h("span", { class: `fresh${fresh > 0.5 ? "" : " low"}` }, h("i", { style: `width:${Math.round(fresh * 100)}%` }));
    return this.#drag(h("button", { class: "slot", "data-focus": `tile-${id}`, title: name, "aria-label": count === null ? name : `${name}, ${count}`, "aria-pressed": String(this.#picked === id), onclick: () => { this.#pick(id); } }, ...this.#face(id, count), fill), { id, slot: null });
  }

  #worn(label: string, id: string | null, count: number | null, take: (id: string) => void): HTMLElement {
    const slot = h("div", { class: "slot" }, ...this.#face(id, count));
    return h("div", { class: "worn-row" }, this.#dropZone(slot, (d) => { take(d.id); }), h("p", {}, h("strong", {}, label), id === null ? "Anzuelo solo" : NAMES.get(id) ?? id));
  }

  #barSlot(s: GameSnapshot, id: string | null, slot: number, count: number | null): HTMLElement {
    const name = id === null ? "vacío, manos libres" : NAMES.get(id) ?? id, el = h("button", { class: "slot", "data-focus": `bar-${slot}`, "aria-label": `Espacio ${slot + 1}: ${name}`, "aria-pressed": String(id !== null && this.#picked === id), onclick: () => {
      if (this.#picked !== null && this.#picked !== id && (id === null || this.#fits(s, this.#picked))) this.#put(s, slot, this.#picked);
      else if (id !== null) this.#pick(id);
    } }, h("b", { class: "slot-key" }, String(slot + 1)), ...this.#face(id, count));
    this.#dropZone(el, (d) => { this.#put(s, slot, d.id); });
    return id === null ? el : this.#drag(el, { id, slot });
  }

  /** Qué es lo elegido y qué se puede hacer con ello. */
  #about(s: GameSnapshot, tile: Tile | null): (HTMLElement | null)[] {
    const id = this.#picked, { gear } = s;
    if (id === null) return [h("p", { class: "soft" }, "Arrastra a la barra lo que quieras tener a la mano, o señálalo y pulsa del 1 al 5. Un espacio vacío te deja las manos libres.")];
    if (tile && tile.fish.length > 0) {
      const { fish } = tile, sim = this.#kit.host.sim(), kg = fish.reduce((sum, c) => sum + c.weightKg, 0);
      return [h("h3", {}, `${NAMES.get(id) ?? id}, ${fish.length === 1 ? "una pieza" : `${fish.length} piezas`}`), h("p", { class: "soft" }, `${weight(kg)} en total.`),
        h("div", { class: "pieces" }, ...[...fish].sort((a, b) => b.weightKg - a.weightKg).map((c) => h("div", {}, h("span", { class: "num" }, weight(c.weightKg)), h("small", {}, freshnessWord(c.freshness)), h("button", { class: "plain", "data-focus": `drop-${c.stackId}`, onclick: () => { this.#kit.host.sound("tap"); this.#kit.run(sim.dispatch("inventory.discard", { stackId: c.stackId })); } }, "Tirar"))))];
    }
    const item = items.find((i) => i.id === id), slot = gear.bar.indexOf(id), hooked = gear.activeBait === id;
    return [h("h3", {}, item?.name ?? id), h("p", { class: "soft" }, item?.description ?? ""), h("div", { class: "acts" },
      item?.kind === "bait" ? h("button", { class: hooked ? "" : "main", "data-focus": `bait-${id}`, onclick: () => { this.#useBait(hooked ? null : id); } }, hooked ? "Quitar del anzuelo" : "Poner en el anzuelo") : null,
      item?.kind === "rod" && gear.inHand !== id ? h("button", { class: "main", "data-focus": "use-rod", onclick: () => { this.#useRod(s, id); } }, "Usar esta caña") : null,
      slot >= 0 ? h("button", { "data-focus": "unbar", onclick: () => { this.#arrange(slot, null); } }, "Quitar de la barra") : null)];
  }
}
