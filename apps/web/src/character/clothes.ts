import type { Color } from "three";
import { Color as Tone } from "three";
import { armOf, armRig, BACK, legOf, legRig, sideSign, SIDES, skirtRig, torsoOf, torsoRig } from "./frame.ts";
import type { Shape, Side } from "./frame.ts";
import { between, blend, one, shade, span } from "./skin-builder.ts";
import type { Look, Point, Rig, SkinBuilder, Surface } from "./skin-builder.ts";

export type TopStyle = "plaid" | "shirt" | "tee" | "striped" | "sweater" | "hoodie" | "raincoat";
export type BottomStyle = "jeans" | "work" | "shorts" | "overalls" | "waders";
export type ShoeStyle = "boots" | "wellies" | "sneakers";
export type LayerStyle = "none" | "vest" | "suspenders" | "scarf";
export interface Garment<S extends string> { readonly style: S; readonly color: Color }
export interface Wardrobe { readonly top: Garment<TopStyle>; readonly bottom: Garment<BottomStyle>; readonly shoes: Garment<ShoeStyle>; readonly layer: Garment<LayerStyle>; readonly apron: Color | null }

const { PI, sin, cos, abs, max, min } = Math;
const BRASS = new Tone("#b98f45"), CREAM = new Tone("#e6dcc3"), SOLE = new Tone("#2a231f"), RUBBER = new Tone("#ece6d6");

interface Cut { readonly off: number; readonly hem: number; readonly tucked: boolean; readonly sleeve: "short" | "rolled" | "long"; readonly coat: NonNullable<Look["coat"]> }
const CUTS: Readonly<Record<TopStyle, Cut>> = {
  plaid: { off: 0.008, hem: 0.98, tucked: true, sleeve: "rolled", coat: "plaid" }, shirt: { off: 0.008, hem: 0.98, tucked: true, sleeve: "rolled", coat: "cloth" }, tee: { off: 0.008, hem: 0.905, tucked: false, sleeve: "short", coat: "cloth" },
  striped: { off: 0.009, hem: 0.91, tucked: false, sleeve: "long", coat: "stripes" }, sweater: { off: 0.015, hem: 0.915, tucked: false, sleeve: "long", coat: "knit" }, hoodie: { off: 0.017, hem: 0.91, tucked: false, sleeve: "long", coat: "cloth" }, raincoat: { off: 0.021, hem: 0.8, tucked: false, sleeve: "long", coat: "rubber" },
};
/** Con peto o vadeador, lo de arriba siempre va fajado. */
const isBib = (style: BottomStyle): boolean => style === "overalls" || style === "waders";
/** Cuánto abulta la ropa sobre el pecho: ahí se apoyan los tirantes de la mochila. */
export const bulkOf = ({ top, bottom, layer }: Wardrobe): number => CUTS[top.style].off + (isBib(bottom.style) ? 0.007 : 0) + (layer.style === "vest" ? 0.013 : layer.style === "suspenders" ? 0.005 : 0);

/** Cinta que sigue una superficie. El camino va en ángulo y altura. */
export function strapPoints(surface: Surface, path: readonly (readonly [number, number])[], width: number, off: number): Point[][] {
  const center = path.map(([a, y]) => surface(a, y, off));
  return path.map(([a, y], i) => {
    const at = center[i] ?? [0, 0, 0], before = center[max(0, i - 1)] ?? at, after = center[min(center.length - 1, i + 1)] ?? at, inner = surface(a, y, off - 0.007);
    const along = [after[0] - before[0], after[1] - before[1], after[2] - before[2]], out = [at[0] - inner[0], at[1] - inner[1] + (y > 1.44 ? 0.006 : 0), at[2] - inner[2]];
    const c = [(along[1] ?? 0) * (out[2] ?? 0) - (along[2] ?? 0) * (out[1] ?? 0), (along[2] ?? 0) * (out[0] ?? 0) - (along[0] ?? 0) * (out[2] ?? 0), (along[0] ?? 0) * (out[1] ?? 0) - (along[1] ?? 0) * (out[0] ?? 0)], k = width / 2 / (Math.hypot(...c) || 1);
    const edge = (s: number, lift: number): Point => [at[0] + (c[0] ?? 0) * k * s + (out[0] ?? 0) * lift, at[1] + (c[1] ?? 0) * k * s + (out[1] ?? 0) * lift, at[2] + (c[2] ?? 0) * k * s + (out[2] ?? 0) * lift];
    return [edge(1, -1.2), edge(1, 0), edge(-1, 0), edge(-1, -1.2)];
  });
}
/** Del pecho, sobre el hombro, a la espalda. */
export const shoulderPath = (s: number, from: number, to: number): (readonly [number, number])[] => [[s * 0.42, from], [s * 0.47, (from + 1.42) / 2], [s * 0.6, 1.425], [s * 0.86, 1.458], [s * 1.25, 1.4765], [s * 1.75, 1.478], [s * 2.2, 1.462], [s * 2.52, 1.425], [s * 2.72, 1.36], [s * 2.86, max(to, 1.24)], [s * 2.95, to]];

/** Parche cosido: bolsa, tapa o placa. */
const patch = (b: SkinBuilder, surface: Surface, at: number, half: number, top: number, bottom: number, off: number, look: Look): void => { b.shell(surface, { ...look, heights: [top, (top + bottom) / 2, bottom], sides: 3, from: at - half, to: at + half, off, rim: 0.005 }); };

export function addClothes(b: SkinBuilder, shape: Shape, w: Wardrobe, skin: Color, fine: boolean): void {
  const torso = torsoOf(shape), around = fine ? 28 : 14, { top, bottom, layer } = w, bib = isBib(bottom.style), base = CUTS[top.style], cut = bib ? { ...base, tucked: true, hem: 0.98 } : base, { off } = cut, wading = bottom.style === "waders";
  const cloth: Look = { color: top.color, rig: torsoRig, coat: cut.coat, smooth: cut.coat === "rubber" ? 0.9 : 0.6, vary: 0.02 }, plain = cut.coat === "plaid" ? shade(top.color, 0.72) : top.color;

  // ---------- Arriba ----------
  const loose = cut.tucked ? 0.006 : cut.coat === "rubber" ? 0.016 : 0.007, neckline = top.style === "tee" || top.style === "striped" ? 1.492 : 1.5, heights = [neckline, 1.488, 1.478, 1.468, 1.458, 1.448, 1.43, 1.41, 1.385, 1.36, 1.33, 1.3, 1.265, 1.23, 1.19, 1.15, 1.11, 1.07, 1.03, 0.99, 0.95, 0.91, 0.87, 0.83].filter((y, i) => y > cut.hem + 0.012 && (fine || i % 2 === 0));
  // El vuelo se junta sobre el cinturón y se abre en el faldón
  const flow = (a: number, y: number): number => off + loose * (bib ? 0 : cut.tucked ? 1.1 * Math.exp(-(((y - 1.06) / 0.035) ** 2)) : max(0, (1.2 - y) / 0.3)) + 0.0022 * sin(a * 5 + y * 19) * min(1, max(0, (1.36 - y) / 0.2));
  b.shell(torso, { ...cloth, rig: cut.tucked ? torsoRig : skirtRig, heights: [...heights, cut.hem], sides: around, off: flow, rim: 0.012 });
  if (cut.coat === "knit" || top.style === "hoodie") b.shell(torso, { ...cloth, color: shade(top.color, 0.86), coat: "knit", rig: skirtRig, heights: bib ? [1.05, 1.03] : [cut.hem + 0.045, cut.hem + 0.022, cut.hem - 0.004], sides: around, off: (a, y) => flow(a, y) - 0.001, rim: 0.012 });

  for (const side of SIDES) {
    const arm = armOf(side, shape), rig = armRig(side), s = sideSign(side), sides = fine ? 14 : 9, end = cut.sleeve === "short" ? 1.255 : cut.sleeve === "rolled" ? 1.105 : 0.905, puff = cut.coat === "rubber" ? 0.009 : cut.coat === "knit" ? 0.004 : 0.003;
    const ys = [1.4735, 1.469, 1.461, 1.445, 1.428, 1.405, 1.375, 1.34, 1.3, 1.26, 1.22, 1.185, 1.155, 1.13, 1.1, 1.06, 1.02, 0.98, 0.94].filter((y, i) => y > end + 0.012 && (fine || i < 3 || i % 2 === 0));
    const wide = (a: number, y: number): number => (off - 0.002) * min(1, (1.476 - y) / 0.03) + puff * (y < 1.42 ? 1 : 0) + (cut.sleeve === "short" ? 0.009 * max(0, (1.36 - y) / 0.1) : 0) + (y < 1.24 ? 0.0024 * sin(a * 3 + y * 60) : 0);
    b.shell(arm, { ...cloth, rig, heights: [...ys, end], sides, off: wide, rim: 0.012 });
    if (cut.sleeve === "rolled") b.shell(arm, { ...cloth, color: cut.coat === "plaid" ? top.color : shade(top.color, 0.84), rig, heights: [1.146, 1.143, 1.1, 1.096], sides, off: (_a, y) => off + (y > 1.144 || y < 1.098 ? 0.005 : 0.0095), rim: 0.014 });
    if (cut.sleeve === "long") b.shell(arm, { ...cloth, color: shade(plain, cut.coat === "rubber" ? 0.92 : 0.84), coat: cut.coat === "stripes" ? "cloth" : top.style === "hoodie" ? "knit" : cut.coat, rig, heights: [0.95, 0.947, 0.9, 0.896], sides, off: (_a, y) => off + (cut.coat === "rubber" ? 0.008 : 0.001) + (y > 0.948 || y < 0.898 ? -0.002 : 0.002), rim: 0.012 });
    addArm(b, side, arm, skin, end, s, fine);
  }
  addNeck(b, torso, top.style, top.color, plain, off, around, fine, layer.style !== "scarf");
  if (top.style === "plaid" || top.style === "shirt" || top.style === "raincoat") {
    const last = bib ? 1.3 : cut.hem + 0.012, wide = top.style === "raincoat" ? 0.17 : 0.095;
    b.shell(torso, { ...cloth, color: cut.coat === "plaid" ? top.color : shade(top.color, 0.93), rig: cut.tucked ? torsoRig : skirtRig, heights: [...heights.filter((y) => y < 1.47 && y > last), last - 0.012], sides: 2, from: -wide, to: wide, off: (a, y) => flow(a, y) + 0.0035, rim: 0.005 });
    if (fine) for (let y = 1.43; y > last + 0.03; y -= top.style === "raincoat" ? 0.1 : 0.072) b.ball(torso(0, y, off + 0.0055 + loose * (y < 1.1 && cut.tucked ? 0.6 : 0)), [0.0062, 0.0062, 0.0025], 8, { color: top.style === "raincoat" ? BRASS : CREAM, rig: torsoRig, coat: top.style === "raincoat" ? "metal" : "rubber", smooth: 0.5, vary: 0 });
    if (!bib && layer.style !== "vest" && layer.style !== "suspenders" && !w.apron) for (const s of top.style === "raincoat" ? [] : [1, -1]) { patch(b, torso, s * 0.6, 0.19, 1.355, 1.272, off + 0.004, cloth); patch(b, torso, s * 0.6, 0.205, 1.366, 1.334, off + 0.0075, { ...cloth, color: cut.coat === "plaid" ? top.color : shade(top.color, 0.9) }); }
    if (top.style === "raincoat" && !bib) for (const s of [1, -1]) { patch(b, torso, s * 0.72, 0.27, 0.985, 0.885, off + loose * 0.9 + 0.006, { ...cloth, rig: skirtRig }); patch(b, torso, s * 0.72, 0.29, 0.998, 0.958, off + loose * 0.9 + 0.0105, { ...cloth, rig: skirtRig, color: shade(top.color, 0.88) }); }
  }
  if (top.style === "hoodie" && !bib) b.shell(torso, { ...cloth, rig: skirtRig, color: shade(top.color, 0.93), heights: [1.115, 1.08, 1.02, 0.975], sides: 6, from: -0.62, to: 0.62, off: (a, y) => flow(a, y) + 0.008 - max(0, abs(a) - 0.42) * 0.02, rim: 0.007 });

  // ---------- Abajo ----------
  const seat: Look = { color: bottom.color, rig: torsoRig, coat: bottom.style === "jeans" || bottom.style === "overalls" ? "denim" : wading ? "rubber" : "cloth", smooth: wading ? 0.9 : 0.6, vary: 0.02 };
  b.shell(torso, { ...seat, heights: bib ? [1.07, 1.03, 0.99, 0.95, 0.91, 0.87, 0.835, 0.815] : [1.0, 0.985, 0.95, 0.91, 0.87, 0.835, 0.815], sides: around, off: (a, y) => (bib ? off + 0.006 : cut.tucked ? 0.008 : 0) - 0.032 * (1 - 0.7 * Math.exp(-((Math.atan2(sin(a), cos(a)) / 0.4) ** 2))) * max(0, (0.945 - y) / 0.13), rim: 0.03 });
  // Bajo la ropa que cuelga, el pantalón va más pegado: así no asoma al caminar
  const under = bib || cut.tucked ? Infinity : cut.hem;
  for (const side of SIDES) addLeg(b, shape, side, w, seat, skin, fine, under);
  if (!bib && cut.tucked && !w.apron) {
    b.shell(torso, { color: new Tone("#4c3424"), rig: torsoRig, coat: "leather", smooth: 0.4, vary: 0.02, heights: [1.006, 1.003, 0.972, 0.969], sides: around, off: (_a, y) => (y > 1.005 || y < 0.97 ? 0.011 : 0.0145), rim: 0.008 });
    b.shell(torso, { color: BRASS, rig: torsoRig, coat: "metal", smooth: 0.2, vary: 0, heights: [1.008, 0.967], sides: 2, from: -0.13, to: 0.13, off: 0.018, rim: 0.006 });
    if (fine) for (const a of [0.5, -0.5, 1.5, -1.5, 2.6, -2.6]) patch(b, torso, a, 0.035, 1.012, 0.962, 0.0175, seat);
  }
  if (!bib && bottom.style !== "shorts" && fine) for (const s of [1, -1]) { if (under > 0.9) patch(b, torso, BACK - s * 0.5, 0.25, min(0.93, under - 0.012), 0.852, 0.0145, { ...seat, color: shade(bottom.color, 0.92) }); if (cut.tucked) b.sheet(strapPoints(torso, [[s * 0.55, 0.965], [s * 0.8, 0.94], [s * 1.05, 0.9]], 0.004, 0.0135), false, { ...seat, color: shade(bottom.color, 0.62) }); }
  if (bib) {
    const high = wading ? 1.33 : 1.335, over = off + 0.0065, panel = wading ? 1.5 : 0.66;
    b.shell(torso, { ...seat, heights: [high, 1.29, 1.25, 1.2, 1.15, 1.1, 1.05], sides: fine ? 16 : 8, from: -panel, to: panel, off: (a, y) => over + (y > 1.32 ? 0.001 : 0), rim: 0.007, lift: (a, y) => (y > 1.12 ? -0.16 * max(0, abs(a) - (wading ? 0.75 : 0.5)) * (y - 1.12) / 0.2 * (wading ? 0.9 : 1.6) : 0) });
    b.shell(torso, { ...seat, heights: [1.2, 1.15, 1.1, 1.05], sides: fine ? 16 : 8, from: PI - (wading ? 1.75 : 1.5), to: PI + (wading ? 1.75 : 1.5), off: over, rim: 0.007, lift: (a, y) => (y > 1.06 ? -0.09 * abs(a - PI) * (y - 1.06) / 0.14 : 0) });
    patch(b, torso, 0, wading ? 0.36 : 0.3, wading ? 1.27 : 1.285, 1.17, over + 0.005, { ...seat, color: shade(bottom.color, 0.92) });
    for (const s of [1, -1]) {
      b.sheet(strapPoints(torso, shoulderPath(s, high - 0.012, 1.18), wading ? 0.03 : 0.034, over + 0.005), false, { ...seat, color: wading ? new Tone("#3a3f3a") : shade(bottom.color, 0.9), coat: wading ? "knit" : seat.coat ?? "cloth", rig: torsoRig });
      b.ball(torso(s * 0.42, high - 0.02, over + 0.01), [0.012, 0.011, 0.005], 8, { color: BRASS, rig: torsoRig, coat: "metal", smooth: 0.5, vary: 0 });
    }
    if (wading) b.shell(torso, { color: new Tone("#33372f"), rig: torsoRig, coat: "knit", smooth: 0.4, vary: 0, heights: [1.05, 1.015], sides: around, off: over + 0.006, rim: 0.006 }).shell(torso, { color: new Tone("#1f1f1c"), rig: torsoRig, coat: "rubber", smooth: 0.2, vary: 0, heights: [1.055, 1.01], sides: 2, from: -0.14, to: 0.14, off: over + 0.011, rim: 0.006 });
  }
  if (w.apron) b.shell(torso, { color: w.apron, rig: torsoRig, coat: "cloth", smooth: 0.4, vary: 0.02, heights: [1.38, 1.3, 1.22, 1.14, 1.06, 0.98, 0.9], sides: 8, from: -1.05, to: 1.05, off: off + 0.014, rim: 0.012, lift: (a, y) => (y > 1.12 ? -0.16 * max(0, abs(a) - 0.55) * min(1, (y - 1.12) / 0.1) : 0) })
    .shell(torso, { color: shade(w.apron, 0.95), rig: skirtRig, coat: "cloth", smooth: 0.4, vary: 0.02, heights: [0.905, 0.84, 0.76, 0.68, 0.61], sides: 8, from: -1.05, to: 1.05, off: (_a, y) => off + 0.017 + (0.9 - y) * 0.13, rim: 0.006 })
    .shell(torso, { color: shade(w.apron, 0.86), rig: torsoRig, coat: "cloth", smooth: 0.4, vary: 0, heights: [1.055, 1.03], sides: around, off: off + 0.016, rim: 0.012 });

  // ---------- Encima ----------
  const over = off + (bib ? 0.007 : 0);
  if (layer.style === "vest") {
    const vest: Look = { color: layer.color, rig: cut.tucked ? torsoRig : skirtRig, coat: "cloth", smooth: 0.4, vary: 0.025 }, dark = shade(layer.color, 0.86), low = cut.tucked ? 1.0 : 0.985, v = (y: number): number => 0.3 + 0.32 * max(0, (y - 1.33) / 0.15);
    const body: Surface = (a, y, o) => torso(a, y, o + 0.006 * max(0, (1.2 - y) / 0.2) + (cut.tucked ? 0.004 * Math.exp(-(((y - 1.06) / 0.04) ** 2)) : 0.006));
    // El frente se abre en V hacia el cuello
    const front: Surface = (t, y, o) => { const open = v(y); return body(open + (t / (PI * 2)) * (PI * 2 - open * 2), y, o); };
    b.shell(front, { ...vest, heights: [1.486, 1.474, 1.46, 1.445, 1.42, 1.38, 1.33, 1.28, 1.22, 1.16, 1.1, 1.05, low], sides: fine ? 26 : 14, from: 0, to: PI * 2, off: over + 0.011, rim: 0.011 });
    for (const s of [1, -1]) {
      for (const [at, half, hi, lo] of [[0.66, 0.2, 1.37, 1.285], [0.68, 0.25, 1.2, 1.075]] as const) { patch(b, body, s * at, half, hi, lo, over + 0.021, vest); patch(b, body, s * at, half + 0.02, hi + 0.012, hi - 0.028, over + 0.025, { ...vest, color: dark }); if (fine) b.ball(body(s * at, hi - 0.02, over + 0.027), [0.005, 0.005, 0.003], 6, { color: BRASS, rig: torsoRig, coat: "metal", smooth: 0.4, vary: 0 }); }
      if (fine) b.strand([body(s * 0.95, 1.415, over + 0.014), body(s * 0.95, 1.398, over + 0.02), body(s * 0.95, 1.38, over + 0.014)], [0.0025], 5, { color: BRASS, rig: torsoRig, coat: "metal", smooth: 0.4, vary: 0 });
    }
    b.shell(body, { ...vest, color: dark, heights: [1.35, 1.29, 1.22], sides: 8, from: PI - 0.75, to: PI + 0.75, off: over + 0.0145, rim: 0.005 });
  }
  if (layer.style === "suspenders" && !bib) for (const s of [1, -1]) {
    b.sheet(strapPoints(torso, [[s * 0.5, 1.0], [s * 0.46, 1.08], [s * 0.42, 1.18], [s * 0.41, 1.27], ...shoulderPath(s, 1.33, 1.2), [s * 3.02, 1.1], [s * 3.06, 1.0]], 0.026, over + 0.006), false, { color: layer.color, rig: torsoRig, coat: "knit", smooth: 0.3, vary: 0 });
    patch(b, torso, s * 0.5, 0.07, 1.012, 0.985, 0.02, { color: BRASS, rig: torsoRig, coat: "metal", smooth: 0.2, vary: 0 });
  }
  if (layer.style === "scarf") {
    const look: Look = { color: layer.color, rig: ([, y]) => blend("chest", "neck", max(0, (y - 1.47) / 0.06)), coat: "print", smooth: 0.4, vary: 0.04 }, fold = (a: number, y: number): number => 0.017 + over * 0.5 + (cut.coat === "plaid" || top.style === "shirt" ? 0.004 : top.style === "tee" || top.style === "striped" ? 0 : 0.014) + 0.005 * sin(a * 6 + y * 90);
    b.shell(torso, { ...look, heights: [1.525, 1.515, 1.503, 1.492, 1.482, 1.474], sides: fine ? 24 : 12, off: fold, rim: 0.016 });
    b.shell(torso, { ...look, heights: [1.49, 1.46, 1.43, 1.4, 1.372], sides: 8, from: -0.6, to: 0.6, off: (a) => over + 0.013 + 0.003 * sin(a * 8), rim: 0.006, lift: (a, y) => (y < 1.485 ? 0.17 * abs(a) * (1.49 - y) / 0.118 : 0) });
    b.ball(torso(0, 1.487, 0.022 + over), [0.014, 0.012, 0.011], 7, look);
  }
}

/** Cuello de la prenda: solapas, vuelta tejida, gorro caído o ribete. */
function addNeck(b: SkinBuilder, torso: Surface, style: TopStyle, color: Color, plain: Color, off: number, around: number, fine: boolean, laces: boolean): void {
  const rig: Rig = ([, y]) => blend("chest", "neck", min(0.7, max(0, (y - 1.475) / 0.06))), look: Look = { color: shade(plain, 0.92), rig, coat: "cloth", smooth: 0.4, vary: 0.02 };
  if (style === "tee" || style === "striped") { b.shell(torso, { ...look, color: shade(plain, style === "striped" ? 0.95 : 0.84), coat: "knit", heights: [1.498, 1.495, 1.482, 1.479], sides: around, off: (_a, y) => off + (y > 1.496 || y < 1.481 ? 0 : 0.004), rim: 0.01, lift: (a) => -0.012 * max(0, cos(a)) }); return; }
  if (style === "sweater") { b.shell(torso, { ...look, color: shade(color, 0.9), coat: "knit", heights: [1.545, 1.543, 1.52, 1.498, 1.485], sides: around, off: (_a, y) => (y > 1.544 ? 0.008 : 0.014) + max(0, (1.5 - y) * 0.2), rim: 0.012 }); b.shell(torso, { ...look, color, coat: "knit", heights: [1.548, 1.544, 1.522, 1.517], sides: around, off: (_a, y) => (y > 1.546 || y < 1.518 ? 0.014 : 0.0205), rim: 0.012 }); return; }
  if (style === "hoodie") {
    // El gorro descansa en la espalda y abraza el cuello
    const lie = (a: number): number => max(0, -cos(a)) ** 0.8;
    b.shell(torso, { ...look, color, heights: [1.535, 1.53, 1.505, 1.475, 1.45], sides: around, off: (a, y) => 0.012 + (y > 1.532 ? 0.006 : y > 1.47 ? 0.017 : 0.012) + lie(a) * (y > 1.51 ? 0.028 : 0.048), rim: 0.014, lift: (a, y) => (y > 1.5 ? -0.028 * max(0, cos(a)) + 0.012 * lie(a) : y < 1.48 ? -0.055 * lie(a) + 0.02 * max(0, cos(a)) : 0) });
    if (laces) for (const s of [1, -1]) b.strand([torso(s * 0.2, 1.478, 0.034), torso(s * 0.17, 1.44, off + 0.012), torso(s * 0.19, 1.39, off + 0.009), torso(s * 0.18, 1.345, off + 0.008)], [0.0032, 0.0032, 0.003, 0.0045], 5, { ...look, color: CREAM, rig: torsoRig });
    return;
  }
  const rain = style === "raincoat", open = rain ? 0.12 : 0.2;
  b.shell(torso, { ...look, color: rain ? shade(color, 0.92) : style === "plaid" ? color : shade(color, 0.95), coat: rain ? "rubber" : style === "plaid" ? "plaid" : "cloth", heights: [1.523, 1.52, 1.507, 1.492, 1.478], sides: fine ? 24 : 12, from: open, to: PI * 2 - open, off: (a, y) => 0.0065 + off * 0.5 + (y > 1.521 ? -0.002 : (1.522 - y) * (rain ? 0.72 : 0.5)), rim: 0.02,
    lift: (angle, y) => { const a = abs(Math.atan2(sin(angle), cos(angle))); const shoulder = Math.exp(-(((a - 1.6) / 0.5) ** 2)); return y < 1.485 ? -0.03 * Math.exp(-(((a - 0.36) / 0.2) ** 2)) - 0.006 - 0.014 * shoulder : y < 1.495 ? -0.005 * shoulder : y > 1.515 ? -0.012 * Math.exp(-((a / 0.5) ** 2)) : 0; } });
}

/** Antebrazo y mano. De cerca, dedos que rodean la caña; de lejos, una sola pieza. */
function addArm(b: SkinBuilder, side: Side, arm: Surface, skin: Color, end: number, s: number, fine: boolean): void {
  const hand = one(`hand${side}`), look: Look = { color: skin, rig: armRig(side), coat: "skin", smooth: 0.65, vary: 0.012 }, x = 0.215 * s;
  b.shell(arm, { ...look, heights: [min(end + 0.03, 1.3), ...[1.24, 1.18, 1.13, 1.09, 1.05, 1.0, 0.95].filter((y) => y < end + 0.02), 0.91, 0.885, 0.872], sides: fine ? 12 : 8, off: 0, rim: 0.004 });
  const palm: Look = { ...look, rig: hand };
  b.tube([[0.888, 0.0235, 0.031, 0], [0.866, 0.022, 0.037, 0.003], [0.84, 0.0205, 0.041, 0.004], [0.822, 0.018, 0.0405, 0.003], [0.812, 0.012, 0.036, 0.002]].map(([y = 0, rx = 0, rz = 0, z = 0]) => ({ at: [x - 0.002 * s, y, z] as Point, u: [rx, 0, 0] as Point, v: [0, 0, rz] as Point })), fine ? 12 : 8, palm);
  if (fine) for (const [z, long, r] of [[0.0325, 0.92, 0.0088], [0.0125, 1, 0.0092], [-0.0075, 0.95, 0.0088], [-0.0265, 0.8, 0.0078]] as const) b.strand([[x, 0.828, z], [x + 0.001 * s, 0.828 - 0.028 * long, z], [x - 0.007 * s, 0.828 - 0.051 * long, z * 0.96], [x - 0.02 * s, 0.828 - 0.066 * long, z * 0.92]], [r, r, r * 0.92, r * 0.6], 6, palm);
  else b.tube([[0.822, 0.016, 0.039, 0.003], [0.79, 0.0165, 0.036, 0.003], [0.764, 0.011, 0.029, 0.003]].map(([y = 0, rx = 0, rz = 0, z = 0], i) => ({ at: [x - (0.002 + i * 0.006) * s, y, z] as Point, u: [rx, 0, 0] as Point, v: [0, 0, rz] as Point })), 7, palm);
  b.strand([[x - 0.004 * s, 0.872, 0.024], [x - 0.012 * s, 0.85, 0.043], [x - 0.02 * s, 0.825, 0.05], [x - 0.026 * s, 0.804, 0.046]], [0.0115, 0.0112, 0.0095, 0.006], fine ? 7 : 5, palm);
}

function addLeg(b: SkinBuilder, shape: Shape, side: Side, { bottom, shoes }: Wardrobe, look: Look, skin: Color, fine: boolean, under: number): void {
  const leg = legOf(side, shape), rig = legRig(side), foot = one(`foot${side}`), s = sideSign(side), x = 0.095 * s, sides = fine ? 14 : 9, wading = bottom.style === "waders", tall = shoes.style === "wellies" || wading, brief = bottom.style === "shorts";
  const end = brief ? 0.565 : tall ? 0.345 : 0.118, cut = brief ? 0.02 : wading ? 0.017 : bottom.style === "work" ? 0.016 : 0.0125;
  const ys = [0.93, 0.89, 0.85, 0.8, 0.74, 0.68, 0.62, 0.57, 0.53, 0.5, 0.47, 0.43, 0.38, 0.33, 0.28, 0.23, 0.19, 0.155].filter((y, i) => y > end + 0.015 && (fine || i % 2 === 0) && abs(y - under) > 0.02);
  if (under < 0.92) ys.splice(ys.findIndex((y) => y < under), 0, under + 0.012, under - 0.008);
  const flow = (a: number, y: number): number => (y > under ? (brief ? -0.034 : -0.022) : 0) + (tall && y < 0.44 ? 0.007 : 0.008 + (cut - 0.008) * min(1, max(0, (0.86 - y) / 0.25)) + (brief ? 0 : 0.005 * max(0, (0.45 - y) / 0.3))) + (y < 0.84 ? 0.0026 * sin(a * 3 + y * 46) * (y < 0.58 ? 1.2 : 0.6) : 0);
  b.shell(leg, { ...look, rig, heights: [...ys, end], sides, off: flow, rim: brief ? 0.014 : 0.01 });
  if (bottom.style === "jeans" && !tall) b.shell(leg, { ...look, color: between(shade(bottom.color, 1.5), CREAM, 0.22), rig, heights: [0.178, 0.175, 0.118, 0.114], sides, off: (_a, y) => (y > 0.176 || y < 0.116 ? 0.021 : 0.0265), rim: 0.012 });
  if (brief) b.shell(leg, { ...look, color: shade(bottom.color, 0.86), rig, heights: [0.59, 0.588, 0.563, 0.56], sides, off: (_a, y) => (y > 0.589 || y < 0.562 ? 0.0205 : 0.0232), rim: 0.012 });
  if (bottom.style === "work") for (const [hi, lo, more, tone] of [[0.72, 0.585, 0.007, 1], [0.732, 0.688, 0.011, 0.88]] as const) b.shell(leg, { ...look, color: shade(bottom.color, tone), rig, heights: [hi, (hi + lo) / 2, lo], sides: 4, from: s * PI / 2 - 0.62, to: s * PI / 2 + 0.62, off: (a, y) => flow(a, y) + more, rim: 0.008 });
  if (brief) b.shell(leg, { color: skin, rig, coat: "skin", smooth: 0.65, vary: 0.012, heights: [0.62, 0.57, 0.52, 0.48, 0.44, 0.4, 0.35, 0.3, 0.24, 0.18, 0.12], sides: fine ? 12 : 8, off: 0, rim: 0.004 });

  const upper = wading ? shade(bottom.color, 0.55) : shoes.color, sneaker = !tall && shoes.style === "sneakers", lift = sneaker ? 0 : 0.004;
  if (tall) {
    b.shell(leg, { color: upper, rig, coat: "rubber", smooth: 0.9, vary: 0.01, heights: [0.392, 0.37, 0.33, 0.28, 0.23, 0.18, 0.14, 0.1], sides, off: (_a, y) => 0.016 + 0.006 * max(0, (y - 0.3) / 0.1), rim: 0.012 });
    b.shell(leg, { color: wading ? shade(upper, 0.8) : CREAM, rig, coat: "rubber", smooth: 0.4, vary: 0, heights: [0.396, 0.374], sides, off: 0.0245, rim: 0.008 });
  } else if (sneaker) b.shell(leg, { color: CREAM, rig, coat: "knit", smooth: 0.5, vary: 0.01, heights: brief ? [0.235, 0.23, 0.18, 0.14, 0.09] : [0.15, 0.09], sides: fine ? 12 : 8, off: 0.005, rim: 0.004 });
  else {
    b.shell(leg, { color: upper, rig, coat: "leather", smooth: 0.45, vary: 0.03, heights: [0.222, 0.218, 0.19, 0.155, 0.12, 0.09], sides, off: (_a, y) => (y > 0.22 ? 0.009 : 0.0125), rim: 0.008 });
    if (brief) b.shell(leg, { color: CREAM, rig, coat: "knit", smooth: 0.5, vary: 0.01, heights: [0.256, 0.252, 0.215], sides: fine ? 12 : 8, off: (_a, y) => (y > 0.254 ? 0.008 : 0.012), rim: 0.008 });
  }
  // Pie: secciones del talón a la punta
  const section = (z: number, half: number, low: number, high: number): { at: Point; u: Point; v: Point } => ({ at: [x + 0.004 * s * (z > 0.06 ? 1 : 0), (low + high) / 2, z], u: [half, 0, 0], v: [0, (high - low) / 2, 0] });
  b.tube([section(-0.06, 0.018, 0.024, 0.07), section(-0.05, 0.034, 0.012, 0.104 + lift), section(-0.02, 0.0395, 0.01, 0.122 + lift), section(0.018, 0.0405, 0.01, 0.12 + lift), section(0.05, 0.0425, 0.01, 0.094 + lift), section(0.085, 0.046, 0.01, 0.075 + lift), section(0.118, 0.0465, 0.01, 0.066 + lift), section(0.148, 0.041, 0.012, 0.058 + lift), section(0.17, 0.026, 0.016, 0.046), section(0.178, 0.01, 0.02, 0.038)], fine ? 14 : 8,
    { color: (r) => (sneaker && r > 7 ? RUBBER : !sneaker && !tall && r > 6 ? shade(upper, 0.84) : upper), rig: foot, coat: tall ? "rubber" : sneaker ? "cloth" : "leather", smooth: 0.55, vary: 0.02 });
  // En los tenis claros, el vivo de la suela y las agujetas van en azul para que se lean
  const pale = shoes.color.r + shoes.color.g + shoes.color.b > 1.9, trim = pale ? new Tone("#2f4a63") : CREAM;
  const sole = (z: number, half: number, y: number): Point[] => span(-half, half, 4).map((k) => [x + k, y, z]);
  const line = [[-0.066, 0.02], [-0.054, 0.037], [-0.015, 0.041], [0.03, 0.04], [0.085, 0.049], [0.12, 0.0495], [0.152, 0.0435], [0.176, 0.026], [0.185, 0.01]] as const, height = sneaker ? 0.026 : 0.024, rim: Point[] = [...line.map(([z, k]): Point => [x - k, 0, z]), ...line.slice().reverse().map(([z, k]): Point => [x + k, 0, z])];
  b.sheet([rim.map(([px, , pz]): Point => [px, height, pz]), rim.map(([px, , pz]): Point => [px, 0, pz])], true, { color: sneaker ? RUBBER : SOLE, rig: foot, coat: "rubber", smooth: 0.3, vary: 0.02 });
  if (sneaker) b.sheet([0.0195, 0.0135].map((y) => rim.map(([px, , pz]): Point => [x + (px - x) * 1.022, y, 0.06 + (pz - 0.06) * 1.01])), true, { color: pale ? trim : shoes.color, rig: foot, coat: "rubber", smooth: 0.3, vary: 0 });
  b.sheet(line.map(([z, k]) => sole(z, k, 0)), false, { color: shade(SOLE, 0.8), rig: foot, coat: "rubber", smooth: 0, vary: 0 });
  b.sheet(line.map(([z, k]) => sole(z, k, height).reverse()), false, { color: sneaker ? RUBBER : SOLE, rig: foot, coat: "rubber", smooth: 0, vary: 0 });
  if (fine && !tall) for (let i = 0; i < 4; i++) { const t = i / 3, z = 0.078 - t * 0.043, y = 0.083 + t * 0.037 + lift; b.strand([[x - 0.02, y - 0.008, z], [x, y + 0.003, z + (i % 2 ? 0.004 : -0.002)], [x + 0.02, y - 0.008, z]], [0.0028], 4, { color: sneaker ? trim : new Tone("#c9ab6e"), rig: foot, coat: "cloth", smooth: 0.3, vary: 0 }); }
}
