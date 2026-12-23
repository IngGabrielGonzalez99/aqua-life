import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial } from "three";
import { rand } from "../render/geometry.ts";

interface FishLook {
  readonly back: string; readonly side: string; readonly belly: string; readonly fin: string;
  /** Alto y ancho del cuerpo respecto a su largo. */
  readonly height: number; readonly width: number;
  readonly snout: number; readonly stripes?: number; readonly line?: boolean; readonly whiskers?: boolean; readonly backFin?: number; readonly mask?: boolean;
  /** Manchas repartidas por el cuerpo. */
  readonly patches?: string;
  /** Largo en metros = k · peso^(1/3). */
  readonly k: number;
}
const LOOKS: Readonly<Record<string, FishLook>> = {
  sunfish: { back: "#4f6a4e", side: "#9aa04c", belly: "#d98b3a", fin: "#6b7446", height: 0.46, width: 0.14, snout: 0.75, stripes: 6, k: 0.27 },
  tilapia: { back: "#5d666b", side: "#9aa39c", belly: "#cfc9b4", fin: "#8f6a63", height: 0.4, width: 0.15, snout: 0.85, stripes: 7, k: 0.3 },
  carp: { back: "#7a6236", side: "#b8954e", belly: "#dcc68c", fin: "#a8703d", height: 0.31, width: 0.18, snout: 0.9, whiskers: true, k: 0.33 },
  catfish: { back: "#3d4444", side: "#6d7470", belly: "#cfc9b8", fin: "#4b5150", height: 0.21, width: 0.2, snout: 1.25, whiskers: true, backFin: 0.35, k: 0.37 },
  bass: { back: "#465a35", side: "#869157", belly: "#dcd9bd", fin: "#5f6b41", height: 0.28, width: 0.16, snout: 1.05, line: true, k: 0.33 },
  gar: { back: "#57583a", side: "#94895a", belly: "#ddd3aa", fin: "#7a6a40", height: 0.125, width: 0.1, snout: 2.4, stripes: 0, backFin: 0.3, line: true, k: 0.5 },
  trout: { back: "#4c5f52", side: "#a9aa98", belly: "#e2dcc8", fin: "#8a7a66", height: 0.23, width: 0.13, snout: 0.95, line: true, k: 0.35 },
  sucker: { back: "#5b5a43", side: "#a39a72", belly: "#e0d8bd", fin: "#a5733f", height: 0.22, width: 0.17, snout: 1.15, whiskers: false, backFin: 0.5, k: 0.35 },
  golden: { back: "#6f7a35", side: "#e0a42e", belly: "#d4572a", fin: "#d9843a", height: 0.25, width: 0.13, snout: 0.95, line: true, k: 0.34 },
  // Los legendarios
  abuela: { back: "#b7ab8c", side: "#e4dcc3", belly: "#f1ead6", fin: "#d98a63", height: 0.34, width: 0.2, snout: 0.9, whiskers: true, patches: "#cf6f45", k: 0.37 },
  goyo: { back: "#14191b", side: "#2b3233", belly: "#a9a08a", fin: "#191e20", height: 0.24, width: 0.25, snout: 1.25, whiskers: true, backFin: 0.35, patches: "#46504d", k: 0.4 },
  machete: { back: "#39452c", side: "#8f966e", belly: "#e3dcb8", fin: "#59603a", height: 0.12, width: 0.1, snout: 2.4, backFin: 0.3, line: true, patches: "#2b331f", k: 0.53 },
  catrina: { back: "#cfd4d2", side: "#eef0ec", belly: "#ffffff", fin: "#7d3f66", height: 0.25, width: 0.14, snout: 0.95, patches: "#2a2230", mask: true, k: 0.4 },
  tonatiuh: { back: "#b5661c", side: "#f2b22c", belly: "#e2451f", fin: "#e8622a", height: 0.27, width: 0.14, snout: 0.95, line: true, patches: "#ffd65c", k: 0.4 },
};

export const fishLength = (speciesId: string, weightKg: number): number => (LOOKS[speciesId]?.k ?? 0.32) * Math.cbrt(weightKg);

const cache = new Map<string, BufferGeometry>();
export const fishMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.12, side: 2 });

/** Pez de un metro de largo, con la boca hacia +X. Se escala con el peso. */
export function fishGeometry(speciesId: string): BufferGeometry {
  const cached = cache.get(speciesId);
  if (cached) return cached;
  const look = LOOKS[speciesId];
  if (look === undefined) throw new Error(`Falta el modelo de ${speciesId}`);
  const pos: number[] = [], col: number[] = [];
  const [back, side, belly, fin] = [look.back, look.side, look.belly, look.fin].map((h) => new Color(h)) as [Color, Color, Color, Color];
  const patches = look.patches === undefined ? null : new Color(look.patches);
  const tri = (a: readonly number[], b: readonly number[], c: readonly number[], color: Color): void => { const tint = color.clone().multiplyScalar(rand(0.9, 1.1)); pos.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) col.push(tint.r, tint.g, tint.b); };
  const sides = 10, stations = 13;
  const profile = (t: number): number => Math.sin(Math.PI * Math.min(1, t ** (0.62 * look.snout) * 0.97 + 0.012)) ** 0.8 * (1 - 0.16 * t) + 0.12 * t;
  const ring = Array.from({ length: stations }, (_, r) => {
    const t = r / (stations - 1), x = 0.5 - t * 0.82, p = Math.max(0.07, profile(t)), tail = t > 0.8 ? 1 - (t - 0.8) * 2.4 : 1;
    return Array.from({ length: sides }, (_, i) => { const a = (i / sides) * Math.PI * 2 + Math.PI / 2; return [x, Math.sin(a) * p * look.height * 0.5 * tail + look.height * 0.02, Math.cos(a) * p * look.width * 0.5 * tail]; });
  });
  const at = (r: number, i: number): readonly number[] => ring[r]?.[i % sides] ?? [0, 0, 0];
  for (let r = 0; r < stations - 1; r++) for (let i = 0; i < sides; i++) {
    const up = Math.sin(((i + 0.5) / sides) * Math.PI * 2 + Math.PI / 2), color = up > 0.55 ? back.clone() : up > -0.45 ? side.clone().lerp(back, Math.max(0, up) * 0.5) : belly.clone();
    if (look.stripes && up > -0.4 && Math.sin((r / stations) * Math.PI * look.stripes * 1.6) > 0.35 && r > 2) color.lerp(back, 0.5);
    if (look.line && Math.abs(up) < 0.32 && r > 1) color.lerp(back, 0.62);
    if (patches && up > -0.7 && Math.sin(r * 2.1 + i * 3.7) + Math.sin(r * 1.3 - i * 1.9) > 0.95) color.lerp(patches, 0.8);
    // La cara pintada: cuencas oscuras
    if (look.mask && patches && r < 3 && Math.abs(up) < 0.75) color.lerp(patches, r === 1 ? 0.85 : 0.35);
    tri(at(r, i), at(r + 1, i), at(r, i + 1), color);
    tri(at(r, i + 1), at(r + 1, i), at(r + 1, i + 1), color);
  }
  for (let i = 0; i < sides; i++) tri([0.505, look.height * 0.01, 0], at(0, i), at(0, i + 1), side.clone().lerp(belly, 0.4));
  const h = look.height, start = -0.3;
  // Cola
  for (const s of [-1, 1]) { tri([start, s * h * 0.06, 0.004], [-0.5, s * h * 0.46, 0], [-0.42, 0, 0], fin); tri([start, s * h * 0.06, -0.004], [-0.42, 0, 0], [start, 0, 0], fin); }
  // Dorsal, anal, pélvicas y pectorales
  const top = look.backFin ?? 0.75, dorsal = 0.22 * top, x0 = top < 0.5 ? -0.02 : 0.2, x1 = top < 0.5 ? -0.24 : -0.2, bodyTop = (x: number): number => profile((0.5 - x) / 0.82) * h * 0.5;
  for (let i = 0; i < 6; i++) {
    const a = x0 + ((x1 - x0) * i) / 6, b = x0 + ((x1 - x0) * (i + 1)) / 6, rise = (k: number): number => Math.max(0.03, dorsal * h * 1.6 * Math.sin(Math.PI * (0.18 + 0.72 * k)) + 0.015);
    tri([a, bodyTop(a) - 0.01, 0], [a - 0.03, bodyTop(a) + rise(i / 6), 0], [b, bodyTop(b) - 0.01, 0], fin);
    tri([b, bodyTop(b) - 0.01, 0], [a - 0.03, bodyTop(a) + rise(i / 6), 0], [b - 0.03, bodyTop(b) + rise((i + 1) / 6), 0], fin);
  }
  tri([-0.06, -bodyTop(-0.06) + 0.012, 0], [-0.21, -bodyTop(-0.1) - h * 0.15, 0], [-0.22, -bodyTop(-0.22) + 0.012, 0], fin);
  for (const s of [-1, 1]) {
    const w = look.width * 0.44;
    tri([0.17, -h * 0.05, s * w], [0.03, -h * 0.12, s * (w + 0.07)], [0.05, -h * 0.26, s * (w + 0.04)], fin);
    tri([0.12, -h * 0.36, s * w * 0.4], [0, -h * 0.58, s * w * 0.6], [0.03, -h * 0.34, s * w * 0.4], fin);
    // Ojo
    const ex = 0.5 - 0.115 * Math.max(0.85, look.snout), t = (0.5 - ex) / 0.82, ez = profile(t) * look.width * 0.5 * 0.86, ey = profile(t) * h * 0.17 + h * 0.02, er = 0.017 + h * 0.018;
    for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.283, b = ((i + 1) / 7) * 6.283; for (const [r, z, c] of [[er, 0.004, new Color("#d9c27a")], [er * 0.62, 0.008, new Color("#14130f")]] as const) tri([ex, ey, s * (ez + z)], [ex + Math.cos(a) * r, ey + Math.sin(a) * r, s * (ez + z * 0.7)], [ex + Math.cos(b) * r, ey + Math.sin(b) * r, s * (ez + z * 0.7)], c); }
    if (look.whiskers) for (const [dy, len] of [[-0.02, 0.17], [-0.05, 0.1]] as const) tri([0.475, dy * h * 3, s * 0.02], [0.468, dy * h * 3 - 0.008, s * 0.024], [0.475 - len * 0.35, dy * h * 3 - len * 0.5, s * (0.02 + len * 0.75)], back);
  }
  const g = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(pos, 3)).setAttribute("color", new Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  cache.set(speciesId, g);
  return g;
}

export function createFish(speciesId: string, weightKg: number): Mesh {
  const mesh = new Mesh(fishGeometry(speciesId), fishMaterial);
  mesh.scale.setScalar(fishLength(speciesId, weightKg));
  mesh.castShadow = true;
  return mesh;
}
