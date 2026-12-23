import type { Color } from "three";
import { headOf, headRig, torsoOf, wrap } from "./frame.ts";
import type { Shape } from "./frame.ts";
import { hatLine } from "./headwear.ts";
import { blend, one, rand, shade, span } from "./skin-builder.ts";
import type { Look, Point, SkinBuilder, Weights } from "./skin-builder.ts";

export type HairStyle = "bald" | "buzz" | "short" | "quiff" | "parted" | "curly" | "afro" | "bob" | "long" | "ponytail" | "braid" | "bun";

const { PI, sin, cos, abs, max, min } = Math;
const step = (v: number, from: number, to: number): number => { const t = min(1, max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };
const TOP = 1.795, SKULL: Point = [0, 1.69, -0.005];
/** Donde termina el cabello a cada ángulo: frente, sien, patilla, detrás de la oreja y nuca. */
const hairline = (angle: number, front: number, nape: number): number => {
  const a = abs(angle);
  if (a < 0.75) return front - 0.004 * (a / 0.75) ** 2;
  if (a < 1.12) return front - 0.004 - (front - 0.004 - 1.7) * step(a, 0.75, 1.12);
  if (a < 1.42) return 1.7 - 0.034 * step(a, 1.14, 1.3);
  if (a < 1.95) return 1.666 + 0.036 * step(a, 1.42, 1.55) - 0.036 * step(a, 1.7, 1.95);
  return 1.666 - (1.666 - nape) * step(a, 1.95, 2.5);
};

interface Cap { readonly front: number; readonly nape: number; /** Grosor: ángulo, y avance de la coronilla (0) al borde (1). */ readonly thick: (angle: number, v: number) => number; readonly rough: number }
const CAPS: Readonly<Record<Exclude<HairStyle, "bald">, Cap>> = {
  buzz: { front: 1.737, nape: 1.625, thick: () => 0.0032, rough: 0.0003 },
  short: { front: 1.738, nape: 1.622, thick: (a, v) => 0.019 - 0.0145 * step(v, 0.42, 0.97) + 0.004 * cos(a), rough: 0.0032 },
  quiff: { front: 1.742, nape: 1.628, thick: (a, v) => 0.0055 + 0.016 * (1 - step(v, 0.3, 0.72)) + 0.008 * max(0, cos(a)) * (1 - step(v, 0.6, 1)), rough: 0.0022 },
  parted: { front: 1.739, nape: 1.62, thick: (a, v) => (abs(wrap(a - 0.62)) < 0.1 ? 0.004 : 0.018 - 0.009 * step(v, 0.45, 0.95) + (a > -1.4 && a < 0.55 ? 0.007 : 0)), rough: 0.0018 },
  curly: { front: 1.738, nape: 1.62, thick: (_a, v) => 0.018 - 0.006 * step(v, 0.5, 1), rough: 0.004 },
  afro: { front: 1.741, nape: 1.605, thick: (a, v) => 0.058 - 0.012 * step(v, 0.75, 1) - 0.014 * max(0, cos(a)) * step(v, 0.4, 0.95), rough: 0.005 },
  bob: { front: 1.739, nape: 1.62, thick: (a, v) => 0.017 - 0.013 * step(v, 0.45, 0.75) * step(abs(a), 0.7, 1), rough: 0.0014 },
  long: { front: 1.741, nape: 1.62, thick: (a, v) => 0.015 - 0.011 * step(v, 0.45, 0.75) * step(abs(a), 0.7, 1), rough: 0.0014 },
  ponytail: { front: 1.741, nape: 1.632, thick: (_a, v) => 0.0095 - 0.003 * v, rough: 0.0012 },
  braid: { front: 1.741, nape: 1.63, thick: (_a, v) => 0.0095 - 0.003 * v, rough: 0.0012 },
  bun: { front: 1.741, nape: 1.632, thick: (_a, v) => 0.009 - 0.003 * v, rough: 0.0012 },
};
/** El cabello largo cuelga de la cabeza y descansa en los hombros. */
const fallRig = ([, y]: Point): Weights => (y > 1.6 ? headRig : y > 1.53 ? blend("neck", "head", (y - 1.53) / 0.07) : blend("chest", "neck", max(0, (y - 1.45) / 0.08)));

/** Con sombrero, lo de arriba se aplasta y los mechones sueltos no salen: queda lo que asoma por debajo. */
export function addHair(b: SkinBuilder, shape: Shape, style: HairStyle, color: Color, covered: boolean, /** Grosor de la ropa: la trenza descansa encima. */ bulk: number, fine: boolean): void {
  if (style === "bald") return;
  const head = headOf(shape), cap = CAPS[style], columns = fine ? 34 : 18, rows = fine ? 11 : 6, look: Look = { color, rig: headRig, coat: "hair", smooth: 0.45, vary: 0.05 };
  const angles = span(0, PI * 2, columns).slice(0, -1).map(wrap), noise = angles.map(() => rand(-1, 1)), edge = angles.map((a, i) => hairline(a, cap.front, cap.nape) + (style === "buzz" ? 0.0006 : 0.0021) * ((i % 2 ? 1 : -1) * 0.6 + (noise[i] ?? 0) * 0.7) * (abs(a) > 1.12 && abs(a) < 1.95 ? 0.4 : 1));
  // Con sombrero, una fila queda justo en su borde: arriba el cabello va aplastado y abajo recupera su cuerpo
  const half = Math.round(rows * 0.45), line = angles.map((a, i) => min(0.97, ((TOP - hatLine(a)) / (TOP - (edge[i] ?? 1.7))) ** (1 / 1.7)));
  const level = (i: number, r: number): number => { const at = line[i] ?? 1; return !covered ? r / rows : r <= half ? (at * r) / half : at + ((1 - at) * (r - half)) / (rows - half); };
  // Mechones: columnas vecinas suben y bajan un poco, y el tono cambia con ellas
  const thick = (i: number, v: number): number => {
    const a = angles[i] ?? 0, y = TOP - (TOP - (edge[i] ?? 1.7)) * v ** 1.7, t = cap.thick(a, v) + cap.rough * ((noise[i] ?? 0) * 0.8 + (i % 2 ? 0.7 : -0.7)) * step(v, 0.05, 0.3);
    const own = max(abs(a) > 1.95 ? 0.0085 : 0.003, t), hat = hatLine(a);
    return covered ? 0.0008 + (min(own, 0.022) - 0.0008) * step(y, hat, hat - 0.03) : own;
  };
  const at = (i: number, v: number, off: number): Point => { const a = angles[i] ?? 0; return head(a, TOP - (TOP - (edge[i] ?? 1.7)) * v ** 1.7, off); };
  const levels = Array.from({ length: rows + 1 }, (_, r) => angles.map((_a, i) => { const v = level(i, r); return at(i, v, thick(i, v) * (r === rows ? 0.72 : 1)); }));
  b.sheet([...levels, angles.map((_, i) => at(i, 1.012, -0.003))], true, { ...look, color: (r, i) => shade(color, (0.94 + 0.07 * ((i % 3) - 1) + (noise[i] ?? 0) * 0.05) * (r >= rows - 1 ? 0.86 : 1)) });

  if (style === "short" && !covered) for (let i = 0; i < (fine ? 26 : 10); i++) tuft(b, head, look, color, rand(-1, 1) * 1.5, rand(0.12, 0.62), 0.014, 0.024, 0.3);
  if (style === "quiff" && !covered) for (let i = 0; i < (fine ? 15 : 7); i++) {
    // Copete: nace en la frente, sube y se echa hacia atrás
    const x = ((i + 0.5) / (fine ? 15 : 7) - 0.5) * 0.112 + rand(-0.003, 0.003), side = 1 - (x / 0.066) ** 2, root = head(Math.asin(min(1, abs(x) / 0.078)) * Math.sign(x), 1.747, 0.002), lift = 0.034 * side + rand(0, 0.006);
    b.strand([root, [root[0] * 1.02, root[1] + 0.02 + lift * 0.5, root[2] + 0.007], [root[0] * 0.98, 1.797 + lift * 0.75, root[2] - 0.028], [root[0] * 0.9, 1.8 + lift * 0.35, root[2] - 0.075]], [0.009, 0.0125, 0.012, 0.003], 6, { ...look, color: shade(color, rand(0.9, 1.12)) }, 0.8, SKULL);
  }
  if (style === "parted" && !covered) for (let i = 0; i < (fine ? 11 : 6); i++) {
    // De la raya cruza la frente y baja a la otra sien
    const t = i / (fine ? 10 : 5), from = head(0.58, 1.752 + t * 0.034, 0.012), over = head(0.05 - t * 0.2, 1.758 + t * 0.03, 0.025), down = head(-0.62 - t * 0.3, 1.742 + t * 0.022, 0.022), end = head(-1.02 - t * 0.3, 1.722 + t * 0.012, 0.012);
    b.strand([from, over, down, end], [0.006, 0.0115, 0.011, 0.003], 6, { ...look, color: shade(color, rand(0.92, 1.1)) }, 0.7, SKULL);
  }
  // Los rizos de atrás son más grandes: ahí hay más cabeza que cubrir
  if (style === "curly") for (let i = 0; i < 110; i++) {
    const a = i * 2.39996, v = 0.1 + 0.88 * Math.sqrt((i + 0.5) / 110), w = wrap(a), y = TOP - (TOP - hairline(w, cap.front, cap.nape)) * v ** 1.7;
    if (covered && y > 1.688) continue;
    const r = rand(0.0095, 0.015) * (1.25 - 0.3 * cos(w));
    b.ball(head(w, y, covered ? 0.006 : 0.019 - 0.005 * v), [r, r * rand(0.8, 1), r], fine ? 7 : 5, { ...look, color: shade(color, rand(0.85, 1.15)), smooth: 0.65 });
  }
  if (style === "afro") for (let i = 0; i < 130; i++) {
    const v = 0.06 + 0.94 * Math.sqrt((i + 0.5) / 130), w = wrap(i * 2.39996), y = TOP - (TOP - hairline(w, cap.front, cap.nape)) * v ** 1.7;
    if (covered && y > 1.678) continue;
    const r = rand(0.014, 0.02) * (1.2 - 0.25 * cos(w)), off = cap.thick(w, v) - 0.006;
    b.ball(head(w, y, covered ? min(off, 0.019) : off), [r, r, r], fine ? 7 : 5, { ...look, color: shade(color, rand(0.86, 1.12)), smooth: 0.65 });
  }

  if (style === "bob" || style === "long") {
    // Cortina: sale de la sien, da la vuelta por detrás y cae. Las puntas se meten un poco
    const from = 0.98, sides = fine ? 30 : 16, end = style === "bob" ? 1.565 : 1.462, turns = span(from, PI * 2 - from, sides), wave = turns.map(() => rand(-1, 1)), heights = [1.768, 1.735, 1.712, 1.685, 1.655, 1.622, 1.59, ...(style === "long" ? [1.55, 1.515, 1.485] : []), end];
    const reach = (a: number, y: number, i: number): Point => {
      const w = wrap(a), back = abs(w) > 1.6 ? 1 : 0, base = head(w, max(1.688, y), (y > 1.75 ? 0.013 : 0.0175) + (covered && y > 1.7 ? -0.0125 : 0)), t = max(0, (1.688 - y) / 0.23), tip = y === end ? 0.006 : 0, out = (style === "bob" ? 0.014 * sin(min(1, t * 1.8) * PI) : 0.02 * sin(min(1, t) * PI * 0.8)) - tip;
      return [base[0] + sin(w) * out + 0.0016 * (i % 2 ? 1 : -1) * sin(w), y + (y === end ? (wave[i] ?? 0) * 0.006 : 0), base[2] + cos(w) * out - (style === "long" && back ? 0.012 * t : 0)];
    };
    const outer = heights.map((y) => turns.map((a, i) => reach(a, y, i))), inner = heights.map((y) => turns.map((a, i): Point => { const p = reach(a, y, i), w = wrap(a); return [p[0] - sin(w) * 0.011, p[1], p[2] - cos(w) * 0.011]; }));
    const tone: Look = { ...look, rig: fallRig, color: (r, i) => shade(color, 0.95 + ((i % 3) - 1) * 0.07 + (wave[i] ?? 0) * 0.04 - r * 0.004) };
    b.sheet([...outer.map((row, r) => { const back = inner[r], first = back?.[0], last = back?.at(-1); return first && last ? [first, ...row, last] : row; }), [...(inner.at(-1)?.slice(0, 1) ?? []), ...(inner.at(-1) ?? []), ...(inner.at(-1)?.slice(-1) ?? [])]], false, tone);
    b.sheet(inner.map((row) => row.slice().reverse()), false, { ...tone, color: shade(color, 0.6) });
    // Fleco abierto a los lados
    if (!covered) for (const s of [1, -1]) for (let i = 0; i < 5; i++) { const t = i / 4; b.strand([head(s * 0.04, 1.775 + t * 0.012, 0.012), head(s * (0.3 + t * 0.12), 1.752 + t * 0.012, 0.02), head(s * (0.72 + t * 0.12), 1.722 + t * 0.012, 0.02), head(s * (1.06 + t * 0.06), 1.688, 0.016)], [0.006, 0.0095, 0.009, 0.005], 6, { ...look, color: shade(color, rand(0.92, 1.1)) }, 0.7, SKULL); }
  }
  if (style === "ponytail" || style === "braid" || style === "bun") {
    const band: Look = { color: shade(color, 0.45), rig: headRig, coat: "cloth", smooth: 0.5, vary: 0 };
    // Con sombrero, el chongo y la cola se amarran más abajo, en la nuca
    const low = covered ? 0.084 : 0;
    // Cabello recogido: mechones que corren hacia atrás
    if (!covered) for (const s of [1, -1]) for (let i = 0; i < 6; i++) { const t = i / 5; b.strand(span(0, 1, fine ? 11 : 6).map((k) => head(s * (0.1 + t * 0.95 + (2.95 - t * 0.95) * k), 1.744 - t * 0.024 + (0.03 - t * 0.034) * sin(k * PI) - k * 0.004, 0.0105 - 0.0045 * (1 - sin(k * PI)))), [0.004, 0.007, 0.0085, 0.0085, 0.0085, 0.0085, 0.008, 0.008, 0.007, 0.006, 0.005, 0.004], 6, { ...look, color: shade(color, rand(0.92, 1.1)) }, 0.6, SKULL); }
    if (style === "bun") { b.ball([0, 1.752 - low, -0.121], [0.04, 0.038, 0.035], fine ? 12 : 8, { ...look, color: (r, i) => shade(color, 0.92 + ((r + i) % 3) * 0.07) }); for (let i = 0; i < 3; i++) b.strand(span(0, PI * 1.5, 6).map((g): Point => [cos(g + i * 2.1) * 0.03, 1.752 - low + sin(g + i * 2.1) * 0.029, -0.144 + abs(sin(g)) * 0.006]), [0.004, 0.0075, 0.0075, 0.0075, 0.0075, 0.007, 0.003], 5, { ...look, color: shade(color, 1.06) }); }
    if (style === "ponytail") { b.strand([[0, 1.738 - low, -0.098], [0, 1.742 - low, -0.116]], [0.0155], 8, band); b.strand([[0, 1.74 - low, -0.108], [0, 1.742 - low, -0.137], [0, 1.705 - low * 0.9, -0.158], [0, 1.65 - low * 0.6, -0.155], [0.002, 1.602, -0.143], [0.002, 1.572, -0.138]], [0.014, 0.025, 0.031, 0.028, 0.019, 0.003], fine ? 10 : 7, { ...look, color: (r, i) => shade(color, 0.92 + ((i * 2 + r) % 3) * 0.08), rig: ([, y]) => (y > 1.62 ? headRig : blend("neck", "head", (y - 1.54) / 0.08)) }, 0.85); }
    if (style === "braid") {
      // Baja por la nuca, pasa sobre el hombro izquierdo y cae al frente
      const torso = torsoOf(shape), over = bulk + 0.015, path: Point[] = [[0.012, 1.655, -0.103], [0.034, 1.625, -0.1], [0.054, 1.59, -0.088], [0.072, 1.555, -0.066], [0.084, 1.525, -0.034], ...([[1.25, 1.482], [0.92, 1.466], [0.6, 1.443], [0.38, 1.41], [0.28, 1.375], [0.24, 1.338], [0.225, 1.3], [0.22, 1.264]] as const).map(([a, y]) => torso(a, y, over))], end = path.at(-1) ?? [0, 0, 0];
      path.forEach((p, i) => { const s = i % 2 ? 1 : -1, size = 0.0215 - i * 0.0006; b.ball([p[0] + s * 0.0065, p[1], p[2]], [size, size * 1.55, size * 0.85], 8, { ...look, rig: fallRig, color: shade(color, s > 0 ? 1.07 : 0.9), smooth: 0.55 }); });
      b.ball([end[0], end[1] - 0.024, end[2]], [0.0115, 0.0075, 0.0115], 7, { ...band, rig: one("chest") }).strand([[end[0], end[1] - 0.027, end[2]], [end[0], end[1] - 0.048, end[2] + 0.001], [end[0], end[1] - 0.072, end[2]]], [0.008, 0.0135, 0.002], 6, { ...look, rig: one("chest") });
    }
  }
}

/** Mechón corto y despeinado sobre la coronilla. */
function tuft(b: SkinBuilder, head: ReturnType<typeof headOf>, look: Look, color: Color, angle: number, v: number, off: number, length: number, sweep: number): void {
  const y = TOP - (TOP - 1.735) * v ** 1.7, a = head(angle, y, off - 0.006), mid = head(angle + sweep * 0.4, y - 0.002, off + 0.007), end = head(angle + sweep, y - length * 0.5, off + 0.002);
  b.strand([a, mid, end], [0.009, 0.0095, 0.002], 5, { ...look, color: shade(color, rand(0.88, 1.14)) }, 0.75, SKULL);
}
