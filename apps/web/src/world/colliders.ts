import { groundHeight, nearestSite, pondLevel } from "./heightfield.ts";
import { inCity, RIVER, riverDistance, roadAt, spurAt } from "./route.ts";
import { basinShape, inSierra, LAGOON, lagoonShape, STREAM_HALF, streamAt } from "./sierra-layout.ts";

export interface Platform { readonly x: number; readonly z: number; readonly yaw: number; readonly halfX: number; readonly halfZ: number; readonly top: number }
export interface Block { readonly x: number; readonly z: number; readonly yaw: number; readonly halfX: number; readonly halfZ: number; /** Si se indica, también tapa la vista hasta esa altura. */ readonly viewHeight?: number }
interface Circle { readonly x: number; readonly z: number; readonly r: number; readonly viewHeight: number }

const PLAYER_RADIUS = 0.28;
const STEP_UP = 0.62;
/** Hasta dónde se puede vadear. */
const MAX_WADE = 0.5;
const MAX_SLOPE = 1.15;
/** Con menos espacio que esto no se pasa por debajo de una tarima. */
const HEADROOM = 1.9;
/** Hasta aquí se camina en el valle; al este siguen el monte junto al camino y la ciudad. */
const VALLEY = { x: 3, z: 0, rx: 46, rz: 46 }, ROADSIDE = 36, CELL = 12;
const reachable = (x: number, z: number): boolean => ((x - VALLEY.x) / VALLEY.rx) ** 2 + ((z - VALLEY.z) / VALLEY.rz) ** 2 <= 1 || inCity(x, z) || roadAt(x, z).d < ROADSIDE || (z > 40 && spurAt(x, z).d < 26) || (inSierra(x, z) && basinShape(x, z) < 1.12);

/** Reparte las formas en celdas para revisar solo las cercanas. */
class Grid<T> {
  readonly #cells = new Map<string, T[]>();
  add(item: T, x: number, z: number, reach: number): void {
    const r = reach + 1;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) { const key = `${i},${j}`, cell = this.#cells.get(key); if (cell) cell.push(item); else this.#cells.set(key, [item]); }
  }
  near(x: number, z: number): readonly T[] { return this.#cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []; }
}

function toLocal(shape: { x: number; z: number; yaw: number }, x: number, z: number): [number, number] {
  const dx = x - shape.x, dz = z - shape.z, c = Math.cos(shape.yaw), s = Math.sin(shape.yaw);
  return [dx * c - dz * s, dx * s + dz * c];
}

export class Colliders {
  readonly #circles = new Grid<Circle>();
  readonly #blocks = new Grid<Block>();
  /** Lo que cambia de lugar, como los vehículos estacionados. */
  readonly #moving = new Map<string, Block>();
  readonly #platforms: Platform[] = [];
  /** Estanques con agua: no se pisan. */
  readonly #flooded = new Set<string>();

  addCircle(x: number, z: number, r: number, viewHeight = 0): void { this.#circles.add({ x, z, r, viewHeight }, x, z, r + 2); }
  addBlock(block: Block): void { this.#blocks.add(block, block.x, block.z, Math.hypot(block.halfX, block.halfZ) + 2); }
  setMoving(id: string, block: Block | null): void { if (block) this.#moving.set(id, block); else this.#moving.delete(id); }
  #blocksNear(x: number, z: number): readonly Block[] { return this.#moving.size === 0 ? this.#blocks.near(x, z) : [...this.#blocks.near(x, z), ...this.#moving.values()]; }
  get platforms(): readonly Platform[] { return this.#platforms; }
  addPlatform(platform: Platform): void { this.#platforms.push(platform); }

  setFlooded(siteId: string, flooded: boolean): void { if (flooded) this.#flooded.add(siteId); else this.#flooded.delete(siteId); }
  isFlooded(siteId: string): boolean { return this.#flooded.has(siteId); }
  #pondLevel(x: number, z: number): number | null { const { site, shape } = nearestSite(x, z); return site !== null && shape < 1.02 && this.#flooded.has(site.id) ? pondLevel(site) : null; }

  platformAt(x: number, z: number): Platform | undefined {
    return this.#platforms.find((p) => { const [lx, lz] = toLocal(p, x, z); return Math.abs(lx) <= p.halfX && Math.abs(lz) <= p.halfZ; });
  }

  /** La cámara no puede estar aquí: dentro de una construcción o bajo el suelo. */
  blocksView(x: number, y: number, z: number): boolean {
    if (y < Math.max(groundHeight(x, z), this.#pondLevel(x, z) ?? 0) + 0.25) return true;
    if (this.#circles.near(x, z).some((c) => c.viewHeight > 0 && y - groundHeight(c.x, c.z) < c.viewHeight && Math.hypot(x - c.x, z - c.z) < c.r + 0.25)) return true;
    return this.#blocksNear(x, z).some((b) => { if (b.viewHeight === undefined || y > b.viewHeight) return false; const [lx, lz] = toLocal(b, x, z); return Math.abs(lx) < b.halfX + 0.3 && Math.abs(lz) < b.halfZ + 0.3; });
  }

  /** Suelo que pisaría alguien que está a la altura `fromY`. */
  floorAt(x: number, z: number, fromY = Number.POSITIVE_INFINITY): number {
    const ground = groundHeight(x, z), platform = this.platformAt(x, z);
    return platform !== undefined && fromY >= platform.top - STEP_UP ? Math.max(ground, platform.top) : ground;
  }

  /** Mueve deslizando contra los obstáculos y devuelve la posición permitida. */
  move(x: number, y: number, z: number, dx: number, dz: number): { x: number; z: number } {
    const canStand = (nx: number, nz: number): boolean => {
      if (!reachable(nx, nz)) return false;
      const floor = this.floorAt(nx, nz, y);
      if (this.#under(nx, nz, y) && !this.#under(x, z, y)) return false;
      if (floor < -MAX_WADE || this.#inRiver(nx, nz, floor)) return false;
      if (this.platformAt(nx, nz) === undefined && this.#pondLevel(nx, nz) !== null) return false;
      const run = Math.hypot(nx - x, nz - z);
      return floor - y <= STEP_UP && (this.platformAt(nx, nz) !== undefined || floor - y <= Math.max(0.15, run * MAX_SLOPE + 0.15));
    };
    let nx = x + dx, nz = z + dz;
    if (!canStand(nx, nz)) {
      if (canStand(nx, z)) nz = z;
      else if (canStand(x, nz)) nx = x;
      else return { x, z };
    }
    ({ x: nx, z: nz } = this.push(nx, nz, PLAYER_RADIUS));
    return canStand(nx, nz) ? { x: nx, z: nz } : { x, z };
  }

  /** Debajo de una tarima baja: desde ahí el cuerpo atravesaría las tablas. */
  #under(x: number, z: number, y: number): boolean {
    const platform = this.platformAt(x, z);
    return platform !== undefined && y < platform.top - STEP_UP && platform.top - groundHeight(x, z) < HEADROOM;
  }

  /** El río, la laguna de la sierra y la cascada. */
  #inRiver(x: number, z: number, floor: number): boolean {
    if (inSierra(x, z)) return (lagoonShape(x, z) < 1.1 && floor < LAGOON.level - MAX_WADE) || (z > 358 && streamAt(x, z).d < STREAM_HALF + 0.6);
    return floor < RIVER.level - MAX_WADE && riverDistance(x, z) < 20;
  }

  /** Un vehículo no puede estar aquí: fuera del camino, en el agua o en un estanque. */
  blocksWheels(x: number, y: number, z: number): boolean {
    const floor = this.floorAt(x, z, y);
    return !reachable(x, z) || floor < 0.05 || this.#inRiver(x, z, floor) || this.#pondLevel(x, z) !== null;
  }

  /** Un peatón cabe aquí de pie. Sirve para trazar caminos: no cuenta a la gente, que se mueve. */
  isOpen(x: number, z: number, radius: number): boolean {
    const platform = this.platformAt(x, z), floor = this.floorAt(x, z);
    if (!reachable(x, z) || floor < 0.05 || this.#inRiver(x, z, floor) || (platform === undefined && this.#pondLevel(x, z) !== null)) return false;
    const free = this.push(x, z, radius, "persona-");
    return Math.hypot(free.x - x, free.z - z) < 0.02;
  }

  /** Saca un círculo de los obstáculos que toca. `ignore` es el objeto móvil que se está moviendo, o el principio de su nombre. */
  push(x: number, z: number, radius: number, ignore = ""): { x: number; z: number } {
    let nx = x, nz = z;
    for (const c of this.#circles.near(x, z)) {
      const ox = nx - c.x, oz = nz - c.z, d = Math.hypot(ox, oz), min = c.r + radius;
      if (d < min && d > 1e-4) { nx = c.x + (ox / d) * min; nz = c.z + (oz / d) * min; }
    }
    const solve = (b: Block): void => {
      const [lx, lz] = toLocal(b, nx, nz), px = b.halfX + radius - Math.abs(lx), pz = b.halfZ + radius - Math.abs(lz);
      if (px <= 0 || pz <= 0) return;
      const fx = px < pz ? lx + Math.sign(lx) * px : lx, fz = px < pz ? lz : lz + Math.sign(lz) * pz;
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
      nx = b.x + fx * c + fz * s;
      nz = b.z - fx * s + fz * c;
    };
    for (const b of this.#blocks.near(x, z)) solve(b);
    for (const [id, b] of this.#moving) if (ignore === "" || !id.startsWith(ignore)) solve(b);
    return { x: nx, z: nz };
  }
}
