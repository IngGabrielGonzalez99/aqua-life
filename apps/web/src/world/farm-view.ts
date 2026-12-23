import { BoxGeometry, Group, InstancedMesh, MathUtils, Object3D, Vector3 } from "three";
import type { Mesh, Object3D as Root } from "three";
import { species } from "@aqua/content";
import type { RegionId } from "@aqua/content";
import type { FarmView as FarmState, PondView, UpgradeView } from "@aqua/sim";
import type { Droplets } from "../render/droplets.ts";
import { matteMaterial, paint } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";
import type { Sky } from "../render/sky.ts";
import { crateKind, kindOf } from "../vehicles/models.ts";
import { fromLocal } from "./buildings.ts";
import type { Colliders } from "./colliders.ts";
import { aeratorModel, coldRoomModel, crateGeometry, deckModel, feederModel, sackGeometry, shedModel, shoreModel, plantModel, siloModel, stakesModel, truckModel, worksModel } from "./farm-models.ts";
import { CanalScene } from "./canal-scene.ts";
import { CANAL_SITES, COLD_ROOM, groundHeight, nearestSite, PLANT, pondLevel, setDug, SHED, SILO, SITES, siteShape, TRUCK } from "./heightfield.ts";
import type { Site } from "./heightfield.ts";
import { PondFish } from "./pond-fish.ts";
import { PondWater } from "./pond-water.ts";
import { Dust } from "../vehicles/dust.ts";
import { SIERRA_COLD, SIERRA_SHED, SMOKEHOUSE } from "./sierra-layout.ts";
import { smokehouseModel } from "./sierra-models.ts";
import type { SiteScene, Spot3 } from "./site-scene.ts";
import type { Terrain } from "./terrain.ts";
import { DETAIL_LAYER } from "./vegetation.ts";
import type { Vegetation } from "./vegetation.ts";

const PELLETS = 90, SACKS = 12, CRATES = 18, CRATE_KG = 20, FILL_FROM = 0.72, FAR = 70;
const { clamp, smoothstep } = MathUtils;
/** Por dónde se llega a cada estanque: ahí van la tarima y el comedero. */
const ACCESS: Readonly<Record<string, number>> = { site_old: 2.35, site_north: 2.25, site_east: 2.6, site_south: -2.2, site_plain: -0.9 };

/** La granja queda tierra adentro y no se refleja en el lago: no hace falta dibujarla dos veces. */
const skipReflection = (object: Object3D): void => { object.traverse((o) => { o.layers.set(DETAIL_LAYER); }); };

interface Pellet { readonly at: Vector3; readonly velocity: Vector3; flying: boolean; readonly site: Site }

/** Todo lo que un terreno muestra según su estado: estacas, obra, agua, peces y equipo. */
class PondScene implements SiteScene {
  readonly site: Site;
  readonly level: number;
  readonly water: PondWater;
  readonly deckAt: { readonly x: number; readonly z: number; readonly yaw: number };
  fish: PondFish | null = null;
  readonly #root = new Group();
  readonly #stakes: Mesh;
  readonly #works: Mesh;
  readonly #shore: Mesh;
  readonly #deck: Mesh;
  readonly #aerator = aeratorModel();
  readonly #feeder = feederModel();
  readonly #drops: Droplets;
  readonly #terrain: Terrain;
  readonly #vegetation: Vegetation;
  readonly feederAt: Vector3;
  #dug = -1;
  #fill = 0;
  #shownDirt = 0;
  #spin = 0;
  #churn = 0;
  #pour = 0;
  #flooded = false;

  constructor(scene: Root, site: Site, drops: Droplets, terrain: Terrain, vegetation: Vegetation) {
    this.site = site; this.#drops = drops; this.#terrain = terrain; this.#vegetation = vegetation;
    this.level = pondLevel(site);
    this.water = new PondWater(site);
    this.water.mesh.position.set(site.x, this.level, site.z);
    const a = ACCESS[site.id] ?? 0, at = (angle: number, q: number): { x: number; z: number } => { const x = Math.cos(angle) * site.rx, z = Math.sin(angle) * site.rz, k = q / siteShape(site, site.x + x, site.z + z); return { x: site.x + x * k, z: site.z + z * k }; };
    const deck = at(a, 0.93), feeder = at(a + 0.75, 1.12), works = at(a - 0.8, 1.32), inside = at(a + 0.75, 0.62);
    const yaw = Math.atan2(site.x - deck.x, site.z - deck.z);
    this.deckAt = { ...deck, yaw };
    this.#stakes = stakesModel(Array.from({ length: 10 }, (_, i) => { const p = at((i / 10) * Math.PI * 2, 1.05); return [p.x, groundHeight(p.x, p.z), p.z] as const; }));
    // La orilla queda a la altura del agua, entre el talud y la superficie
    this.#shore = shoreModel((angle, q) => { const p = at(angle, q); return [p.x, this.level + 0.02 + Math.max(0, q - 0.93) * 2.4, p.z]; }, a);
    this.#deck = deckModel();
    this.#deck.position.set(deck.x, site.rim + 0.06, deck.z);
    this.#deck.rotation.y = yaw;
    this.#works = worksModel();
    this.#works.position.set(works.x, groundHeight(works.x, works.z), works.z);
    this.#works.rotation.y = a;
    this.#feeder.group.position.set(feeder.x, site.rim - 0.03, feeder.z);
    this.#feeder.group.rotation.y = Math.atan2(feeder.x - site.x, feeder.z - site.z);
    this.feederAt = new Vector3(inside.x, this.level, inside.z);
    this.#aerator.group.position.set(site.x + site.rx * 0.18, this.level, site.z - site.rz * 0.12);
    this.#aerator.group.rotation.y = a;
    this.#root.add(this.#stakes, this.#deck, this.#shore, this.#works, this.#feeder.group, this.#aerator.group, this.water.mesh);
    skipReflection(this.#root);
    scene.add(this.#root);
  }

  /** Esculpe el terreno si cambió la obra. Devuelve `true` cuando el suelo es otro. */
  shape(view: PondView, colliders: Colliders): void {
    const progress = view.phase === "wild" ? 0 : view.phase === "building" ? view.progress : 1, dug = Math.round(smoothstep(progress, 0, FILL_FROM) * 24) / 24;
    this.#fill = smoothstep(progress, FILL_FROM, 1);
    this.#stakes.visible = view.phase === "wild" || (view.phase === "building" && dug < 0.3);
    this.#works.visible = view.phase === "building";
    this.#deck.visible = this.#shore.visible = view.phase === "ready";
    if (dug !== this.#dug) {
      this.#dug = dug;
      setDug(this.site.id, dug);
      this.#terrain.reshape(this.site);
      this.#vegetation.clearSite(this.site.id, dug > 0);
    }
    const flooded = this.#fill > 0.2;
    if (flooded !== this.#flooded) { this.#flooded = flooded; colliders.setFlooded(this.site.id, flooded); }
  }

  /** Abre la válvula un momento. */
  pour(): void { this.#pour = 5; }

  update(dt: number, time: number, view: PondView, sky: Sky, food: Vector3 | null, player: Vector3): void {
    const ready = view.phase === "ready" ? view : null, { site, level } = this;
    const near = Math.hypot(player.x - site.x, player.z - site.z) < FAR;
    this.water.mesh.visible = this.#fill > 0.01;
    this.#shownDirt = MathUtils.damp(this.#shownDirt, ready?.water.pollution ?? 0.1, 1.4, dt);
    // Mientras se llena, el nivel sube desde el fondo
    const height = level - (1 - this.#fill) * 1.1;
    this.water.mesh.position.y = height;
    if (this.water.mesh.visible) this.water.update(time, sky, sky.wind, sky.rain, this.#shownDirt, 1.12 - 0.42 * (1 - this.#fill));

    this.#aerator.group.visible = ready?.aerator ?? false;
    if (ready?.aerator) {
      this.#spin -= dt * 7;
      this.#aerator.wheel.rotation.z = this.#spin;
      this.#aerator.group.position.y = level + Math.sin(time * 2.3) * 0.012;
      this.#churn -= dt;
      if (this.#churn < 0 && near) { this.#churn = 0.22; const side = Math.random() < 0.5 ? -0.57 : 0.57, p = fromLocal({ x: this.#aerator.group.position.x, z: this.#aerator.group.position.z, yaw: this.#aerator.group.rotation.y }, 0.3, side); this.#drops.splash(p.x, p.z, 0.02, level); this.water.ripple(p.x, p.z, 0.7); }
    }
    this.#feeder.group.visible = ready?.feeder != null;
    if (ready?.feeder) this.#feeder.level.scale.y = Math.max(0.02, ready.feeder.kg / 60);
    if (this.#pour > 0) { this.#pour -= dt; const p = fromLocal(this.deckAt, -1.15, 0.85); if (Math.random() < dt * 14) { this.#drops.splash(p.x, p.z, 0.12, level); this.water.ripple(p.x, p.z, 0.9); } }

    const lot = ready?.lot ?? null, wanted = lot?.speciesId ?? (ready !== null && ready.dead > 0 ? this.fish?.speciesId ?? null : null);
    if ((this.fish?.speciesId ?? null) !== wanted) {
      this.fish?.dispose();
      this.fish = wanted === null ? null : new PondFish(site, wanted);
      if (this.fish) { this.#root.add(this.fish.mesh, this.fish.dead); skipReflection(this.fish.mesh); skipReflection(this.fish.dead); this.fish.onSurface = (x, z, power) => { this.water.ripple(x, z, 0.4 + power * 1.4); if (power > 0.12) this.#drops.splash(x, z, power * 0.5, level); this.onSplash?.(x, z, power); }; }
    }
    if (this.fish) {
      this.fish.mesh.visible = this.fish.dead.visible = near;
      const { shape } = nearestSite(player.x, player.z), close = siteShape(site, player.x, player.z) < 1.5 && shape < 1.5;
      if (near) this.fish.update(dt, lot, ready?.dead ?? 0, { food, visitor: close ? player : null, o2: ready?.water.o2 ?? 6, comfortO2: species.find((s) => s.id === wanted)?.farm?.o2.comfort ?? 4 });
    }
  }
  onSplash: ((x: number, z: number, power: number) => void) | null = null;
}

interface Upgrade { readonly id: string; readonly model: () => Mesh; readonly at: Spot3; readonly halfX: number; readonly halfZ: number; readonly top: number; /** Aquí se guarda la cosecha cuando existe. */ readonly cold?: boolean }
/** Dónde queda cada cosa en una granja. */
export interface FarmPlace {
  readonly id: RegionId;
  readonly sites: readonly Site[];
  readonly scene: (root: Root, site: Site, drops: Droplets) => SiteScene;
  readonly shed: Spot3;
  readonly upgrades: readonly Upgrade[];
}
export const VALLEY_FARM = (terrain: Terrain, vegetation: Vegetation): FarmPlace => ({
  id: "valley", sites: SITES, shed: SHED, scene: (root, site, drops) => new PondScene(root, site, drops, terrain, vegetation),
  upgrades: [
    { id: "coldroom", model: coldRoomModel, at: COLD_ROOM, halfX: 2.0, halfZ: 1.45, top: 2.8, cold: true },
    { id: "silo", model: siloModel, at: SILO, halfX: 1.05, halfZ: 1.05, top: 4.6 },
    { id: "plant", model: plantModel, at: PLANT, halfX: 4.1, halfZ: 2.7, top: 3.4 },
  ],
});
export const SIERRA_FARM: FarmPlace = {
  id: "highlands", sites: CANAL_SITES, shed: SIERRA_SHED, scene: (root, site, drops) => new CanalScene(root, site, drops),
  upgrades: [
    { id: "sierra_cold", model: coldRoomModel, at: SIERRA_COLD, halfX: 2.0, halfZ: 1.45, top: 2.8, cold: true },
    { id: "smokehouse", model: smokehouseModel, at: SMOKEHOUSE, halfX: 1.9, halfZ: 1.3, top: 3 },
  ],
};

/** Boca de la chimenea, en medidas del modelo. */
const CHIMNEY = new Vector3(-0.6, 4.95, -0.5);

/** Granja completa: estanques o canales, bodega con lo que hay guardado, cajas de cosecha y mejoras. */
export class FarmScene {
  readonly place: FarmPlace;
  readonly shedPoint: { readonly x: number; readonly z: number };
  onSplash: (x: number, z: number, power: number) => void = () => undefined;
  readonly #ponds: readonly SiteScene[];
  readonly #colliders: Colliders;
  readonly #sacks = new InstancedMesh(sackGeometry(), matteMaterial, SACKS);
  readonly #crates = new Map<string, InstancedMesh>();
  readonly #crateRoot = new Group();
  readonly #coldCrates = new Group();
  readonly #upgrades: readonly { readonly def: Upgrade; readonly model: Mesh; readonly works: Mesh }[];
  readonly #spareAerator = aeratorModel().group;
  readonly #spareFeeder = feederModel().group;
  readonly #pelletMesh = new InstancedMesh(paint(new BoxGeometry(0.022, 0.014, 0.022), PAL.leather, 0.2), matteMaterial, PELLETS);
  readonly #pellets: Pellet[] = [];
  readonly #served = new Map<string, number>();
  /** Alimento que un trabajador ya arrojó y las reglas aún no cuentan: segundos que sigue a la vista. */
  readonly #promised = new Map<string, number>();
  readonly #dummy = new Object3D();
  /** Humo del ahumadero mientras trabaja. */
  readonly #smoke: Dust | null;
  #smokeClock = 0;
  #crateHome = this.#crateRoot;

  constructor(scene: Root, place: FarmPlace, colliders: Colliders, drops: Droplets) {
    this.place = place; this.#colliders = colliders;
    const { shed: at } = place;
    this.shedPoint = fromLocal(at, 0, 1.75);
    this.#ponds = place.sites.map((site) => place.scene(scene, site, drops));
    for (const pond of this.#ponds) {
      pond.onSplash = (x, z, power) => { this.onSplash(x, z, power); };
      if (!pond.site.canal) colliders.addPlatform({ ...pond.deckAt, halfX: 0.75, halfZ: 1.05, top: pond.site.rim + 0.09 });
    }
    const y = groundHeight(at.x, at.z), shed = shedModel(), local = new Group();
    local.position.set(at.x, y - 0.03, at.z);
    local.rotation.y = at.yaw;
    this.#sacks.castShadow = this.#sacks.receiveShadow = true;
    this.#sacks.frustumCulled = false;
    for (let i = 0; i < SACKS; i++) {
      // Dos tarimas con tres camas de dos costales cruzados
      const layer = Math.floor(i / 4), pallet = Math.floor((i % 4) / 2), k = i % 2;
      this.#dummy.position.set(-0.95 + pallet * 1.3, 0.18 + layer * 0.195, layer % 2 ? -0.2 + (k - 0.5) * 0.02 : -0.4 + k * 0.42);
      this.#dummy.rotation.y = layer % 2 ? Math.PI / 2 : (i % 3) * 0.05;
      if (layer % 2) this.#dummy.position.x += (k - 0.5) * 0.44;
      this.#dummy.updateMatrix();
      this.#sacks.setMatrixAt(i, this.#dummy.matrix);
    }
    this.#crateRoot.position.set(-2.55, 0.03, 0.6);
    this.#spareAerator.position.set(2.8, 0.12, -0.45);
    this.#spareAerator.rotation.y = 1.3;
    this.#spareFeeder.position.set(2.5, 0.1, -1.75);
    local.add(shed, this.#sacks, this.#crateRoot, this.#spareAerator, this.#spareFeeder);
    scene.add(local);
    colliders.addBlock({ ...fromLocal(at, 0, -0.3), yaw: at.yaw, halfX: 1.85, halfZ: 0.95, viewHeight: y + 2.6 });
    const put = (model: Mesh, spot: Spot3): Mesh => { model.position.set(spot.x, groundHeight(spot.x, spot.z) - 0.03, spot.z); model.rotation.y = spot.yaw; model.visible = false; scene.add(model); return model; };
    this.#upgrades = place.upgrades.map((def) => ({ def, model: put(def.model(), def.at), works: put(worksModel(), def.at) }));
    this.#coldCrates.position.set(0.72, 0.19, 0.55);
    this.#upgrades.find((u) => u.def.cold)?.model.add(this.#coldCrates);
    this.#smoke = place.upgrades.some((u) => u.id === "smokehouse") ? new Dust(scene) : null;
    this.#pelletMesh.frustumCulled = false;
    this.#pelletMesh.count = 0;
    skipReflection(this.#pelletMesh);
    scene.add(this.#pelletMesh);
  }

  #pond(siteId: string): SiteScene | undefined { return this.#ponds.find((p) => p.site.id === siteId); }

  /** Si el agua llegó mientras el jugador estaba dentro, lo saca a la orilla. */
  pushOut(player: Vector3): void {
    const { site, shape } = nearestSite(player.x, player.z);
    if (site === null || shape >= 1.02 || !this.#colliders.isFlooded(site.id) || this.#colliders.platformAt(player.x, player.z)) return;
    const k = 1.12 / Math.max(0.05, shape), dx = shape < 0.05 ? site.rx : (player.x - site.x) * k, dz = shape < 0.05 ? 0 : (player.z - site.z) * k;
    player.set(site.x + dx, player.y, site.z + dz);
  }

  /** Terreno junto al que está el jugador, si hay alguno. */
  siteNear(x: number, z: number, yaw: number): string | null {
    let best: string | null = null, score = Number.POSITIVE_INFINITY;
    for (const { site } of this.#ponds) {
      // En un canal se mide al muro, no al centro
      const q = site.canal ? 0.9 + Math.hypot(Math.max(0, Math.abs(x - site.x) - site.rx - 0.3), Math.max(0, Math.abs(z - site.z) - site.rz)) * 0.32 : siteShape(site, x, z), dx = site.x - x, dz = site.z - z;
      // Entre dos orillas cercanas gana la que se está mirando
      const s = q - (0.4 * (dx * Math.sin(yaw) + dz * Math.cos(yaw))) / Math.max(0.1, Math.hypot(dx, dz));
      if (q < 1.5 && s < score) { score = s; best = site.id; }
    }
    return best;
  }
  /** Tarima desde la que se trabaja un estanque. */
  deckOf(siteId: string): { readonly x: number; readonly z: number; readonly yaw: number } | null { return this.#pond(siteId)?.deckAt ?? null; }
  /** Frente a las cajas de la cosecha: junto a la bodega o en el cuarto frío. */
  get packingSpot(): { readonly x: number; readonly z: number; readonly yaw: number } {
    const cold = this.place.upgrades.find((u) => u.cold)?.at, { shed } = this.place;
    return cold && this.#crateHome === this.#coldCrates ? { ...fromLocal(cold, 0.72, 2.05), yaw: cold.yaw + Math.PI } : { ...fromLocal(shed, -2.95, 1.45), yaw: shed.yaw + Math.PI };
  }
  /** Frente a la puerta de una mejora. */
  upgradePoint(id: string): { readonly x: number; readonly z: number } | null { const at = this.place.upgrades.find((u) => u.id === id); return at ? fromLocal(at.at, 0, at.halfZ + 1) : null; }
  center(siteId: string): { x: number; z: number } | null { return this.#pond(siteId)?.site ?? null; }
  /** Hacia dónde se arroja el alimento desde donde está el jugador: en un canal, justo enfrente. */
  aim(siteId: string, from: { x: number; z: number }): { x: number; z: number } | null { const site = this.#pond(siteId)?.site; return site?.canal ? { x: clamp(from.x, site.x - site.rx + 0.8, site.x + site.rx - 0.8), z: site.z } : site ?? null; }
  pour(siteId: string): void { this.#pond(siteId)?.pour(); }

  /** Un puñado de alimento sale de la mano y cae al agua. */
  toss(siteId: string, hand: Vector3, promised = 0): void {
    const pond = this.#pond(siteId);
    if (!pond) return;
    if (promised > 0) this.#promised.set(siteId, promised);
    const { site } = pond, to = this.aim(siteId, hand) ?? site, spread = site.canal ? 0.75 : 1, dx = to.x - hand.x, dz = to.z - hand.z, far = Math.hypot(dx, dz), reach = Math.min(far, 2.7), tx = hand.x + (dx / far) * reach, tz = hand.z + (dz / far) * reach;
    for (let i = 0; i < 22; i++) {
      if (this.#pellets.length >= PELLETS) this.#pellets.shift();
      const x = tx + (Math.random() - 0.5) * 1.3, z = tz + (Math.random() - 0.5) * 1.1 * spread, time = 0.5 + Math.random() * 0.22;
      this.#pellets.push({ at: hand.clone(), velocity: new Vector3((x - hand.x) / time, (pond.level - hand.y) / time + 4.9 * time, (z - hand.z) / time), flying: true, site });
    }
  }

  #updatePellets(dt: number, farm: FarmState): ReadonlyMap<string, Vector3> {
    const food = new Map<string, Vector3>();
    for (const view of farm.ponds) {
      const feedKg = view.phase === "ready" ? view.feedKg : 0, pond = this.#pond(view.siteId), served = Math.max(this.#served.get(view.siteId) ?? 0, feedKg);
      if (!pond) continue;
      this.#served.set(view.siteId, feedKg <= 0 ? 0 : served);
      const promise = (this.#promised.get(view.siteId) ?? 0) - dt;
      if (promise > 0) this.#promised.set(view.siteId, promise); else this.#promised.delete(view.siteId);
      const mine = this.#pellets.filter((p) => p.site.id === view.siteId), floating = mine.filter((p) => !p.flying), wanted = served > 0 ? Math.ceil((feedKg / served) * 34) : 0;
      // Al comerlo desaparece el grano; si lo sirvió el comedero o se cargó la partida, aparece junto a él
      if (floating.length > wanted && promise > 0) { /* aún no se la comen: el puñado acaba de caer */ }
      else if (floating.length > wanted) { const gone = floating[Math.floor(Math.random() * floating.length)]; if (gone && (wanted === 0 || Math.random() < dt * 14)) this.#pellets.splice(this.#pellets.indexOf(gone), 1); }
      else if (mine.length < wanted && this.#pellets.length < PELLETS && Math.random() < dt * 40) this.#pellets.push({ at: pond.feederAt.clone().add(new Vector3((Math.random() - 0.5) * 1.4, 0, (Math.random() - 0.5) * 1.2)), velocity: new Vector3(), flying: false, site: pond.site });
      if (floating.length > 0) { const mean = new Vector3(); for (const p of floating) mean.add(p.at); food.set(view.siteId, mean.divideScalar(floating.length)); }
    }
    this.#pellets.forEach((p, i) => {
      const level = pondLevel(p.site);
      if (p.flying) {
        p.velocity.y -= 9.8 * dt;
        p.at.addScaledVector(p.velocity, dt);
        if (p.at.y <= level) { p.at.y = level; p.flying = false; if (Math.random() < 0.25) { this.#pond(p.site.id)?.water.ripple(p.at.x, p.at.z, 0.35); this.onSplash(p.at.x, p.at.z, 0.02); } }
      }
      this.#dummy.position.copy(p.at);
      this.#dummy.rotation.set(0, i * 1.7, 0);
      this.#dummy.updateMatrix();
      this.#pelletMesh.setMatrixAt(i, this.#dummy.matrix);
    });
    this.#pelletMesh.count = this.#pellets.length;
    this.#pelletMesh.instanceMatrix.needsUpdate = true;
    return food;
  }

  #updateStore(farm: FarmState, upgrades: readonly UpgradeView[], coldKg: number): void {
    for (const u of this.#upgrades) {
      const { def } = u, view = upgrades.find((k) => k.id === def.id);
      u.works.visible = view !== undefined && !view.ready;
      if (u.model.visible !== (view?.ready ?? false)) { u.model.visible = view?.ready ?? false; this.#colliders.setMoving(`obra-${def.id}`, u.model.visible ? { ...def.at, halfX: def.halfX, halfZ: def.halfZ, viewHeight: groundHeight(def.at.x, def.at.z) + def.top } : null); }
    }
    // La cosecha se guarda en el cuarto frío en cuanto lo hay
    const cold = coldKg > 0, home = cold ? this.#coldCrates : this.#crateRoot;
    if (this.#crateHome !== home) { this.#crateHome = home; for (const mesh of this.#crates.values()) home.add(mesh); }
    this.#sacks.count = Math.min(SACKS, Math.ceil(farm.storeKg / 25 - 0.02));
    this.#spareAerator.visible = (farm.equipment["aerator"] ?? 0) > 0;
    this.#spareFeeder.visible = (farm.equipment["feeder"] ?? 0) > 0;
    let slot = 0;
    const counts = new Map<string, number>();
    for (const crate of farm.crates) for (let i = 0; i < Math.ceil(crate.kg / CRATE_KG) && slot < CRATES; i++, slot++) {
      const kind = crateKind(crate);
      let mesh = this.#crates.get(kind);
      if (!mesh) { mesh = new InstancedMesh(crateGeometry(...kindOf(kind)), matteMaterial, CRATES); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; this.#crates.set(kind, mesh); home.add(mesh); }
      const n = counts.get(kind) ?? 0;
      this.#dummy.position.set((slot % 2) * -0.86, Math.floor(slot / 6) * 0.27, Math.floor((slot % 6) / 2) * -0.56);
      this.#dummy.rotation.set(0, 0, 0);
      this.#dummy.updateMatrix();
      mesh.setMatrixAt(n, this.#dummy.matrix);
      mesh.instanceMatrix.needsUpdate = true;
      counts.set(kind, n + 1);
    }
    for (const [id, mesh] of this.#crates) mesh.count = counts.get(id) ?? 0;
  }

  #updateSmoke(dt: number, farm: FarmState): void {
    if (!this.#smoke) return;
    this.#smokeClock -= dt;
    if (farm.batch && this.#smokeClock <= 0) {
      this.#smokeClock = 0.24;
      const top = this.#upgrades.find((u) => u.def.id === "smokehouse")?.model.localToWorld(CHIMNEY.clone());
      if (top) this.#smoke.puff(top, 0.42, Math.random() < 0.5 ? "#cfc8bd" : "#b8b0a5", 1.1, 3.2);
    }
    this.#smoke.update(dt);
  }

  /** Coloca el mundo como dice la partida, sin esperar al siguiente cuadro. */
  update(dt: number, time: number, farm: FarmState, upgrades: readonly UpgradeView[], coldKg: number, sky: Sky, player: Vector3): void {
    this.#updateStore(farm, upgrades, coldKg);
    this.#updateSmoke(dt, farm);
    const food = this.#updatePellets(dt, farm);
    for (const view of farm.ponds) {
      const pond = this.#pond(view.siteId);
      if (!pond) continue;
      pond.shape(view, this.#colliders);
      pond.update(dt, time, view, sky, food.get(view.siteId) ?? null, player);
    }
  }

  /** Aireadores funcionando cerca, para el sonido. */
  hum(farm: FarmState, player: Vector3): number {
    return farm.ponds.reduce((max, view) => { const c = this.center(view.siteId); return view.phase === "ready" && view.aerator && c ? Math.max(max, clamp(1 - Math.hypot(player.x - c.x, player.z - c.z) / 22, 0, 1)) : max; }, 0);
  }
}

/** Don Chuy junto a su camioneta. */
export const BUYER_SPOT = { ...fromLocal(TRUCK, -2.75, 0.95), yaw: TRUCK.yaw + 0.35 };
/** La camioneta del acopiador, siempre en su lugar a la orilla de la vereda. */
export function createBuyerTruck(scene: Root, colliders: Colliders): void {
  const truck = truckModel(), y = groundHeight(TRUCK.x, TRUCK.z);
  truck.position.set(TRUCK.x, y - 0.02, TRUCK.z);
  truck.rotation.y = TRUCK.yaw;
  scene.add(truck);
  colliders.addBlock({ ...TRUCK, halfX: 2.35, halfZ: 0.95, viewHeight: y + 1.7 });
}
