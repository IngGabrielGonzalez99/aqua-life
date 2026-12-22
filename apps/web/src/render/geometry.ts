import type { BufferGeometry} from "three";
import { BoxGeometry, BufferAttribute, Color, CylinderGeometry, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { createRng } from "@aqua/sim";

/** Azar propio del decorado: el valle es idéntico en todas las partidas y no toca el azar de las reglas. */
const rng = createRng(11);
export const rand = (min = 0, max = 1): number => rng.range(min, max);
export type Vec3 = readonly [number, number, number];

/** Da color por cara, con una leve variación que rompe la repetición. */
export function paint(source: BufferGeometry, color: Color, vary = 0.08): BufferGeometry {
  const geometry = source.index ? source.toNonIndexed() : source;
  geometry.deleteAttribute("uv");
  geometry.computeVertexNormals();
  const count = geometry.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  const c = new Color();
  for (let i = 0; i < count; i += 3) {
    c.copy(color).multiplyScalar(1 + rand(-vary, vary));
    for (let k = 0; k < 3; k++) c.toArray(colors, (i + k) * 3);
  }
  return geometry.setAttribute("color", new BufferAttribute(colors, 3));
}

export function jitter(source: BufferGeometry, amount: number): BufferGeometry {
  const clean = source.clone();
  clean.deleteAttribute("uv");
  clean.deleteAttribute("normal");
  const geometry = mergeVertices(clean, 1e-3);
  const p = geometry.getAttribute("position");
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + rand(-amount, amount), p.getY(i) + rand(-amount, amount), p.getZ(i) + rand(-amount, amount));
  return geometry;
}

export function box(size: Vec3, at: Vec3, color: Color, rot: Vec3 = [0, 0, 0]): BufferGeometry {
  const g = jitter(new BoxGeometry(...size), Math.min(...size) * 0.05);
  return paint(g.rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]).translate(...at), color);
}

export function cylinder(top: number, bottom: number, height: number, sides: number, at: Vec3, color: Color, rot: Vec3 = [0, 0, 0]): BufferGeometry {
  return paint(new CylinderGeometry(top, bottom, height, sides).rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]).translate(...at), color);
}

/** Barra o tubo entre dos puntos. */
export function beam(a: Vector3, b: Vector3, ra: number, rb: number, color: Color, sides = 6): BufferGeometry {
  const v = new Vector3().subVectors(b, a);
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), v.clone().normalize());
  return paint(new CylinderGeometry(rb, ra, v.length(), sides).translate(0, v.length() / 2, 0).applyQuaternion(q).translate(a.x, a.y, a.z), color);
}

export function merge(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  if (merged === null) throw new Error("Piezas con atributos incompatibles");
  return merged;
}

export const matteMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });

export function solid(parts: BufferGeometry[], material: MeshStandardMaterial = matteMaterial): Mesh {
  const mesh = new Mesh(merge(parts), material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
