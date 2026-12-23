import { Color, Vector3 } from "three";
import type { Mesh } from "three";
import type { RoleId } from "@aqua/content";
import type { Outfit } from "../character/body.ts";
import { neighbor } from "../character/casting.ts";
import { beam, box, cylinder, solid } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";

const hex = (c: string): Color => new Color(c), V = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
const SKINS = ["#b07a55", "#9c6644", "#8f5d3e", "#c08a64", "#7f5236"].map(hex), HAIRS = ["#2c221d", "#1f1a18", "#5a534d", "#3d2a20", "#7a746c"].map(hex);
const TROUSERS = ["#4a5a3c", "#3f4c5c", "#54483a", "#5b4a44"].map(hex);
/** La ropa dice el puesto desde lejos; la persona, el resto. */
const SHIRTS: Readonly<Record<RoleId, readonly Color[]>> = { helper: ["#c98f3f", "#7f9a58", "#b5603f", "#d0b36a"].map(hex), technician: ["#3f7d86", "#4f8f8a"].map(hex), driver: ["#8d3f34", "#4d5f86"].map(hex), manager: ["#ece3cc", "#dcd6c2"].map(hex) };
const pick = <T>(list: readonly T[], n: number): T => list[Math.abs(Math.floor(n)) % list.length] as T;

export function crewOutfit({ role, look, bun }: { readonly role: RoleId; readonly look: number; readonly bun: boolean }): Outfit {
  return neighbor({
    shirt: pick(SHIRTS[role], look), trousers: pick(TROUSERS, look / 7), boots: role === "manager" ? PAL.leather : PAL.trunk, skin: pick(SKINS, look / 3), hair: pick(HAIRS, look / 11), bun, build: 0.98 + ((look % 17) / 17) * 0.2,
    hat: role === "helper" ? PAL.straw : role === "manager" ? hex("#8b6a47") : role === "driver" && !bun ? hex("#2f4a5a") : null, apron: role === "technician" ? hex("#e3e6da") : null,
  }, look);
}

/** Herramientas de mango largo: el mango corre hacia +Z desde la mano derecha. */
export function netModel(): Mesh {
  const p = [beam(V(0, 0, -0.35), V(0, 0, 1.95), 0.017, 0.015, PAL.woodPale, 7)], rim = 14;
  for (let i = 0; i < rim; i++) { const a = (i / rim) * Math.PI * 2, b = ((i + 1) / rim) * Math.PI * 2; p.push(beam(V(Math.cos(a) * 0.3, 0, 2.24 + Math.sin(a) * 0.3), V(Math.cos(b) * 0.3, 0, 2.24 + Math.sin(b) * 0.3), 0.013, 0.013, PAL.metal, 5)); }
  for (let i = 0; i < rim; i++) { const a = (i / rim) * Math.PI * 2; p.push(beam(V(Math.cos(a) * 0.29, 0, 2.24 + Math.sin(a) * 0.29), V(Math.cos(a) * 0.1, -0.34, 2.24 + Math.sin(a) * 0.1), 0.006, 0.006, PAL.cream, 3)); }
  for (const [r, y] of [[0.22, -0.12], [0.15, -0.25]] as const) for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, b = ((i + 1) / 8) * Math.PI * 2; p.push(beam(V(Math.cos(a) * r, y, 2.24 + Math.sin(a) * r), V(Math.cos(b) * r, y, 2.24 + Math.sin(b) * r), 0.005, 0.005, PAL.cream, 3)); }
  return solid(p);
}
/** Sonda de oxígeno: vara, cable y medidor junto a la mano. */
export function probeModel(): Mesh {
  return solid([beam(V(0, 0, -0.3), V(0, 0, 1.75), 0.013, 0.01, PAL.metal, 6), cylinder(0.026, 0.026, 0.2, 8, [0, 0, 1.82], PAL.rockDark, [Math.PI / 2, 0, 0]), box([0.1, 0.05, 0.17], [0, 0.05, 0.25], hex("#d9a92f")), box([0.07, 0.012, 0.07], [0, 0.082, 0.28], hex("#cfe0c4")), beam(V(0.02, 0.05, 0.34), V(0.02, 0.02, 1.7), 0.006, 0.006, PAL.rockDark, 4)]);
}
export function clipboardModel(): Mesh {
  return solid([box([0.24, 0.014, 0.32], [0, 0, 0], PAL.wood), box([0.2, 0.006, 0.26], [0, 0.011, -0.01], PAL.cream), box([0.09, 0.02, 0.035], [0, 0.018, 0.14], PAL.metal), ...[0, 1, 2, 3].map((i) => box([0.13 - (i % 2) * 0.03, 0.003, 0.008], [-0.01, 0.016, 0.07 - i * 0.045], PAL.rockDark))]);
}
export function bucketModel(): Mesh {
  return solid([cylinder(0.14, 0.105, 0.24, 11, [0, -0.3, 0], PAL.teal), cylinder(0.145, 0.145, 0.02, 11, [0, -0.185, 0], PAL.metal), cylinder(0.128, 0.128, 0.02, 11, [0, -0.19, 0], PAL.leather), beam(V(-0.135, -0.19, 0), V(-0.06, -0.03, 0), 0.006, 0.006, PAL.metal, 4), beam(V(0.135, -0.19, 0), V(0.06, -0.03, 0), 0.006, 0.006, PAL.metal, 4), beam(V(-0.06, -0.03, 0), V(0.06, -0.03, 0), 0.011, 0.011, PAL.wood, 5)]);
}

/** Tablón de avisos: postes, techito de teja y corcho. Los papelitos se ponen aparte, uno por candidato. */
export function noticeBoardModel(): Mesh {
  const p = [box([1.7, 1.05, 0.07], [0, 1.42, 0], hex("#a9855a")), box([1.84, 0.09, 0.12], [0, 1.98, 0], PAL.wood), box([1.84, 0.09, 0.12], [0, 0.87, 0], PAL.wood)];
  for (const x of [-0.9, 0.9]) p.push(box([0.12, 2.35, 0.12], [x, 1.1, 0], PAL.wood), cylinder(0.14, 0.17, 0.1, 7, [x, 0.02, 0], PAL.rock));
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) p.push(box([0.25, 0.05, 0.42], [-0.98 + i * 0.245, 2.33 - (i % 2) * 0.012, s * 0.17], PAL.roof.clone().multiplyScalar(0.88 + ((i * 7) % 5) * 0.06), [s * 0.5, 0, 0]));
  p.push(box([2.2, 0.06, 0.08], [0, 2.44, 0], PAL.roof));
  // Avisos viejos, ya deslavados
  p.push(box([0.2, 0.26, 0.012], [-0.68, 1.66, 0.045], hex("#cdbf9c"), [0, 0, 0.09]), box([0.26, 0.17, 0.012], [0.62, 1.72, 0.045], hex("#c4a98a"), [0, 0, -0.06]), box([0.18, 0.22, 0.012], [0.7, 1.1, 0.045], hex("#b9c2ad"), [0, 0, 0.12]));
  return solid(p);
}
export const paperModel = (i: number): Mesh => solid([box([0.36, 0.46, 0.012], [0, 0, 0], PAL.cream), box([0.05, 0.05, 0.03], [0, 0.19, 0.012], i % 2 ? PAL.red : PAL.teal), box([0.17, 0.028, 0.006], [0, 0.11, 0.011], PAL.rockDark), ...[0, 1, 2, 3].map((k) => box([0.24 - ((k + i) % 3) * 0.04, 0.012, 0.006], [-0.01, 0.045 - k * 0.055, 0.011], PAL.rock))]);
