import { BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, HemisphereLight, MathUtils, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Vector3 } from "three";
import type { Object3D } from "three";
import type { Look } from "@aqua/content";
import { outfitOf } from "../character/casting.ts";
import { Character } from "../character/character.ts";
import { bucketModel, netModel } from "../crew/looks.ts";
import { beam, box, cylinder, solid } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";
import { settleContacts } from "../render/surface.ts";
import { paintBackdrop } from "./backdrop.ts";

const { damp } = MathUtils, FOV = 26;
/** Qué se mira en cada pestaña: altura, medio alto de lo que se ve y giro de la persona. */
export const VIEWS = { whole: [0.9, 1.12, 0.24], face: [1.655, 0.235, 0.3], hair: [1.665, 0.27, 0.62], hat: [1.7, 0.31, 0.42], torso: [1.24, 0.5, 0.28], legs: [0.56, 0.68, 0.34], feet: [0.2, 0.34, 0.55] } as const;
export type View = keyof typeof VIEWS;

/** Estudio de fotógrafo de pueblo: telón pintado, duela, tapete y luz de ventana. Aquí se elige cómo se ve el jugador. */
export class Studio {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 40);
  readonly #sitter: Character;
  readonly #sun = new DirectionalLight("#ffe7c4", 2.75);
  #view: View = "whole";
  /** Giro que añade quien arrastra; al cambiar de vista vuelve al de la toma. */
  #turn = 0; #zoom = 1;
  readonly #now = { y: 0.93, half: 1.06, yaw: 0.24 };
  readonly #eye = new Vector3();
  /** Parte del lienzo que ocupa el panel, y si va a un lado o abajo. */
  #cover = 0; #below = false;

  constructor(look: Look) {
    this.#sitter = new Character(outfitOf(look), { detail: "fine" });
    this.scene.background = new Color("#3a342a");
    this.scene.add(this.#sitter.root, furnish());
    const sun = this.#sun, rim = new DirectionalLight("#bcd6e6", 1.5);
    sun.position.set(-2.5, 2.75, 4.4); sun.target.position.set(0, 0.9, 0);
    sun.castShadow = true; sun.shadow.intensity = 0.62; sun.shadow.mapSize.setScalar(2048); sun.shadow.normalBias = 0.012; sun.shadow.bias = -0.0004;
    Object.assign(sun.shadow.camera, { left: -2.3, right: 2.3, top: 2.2, bottom: -1.7, near: 0.5, far: 9 });
    rim.position.set(2.6, 2.6, -1.1);
    // Reflector blanco del lado de la cámara: aclara la sombra del sombrero sin borrar el volumen
    const fill = new DirectionalLight("#e8e6da", 0.9);
    fill.position.set(1.4, 0.9, 5);
    this.scene.add(sun, sun.target, rim, fill, new HemisphereLight("#d9dfd8", "#7a6243", 1.05));
  }

  wear(look: Look): void { this.#sitter.dress(outfitOf(look)); }
  show(view: View): void { if (view !== this.#view) { this.#view = view; this.#turn = 0; this.#zoom = 1; } }
  turn(radians: number): void { this.#turn += radians; }
  zoom(steps: number): void { this.#zoom = MathUtils.clamp(this.#zoom * 1.12 ** steps, 0.55, 1.7); }
  /** De golpe, al abrir. */
  snap(): void { const [y, half, yaw] = VIEWS[this.#view]; Object.assign(this.#now, { y, half, yaw }); this.#turn = 0; this.#zoom = 1; }
  frame(cover: number, below: boolean): void { this.#cover = cover; this.#below = below; }

  update(dt: number, width: number, height: number): void {
    const [y, half, yaw] = VIEWS[this.#view], now = this.#now, { camera } = this, seen = now.yaw - yaw * (this.#view === "hair" ? 0.25 : 0.85), tan = Math.tan(MathUtils.degToRad(FOV / 2));
    now.y = damp(now.y, y, 7, dt); now.half = damp(now.half, half * this.#zoom, 7, dt); now.yaw = damp(now.yaw, yaw + this.#turn, 9, dt);
    this.#sitter.root.rotation.y = now.yaw;
    // La persona queda centrada en lo que el panel deja libre
    const open = 1 - this.#cover, aspect = width / height, free = this.#below ? open : 1, distance = Math.max(now.half / free, (now.half * 0.62) / (aspect * (this.#below ? 1 : open))) / tan;
    camera.aspect = aspect;
    camera.setViewOffset(width, height, this.#below ? 0 : (-this.#cover / 2) * width, this.#below ? (this.#cover / 2) * height : 0, width, height);
    camera.position.set(0, now.y + Math.min(0.12, distance * 0.02), distance);
    camera.lookAt(0, now.y, 0);
    this.#sitter.update(dt, { speed: 0, stance: "free", effort: 0, pulling: false, lineDirection: null, floorAt: () => 0, watch: this.#eye.set(Math.sin(seen) * 3, 0, Math.cos(seen) * 3) });
    settleContacts(camera.position);
  }
}

/** Duela, telón en su bastidor, tapete y lo que un pescador deja a un lado mientras le toman la foto. */
function furnish(): Object3D {
  const V = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z), wall = new Color("#8f8468"), parts = [box([12, 5, 0.1], [0, 2.4, -2.7], wall), box([12, 0.2, 0.14], [0, 0.1, -2.62], PAL.wood)];
  for (let i = 0; i < 40; i++) { const tone = PAL.wood.clone().multiplyScalar(0.62 + ((i * 7) % 5) * 0.055), split = -1 + ((i * 13) % 7) * 0.4; parts.push(box([5.98 + split, 0.05, 0.17], [(-6 + split) / 2 - 0.01, -0.03, -2.6 + i * 0.176], tone), box([5.98 - split, 0.05, 0.17], [(6 + split) / 2, -0.03, -2.6 + i * 0.176], tone.clone().multiplyScalar(0.93))); }
  // Bastidor del telón
  for (const s of [-1, 1]) { parts.push(beam(V(s * 1.78, 0, -1.5), V(s * 1.78, 3.16, -1.5), 0.035, 0.03, PAL.wood, 7)); for (const z of [-0.32, 0.3]) parts.push(beam(V(s * 1.78, 0.5, -1.5), V(s * 1.78, 0.01, -1.5 + z), 0.02, 0.02, PAL.wood, 5)); }
  parts.push(beam(V(-1.95, 3.12, -1.47), V(1.95, 3.12, -1.47), 0.045, 0.045, PAL.woodPale, 9));
  // Tapete redondo tejido
  for (const [r, y, color] of [[0.92, 0.006, "#7a3f34"], [0.84, 0.009, "#d3c39a"], [0.76, 0.012, "#3f6664"], [0.56, 0.015, "#d3c39a"], [0.51, 0.018, "#8f4a34"], [0.24, 0.021, "#c9a552"]] as const) parts.push(cylinder(r, r, 0.012, 40, [0, y, 0], new Color(color)));
  // Huacal con cubeta y red a un lado
  const crate = PAL.woodPale;
  for (const y of [0.06, 0.18, 0.3]) for (const z of [-0.2, 0.2]) parts.push(box([0.62, 0.085, 0.018], [1.18, y, -0.72 + z], crate));
  for (const y of [0.06, 0.18, 0.3]) for (const x of [-0.31, 0.31]) parts.push(box([0.018, 0.085, 0.4], [1.18 + x, y, -0.72], crate));
  for (const x of [-0.28, 0.28]) for (const z of [-0.18, 0.18]) parts.push(box([0.035, 0.36, 0.035], [1.18 + x, 0.18, -0.72 + z], PAL.wood));
  parts.push(box([0.62, 0.02, 0.42], [1.18, 0.355, -0.72], crate));
  // Banco con frasco y sedal
  parts.push(cylinder(0.17, 0.17, 0.035, 14, [-1.16, 0.5, -0.8], PAL.wood)); for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.4; parts.push(beam(V(-1.16 + Math.cos(a) * 0.09, 0.49, -0.8 + Math.sin(a) * 0.09), V(-1.16 + Math.cos(a) * 0.19, 0, -0.8 + Math.sin(a) * 0.19), 0.016, 0.02, PAL.wood, 6)); }
  parts.push(cylinder(0.05, 0.05, 0.11, 10, [-1.2, 0.575, -0.8], PAL.teal), cylinder(0.034, 0.034, 0.02, 10, [-1.2, 0.64, -0.8], PAL.wood), cylinder(0.055, 0.055, 0.05, 12, [-1.07, 0.545, -0.76], PAL.red));
  const set = solid(parts), pail = bucketModel(), net = netModel();
  pail.scale.setScalar(0.95); pail.position.set(1.2, 0.765, -0.72); pail.rotation.y = 0.5;
  net.position.set(1.55, 0.4, -0.92); net.rotation.set(-1.4, 0, -0.1);
  set.add(pail, net, cloth());
  return set;
}

/** Tela del telón: cuelga con ondas leves y se acuesta en el piso. */
function cloth(): Mesh {
  const columns = 26, rows = 22, position: number[] = [], uv: number[] = [], index: number[] = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) {
    const u = c / columns, t = r / rows, x = (u - 0.5) * 3.36, down = t * 3.75, bend = Math.max(0, down - 2.75), along = Math.min(1, bend / 0.72), angle = along * (Math.PI / 2), lying = Math.max(0, bend - 0.72);
    const y = 3.11 - Math.min(down, 2.75) - Math.sin(angle) * 0.35, z = -1.45 + (1 - Math.cos(angle)) * 0.35 + lying + Math.sin(u * 23) * 0.014 * (1 - along) + Math.sin(u * 9 + 1) * 0.02 * (1 - along);
    position.push(x, Math.max(0.012, y), z); uv.push(u, 1 - t);
    if (r < rows && c < columns) { const a = r * (columns + 1) + c, b = a + columns + 1; index.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const g = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(position), 3)).setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2)).setIndex(index);
  g.computeVertexNormals();
  const mesh = new Mesh(g, new MeshStandardMaterial({ map: paintBackdrop(), roughness: 0.96, side: DoubleSide }));
  mesh.receiveShadow = mesh.castShadow = true;
  return mesh;
}
