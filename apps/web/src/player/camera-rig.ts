import { MathUtils, Vector3 } from "three";
import type { PerspectiveCamera } from "three";
import type { Colliders } from "../world/colliders.ts";
import { angleDelta } from "./player.ts";

const { clamp, damp } = MathUtils;
const RADIANS_PER_PIXEL = 0.0024;

export interface Framing {
  readonly target: Vector3;
  /** Punto que comparte el encuadre, como la boya. */
  readonly interest: Vector3 | null;
  readonly distance: number;
  readonly height: number;
  readonly fov: number;
  readonly shoulder: number;
  /** Giro que la escena impone, como al mostrar un pez. */
  readonly forced: { readonly yaw: number; readonly pitch: number } | null;
  /** Al manejar, la cámara vuelve sola detrás del vehículo si no se mueve el ratón. */
  readonly follow?: { readonly yaw: number; readonly pitch: number; readonly rate: number };
}

/** Cámara en tercera persona que orbita al jugador y evita terreno y construcciones. */
export class CameraRig {
  yaw = 0;
  pitch = 0.2;
  sensitivity = 1;
  zoom = 1;
  readonly #focus = new Vector3();
  #distance = 4.2;
  #fov = 50;
  #shoulder = 0.35;
  readonly #camera: PerspectiveCamera;
  readonly #colliders: Colliders;

  constructor(camera: PerspectiveCamera, colliders: Colliders) { this.#camera = camera; this.#colliders = colliders; }

  /** Segundos desde que el jugador movió la vista. */
  #idle = 9;

  look(x: number, y: number, wheel: number): void {
    if (Math.abs(x) + Math.abs(y) > 1.5) this.#idle = 0;
    this.yaw -= x * RADIANS_PER_PIXEL * this.sensitivity;
    this.pitch = clamp(this.pitch + y * RADIANS_PER_PIXEL * this.sensitivity, -0.35, 1.15);
    this.zoom = clamp(this.zoom + wheel * 0.09, 0.6, 1.5);
  }

  /** Coloca la cámara sin transición. */
  snap(target: Vector3, height: number, distance = 4.2): void { this.#focus.copy(target).setY(target.y + height); this.#distance = distance; }

  update(dt: number, f: Framing): void {
    if (f.forced) { this.yaw += angleDelta(this.yaw, f.forced.yaw) * (1 - Math.exp(-4 * dt)); this.pitch = damp(this.pitch, f.forced.pitch, 4, dt); }
    this.#idle += dt;
    if (f.follow && this.#idle > 1.1) { const k = 1 - Math.exp(-f.follow.rate * Math.min(1, (this.#idle - 1.1) * 1.4) * dt); this.yaw += angleDelta(this.yaw, f.follow.yaw) * k; this.pitch += (f.follow.pitch - this.pitch) * k; }
    const quick = f.follow ? 22 : 12;
    const goal = new Vector3(f.target.x, f.target.y + f.height, f.target.z);
    if (f.interest) { const pull = new Vector3().subVectors(f.interest, f.target).setY(0); goal.addScaledVector(pull, Math.min(0.24, 2.6 / Math.max(1, pull.length()))); }
    // En vertical va más lento para absorber los escalones
    this.#focus.set(damp(this.#focus.x, goal.x, quick, dt), damp(this.#focus.y, goal.y, f.follow ? 12 : 7, dt), damp(this.#focus.z, goal.z, quick, dt));
    this.#fov = damp(this.#fov, f.fov, 5, dt);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    // Junto a una pared o un camión, la cámara se asoma por el hombro libre
    const open = (side: number): boolean => [0.3, 1.6, 2.8].every((d) => !this.#colliders.blocksView(this.#focus.x - cy * side * 1.3 - sy * d, this.#focus.y + 0.2, this.#focus.z + sy * side * 1.3 - cy * d));
    this.#shoulder = damp(this.#shoulder, f.forced || f.shoulder === 0 || open(f.shoulder) || !open(-f.shoulder) ? f.shoulder : -f.shoulder, 5, dt);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const pivot = this.#focus.clone().add(new Vector3(-cy * this.#shoulder, 0, sy * this.#shoulder)), back = new Vector3(-sy * cp, sp, -cy * cp);
    const wanted = f.distance * (f.forced ? 1 : this.zoom);
    let free = wanted;
    for (let d = 0.4; d <= wanted; d += 0.2) if (this.#colliders.blocksView(pivot.x + back.x * d, pivot.y + back.y * d, pivot.z + back.z * d)) { free = Math.max(0.7, d - 0.25); break; }
    this.#distance = damp(this.#distance, free, free < this.#distance ? 22 : 4, dt);
    this.#camera.position.copy(pivot).addScaledVector(back, this.#distance);
    const { position } = this.#camera, floor = this.#colliders.floorAt(position.x, position.z);
    position.y = Math.max(position.y, Math.max(floor, 0) + 0.28);
    this.#camera.lookAt(pivot);
    if (Math.abs(this.#camera.fov - this.#fov) > 0.01) { this.#camera.fov = this.#fov; this.#camera.updateProjectionMatrix(); }
  }
}
