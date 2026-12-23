import type { Colliders } from "../world/colliders.ts";
import type { RegionPlace } from "../world/regions.ts";

export interface Point { readonly x: number; readonly z: number }
const RADIUS = 0.34, STALE_SECONDS = 4;

/** Caminos a pie por la granja: rodea estanques, cercas y construcciones, aunque cambien durante la partida. */
export class Pathing {
  readonly #colliders: Colliders;
  readonly #area: RegionPlace["paths"];
  readonly #open: Uint8Array;
  #age = Number.POSITIVE_INFINITY;

  constructor(colliders: Colliders, area: RegionPlace["paths"]) { this.#colliders = colliders; this.#area = area; this.#open = new Uint8Array(area.cols * area.rows); }
  update(dt: number): void { this.#age += dt; }

  #survey(): void {
    const { x: MIN_X, z: MIN_Z, cols: COLS, rows: ROWS, cell: CELL } = this.#area, index = (c: number, r: number): number => r * COLS + c;
    if (this.#age < STALE_SECONDS) return;
    this.#age = 0;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) this.#open[index(c, r)] = this.#colliders.isOpen(MIN_X + c * CELL, MIN_Z + r * CELL, RADIUS) ? 1 : 0;
  }

  /** Celda libre más cercana a un punto. */
  #nearest({ x, z }: Point): readonly [number, number] | null {
    const { x: MIN_X, z: MIN_Z, cols: COLS, rows: ROWS, cell: CELL } = this.#area, index = (c: number, r: number): number => r * COLS + c;
    const c0 = Math.round((x - MIN_X) / CELL), r0 = Math.round((z - MIN_Z) / CELL);
    let best: readonly [number, number] | null = null, far = Number.POSITIVE_INFINITY;
    for (let r = r0 - 4; r <= r0 + 4; r++) for (let c = c0 - 4; c <= c0 + 4; c++) {
      const d = Math.hypot(c - c0, r - r0);
      if (c >= 0 && r >= 0 && c < COLS && r < ROWS && this.#open[index(c, r)] && d < far) { far = d; best = [c, r]; }
    }
    return best;
  }

  /** Línea recta libre: evita que caminen en zigzag por la cuadrícula. */
  #clear(a: Point, b: Point): boolean {
    const { x: MIN_X, z: MIN_Z, cols: COLS, cell: CELL } = this.#area, index = (c: number, r: number): number => r * COLS + c;
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (CELL * 0.5));
    for (let i = 1; i < n; i++) {
      const c = Math.round((a.x + ((b.x - a.x) * i) / n - MIN_X) / CELL), r = Math.round((a.z + ((b.z - a.z) * i) / n - MIN_Z) / CELL);
      if (!this.#open[index(c, r)]) return false;
    }
    return true;
  }

  /** Puntos por los que pasar para llegar. Si no hay camino, va derecho. */
  find(from: Point, to: Point): readonly Point[] {
    const { x: MIN_X, z: MIN_Z, cols: COLS, rows: ROWS, cell: CELL } = this.#area, index = (c: number, r: number): number => r * COLS + c;
    this.#survey();
    const start = this.#nearest(from), goal = this.#nearest(to);
    if (!start || !goal) return [to];
    const goalAt = index(...goal), startAt = index(...start), cost = new Float32Array(COLS * ROWS).fill(Number.POSITIVE_INFINITY), back = new Int32Array(COLS * ROWS).fill(-1), done = new Uint8Array(COLS * ROWS), guess = (i: number): number => Math.hypot((i % COLS) - goal[0], Math.floor(i / COLS) - goal[1]);
    cost[startAt] = 0;
    const frontier = [startAt];
    while (frontier.length > 0) {
      let k = 0;
      for (let i = 1; i < frontier.length; i++) if ((cost[frontier[i] ?? 0] ?? 0) + guess(frontier[i] ?? 0) < (cost[frontier[k] ?? 0] ?? 0) + guess(frontier[k] ?? 0)) k = i;
      const at = frontier.splice(k, 1)[0] ?? startAt;
      if (at === goalAt) break;
      if (done[at]) continue;
      done[at] = 1;
      const c = at % COLS, r = Math.floor(at / COLS);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const nc = c + dc, nr = r + dr, next = index(nc, nr);
        if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS || !this.#open[next] || (dc !== 0 && dr !== 0 && (!this.#open[index(nc, r)] || !this.#open[index(c, nr)]))) continue;
        const g = (cost[at] ?? 0) + Math.hypot(dc, dr);
        if (g < (cost[next] ?? 0) - 1e-6) { cost[next] = g; back[next] = at; frontier.push(next); }
      }
    }
    if (back[goalAt] === -1 && goalAt !== startAt) return [to];
    const cells: Point[] = [];
    for (let at = goalAt; at !== -1; at = back[at] ?? -1) cells.unshift({ x: MIN_X + (at % COLS) * CELL, z: MIN_Z + Math.floor(at / COLS) * CELL });
    const path: Point[] = [];
    for (let i = 0; i < cells.length - 1;) {
      const here = i === 0 ? from : (cells[i] ?? from);
      let j = cells.length - 1;
      while (j > i + 1 && !this.#clear(here, cells[j] ?? to)) j--;
      path.push(cells[j] ?? to);
      i = j;
    }
    path.push(to);
    return path;
  }
}
