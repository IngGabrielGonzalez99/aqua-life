import { MathUtils, Vector3 } from "three";
import type { Mesh, Object3D } from "three";
import type { CrewView, GameSnapshot, JobView, WorkerView } from "@aqua/sim";
import { Character } from "../character/character.ts";
import type { Grip, Stance } from "../character/character.ts";
import { angleDelta } from "../player/player.ts";
import type { Fleet } from "../vehicles/fleet.ts";
import { fromLocal } from "../world/buildings.ts";
import type { Colliders } from "../world/colliders.ts";
import type { FarmScene } from "../world/farm-view.ts";
import { fryBagModel } from "../world/farm-models.ts";
import { groundHeight } from "../world/heightfield.ts";
import { homeOf } from "../world/regions.ts";
import type { RegionPlace } from "../world/regions.ts";
import { DETAIL_LAYER } from "../world/vegetation.ts";
import { HaulRoute, UNLOADING } from "./haul-route.ts";
import { bucketModel, clipboardModel, netModel, noticeBoardModel, outfitOf, paperModel, probeModel } from "./looks.ts";
import { Pathing } from "./pathing.ts";
import type { Point } from "./pathing.ts";

const WALK = 1.75, HURRY = 4.2, FAR = 95, STILL_SECONDS = 1.6, BOARDING = 0.18, THROW_SECONDS = 0.95, THROW_AT = 0.55, THROW_EVERY = 3, JUMP_MINUTES = 40;

interface Station { readonly x: number; readonly z: number; readonly yaw: number; readonly stance: Stance; readonly tool: ToolId | null }
type ToolId = "net" | "probe" | "clipboard" | "bucket" | "fry";
const TOOLS: Readonly<Record<Exclude<ToolId, "fry">, { readonly make: () => Mesh; readonly grip: Grip }>> = { net: { make: netModel, grip: "pole" }, probe: { make: probeModel, grip: "pole" }, clipboard: { make: clipboardModel, grip: "board" }, bucket: { make: bucketModel, grip: "pail" } };

interface Body {
  readonly id: string; readonly look: string; readonly character: Character; readonly at: Vector3;
  yaw: number; speed: number; path: readonly Point[]; goal: string; stuck: number; tool: string; fresh: boolean; gone: boolean; clock: number; throws: number; poured: string;
  /** Avance del viaje que se está mostrando: persigue al real sin saltos. */
  trip: string; shown: number;
}

/** Personal visible de una granja: caminan a su tarea, la hacen con sus herramientas y el chofer sale a la carretera. */
export class CrewScene {
  readonly boardPoint: { readonly x: number; readonly z: number };
  readonly #place: RegionPlace;
  readonly #scene: Object3D;
  readonly #colliders: Colliders;
  readonly #farm: FarmScene;
  readonly #fleet: Fleet;
  readonly #paths: Pathing;
  readonly #bodies = new Map<string, Body>();
  readonly #routes = new Map<string, HaulRoute>();
  readonly #papers: readonly Mesh[];
  #minute = Number.NaN;
  onPellets: (at: Vector3) => void = () => undefined;

  constructor(scene: Object3D, ground: Object3D, place: RegionPlace, colliders: Colliders, farm: FarmScene, fleet: Fleet) {
    const BOARD = place.board;
    this.#place = place;
    this.boardPoint = fromLocal(BOARD, 0, 1.1);
    this.#scene = scene; this.#colliders = colliders; this.#farm = farm; this.#fleet = fleet;
    this.#paths = new Pathing(colliders, place.paths);
    const board = noticeBoardModel();
    board.position.set(BOARD.x, groundHeight(BOARD.x, BOARD.z) - 0.05, BOARD.z);
    board.rotation.y = BOARD.yaw;
    this.#papers = [-0.36, 0.06, 0.46].map((x, i) => { const p = paperModel(i); p.position.set(x, 1.36 + (i % 2) * 0.06, 0.048); p.rotation.z = [0.05, -0.04, 0.03][i] ?? 0; board.add(p); return p; });
    board.traverse((o) => { o.layers.set(DETAIL_LAYER); });
    ground.add(board);
    colliders.addBlock({ x: BOARD.x, z: BOARD.z, yaw: BOARD.yaw, halfX: 1.0, halfZ: 0.12 });
  }

  /** Trabajador más cercano al alcance de la voz. */
  nearest(x: number, z: number, reach: number): string | null {
    let best: string | null = null, far = reach;
    for (const b of this.#bodies.values()) { const d = Math.hypot(b.at.x - x, b.at.z - z); if (!b.gone && b.trip === "" && d < far) { far = d; best = b.id; } }
    return best;
  }
  position(id: string): Vector3 | null { const b = this.#bodies.get(id); return b && !b.gone ? b.at : null; }

  /** Para las pruebas: también cuando va en el vehículo o anda en la ciudad. */
  bodyAt(id: string): Vector3 | null { return this.#bodies.get(id)?.at ?? null; }
  yawOf(id: string): number { return this.#bodies.get(id)?.yaw ?? 0; }

  #sync(crew: CrewView): void {
    for (const [id, b] of this.#bodies) if (!crew.workers.some((w) => w.id === id && w.role === b.look)) { b.character.root.removeFromParent(); this.#colliders.setMoving(`persona-t${id}`, null); this.#bodies.delete(id); }
    for (const w of crew.workers) {
      if (this.#bodies.has(w.id)) continue;
      const character = new Character(outfitOf(w), false);
      character.root.traverse((o) => { o.layers.set(DETAIL_LAYER); });
      this.#scene.add(character.root);
      this.#bodies.set(w.id, { id: w.id, look: w.role, character, at: new Vector3(this.#place.gate.x, 0, this.#place.gate.z), yaw: this.#place.gate.yaw + Math.PI, speed: 0, path: [], goal: "", stuck: 0, tool: "", fresh: true, gone: true, clock: Math.random() * 3, throws: 0, poured: "", trip: "", shown: 0 });
    }
    this.#papers.forEach((p, i) => { p.visible = i < crew.board.length; });
  }

  #station(w: WorkerView, i: number, crew: CrewView): Station {
    const { gate, rest: spots } = this.#place, job = w.job, rest = spots[i % spots.length] ?? gate;
    if (!w.present) return { ...gate, stance: "free", tool: null };
    if (!job) return { ...rest, stance: "free", tool: null };
    const deck = job.siteId === null ? null : this.#farm.deckOf(job.siteId);
    if (deck) {
      // Si dos coinciden en la tarima, cada quien toma su lado
      const mates = crew.workers.filter((o) => o.present && o.job?.siteId === job.siteId), side = mates.length > 1 ? (mates.findIndex((o) => o.id === w.id) % 2 ? 0.42 : -0.42) : 0, at = { ...fromLocal(deck, side, 0.25), yaw: deck.yaw };
      switch (job.task) {
        case "feed": return { ...at, stance: "toss", tool: "bucket" };
        case "harvest": case "clean": return { ...at, stance: "sweep", tool: "net" };
        case "water": return { ...at, stance: "probe", tool: "probe" };
        case "stock": return { ...at, stance: job.progress < 0.8 ? "carry" : "free", tool: job.progress < 0.8 ? "fry" : null };
        default: return { ...at, stance: "note", tool: "clipboard" };
      }
    }
    if (job.task === "pack") return { ...this.#farm.packingSpot, stance: "counter", tool: null };
    const mate = job.withId === null ? undefined : this.#bodies.get(job.withId);
    if (mate && !mate.gone && mate.trip === "") {
      // Se pone a un lado de quien orienta, del lado de tierra
      const away = mate.yaw + Math.PI * 0.72, x = Math.round((mate.at.x + Math.sin(away) * 1.25) * 2) / 2, z = Math.round((mate.at.z + Math.cos(away) * 1.25) * 2) / 2;
      return { x, z, yaw: Math.atan2(mate.at.x - x, mate.at.z - z), stance: "note", tool: "clipboard" };
    }
    return { ...fromLocal({ ...this.#farm.shedPoint, yaw: this.#farm.place.shed.yaw }, 1.1, 0.2), yaw: this.#farm.place.shed.yaw + Math.PI + 0.5, stance: "note", tool: "clipboard" };
  }

  #hold(b: Body, tool: ToolId | null, speciesId: string): void {
    const key = tool === "fry" ? `fry|${speciesId}` : tool ?? "";
    if (key === b.tool) return;
    b.tool = key;
    b.character.setCarry(null); b.character.setTool(null);
    if (tool === null) return;
    const model = tool === "fry" ? fryBagModel(speciesId) : TOOLS[tool].make();
    model.traverse((o) => { o.layers.set(DETAIL_LAYER); });
    if (tool === "fry") { model.position.set(0, 0.14, 0.09); b.character.setCarry(model); } else b.character.setTool(model, TOOLS[tool].grip);
  }

  update(dt: number, s: GameSnapshot, crew: CrewView, player: Vector3, camera: Vector3): void {
    const minute = s.date.day * 1440 + s.date.hour * 60 + s.date.minute, jumped = !(Math.abs(minute - this.#minute) < JUMP_MINUTES);
    this.#minute = minute;
    this.#paths.update(dt);
    this.#sync(crew);
    crew.workers.forEach((w, i) => {
      const b = this.#bodies.get(w.id);
      if (!b) return;
      if (w.job?.task === "haul" && w.job.vehicleId !== null && w.job.leg !== null) { this.#haul(dt, b, w, w.job, w.job.vehicleId, w.job.leg, s, player, camera, jumped); return; }
      if (b.trip !== "") { const home = this.#fleet.exit(b.trip.split("|")[0] ?? ""); b.at.set(home.x, 0, home.z); b.trip = ""; b.goal = ""; b.character.root.rotation.set(0, b.yaw, 0); }
      this.#walk(dt, b, w, this.#station(w, i, crew), s, player, camera, jumped);
    });
  }

  #walk(dt: number, b: Body, w: WorkerView, to: Station, s: GameSnapshot, player: Vector3, camera: Vector3, jumped: boolean): void {
    const { root } = b.character, id = `persona-t${b.id}`, unseen = Math.hypot(camera.x - this.#place.center.x, camera.z - this.#place.center.z) > FAR;
    this.#hold(b, w.job && w.present ? to.tool : null, w.job?.siteId ? this.#fryFor(s, w.job.siteId) : this.#place.id === "highlands" ? "trout" : "tilapia");
    // Tras dormir, cargar o estar lejos no hay camino que mostrar: ya está en su sitio
    if (b.fresh || jumped || unseen) { b.at.set(to.x, this.#colliders.floorAt(to.x, to.z), to.z); b.yaw = to.yaw; b.speed = 0; b.path = []; b.goal = `${to.x.toFixed(1)},${to.z.toFixed(1)}`; b.gone = !w.present; b.fresh = false; }
    else if (w.present) b.gone = false;
    if (b.gone) { root.visible = false; this.#colliders.setMoving(id, null); return; }

    const goal = `${to.x.toFixed(1)},${to.z.toFixed(1)}`;
    if (goal !== b.goal) { b.goal = goal; b.path = this.#paths.find(b.at, to); b.stuck = 0; }
    const next = b.path[0], end = Math.hypot(to.x - b.at.x, to.z - b.at.z), near = Math.hypot(player.x - b.at.x, player.z - b.at.z);
    if (next && Math.hypot(next.x - b.at.x, next.z - b.at.z) < (b.path.length > 1 ? 0.35 : 0.12)) b.path = b.path.slice(1);
    const heading = b.path[0], hurry = Math.min(HURRY, WALK * (1 + (s.speed - 1) * 0.55)), dx = heading ? heading.x - b.at.x : 0, dz = heading ? heading.z - b.at.z : 0;
    // Cede el paso al jugador que tiene enfrente
    const facing = (player.x - b.at.x) * Math.sin(b.yaw) + (player.z - b.at.z) * Math.cos(b.yaw), yields = near < 0.95 && facing > 0 && b.stuck < STILL_SECONDS, pace = heading && !yields ? Math.min(hurry, 0.5 + end * 2.2) : 0;
    b.speed = MathUtils.damp(b.speed, pace, 8, dt);
    const talk = !heading && near < 2.4 && to.stance === "free", yaw = heading ? Math.atan2(dx, dz) : talk ? Math.atan2(player.x - b.at.x, player.z - b.at.z) : to.yaw;
    b.yaw += angleDelta(b.yaw, yaw) * (1 - Math.exp(-(heading ? 9 : 5) * dt));
    if (heading && dt > 0) {
      const left = Math.hypot(dx, dz), step = Math.min(left, b.speed * dt), x = b.at.x + (dx / Math.max(1e-4, left)) * step, z = b.at.z + (dz / Math.max(1e-4, left)) * step;
      // Si algo le cierra el paso demasiado tiempo, lo rodea por donde pueda
      const free = b.stuck > STILL_SECONDS * 1.6 ? { x, z } : this.#colliders.push(x, z, 0.24, id), gained = left - Math.hypot(heading.x - free.x, heading.z - free.z);
      b.stuck = gained < step * 0.3 ? b.stuck + dt : Math.max(0, b.stuck - dt * 2);
      if (b.stuck > STILL_SECONDS && b.stuck - dt <= STILL_SECONDS) b.path = this.#paths.find(b.at, to);
      b.at.x = free.x; b.at.z = free.z;
    }
    b.at.y = MathUtils.damp(b.at.y, this.#colliders.floorAt(b.at.x, b.at.z, b.at.y + 0.5), 14, dt);
    if (!w.present && end < 1.2) { b.gone = true; root.visible = false; this.#colliders.setMoving(id, null); return; }
    this.#colliders.setMoving(id, { x: b.at.x, z: b.at.z, yaw: 0, halfX: 0.17, halfZ: 0.17 });
    root.position.copy(b.at); root.rotation.set(0, b.yaw, 0);
    root.visible = Math.hypot(camera.x - b.at.x, camera.z - b.at.z) < 80;
    if (!root.visible) return;

    const working = !heading, stance: Stance = to.stance === "carry" ? "carry" : working ? to.stance : "free";
    b.clock += dt;
    let effort = 0, shown = stance;
    if (stance === "toss") {
      // Dos puñados y una pausa para mirar cómo comen
      const turn = Math.floor(b.clock / THROW_SECONDS);
      effort = (b.clock / THROW_SECONDS) % 1;
      if (turn % THROW_EVERY === THROW_EVERY - 1) shown = "free";
      else if (effort > THROW_AT && b.throws !== turn && w.job?.siteId) { b.throws = turn; this.#farm.toss(w.job.siteId, b.character.handPosition(), 9); this.onPellets(b.at); }
    }
    const { job } = w;
    if (job?.task === "stock" && job.siteId && working && job.progress >= 0.8) { const key = `${job.siteId}|${s.date.day}`; if (b.poured !== key) { b.poured = key; this.#farm.pour(job.siteId); } }
    b.character.update(dt, { speed: b.speed, stance: shown, effort, pulling: false, lineDirection: null, floorAt: (x, z, y) => this.#colliders.floorAt(x, z, y) });
  }

  #fryFor(s: GameSnapshot, siteId: string): string { const highland = this.#place.id === "highlands", plan = (highland ? s.sierra.crew : s.crew).orders.restock[siteId]; return plan && plan !== "same" && plan !== "none" ? plan : highland ? "trout" : "tilapia"; }

  #haul(dt: number, b: Body, w: WorkerView, job: JobView, vehicleId: string, leg: "out" | "city" | "back", s: GameSnapshot, player: Vector3, camera: Vector3, jumped: boolean): void {
    const { character } = b, { root } = character, key = `${vehicleId}|${leg}`, floorAt = (x: number, z: number, y: number): number => this.#colliders.floorAt(x, z, y), idle = { speed: 0, effort: 0, pulling: false, lineDirection: null, floorAt } as const;
    if (b.trip !== key) { b.trip = key; b.shown = jumped || b.fresh ? job.progress : 0; }
    const path = `${vehicleId}|${String(job.detour)}|${String(job.capital)}`;
    let route = this.#routes.get(path);
    if (!route) { route = new HaulRoute(homeOf(this.#place.id, vehicleId), this.#place.id, job.detour, job.capital); this.#routes.set(path, route); }
    if (leg === "out" && b.shown < BOARDING && !jumped && !b.fresh) {
      this.#fleet.follow(vehicleId, route.at(leg, 0), dt);
      b.shown = Math.min(job.progress, b.shown + (dt * Math.max(1, s.speed) * 1.2) / 45);
      const door = this.#fleet.exit(vehicleId);
      this.#walk(dt, b, w, { x: door.x, z: door.z, yaw: b.yaw, stance: "free", tool: null }, s, player, camera, false);
      return;
    }
    this.#colliders.setMoving(`persona-t${b.id}`, null);
    this.#hold(b, null, "");
    b.fresh = false; b.gone = leg === "city";
    if (leg === "city" && job.capital) { this.#fleet.sendAway(vehicleId); root.visible = false; return; }
    if (leg === "city") {
      this.#fleet.follow(vehicleId, { ...UNLOADING, reverse: false }, dt);
      const side = { x: UNLOADING.x + 3.1, z: UNLOADING.z - 1.5 };
      root.position.set(side.x, floorAt(side.x, side.z, 50), side.z); root.rotation.set(0, Math.PI + 0.4, 0);
      b.at.copy(root.position); b.yaw = root.rotation.y;
      root.visible = Math.hypot(camera.x - root.position.x, camera.z - root.position.z) < 80;
      if (root.visible) character.update(dt, { ...idle, stance: "free" });
      return;
    }
    // Los primeros minutos son para subirse y arrancar; si alguien cruza el camino, espera
    const spot = route.at(leg, leg === "out" ? (b.shown - BOARDING) / (1 - BOARDING) : b.shown), ahead = (player.x - spot.x) * Math.sin(spot.yaw) + (player.z - spot.z) * Math.cos(spot.yaw), aside = Math.abs((player.x - spot.x) * Math.cos(spot.yaw) - (player.z - spot.z) * Math.sin(spot.yaw)), blocked = !spot.reverse && ahead > 0 && ahead < 7.5 && aside < 1.8;
    if (jumped || Math.abs(job.progress - b.shown) > 0.4) b.shown = job.progress;
    else if (!blocked) b.shown += MathUtils.clamp(job.progress - b.shown, 0, (dt * Math.max(1, s.speed) * 1.6) / 45);
    this.#fleet.follow(vehicleId, route.at(leg, leg === "out" ? (b.shown - BOARDING) / (1 - BOARDING) : b.shown), dt);
    const ride = this.#fleet.ridePose(vehicleId, root);
    root.visible = Math.hypot(camera.x - spot.x, camera.z - spot.z) < 160;
    b.at.set(spot.x, root.position.y, spot.z); b.yaw = spot.yaw;
    if (ride && root.visible) character.update(dt, { ...idle, stance: "ride", ride });
  }
}
