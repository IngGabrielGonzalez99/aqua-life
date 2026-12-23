import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, MathUtils, Mesh, MeshBasicMaterial, Vector3 } from "three";
import type { Object3D } from "three";
import { legends } from "@aqua/content";
import type { LegendDef } from "@aqua/content";
import type { Droplets } from "../render/droplets.ts";
import { fishGeometry, fishLength, fishMaterial } from "./fish-model.ts";
import type { FishingWater } from "./fishing-view.ts";

const { damp, lerp, smoothstep } = MathUtils;
const STATIONS = 18, ROAM_RADIUS = 2.6, ROAM_SPEED = 0.55, ROLL_SECONDS = 1.7;
/** Un lance que cae a esta distancia lo ve. */
const SIGHT_M = 4.5;
/** Alrededor de dónde nada cada uno. Los más esquivos quedan más lejos de la orilla. */
const HAUNTS: Readonly<Record<string, readonly [number, number]>> = { abuela: [1.5, -5.5], goyo: [-10.5, -7.5], machete: [-9, -10], catrina: [352, 294.2], tonatiuh: [356, 288.6] };
/** Color de la mancha bajo el agua: lo bastante clara para distinguirse del reflejo de los pinos y de la noche. */
const TINTS: Readonly<Record<string, string>> = { abuela: "#b9b498", goyo: "#7d8d96", machete: "#8d9358", catrina: "#c3cac6", tonatiuh: "#c98a2c" };

type State = "roam" | "lured" | "wary" | "hidden" | "flee";
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** El pez legendario antes de picar: una sombra que ronda, asoma el lomo, se acerca al anzuelo o huye. */
export class LegendShadow {
  /** Asomó el lomo. `first` es la primera vez en esta salida. */
  onRoll: (at: Vector3, first: boolean) => void = () => undefined;
  readonly #mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  readonly #points = new BufferAttribute(new Float32Array(STATIONS * 3 * 3), 3).setUsage(DynamicDrawUsage);
  readonly #scene: Object3D;
  readonly #waters: (x: number, z: number) => FishingWater;
  readonly #drops: Droplets;
  readonly #at = new Vector3();
  readonly #goal = new Vector3();
  #body: Mesh | null = null;
  #def: LegendDef | null = null;
  #state: State = "hidden";
  #length = 1.4;
  #yaw = 0;
  #speed = 0;
  #shown = 0;
  #time = 0;
  #calm = 0;
  #roll = -1;
  #nextRoll = 3;
  #rolled = false;
  #wake = 0;

  constructor(scene: Object3D, waters: (x: number, z: number) => FishingWater, drops: Droplets) {
    this.#scene = scene; this.#waters = waters; this.#drops = drops;
    const index: number[] = [], color = new Float32Array(STATIONS * 3 * 4).fill(1);
    for (let i = 0; i < STATIONS; i++) {
      // Denso en el espinazo y transparente en la orilla: se ve como algo que está bajo el agua
      const ends = Math.min(1, i / 1.5, (STATIONS - 1 - i) / 1.5);
      [0, ends, 0].forEach((alpha, k) => { color[(i * 3 + k) * 4 + 3] = alpha; });
      if (i < STATIONS - 1) for (const k of [0, 1]) { const a = i * 3 + k; index.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
    }
    const geometry = new BufferGeometry().setAttribute("position", this.#points).setAttribute("color", new BufferAttribute(color, 4)).setIndex(index);
    this.#mesh = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide }));
    this.#mesh.frustumCulled = false;
    // Después del agua: si no, en la laguna el agua la taparía según de dónde se mire
    this.#mesh.renderOrder = 2;
    this.#mesh.visible = false;
    scene.add(this.#mesh);
  }

  get position(): Vector3 { return this.#at; }
  get visible(): boolean { return this.#mesh.visible; }
  /** El legendario que vería caer un lance en este punto. */
  near(x: number, z: number): string | null { return this.#def && (this.#state === "roam" || this.#state === "wary") && Math.hypot(x - this.#at.x, z - this.#at.z) < SIGHT_M + this.#length / 2 ? this.#def.id : null; }

  lure(): void { this.#state = "lured"; }
  /** Miró el anzuelo y no le interesó: se aparta un rato. */
  ignore(): void { this.#state = "wary"; this.#calm = 7; }
  /** Picó o ya lo sacaron: ahora lo dibuja la pesca. */
  hide(): void { this.#state = "hidden"; }
  flee(from: Vector3): void {
    this.#at.set(from.x, this.#at.y, from.z);
    const [hx, hz] = this.#haunt();
    this.#yaw = Math.hypot(hx - from.x, hz - from.z) > 1 ? Math.atan2(hx - from.x, hz - from.z) : this.#yaw;
    this.#state = "flee"; this.#calm = 1.8; this.#speed = 6; this.#shown = 1;
    const { level } = this.#waters(from.x, from.z);
    this.#drops.splash(from.x, from.z, 1, level);
    this.#waters(from.x, from.z).ripple(from.x, from.z, 1.6);
  }

  #haunt(): readonly [number, number] { return HAUNTS[this.#def?.id ?? ""] ?? [0, 0]; }

  /** `here` es quien anda ahora en las aguas de donde está el jugador; `bobber`, la boya si está en el agua. */
  update(dt: number, here: string | null, player: Vector3, bobber: Vector3 | null): void {
    this.#time += dt;
    if (this.#state !== "flee" && here !== (this.#def?.id ?? null) && this.#shown < 0.02) this.#enter(here);
    const def = this.#def;
    if (!def) { this.#mesh.visible = false; return; }
    const [hx, hz] = this.#haunt(), gone = here !== def.id && this.#state !== "flee";
    this.#calm = Math.max(0, this.#calm - dt);
    if (this.#calm === 0) { if (this.#state === "flee") this.#state = "hidden"; else if (this.#state === "wary") this.#state = "roam"; }
    // Quien esperaba la boya y ya no la tiene vuelve a rondar
    if (this.#state === "lured" && !bobber) this.#state = "roam";
    const visible = !gone && this.#state !== "hidden" && Math.hypot(player.x - hx, player.z - hz) < 75;
    this.#shown = damp(this.#shown, visible && this.#state !== "flee" ? 1 : 0, this.#state === "flee" ? 1.6 : 2.2, dt);
    this.#swim(dt, bobber);
    this.#rollOver(dt, def, visible);
    this.#mesh.visible = this.#shown > 0.02;
    if (this.#mesh.visible) this.#draw();
  }

  #enter(id: string | null): void {
    this.#def = legends.find((l) => l.id === id) ?? null;
    this.#body?.removeFromParent();
    this.#body = null;
    this.#shown = 0; this.#rolled = false; this.#roll = -1; this.#nextRoll = 3; this.#speed = ROAM_SPEED;
    const def = this.#def;
    if (!def) { this.#state = "hidden"; return; }
    const [x, z] = this.#haunt();
    this.#state = "roam";
    this.#length = fishLength(def.id, (def.weightKg[0] + def.weightKg[1]) / 2) * 1.12;
    this.#at.set(x + ROAM_RADIUS, 0, z);
    this.#mesh.material.color.copy(new Color(TINTS[def.id] ?? "#101a1c"));
    this.#body = new Mesh(fishGeometry(def.id), fishMaterial);
    this.#body.scale.setScalar(this.#length);
    this.#body.visible = false;
    this.#scene.add(this.#body);
  }

  #swim(dt: number, bobber: Vector3 | null): void {
    const [hx, hz] = this.#haunt(), a = this.#time * 0.21, at = this.#at;
    if (this.#state === "lured" && bobber) { const turn = this.#time * 0.9; this.#goal.set(bobber.x + Math.cos(turn) * 0.9, 0, bobber.z + Math.sin(turn) * 0.9); }
    else if (this.#state === "wary" && bobber) this.#goal.set(at.x * 2 - bobber.x, 0, at.z * 2 - bobber.z).lerp(new Vector3(hx, 0, hz), Math.min(1, Math.hypot(at.x - hx, at.z - hz) / 5));
    else this.#goal.set(hx + Math.cos(a) * ROAM_RADIUS, 0, hz + Math.sin(a * 1.7) * ROAM_RADIUS * 0.7);
    const dx = this.#goal.x - at.x, dz = this.#goal.z - at.z, left = Math.hypot(dx, dz), fleeing = this.#state === "flee";
    if (!fleeing && left > 0.1) { const turn = wrap(Math.atan2(dx, dz) - this.#yaw), most = (this.#state === "lured" ? 2 : 1.1) * dt; this.#yaw += MathUtils.clamp(turn, -most, most); }
    this.#speed = damp(this.#speed, fleeing ? 4.5 : this.#state === "lured" ? Math.min(1.7, 0.5 + left * 0.5) : ROAM_SPEED * Math.min(1.4, 0.5 + left * 0.4), 2, dt);
    at.x += Math.sin(this.#yaw) * this.#speed * dt; at.z += Math.cos(this.#yaw) * this.#speed * dt;
    at.y = this.#waters(at.x, at.z).level;
    this.#wake -= dt * this.#speed;
    if (this.#wake < 0 && this.#shown > 0.3 && (fleeing || this.#state === "lured")) { this.#wake = 0.8; this.#waters(at.x, at.z).ripple(at.x, at.z, fleeing ? 1 : 0.8); }
  }

  /** Cada tanto saca el lomo del agua: es lo que delata dónde anda. */
  #rollOver(dt: number, def: LegendDef, visible: boolean): void {
    const body = this.#body;
    if (!body) return;
    if (this.#roll < 0) {
      this.#nextRoll -= dt;
      body.visible = false;
      if (this.#nextRoll > 0 || !visible || this.#state !== "roam" || this.#shown < 0.8) return;
      this.#roll = 0;
      this.#break(0.55);
      this.onRoll(this.#at, !this.#rolled);
      this.#rolled = true;
    }
    this.#roll += dt / ROLL_SECONDS;
    if (this.#roll >= 1 || !visible) { this.#roll = -1; this.#nextRoll = 6 + ((this.#time * 7.3) % 5); body.visible = false; if (visible) this.#break(0.4); return; }
    const k = this.#roll, height = def.id === "machete" ? 0.09 : 0.13;
    body.visible = true;
    body.position.set(this.#at.x + Math.sin(this.#yaw) * (k - 0.5) * this.#length * 0.7, this.#at.y - 0.42 * this.#length * 0.5 + Math.sin(Math.PI * k) * (0.42 * 0.5 + height) * this.#length, this.#at.z + Math.cos(this.#yaw) * (k - 0.5) * this.#length * 0.7);
    // La boca del modelo mira a +X
    body.rotation.set(0, this.#yaw - Math.PI / 2, lerp(0.42, -0.5, smoothstep(k, 0, 1)), "YXZ");
  }

  #break(power: number): void {
    const { x, z } = this.#at, water = this.#waters(x, z), reach = this.#length * 0.4;
    water.ripple(x, z, 1.5);
    this.#drops.splash(x + Math.sin(this.#yaw) * reach, z + Math.cos(this.#yaw) * reach, power, water.level);
  }

  #draw(): void {
    const out = this.#points.array as Float32Array, fx = Math.sin(this.#yaw), fz = Math.cos(this.#yaw), beat = this.#time * (2.2 + this.#speed * 2.4), slim = this.#def?.id === "machete" ? 0.6 : 1;
    for (let i = 0; i < STATIONS; i++) {
      const t = i / (STATIONS - 1), along = (0.5 - t) * this.#length, bend = Math.sin(beat - t * 3.4) * 0.1 * this.#length * t ** 1.4;
      const wide = this.#length * slim * (0.2 * Math.sin(Math.PI * Math.min(1, t * 1.18) ** 0.75) + (t > 0.84 ? (t - 0.84) * 0.75 : 0.012));
      for (const [k, side] of [-1, 0, 1].entries()) {
        const off = bend + side * wide, j = (i * 3 + k) * 3;
        out[j] = this.#at.x + fx * along + fz * off; out[j + 1] = this.#at.y + 0.014; out[j + 2] = this.#at.z + fz * along - fx * off;
      }
    }
    this.#points.needsUpdate = true;
    this.#mesh.material.opacity = this.#shown * 0.62;
  }
}
