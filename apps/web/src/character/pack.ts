import { Color, Mesh } from "three";
import { PAL } from "../render/palette.ts";
import { bodyMaterial } from "./body.ts";
import type { Outfit } from "./body.ts";
import { bulkOf, shoulderPath, strapPoints } from "./clothes.ts";
import { torsoOf, torsoRig } from "./frame.ts";
import type { Shape } from "./frame.ts";
import { BONES, one, shade, SkinBuilder, span } from "./skin-builder.ts";
import type { Look, Point } from "./skin-builder.ts";

const { PI, sin, cos, sign, abs } = Math;
const CHEST = BONES.chest[2], BRASS = new Color("#b98f45"), LEATHER = new Color("#5a3d29"), PLAIN: Shape = { build: 1, curve: 0, face: { jaw: 0, cheek: 0, chin: 0, nose: 0, brow: 0, lips: 0 } };
const soft = (v: number, k: number): number => sign(v) * abs(v) ** k;

/** Mochila de lona con tapa, bolsas y cobija enrollada. Las correas se cortan sobre quien la lleva. En el espacio del pecho; también es la imagen de la tienda. */
export function backpackModel(large: boolean, wearer: Outfit | null = null): Mesh {
  const b = new SkinBuilder(), s = large ? 1.18 : 1, canvas = large ? PAL.teal : new Color("#74613f"), shape = wearer?.shape ?? PLAIN, off = (wearer ? bulkOf(wearer) : 0.01) + 0.0155;
  const back = -0.137 - Math.max(0, off - 0.0245) - Math.max(0, shape.build - 1) * 0.12, rig = one("chest"), cloth: Look = { color: canvas, rig, coat: "cloth", smooth: 0.45, vary: 0.02 }, hide: Look = { color: LEATHER, rig, coat: "leather", smooth: 0.4, vary: 0.02 }, brass: Look = { color: BRASS, rig, coat: "metal", smooth: 0.4, vary: 0 };
  /** Bulto de lona: anillos casi rectangulares. Cada fila es altura, medio ancho y medio fondo; `x`, `z` y las medidas crecen con la mochila. */
  const bundle = (x: number, z: number, rows: readonly (readonly [number, number, number])[], look: Look, square = 0.5): void => {
    const ring = ([y, w, d]: readonly [number, number, number]): Point[] => Array.from({ length: 18 }, (_, i) => { const g = (i / 18) * PI * 2; return [(x + soft(sin(g), square) * w) * s, CHEST + y * s, back + (z + soft(cos(g), square) * d) * s]; });
    const first = rows[0] ?? [0, 0, 0], last = rows.at(-1) ?? [0, 0, 0];
    b.sheet([ring([first[0], 0, 0]), ...rows.map(ring), ring([last[0], 0, 0])], true, look);
  };
  bundle(0, -0.066, [[0.2, 0.1, 0.045], [0.19, 0.125, 0.06], [0.1, 0.134, 0.066], [0, 0.137, 0.069], [-0.1, 0.134, 0.066], [-0.14, 0.122, 0.056], [-0.148, 0.1, 0.044]], cloth);
  bundle(0, -0.14, [[0.005, 0.07, 0.012], [-0.002, 0.086, 0.022], [-0.06, 0.09, 0.027], [-0.112, 0.085, 0.024], [-0.122, 0.07, 0.015]], { ...cloth, color: shade(canvas, 0.93) });
  bundle(0, -0.143, [[0.012, 0.08, 0.021], [0.006, 0.091, 0.029], [-0.026, 0.091, 0.03], [-0.032, 0.084, 0.026]], { ...cloth, color: shade(canvas, 0.8) });
  for (const k of [1, -1]) { bundle(k * 0.145, -0.07, [[0.0, 0.012, 0.035], [-0.006, 0.02, 0.044], [-0.06, 0.024, 0.047], [-0.11, 0.021, 0.043], [-0.118, 0.012, 0.032]], { ...cloth, color: shade(canvas, 0.9) }); }
  // Tapa: cae por detrás y se cierra con dos correas
  bundle(0, -0.071, [[0.219, 0.09, 0.045], [0.21, 0.128, 0.068], [0.175, 0.14, 0.077], [0.12, 0.142, 0.079], [0.108, 0.14, 0.075]], { ...cloth, color: shade(canvas, 0.82) });
  for (const x of [-0.062, 0.062]) {
    const line: readonly (readonly [number, number])[] = [[0.216, -0.1], [0.2, -0.144], [0.15, -0.153], [0.1, -0.153], [0.05, -0.145], [0.028, -0.142]];
    b.sheet(line.map(([y, z]) => [0.011, -0.011].map((dx): Point => [(x + dx) * s, CHEST + y * s, back + z * s])), false, hide);
    b.ball([x * s, CHEST + 0.082 * s, back - 0.153 * s], [0.0135 * s, 0.01 * s, 0.005 * s], 8, brass);
  }
  // Cobija enrollada, con su espiral en las puntas
  const roll = 0.05 * s, at = (x: number, r: number, g: number): Point => [x * s, CHEST + 0.265 * s + sin(g) * r, back - 0.062 * s + cos(g) * r], wool = large ? PAL.cream : PAL.straw, half = 0.158;
  b.sheet([[half, 0], [half + 0.002, 0.45], [half, 0.82], [half - 0.006, 1], [0.06, 1.03], [-0.06, 1.03], [6e-3 - half, 1], [-half, 0.82], [-half - 0.002, 0.45], [-half, 0]].map(([x = 0, k = 0]) => span(0, PI * 2, 14).slice(0, -1).map((g) => at(x, roll * k, g))), true, { color: (r) => (r === 1 || r === 7 ? shade(wool, 0.62) : wool), rig, coat: "knit", smooth: 0.5, vary: 0.03 });
  for (const x of [-0.085, 0.085]) b.sheet([0.012, -0.012].map((dx) => span(0, PI * 2, 14).slice(0, -1).map((g) => at(x + dx, roll * 1.075, g))), true, hide);
  // Correas: salen de abajo, suben por el pecho y pasan el hombro
  const torso = torsoOf(shape);
  for (const k of [1, -1]) {
    const path = [[2.35, 1.12], [1.9, 1.11], [1.5, 1.115], [1.1, 1.13], [0.72, 1.165], [0.5, 1.21], [0.44, 1.28]].map(([a = 0, y = 0]) => [k * a, y] as const);
    b.sheet(strapPoints(torso, [...path, ...shoulderPath(k, 1.35, 1.36).slice(0, 9)], 0.036, off), false, { ...hide, rig: torsoRig });
    b.shell(torso, { ...brass, heights: [1.262, 1.238], sides: 1, from: k * 0.45 - 0.15, to: k * 0.45 + 0.15, off: off + 0.003, rim: 0.004 });
  }
  const mesh = new Mesh(b.build().translate(0, -CHEST, 0), bodyMaterial);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
