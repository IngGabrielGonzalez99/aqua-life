import type { Color } from "three";
import { Color as Tone } from "three";
import { facePoint, headOf, headRig, wrap } from "./frame.ts";
import type { Shape } from "./frame.ts";
import { between, blend, one, rand, shade, span } from "./skin-builder.ts";
import type { Look, Point, SkinBuilder } from "./skin-builder.ts";

export type BeardStyle = "none" | "stubble" | "mustache" | "goatee" | "short" | "full";
export interface Features { readonly skin: Color; readonly eyes: Color; readonly brows: Color; readonly beard: BeardStyle; readonly beardColor: Color; readonly freckles: boolean; readonly glasses: Color | null }

const { PI, sin, cos, abs, exp } = Math, DEG = PI / 180;
/** Más columnas al frente, donde está el gesto, y menos en la nuca. */
const FINE = [0, 3, 6.5, 10, 14.5, 19, 24, 30, 37, 45, 55, 67, 80, 96, 116, 140, 162], PLAIN = [0, 5, 10.5, 19, 29, 42, 60, 80, 105, 138];
const FINE_ROWS = [1.795, 1.7915, 1.78, 1.762, 1.74, 1.718, 1.706, 1.6985, 1.692, 1.6845, 1.678, 1.671, 1.664, 1.656, 1.649, 1.6435, 1.638, 1.6325, 1.626, 1.6195, 1.6145, 1.61, 1.6072, 1.6045, 1.6005, 1.5955, 1.59, 1.582, 1.5735, 1.565, 1.557, 1.5525, 1.5495];
const PLAIN_ROWS = [1.795, 1.78, 1.752, 1.72, 1.699, 1.686, 1.676, 1.664, 1.65, 1.6425, 1.634, 1.622, 1.613, 1.607, 1.6, 1.588, 1.5735, 1.558, 1.5495];
const around = (half: readonly number[]): number[] => [...half.map((d) => d * DEG), PI, ...half.slice(1).reverse().map((d) => -d * DEG)];
const EYE = { x: 0.031, y: 1.676, z: 0.066, r: 0.0141 } as const;

/** Contorno de la barba, del centro a la patilla: ángulo y altura. Rodea la boca y sube por la mejilla. */
const EDGE = [[0, 1.5935], [0.2, 1.5935], [0.33, 1.601], [0.42, 1.613], [0.6, 1.615], [0.85, 1.622], [1.02, 1.637], [1.14, 1.665], [1.22, 1.69], [1.5, 1.69]] as const;
const edgeAt = (a: number): number => { const i = Math.max(1, EDGE.findIndex(([k]) => k >= a)), [a0, y0] = EDGE[i - 1] ?? EDGE[0], [a1, y1] = EDGE[i] ?? EDGE[0]; return y0 + ((y1 - y0) * (a - a0)) / (a1 - a0); };
/** Hasta dónde llega de lado y cuánto sobresale. `t` va del contorno (0) a la barbilla (1). */
const BEARDS: Readonly<Partial<Record<BeardStyle, { readonly side: number; readonly thick: (angle: number, t: number) => number }>>> = {
  goatee: { side: 0.4, thick: (_a, t) => 0.002 + 0.01 * t },
  short: { side: 1.42, thick: (_a, t) => 0.0035 + 0.005 * Math.min(1, t * 3) },
  full: { side: 1.42, thick: (a, t) => 0.005 + 0.012 * Math.min(1, t * 2.2) + 0.014 * Math.max(0, 1 - a / 0.9) * t },
};

/** Cabeza, cuello, ojos, cejas, orejas y barba. */
export function addFace(b: SkinBuilder, shape: Shape, f: Features, fine: boolean): void {
  const head = headOf(shape), angles = around(fine ? FINE : PLAIN), rows = fine ? FINE_ROWS : PLAIN_ROWS, light = (f.skin.r + f.skin.g + f.skin.b) / 3, lip = between(f.skin, new Tone("#8c2f2a"), (0.34 + shape.curve * 0.14) * Math.min(1, 0.45 + light * 2.4)), warm = between(f.skin, new Tone("#b8452c"), 0.2);
  // La barba de días es sombra en la piel: se funde con la mejilla
  const close = f.beard === "stubble" ? 0.4 : f.beard === "short" || f.beard === "full" ? 0.25 : 0, near = (d: number, size: number): number => exp(-(d * d) / (size * size));
  const skin = (_row: number, column: number, [px, y]: Point): Color => {
    const angle = abs(wrap(angles[column % angles.length] ?? 0)), x = abs(px), front = angle < 1.1 ? 1 : 0;
    let c = shade(f.skin, 1 - front * 0.17 * near(x - 0.031, 0.017) * near(y - 1.681, 0.012));
    c = between(c, warm, front * Math.min(0.5, 0.42 * near(x - 0.045, 0.018) * near(y - 1.651, 0.013) + 0.4 * near(x, 0.014) * near(y - 1.643, 0.009)));
    if (close > 0 && angle < 1.5) c = between(c, f.beardColor, close * Math.min(1, Math.max(0, (edgeAt(angle) + 0.004 - y) / 0.009, near(x, 0.026) * near(y - 1.622, 0.005) * 0.9)) * Math.min(1, (1.5 - angle) / 0.12));
    return y < 1.565 ? shade(c, 0.93) : c;
  };
  b.sheet(rows.map((y) => angles.map((a) => head(a, y, 0))), true, { color: skin, soft: true, rig: headRig, coat: "skin", smooth: fine ? 0.93 : 0.7 });

  // Labios: el de arriba con su arco, el de abajo más lleno, y la línea de la boca entre los dos
  const full = 1 + shape.face.lips * 0.3 + shape.curve * 0.15, mouth = span(-0.0225, 0.0225, fine ? 10 : 6), taper = (x: number): number => Math.max(0, 1 - (x / 0.0226) ** 2) ** 0.7, line = (x: number): number => 1.6066 + 0.0034 * (x / 0.0225) ** 2;
  const lips = (edges: readonly ((x: number) => number)[], lift: readonly number[], color: Color): void => { b.sheet(edges.map((edge, r) => mouth.map((x) => facePoint(head, x, edge(x), (lift[r] ?? 0) * taper(x) + 0.0004))), false, { color, rig: headRig, coat: "skin", smooth: 0.8, vary: 0.01 }); };
  lips([(x) => line(x) + (0.0074 - 0.0016 * exp(-((x / 0.0035) ** 2))) * full * taper(x), (x) => line(x) + 0.0036 * full * taper(x), (x) => line(x) + 0.0006 * taper(x)], [0.0003, 0.0012, 0.0004], shade(lip, 0.9));
  lips([(x) => line(x) + 0.0007 * taper(x), (x) => line(x) - 0.0009 * taper(x)], [0.0006, 0.0006], shade(lip, 0.42));
  lips([(x) => line(x) - 0.0008 * taper(x), (x) => line(x) - 0.0045 * full * taper(x), (x) => line(x) - 0.0094 * full * taper(x)], [0.0006, 0.0016, 0.0003], lip);

  const neck = 1 + (shape.build - 1) * 0.7 - shape.curve * 0.13;
  b.tube([[1.612, 0.034, 0.03, -0.034], [1.592, 0.046, 0.044, -0.018], [1.565, 0.0505, 0.052, -0.011], [1.525, 0.053, 0.055, -0.006], [1.49, 0.059, 0.058, -0.002], [1.455, 0.076, 0.062, 0]].map(([y = 0, rx = 0, rz = 0, z = 0]) => ({ at: [0, y, z] as Point, u: [rx * neck, 0, 0] as Point, v: [0, 0, rz * neck] as Point })), fine ? 14 : 9,
    { color: shade(f.skin, 0.93), rig: ([, y]) => (y > 1.54 ? blend("neck", "head", (y - 1.54) / 0.05) : blend("chest", "neck", (y - 1.45) / 0.06)), coat: "skin", smooth: 0.7, vary: 0.01 }, false);

  for (const s of [1, -1]) {
    const ex = EYE.x * s, ball = (r: number, from: number, to: number, count: number, half: number, look: Look): void => {
      // Casquete visto de frente: `from` y `to` son alturas en radianes sobre el horizonte del ojo
      b.sheet(span(to, from, count).map((v) => span(-half, half, 6).map((g): Point => [ex + sin(g) * cos(v) * r, EYE.y + sin(v) * r, EYE.z + cos(g) * cos(v) * r])), false, look);
    };
    const eye = one(s > 0 ? "eyeL" : "eyeR");
    ball(EYE.r, -0.95, 0.95, 5, 1.35, { color: new Tone("#ded5c6"), rig: eye, coat: "eye", smooth: 1, vary: 0 });
    // Iris y pupila: discos apenas por encima del blanco
    for (const [size, lift, color] of [[0.43, 0.0003, shade(f.eyes, 0.42)], [0.37, 0.0005, f.eyes], [0.19, 0.0007, new Tone("#0c0a09")]] as const) {
      const r = EYE.r + lift;
      b.sheet([Array.from({ length: 10 }, (): Point => [ex, EYE.y, EYE.z + r]), Array.from({ length: 10 }, (_, i): Point => { const g = (i / 10) * PI * 2; return [ex + sin(size) * r * sin(g), EYE.y + sin(size) * r * cos(g), EYE.z + cos(size) * r]; }).reverse()], true, { color, rig: eye, coat: "eye", smooth: 1, vary: 0 });
    }
    const lid = shade(f.skin, 0.84), lash = between(f.brows, new Tone("#15100d"), 0.6), open = 0.3 + shape.curve * 0.08 - shape.face.brow * 0.05;
    ball(EYE.r * 1.13, open, 1.5, 3, 1.45, { color: lid, rig: one("lids"), coat: "skin", smooth: 0.8, vary: 0.01 });
    ball(EYE.r * 1.165, open - 0.09, open + 0.05, 1, 1.12 + shape.curve * 0.12, { color: lash, rig: one("lids"), coat: "hair", smooth: 0, vary: 0 });
    ball(EYE.r * 1.09, -1.4, -0.5, 2, 1.4, { color: shade(f.skin, 0.9), rig: headRig, coat: "skin", smooth: 0.8, vary: 0.01 });

    // Ceja: tira que sigue el hueso y se adelgaza hacia la sien
    const thick = 0.0038 * (1 + shape.face.brow * 0.3 - shape.curve * 0.35), arch = 0.0018 + shape.curve * 0.0016;
    b.sheet([1, 0.35, -1].map((v) => span(0.0125, 0.05, 5).map((x, i) => { const t = i / 5, y = 1.6945 + arch * sin(t * PI * 0.95) * 1.7 - t * t * 0.0035 + 0.0008 * t + v * thick * (1 - 0.55 * t); return facePoint(head, x * s, y, v === 0.35 ? 0.0032 : 0.0006); })).map((r) => (s > 0 ? r : r.slice().reverse())), false, { color: f.brows, rig: headRig, coat: "hair", smooth: 0.3, vary: 0.05 });

    // Oreja: pabellón, borde y hueco
    const ear = (x: number, ry: number, rz: number, z: number, y = 1.667): { at: Point; u: Point; v: Point } => ({ at: [x * s, y, z], u: [0, ry, -ry * 0.22], v: [0, rz * 0.12 * s, rz * s] });
    b.tube([ear(0.071, 0.02, 0.01, -0.004), ear(0.0815, 0.0275, 0.0155, -0.009), ear(0.0865, 0.0265, 0.0148, -0.0115), ear(0.0862, 0.0205, 0.0102, -0.0105), ear(0.0795, 0.015, 0.0065, -0.0065)], fine ? 10 : 6, { color: (row) => (row > 3 ? shade(warm, 0.72) : between(f.skin, warm, 0.35)), rig: headRig, coat: "skin", smooth: 0.6, vary: 0.01 });
  }

  const beard = BEARDS[f.beard];
  if (beard) {
    const columns = span(-beard.side, beard.side, fine ? 34 : 14), rows = fine ? 9 : 5, uneven = columns.map(() => rand(-1, 1)), lock = (i: number): number => (uneven[i] ?? 0) + (i % 2 ? 0.7 : -0.7);
    b.sheet([columns.map((a) => head(a, edgeAt(abs(a)), -0.004)), ...span(0, 1, rows).map((t) => columns.map((a, i) => { const top = edgeAt(abs(a)); return head(a, top + (1.5497 - top) * t ** 0.9, i === 0 || i === columns.length - 1 ? -0.003 : beard.thick(abs(a), t) + lock(i) * 0.0011 * Math.min(1, t * 3)); }))], false,
      { color: (_r, i) => shade(f.beardColor, 0.95 + (i % 3) * 0.06 + (uneven[i] ?? 0) * 0.05), rig: headRig, coat: "hair", smooth: 0.45, vary: 0.05 });
  }
  if (["mustache", "goatee", "short", "full"].includes(f.beard)) for (const s of [1, -1]) {
    const big = f.beard === "mustache" ? 1.25 : 1;
    b.strand([facePoint(head, 0.0008 * s, 1.6215, 0.002), facePoint(head, 0.009 * s, 1.6205, 0.0035), facePoint(head, 0.0185 * s, 1.616, 0.0025), facePoint(head, 0.0285 * s, 1.609 + (big - 1) * 0.006, 0.0012)], [0.0042 * big, 0.0056 * big, 0.0048 * big, 0.0016], 6, { color: f.beardColor, rig: headRig, coat: "hair", smooth: 0.4, vary: 0.05 }, 0.75);
  }
  if (f.freckles) for (const [x, y] of [[0.013, 1.653], [0.02, 1.657], [0.024, 1.649], [0.031, 1.655], [0.036, 1.648], [0.028, 1.643], [0.041, 1.6555], [0.005, 1.659]] as const) for (const s of [1, -1]) {
    const at = facePoint(head, x * s + rand(-0.002, 0.002), y + rand(-0.002, 0.002), 0.0007), r = rand(0.0009, 0.0015);
    b.sheet([[[at[0] - r, at[1], at[2]], [at[0], at[1] + r, at[2]]], [[at[0], at[1] - r, at[2]], [at[0] + r, at[1], at[2]]]], false, { color: light > 0.12 ? between(f.skin, new Tone("#6e2f16"), 0.5) : shade(f.skin, 0.4), rig: headRig, coat: "skin", smooth: 0, vary: 0.05 });
  }
  if (f.glasses) {
    const look: Look = { color: f.glasses, rig: headRig, coat: "metal", smooth: 0.4, vary: 0 }, z = 0.0965;
    for (const s of [1, -1]) {
      const rim = Array.from({ length: 13 }, (_, i): Point => { const g = (i / 12) * PI * 2; return [0.0325 * s + 0.0205 * sin(g), 1.673 + 0.0165 * cos(g), z - 0.0035 * abs(sin(g)) * (sin(g) * s > 0 ? 1.8 : 0.4)]; });
      b.strand(rim, [0.0015], 5, look).strand([[0.0525 * s, 1.679, z - 0.006], [0.0765 * s, 1.682, 0.066], [0.0815 * s, 1.683, 0.004]], [0.0014], 4, look);
    }
    b.strand([[-0.0125, 1.677, z], [0, 1.6805, z + 0.004], [0.0125, 1.677, z]], [0.0015], 5, look);
  }
}
