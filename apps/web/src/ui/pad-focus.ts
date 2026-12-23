import type { Pad } from "../player/gamepad.ts";
import { nearest } from "../player/gamepad.ts";

const FIRST_REPEAT = 0.38, REPEAT = 0.12;

/** Maneja portada, tarjetas y paneles con el mando: la cruceta mueve el foco, A aprieta, LB y RB cambian de pestaña. */
export class PadFocus {
  readonly #root: HTMLElement;
  #wait = 0;
  #held = "";

  constructor(root: HTMLElement) { this.#root = root; }

  /** Devuelve true si B pidió cerrar. */
  update(dt: number, pad: Pad): boolean {
    const dx = pad.held("right") || pad.move.x > 0.4 ? 1 : pad.held("left") || pad.move.x < -0.4 ? -1 : 0, dy = dx !== 0 ? 0 : pad.held("down") || pad.move.y > 0.4 ? 1 : pad.held("up") || pad.move.y < -0.4 ? -1 : 0, way = `${dx},${dy}`;
    this.#wait -= dt;
    if (way === "0,0") this.#held = "";
    else if (way !== this.#held || this.#wait <= 0) { this.#wait = way === this.#held ? REPEAT : FIRST_REPEAT; this.#held = way; this.#go(dx, dy); }
    const at = document.activeElement;
    if (pad.pressed("a") && at instanceof HTMLElement && this.#root.contains(at)) at.click();
    if (pad.pressed("lb") || pad.pressed("rb")) this.#tab(pad.pressed("rb") ? 1 : -1);
    if (pad.look.y !== 0) for (const body of this.#root.querySelectorAll(".panel .body, .drawer")) body.scrollTop += pad.look.y * 900 * dt;
    return pad.pressed("b");
  }

  #go(dx: number, dy: number): void {
    const list = [...this.#root.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)")].filter((el) => el.offsetParent !== null), at = document.activeElement;
    if (!(at instanceof HTMLElement) || !list.includes(at)) { list[0]?.focus(); return; }
    if (dx !== 0 && at instanceof HTMLInputElement && at.type === "range") {
      if (dx > 0) at.stepUp(); else at.stepDown();
      at.dispatchEvent(new Event("input", { bubbles: true }));
      at.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
    const next = nearest(at.getBoundingClientRect(), list.filter((el) => el !== at), dx, dy);
    next?.focus();
    next?.scrollIntoView({ block: "nearest" });
  }

  #tab(step: number): void {
    const tabs = [...this.#root.querySelectorAll<HTMLElement>("[role=tab]")], at = tabs.findIndex((t) => t.getAttribute("aria-selected") === "true");
    if (at >= 0) tabs[(at + step + tabs.length) % tabs.length]?.click();
  }
}
