import type { HandlingDef, VehicleDef } from "@aqua/content";

/**
 * Física de manejo, sin Three.js ni teclado. Es de juego, no de simulador: obedece rápido y perdona,
 * pero la velocidad, la carga y el suelo se sienten.
 */
export interface DriveInput { /** 1 adelante, -1 freno y reversa. */ readonly throttle: number; /** 1 a la izquierda. */ readonly steer: number; readonly handbrake: boolean }
export interface Ground { floorAt(x: number, z: number, y: number): number; blocksWheels(x: number, y: number, z: number): boolean; push(x: number, z: number, radius: number): { x: number; z: number }; surfaceAt(x: number, z: number): Surface }
export type Surface = "paved" | "dirt" | "field";
interface Grip { readonly speed: number; readonly grip: number; readonly drag: number }
const SURFACES: Readonly<Record<"light" | "heavy", Readonly<Record<Surface, Grip>>>> = {
  light: { paved: { speed: 1, grip: 1, drag: 0.35 }, dirt: { speed: 0.72, grip: 0.78, drag: 0.6 }, field: { speed: 0.36, grip: 0.62, drag: 1.5 } },
  heavy: { paved: { speed: 1, grip: 1, drag: 0.35 }, dirt: { speed: 0.66, grip: 0.8, drag: 0.6 }, field: { speed: 0.38, grip: 0.66, drag: 1.4 } },
};
const G = 9.8, STEP = 1 / 60;
const damp = (a: number, b: number, k: number, dt: number): number => b + (a - b) * Math.exp(-k * dt), clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

export interface Performance { readonly speed: number; readonly accel: number; readonly brake: number }
/** Sin motor útil: se empuja a pie. */
export type Engine = "running" | "off";

export class Drive {
  x = 0; y = 0; z = 0;
  yaw = 0;
  /** Metros por segundo; negativo en reversa. */
  speed = 0;
  /** De -1 a 1, ya suavizado. */
  steer = 0;
  pitch = 0; roll = 0;
  /** Cabeceo de la suspensión y ladeo en curva. */
  dive = 0; lean = 0;
  surface: Surface = "paved";
  /** Metros recorridos desde la última lectura. */
  travelled = 0;
  offroad = 0;
  /** Velocidad del último golpe, en m/s. */
  impact = 0;
  braking = false;
  readonly #def: HandlingDef;
  readonly #top: number;
  readonly #ground: Ground;
  #fall = 0;

  constructor(def: VehicleDef, ground: Ground) { this.#def = def.handling; this.#top = def.speedKmh / 3.6; this.#ground = ground; }

  place(x: number, z: number, yaw: number): void {
    this.x = x; this.z = z; this.yaw = yaw; this.speed = this.steer = this.dive = this.lean = this.#fall = 0;
    this.y = this.#ground.floorAt(x, z, Number.POSITIVE_INFINITY);
    this.#settle(1);
  }

  /** Lo lleva otra persona por una ruta: aquí solo se copia el movimiento para que ruedas, dirección y suspensión lo acompañen. */
  follow(x: number, z: number, yaw: number, dt: number, reverse: boolean): void {
    const step = Math.hypot(x - this.x, z - this.z);
    if (dt <= 0 || step > 25) { this.place(x, z, yaw); return; }
    const before = this.speed, turn = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)) / dt;
    this.speed = damp(this.speed, (reverse ? -step : step) / dt, 10, dt);
    this.steer = damp(this.steer, clamp((turn * this.#def.turnRadiusM) / Math.max(1.5, Math.abs(this.speed)) * Math.sign(this.speed || 1), -1, 1), 6, dt);
    this.lean = damp(this.lean, this.#def.leans ? clamp(-Math.atan((turn * this.speed) / G), -0.6, 0.6) : 0, 6, dt);
    this.dive = damp(this.dive, clamp(((this.speed - before) / dt) * 0.004, -0.05, 0.05), 5, dt);
    this.braking = this.speed < before - 2 * dt;
    this.x = x; this.z = z; this.yaw = yaw;
    this.#settle(Math.min(dt, 0.1));
  }

  /** Cabe aquí sin tocar nada, con las ruedas en terreno firme. */
  fits(x: number, z: number, yaw: number): boolean {
    const reach = Math.max(0, (this.#def.lengthM - this.#def.widthM) / 2), y = this.y;
    this.y = this.#ground.floorAt(x, z, Number.POSITIVE_INFINITY);
    const free = this.#trouble(x, z, yaw, reach) === 0 && this.#overlap(x, z, yaw, reach) < 0.01;
    this.y = y;
    return free;
  }

  get topSpeed(): number { return this.#top; }
  get kmh(): number { return Math.abs(this.speed) * 3.6; }

  update(dt: number, input: DriveInput, performance: Performance, engine: Engine): void {
    this.impact = 0;
    for (let left = dt; left > 1e-6; left -= STEP) this.#step(Math.min(STEP, left), input, performance, engine);
  }

  #step(dt: number, input: DriveInput, perf: Performance, engine: Engine): void {
    const h = this.#def, ground = this.#ground;
    this.surface = ground.surfaceAt(this.x, this.z);
    const on = SURFACES[h.leans ? "light" : "heavy"][this.surface], pushing = engine === "off", top = pushing ? 1.1 : this.#top * perf.speed * on.speed, reverse = pushing ? 0.7 : h.reverseKmh / 3.6, before = this.speed;
    const { throttle } = input, forward = this.speed > 0.15, backward = this.speed < -0.15;
    this.braking = input.handbrake || (throttle < 0 && forward) || (throttle > 0 && backward);
    const slow = (rate: number): void => { this.speed = Math.sign(this.speed) * Math.max(0, Math.abs(this.speed) - rate * dt); };
    if (input.handbrake) slow(h.brake * perf.brake * on.grip * 1.15);
    else if (this.braking) slow(h.brake * perf.brake * on.grip);
    else if (throttle > 0) { if (this.speed < top) this.speed = Math.min(top, this.speed + (pushing ? 1.2 : h.accel * perf.accel) * on.grip * (1 - (Math.max(0, this.speed) / (top * 1.06)) ** 1.7) * dt); else slow(on.drag * 3 + 2.2); }
    else if (throttle < 0) this.speed = Math.max(-reverse, this.speed - h.accel * 0.6 * on.grip * dt);
    else slow(on.drag + Math.abs(this.speed) * 0.09);
    // La pendiente ayuda o cuesta; parado, los frenos sostienen
    if (Math.abs(this.speed) > 0.4) {
      const slope = G * Math.sin(this.pitch), pulling = throttle !== 0 && !this.braking && !pushing;
      // Con el motor empujando, ni la peor cuesta lo detiene del todo: sube despacio, también en reversa
      this.speed -= (pulling && slope * throttle > 0 ? Math.sign(slope) * Math.min(Math.abs(slope) * 0.24, h.accel * 0.35 * on.grip) : slope * (throttle > 0 ? 0.24 : 0.5)) * dt;
    }
    if (this.speed > this.#top * 1.12) slow(4);

    // Dirección: a más velocidad el agarre limita la curva
    const v = Math.abs(this.speed), reach = clamp(input.steer, -1, 1), heading = this.yaw;
    this.steer = damp(this.steer, reach, Math.abs(reach) < Math.abs(this.steer) ? 9 : 4.6, dt);
    const grip = h.grip * on.grip * (input.handbrake ? 0.8 : 1), radius = Math.max(h.turnRadiusM, (v * v) / grip), rate = (this.speed / radius) * this.steer;
    this.yaw += rate * dt;
    this.lean = damp(this.lean, h.leans ? -Math.atan((rate * this.speed) / G) * 1.05 : Math.atan((rate * this.speed) / G) * 0.12, 7, dt);
    this.dive = damp(this.dive, clamp(((this.speed - before) / dt) * (h.leans ? 0.006 : 0.009), -0.07, 0.07), 6, dt);

    const step = this.speed * dt, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), ox = this.x, oz = this.z;
    this.x += fx * step; this.z += fz * step;
    this.#collide(ox, oz, heading, step, fx, fz);
    this.travelled += Math.hypot(this.x - ox, this.z - oz);
    if (this.surface === "field") this.offroad += Math.hypot(this.x - ox, this.z - oz);
    this.#settle(dt);
  }

  #collide(ox: number, oz: number, heading: number, step: number, fx: number, fz: number): void {
    const h = this.#def, ground = this.#ground, r = h.widthM / 2, reach = Math.max(0, h.lengthM / 2 - r);
    let mx = 0, mz = 0;
    for (const k of reach > 0.3 ? [reach, 0, -reach] : [0]) {
      const px = this.x + fx * k + mx, pz = this.z + fz * k + mz, out = ground.push(px, pz, r), dx = out.x - px, dz = out.z - pz;
      if (dx === 0 && dz === 0) continue;
      mx += dx; mz += dz;
      // Un golpe en la punta también la desvía
      this.yaw += clamp((dx * fz - dz * fx) * (k / (reach || 1)) * 0.5, -0.05, 0.05);
    }
    if (mx !== 0 || mz !== 0) {
      const d = Math.hypot(mx, mz), into = -Math.sign(this.speed || 1) * (mx * fx + mz * fz) / d;
      this.x += mx; this.z += mz;
      if (into > 0.05) { this.impact = Math.max(this.impact, Math.abs(this.speed) * into); this.speed *= into > 0.6 ? -0.12 : 1 - into * 0.6; }
    }
    // Solo se detiene lo que empeora: así siempre se puede salir por donde se entró, aunque una punta haya quedado metida
    const touched = mx !== 0 || mz !== 0;
    const before = this.#trouble(ox, oz, heading, reach) + 1e-6, pinned = touched ? Math.max(0.03, this.#overlap(ox, oz, heading, reach)) : 0;
    if (this.#trouble(this.x, this.z, this.yaw, reach) > before || (touched && this.#overlap(this.x, this.z, this.yaw, reach) > pinned)) {
      // Entre dos obstáculos los empujones se pelean: si derecho sale, sale derecho
      const sx = ox + Math.sin(heading) * step, sz = oz + Math.cos(heading) * step;
      if (touched && this.#trouble(sx, sz, heading, reach) <= before && this.#overlap(sx, sz, heading, reach) <= pinned) { this.x = sx; this.z = sz; this.yaw = heading; return; }
      this.x = ox; this.z = oz; this.yaw = heading;
      this.impact = Math.max(this.impact, Math.abs(this.speed) * 0.7);
      this.speed *= -0.2;
    }
  }

  /** Qué tan metidas están las puntas donde no deben: agua, fuera del terreno o un talud que no se trepa. Cuenta igual de bajada: si no, se caería a donde ya no hay regreso. */
  #trouble(x: number, z: number, yaw: number, reach: number): number {
    const ground = this.#ground, fx = Math.sin(yaw), fz = Math.cos(yaw);
    let wet = 0;
    const [front, rear] = [reach, -reach].map((k) => {
      const px = x + fx * k, pz = z + fz * k;
      if (ground.blocksWheels(px, this.y, pz)) wet += 10;
      return ground.floorAt(px, pz, this.y + 0.3);
    }) as [number, number];
    return wet + Math.max(0, Math.abs(front - rear) / 2 - 0.45 - reach * 0.6);
  }

  /** Metros que la carrocería sigue encima de un obstáculo después de que la empujaron: atravesada entre dos, crecería sin remedio. */
  #overlap(x: number, z: number, yaw: number, reach: number): number {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    let sum = 0;
    for (const k of reach > 0.3 ? [reach, 0, -reach] : [0]) { const px = x + fx * k, pz = z + fz * k, out = this.#ground.push(px, pz, this.#def.widthM / 2); sum += Math.hypot(out.x - px, out.z - pz); }
    return sum;
  }

  /** Asienta las ruedas en el terreno: altura, cabeceo y, con cuatro ruedas, ladeo. */
  #settle(dt: number): void {
    const h = this.#def, ground = this.#ground, half = h.lengthM * 0.31, side = h.leans ? 0 : h.widthM * 0.4, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), top = this.y + 0.35;
    const at = (a: number, b: number): number => ground.floorAt(this.x + fx * a + fz * b, this.z + fz * a - fx * b, top);
    const lf = at(half, side), lr = at(-half, side), rf = side > 0 ? at(half, -side) : lf, rr = side > 0 ? at(-half, -side) : lr, front = (lf + rf) / 2, rear = (lr + rr) / 2, floor = (front + rear) / 2;
    if (dt >= 1) { this.y = floor; this.pitch = Math.atan2(front - rear, half * 2); this.roll = side > 0 ? Math.atan2((lf + lr - rf - rr) / 2, side * 2) : 0; return; }
    // Si el suelo baja de golpe, cae; si sube, la suspensión lo absorbe
    if (floor < this.y - 0.06) { this.#fall += G * dt; this.y = Math.max(floor, this.y - this.#fall * dt); } else { this.#fall = Math.max(0, (floor - this.y) * -6); this.y = damp(this.y, floor, 20, dt); }
    this.pitch = damp(this.pitch, Math.atan2(front - rear, half * 2), 11, dt);
    this.roll = damp(this.roll, side > 0 ? Math.atan2((lf + lr - rf - rr) / 2, side * 2) : 0, 10, dt);
  }
}
