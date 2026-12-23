import { device, keyShown, withKeys } from "../player/keys.ts";
import type { FishingState, GameSnapshot, VehicleView } from "@aqua/sim";
import { BAR_SLOTS } from "@aqua/sim";
import { slotFace } from "./bag-panel.ts";
import { clock, h, icon, ICONS, money } from "./dom.ts";
import type { Goal } from "./goals.ts";

const SEASONS = { spring: "primavera", summer: "verano", autumn: "otoño", winter: "invierno" } as const;
const WEATHER = { clear: "Despejado", cloudy: "Nublado", rain: "Lluvia", storm: "Tormenta", fog: "Niebla" } as const;
export interface Hint { readonly key: string | null; readonly text: string }

const SVG = "http://www.w3.org/2000/svg";
const arc = (from: number, to: number, r: number): string => {
  const p = (k: number): string => { const a = Math.PI * (1 - k); return `${(100 + Math.cos(a) * r).toFixed(1)} ${(100 - Math.sin(a) * r).toFixed(1)}`; };
  return `M${p(from)}A${r} ${r} 0 0 1 ${p(to)}`;
};

/** Capa siempre visible durante el juego. Solo toca el DOM cuando cambia un valor. */
export class Hud {
  readonly root = h("div", { class: "hud", hidden: true });
  readonly #time = h("span", { class: "num" });
  readonly #date = h("small");
  readonly #weather = h("small");
  readonly #weatherIcon = h("span");
  readonly #money = h("span", { class: "num" });
  readonly #pack = h("span", { class: "num" });
  readonly #packFill = h("i");
  readonly #packBar = h("span", { class: "bar" }, this.#packFill);
  readonly #goalTitle = h("h3");
  readonly #goalText = h("p");
  readonly #goalFill = h("i");
  readonly #goalBar = h("div", { class: "bar" }, this.#goalFill);
  readonly #prompt = h("div", { class: "prompt" });
  readonly #notice = h("div", { class: "notice", role: "status" });
  readonly #charge = h("div", { class: "charge", hidden: true }, h("div", {}, h("i")), "Suelta para lanzar");
  readonly #gauge = h("div", { class: "gauge", hidden: true });
  readonly #needle = document.createElementNS(SVG, "g");
  readonly #word = document.createElementNS(SVG, "text");
  readonly #far = document.createElementNS(SVG, "text");
  readonly #fps = h("div", { class: "fps num", hidden: true });
  readonly #speed = h("span", { class: "speed" });
  readonly #ride = h("strong");
  readonly #meters = (["Combustible", "Estado", "Carga"] as const).map((label) => { const fill = h("i"), bar = h("span", { class: "bar" }, fill), value = h("span", { class: "num" }); return { label, fill, bar, value, root: h("div", { class: "meter" }, h("span", {}, label), bar, value) }; });
  readonly #dash = h("div", { class: "dash paper", hidden: true }, this.#speed, h("div", {}, this.#ride, h("div", { class: "unit" }, "km/h")), ...this.#meters.map((m) => m.root));
  readonly #slots = Array.from({ length: BAR_SLOTS }, (_, i) => { const face = h("span", { class: "face" }); return { face, root: h("div", { class: "slot" }, h("b", { class: "slot-key" }, String(i + 1)), face) }; });
  readonly #bar = h("div", { class: "quickbar paper" }, ...this.#slots.map((s) => s.root));
  readonly #held = h("div", { class: "held", role: "status" });
  #heldTimer = 0;
  readonly #last = new Map<string, string>();
  #noticeTimer = 0;

  constructor() {
    const packTag = h("div", { class: "tag tag-pack paper" }, icon(ICONS.pack, "Mochila"), this.#pack, this.#packBar);
    this.root.append(
      h("div", { class: "tag tag-time paper" }, this.#time, h("div", {}, this.#date, this.#weather), this.#weatherIcon),
      h("div", { class: "tag tag-money paper" }, this.#money), packTag,
      h("div", { class: "goal paper" }, this.#goalTitle, this.#goalText, this.#goalBar),
      this.#fps, this.#dash, this.#notice, this.#charge, this.#gauge, this.#prompt, this.#bar, this.#held,
    );
    this.#buildGauge();
  }

  #buildGauge(): void {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 200 152");
    const add = (parent: Element, tag: string, attrs: Record<string, string>): Element => { const el = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); parent.append(el); return el; };
    add(svg, "path", { d: "M8 100A92 92 0 0 1 192 100V140Q192 148 184 148H16Q8 148 8 140Z", fill: "#efe4c8" });
    add(svg, "path", { d: "M8 100A92 92 0 0 1 192 100V140Q192 148 184 148H16Q8 148 8 140Z", fill: "none", stroke: "#8a6a3a", "stroke-width": "3" });
    for (const [a, b, color] of [[0, 0.085, "#8b9aa3"], [0.095, 0.69, "#5f8a5c"], [0.7, 0.88, "#cf9a35"], [0.89, 1, "#a93a22"]] as const) add(svg, "path", { d: arc(a, b, 76), class: "zone", stroke: color });
    for (let i = 0; i <= 20; i++) { const a = Math.PI * (1 - i / 20), r = i % 5 === 0 ? 60 : 65; add(svg, "path", { d: `M${100 + Math.cos(a) * r} ${100 - Math.sin(a) * r}L${100 + Math.cos(a) * 69} ${100 - Math.sin(a) * 69}`, stroke: "#2f281e", "stroke-width": i % 5 === 0 ? "2" : "1" }); }
    add(this.#needle, "path", { d: "M97.6 100L100 32L102.4 100Z", fill: "#2f281e" });
    add(this.#needle, "circle", { cx: "100", cy: "100", r: "6", fill: "#8a6a3a", stroke: "#2f281e", "stroke-width": "1.5" });
    for (const [el, y, cls] of [[this.#word, "126", "word"], [this.#far, "142", "far"]] as const) { el.setAttribute("x", "100"); el.setAttribute("y", y); el.setAttribute("class", cls); }
    svg.append(this.#word, this.#needle, this.#far);
    this.#gauge.append(svg);
  }

  #set(key: string, value: string, apply: (value: string) => void): void { if (this.#last.get(key) !== value) { this.#last.set(key, value); apply(value); } }
  #text(el: Element, key: string, value: string): void { this.#set(key, value, (v) => { el.textContent = v; }); }

  update(s: GameSnapshot, airTempC: number, goal: Goal, hints: readonly Hint[], charge: number | null): void {
    // Al minuto exacto el reloj parpadea demasiado: avanza de cinco en cinco
    this.#text(this.#time, "time", clock(s.date.hour, Math.floor(s.date.minute / 5) * 5));
    this.#text(this.#date, "date", `Día ${s.date.day + 1}, ${SEASONS[s.date.season]}${s.speed > 1 ? ` (tiempo ×${s.speed})` : ""}`);
    this.#text(this.#weather, "weather", `${WEATHER[s.weather]}, ${Math.round(airTempC)} °C`);
    const look = s.weather === "clear" && (s.date.hour < 6 || s.date.hour >= 20) ? "night" : s.weather;
    this.#set("icon", look, () => { this.#weatherIcon.replaceChildren(icon(ICONS[look])); });
    this.#text(this.#money, "money", money(s.moneyCents));
    const { usedKg, capacityKg } = s.inventory, share = Math.min(1, usedKg / capacityKg);
    this.#text(this.#pack, "pack", `${usedKg.toFixed(1)} / ${capacityKg} kg`);
    this.#set("packFill", share.toFixed(2), (v) => { this.#packFill.style.transform = `scaleX(${v})`; this.#packBar.classList.toggle("full", share > 0.9); });
    this.#text(this.#goalTitle, "goalTitle", goal.title);
    this.#text(this.#goalText, "goalText", withKeys(goal.text));
    this.#set("goalFill", goal.progress === null ? "" : goal.progress.toFixed(2), (v) => { this.#goalBar.hidden = v === ""; this.#goalFill.style.transform = `scaleX(${v || 0})`; });
    this.#set("hints", JSON.stringify([hints, device]), () => { this.#prompt.replaceChildren(...hints.map((hint) => h("span", {}, hint.key === null ? null : h("kbd", {}, keyShown(hint.key)), hint.text))); });
    this.#charge.hidden = charge === null;
    if (charge !== null) this.#charge.style.setProperty("--k", charge.toFixed(3));
    this.#updateGauge(s.fishing);
  }

  #updateGauge(f: FishingState): void {
    this.#gauge.hidden = f.phase !== "reeling";
    if (f.phase !== "reeling") return;
    this.#needle.setAttribute("transform", `rotate(${(-90 + 180 * f.tension).toFixed(1)} 100 100)`);
    this.#text(this.#word, "word", f.tension < 0.085 ? "Floja" : f.tension < 0.69 ? (f.running ? "Aguanta" : "Recoge") : f.tension < 0.88 ? "Cuidado" : "¡Suelta!");
    this.#text(this.#far, "far", `a ${Math.max(1, f.distanceM).toFixed(0)} m`);
    this.#gauge.classList.toggle("danger", f.tension >= 0.88);
  }

  /** Barra rápida. Se esconde al manejar y con la línea en el agua, cuando no se puede cambiar de mano. */
  quickbar({ gear }: GameSnapshot, shown: boolean, pictures: ReadonlyMap<string, string>): void {
    this.#set("bar", String(shown), () => { this.#bar.hidden = this.#held.hidden = !shown; this.root.classList.toggle("with-bar", shown); });
    this.#slots.forEach(({ face, root }, i) => {
      const id = gear.bar[i] ?? null, count = id === null ? null : gear.baits[id] ?? null, on = gear.held === i;
      this.#set(`slot${i}`, `${id ?? ""}|${count ?? ""}|${id === null && on}`, () => { face.replaceChildren(...slotFace(id, pictures, count), ...(id === null && on ? [icon(ICONS.hand)] : [])); });
      this.#set(`slotOn${i}`, `${on}|${id !== null && gear.activeBait === id}`, () => { root.classList.toggle("on", on); root.classList.toggle("hooked", id !== null && gear.activeBait === id); });
    });
  }

  /** Nombre de lo que se acaba de tomar, un momento sobre la barra. */
  showHeld(name: string): void {
    window.clearTimeout(this.#heldTimer);
    this.#held.textContent = name;
    this.#held.classList.add("on");
    this.#heldTimer = window.setTimeout(() => { this.#held.classList.remove("on"); }, 1600);
  }

  /** Tablero del vehículo que se maneja. */
  drive(v: VehicleView | null, kmh: number): void {
    this.#dash.hidden = v === null;
    if (v === null) return;
    this.#text(this.#speed, "speed", String(Math.round(kmh)));
    this.#text(this.#ride, "ride", v.name);
    const values = [v.tankL > 0 ? [v.fuelL / v.tankL, `${v.fuelL.toFixed(1)} L`, v.fuelL / v.tankL < 0.15] as const : null, v.tankL > 0 ? [v.condition, `${Math.round(v.condition * 100)}%`, v.condition < 0.35] as const : null, [v.cargoKg / v.capacityKg, `${Math.round(v.cargoKg)} kg`, v.cargoKg > v.capacityKg * 0.92] as const];
    this.#meters.forEach((m, i) => {
      const value = values[i];
      m.root.hidden = !value;
      if (!value) return;
      this.#text(m.value, `m${i}`, value[1]);
      this.#set(`b${i}`, `${value[0].toFixed(2)}${String(value[2])}`, () => { m.fill.style.transform = `scaleX(${Math.min(1, value[0]).toFixed(3)})`; m.bar.classList.toggle("full", value[2]); });
    });
  }

  /** `null` lo oculta. */
  showFps(text: string | null): void { this.#fps.hidden = text === null; if (text !== null) this.#text(this.#fps, "fps", text); }

  notify(text: string, seconds = 2.4, alert = false): void {
    window.clearTimeout(this.#noticeTimer);
    this.#notice.textContent = text;
    this.#notice.classList.toggle("alert", alert);
    this.#notice.classList.add("on");
    this.#noticeTimer = window.setTimeout(() => { this.#notice.classList.remove("on"); }, seconds * 1000);
  }
  /** Avisos que se muestran uno tras otro, sin pisarse. */
  queue(text: string): void {
    if (this.#queue.includes(text)) return;
    this.#queue.push(text);
    if (this.#queue.length === 1) this.#nextQueued();
  }
  readonly #queue: string[] = [];
  #queueTimer = 0;
  #nextQueued(): void {
    const text = this.#queue[0];
    if (text === undefined) return;
    this.notify(text, 3.4);
    this.#queueTimer = window.setTimeout(() => { this.#queue.shift(); this.#nextQueued(); }, 3900);
  }
  /** Al abrir otra partida: los avisos y cobros de la anterior no pasan a la nueva. */
  forget(): void { window.clearTimeout(this.#queueTimer); this.#queue.length = 0; this.clearNotice(); for (const old of this.root.querySelectorAll(".delta")) old.remove(); }
  clearNotice(): void { this.#notice.classList.remove("on"); }

  moneyDelta(cents: number): void {
    // Con dos granjas llegan muchos cobros juntos: se ven los últimos
    const shown = this.root.querySelectorAll(".delta");
    if (shown.length >= 5) for (const old of shown) old.remove();
    const el = h("div", { class: `delta${cents < 0 ? " minus" : ""}` }, `${cents < 0 ? "−" : "+"}${money(Math.abs(cents))}`);
    el.style.setProperty("--row", String(this.root.querySelectorAll(".delta").length));
    el.addEventListener("animationend", () => { el.remove(); });
    this.root.append(el);
  }
}
