import { Euler, Group, MathUtils, Quaternion, Vector3 } from "three";
import type { Mesh, Object3D } from "three";
import { createBody, dressBody } from "./body.ts";
import type { Body, Detail, Outfit } from "./body.ts";
import { backpackModel } from "./pack.ts";
import { touchGround } from "../render/surface.ts";
import { solveTwoBone } from "./ik.ts";
import { Rod } from "./rod.ts";

const { damp, lerp, smoothstep } = MathUtils;
const ARM = [0.281, 0.25] as const, LEG = [0.42, 0.4] as const;
const ANKLE = 0.09;
/** Junto al hombro derecho, por detrás. */
const BACK = new Vector3(-0.24, 1.42, -0.12), STOW_SECONDS = 0.32;
const BLINK_SECONDS = 0.17, LID_CLOSED = 0.92;

export type Stance = "ride" | "free" | "aim" | "cast" | "wait" | "reel" | "show" | "counter" | "carry" | "toss" | "sweep" | "probe" | "note";
/** Cómo se sostiene una herramienta: mango largo a dos manos, tablilla o cubeta colgando. */
export type Grip = "pole" | "board" | "pail";

export interface MotionInput {
  readonly speed: number;
  readonly stance: Stance;
  /** Fuerza de lance, tensión de la línea o avance del puñado que se arroja, de 0 a 1. */
  readonly effort: number;
  readonly pulling: boolean;
  /** Dirección de la línea en el mundo, si está en el agua. */
  readonly lineDirection: Vector3 | null;
  readonly floorAt: (x: number, z: number, y: number) => number;
  /** Montado: manda sobre todo lo demás. */
  readonly ride?: RidePose | null;
  /** A quién voltea a ver cuando está cerca. */
  readonly watch?: Vector3 | null;
}
/** Dónde va sentado y de qué se agarra. `hips` es local a la raíz; manos y pies, puntos del mundo. */
export interface RidePose { readonly hips: Vector3; readonly lean: number; readonly turn: number; readonly hands: readonly [Vector3, Vector3]; readonly feet: readonly [Vector3, Vector3] }

const q = new Quaternion(), e = new Euler(), target = new Vector3(), pole = new Vector3(), tmp = new Vector3();

/** Cuerpo con animación por procedimiento: pasos con cinemática inversa y manos que siguen a la caña. */
export class Character {
  readonly root = new Group();
  readonly rod: Rod | null;
  readonly #body: Body;
  /** Donde cuelga el pez que se muestra. */
  readonly catchAnchor = new Group();
  /** Lo que lleva en brazos. */
  readonly carryAnchor = new Group();
  readonly #toolAnchor = new Group();
  #grip: Grip | null = null;
  /** De 0 (la lleva) a 1 (la usa). */
  #work = 0;
  #stance: Stance = "free";
  #carry = 0;
  #toss = 0;
  #tossAt = 0;
  #backpack: Mesh | null = null;
  /** La caña está en la mano. Guardada, los brazos quedan libres. */
  rodOut = true;
  #phase = 0;
  #time = Math.random() * 10;
  #reel = 0;
  #footfall: ((side: 0 | 1) => void) | null = null;
  // Valores amortiguados: cada cambio de postura pasa por aquí y nunca salta
  #speed = 0; #surge = 0; #facing = 0; #sway = 0; #gaze = 0; #nod = 0;
  /** Lo que falta para terminar de guardar la caña en la espalda. */
  #stowing = 0; #wasOut = true;
  #weight = 0; #run = 0; #move = 0; #lean = 0; #twist = 0; #crouch = 0;
  readonly #rodAt = new Vector3(-0.27, 0.9, 0.12);
  #rodPitch = 1.05; #rodYaw = 0; #two = 0; #show = 0; #counter = 0;
  readonly #bend = new Vector3();

  /** A qué distancia del centro cuelgan las manos: la gente ancha las lleva más abiertas. */
  get #hang(): number { const { build, curve } = this.#body.outfit.shape; return 0.252 + (build - 1) * 0.14 + curve * 0.008; }

  readonly #detail: Detail;
  #large: boolean | null = null;
  /** Parpadeo y mirada: cuánto falta para el siguiente y hacia dónde ven los ojos. */
  #blinkIn = 1 + Math.random() * 3; #glanceIn = 1; readonly #eyes = { x: 0, y: 0, toX: 0, toY: 0 };

  constructor(outfit: Outfit, { detail = "plain", rod = false, still = false }: { readonly detail?: Detail; readonly rod?: boolean; readonly still?: boolean } = {}) {
    // Quieto: todas las fotos salen en la misma postura
    if (still) this.#time = 1;
    this.#detail = detail;
    this.#body = createBody(outfit, detail);
    this.root.add(this.#body.mesh);
    this.rod = rod ? new Rod() : null;
    if (this.rod) this.root.add(this.rod.group);
    this.root.add(this.catchAnchor, this.carryAnchor, this.#toolAnchor);
  }

  onFootfall(handler: (side: 0 | 1) => void): void { this.#footfall = handler; }

  /** Cambia de aspecto en el acto, sin perder postura, mochila ni caña. */
  dress(outfit: Outfit): void {
    dressBody(this.#body, outfit, this.#detail);
    if (this.#large !== null) this.setBackpack(this.#large);
  }

  /** Ojos abiertos y al frente: para las fotos. */
  lookAhead(): void { const { neck, head, lids, eyeL, eyeR } = this.#body.bones; for (const bone of [neck, head, lids, eyeL, eyeR]) bone.rotation.set(0, 0, 0); this.root.updateMatrixWorld(true); }

  dispose(): void { this.#body.mesh.geometry.dispose(); this.#body.mesh.skeleton.dispose(); this.#backpack?.geometry.dispose(); }

  setBackpack(large: boolean): void {
    this.#backpack?.removeFromParent();
    this.#backpack?.geometry.dispose();
    this.#large = large;
    const pack = backpackModel(large, this.#body.outfit);
    this.#body.bones.chest.add(pack);
    this.#backpack = pack;
  }

  setCarry(object: Object3D | null): void { this.carryAnchor.clear(); if (object) this.carryAnchor.add(object); }

  setTool(object: Object3D | null, grip: Grip = "pole"): void {
    this.#toolAnchor.clear(); this.catchAnchor.clear();
    this.#grip = object ? grip : null;
    if (object) (grip === "pail" ? this.catchAnchor : this.#toolAnchor).add(object);
  }

  /** Punto del mundo donde está la mano derecha. */
  handPosition(): Vector3 { return this.#body.bones.handR.getWorldPosition(new Vector3()); }

  #rotate(bone: Object3D, x: number, y: number, z: number): void { bone.quaternion.copy(q.setFromEuler(e.set(x, y, z, "YXZ"))); }

  update(dt: number, input: MotionInput): void {
    this.#look(dt);
    if (input.ride) { this.#rideOn(dt, input.ride); return; }
    const { bones, mesh } = this.#body, { stance, speed, effort } = input;
    touchGround(this.root.position, 0.34);
    this.#time += dt;
    const t = this.#time, breathe = Math.sin(t * 1.7);
    this.#move = damp(this.#move, smoothstep(speed, 0.1, 1.2), 12, dt);
    this.#run = damp(this.#run, smoothstep(speed, 2.4, 4.4), 8, dt);
    const move = this.#move, run = this.#run;

    // El peso va por delante al arrancar, se queda atrás al frenar y se ladea al dar vuelta
    const yaw = this.root.rotation.y, turned = Math.atan2(Math.sin(yaw - this.#facing), Math.cos(yaw - this.#facing));
    if (dt > 0) { this.#surge = damp(this.#surge, MathUtils.clamp((speed - this.#speed) / dt / 26, -0.16, 0.16), 7, dt); this.#sway = damp(this.#sway, MathUtils.clamp(-turned / dt / 30, -0.15, 0.15) * move, 7, dt); }
    this.#speed = speed; this.#facing = yaw;

    // Ciclo de pasos: lo que avanza el pie apoyado es exactamente lo que avanza el cuerpo
    const stride = lerp(1.3, 2.35, run), duty = lerp(0.6, 0.4, run), before = this.#phase;
    this.#phase = (this.#phase + (speed * dt) / stride) % 1;
    if (move > 0.5) for (const side of [0, 1] as const) { const offset = side * 0.5, a = (before + offset) % 1, b = (this.#phase + offset) % 1; if (b < a) this.#footfall?.(side); }
    const cycle = this.#phase * Math.PI * 2;

    const pulling = stance === "reel" && input.pulling;
    this.#lean = damp(this.#lean, stance === "reel" ? (pulling ? -0.2 - 0.14 * effort : 0.02) : stance === "aim" ? -0.1 - 0.14 * effort : stance === "cast" ? 0.26 : stance === "carry" ? -0.09 + 0.05 * move : stance === "toss" ? 0.04 + 0.12 * effort : stance === "sweep" ? 0.2 : stance === "probe" ? 0.13 : stance === "note" ? 0.03 : 0.07 * move + 0.13 * run, stance === "cast" ? 16 : 7, dt);
    this.#twist = damp(this.#twist, stance === "aim" ? -0.35 - 0.3 * effort : stance === "cast" ? 0.28 : stance === "toss" ? 0.35 * Math.sin((effort - 0.35) * 3.2) : stance === "sweep" ? 0.3 * Math.sin(t * 1.15) : 0, stance === "cast" ? 18 : 8, dt);
    this.#crouch = damp(this.#crouch, stance === "reel" ? 0.075 + 0.05 * effort : stance === "wait" ? 0.025 : 0, 6, dt);
    const bob = move * lerp(0.016, 0.042, run) * Math.cos(cycle * 2 + lerp(0.4, 1.4, run));
    bones.hips.position.y = 0.95 - 0.028 - this.#crouch - run * 0.045 + bob + breathe * 0.0025;
    // De pie, el peso descansa en una pierna y de rato en rato pasa a la otra
    this.#weight = damp(this.#weight, stance === "free" || stance === "counter" ? (Math.sin(t * 0.37) > 0 ? 1 : -1) * (1 - move) : 0, 2.2, dt);
    const weight = this.#weight;
    bones.hips.position.x = -move * 0.016 * Math.sin(cycle + 0.4) + weight * 0.026;
    bones.hips.position.z = -this.#lean * 0.12;
    const swing = Math.cos(cycle) * move;
    this.#rotate(bones.hips, this.#lean * 0.25 + this.#surge * 0.4, -swing * lerp(0.08, 0.14, run), Math.sin(cycle) * move * 0.03 + this.#sway * 0.5 + weight * 0.045);
    this.#rotate(bones.spine, this.#lean * 0.4 + this.#surge * 0.6, swing * lerp(0.08, 0.16, run) + this.#twist * 0.4, this.#sway * 0.5 - weight * 0.04);
    this.#rotate(bones.chest, this.#lean * 0.45 + breathe * 0.008, swing * 0.07 + this.#twist * 0.6, -weight * 0.03);
    const glance = (1 - move) * (stance === "free" || stance === "counter" ? Math.sin(t * 0.31) * Math.sin(t * 0.83) * 0.35 : 0);
    // Sigue con la cabeza a quien se acerca y asiente una vez al reconocerlo
    let gaze = 0, near = false;
    if (input.watch) { const dx = input.watch.x - this.root.position.x, dz = input.watch.z - this.root.position.z, a = Math.atan2(dx, dz) - yaw, side = Math.atan2(Math.sin(a), Math.cos(a)); near = Math.hypot(dx, dz) < 5.5 && Math.abs(side) < 1.9; if (near) gaze = MathUtils.clamp(side, -1.05, 1.05); }
    this.#gaze = damp(this.#gaze, gaze, 4.5, dt);
    this.#nod = near ? Math.min(3, this.#nod + dt) : Math.max(0, this.#nod - dt * 0.4);
    const nod = near && this.#nod < 1.1 ? Math.sin(Math.min(1, this.#nod / 1.1) * Math.PI) * 0.2 : 0, idle = near ? 0 : glance;
    this.#rotate(bones.neck, -this.#lean * 0.45 - this.#surge * 0.5 + nod * 0.5, -this.#twist * 0.5 + idle * 0.4 + this.#gaze * 0.4, -this.#sway * 0.4);
    this.#rotate(bones.head, -this.#lean * 0.5 - this.#surge * 0.5 + nod + (stance === "show" ? 0.12 : 0) + (stance === "wait" ? 0.06 : stance === "note" ? 0.3 + 0.1 * Math.sin(t * 0.5) : stance === "probe" ? 0.22 : stance === "sweep" ? 0.14 : 0), -this.#twist * 0.45 + idle * 0.6 + this.#gaze * 0.6 + this.#show * 0.25, 0);
    this.root.updateMatrixWorld(true);

    // Piernas
    const base = this.root.position;
    for (const [i, side] of (["L", "R"] as const).entries()) {
      const s = side === "L" ? 1 : -1, p = (this.#phase + i * 0.5) % 1, travel = stride * duty;
      let z: number, lift: number, pitch: number;
      if (p < duty) { const k = p / duty; z = travel * (0.5 - k); pitch = lerp(-0.28, 0, smoothstep(k, 0, 0.22)) + 0.55 * smoothstep(k, 0.72, 1); lift = 0.045 * smoothstep(k, 0.75, 1); }
      else { const k = (p - duty) / (1 - duty), ease = smoothstep(k, 0, 1); z = travel * (ease - 0.5); lift = lerp(0.1, 0.24, run) * Math.sin(Math.PI * k ** 0.8) + 0.045 * (1 - ease); pitch = lerp(0.65, -0.28, ease) + run * 0.35 * Math.sin(Math.PI * k); }
      const planted = stance === "free" || stance === "counter" ? 0 : 0.11 * s;
      target.set(s * lerp(0.105 + Math.abs(planted) * 0.35, 0.072, move), 0, lerp(planted + 0.015, z, move));
      this.root.localToWorld(target);
      const floor = MathUtils.clamp(input.floorAt(target.x, target.z, base.y) - base.y, -0.32, 0.4);
      target.y = base.y + floor + ANKLE + lift * move;
      pole.set(s * 0.14, 0, 1).applyQuaternion(this.root.quaternion).normalize();
      const foot = bones[`foot${side}`];
      solveTwoBone(bones[`thigh${side}`], bones[`shin${side}`], target, pole, 1, ...LEG);
      q.setFromEuler(e.set(pitch * move, s * 0.12 * (1 - move), 0, "YXZ")).premultiply(this.root.quaternion);
      foot.parent?.getWorldQuaternion(foot.quaternion);
      foot.quaternion.invert().multiply(q);
    }

    // Caña y brazos
    this.#two = damp(this.#two, stance === "wait" || stance === "reel" || stance === "aim" || stance === "cast" ? 1 : 0, 10, dt);
    this.#show = damp(this.#show, stance === "show" ? 1 : 0, 7, dt);
    this.#counter = damp(this.#counter, stance === "counter" ? 1 : 0, 6, dt);
    this.#carry = damp(this.#carry, stance === "carry" ? 1 : 0, 10, dt);
    this.#work = damp(this.#work, stance === "sweep" || stance === "probe" || stance === "note" ? 1 : 0, 6, dt);
    this.#stance = stance;
    this.#toss = damp(this.#toss, stance === "toss" ? 1 : 0, 12, dt);
    this.#tossAt = effort;
    this.carryAnchor.position.set(0, bones.hips.position.y + 0.2 + Math.abs(swing) * 0.01, 0.31);
    // Sacar la caña empieza en la espalda; al guardarla vuelve ahí antes de desaparecer
    if (this.rodOut !== this.#wasOut) {
      this.#wasOut = this.rodOut;
      if (this.rodOut) { this.#rodAt.copy(BACK); this.#rodPitch = 2.5; this.#rodYaw = -0.5; }
      this.#stowing = this.rodOut ? 0 : STOW_SECONDS;
    }
    this.#stowing = Math.max(0, this.#stowing - dt);
    const free = (this.rodOut || this.#stowing > 0) && stance !== "carry" && stance !== "toss";
    if (this.rod) this.rod.group.visible = free;
    if (this.rod && free) this.#poseRod(dt, input, swing, run);
    else if (this.#grip === "pole") this.#posePole(dt, swing);
    else this.#swingArm("R", dt, swing, run);
    if (this.#grip !== "pole" || this.#work < 0.05) this.#poseLeft(swing, run);
    if (this.#grip === "board") this.#poseBoard(t);
    mesh.updateMatrixWorld(true);
  }

  /** Los ojos nunca se quedan quietos: saltan de un punto a otro y parpadean, casi siempre al cambiar de mirada. */
  #look(dt: number): void {
    const { lids, eyeL, eyeR } = this.#body.bones, eyes = this.#eyes;
    this.#blinkIn -= dt; this.#glanceIn -= dt;
    if (this.#glanceIn <= 0) { this.#glanceIn = 0.7 + Math.random() * 2.6; eyes.toX = (Math.random() - 0.5) * 0.44; eyes.toY = (Math.random() - 0.5) * 0.16; if (Math.abs(eyes.toX - eyes.x) > 0.22) this.#blinkIn = Math.min(this.#blinkIn, 0.05); }
    if (this.#blinkIn <= -BLINK_SECONDS) this.#blinkIn = 2 + Math.random() * 3.6;
    eyes.x = damp(eyes.x, eyes.toX, 38, dt); eyes.y = damp(eyes.y, eyes.toY, 38, dt);
    eyeL.rotation.set(eyes.y, eyes.x, 0); eyeR.rotation.set(eyes.y, eyes.x, 0);
    lids.rotation.x = this.#blinkIn < 0 ? LID_CLOSED * Math.sin((-this.#blinkIn / BLINK_SECONDS) * Math.PI) ** 0.6 : eyes.y * 0.5;
  }

  #rideOn(dt: number, ride: RidePose): void {
    const { bones, mesh } = this.#body, breathe = Math.sin((this.#time += dt) * 1.7);
    this.#move = this.#run = 0;
    bones.hips.position.copy(ride.hips);
    this.#rotate(bones.hips, ride.lean * 0.5 - 0.1, 0, 0);
    this.#rotate(bones.spine, ride.lean * 0.6 + 0.06, ride.turn * 0.1, 0);
    this.#rotate(bones.chest, ride.lean * 0.4 + 0.05 + breathe * 0.008, ride.turn * 0.12, 0);
    this.#rotate(bones.neck, -ride.lean * 0.6, ride.turn * 0.25, 0);
    this.#rotate(bones.head, -ride.lean * 0.7, ride.turn * 0.35, 0);
    if (this.rod) this.rod.group.visible = false;
    this.root.updateMatrixWorld(true);
    for (const [i, side] of (["L", "R"] as const).entries()) {
      const s = side === "L" ? 1 : -1, foot = bones[`foot${side}`], hand = ride.hands[i], at = ride.feet[i];
      if (!hand || !at) continue;
      solveTwoBone(bones[`thigh${side}`], bones[`shin${side}`], target.copy(at).add(tmp.set(0, ANKLE, -0.05).applyQuaternion(this.root.quaternion)), pole.set(s * 0.22, 0.5, 1).applyQuaternion(this.root.quaternion).normalize(), 1, ...LEG);
      foot.parent?.getWorldQuaternion(foot.quaternion);
      foot.quaternion.invert().multiply(q.setFromEuler(e.set(0.08, s * 0.1, 0, "YXZ")).premultiply(this.root.quaternion));
      this.#arm(side, hand, new Vector3(s * 0.75, -0.45, -0.5));
      this.#rotate(bones[`hand${side}`], -0.55, 0, 0);
    }
    mesh.updateMatrixWorld(true);
  }

  #poseRod(dt: number, { stance, effort, pulling, lineDirection }: MotionInput, swing: number, run: number): void {
    const rod = this.rod;
    if (rod === null) return;
    const jerk = Math.sin(this.#time * 31) * 0.012 * effort;
    const pose = this.#stowing > 0 ? [BACK.x, BACK.y, BACK.z, 2.5, -0.5] : {
      ride: [-0.29, 0.86, 0.13, 1.1, -0.12], free: [-0.29, 0.86 + run * 0.12, 0.13 + swing * 0.09, 0.92 + swing * 0.06, -0.12], aim: [-0.2, 1.24 + 0.12 * effort, 0.02 - 0.12 * effort, 1.25 + 1.15 * effort, -0.18], cast: [-0.1, 1.22, 0.42, 0.22, 0.02],
      wait: [-0.06, 0.98 + Math.sin(this.#time * 1.7) * 0.004, 0.26, 0.6, 0.03], carry: [-0.29, 0.86, 0.13, 1.1, -0.12], toss: [-0.29, 0.86, 0.13, 1.1, -0.12], sweep: [-0.29, 0.86, 0.13, 1.1, -0.12], probe: [-0.29, 0.86, 0.13, 1.1, -0.12], note: [-0.29, 0.86, 0.13, 1.1, -0.12], reel: [-0.05, 1.0 + (pulling ? 0.1 : 0) + jerk, 0.26 - (pulling ? 0.06 : 0), (pulling ? 1.05 : 0.62) + jerk * 2, 0.02], show: [-0.3, 0.84, 0.16, 1.1, -0.2], counter: [-0.29, 0.86, 0.13, 1.1, -0.12],
    }[stance];
    const speed = this.#stowing > 0 ? 13 : stance === "cast" ? 19 : stance === "reel" ? 9 : 7, [x = 0, y = 0, z = 0, pitch = 0, yaw = 0] = pose;
    this.#rodAt.set(damp(this.#rodAt.x, x, speed, dt), damp(this.#rodAt.y, y, speed, dt), damp(this.#rodAt.z, z, speed, dt));
    this.#rodPitch = damp(this.#rodPitch, pitch, speed, dt);
    this.#rodYaw = damp(this.#rodYaw, yaw, speed, dt);
    rod.group.position.copy(this.#rodAt);
    rod.group.quaternion.setFromEuler(e.set(-this.#rodPitch, this.#rodYaw, 0, "YXZ"));
    if (pulling) this.#reel += dt * (9 - 3 * effort);
    rod.crank.rotation.x = this.#reel;
    // Flexión: tira hacia la línea; durante el lance, por inercia
    tmp.set(0, 0, 0);
    if (lineDirection) tmp.copy(lineDirection).applyQuaternion(q.copy(this.root.quaternion).multiply(rod.group.quaternion).invert()).setZ(0).multiplyScalar(stance === "reel" ? 0.12 + 0.95 * effort : 0.05).setZ(stance === "reel" ? -0.42 * effort : 0);
    else if (stance === "aim") tmp.set(0, -0.18 * effort, 0);
    else if (stance === "cast") tmp.set(0, 0.35, -0.05);
    this.#bend.lerp(tmp, 1 - Math.exp(-dt * (stance === "cast" ? 14 : 10)));
    rod.setBend(this.#bend);
    rod.group.updateWorldMatrix(true, true);
    target.set(0, -0.012, -0.02);
    rod.group.localToWorld(target);
    this.#arm("R", target, tmp.set(-0.75, -0.55, -0.55));
    this.#wrap("R");
  }

  /** Red o sonda: al hombro mientras camina y con la punta en el agua al trabajar. */
  #posePole(dt: number, swing: number): void {
    const t = this.#time, w = this.#work, anchor = this.#toolAnchor, sweep = this.#stance !== "probe", dip = sweep ? 0.6 + 0.05 * Math.sin(t * 2.3) : 0.78 + 0.07 * Math.sin(t * 0.9), side = sweep ? 0.62 * Math.sin(t * 1.15) : 0.1 * Math.sin(t * 0.4);
    anchor.position.set(damp(anchor.position.x, lerp(-0.29, -0.15, w), 9, dt), damp(anchor.position.y, lerp(0.92, sweep ? 0.98 : 1.06, w), 9, dt), damp(anchor.position.z, lerp(0.1 + swing * 0.07, 0.2, w), 9, dt));
    anchor.quaternion.setFromEuler(e.set(lerp(-1.18, dip, w), lerp(-0.1, 0.12 + side, w), 0, "YXZ"));
    this.root.updateMatrixWorld(true);
    this.#arm("R", anchor.localToWorld(new Vector3()), new Vector3(-0.75, -0.55, -0.55));
    this.#rotate(this.#body.bones.handR, -0.5, 0, 0);
    if (w < 0.05) return;
    const hang = this.root.localToWorld(new Vector3(0.27, 0.8, 0.04)).lerp(anchor.localToWorld(new Vector3(0, 0, 0.46)), w);
    this.#arm("L", hang, new Vector3(0.8, -0.55, -0.4));
    this.#rotate(this.#body.bones.handL, -0.45 * w, 0, 0);
  }

  /** Tablilla: bajo el brazo al caminar; al anotar, la otra mano escribe. */
  #poseBoard(t: number): void {
    const w = this.#work, anchor = this.#toolAnchor, writes = Math.max(0, Math.sin(t * 0.7) + 0.55);
    anchor.position.copy(this.catchAnchor.position).add(tmp.set(-0.02, 0.02, 0.03)).lerp(new Vector3(0.05, 1.08, 0.36), w);
    anchor.quaternion.setFromEuler(e.set(lerp(1.45, 0.62, w), lerp(0, Math.PI, w), lerp(1.45, 0, w), "YXZ"));
    this.root.updateMatrixWorld(true);
    if (w < 0.05) return;
    this.#arm("L", this.root.localToWorld(this.catchAnchor.position.clone().lerp(new Vector3(0.17, 1.05, 0.33), w)), new Vector3(0.8, -0.55, -0.4));
    const pen = new Vector3(-0.02 + 0.05 * Math.sin(t * 7) * Math.min(1, writes), 1.12 - 0.02 * Math.sin(t * 1.1), 0.36).lerp(new Vector3(-0.17, 1.06, 0.36), writes > 0.1 ? 0 : 1);
    this.#arm("R", this.root.localToWorld(new Vector3(-0.27, 0.8, 0.04).lerp(pen, w)), new Vector3(-0.8, -0.55, -0.4));
  }

  /** La mano envuelve la empuñadura: la palma queda perpendicular a la caña. */
  #wrap(side: "L" | "R"): void {
    const hand = this.#body.bones[`hand${side}`];
    this.#rotate(hand, -0.5, 0, 0);
  }

  #poseLeft(swing: number, run: number): void {
    const { bones } = this.#body;
    const rest = tmp.set(this.#hang, 0.8 + run * 0.22, 0.04 - swing * lerp(0.2, 0.3, run) + run * 0.12);
    const hang = this.root.localToWorld(rest.clone());
    if (this.rod && this.#two > 0.01) {
      const onCrank = this.rod.group.localToWorld(new Vector3(0.075, -0.105 + 0.08 * Math.cos(this.#reel), 0.27 + 0.08 * Math.sin(this.#reel)));
      hang.lerp(onCrank, this.#two);
    }
    if (this.#show > 0.01) hang.lerp(this.root.localToWorld(new Vector3(0.48, 1.3, 0.3)), this.#show);
    if (this.#counter > 0.01) hang.lerp(this.root.localToWorld(new Vector3(0.3, 1.0, 0.38)), this.#counter);
    if (this.#carry > 0.01) hang.lerp(this.root.localToWorld(new Vector3(0.24, this.carryAnchor.position.y - 0.02, 0.4)), this.#carry);
    this.#arm("L", hang, new Vector3(lerp(0.3, 0.8, Math.max(this.#two, this.#show, this.#counter, this.#carry)), -0.55, -0.6));
    this.#rotate(bones.handL, -0.4 * Math.max(this.#two, this.#show), 0, 0);
    this.root.worldToLocal(this.catchAnchor.position.copy(hang));
  }

  #swingArm(side: "L" | "R", _dt: number, swing: number, run: number): void {
    const s = side === "L" ? 1 : -1;
    const at = this.root.localToWorld(new Vector3(s * this.#hang, 0.8 + run * 0.22, 0.04 + swing * 0.25).lerp(new Vector3(s * 0.3, 1.0, 0.38), this.#counter)
      .lerp(new Vector3(s * 0.24, this.carryAnchor.position.y - 0.02, 0.4), this.#carry)
      // La mano baja a la cubeta, sube y suelta el puñado al frente
      .lerp(new Vector3(-0.3 + 0.24 * this.#tossAt, 0.86 + 0.52 * Math.sin(this.#tossAt * 2.2), 0.16 + 0.44 * this.#tossAt), this.#toss));
    this.#arm(side, at, new Vector3(s * lerp(0.3, 0.8, Math.max(this.#counter, this.#carry, this.#toss)), -0.5, -0.6));
  }

  #arm(side: "L" | "R", at: Vector3, elbow: Vector3): void {
    const { bones } = this.#body;
    // El objetivo es la palma; el hueso termina en la muñeca
    const shoulder = bones[`upperArm${side}`].getWorldPosition(new Vector3()), wrist = at.clone().add(shoulder.sub(at).normalize().multiplyScalar(0.055));
    solveTwoBone(bones[`upperArm${side}`], bones[`foreArm${side}`], wrist, elbow.applyQuaternion(this.root.quaternion).normalize(), -1, ...ARM);
  }
}
