import type { Color } from "three";

/**
 * Acabado de cada pieza. Viaja en el alfa del color de vértice, en octavos, y el sombreador decide con él la veta, el brillo y el reflejo.
 * Así madera, metal y piedra comparten material y no cuestan llamadas de dibujo.
 */
export const FINISH = { stone: 1, leaf: 2, gloss: 3, metal: 4, wood: 5, matte: 8 } as const;
export type Finish = keyof typeof FINISH;

const known = new WeakMap<Color, Finish>();
/** Declara de qué está hecho lo que se pinte con este color. */
export function made(color: Color, finish: Finish): Color { known.set(color, finish); return color; }

const hsl = { h: 0, s: 0, l: 0 };
/** Los tonos derivados de la madera se reconocen por su café; el resto es mate mientras nadie diga otra cosa. */
export function finishOf(color: Color): Finish {
  const declared = known.get(color);
  if (declared) return declared;
  color.getHSL(hsl);
  return hsl.h > 0.045 && hsl.h < 0.105 && hsl.s > 0.18 && hsl.s < 0.62 && hsl.l > 0.03 && hsl.l < 0.34 ? "wood" : "matte";
}
