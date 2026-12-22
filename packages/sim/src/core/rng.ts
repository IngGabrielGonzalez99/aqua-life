export interface Rng {
  /** Número en [0, 1). */
  next(): number;
  range(min: number, max: number): number;
  chance(probability: number): boolean;
  /** Estado serializable, para que una partida cargada continúe la misma secuencia. */
  readonly state: number;
}

/** Mulberry32: 32 bits de estado y solo aritmética entera, así que se porta igual a C# y C++. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min, max) => min + (max - min) * next(),
    chance: (probability) => next() < probability,
    get state() {
      return state;
    },
  };
}
