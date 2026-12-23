import { BufferAttribute, BufferGeometry, Group, MathUtils, Mesh, MeshStandardMaterial, Vector3 } from "three";
import type { Object3D as Root } from "three";
import { species } from "@aqua/content";
import type { PondView } from "@aqua/sim";
import type { Droplets } from "../render/droplets.ts";
import type { Sky } from "../render/sky.ts";
import type { Colliders } from "./colliders.ts";
import { feederModel, stakesModel } from "./farm-models.ts";
import { groundHeight, pondLevel, siteShape } from "./heightfield.ts";
import type { Site } from "./heightfield.ts";
import { PondFish } from "./pond-fish.ts";
import { PondWater } from "./pond-water.ts";
import { streamAt, STREAM_HALF, WALL } from "./sierra-layout.ts";
import { canalModel, formworkModel, intakeModel, THICK } from "./sierra-models.ts";
import type { SiteScene } from "./site-scene.ts";
import { DETAIL_LAYER } from "./vegetation.ts";

const FAR = 62;
const jetMaterial = new MeshStandardMaterial({ color: "#dff0ee", transparent: true, opacity: 0.72, roughness: 0.15, side: 2, depthWrite: false });

/** Lámina de agua que cae de la canaleta; se ensancha con el caudal. */
function jet(): BufferGeometry {
  const at: number[] = [], steps = 6;
  const p = (t: number, side: number): [number, number, number] => [-0.1 - t * 0.42, -t * t * 0.46, side * (0.2 - t * 0.05)];
  for (let i = 0; i < steps; i++) { const t = i / steps, u = (i + 1) / steps; at.push(...p(t, -1), ...p(u, -1), ...p(t, 1), ...p(t, 1), ...p(u, -1), ...p(u, 1)); }
  const g = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
  g.computeVertexNormals();
  return g;
}

/** Un canal de la sierra según su estado: estacas, cimbra, agua corriente, peces y compuerta. */
export class CanalScene implements SiteScene {
  readonly site: Site;
  readonly level: number;
  readonly water: PondWater;
  readonly deckAt: { readonly x: number; readonly z: number; readonly yaw: number };
  readonly feederAt: Vector3;
  /** Volante de la compuerta. */
  readonly gateAt: { readonly x: number; readonly z: number };
  fish: PondFish | null = null;
  onSplash: ((x: number, z: number, power: number) => void) | null = null;
  readonly #root = new Group();
  readonly #stakes: Mesh;
  readonly #works: Mesh;
  readonly #built = new Group();
  readonly #wheel: Mesh;
  readonly #board: Mesh;
  readonly #jet = new Mesh(jet(), jetMaterial);
  readonly #feeder = feederModel();
  readonly #drops: Droplets;
  #flow = 0;
  #gate = 1;
  #dirt = 0;
  #pour = 0;
  #solid = false;

  constructor(scene: Root, site: Site, drops: Droplets) {
    this.site = site; this.#drops = drops; this.level = pondLevel(site);
    const y = site.rim, east = site.x + site.rx;
    // Largo de la canaleta: hasta la orilla del arroyo
    let reach = 2; while (reach < 16 && streamAt(east + reach, site.z).d > STREAM_HALF - 0.3) reach += 0.25;
    this.water = new PondWater(site);
    this.water.mesh.position.set(site.x, this.level, site.z);
    this.deckAt = { x: site.x + 0.4, z: site.z - site.rz - THICK - 0.62, yaw: 0 };
    this.feederAt = new Vector3(site.x - site.rx * 0.45, this.level, site.z);
    this.gateAt = { x: east + 1.15, z: site.z - 0.95 };
    const corners = [[-1, -1], [0, -1], [1, -1], [1, 1], [0, 1], [-1, 1]] as const;
    this.#stakes = stakesModel(corners.map(([a, b]) => { const x = site.x + a * site.rx, z = site.z + b * site.rz; return [x, groundHeight(x, z), z] as const; }));
    this.#works = formworkModel(site.rx, site.rz);
    this.#works.position.set(site.x, y, site.z);
    const intake = intakeModel(reach);
    intake.mesh.add(intake.wheel, intake.board);
    this.#wheel = intake.wheel; this.#board = intake.board;
    const trough = canalModel(site.rx, site.rz);
    trough.position.set(site.x, y, site.z);
    intake.mesh.position.set(east, y, site.z);
    this.#jet.position.set(east, y + WALL + 0.26, site.z);
    this.#jet.renderOrder = 2;
    this.#feeder.group.position.set(site.x - site.rx * 0.45, y, site.z + site.rz + 0.62);
    this.#built.add(trough, intake.mesh, this.#jet, this.#feeder.group);
    this.#root.add(this.#stakes, this.#works, this.#built, this.water.mesh);
    this.#root.traverse((o) => { o.layers.set(DETAIL_LAYER); });
    scene.add(this.#root);
  }

  shape(view: PondView, colliders: Colliders): void {
    const ready = view.phase === "ready";
    this.#stakes.visible = view.phase === "wild";
    this.#works.visible = view.phase === "building";
    // La cimbra sube conforme avanza el colado
    if (view.phase === "building") this.#works.scale.y = MathUtils.lerp(0.3, 1, Math.min(1, view.progress * 2));
    this.#built.visible = this.water.mesh.visible = ready;
    const solid = view.phase !== "wild";
    if (solid === this.#solid) return;
    this.#solid = solid;
    const { x, z, rx, rz, id } = this.site;
    colliders.setMoving(`canal-${id}`, solid ? { x: x + 0.1, z, yaw: 0, halfX: rx + THICK + 0.1, halfZ: rz + THICK } : null);
    colliders.setMoving(`toma-${id}`, solid ? { x: x + rx + 1.9, z, yaw: 0, halfX: 1.7, halfZ: 0.36 } : null);
  }

  pour(): void { this.#pour = 4; }

  update(dt: number, time: number, view: PondView, sky: Sky, food: Vector3 | null, player: Vector3): void {
    const ready = view.phase === "ready" ? view : null, { site, level } = this, near = Math.hypot(player.x - site.x, player.z - site.z) < FAR;
    if (!ready) { this.fish?.dispose(); this.fish = null; return; }
    const lps = ready.flow?.lps ?? 0, max = ready.flow?.maxLps ?? 1, gate = ready.flow?.gate ?? 0;
    this.#flow = MathUtils.damp(this.#flow, Math.min(1, lps / max), 2.5, dt);
    this.#gate = MathUtils.damp(this.#gate, gate, 3, dt);
    this.#wheel.rotation.y = this.#gate * Math.PI * 3;
    this.#board.position.y = WALL + 0.41 + this.#gate * 0.34;
    this.#jet.visible = this.#flow > 0.015;
    const strong = Math.sqrt(this.#flow);
    this.#jet.scale.set(0.6 + strong * 0.6, 1, 0.25 + strong * 0.9);
    this.#dirt = MathUtils.damp(this.#dirt, ready.water.pollution * 0.8, 1.4, dt);
    this.water.update(time, sky, sky.wind * 0.35 + this.#flow * 0.5, sky.rain, this.#dirt, 1.12);
    this.#pour = Math.max(0, this.#pour - dt);
    if (near && Math.random() < dt * (this.#flow * 16 + (this.#pour > 0 ? 14 : 0))) { const x = site.x + site.rx - 0.35 - Math.random() * 0.3, z = site.z + (Math.random() - 0.5) * 0.4; this.#drops.splash(x, z, 0.05 + 0.1 * this.#flow, level); this.water.ripple(x, z, 0.5 + this.#flow * 0.6); }
    this.#feeder.group.visible = ready.feeder != null;
    if (ready.feeder) this.#feeder.level.scale.y = Math.max(0.02, ready.feeder.kg / 60);

    const { lot } = ready, wanted = lot?.speciesId ?? (ready.dead > 0 ? this.fish?.speciesId ?? null : null);
    if ((this.fish?.speciesId ?? null) !== wanted) {
      this.fish?.dispose();
      this.fish = wanted === null ? null : new PondFish(site, wanted);
      if (this.fish) { for (const m of [this.fish.mesh, this.fish.dead]) { this.#root.add(m); m.layers.set(DETAIL_LAYER); } this.fish.onSurface = (x, z, power) => { this.water.ripple(x, z, 0.4 + power * 1.4); if (power > 0.12) this.#drops.splash(x, z, power * 0.5, level); this.onSplash?.(x, z, power); }; }
    }
    if (!this.fish) return;
    this.fish.mesh.visible = this.fish.dead.visible = near;
    const close = Math.abs(player.x - site.x) < site.rx + 1.6 && Math.abs(player.z - site.z) < site.rz + 1.6 && siteShape(site, player.x, player.z) < 3;
    if (near) this.fish.update(dt, lot, ready.dead, { food, visitor: close ? player : null, o2: ready.water.o2, comfortO2: species.find((s) => s.id === wanted)?.farm?.o2.comfort ?? 6 });
  }
}
