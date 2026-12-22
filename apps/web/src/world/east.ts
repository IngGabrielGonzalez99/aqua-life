import { Group } from "three";
import type { MeshStandardMaterial, Object3D, Vector3 } from "three";
import type { WaterLight } from "../render/water.ts";
import { solid } from "../render/geometry.ts";
import { busStopParts, createCity } from "./city.ts";
import type { CitySpots } from "./city.ts";
import { StallScene } from "./commerce-places.ts";
import type { StallView } from "@aqua/sim";
import type { Colliders } from "./colliders.ts";
import { createEastTerrain, Nearby } from "./east-terrain.ts";
import type { EastTerrain } from "./east-terrain.ts";
import type { Lamps } from "./lamps.ts";
import { groundHeight } from "./heightfield.ts";
import { createRoadside, signMatrix } from "./roadside.ts";
import { signBoard } from "./signs.ts";
import { DETAIL_LAYER } from "./vegetation.ts";

/** Parada del autobús en el valle, donde empieza la carretera. */
export const VALLEY_STOP = { x: 45.2, z: 4.6, yaw: Math.PI } as const;

/** Todo lo que hay al este del valle: sierra, carretera, río y ciudad. */
export class EastWorld {
  readonly spots: CitySpots;
  readonly #root = new Group();
  readonly #nearby = new Nearby();
  readonly #terrain: EastTerrain;
  readonly #stall: StallScene;

  constructor(scene: Object3D, colliders: Colliders, lamps: Lamps, glow: MeshStandardMaterial) {
    this.#terrain = createEastTerrain(this.#root, this.#nearby);
    const signs = createRoadside(this.#root, this.#nearby, colliders), city = createCity(this.#root, this.#nearby, colliders, lamps, glow);
    this.spots = city.spots;
    const stop = solid(busStopParts()), y = groundHeight(VALLEY_STOP.x, VALLEY_STOP.z) - 0.06;
    stop.position.set(VALLEY_STOP.x, y, VALLEY_STOP.z);
    stop.rotation.y = VALLEY_STOP.yaw;
    this.#root.add(stop);
    colliders.addBlock({ x: VALLEY_STOP.x, z: VALLEY_STOP.z + 0.5, yaw: 0, halfX: 1.5, halfZ: 0.35 });
    this.#root.add(signBoard([...signs, ...city.signs, { text: "Autobús", small: "San Jacinto, 15 pesos", width: 2.3, height: 0.5, background: "#2f5d4c", ink: "#f4ecd4", at: signMatrix(VALLEY_STOP.x, y + 2.62, VALLEY_STOP.z - 0.72, Math.PI) }]));
    this.#stall = new StallScene(this.#root, city.spots.stall);
    // Nada de esto se alcanza a ver reflejado en el lago
    this.#root.traverse((o) => { o.layers.set(DETAIL_LAYER); });
    scene.add(this.#root);
  }

  update(time: number, light: WaterLight, camera: Vector3, stall: StallView | null): void {
    this.#nearby.update(camera);
    this.#terrain.update(time, light);
    this.#stall.update(stall, Math.hypot(camera.x - this.spots.stall.x, camera.z - this.spots.stall.z) < 45);
  }
}
