import { BufferAttribute, Color, Mesh, MeshStandardMaterial, PlaneGeometry, Vector3 } from "three";
import type { BufferGeometry, Object3D } from "three";
import type { Site } from "./heightfield.ts";
import { coveredByFine } from "./east-terrain.ts";
import { rand } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";
import { dugShare, fbm, groundHeight, lakeShape, nearestSite, pathDistance, PLANT, STAND, TRUCK_ROW, YARD } from "./heightfield.ts";
import { roadAt } from "./route.ts";
import { MathUtils } from "three";

const { smoothstep } = MathUtils;
const NEAR_SIZE = 116;
const CENTER = { x: 2, z: -4 };

type FaceColor = (x: number, y: number, z: number, normalY: number, out: Color) => void;

function facet(plane: PlaneGeometry, shade: FaceColor): BufferGeometry {
  const g = plane.toNonIndexed();
  g.deleteAttribute("uv");
  g.computeVertexNormals();
  const p = g.getAttribute("position"), n = g.getAttribute("normal");
  const colors = new Float32Array(p.count * 3), c = new Color();
  for (let i = 0; i < p.count; i += 3) {
    const mean = (get: (k: number) => number): number => (get(i) + get(i + 1) + get(i + 2)) / 3;
    shade(mean((k) => p.getX(k)), mean((k) => p.getY(k)), mean((k) => p.getZ(k)), n.getY(i), c);
    for (let k = 0; k < 3; k++) c.toArray(colors, (i + k) * 3);
  }
  return g.setAttribute("color", new BufferAttribute(colors, 3));
}

function shadeNear(x: number, y: number, z: number, normalY: number, c: Color): void {
  c.copy(PAL.grassB).lerp(PAL.grassA, smoothstep(fbm(x * 0.12, z * 0.12), 0.3, 0.65)).lerp(PAL.grassDry, smoothstep(fbm(x * 0.06 + 40, z * 0.06), 0.45, 0.75) * 0.75);
  c.lerp(PAL.sand, 1 - smoothstep(y, 0.12, 0.75));
  if (y < 0) c.lerp(PAL.soil, smoothstep(-y, 0, 1.2));
  c.lerp(PAL.rock, smoothstep(0.86 - normalY, 0, 0.14) * smoothstep(y, 1, 6));
  if (lakeShape(x, z) > 1.12) c.lerp(PAL.soil, (1 - smoothstep(pathDistance(x, z), 0.75, 1.5)) * smoothstep(x, 1, 5) * (1 - smoothstep(x, 44, 50)) * 0.85);
  if (x > 36) c.lerp(PAL.soil, 0.85 * (1 - smoothstep(roadAt(x, z).d + (fbm(x * 0.8, z * 0.8) - 0.5) * 0.9, 1.6, 3.2)));
  c.lerp(PAL.soil, 0.6 * (1 - smoothstep(Math.hypot((x - YARD.x) / 1.4, z - YARD.z) + (fbm(x * 0.7, z * 0.7) - 0.5) * 1.6, 2.2, 3.8)));
  c.lerp(PAL.soil, 0.7 * (1 - smoothstep(Math.hypot(x - STAND.x, z - STAND.z), 2, 3.6)));
  c.lerp(PAL.soil, 0.62 * (1 - smoothstep(Math.hypot((x - TRUCK_ROW.x) / 1.6, z - TRUCK_ROW.z + 1) + (fbm(x * 0.7, z * 0.7) - 0.5) * 1.8, 2.8, 4.4)));
  c.lerp(PAL.soil, 0.55 * (1 - smoothstep(Math.hypot(x - PLANT.x, z - PLANT.z + 1.5) + (fbm(x * 0.7, z * 0.7) - 0.5) * 1.8, 3.6, 5.4)));
  // Senda de la casa al muelle
  const t = MathUtils.clamp(((x - 9) * 9 + (z - 1.2) * -11.8) / (9 * 9 + 11.8 * 11.8), 0, 1);
  c.lerp(PAL.soil, 0.75 * (1 - smoothstep(Math.hypot(x - 9 - 9 * t, z - 1.2 + 11.8 * t) + fbm(x, z) * 0.4, 0.6, 1.2)));
  // Tierra removida: húmeda y oscura en el fondo, pisada en el borde
  const { site, shape } = nearestSite(x, z);
  if (site !== null && shape < 1.35) {
    const worked = site.id === "site_old" ? 1 : smoothstep(dugShare(site.id), 0, 0.1);
    c.lerp(PAL.soil, 0.75 * worked * (1 - smoothstep(shape + (fbm(x * 0.9, z * 0.9) - 0.5) * 0.22, 0.98, 1.12)));
    if (shape < 1) c.multiplyScalar(1 - 0.38 * worked * smoothstep(1 - shape, 0, 0.4));
  }
}

/** Vuelve a esculpir y pintar el suelo alrededor de un estanque. */
function reshape(mesh: Mesh, site: Site, tint: Float32Array): void {
  const g = mesh.geometry, p = g.getAttribute("position"), n = g.getAttribute("normal"), colors = g.getAttribute("color"), rx = site.rx * 1.7, rz = site.rz * 1.7;
  const a = new Vector3(), b = new Vector3(), d = new Vector3(), color = new Color();
  for (let i = 0; i < p.count; i += 3) {
    if (Math.abs(p.getX(i) - site.x) > rx || Math.abs(p.getZ(i) - site.z) > rz) continue;
    for (let k = i; k < i + 3; k++) p.setY(k, groundHeight(p.getX(k), p.getZ(k)));
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); d.fromBufferAttribute(p, i + 2);
    const middle = a.clone().add(b).add(d).divideScalar(3), normal = b.sub(a).cross(d.sub(a)).normalize();
    shadeNear(middle.x, middle.y, middle.z, normal.y, color);
    color.multiplyScalar(tint[i / 3] ?? 1);
    for (let k = i; k < i + 3; k++) { n.setXYZ(k, normal.x, normal.y, normal.z); colors.setXYZ(k, color.r, color.g, color.b); }
  }
  p.needsUpdate = n.needsUpdate = colors.needsUpdate = true;
}

export interface Terrain { readonly far: Mesh; reshape(site: Site): void }

export function createTerrain(scene: Object3D): Terrain {
  const seg = 150, step = NEAR_SIZE / seg;
  const near = new PlaneGeometry(NEAR_SIZE, NEAR_SIZE, seg, seg).rotateX(-Math.PI / 2);
  const p = near.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + CENTER.x + rand(-0.33, 0.33) * step, z = p.getZ(i) + CENTER.z + rand(-0.33, 0.33) * step;
    p.setXYZ(i, x, groundHeight(x, z), z);
  }
  const tint = Float32Array.from({ length: seg * seg * 2 }, () => rand(0.93, 1.07));
  let face = 0;
  const mesh = new Mesh(facet(near, (x, y, z, ny, c) => { shadeNear(x, y, z, ny, c); c.multiplyScalar(tint[face++] ?? 1); }), new MeshStandardMaterial({ vertexColors: true, roughness: 0.96 }));
  mesh.receiveShadow = true;
  scene.add(mesh);

  // Anillo lejano: triángulos grandes, hundido bajo el terreno jugable
  const farSize = 560, farSeg = 81;
  const ring = new PlaneGeometry(farSize, farSize, farSeg, farSeg).rotateX(-Math.PI / 2);
  const q = ring.getAttribute("position");
  for (let i = 0; i < q.count; i++) {
    const x = q.getX(i) + rand(-1.5, 1.5), z = q.getZ(i) + rand(-1.5, 1.5);
    const inside = Math.abs(x - CENTER.x) < NEAR_SIZE / 2 - 5.5 && Math.abs(z - CENTER.z) < NEAR_SIZE / 2 - 5.5;
    q.setXYZ(i, x, inside ? -9 : groundHeight(x, z) - (coveredByFine(x, z) ? 14 : 0.3), z);
  }
  const far = new Mesh(facet(ring, (_x, y, _z, ny, c) => {
    c.copy(PAL.pine).lerp(PAL.grassB, rand(0, 0.5)).lerp(PAL.rock, smoothstep(0.9 - ny, 0, 0.12) * smoothstep(y, 14, 34)).multiplyScalar(rand(0.92, 1.08));
  }), new MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  far.updateMatrixWorld();
  scene.add(far);
  return { far, reshape: (site) => { reshape(mesh, site, tint); } };
}
