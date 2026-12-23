import { BufferAttribute, BufferGeometry, DoubleSide, Group, Line, LineBasicMaterial, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, RingGeometry, SphereGeometry, Vector3 } from "three";
import type { Scene } from "three";
import type { FishingState } from "@aqua/sim";
import type { Character, Stance } from "../character/character.ts";
import { cylinder, paint, solid } from "../render/geometry.ts";
import type { Droplets } from "../render/droplets.ts";
import { PAL } from "../render/palette.ts";
import type { Colliders } from "../world/colliders.ts";
import { groundHeight } from "../world/heightfield.ts";
import { createFish, fishGeometry, fishLength, fishMaterial } from "./fish-model.ts";

const { damp, lerp, clamp } = MathUtils;
const silhouetteMaterial = new MeshStandardMaterial({ color: "#26332f", roughness: 0.35 });
const SEGMENTS = 22, MIN_CAST = 2.6;
const SWING_BACK = 0.12, SWING = 0.2;
/** Momento de mostrar al jugador que la pesca cambió de etapa sin que él hiciera nada. */
export type ViewEvent = "cast" | "splashdown" | "dry" | "runSplash" | "releaseSplash";

type Local =
  | { readonly phase: "free" }
  | { readonly phase: "aim"; seconds: number }
  | { readonly phase: "swing"; seconds: number; readonly power: number }
  | { readonly phase: "flight"; seconds: number; readonly total: number; readonly from: Vector3; readonly to: Vector3; readonly wet: boolean; readonly distance: number }
  | { readonly phase: "line" }
  | { readonly phase: "landed"; /** En brazos: no cabe en una mano. */ readonly heavy: boolean };

/** Agua donde se pesca: el lago del valle o la laguna de la sierra. */
export interface FishingWater { readonly level: number; ripple(x: number, z: number, strength: number): void }

/** Traduce el estado de pesca del simulador a caña, línea, boya y pez, y calcula dónde cae cada lance. */
export class FishingView {
  onEvent: (event: ViewEvent) => void = () => undefined;
  /** La boya tocó el agua: el juego debe avisar a las reglas. Devuelve si aceptaron el lance. */
  onSplashdown: (distanceM: number, depthM: number) => boolean = () => false;
  readonly bobber: Group = new Group();
  readonly #line: Line<BufferGeometry, LineBasicMaterial>;
  readonly #points = new BufferAttribute(new Float32Array((SEGMENTS + 1) * 3), 3);
  readonly #marker: Mesh<RingGeometry, MeshBasicMaterial>;
  readonly #character: Character;
  readonly #waters: (x: number, z: number) => FishingWater;
  readonly #drops: Droplets;
  readonly #colliders: Colliders;
  readonly #scene: Scene;
  #local: Local = { phase: "free" };
  #fish: Mesh | null = null;
  #freed: { mesh: Mesh; velocity: Vector3 } | null = null;
  #dip = 0;
  #sway = 0;
  #swayGoal = 0;
  #swayTimer = 0;
  #splashTimer = 0;
  #aimYaw = 0;
  readonly #origin = new Vector3();
  readonly #tip = new Vector3();
  readonly #direction = new Vector3();
  #tension = 0;
  #time = 0;

  constructor(scene: Scene, character: Character, waters: (x: number, z: number) => FishingWater, drops: Droplets, colliders: Colliders) {
    this.#scene = scene; this.#character = character; this.#waters = waters; this.#drops = drops; this.#colliders = colliders;
    this.bobber.add(solid([
      paint(new SphereGeometry(0.055, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), PAL.red, 0.05), paint(new SphereGeometry(0.055, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), PAL.cream, 0.05),
      cylinder(0.008, 0.008, 0.12, 6, [0, 0.09, 0], PAL.red), cylinder(0.007, 0.007, 0.06, 6, [0, -0.07, 0], PAL.trunk),
    ]));
    this.bobber.scale.setScalar(1.35);
    this.#line = new Line(new BufferGeometry().setAttribute("position", this.#points), new LineBasicMaterial({ color: "#e9e6d8", transparent: true, opacity: 0.75 }));
    this.#line.frustumCulled = false;
    this.#marker = new Mesh(new RingGeometry(0.3, 0.36, 28).rotateX(-Math.PI / 2), new MeshBasicMaterial({ transparent: true, opacity: 0.85, side: DoubleSide, depthWrite: false }));
    this.#marker.renderOrder = 2;
    this.#marker.visible = false;
    scene.add(this.bobber, this.#line, this.#marker);
    this.bobber.visible = this.#line.visible = false;
  }

  get busy(): boolean { return this.#local.phase !== "free"; }
  get aiming(): boolean { return this.#local.phase === "aim"; }
  /** De 0 a 1 y de vuelta: soltar en el momento justo decide la distancia. */
  get charge(): number { return this.#local.phase === "aim" ? 0.5 - 0.5 * Math.cos(Math.min(this.#local.seconds, 60) * 2.1) : 0; }
  get casting(): boolean { return this.#local.phase === "swing" || this.#local.phase === "flight"; }
  /** La boya, mientras flota en espera de que piquen. */
  get floating(): Vector3 | null { return this.#local.phase === "line" && this.#fish === null ? this.bobber.position : null; }
  /** Largo del pez que se muestra, en metros. */
  get catchLength(): number { return this.#local.phase === "landed" && this.#fish ? this.#fish.scale.x : 0; }
  get aimYaw(): number { return this.#aimYaw; }

  startAim(): void { if (this.#local.phase === "free") this.#local = { phase: "aim", seconds: 0 }; }
  release(): void { if (this.#local.phase === "aim") { this.#local = { phase: "swing", seconds: 0, power: this.charge }; } }
  nibble(): void { this.#dip = 0.6; this.#ripple(0.35); }
  bite(): void { this.#dip = 1; this.#ripple(1); this.#drops.splash(this.bobber.position.x, this.bobber.position.z, 0.15, this.#water.level); }

  /** Recoge todo sin resultado. */
  reset(): void {
    this.#local = { phase: "free" };
    this.#fish?.removeFromParent();
    this.#fish = null;
    this.bobber.visible = this.#line.visible = this.#marker.visible = false;
  }

  /** El pez queda en la mano o, si es enorme, atravesado en los brazos. */
  land(speciesId: string, weightKg: number, heavy = false): void {
    this.reset();
    this.#local = { phase: "landed", heavy };
    const fish = createFish(speciesId, weightKg), length = fishLength(speciesId, weightKg);
    fish.rotation.set(0, 0, heavy ? 0 : Math.PI / 2);
    fish.position.set(0, heavy ? 0.12 : -length * 0.47, heavy ? 0.13 : 0.03);
    this.#fish = fish;
    if (heavy) this.#character.setCarry(fish); else this.#character.catchAnchor.add(fish);
    this.#ripple(1.2);
  }

  /** Guardar lo hace desaparecer en la mochila; soltar lo devuelve al agua. */
  resolve(keep: boolean): void {
    const fish = this.#fish;
    if (fish && !keep) {
      this.#freed?.mesh.removeFromParent();
      this.#scene.attach(fish);
      const yaw = this.#character.root.rotation.y;
      this.#freed = { mesh: fish, velocity: new Vector3(Math.sin(yaw) * 2.6, 2.1, Math.cos(yaw) * 2.6) };
      this.#fish = null;
    }
    this.reset();
  }

  get #water(): FishingWater { const { x, z } = this.#character.root.position; return this.#waters(x, z); }
  #ripple(strength: number): void { this.#water.ripple(this.bobber.position.x, this.bobber.position.z, strength); }

  /** Punto donde caería un lance de esta fuerza y si hay agua suficiente. */
  #landing(power: number, castM: number, yaw: number): { at: Vector3; distance: number; wet: boolean } {
    const { level } = this.#water, distance = lerp(MIN_CAST, castM, power), { x, z } = this.#character.root.position;
    const at = new Vector3(x + Math.sin(yaw) * distance, level, z + Math.cos(yaw) * distance), ground = groundHeight(at.x, at.z);
    const wet = ground < level - 0.22 && this.#colliders.platformAt(at.x, at.z) === undefined;
    if (!wet) at.y = Math.max(level, this.#colliders.floorAt(at.x, at.z)) + 0.05;
    return { at, distance, wet };
  }

  update(dt: number, state: FishingState, castM: number, cameraYaw: number, pulling: boolean): void {
    this.#time += dt;
    this.#character.rod?.tip(this.#tip);
    this.#origin.copy(this.#character.root.position);
    const local = this.#local;
    this.#marker.visible = local.phase === "aim";
    if (local.phase === "aim") {
      local.seconds += dt;
      this.#aimYaw = cameraYaw;
      const spot = this.#landing(this.charge, castM, cameraYaw);
      this.#marker.position.copy(spot.at).setY(spot.at.y + 0.04);
      this.#marker.material.color.set(spot.wet ? "#f4e7c1" : "#d8593c");
      this.#marker.scale.setScalar(1 + 0.06 * Math.sin(this.#time * 6));
      this.#hang(dt);
    } else if (local.phase === "swing") {
      local.seconds += dt;
      this.#hang(dt);
      if (local.seconds > SWING_BACK + SWING) {
        const spot = this.#landing(local.power, castM, this.#aimYaw);
        this.#local = { phase: "flight", seconds: 0, total: 0.45 + spot.distance * 0.045, from: this.#tip.clone(), to: spot.at, wet: spot.wet, distance: spot.distance };
        this.onEvent("cast");
      }
    } else if (local.phase === "flight") {
      local.seconds += dt;
      const k = clamp(local.seconds / local.total, 0, 1);
      this.bobber.position.lerpVectors(local.from, local.to, k);
      this.bobber.position.y += Math.sin(Math.PI * k) * (0.7 + local.distance * 0.13);
      if (k >= 1) this.#touchDown(local.wet, local.distance);
    } else if (local.phase === "line") this.#followState(dt, state, pulling);
    else if (local.phase === "landed" && this.#fish) {
      // Colea con menos fuerza conforme se cansa
      if (local.heavy) { const t = this.#time; this.#fish.rotation.set(-0.12, Math.sin(t * 2.6) * 0.05, Math.sin(t * 7) * 0.03 * Math.max(0, Math.sin(t * 1.1))); }
      else {
        this.#fish.rotation.x = Math.sin(this.#time * 9) * 0.1 * (0.4 + 0.6 * Math.max(0, Math.sin(this.#time * 1.3)));
        this.#fish.rotation.y = Math.sin(this.#time * 0.9) * 0.16;
      }
    }
    this.#drawLine(dt);
    this.#updateFreed(dt);
  }

  #hang(dt: number): void {
    this.bobber.visible = true;
    const goal = this.#tip.clone();
    goal.y -= 0.42;
    this.bobber.position.lerp(goal, this.bobber.position.distanceToSquared(goal) > 9 ? 1 : 1 - Math.exp(-14 * dt));
  }

  #touchDown(wet: boolean, distance: number): void {
    const { x, z } = this.bobber.position;
    const accepted = wet && this.onSplashdown(distance, this.#water.level - groundHeight(x, z));
    if (!accepted) { this.onEvent("dry"); this.reset(); return; }
    this.#ripple(0.9);
    this.#drops.splash(x, z, 0.3, this.#water.level);
    this.#sway = this.#swayGoal = 0;
    this.#local = { phase: "line" };
    this.onEvent("splashdown");
  }

  #followState(dt: number, state: FishingState, pulling: boolean): void {
    if (state.phase === "idle" || state.phase === "landed") return;
    const { position } = this.bobber, { level } = this.#water;
    this.#dip = damp(this.#dip, state.phase === "bite" ? 1 : 0, state.phase === "bite" ? 8 : 5, dt);
    if (state.phase !== "reeling") {
      const shake = state.phase === "bite" ? Math.sin(this.#time * 24) * 0.03 : 0;
      position.y = level + 0.015 + Math.sin(this.#time * 1.9) * 0.012 - this.#dip * 0.17 + shake;
      this.bobber.rotation.set(Math.sin(this.#time * 1.3) * 0.12 + this.#dip * 0.5, 0, Math.cos(this.#time * 1.1) * 0.12);
      if (state.phase === "bite") { this.#splashTimer -= dt; if (this.#splashTimer < 0) { this.#splashTimer = 0.28; this.#ripple(0.8); } }
      return;
    }
    // El pez zigzaguea en sus carreras y la línea lo sigue
    this.#swayTimer -= dt;
    if (this.#swayTimer < 0) { this.#swayTimer = 0.7 + Math.random() * 1.1; this.#swayGoal = clamp((Math.random() - 0.5) * (state.running ? 1.1 : 0.5) * (0.4 + state.stamina), -0.55, 0.55); }
    this.#sway = damp(this.#sway, this.#swayGoal, state.running ? 1.8 : 0.9, dt);
    const yaw = this.#aimYaw + this.#sway, before = position.clone(), reach = Math.max(0.9, state.distanceM);
    let x = this.#origin.x + Math.sin(yaw) * reach, z = this.#origin.z + Math.cos(yaw) * reach;
    // Nunca sube a la orilla: se queda donde todavía hay agua
    for (let i = 0; i < 12 && groundHeight(x, z) > level - 0.12; i++) { x += Math.sin(yaw) * 0.25; z += Math.cos(yaw) * 0.25; }
    position.set(damp(position.x, x, 9, dt), level - 0.05 - 0.1 * state.tension + Math.sin(this.#time * 13) * 0.02, damp(position.z, z, 9, dt));
    this.#tension = state.tension;
    const speed = before.distanceTo(position) / Math.max(dt, 1e-4);
    this.#splashTimer -= dt;
    if (this.#splashTimer < 0) {
      this.#splashTimer = state.running ? 0.32 : 0.75;
      this.#ripple(state.running ? 1.1 : 0.45);
      if (state.running && (pulling || state.stamina > 0.5)) { this.#drops.splash(position.x, position.z, 0.2 + 0.45 * state.tension, level); this.onEvent("runSplash"); }
    }
    this.bobber.rotation.set(Math.min(1.2, speed * 0.3), yaw, 0);
  }

  /** Silueta del pez enganchado: el tamaño avisa de su fuerza, pero la especie se descubre al sacarlo. Un legendario se reconoce. */
  showHooked(strength: number, legendId: string | null = null): void {
    this.#fish?.removeFromParent();
    this.#fish = legendId ? new Mesh(fishGeometry(legendId), fishMaterial) : new Mesh(fishGeometry("carp"), silhouetteMaterial);
    this.#fish.scale.setScalar(legendId ? fishLength(legendId, 20) : 0.22 + strength * 0.5);
    this.#scene.add(this.#fish);
  }

  #drawLine(dt: number): void {
    const visible = this.bobber.visible;
    this.#line.visible = visible;
    if (!visible) { this.#tension = 0; return; }
    const end = this.bobber.position, out = this.#points.array as Float32Array, length = this.#tip.distanceTo(end);
    if (this.#local.phase !== "line") this.#tension = damp(this.#tension, this.#local.phase === "flight" ? 0.3 : 0.7, 8, dt);
    else if (this.#fish === null) this.#tension = damp(this.#tension, 0.1, 2, dt);
    const floor = this.#water.level + 0.01, sag = length * 0.16 * (1 - clamp(this.#tension * 1.7, 0, 1));
    for (let i = 0; i <= SEGMENTS; i++) {
      const k = i / SEGMENTS;
      out[i * 3] = lerp(this.#tip.x, end.x, k);
      out[i * 3 + 1] = Math.max(lerp(this.#tip.y, end.y + 0.12, k) - Math.sin(Math.PI * k ** 0.8) * sag, floor);
      out[i * 3 + 2] = lerp(this.#tip.z, end.z, k);
    }
    this.#points.needsUpdate = true;
    if (this.#local.phase === "line" && this.#fish) {
      const back = this.#direction.subVectors(this.#tip, end).setY(0).normalize();
      this.#fish.position.set(end.x - back.x * 0.35, floor - 0.065, end.z - back.z * 0.35);
      this.#fish.rotation.set(0, Math.atan2(-back.z, back.x) + Math.sin(this.#time * 11) * 0.3, Math.sin(this.#time * 3) * 0.2);
    }
  }

  #updateFreed(dt: number): void {
    const freed = this.#freed;
    if (freed === null) return;
    freed.velocity.y -= 9 * dt;
    freed.mesh.position.addScaledVector(freed.velocity, dt);
    freed.mesh.rotation.z -= dt * 3.4;
    const { x, y, z } = freed.mesh.position;
    const { level } = this.#water;
    if (y > level && y > this.#colliders.floorAt(x, z, -1)) return;
    this.#drops.splash(x, z, 0.7, level);
    this.#water.ripple(x, z, 1.4);
    this.onEvent("releaseSplash");
    freed.mesh.removeFromParent();
    this.#freed = null;
  }

  stance(state: FishingState): { stance: Stance; effort: number } {
    switch (this.#local.phase) {
      case "free": return { stance: "free", effort: 0 };
      case "aim": return { stance: "aim", effort: this.charge };
      case "swing": return this.#local.seconds < SWING_BACK ? { stance: "aim", effort: 1 } : { stance: "cast", effort: 1 };
      case "flight": return { stance: this.#local.seconds < 0.35 ? "cast" : "wait", effort: 0.2 };
      case "landed": return { stance: this.#local.heavy ? "carry" : "show", effort: 0 };
      case "line": return state.phase === "reeling" ? { stance: "reel", effort: state.tension } : { stance: "wait", effort: state.phase === "bite" ? 0.35 : 0 };
    }
  }

  lineDirection(): Vector3 | null {
    return this.bobber.visible && this.#local.phase === "line" ? new Vector3().subVectors(this.bobber.position, this.#tip).normalize() : null;
  }
}
