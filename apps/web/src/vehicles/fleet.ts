import { Euler, MathUtils, Quaternion, SpotLight, Vector3 } from "three";
import type { Object3D } from "three";
import { vehicles } from "@aqua/content";
import type { VehicleDef } from "@aqua/content";
import { performanceOf } from "@aqua/sim";
import type { TravelView, VehicleView } from "@aqua/sim";
import type { RidePose } from "../character/character.ts";
import type { Colliders } from "../world/colliders.ts";
import type { Place } from "../world/city.ts";
import { homeOf } from "../world/regions.ts";
import { surfaceAt } from "../world/surfaces.ts";
import { DETAIL_LAYER } from "../world/vegetation.ts";
import { Drive } from "./drive.ts";
import type { DriveInput, Engine } from "./drive.ts";
import { touchGround } from "../render/surface.ts";
import { Dust } from "./dust.ts";
import { cargoKey, cargoMesh, vehicleModel } from "./models.ts";
import type { VehicleModel } from "./models.ts";

/** De cuatro ruedas o más: no se ladea al estacionarse. */
export const isLarge = (id: string): boolean => id !== "bicycle" && id !== "motorcycle";
export const defOf = (id: string): VehicleDef | undefined => vehicles.find((v) => v.id === id);
const at = (o: Object3D): Vector3 => o.getWorldPosition(new Vector3());
const euler = new Euler(), quaternion = new Quaternion();

interface Unit { readonly id: string; readonly def: VehicleDef; readonly model: VehicleModel; readonly drive: Drive; key: string; placed: string; cargo: Object3D | null; forSale: boolean; /** Lo trae el chofer. */ out: boolean; /** Va camino a la capital: no se ve. */ away: boolean }

/** Todos los vehículos del jugador, y los que esperan comprador en la agencia. */
export class Fleet {
  readonly #units = new Map<string, Unit>();
  readonly #scene: Object3D;
  readonly #colliders: Colliders;
  readonly #display: Readonly<Record<string, Place>>;
  readonly dust: Dust;
  readonly #beam = new SpotLight("#ffe6b4", 0, 60, 0.46, 0.7, 1.25);
  #puffClock = 0;
  #shudder = 0;
  #time = 0;
  #driving: string | null = null;

  constructor(scene: Object3D, colliders: Colliders, display: Readonly<Record<string, Place>>) {
    this.#scene = scene; this.#colliders = colliders; this.#display = display;
    this.dust = new Dust(scene);
    scene.add(this.#beam, this.#beam.target);
  }

  #make(id: string, forSale: boolean): Unit | null {
    const def = defOf(id);
    if (!def) return null;
    const c = this.#colliders, model = vehicleModel(id), drive = new Drive(def, { floorAt: (x, z, y) => c.floorAt(x, z, y), blocksWheels: (x, y, z) => c.blocksWheels(x, y, z), push: (x, z, r) => c.push(x, z, r, id), surfaceAt });
    const unit: Unit = { id, def, model, drive, key: "", placed: "", cargo: null, forSale, out: false, away: false };
    model.root.traverse((o) => { o.layers.set(DETAIL_LAYER); });
    this.#scene.add(model.root);
    this.#units.set(id, unit);
    return unit;
  }

  /** Pone cada vehículo donde dicen las reglas y le acomoda la carga. */
  sync(travel: TravelView): void {
    for (const id of Object.keys(this.#display)) {
      const owned = travel.vehicles.some((v) => v.id === id), unit = this.#units.get(id) ?? this.#make(id, true);
      if (unit) unit.forSale = !owned;
      const spot = this.#display[id];
      if (unit && !owned && spot) this.#park(unit, spot, "venta");
    }
    for (const v of travel.vehicles) {
      const unit = this.#units.get(v.id) ?? this.#make(v.id, false);
      if (!unit) continue;
      if (unit.out !== (v.outWith !== null)) { unit.out = v.outWith !== null; unit.away = false; unit.placed = ""; if (!unit.out) unit.model.root.visible = true; }
      if (travel.driving !== v.id && !unit.out) { const spot = v.at ?? homeOf(v.base, v.id); this.#park(unit, spot, `${spot.x.toFixed(2)},${spot.z.toFixed(2)},${spot.yaw.toFixed(2)}`); }
      // En la portada nadie lo maneja todavía: espera donde se guardó la partida
      else if (unit.placed === "" && !unit.out && travel.place) this.#park(unit, travel.place, "viaje");
      const key = cargoKey(v.cargo);
      if (key !== unit.key) {
        unit.key = key;
        unit.cargo?.removeFromParent();
        unit.cargo = cargoMesh(v.id, v.cargo);
        if (unit.cargo) { unit.cargo.layers.set(DETAIL_LAYER); unit.model.cargo.add(unit.cargo); }
      }
    }
    this.#driving = travel.driving;
  }

  #park(unit: Unit, spot: Place, key: string): void {
    if (unit.placed === key) return;
    unit.placed = key;
    unit.drive.place(spot.x, spot.z, spot.yaw);
    const { lengthM, widthM } = unit.def.handling;
    this.#colliders.setMoving(unit.id, { x: spot.x, z: spot.z, yaw: spot.yaw, halfX: widthM / 2, halfZ: lengthM / 2, ...(isLarge(unit.id) ? { viewHeight: unit.drive.y + (unit.id === "pickup" ? 1.8 : 3) } : {}) });
    this.#pose(unit, 0);
    if (!isLarge(unit.id)) { unit.model.body.rotation.z = 0.12; for (const s of unit.model.steer) s.rotation.y = 0.35; }
  }

  drive(id: string): Drive | null { return this.#units.get(id)?.drive ?? null; }
  /** Dónde está, si se puede usar: el que anda con el chofer no cuenta. */
  position(id: string): Vector3 | null { const u = this.#units.get(id), d = u?.drive; return d && !u.out ? new Vector3(d.x, d.y, d.z) : null; }

  /** Vehículo propio más cercano. `reach` se mide desde la carrocería, no desde el centro. */
  nearest(x: number, z: number, reach: number): string | null {
    let best: string | null = null, far = reach;
    for (const u of this.#units.values()) {
      if (u.forSale || u.out) continue;
      const { drive } = u, dx = x - drive.x, dz = z - drive.z, c = Math.cos(drive.yaw), s = Math.sin(drive.yaw), d = Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - u.def.handling.widthM / 2), Math.max(0, Math.abs(dx * s + dz * c) - u.def.handling.lengthM / 2));
      if (d < far) { far = d; best = u.id; }
    }
    return best;
  }

  board(id: string): Drive | null {
    const unit = this.#units.get(id);
    if (!unit) return null;
    unit.placed = "manejando";
    this.#colliders.setMoving(id, null);
    unit.drive.travelled = unit.drive.offroad = 0;
    return unit.drive;
  }

  /** Dónde pisa quien se baja: a la izquierda, o donde haya lugar. */
  exit(id: string): Vector3 {
    const u = this.#units.get(id);
    if (!u) return new Vector3();
    const { drive } = u, out = u.def.handling.widthM / 2 + 0.62, wide = (out + 0.4) / out;
    // Con un paso de más junto a los grandes, para que la caja no tape la vista
    for (const [side, along] of [...(isLarge(id) ? [[wide, 0.2], [-wide, 0.2]] as const : []), [1, 0.2], [-1, 0.2], [1, -1], [-1, -1], [0, -(u.def.handling.lengthM / 2 + 0.7)], [0, u.def.handling.lengthM / 2 + 0.7]] as const) {
      const x = drive.x + Math.cos(drive.yaw) * out * side + Math.sin(drive.yaw) * along, z = drive.z - Math.sin(drive.yaw) * out * side + Math.cos(drive.yaw) * along, free = this.#colliders.push(x, z, 0.28);
      if (Math.hypot(free.x - x, free.z - z) < 0.05 && Math.abs(this.#colliders.floorAt(x, z, drive.y + 0.4) - drive.y) < 0.6 && !this.#colliders.blocksWheels(x, drive.y, z)) return new Vector3(x, 0, z);
    }
    return new Vector3(drive.x + Math.cos(drive.yaw) * out, 0, drive.z - Math.sin(drive.yaw) * out);
  }

  /** Mueve el que lleva el chofer hasta el punto de su ruta. */
  follow(id: string, { x, z, yaw, reverse }: Place & { readonly reverse: boolean }, dt: number): void {
    const u = this.#units.get(id);
    if (!u?.out) return;
    u.away = false;
    u.drive.follow(x, z, yaw, dt, reverse);
    const { lengthM, widthM } = u.def.handling, { drive } = u;
    this.#colliders.setMoving(id, { x, z, yaw, halfX: widthM / 2, halfZ: lengthM / 2 });
    this.#pose(u, dt);
    if (Math.abs(drive.speed) > 4 && u.model.root.visible && Math.random() < dt * 9) this.dust.puff(u.model.root.localToWorld(new Vector3((Math.random() - 0.5) * widthM * 0.8, 0.12, -u.model.wheelbase / 2)), (id === "bicycle" ? 0.13 : 0.24) * Math.min(1.4, Math.abs(drive.speed) / 9), "#b59a78", 0.26);
  }

  /** Salió rumbo a la capital: desaparece hasta que vuelva a seguir su ruta. */
  sendAway(id: string): void { const u = this.#units.get(id); if (u && !u.away) { u.away = true; u.model.root.visible = false; this.#colliders.setMoving(id, null); } }

  /** Avanza el vehículo que se maneja. */
  step(dt: number, view: VehicleView, input: DriveInput, engine: Engine): Drive | null {
    const u = this.#units.get(view.id);
    if (!u) return null;
    u.drive.update(dt, input, performanceOf(u.def, Math.min(1, view.cargoKg / view.capacityKg), view.condition), engine);
    if (u.drive.impact > 2) this.#shudder = Math.min(1, u.drive.impact / 9);
    this.#puffs(dt, u, input, view, engine);
    return u.drive;
  }

  #puffs(dt: number, u: Unit, input: DriveInput, view: VehicleView, engine: Engine): void {
    const { drive, model } = u, v = Math.abs(drive.speed);
    this.#puffClock -= dt;
    if (this.#puffClock > 0) return;
    const back = model.root.localToWorld(new Vector3((Math.random() - 0.5) * u.def.handling.widthM * 0.8, 0.12, -model.wheelbase / 2));
    if (drive.surface !== "paved" && v > 3) { this.#puffClock = 0.55 / v; this.dust.puff(back, (u.id === "bicycle" ? 0.13 : 0.3) * Math.min(1.5, v / 7), drive.surface === "dirt" ? "#b59a78" : "#8f8a62", 0.35); }
    else if (u.def.kmPerLiter !== null && engine === "running" && (input.throttle > 0 || view.condition < 0.35)) { this.#puffClock = view.condition < 0.35 ? 0.09 : 0.22; this.dust.puff(model.root.localToWorld(model.exhaust.clone()), view.condition < 0.35 ? 0.2 : 0.08, view.condition < 0.35 ? "#4d4b48" : "#a9a9a6", 0.5); }
    else this.#puffClock = 0.05;
  }

  #pose(u: Unit, dt: number): void {
    const { model, drive, def } = u, { root, body } = model;
    root.position.set(drive.x, drive.y, drive.z);
    root.quaternion.setFromEuler(euler.set(-drive.pitch, drive.yaw, drive.roll, "YXZ"));
    const buzz = this.#driving === u.id && def.kmPerLiter !== null ? Math.sin(this.#time * 57) * 0.0016 : 0;
    body.position.y = buzz + (this.#shudder > 0 && this.#driving === u.id ? Math.sin(this.#time * 40) * this.#shudder * 0.03 : 0);
    body.rotation.set(-drive.dive, 0, drive.lean);
    // Cada rueda gira lo que avanza; el volante, lo que pide la curva
    for (const w of model.wheels) w.mesh.rotation.x += (drive.speed * dt) / w.radius;
    const angle = drive.steer * MathUtils.lerp(0.55, 0.12, Math.min(1, Math.abs(drive.speed) / 14));
    for (const s of model.steer) s.rotation.y = angle;
    if (model.rider.crank && drive.speed > 0.2) { model.rider.crank.rotation.x += (drive.speed * dt) / 0.95; for (const f of model.rider.feet) f.rotation.x = -model.rider.crank.rotation.x; }
    root.updateMatrixWorld(true);
  }

  /** Dónde va el cuerpo de quien maneja. */
  ridePose(id: string, root: Object3D): RidePose | null {
    const u = this.#units.get(id);
    if (!u) return null;
    const { body, rider } = u.model;
    body.getWorldPosition(root.position);
    root.quaternion.copy(body.getWorldQuaternion(quaternion));
    return { hips: rider.hips, lean: rider.lean, turn: u.drive.steer, hands: [at(rider.hands[0]), at(rider.hands[1])], feet: [at(rider.feet[0]), at(rider.feet[1])] };
  }

  /** `dark` va de 0 a 1 y enciende los faros. */
  update(dt: number, camera: Vector3, dark: number): void {
    this.#time += dt;
    this.#shudder = Math.max(0, this.#shudder - dt * 2.5);
    for (const u of this.#units.values()) {
      const driven = u.id === this.#driving, on = (driven || (u.out && Math.abs(u.drive.speed) > 0.3)) && u.def.speedKmh > 0 ? Math.max(0.12, dark) : 0.04;
      u.model.root.visible = !u.away && Math.hypot(camera.x - u.drive.x, camera.z - u.drive.z) < 220;
      if (driven) this.#pose(u, dt);
      if (u.model.root.visible) touchGround(u.model.root.position, u.def.handling.widthM * 0.85);
      u.model.lamp.emissiveIntensity = on * 2.6;
      u.model.tail.emissiveIntensity = driven && u.drive.braking ? 2.4 : on * 0.9;
    }
    const u = this.#driving === null ? undefined : this.#units.get(this.#driving);
    this.#beam.intensity = MathUtils.damp(this.#beam.intensity, u ? dark * (u.id === "bicycle" ? 110 : u.id === "motorcycle" ? 320 : 480) : 0, 8, dt);
    if (u) { this.#beam.position.copy(u.model.root.localToWorld(u.model.headlight.clone())); this.#beam.target.position.copy(u.model.root.localToWorld(new Vector3(0, -0.2, 16))); }
    this.dust.update(dt);
  }
}
