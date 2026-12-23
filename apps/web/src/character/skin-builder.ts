import { BufferAttribute, BufferGeometry, Color, Vector3 } from "three";
import { createRng } from "@aqua/sim";

/** Azar propio: vestir a alguien no debe mover un solo árbol del valle. */
const rng = createRng(29);
export const rand = (min = 0, max = 1): number => rng.range(min, max);

/** De los pies a la cabeza: hueso padre y posición de reposo, con los brazos colgando. */
export const BONES = {
  hips: [null, 0, 0.95, 0], spine: ["hips", 0, 1.08, 0], chest: ["spine", 0, 1.25, 0], neck: ["chest", 0, 1.48, 0], head: ["neck", 0, 1.55, 0],
  /** Los dos ojos comparten altura y fondo: un solo hueso cierra ambos párpados. */
  lids: ["head", 0, 1.676, 0.066], eyeL: ["head", 0.031, 1.676, 0.066], eyeR: ["head", -0.031, 1.676, 0.066],
  upperArmL: ["chest", 0.2, 1.42, 0], foreArmL: ["upperArmL", 0.215, 1.14, 0], handL: ["foreArmL", 0.215, 0.89, 0],
  upperArmR: ["chest", -0.2, 1.42, 0], foreArmR: ["upperArmR", -0.215, 1.14, 0], handR: ["foreArmR", -0.215, 0.89, 0],
  thighL: ["hips", 0.095, 0.91, 0], shinL: ["thighL", 0.095, 0.49, 0], footL: ["shinL", 0.095, 0.09, 0],
  thighR: ["hips", -0.095, 0.91, 0], shinR: ["thighR", -0.095, 0.49, 0], footR: ["shinR", -0.095, 0.09, 0],
} as const satisfies Record<string, readonly [string | null, number, number, number]>;
export type BoneName = keyof typeof BONES;
export const BONE_NAMES = Object.keys(BONES) as BoneName[];

/** De qué está hecha cada parte de la persona. Viaja en el alfa del color, en dieciseisavos; el sombreador dibuja la trama. */
export const COAT = { cloth: 16, skin: 15, hair: 14, leather: 13, denim: 12, knit: 11, plaid: 10, stripes: 9, straw: 8, eye: 7, rubber: 6, metal: 5, felt: 4, print: 3 } as const;
export type Coat = keyof typeof COAT;

export type Point = readonly [number, number, number];
export type Weights = readonly (readonly [BoneName, number])[];
export type Rig = Weights | ((p: Point) => Weights);
export type Tint = Color | ((row: number, column: number, p: Point) => Color);
/** Superficie del cuerpo: punto a cierto ángulo (0 al frente, crece hacia la izquierda de la persona), altura y separación. */
export type Surface = (angle: number, y: number, off: number) => Point;

export const one = (name: BoneName): Weights => [[name, 1]];
/** `t` es cuánto pesa el segundo. */
export const blend = (a: BoneName, b: BoneName, t: number): Weights => (t <= 0 ? one(a) : t >= 1 ? one(b) : [[a, 1 - t], [b, t]]);
export const shade = (c: Color, f: number): Color => c.clone().multiplyScalar(f);
export const between = (a: Color, b: Color, t: number): Color => a.clone().lerp(b, t);
export const span = (from: number, to: number, count: number): number[] => Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);

export interface Look { readonly color: Tint; readonly rig: Rig; readonly coat?: Coat; /** 0 facetas marcadas, 1 superficie continua. */ readonly smooth?: number; readonly vary?: number; /** El color se pide en cada punto y se funde entre ellos. */ readonly soft?: boolean }
export interface Station { readonly at: Point; readonly u: Point; readonly v: Point }

const BONE_INDEX = Object.fromEntries(BONE_NAMES.map((name, i) => [name, i])) as Readonly<Record<BoneName, number>>;
const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3(), m = new Vector3(), shaded = new Color();

/** Arma una malla con huesos a partir de hojas de puntos. Todo el personaje termina en una sola llamada de dibujo. */
export class SkinBuilder {
  // Memoria ya apartada que se duplica al llenarse: el creador arma decenas de cuerpos por minuto
  #room = 8192; #count = 0;
  #position = new Float32Array(this.#room * 3); #normal = new Float32Array(this.#room * 3); #color = new Float32Array(this.#room * 4); #index = new Uint16Array(this.#room * 4); #weight = new Float32Array(this.#room * 4);

  #grow(): void {
    this.#room *= 2;
    const wider = (from: Float32Array, size: number): Float32Array<ArrayBuffer> => { const to = new Float32Array(this.#room * size); to.set(from); return to; }, index = new Uint16Array(this.#room * 4);
    index.set(this.#index);
    this.#position = wider(this.#position, 3); this.#normal = wider(this.#normal, 3); this.#color = wider(this.#color, 4); this.#weight = wider(this.#weight, 4); this.#index = index;
  }

  #vertex(p: Point, normal: Vector3, w: Weights, tint: Color, coat: number): void {
    if (this.#count === this.#room) this.#grow();
    const at = this.#count++, k = at * 3, j = at * 4, color = this.#color;
    this.#position[k] = p[0]; this.#position[k + 1] = p[1]; this.#position[k + 2] = p[2];
    this.#normal[k] = normal.x; this.#normal[k + 1] = normal.y; this.#normal[k + 2] = normal.z;
    color[j] = tint.r; color[j + 1] = tint.g; color[j + 2] = tint.b; color[j + 3] = coat;
    for (let i = 0; i < w.length; i++) { const entry = w[i]; if (entry) { this.#index[j + i] = BONE_INDEX[entry[0]]; this.#weight[j + i] = entry[1]; } }
  }

  /** Filas de arriba abajo y columnas en el sentido del ángulo. `closed` une la última columna con la primera. */
  sheet(points: readonly (readonly Point[])[], closed: boolean, { color, rig, coat = "cloth", smooth = 0.35, vary = 0.03, soft = false }: Look): this {
    const columns = points[0]?.length ?? 0, last = closed ? columns : columns - 1, code = COAT[coat] / 16;
    // Los puntos que coinciden comparten normal: así los polos y las costuras no se marcan
    const sums = new Map<number, Vector3>(), grid = points.map((row) => row.map((p) => {
      const id = ((Math.round(p[0] * 2e4) + 65536) * 131072 + Math.round(p[1] * 2e4) + 65536) * 131072 + Math.round(p[2] * 2e4) + 65536, sum = sums.get(id) ?? new Vector3();
      sums.set(id, sum);
      return { p, sum, weights: typeof rig === "function" ? rig(p) : rig };
    }));
    const faces: { cells: readonly (readonly [number, number])[]; corners: (typeof grid)[number]; normal: Vector3; row: number; column: number }[] = [];
    for (let r = 0; r < points.length - 1; r++) for (let i = 0; i < last; i++) for (const cells of [[[r, i], [r + 1, i], [r, i + 1]], [[r, i + 1], [r + 1, i], [r + 1, i + 1]]] as const) {
      const corners = cells.flatMap(([row, column]) => grid[row]?.[column % columns] ?? []), [p0, p1, p2] = corners;
      if (!p0 || !p1 || !p2) continue;
      n.crossVectors(b.set(...p1.p).sub(a.set(...p0.p)), c.set(...p2.p).sub(a));
      if (n.lengthSq() < 1e-16) continue;
      for (const { sum } of corners) sum.add(n);
      faces.push({ cells, corners, normal: n.clone().normalize(), row: r, column: i });
    }
    for (const sum of sums.values()) sum.normalize();
    for (const f of faces) {
      const base = typeof color === "function" ? color(f.row, f.column, f.corners[0]?.p ?? [0, 0, 0]) : color, tint = shaded.copy(base).multiplyScalar(1 + rand(-vary, vary));
      f.corners.forEach(({ p, sum, weights }, k) => {
        const [r, i] = f.cells[k] ?? [0, 0], own = soft && typeof color === "function" ? color(r, i % columns, p) : tint;
        this.#vertex(p, m.copy(f.normal).lerp(sum, smooth).normalize(), weights, own, code);
      });
    }
    return this;
  }

  /** Prenda ajustada a una superficie, con el canto cerrado. Entre `from` y `to` si no da toda la vuelta. */
  shell(surface: Surface, options: Look & { readonly heights: readonly number[]; readonly sides: number; readonly from?: number; readonly to?: number; readonly off: number | ((angle: number, y: number) => number); readonly rim?: number; /** Corre la altura según el ángulo, para bordes que no van derechos. */ readonly lift?: (angle: number, y: number) => number }): this {
    const { heights, sides, from, to, off, rim = 0.006, lift } = options, open = from !== undefined && to !== undefined;
    const angles = open ? span(from, to, sides) : span(0, Math.PI * 2, sides).slice(0, -1);
    const point = (angle: number, y: number, inset: number): Point => { const h = y + (lift?.(angle, y) ?? 0); return surface(angle, h, (typeof off === "number" ? off : off(angle, y)) - inset); };
    const line = (y: number, inset: number): Point[] => { const row = angles.map((g) => point(g, y, inset)); return open ? [point(from, y, rim), ...row, point(to, y, rim)] : row; };
    const top = heights[0] ?? 0, bottom = heights.at(-1) ?? 0;
    return this.sheet([line(top, rim), ...heights.map((y) => line(y, 0)), line(bottom, rim)], !open, options);
  }

  /** Tubo por una serie de estaciones: centro y dos semiejes. Con `cap`, cerrado en las puntas. */
  tube(stations: readonly Station[], sides: number, look: Look, cap = true): this {
    const ring = ({ at, u, v }: Station): Point[] => Array.from({ length: sides }, (_, i) => { const g = ((i + 0.5) / sides) * Math.PI * 2, s = Math.sin(g), k = Math.cos(g); return [at[0] + u[0] * s + v[0] * k, at[1] + u[1] * s + v[1] * k, at[2] + u[2] * s + v[2] * k]; });
    const rows = stations.map(ring), first = stations[0], end = stations.at(-1);
    if (cap && first && end) { rows.unshift(Array.from({ length: sides }, () => first.at)); rows.push(Array.from({ length: sides }, () => end.at)); }
    return this.sheet(rows, true, look);
  }

  /** Mechón, dedo o cordón: tubo que sigue un camino y cambia de grueso. */
  strand(path: readonly Point[], radius: readonly number[], sides: number, look: Look, flat = 1, /** Se acuesta sobre una cabeza con este centro. */ lie?: Point): this {
    const across = new Vector3(), ahead = new Vector3(), up = new Vector3();
    return this.tube(path.map((p, i): Station => {
      const before = path[Math.max(0, i - 1)] ?? p, after = path[Math.min(path.length - 1, i + 1)] ?? p, r = radius[Math.min(i, radius.length - 1)] ?? 0.01;
      ahead.set(after[0] - before[0], after[1] - before[1], after[2] - before[2]).normalize();
      // El eje ancho queda de lado; el fino, hacia donde mira
      across.crossVectors(lie ? up.set(p[0] - lie[0], p[1] - lie[1], p[2] - lie[2]) : Math.abs(ahead.z) > 0.92 ? up.set(0, 1, 0) : up.set(0, 0, 1), ahead).normalize();
      up.crossVectors(ahead, across).normalize();
      return { at: p, u: [across.x * r, across.y * r, across.z * r], v: [up.x * r * flat, up.y * r * flat, up.z * r * flat] };
    }), sides, look);
  }

  /** Bola con facetas: rizos, chongo, botones. */
  ball(at: Point, radius: Point, sides: number, look: Look): this {
    const rows = Math.max(2, Math.round(sides / 2));
    return this.sheet(span(0, Math.PI, rows).map((t) => Array.from({ length: sides }, (_, i): Point => { const g = (i / sides) * Math.PI * 2; return [at[0] + Math.sin(g) * Math.sin(t) * radius[0], at[1] + Math.cos(t) * radius[1], at[2] + Math.cos(g) * Math.sin(t) * radius[2]]; })), true, look);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    const n = this.#count;
    g.setAttribute("position", new BufferAttribute(this.#position.slice(0, n * 3), 3));
    g.setAttribute("normal", new BufferAttribute(this.#normal.slice(0, n * 3), 3));
    g.setAttribute("color", new BufferAttribute(this.#color.slice(0, n * 4), 4));
    g.setAttribute("skinIndex", new BufferAttribute(this.#index.slice(0, n * 4), 4));
    g.setAttribute("skinWeight", new BufferAttribute(this.#weight.slice(0, n * 4), 4));
    return g;
  }
}
