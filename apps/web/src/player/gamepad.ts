/** Mando con la distribución estándar del navegador: qué botón está abajo, cuál se acaba de apretar y las palancas sin su holgura. */
export const PAD = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 } as const;
export type PadButton = keyof typeof PAD;
const DEAD = 0.18;

/** Quita la holgura del centro y da más control en giros pequeños. */
export function stick(x: number, y: number): { x: number; y: number } {
  const size = Math.hypot(x, y);
  if (size < DEAD) return { x: 0, y: 0 };
  const force = Math.min(1, (size - DEAD) / (1 - DEAD)) ** 1.5 / size;
  return { x: x * force, y: y * force };
}

export class Pad {
  #down = new Set<PadButton>();
  #pressed = new Set<PadButton>();
  move = { x: 0, y: 0 };
  look = { x: 0, y: 0 };
  /** Gatillos, de 0 a 1. */
  throttle = 0;
  brake = 0;
  connected = false;

  /** Lee el mando una vez por cuadro. Devuelve si el jugador lo está usando. */
  poll(pads: readonly (Gamepad | null)[]): boolean {
    const pad = pads.find((p) => p?.connected && p.mapping === "standard") ?? null, before = this.#down;
    this.connected = pad !== null;
    this.#pressed = new Set();
    this.#down = new Set();
    if (pad === null) { this.move = this.look = { x: 0, y: 0 }; this.throttle = this.brake = 0; return false; }
    for (const [name, i] of Object.entries(PAD) as [PadButton, number][]) {
      const button = pad.buttons[i];
      if (!button || !(button.pressed || button.value > 0.4)) continue;
      this.#down.add(name);
      if (!before.has(name)) this.#pressed.add(name);
    }
    this.move = stick(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
    this.look = stick(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
    this.brake = pad.buttons[PAD.lt]?.value ?? 0;
    this.throttle = pad.buttons[PAD.rt]?.value ?? 0;
    return this.#down.size > 0 || this.move.x !== 0 || this.move.y !== 0 || this.look.x !== 0 || this.look.y !== 0;
  }

  held(button: PadButton): boolean { return this.#down.has(button); }
  pressed(button: PadButton): boolean { return this.#pressed.has(button); }
}

/** El control al que se llega desde `from` en esa dirección: el más cercano, con castigo a lo que queda de lado. */
export function nearest<T extends { getBoundingClientRect(): DOMRect }>(from: DOMRect, list: readonly T[], dx: number, dy: number): T | null {
  const cx = from.left + from.width / 2, cy = from.top + from.height / 2;
  let best: T | null = null, least = Number.POSITIVE_INFINITY;
  for (const item of list) {
    const r = item.getBoundingClientRect(), x = r.left + r.width / 2 - cx, y = r.top + r.height / 2 - cy, along = x * dx + y * dy, aside = Math.abs(x * dy) + Math.abs(y * dx);
    if (along < 4 || r.width === 0) continue;
    const cost = along + aside * 2.4;
    if (cost < least) { least = cost; best = item; }
  }
  return best;
}
