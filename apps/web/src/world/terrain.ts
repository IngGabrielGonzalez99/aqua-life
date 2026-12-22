import { BufferAttribute, Color, Mesh, MeshStandardMaterial, PlaneGeometry } from "three";
import type { BufferGeometry, Scene } from "three";
import { rand } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";
import { fbm, groundHeight, lakeShape, OLD_POND, pathDistance, pondShape, STAND } from "./heightfield.ts";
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
  if (lakeShape(x, z) > 1.12) c.lerp(PAL.soil, (1 - smoothstep(pathDistance(x, z), 0.75, 1.5)) * smoothstep(x, 1, 5) * 0.85);
  c.lerp(PAL.soil, 0.7 * (1 - smoothstep(Math.hypot(x - STAND.x, z - STAND.z), 2, 3.6)));
  // Senda de la casa al muelle
  const t = MathUtils.clamp(((x - 9) * 9 + (z - 1.2) * -11.8) / (9 * 9 + 11.8 * 11.8), 0, 1);
  c.lerp(PAL.soil, 0.75 * (1 - smoothstep(Math.hypot(x - 9 - 9 * t, z - 1.2 + 11.8 * t) + fbm(x, z) * 0.4, 0.6, 1.2)));
  const pond = pondShape(x, z);
  if (pond < 1.25) c.lerp(PAL.soil, 0.7 * (1 - smoothstep(pond, 1.05, 1.25)));
  c.multiplyScalar(rand(0.93, 1.07));
}

export function createTerrain(scene: Scene): { readonly far: Mesh } {
  const seg = 170, step = NEAR_SIZE / seg;
  const near = new PlaneGeometry(NEAR_SIZE, NEAR_SIZE, seg, seg).rotateX(-Math.PI / 2);
  const p = near.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + CENTER.x + rand(-0.33, 0.33) * step, z = p.getZ(i) + CENTER.z + rand(-0.33, 0.33) * step;
    p.setXYZ(i, x, groundHeight(x, z), z);
  }
  const mesh = new Mesh(facet(near, shadeNear), new MeshStandardMaterial({ vertexColors: true, roughness: 0.96 }));
  mesh.receiveShadow = true;
  scene.add(mesh);

  // Anillo lejano: triángulos grandes, hundido bajo el terreno jugable
  const farSize = 560, farSeg = 112;
  const ring = new PlaneGeometry(farSize, farSize, farSeg, farSeg).rotateX(-Math.PI / 2);
  const q = ring.getAttribute("position");
  for (let i = 0; i < q.count; i++) {
    const x = q.getX(i) + rand(-1.5, 1.5), z = q.getZ(i) + rand(-1.5, 1.5);
    const inside = Math.abs(x - CENTER.x) < NEAR_SIZE / 2 - 5.5 && Math.abs(z - CENTER.z) < NEAR_SIZE / 2 - 5.5;
    q.setXYZ(i, x, inside ? -9 : groundHeight(x, z) - 0.3, z);
  }
  const far = new Mesh(facet(ring, (_x, y, _z, ny, c) => {
    c.copy(PAL.pine).lerp(PAL.grassB, rand(0, 0.5)).lerp(PAL.rock, smoothstep(0.9 - ny, 0, 0.12) * smoothstep(y, 14, 34)).multiplyScalar(rand(0.92, 1.08));
  }), new MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  far.updateMatrixWorld();
  scene.add(far);
  return { far };
}

export const isPondWater = (x: number, z: number): boolean => pondShape(x, z) < 0.9 && groundHeight(x, z) < OLD_POND_LEVEL;
export const OLD_POND_LEVEL = 0.85;
export { OLD_POND };
