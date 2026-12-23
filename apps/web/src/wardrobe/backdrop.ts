import { CanvasTexture, SRGBColorSpace } from "three";
import { createRng } from "@aqua/sim";

const W = 1024, H = 1024;

/** Telón pintado a brochazos, como los de los fotógrafos de pueblo: el lago al amanecer, cerros y pinos. */
export function paintBackdrop(): CanvasTexture {
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d"), rng = createRng(77), r = (a: number, b: number): number => rng.range(a, b);
  canvas.width = W; canvas.height = H;
  if (g) {
    const horizon = H * 0.56, mix = (from: readonly number[], to: readonly number[], t: number, jitter: number): string => `rgb(${from.map((v, i) => Math.round(v + ((to[i] ?? v) - v) * t + r(-jitter, jitter))).join()})`;
    /** Pincelada ancha con cerdas: varias rayas casi del mismo color. */
    const stroke = (x: number, y: number, length: number, width: number, angle: number, color: string, alpha: number): void => {
      g.save(); g.translate(x, y); g.rotate(angle); g.fillStyle = color;
      for (let i = 0; i < 5; i++) { g.globalAlpha = alpha * r(0.45, 1); g.beginPath(); g.ellipse(r(-4, 4), (i - 2) * width * 0.19, length * r(0.42, 0.54), width * 0.14, 0, 0, Math.PI * 2); g.fill(); }
      g.restore();
    };
    g.fillStyle = "#a9a78f"; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 1500; i++) { const y = r(-20, horizon + 20), t = y / horizon; stroke(r(0, W), y, r(70, 190), r(16, 34), r(-0.25, 0.12), t < 0.5 ? mix([96, 122, 128], [160, 168, 152], t * 2, 9) : mix([160, 168, 152], [226, 194, 142], (t - 0.5) * 2, 9), 0.5); }
    // Nubes largas con luz por debajo
    for (let c = 0; c < 7; c++) { const cx = r(0, W), cy = r(H * 0.12, H * 0.38), size = r(90, 220); for (let i = 0; i < 34; i++) stroke(cx + r(-size, size), cy + r(-16, 16), r(40, 110), r(10, 22), r(-0.1, 0.1), i % 3 ? mix([206, 196, 170], [236, 214, 172], r(0, 1), 6) : "rgb(142,146,140)", 0.42); }
    // Tres cordilleras: la lejana casi se pierde en la bruma
    for (const [base, tall, from, to, seed] of [[0.5, 0.17, [132, 144, 138], [178, 172, 146], 1.3], [0.535, 0.12, [92, 112, 102], [140, 146, 122], 4.1], [0.56, 0.07, [62, 82, 70], [96, 112, 88], 8.7]] as const) {
      const ridge = (x: number): number => H * base - H * tall * (0.45 + 0.3 * Math.sin(x * 0.0061 + seed) + 0.17 * Math.sin(x * 0.0153 + seed * 2.1) + 0.08 * Math.sin(x * 0.043 + seed));
      for (let i = 0; i < 620; i++) { const x = r(-20, W + 20), top = ridge(x), y = r(top + 5, horizon + 8); stroke(x, y, r(30, 80), r(10, 20), r(0.35, 0.9) * (Math.sin(x * 0.02) > 0 ? 1 : -1), mix(from, to, (y - top) / Math.max(1, horizon - top), 8), 0.75); }
    }
    // Agua: pinceladas acostadas que repiten el cielo, y el reflejo del sol
    for (let i = 0; i < 1300; i++) { const y = r(horizon, H * 0.86), t = (y - horizon) / (H * 0.3); stroke(r(0, W), y, r(60, 180), r(7, 16), r(-0.03, 0.03), mix([196, 180, 142], [66, 94, 92], Math.min(1, t * 1.15), 10), 0.55); }
    for (let i = 0; i < 90; i++) stroke(W * 0.63 + r(-1, 1) * r(10, 90), r(horizon + 4, H * 0.8), r(20, 70), r(3, 7), 0, "rgb(246,218,164)", 0.5);
    // Pinos en las dos orillas
    const pine = (x: number, foot: number, tall: number, tone: number): void => { for (let i = 0; i < 46; i++) { const t = i / 45, w = tall * 0.2 * (0.12 + t) * r(0.7, 1.1); for (const s of [-1, 1]) stroke(x + s * w * 0.5, foot - tall * (1 - t), w * 1.15, tall * 0.045, s * 0.42, mix([34, 52, 44], [74, 92, 62], tone + r(-0.2, 0.2), 6), 0.85); } };
    for (let i = 0; i < 15; i++) { const left = i % 2 === 0, x = left ? r(-20, W * 0.24) : r(W * 0.8, W + 20); pine(x, horizon + r(14, 44), r(110, 250), r(0, 0.6)); }
    // Orilla con pasto y piedras
    for (let i = 0; i < 900; i++) { const x = r(0, W), y = r(H * 0.82, H + 10), t = (y - H * 0.82) / (H * 0.18); stroke(x, y, r(24, 70), r(9, 20), r(-1.7, -1.2), mix([112, 112, 68], [66, 66, 46], t, 12), 0.6); }
    // Viñeta y desgaste de la tela
    const shade = g.createRadialGradient(W / 2, H * 0.5, H * 0.22, W / 2, H * 0.5, H * 0.74);
    shade.addColorStop(0, "#0000"); shade.addColorStop(1, "#1d1a13b8");
    g.globalAlpha = 1; g.fillStyle = shade; g.fillRect(0, 0, W, H);
    g.globalAlpha = 0.05; g.fillStyle = "#1a160f";
    for (let i = 0; i < H; i += 3) g.fillRect(0, i, W, 1);
    for (let i = 0; i < W; i += 3) g.fillRect(i, 0, 1, H);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
