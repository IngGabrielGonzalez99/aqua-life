import { wardrobe } from "@aqua/content";
import type { GarmentField, Look, LookField } from "@aqua/content";
import { changeLook, createRng, isReplaced, lookChoices, randomLook } from "@aqua/sim";
import type { WebGLRenderer } from "three";
import { outfitOf } from "../character/casting.ts";
import { Photographer } from "../render/portraits.ts";
import type { Crop } from "../render/portraits.ts";
import { h, icon } from "../ui/dom.ts";
import { Studio } from "./studio.ts";
import type { View } from "./studio.ts";

type Tab = "who" | "body" | "face" | "hair" | "hat" | "top" | "bottom";
const TABS: readonly (readonly [Tab, string, View])[] = [["who", "Personajes", "whole"], ["body", "Cuerpo", "whole"], ["face", "Rostro", "face"], ["hair", "Cabello", "hair"], ["hat", "Sombrero", "hat"], ["top", "Arriba", "torso"], ["bottom", "Abajo", "legs"]];
/** Cómo se presenta cada campo: con fotos, con muestras de color o con palabras. */
interface Section { readonly field: LookField; readonly label: string; readonly as: "photos" | "colors" | "words"; readonly crop?: Crop; readonly yaw?: number; readonly view?: View }
const HEAD: readonly LookField[] = ["skin", "face", "figure", "build", "eyes", "hair", "hairColor", "beard", "freckles", "glasses"], garment = (field: GarmentField, label: string, crop: Crop, view: View, yaw: number): Section[] => [{ field, label, as: "photos", crop, view, yaw }, { field: `${field}Color`, label: "Color", as: "colors", view }];
const SECTIONS: Readonly<Record<Exclude<Tab, "who">, readonly Section[]>> = {
  body: [{ field: "skin", label: "Piel", as: "colors" }, { field: "build", label: "Complexión", as: "words" }, { field: "figure", label: "Silueta", as: "words" }],
  face: [{ field: "face", label: "Forma", as: "photos", crop: "face", yaw: 0.34 }, { field: "eyes", label: "Ojos", as: "colors" }, { field: "beard", label: "Barba", as: "photos", crop: "face", yaw: 0.34 }, { field: "glasses", label: "Lentes", as: "words" }, { field: "freckles", label: "Pecas", as: "words" }],
  hair: [{ field: "hair", label: "Peinado", as: "photos", crop: "face", yaw: 0.72 }, { field: "hairColor", label: "Color", as: "colors" }],
  hat: garment("hat", "Sombrero", "face", "hat", 0.5),
  top: [...garment("top", "Prenda", "torso", "torso", 0.32), ...garment("layer", "Encima", "torso", "torso", 0.32)],
  bottom: [...garment("bottom", "Pantalón", "legs", "legs", 0.4), ...garment("shoes", "Calzado", "feet", "feet", 0.7)],
};
/** De qué depende cada foto: si nada de esto cambió, sirve la que ya se tomó. */
const DEPENDS: Readonly<Record<Crop, readonly LookField[]>> = {
  face: [...HEAD, "hat", "hatColor", "top", "topColor", "layer", "layerColor"], bust: [...HEAD, "hat", "hatColor", "top", "topColor", "layer", "layerColor"],
  torso: [...HEAD, "top", "topColor", "layer", "layerColor", "bottom", "bottomColor"], legs: ["skin", "figure", "build", "top", "topColor", "bottom", "bottomColor", "shoes", "shoesColor"], feet: ["skin", "figure", "build", "bottom", "bottomColor", "shoes", "shoesColor"],
  whole: [...HEAD, "hat", "hatColor", "top", "topColor", "layer", "layerColor", "bottom", "bottomColor", "shoes", "shoesColor"],
};
const WIDTH = 208, HEIGHT = 236, MAX_PHOTOS = 420, MAX_UNDO = 40;
const TURN_LEFT = "M4 12a8 8 0 1 0 2.6-5.9|M3.6 3.6l.7 4.2 4.2-.7", TURN_RIGHT = "M20 12a8 8 0 1 1-2.6-5.9|M20.4 3.6l-.7 4.2-4.2-.7";

export interface Fitting { readonly look: Look; readonly title: string; readonly about: string; readonly confirm: string; readonly cancel: string; readonly done: (look: Look) => void; readonly back: () => void }

/** Creador de personaje: la hoja con las opciones y el estudio donde la persona se ve en vivo. */
export class Wardrobe {
  readonly root = h("div");
  readonly #studio: Studio;
  readonly #photographer: Photographer;
  readonly #sound: (name: "tap" | "paper" | "shutter") => void;
  readonly #photos = new Map<string, string>();
  /** Fotos que faltan: se toma una por cuadro para no detener la imagen. */
  #pending: { readonly key: string; readonly look: Look; readonly crop: Crop; readonly yaw: number }[] = [];
  #fitting: Fitting | null = null;
  #look: Look;
  #tab: Tab = "who";
  #worn = "";
  readonly #undo: Look[] = [];
  readonly #rng = createRng(crypto.getRandomValues(new Uint32Array(1))[0] ?? 1);

  constructor(renderer: WebGLRenderer, look: Look, sound: (name: "tap" | "paper" | "shutter") => void) {
    this.#look = look;
    this.#sound = sound;
    this.#studio = new Studio(look);
    this.#photographer = new Photographer(renderer, WIDTH, HEIGHT);
    window.addEventListener("resize", () => { this.#measure(); });
  }

  get scene(): Studio["scene"] { return this.#studio.scene; }
  get camera(): Studio["camera"] { return this.#studio.camera; }

  open(fitting: Fitting, tab: Tab): void {
    this.#fitting = fitting; this.#look = fitting.look; this.#tab = tab; this.#undo.length = 0;
    this.#sound("paper");
    this.#draw(true);
    this.#wear();
    this.#studio.show(this.#viewOf(tab));
    this.#studio.snap();
  }

  /** Sale sin cambiar nada. */
  cancel(): void { const back = this.#fitting?.back; this.#close(); this.#sound("paper"); back?.(); }
  #confirm(): void {
    const done = this.#fitting?.done;
    this.#close();
    this.#sound("shutter");
    // El destello de la foto queda encima de lo que siga
    const flash = h("div", { class: "flash" });
    flash.addEventListener("animationend", () => { flash.remove(); });
    this.root.append(flash);
    done?.(this.#look);
  }
  #close(): void { this.#fitting = null; this.#pending = []; this.root.replaceChildren(); }

  /** `turn` gira a la persona: viene de la palanca derecha del mando. */
  update(dt: number, turn: number): void {
    if (turn !== 0) this.#studio.turn(turn * dt * 3.2);
    this.#studio.update(dt, window.innerWidth, window.innerHeight);
    const next = this.#pending.shift();
    if (!next) return;
    const url = this.#photos.get(next.key) ?? this.#photographer.shoot(outfitOf(next.look), { crop: next.crop, yaw: next.yaw });
    if (this.#photos.size >= MAX_PHOTOS) { const oldest = this.#photos.keys().next().value; if (oldest !== undefined) this.#photos.delete(oldest); }
    this.#photos.set(next.key, url);
    for (const img of this.root.querySelectorAll<HTMLImageElement>("img[data-photo]")) if (img.dataset["photo"] === next.key) { img.src = url; img.removeAttribute("data-photo"); }
  }

  #viewOf(tab: Tab): View { return TABS.find(([id]) => id === tab)?.[2] ?? "whole"; }
  /** Al elegir peinado se quita el sombrero, para verlo completo. */
  #bare(look: Look): Look { return this.#tab === "hair" ? changeLook(look, "hat", "none") : look; }
  #wear(): void { const look = this.#bare(this.#look), key = JSON.stringify(look); if (key !== this.#worn) { this.#worn = key; this.#studio.wear(look); } }

  #set(look: Look, view: View): void {
    if (JSON.stringify(look) === JSON.stringify(this.#look)) return;
    this.#undo.push(this.#look);
    if (this.#undo.length > MAX_UNDO) this.#undo.shift();
    this.#change(look, view);
  }
  #change(look: Look, view: View): void { this.#look = look; this.#sound("tap"); this.#studio.show(view); this.#wear(); this.#draw(); }

  #measure(): void {
    const panel = this.root.querySelector(".panel")?.getBoundingClientRect();
    if (!panel) return;
    const below = panel.width > window.innerWidth * 0.8;
    this.#studio.frame(below ? 1 - panel.top / window.innerHeight : panel.right / window.innerWidth, below);
  }

  // ---------- Hoja ----------

  #photo(look: Look, crop: Crop, yaw: number, name: string): HTMLImageElement {
    const key = `${crop}|${yaw}|${DEPENDS[crop].map((f) => look[f]).join()}`, ready = this.#photos.get(key);
    if (ready === undefined) this.#pending.push({ key, look, crop, yaw });
    return h("img", { ...(ready === undefined ? { "data-photo": key } : { src: ready }), alt: name, width: WIDTH / 2, height: HEIGHT / 2, draggable: "false" });
  }

  #draw(first = false): void {
    const f = this.#fitting;
    if (!f) return;
    const focused = document.activeElement?.getAttribute("data-focus"), scroll = this.root.querySelector(".body")?.scrollTop ?? 0;
    this.#pending = [];
    const pick = (tab: Tab): void => { this.#sound("tap"); this.#tab = tab; this.#studio.show(this.#viewOf(tab)); this.#wear(); this.#draw(); this.root.querySelector(".body")?.scrollTo(0, 0); };
    const tabs = h("div", { class: "tabs", role: "tablist", "aria-orientation": "vertical" }, ...TABS.map(([id, label]) => h("button", { role: "tab", "aria-selected": String(id === this.#tab), "data-focus": `tab-${id}`, onclick: () => { pick(id); } }, label)));
    const panel = h("section", { class: "panel paper", role: "dialog", "aria-label": f.title },
      h("header", {}, h("div", {}, h("h2", {}, f.title), h("p", {}, f.about))), h("div", { class: "leaf" }, tabs, h("div", { class: "body" }, ...(this.#tab === "who" ? this.#people() : SECTIONS[this.#tab].map((s) => this.#section(s))))),
      h("footer", {}, h("button", { "data-focus": "back", onclick: () => { this.cancel(); } }, f.cancel), h("div", { class: "acts" },
        h("button", { "data-focus": "undo", class: "plain", disabled: this.#undo.length === 0, onclick: () => { const last = this.#undo.pop(); if (last) this.#change(last, this.#viewOf(this.#tab)); } }, "Deshacer"),
        h("button", { "data-focus": "random", onclick: () => { this.#set(randomLook(this.#rng), "whole"); } }, "Al azar"),
        h("button", { class: "main", "data-focus": "wear", onclick: () => { this.#confirm(); } }, f.confirm))));
    if (!first) panel.style.animation = "none";
    const turns = h("div", { class: "turns" }, ...([[-1, "Girar a la izquierda", TURN_LEFT], [1, "Girar a la derecha", TURN_RIGHT]] as const).map(([way, label, path]) => h("button", { "data-focus": `turn-${way}`, "aria-label": label, title: label, onclick: () => { this.#studio.turn(way * Math.PI / 4); } }, icon(path))));
    const layer = h("div", { class: "fitting" }, panel, turns);
    this.#drag(layer);
    this.root.replaceChildren(layer);
    this.#measure();
    const body = panel.querySelector(".body");
    if (body && !first) body.scrollTop = scroll;
    const target = [...layer.querySelectorAll<HTMLElement>("[data-focus]")].find((el) => el.dataset["focus"] === (focused ?? "") && !(el instanceof HTMLButtonElement && el.disabled));
    (target ?? layer.querySelector<HTMLElement>(first ? "[role=tab][aria-selected=true]" : "[data-focus=random]"))?.focus({ preventScroll: true });
  }

  /** Arrastrar fuera de la hoja gira a la persona; la rueda acerca. */
  #drag(layer: HTMLElement): void {
    let from: number | null = null;
    layer.addEventListener("pointerdown", (e) => { if (e.target !== layer) return; from = e.clientX; layer.setPointerCapture(e.pointerId); layer.classList.add("held-by-hand"); });
    layer.addEventListener("pointermove", (e) => { if (from === null) return; this.#studio.turn((e.clientX - from) * 0.011); from = e.clientX; });
    for (const end of ["pointerup", "pointercancel"] as const) layer.addEventListener(end, () => { from = null; layer.classList.remove("held-by-hand"); });
    layer.addEventListener("wheel", (e) => { if (e.target === layer) this.#studio.zoom(Math.sign(e.deltaY)); }, { passive: true });
  }

  #people(): HTMLElement[] {
    const now = JSON.stringify(this.#look);
    return [h("div", { class: "sitters" }, ...wardrobe.presets.map((p) => h("button", { class: "sitter", "data-focus": `who-${p.id}`, "aria-pressed": String(JSON.stringify(p.look) === now), onclick: () => { this.#set({ ...p.look }, "whole"); } }, this.#photo(p.look, "bust", 0.3, ""), h("span", {}, h("strong", {}, p.name), h("small", {}, p.about)))))];
  }

  #section({ field, label, as, crop = "face", yaw = 0.3, view }: Section): HTMLElement {
    const look = this.#look, list = lookChoices(field, look), chosen = list.find((c) => c.id === look[field]), to = view ?? this.#viewOf(this.#tab), base = field.replace("Color", "") as GarmentField;
    const heading = h("h3", { class: "section" }, label, h("span", {}, chosen?.name ?? ""));
    if (field in wardrobe.garments && isReplaced(base, look)) return h("div", {}, h("h3", { class: "section" }, label), h("p", { class: "soft" }, "El vadeador ya trae sus propias botas."));
    if (list.length === 0 || (field !== base && isReplaced(base, look))) return h("div");
    const button = (id: string, name: string, cls: string, style: string | undefined, ...inside: (Node | string)[]): HTMLElement => h("button", { class: cls, style, title: name, "aria-label": name, "aria-pressed": String(id === look[field]), "data-focus": `${field}-${id}`, onclick: () => { this.#set(changeLook(look, field, id), to); } }, ...inside);
    if (as === "colors") return h("div", { role: "group", "aria-label": `${label}: ${chosen?.name ?? ""}` }, heading, h("div", { class: "swatches" }, ...list.map((c) => button(c.id, c.name, "swatch", `--c:${c.hex ?? "#888"}`))));
    if (as === "words") return h("div", { role: "group", "aria-label": label }, h("h3", { class: "section" }, label), h("div", { class: "choice" }, ...list.map((c) => button(c.id, c.name, "", undefined, c.name))));
    return h("div", { role: "group", "aria-label": label }, heading, h("div", { class: "photos" }, ...list.map((c) => button(c.id, c.name, "photo", undefined, this.#photo(this.#bare(changeLook(look, field, c.id)), crop, yaw, ""), h("small", {}, c.name)))));
  }
}
