import type { Matrix4} from "three";
import { BufferAttribute, BufferGeometry, CanvasTexture, Mesh, MeshStandardMaterial, SRGBColorSpace } from "three";

export interface SignSpec {
  readonly text: string;
  readonly small?: string;
  readonly background: string;
  readonly ink: string;
  readonly border?: string;
  readonly width: number;
  readonly height: number;
  /** Colocación en el mundo: el letrero mira hacia +Z local. */
  readonly at: Matrix4;
}

const SIZE = 2048, PAD = 6;

/** Rótulos pintados a mano. Todos comparten una textura y una malla: cuestan una sola llamada de dibujo. */
export function signBoard(specs: readonly SignSpec[]): Mesh {
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d");
  canvas.width = canvas.height = SIZE;
  const position: number[] = [], uv: number[] = [], normal: number[] = [];
  let x = 0, y = 0, row = 0;
  for (const sign of specs) {
    const scale = Math.min(150, 1000 / sign.width), w = Math.round(sign.width * scale), h = Math.round(sign.height * scale);
    if (x + w + PAD > SIZE) { x = 0; y += row + PAD; row = 0; }
    if (g) paint(g, sign, x, y, w, h);
    const u0 = x / SIZE, u1 = (x + w) / SIZE, v0 = 1 - (y + h) / SIZE, v1 = 1 - y / SIZE, a = sign.width / 2, b = sign.height / 2;
    const corners = [[-a, -b, u0, v0], [a, -b, u1, v0], [a, b, u1, v1], [-a, b, u0, v1]] as const, e = sign.at.elements;
    for (const i of [0, 1, 2, 0, 2, 3] as const) {
      const [px, py, u, v] = corners[i];
      position.push(px * (e[0] ?? 0) + py * (e[4] ?? 0) + (e[12] ?? 0), px * (e[1] ?? 0) + py * (e[5] ?? 0) + (e[13] ?? 0), px * (e[2] ?? 0) + py * (e[6] ?? 0) + (e[14] ?? 0));
      normal.push(e[8] ?? 0, e[9] ?? 0, e[10] ?? 1);
      uv.push(u, v);
    }
    x += w + PAD;
    row = Math.max(row, h);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  const geometry = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(position), 3)).setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3)).setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ map: texture, roughness: 0.82 }));
  mesh.receiveShadow = true;
  return mesh;
}

function paint(g: CanvasRenderingContext2D, s: SignSpec, x: number, y: number, w: number, h: number): void {
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = s.background; g.fillRect(x, y, w, h);
  // Brochazos y desgaste para que no parezca impreso
  for (let i = 0; i < 26; i++) { g.fillStyle = i % 2 ? "#ffffff0d" : "#0000000c"; g.fillRect(x + ((i * 73.7) % w) - 20, y + ((i * 41.3) % h), 40 + ((i * 29) % 120), 2 + (i % 5)); }
  if (s.border !== undefined) { g.strokeStyle = s.border; g.lineWidth = Math.max(3, h * 0.035); const m = h * 0.07; g.strokeRect(x + m, y + m, w - m * 2, h - m * 2); }
  g.fillStyle = s.ink; g.textAlign = "center"; g.textBaseline = "middle";
  const fit = (text: string, size: number, font: string): void => { let px = size; do { g.font = `${font.startsWith('"') ? 700 : 800} ${px}px ${font}`; px -= 2; } while (g.measureText(text).width > w * 0.86 && px > 8); };
  const main = s.small === undefined ? 0.52 : 0.4;
  fit(s.text, h * (s.small === undefined ? 0.6 : 0.46), "Alegreya, Georgia, serif");
  g.fillText(s.text, x + w / 2, y + h * main);
  if (s.small !== undefined) { fit(s.small, h * 0.2, '"Alegreya Sans", sans-serif'); g.fillText(s.small, x + w / 2, y + h * 0.76); }
  g.restore();
}
