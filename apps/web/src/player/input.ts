export type Action = "interact" | "notebook" | "menu" | "cancel" | "bag" | "speed" | `slot${1 | 2 | 3 | 4 | 5}` | "release" | "feed" | "cargo" | "horn";
const ACTIONS: Readonly<Record<string, Action>> = { KeyE: "interact", KeyI: "bag", Tab: "notebook", Escape: "menu", KeyQ: "cancel", KeyR: "release", KeyF: "feed", KeyC: "cargo", KeyH: "horn", KeyT: "speed", Digit1: "slot1", Digit2: "slot2", Digit3: "slot3", Digit4: "slot4", Digit5: "slot5" };
/** Franja del borde que sigue girando la cámara cuando no se puede capturar el ratón. */
const EDGE = 0.05;

/** Teclado y ratón. Captura el ratón si el navegador lo permite; si no, gira con el movimiento y con los bordes. */
export class Input {
  onAction: (action: Action) => void = () => undefined;
  onPrimary: (down: boolean) => void = () => undefined;
  /** El navegador soltó el ratón sin que el juego lo pidiera: el jugador pulsó Esc. */
  onLockLost: () => void = () => undefined;
  readonly #keys = new Set<string>();
  readonly #canvas: HTMLCanvasElement;
  #playing = false;
  #lookX = 0;
  #lookY = 0;
  #edge = 0;
  #primary = false;
  #wheel = 0;
  #lockLostAt = -1000;

  constructor(canvas: HTMLCanvasElement) {
    this.#canvas = canvas;
    window.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const action = ACTIONS[e.code];
      // Al soltar el ratón con Esc algunos navegadores también envían la tecla: contaría dos veces
      if (action === "menu" && performance.now() - this.#lockLostAt < 300) return;
      if (action !== undefined && !e.repeat) {
        if (e.code === "Tab" && !this.#playing) return;
        if (e.code === "Tab") e.preventDefault();
        this.onAction(action);
      }
      if (!this.#playing) return;
      if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
      this.#keys.add(e.code);
      if (e.code === "Space" && !e.repeat) this.#setPrimary(true);
    });
    window.addEventListener("keyup", (e) => { this.#keys.delete(e.code); if (e.code === "Space") this.#setPrimary(false); });
    window.addEventListener("blur", () => { this.#release(); });
    canvas.addEventListener("pointerdown", (e) => {
      if (!this.#playing || e.button !== 0) return;
      if (document.pointerLockElement !== canvas) this.#capture();
      this.#setPrimary(true);
    });
    window.addEventListener("pointerup", (e) => { if (e.button === 0) this.#setPrimary(false); });
    canvas.addEventListener("contextmenu", (e) => { e.preventDefault(); });
    canvas.addEventListener("wheel", (e) => { if (this.#playing) this.#wheel += Math.sign(e.deltaY); }, { passive: true });
    window.addEventListener("pointermove", (e) => {
      if (!this.#playing) return;
      this.#lookX += e.movementX;
      this.#lookY += e.movementY;
      const x = e.clientX / window.innerWidth;
      this.#edge = document.pointerLockElement === canvas ? 0 : x < EDGE ? -1 : x > 1 - EDGE ? 1 : 0;
    });
    document.addEventListener("pointerleave", () => { this.#edge = 0; });
    document.addEventListener("pointerlockchange", () => { if (document.pointerLockElement !== canvas && this.#playing) { this.#lockLostAt = performance.now(); this.#release(); this.onLockLost(); } });
  }

  #capture(): void {
    // Algunos marcos incrustados no permiten capturar: el juego sigue con el modo de bordes
    try { void Promise.resolve(this.#canvas.requestPointerLock()).catch(() => undefined); } catch { /* sin captura */ }
  }

  #setPrimary(down: boolean): void {
    if (down === this.#primary || (down && !this.#playing)) return;
    this.#primary = down;
    this.onPrimary(down);
  }

  #release(): void { this.#keys.clear(); this.#edge = 0; this.#setPrimary(false); }

  /** Con `false` el ratón queda libre para la interfaz. */
  setPlaying(playing: boolean): void {
    if (playing === this.#playing) return;
    this.#playing = playing;
    this.#lookX = this.#lookY = 0;
    if (playing) this.#capture();
    else { this.#release(); if (document.pointerLockElement !== null) document.exitPointerLock(); }
  }

  get handbrake(): boolean { return this.#primary; }
  get running(): boolean { return this.#keys.has("ShiftLeft") || this.#keys.has("ShiftRight"); }

  /** Adelante y derecha, de -1 a 1. */
  move(): { forward: number; right: number } {
    const on = (code: string): number => (this.#keys.has(code) ? 1 : 0);
    return { forward: on("KeyW") - on("KeyS"), right: on("KeyD") - on("KeyA") };
  }

  /** Giro acumulado desde la última lectura, en píxeles. */
  takeLook(dt: number): { x: number; y: number; wheel: number } {
    const arrows = (a: string, b: string): number => (this.#keys.has(b) ? 1 : 0) - (this.#keys.has(a) ? 1 : 0);
    const look = { x: this.#lookX + (this.#edge + arrows("ArrowLeft", "ArrowRight")) * 700 * dt, y: this.#lookY + arrows("ArrowUp", "ArrowDown") * 450 * dt, wheel: this.#wheel };
    this.#lookX = this.#lookY = this.#wheel = 0;
    return look;
  }
}
