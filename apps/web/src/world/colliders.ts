import { groundHeight, nearestSite, pondLevel } from "./heightfield.ts";

export interface Platform { readonly x: number; readonly z: number; readonly yaw: number; readonly halfX: number; readonly halfZ: number; readonly top: number }
interface Block { readonly x: number; readonly z: number; readonly yaw: number; readonly halfX: number; readonly halfZ: number; /** Si se indica, también tapa la vista hasta esa altura. */ readonly viewHeight?: number }
interface Circle { readonly x: number; readonly z: number; readonly r: number; readonly viewHeight: number }

const PLAYER_RADIUS = 0.28;
const STEP_UP = 0.62;
/** Hasta dónde se puede vadear. */
const MAX_WADE = 0.5;
const MAX_SLOPE = 1.15;
const BOUNDS = { x: 3, z: 0, rx: 46, rz: 40 };

function toLocal(shape: { x: number; z: number; yaw: number }, x: number, z: number): [number, number] {
  const dx = x - shape.x, dz = z - shape.z, c = Math.cos(shape.yaw), s = Math.sin(shape.yaw);
  return [dx * c - dz * s, dx * s + dz * c];
}

export class Colliders {
  readonly #circles: Circle[] = [];
  readonly #blocks: Block[] = [];
  readonly #platforms: Platform[] = [];
  /** Estanques con agua: no se pisan. */
  readonly #flooded = new Set<string>();

  addCircle(x: number, z: number, r: number, viewHeight = 0): void { this.#circles.push({ x, z, r, viewHeight }); }
  addBlock(block: Block): void { this.#blocks.push(block); }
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
    if (this.#circles.some((c) => c.viewHeight > 0 && y - groundHeight(c.x, c.z) < c.viewHeight && Math.hypot(x - c.x, z - c.z) < c.r + 0.25)) return true;
    return this.#blocks.some((b) => { if (b.viewHeight === undefined || y > b.viewHeight) return false; const [lx, lz] = toLocal(b, x, z); return Math.abs(lx) < b.halfX + 0.3 && Math.abs(lz) < b.halfZ + 0.3; });
  }

  /** Suelo que pisaría alguien que está a la altura `fromY`. */
  floorAt(x: number, z: number, fromY = Number.POSITIVE_INFINITY): number {
    const ground = groundHeight(x, z), platform = this.platformAt(x, z);
    return platform !== undefined && fromY >= platform.top - STEP_UP ? Math.max(ground, platform.top) : ground;
  }

  /** Mueve deslizando contra los obstáculos y devuelve la posición permitida. */
  move(x: number, y: number, z: number, dx: number, dz: number): { x: number; z: number } {
    const canStand = (nx: number, nz: number): boolean => {
      if (((nx - BOUNDS.x) / BOUNDS.rx) ** 2 + ((nz - BOUNDS.z) / BOUNDS.rz) ** 2 > 1) return false;
      const floor = this.floorAt(nx, nz, y);
      if (floor < -MAX_WADE) return false;
      if (this.platformAt(nx, nz) === undefined && this.#pondLevel(nx, nz) !== null) return false;
      const run = Math.hypot(nx - x, nz - z);
      return floor - y <= STEP_UP && (this.platformAt(nx, nz) !== undefined || floor - y <= Math.max(0.12, run * MAX_SLOPE + 0.12));
    };
    let nx = x + dx, nz = z + dz;
    if (!canStand(nx, nz)) {
      if (canStand(nx, z)) nz = z;
      else if (canStand(x, nz)) nx = x;
      else return { x, z };
    }
    for (const c of this.#circles) {
      const ox = nx - c.x, oz = nz - c.z, d = Math.hypot(ox, oz), min = c.r + PLAYER_RADIUS;
      if (d < min && d > 1e-4) { nx = c.x + (ox / d) * min; nz = c.z + (oz / d) * min; }
    }
    for (const b of this.#blocks) {
      const [lx, lz] = toLocal(b, nx, nz), px = b.halfX + PLAYER_RADIUS - Math.abs(lx), pz = b.halfZ + PLAYER_RADIUS - Math.abs(lz);
      if (px <= 0 || pz <= 0) continue;
      const fx = px < pz ? lx + Math.sign(lx) * px : lx, fz = px < pz ? lz : lz + Math.sign(lz) * pz;
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
      nx = b.x + fx * c + fz * s;
      nz = b.z - fx * s + fz * c;
    }
    return canStand(nx, nz) ? { x: nx, z: nz } : { x, z };
  }
}
