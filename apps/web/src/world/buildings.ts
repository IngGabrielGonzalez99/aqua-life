import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, IcosahedronGeometry, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import type { Object3D as Root } from "three";
import { beam, box, cylinder, jitter, paint, rand, solid } from "../render/geometry.ts";
import type { Vec3 } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";
import type { Colliders } from "./colliders.ts";
import type { Lamps } from "./lamps.ts";
import { groundHeight, HOUSE, lakeShape, nearestSite, pathCenterZ, STAND } from "./heightfield.ts";

export const DOCK = { x: 8.4, z: 1.2, yaw: 0.16, top: 0.8, length: 11 } as const;
const V = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

/** Coordenadas del mundo de un punto dado en el espacio local de una construcción. */
export function fromLocal(base: { x: number; z: number; yaw: number }, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(base.yaw), s = Math.sin(base.yaw);
  return { x: base.x + lx * c + lz * s, z: base.z - lx * s + lz * c };
}

export interface Buildings {
  readonly boat: Group;
  readonly doorPoint: { x: number; z: number };
  readonly counterPoint: { x: number; z: number };
  readonly merchantSpot: { x: number; y: number; z: number; yaw: number };
}

export function lantern(): Group {
  const group = new Group();
  group.add(solid([box([0.2, 0.03, 0.2], [0, 0.15, 0], PAL.trunk), box([0.2, 0.03, 0.2], [0, -0.13, 0], PAL.trunk), ...[-1, 1].flatMap((a) => [-1, 1].map((b) => box([0.018, 0.28, 0.018], [a * 0.085, 0, b * 0.085], PAL.trunk)))]));
  return group;
}

function dock(scene: Root, colliders: Colliders): void {
  const parts: BufferGeometry[] = [], L = DOCK.length;
  for (let i = 0; i < 31; i++) parts.push(box([0.33, 0.07, 1.9 + rand(-0.1, 0.1)], [0.25 - i * 0.37, rand(-0.012, 0.012), 0], PAL.wood.clone().lerp(PAL.woodPale, rand()), [0, rand(-0.02, 0.02), 0]));
  for (const z of [-0.72, 0.72]) {
    parts.push(box([L, 0.14, 0.12], [-L / 2 + 0.2, -0.11, z], PAL.trunk));
    for (let i = 0; i < 5; i++) {
      const tall = i === 4 || i === 2 ? 0.8 : 0;
      parts.push(cylinder(0.1, 0.12, 3.4 + tall, 7, [-0.4 - i * 2.55, -1.3 + tall / 2, z * 1.32], PAL.trunk));
      if (tall) parts.push(cylinder(0.125, 0.125, 0.07, 7, [-0.4 - i * 2.55, 0.52, z * 1.32], PAL.cream));
    }
  }
  // Escalón hacia la orilla
  parts.push(box([0.5, 0.08, 1.5], [0.85, -0.22, 0], PAL.wood), box([0.42, 0.28, 1.3], [0.85, -0.4, 0], PAL.rock));
  // Hielera, cubeta y cuerda
  parts.push(box([0.55, 0.34, 0.4], [-5.4, 0.21, -0.6], PAL.teal), box([0.6, 0.06, 0.44], [-5.4, 0.41, -0.6], PAL.cream), cylinder(0.18, 0.14, 0.32, 10, [-6.3, 0.2, -0.66], PAL.metal));
  for (let i = 0; i < 3; i++) parts.push(cylinder(0.19 - i * 0.02, 0.21 - i * 0.02, 0.05, 11, [-2.9, 0.06 + i * 0.05, 0.62], PAL.straw));
  const mesh = solid(parts);
  mesh.position.set(DOCK.x, DOCK.top - 0.035, DOCK.z);
  mesh.rotation.y = DOCK.yaw;
  scene.add(mesh);
  const mid = fromLocal(DOCK, -5.35, 0);
  colliders.addPlatform({ ...mid, yaw: DOCK.yaw, halfX: 5.8, halfZ: 0.98, top: DOCK.top });
  colliders.addPlatform({ ...fromLocal(DOCK, 0.85, 0), yaw: DOCK.yaw, halfX: 0.4, halfZ: 0.75, top: DOCK.top - 0.22 });
  colliders.addBlock({ ...fromLocal(DOCK, -5.4, -0.62), yaw: DOCK.yaw, halfX: 0.3, halfZ: 0.24 });
}

function rowboat(): Group {
  const rings = Array.from({ length: 11 }, (_, i): Vec3[] => {
    const t = i / 10, w = 0.72 * Math.sin(Math.PI * Math.min(0.97, 0.16 + t * 0.86)) ** 0.7, lift = 0.72 * (t - 0.42) ** 2, x = (t - 0.5) * 3.6;
    return [[x, 0.5 + lift, -w], [x * 0.98, 0.12 + lift * 0.6, -w * 0.74], [x * 0.93, -0.12 + lift * 0.6, 0], [x * 0.98, 0.12 + lift * 0.6, w * 0.74], [x, 0.5 + lift, w]];
  });
  const faces: number[] = [];
  const rim: BufferGeometry[] = [];
  rings.slice(0, -1).forEach((ring, i) => {
    const next = rings[i + 1];
    if (next === undefined) return;
    for (let j = 0; j < 4; j++) {
      const a = ring[j], b = next[j], c = ring[j + 1], d = next[j + 1];
      if (a && b && c && d) faces.push(...a, ...b, ...c, ...b, ...d, ...c);
    }
    for (const j of [0, 4]) { const a = ring[j], b = next[j]; if (a && b) rim.push(beam(V(...a), V(...b), 0.035, 0.035, PAL.woodPale, 5)); }
  });
  const shell = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(faces, 3));
  const hull = new Mesh(paint(shell, PAL.teal, 0.06), new MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: 2 }));
  hull.castShadow = hull.receiveShadow = true;
  const group = new Group();
  group.add(hull, solid([...rim, box([0.28, 0.05, 1.2], [-0.5, 0.33, 0], PAL.woodPale), box([0.28, 0.05, 1.25], [0.6, 0.33, 0], PAL.woodPale), beam(V(-1.1, 0.42, 0.35), V(1.3, 0.55, 0.12), 0.025, 0.025, PAL.wood), box([0.5, 0.03, 0.15], [1.45, 0.56, 0.1], PAL.wood)]));
  const at = fromLocal(DOCK, -4.2, -2.05);
  group.position.set(at.x, 0.06, at.z);
  group.rotation.y = DOCK.yaw + 0.12;
  return group;
}

export const glassMaterial = (): MeshStandardMaterial => new MeshStandardMaterial({ color: "#8fa3a5", emissive: "#ff9d3d", emissiveIntensity: 0, roughness: 0.25 });

/** Huella y alto máximo de los escalones del porche. */
const TREAD = 0.3, RISER = 0.22;

function house(scene: Root, colliders: Colliders, glow: MeshStandardMaterial): Vector3 {
  const p: BufferGeometry[] = [], w = 6.2, d = 4.6, h = 2.7, front = d / 2, y = groundHeight(HOUSE.x, HOUSE.z) - 0.05;
  // El terreno baja hacia el lago: cimiento, faldón y escalones llegan hasta el suelo que haya
  const drop = (lx: number, lz: number): number => { const at = fromLocal(HOUSE, lx, lz); return groundHeight(at.x, at.z) - y; }, sunk = Math.min(...[-3.2, 0, 3.2].flatMap((x) => [-front, 0, front + 2].map((z) => drop(x, z)))) - 0.2;
  p.push(box([w + 0.3, 0.3 - sunk, d + 0.3], [0, (0.3 + sunk) / 2, 0], PAL.rock));
  for (let i = 0; i < 12; i++) p.push(box([w, h / 12 - 0.014, d], [0, 0.3 + (i + 0.5) * (h / 12), 0], PAL.wall.clone().multiplyScalar(rand(0.9, 1.03))));
  for (const x of [-1, 1]) for (const z of [-1, 1]) p.push(box([0.2, h, 0.2], [(x * w) / 2, 0.3 + h / 2, z * front], PAL.wood));
  for (const side of [1, -1]) {
    for (let r = 0; r < 7; r++) for (let c = 0; c < 12; c++) {
      const t = (r + 0.5) / 7;
      p.push(box([0.6, 0.07, 0.58], [-3.3 + c * 0.6 + (r % 2) * 0.05, h + 0.42 + 1.75 * (1 - t), side * t * 2.95], PAL.roof.clone().multiplyScalar(rand(0.8, 1.2)), [side * 0.54, 0, 0]));
    }
  }
  p.push(box([w + 1, 0.12, 0.3], [0, h + 2.2, 0], PAL.roof));
  for (const x of [-w / 2, w / 2]) p.push(paint(new BufferGeometry().setAttribute("position", new Float32BufferAttribute([x, h + 0.3, -front, x, h + 0.3, front, x, h + 1.9, 0, x, h + 0.3, front, x, h + 0.3, -front, x, h + 1.9, 0], 3)), PAL.woodPale));
  // Porche
  for (let i = 0; i < 13; i++) p.push(box([w / 13 - 0.015, 0.12, 1.95], [-w / 2 + (i + 0.5) * (w / 13), 0.31, front + 1], PAL.woodPale.clone().multiplyScalar(rand(0.85, 1.08))));
  const deck = 0.37, edge = front + 2, stairs = { x: -0.2, half: 1.2 }, landing = Math.min(...[-1, 0, 1].map((s) => drop(stairs.x + s * stairs.half, edge + 0.9))), rises = Math.max(2, Math.ceil((deck - landing) / RISER)), rise = (deck - landing) / rises;
  for (let i = 1; i < rises; i++) {
    const top = deck - i * rise, z = edge + (i - 0.5) * TREAD;
    p.push(box([stairs.half * 2 - 0.08, top - 0.05 - sunk, TREAD], [stairs.x, (top - 0.05 + sunk) / 2, z], PAL.trunk), box([stairs.half * 2, 0.06, TREAD + 0.05], [stairs.x, top - 0.03, z + 0.02], PAL.woodPale.clone().multiplyScalar(rand(0.88, 1.05))));
    colliders.addPlatform({ ...fromLocal(HOUSE, stairs.x, z), yaw: HOUSE.yaw, halfX: stairs.half, halfZ: TREAD / 2 + 0.005, top: y + top });
  }
  // Faldón de tablas bajo el porche y barandal en los costados
  const skirt = (x: number, z: number, along: "x" | "z"): void => { p.push(box(along === "x" ? [0.27, 0.25 - sunk, 0.05] : [0.05, 0.25 - sunk, 0.27], [x, (0.25 + sunk) / 2, z], PAL.wood.clone().multiplyScalar(rand(0.72, 0.9)))); };
  for (let i = 0; i < 22; i++) skirt(-w / 2 + 0.14 + i * ((w - 0.28) / 21), edge - 0.08, "x");
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) skirt(s * (w / 2 - 0.05), front + 0.2 + i * 0.27, "z");
    for (const [height, size] of [[1.12, 0.07], [0.72, 0.06]] as const) p.push(box([size, size, 1.72], [s * 2.9, height, front + 0.94], PAL.wood));
    colliders.addBlock({ ...fromLocal(HOUSE, s * 2.95, front + 1), yaw: HOUSE.yaw, halfX: 0.12, halfZ: 0.95 });
  }
  for (const x of [-2.9, -1.4, 1, 2.9]) p.push(box([0.14, 2.3, 0.14], [x, 1.45, front + 1.8], PAL.wood));
  for (const [a, b] of [[-2.9, -1.4], [1, 2.9]] as const) p.push(box([b - a, 0.07, 0.08], [(a + b) / 2, 1.12, front + 1.8], PAL.wood), box([b - a, 0.06, 0.06], [(a + b) / 2, 0.72, front + 1.8], PAL.wood));
  for (let i = 0; i < 11; i++) p.push(box([(w + 0.5) / 11 - 0.01, 0.06, 2.35], [-(w + 0.5) / 2 + (i + 0.5) * ((w + 0.5) / 11), 2.86, front + 1.05], PAL.metal.clone().multiplyScalar(rand(0.82, 1.08)), [0.14, 0, 0]));
  // Puerta, marcos, chimenea, banca, leña y maceta
  p.push(box([1.15, 2.15, 0.06], [-0.4, 1.4, front + 0.02], PAL.wood), box([0.95, 2, 0.08], [-0.4, 1.35, front + 0.04], PAL.teal), box([0.06, 0.06, 0.08], [-0.05, 1.3, front + 0.1], PAL.straw));
  p.push(box([0.6, 1.7, 0.6], [1.7, h + 1.5, -0.7], PAL.rock), box([0.75, 0.14, 0.75], [1.7, h + 2.4, -0.7], PAL.rockDark));
  for (const x of [-2.1, 1.6]) p.push(box([1.15, 1.05, 0.07], [x, 1.75, front + 0.03], PAL.wood), box([1.3, 0.07, 0.2], [x, 1.2, front + 0.1], PAL.woodPale));
  p.push(box([0.07, 1.05, 1.2], [-w / 2 - 0.03, 1.75, 0.2], PAL.wood));
  p.push(box([1.4, 0.07, 0.4], [1.9, 0.8, front + 0.4], PAL.woodPale), box([0.08, 0.42, 0.36], [1.35, 0.58, front + 0.4], PAL.wood), box([0.08, 0.42, 0.36], [2.45, 0.58, front + 0.4], PAL.wood));
  for (let i = 0; i < 9; i++) p.push(cylinder(0.09, 0.09, 0.7, 7, [w / 2 + 0.42, 0.42 + Math.floor(i / 3) * 0.17, -0.9 + (i % 3) * 0.19 + Math.floor(i / 3) * 0.06], PAL.trunk.clone().lerp(PAL.woodPale, rand(0, 0.5)), [0, 0, Math.PI / 2]));
  p.push(cylinder(0.2, 0.14, 0.3, 9, [-2.6, 0.52, front + 1.4], PAL.roof), paint(jitter(new IcosahedronGeometry(0.26, 1), 0.05).translate(-2.6, 0.85, front + 1.4), PAL.leafA, 0.15));
  const mesh = solid(p);
  mesh.position.set(HOUSE.x, y, HOUSE.z);
  mesh.rotation.y = HOUSE.yaw;
  const pane = (sx: number, sy: number, sz: number, x: number, yy: number, z: number): void => {
    const glass = new Mesh(new BoxGeometry(sx, sy, sz), glow);
    glass.position.set(x, yy, z);
    mesh.add(glass, solid([box([sx > sz ? 0.05 : 0.07, sy, sx > sz ? 0.07 : 0.05], [x, yy, z], PAL.trunk), box([sx > sz ? sx : 0.07, 0.05, sx > sz ? 0.07 : sz], [x, yy, z], PAL.trunk)]));
  };
  for (const x of [-2.1, 1.6]) pane(0.92, 0.82, 0.05, x, 1.75, front + 0.06);
  pane(0.05, 0.82, 0.96, -w / 2 - 0.06, 1.75, 0.2);
  const lamp = V(0.3, 2.3, front + 1.2);
  const lampMesh = lantern();
  lampMesh.position.copy(lamp);
  const bulb = new Mesh(new BoxGeometry(0.1, 0.16, 0.1), glow);
  bulb.position.copy(lamp);
  mesh.add(lampMesh, bulb);
  scene.add(mesh);
  colliders.addBlock({ ...HOUSE, halfX: w / 2 + 0.12, halfZ: d / 2 + 0.05, viewHeight: 6.6 });
  colliders.addPlatform({ ...fromLocal(HOUSE, 0, front + 1), yaw: HOUSE.yaw, halfX: w / 2, halfZ: 1, top: y + deck });
  for (const [a, b] of [[-2.9, -1.4], [1, 2.9]] as const) colliders.addBlock({ ...fromLocal(HOUSE, (a + b) / 2, front + 1.8), yaw: HOUSE.yaw, halfX: (b - a) / 2 - 0.08, halfZ: 0.06 });
  colliders.addBlock({ ...fromLocal(HOUSE, 1.9, front + 0.4), yaw: HOUSE.yaw, halfX: 0.7, halfZ: 0.2 });
  mesh.updateMatrixWorld();
  return mesh.localToWorld(lamp);
}

/** Puesto de doña Meche: mostrador de tablas, toldo a rayas, hielo, báscula y pizarra. */
function stand(scene: Root, colliders: Colliders, glow: MeshStandardMaterial): Vector3 {
  const p: BufferGeometry[] = [];
  for (const [x, z, h] of [[-1.7, 0.75, 2.35], [1.7, 0.75, 2.35], [-1.7, -1.15, 2.75], [1.7, -1.15, 2.75]] as const) p.push(box([0.12, h, 0.12], [x, h / 2, z], PAL.wood));
  for (let i = 0; i < 9; i++) {
    const c = i % 2 ? PAL.cream : PAL.canvasCloth, x = -1.84 + (i + 0.5) * 0.409;
    p.push(box([0.409, 0.04, 2.55], [x, 2.6, -0.1], c, [0.19, 0, 0]), box([0.405, 0.26, 0.03], [x, 2.24 - (i % 2) * 0.02, 1.17], c));
  }
  for (let i = 0; i < 8; i++) p.push(box([0.45, 0.82, 0.05], [-1.61 + i * 0.46, 0.45, 0.72], PAL.wood.clone().lerp(PAL.woodPale, rand())));
  p.push(box([3.8, 0.08, 0.95], [0, 0.92, 0.4], PAL.woodPale));
  // Cajas de hielo con pescado
  for (const x of [-1.2, -0.35]) {
    p.push(box([0.72, 0.16, 0.6], [x, 1.02, 0.42], PAL.woodPale));
    for (let i = 0; i < 26; i++) p.push(paint(jitter(new IcosahedronGeometry(0.055, 0), 0.012).translate(x + rand(-0.3, 0.3), 1.11, 0.42 + rand(-0.24, 0.24)), PAL.cream.clone().lerp(PAL.metal, rand(0, 0.35)), 0.05));
    for (let i = 0; i < 4; i++) p.push(paint(new IcosahedronGeometry(0.1, 1).scale(0.36, 0.42, 1.75).translate(x - 0.22 + i * 0.15, 1.16, 0.42), PAL.metal.clone().lerp(PAL.teal, rand(0, 0.7)), 0.12));
  }
  // Báscula
  p.push(box([0.34, 0.12, 0.3], [0.55, 1.02, 0.4], PAL.teal), cylinder(0.2, 0.16, 0.05, 12, [0.55, 1.2, 0.4], PAL.metal), box([0.05, 0.12, 0.05], [0.55, 1.12, 0.4], PAL.metal), cylinder(0.13, 0.13, 0.05, 14, [0.55, 1.03, 0.57], PAL.cream, [Math.PI / 2, 0, 0]));
  // Botes de carnada, cañas en exhibición, cajas y pizarra
  for (const [i, c] of [PAL.straw, PAL.roof, PAL.metal].entries()) p.push(cylinder(0.08, 0.08, 0.17, 9, [1.05 + i * 0.22, 1.05, 0.35], c), cylinder(0.085, 0.085, 0.025, 9, [1.05 + i * 0.22, 1.14, 0.35], PAL.trunk));
  for (const [i, c] of [PAL.straw, PAL.teal, PAL.rockDark].entries()) p.push(beam(V(1.05 + i * 0.22, 0.1, -1), V(1.0 + i * 0.26, 2.35, -1.05), 0.022, 0.008, c, 5));
  p.push(box([0.7, 0.45, 0.5], [-1.25, 0.23, -0.8], PAL.wood), box([0.6, 0.4, 0.5], [-1.2, 0.66, -0.8], PAL.woodPale), box([0.8, 0.5, 0.55], [2.35, 0.25, -0.2], PAL.wood), box([0.62, 0.4, 0.5], [2.4, 0.7, -0.2], PAL.woodPale));
  p.push(box([0.75, 1.0, 0.05], [-2.35, 0.55, 0.95], PAL.rockDark, [-0.16, 0, 0]), box([0.83, 0.06, 0.07], [-2.35, 1.06, 0.87], PAL.woodPale, [-0.16, 0, 0]));
  for (let i = 0; i < 4; i++) p.push(box([0.3 + rand(0, 0.24), 0.03, 0.012], [-2.35 + rand(-0.08, 0.02), 0.85 - i * 0.15, 0.965 - (0.85 - i * 0.15 - 0.55) * 0.16], PAL.cream, [-0.16, 0, 0]));
  const mesh = solid(p), y = groundHeight(STAND.x, STAND.z) - 0.04;
  mesh.position.set(STAND.x, y, STAND.z);
  mesh.rotation.y = STAND.yaw;
  const lamp = V(0, 2.05, 0.5);
  const cage = lantern(), bulb = new Mesh(new BoxGeometry(0.1, 0.16, 0.1), glow);
  cage.position.copy(lamp);
  bulb.position.copy(lamp);
  mesh.add(cage, bulb);
  scene.add(mesh);
  colliders.addBlock({ ...fromLocal(STAND, 0, 0.45), yaw: STAND.yaw, halfX: 1.9, halfZ: 0.45 });
  colliders.addBlock({ ...fromLocal(STAND, 2.38, -0.2), yaw: STAND.yaw, halfX: 0.42, halfZ: 0.3 });
  colliders.addBlock({ ...fromLocal(STAND, -1.25, -0.8), yaw: STAND.yaw, halfX: 0.38, halfZ: 0.28 });
  colliders.addCircle(fromLocal(STAND, -2.35, 0.9).x, fromLocal(STAND, -2.35, 0.9).z, 0.35);
  mesh.updateMatrixWorld();
  return mesh.localToWorld(lamp);
}

function fence(scene: Root, colliders: Colliders): void {
  const parts: BufferGeometry[] = [];
  let prev: Vector3 | null = null;
  for (let i = 0; i < 16; i++) {
    const x = 11 + i * 2.1;
    // Paso abierto hacia la casa y el puesto
    if ((i >= 3 && i <= 6) || i === 9) { prev = null; continue; }
    const z = pathCenterZ(x) - 2.3, y = groundHeight(x, z);
    if (nearestSite(x, z).shape < 1.45) { prev = null; continue; }
    if (lakeShape(x, z) < 1.12) continue;
    parts.push(box([0.13, 1.25, 0.13], [x, y + 0.5, z], PAL.wood));
    const at = V(x, y, z);
    if (prev !== null) {
      for (const k of [0.45, 0.88]) {
        const a = prev.clone().setY(prev.y + k), b = at.clone().setY(y + k), v = b.clone().sub(a);
        parts.push(paint(new BoxGeometry(v.length(), 0.09, 0.05).applyQuaternion(new Quaternion().setFromUnitVectors(V(1, 0, 0), v.clone().normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), PAL.woodPale));
      }
      colliders.addBlock({ x: (prev.x + x) / 2, z: (prev.z + z) / 2, yaw: Math.atan2(prev.z - z, x - prev.x), halfX: Math.hypot(x - prev.x, z - prev.z) / 2, halfZ: 0.06 });
    }
    prev = at;
  }
  scene.add(solid(parts));
}

export function createBuildings(scene: Root, colliders: Colliders, lamps: Lamps, glow: MeshStandardMaterial): Buildings {
  dock(scene, colliders);
  const boat = rowboat();
  scene.add(boat);
  for (const at of [house(scene, colliders, glow), stand(scene, colliders, glow)]) lamps.add(at);
  // Farol del muelle
  const at = fromLocal(DOCK, -10.6, -0.95), dockLamp = V(at.x, DOCK.top + 1.22, at.z);
  const cage = lantern(), bulb = new Mesh(new BoxGeometry(0.1, 0.16, 0.1), glow);
  cage.position.copy(dockLamp);
  bulb.position.copy(dockLamp);
  scene.add(cage, bulb);
  lamps.add(dockLamp);
  fence(scene, colliders);
  const behind = fromLocal(STAND, 0, -0.45);
  return {
    boat,
    doorPoint: fromLocal(HOUSE, -0.4, 2.9),
    counterPoint: fromLocal(STAND, 0, 1.5),
    merchantSpot: { ...behind, y: groundHeight(behind.x, behind.z), yaw: STAND.yaw },
  };
}
