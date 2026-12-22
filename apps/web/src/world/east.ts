import { Group } from "three";
import type { MeshStandardMaterial, Object3D, Vector3 } from "three";
import type { WaterLight } from "../render/water.ts";
import { createCity } from "./city.ts";
import type { CitySpots } from "./city.ts";
import type { Colliders } from "./colliders.ts";
import { createEastTerrain, Nearby } from "./east-terrain.ts";
import type { EastTerrain } from "./east-terrain.ts";
import type { Lamps } from "./lamps.ts";
import { createRoadside } from "./roadside.ts";
import { signBoard } from "./signs.ts";
import { DETAIL_LAYER } from "./vegetation.ts";

/** Todo lo que hay al este del valle: sierra, carretera, río y ciudad. */
export class EastWorld {
  readonly spots: CitySpots;
  readonly #root = new Group();
  readonly #nearby = new Nearby();
  readonly #terrain: EastTerrain;

  constructor(scene: Object3D, colliders: Colliders, lamps: Lamps, glow: MeshStandardMaterial) {
    this.#terrain = createEastTerrain(this.#root, this.#nearby);
    const signs = createRoadside(this.#root, this.#nearby, colliders), city = createCity(this.#root, this.#nearby, colliders, lamps, glow);
    this.spots = city.spots;
    this.#root.add(signBoard([...signs, ...city.signs]));
    // Nada de esto se alcanza a ver reflejado en el lago
    this.#root.traverse((o) => { o.layers.set(DETAIL_LAYER); });
    scene.add(this.#root);
  }

  update(time: number, light: WaterLight, camera: Vector3): void {
    this.#nearby.update(camera);
    this.#terrain.update(time, light);
  }
}
