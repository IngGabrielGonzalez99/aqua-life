import type { Color } from "three";
import { headOf, headRig, wrap } from "./frame.ts";
import type { Shape } from "./frame.ts";
import { shade, span } from "./skin-builder.ts";
import type { Look, Point, SkinBuilder } from "./skin-builder.ts";

export type HatStyle = "straw" | "felt" | "cap" | "beanie" | "bucket" | "skipper" | "bandana";
const { PI, sin, cos, abs, max } = Math;

/** Altura donde asienta cualquier sombrero: más alta en la frente que en la nuca. */
export const hatLine = (angle: number): number => 1.7125 + 0.013 * cos(angle);

/** Sombreros a la medida de la cabeza: el borde sigue su contorno, un poco más alto por delante. */
export function addHat(b: SkinBuilder, shape: Shape, style: HatStyle, color: Color, fine: boolean): void {
  const head = headOf(shape), sides = fine ? 28 : 16, turns = span(0, PI * 2, sides).slice(0, -1);
  const base = (angle: number, off: number, rise = 0): Point => { const p = head(angle, hatLine(angle), off); return [p[0], p[1] + rise, p[2]]; };
  const middle: Point = [0, 0, -0.004];
  /** Anillo que se va cerrando hacia el centro: `k` es cuánto conserva del contorno. */
  const ring = (k: number, rise: number, off = 0.0065, extra: (angle: number) => number = () => 0): Point[] => turns.map((a) => { const p = base(a, off); return [middle[0] + (p[0] - middle[0]) * k, p[1] * 0.25 + 1.7125 * 0.75 + rise + extra(a), middle[2] + (p[2] - middle[2]) * k]; });
  const edge = (off: number, rise = 0): Point[] => turns.map((a) => base(a, off, rise));

  if (style === "straw" || style === "felt") {
    const wide = style === "straw" ? 0.108 : 0.062, coat = style === "straw" ? "straw" : "felt", look: Look = { color, rig: headRig, coat, smooth: 0.45, vary: 0.035 };
    const crease = (a: number): number => -0.016 * abs(cos(a)) ** 0.7 * (style === "felt" ? 1.25 : 0.7), droop = (a: number, t: number): number => (style === "straw" ? 0.004 + 0.024 * t * t * abs(sin(a)) - 0.014 * t * max(0, cos(a)) : 0.016 * t * t * (1 - 1.5 * max(0, cos(a)))) - 0.005 * t;
    b.sheet([ring(0, 0.094, 0.0065, () => -0.012), ring(0.3, 0.1, 0.0065, crease), ring(0.62, 0.108, 0.0065, (a) => crease(a) * 0.55), ring(0.84, 0.104, 0.0065, (a) => crease(a) * 0.15), ring(0.93, 0.088), ring(0.99, 0.05), ring(1.02, 0.026)], true, look);
    b.sheet([ring(1.025, 0.031, 0.008), ring(1.035, 0.029, 0.0085), ring(1.045, 0.006, 0.0085), ring(1.03, 0.004, 0.008)], true, { ...look, color: shade(color, style === "straw" ? 0.32 : 0.45), coat: "cloth" });
    const brim = (t: number, under: number): Point[] => turns.map((a) => { const p = base(a, 0.006 + wide * t); return [p[0], p[1] + 0.004 + droop(a, t) - under, p[2]]; });
    b.sheet([brim(0, 0), brim(0.35, 0), brim(0.7, 0), brim(0.96, 0), brim(1, 0.0025), brim(0.96, 0.005), brim(0.5, 0.005), brim(-0.05, 0.005)], true, { ...look, color: (r) => shade(color, r > 4 ? 0.7 : r === 3 || r === 4 ? 0.86 : 1) });
    return;
  }
  if (style === "bucket") {
    const look: Look = { color, rig: headRig, coat: "cloth", smooth: 0.35, vary: 0.03 };
    b.sheet([ring(0, 0.093), ring(0.7, 0.093), ring(0.84, 0.088), ring(0.86, 0.082), ring(0.99, 0.03), ring(1.03, 0.012), ring(1.035, -0.006)], true, { ...look, color: (r) => (r === 2 ? shade(color, 0.8) : color) });
    const brim = (t: number, under: number): Point[] => turns.map((a) => { const p = base(a, 0.007 + 0.052 * t); return [p[0], p[1] + 0.012 - (0.024 + 0.014 * cos(a)) * t - under, p[2]]; });
    b.sheet([brim(0, 0), brim(0.33, 0), brim(0.36, 0.001), brim(0.68, 0), brim(0.71, 0.001), brim(1, 0), brim(1, 0.004), brim(0, 0.005)], true, { ...look, color: (r) => shade(color, r === 1 || r === 3 ? 0.78 : r > 5 ? 0.66 : 0.97) });
    return;
  }
  if (style === "beanie") {
    const look: Look = { color, rig: headRig, coat: "knit", smooth: 0.55, vary: 0.025 }, slouch = (a: number): number => 0.006 * cos(a + PI);
    b.sheet([ring(0, 0.112), ring(0.3, 0.108, 0.01, slouch), ring(0.6, 0.095, 0.01, slouch), ring(0.84, 0.074, 0.01, slouch), ring(0.98, 0.045, 0.01), ring(1.03, 0.02, 0.01)], true, look);
    b.sheet([edge(0.01, 0.034), edge(0.017, 0.031), edge(0.019, 0.016), edge(0.018, -0.002), edge(0.012, -0.006), edge(0.004, -0.003)], true, { ...look, color: shade(color, 0.86) });
    return;
  }
  if (style === "bandana") {
    const look: Look = { color, rig: headRig, coat: "print", smooth: 0.4, vary: 0.03 };
    b.sheet([...[1.795, 1.791, 1.78, 1.762, 1.745].map((y) => turns.map((a) => head(a, y, 0.0085))), edge(0.0085), edge(0.003, -0.002)], true, look);
    b.ball([0, 1.703, -0.112], [0.017, 0.0125, 0.011], 7, look);
    for (const s of [1, -1]) b.strand([[s * 0.006, 1.7, -0.113], [s * 0.024, 1.672, -0.124], [s * 0.034, 1.635, -0.122]], [0.007, 0.015, 0.019], 5, look, 0.18);
    return;
  }
  // Gorra y gorra marinera: comparten visera
  const skipper = style === "skipper", look: Look = { color, rig: headRig, coat: skipper ? "felt" : "cloth", smooth: 0.55, vary: 0.02 };
  if (skipper) {
    b.sheet([ring(0, 0.092), ring(0.7, 0.093, 0.008, (a) => 0.008 * cos(a)), ring(1.14, 0.08, 0.008, (a) => 0.012 * cos(a)), ring(1.22, 0.064, 0.008, (a) => 0.01 * cos(a)), ring(1.12, 0.043, 0.008), ring(1.03, 0.032, 0.008), ring(1.01, 0.014, 0.008)], true, look);
    b.sheet([edge(0.0095, 0.036), edge(0.0115, 0.034), edge(0.0115, 0.002), edge(0.004, -0.001)], true, { ...look, color: shade(color, 0.62) });
  } else {
    b.sheet([ring(0, 0.101), ring(0.28, 0.0985), ring(0.56, 0.089), ring(0.8, 0.07), ring(0.95, 0.042), ring(1.01, 0.018), ring(1.015, 0), ring(0.96, -0.002)], true, { ...look, color: (_r, i) => shade(color, i % Math.round(sides / 6) === 0 ? 0.84 : 1) });
    b.ball([0, 1.8155, -0.004], [0.006, 0.0045, 0.006], 6, { ...look, color: shade(color, 0.8) });
  }
  const arc = skipper ? 0.95 : 1.02, long = skipper ? 0.046 : 0.084, across = span(-arc, arc, fine ? 14 : 8);
  const visor = (t: number, under: number): Point[] => across.map((a) => { const p = base(a, 0.008), k = cos((wrap(a) / arc) * (PI / 2)) ** 0.55; return [p[0] * (1 + 0.1 * t * k), p[1] + 0.004 - (skipper ? 0.022 : 0.012) * t * k - 0.14 * p[0] * p[0] * 10 * t * k - under, p[2] + long * t * k]; });
  b.sheet([visor(0, 0), visor(0.5, 0), visor(0.97, 0), visor(1, 0.002), visor(0.97, 0.0045), visor(0, 0.0045)], false, { ...look, coat: skipper ? "leather" : "cloth", color: (r) => shade(skipper ? shade(color, 0.4) : color, r > 2 ? 0.62 : r === 2 ? 0.8 : 0.94) });
}
