import { MathUtils, PointLight } from "three";
import type { Object3D, Vector3 } from "three";

interface Spot { readonly at: Vector3; readonly reach: number; readonly color: string; /** Interiores: alumbran también de día, con esta parte de su fuerza. */ readonly day: number }

/**
 * Faroles de todo el mundo con unas cuantas luces reales. Las luces saltan a los faroles más cercanos al jugador
 * cuando están apagadas; el resto solo brilla. El número de luces no cambia nunca, así los materiales no se recompilan.
 */
export class Lamps {
  readonly #spots: Spot[] = [];
  readonly #lights: { readonly light: PointLight; spot: Spot | null }[];

  constructor(scene: Object3D, count = 4) {
    this.#lights = Array.from({ length: count }, () => ({ light: new PointLight("#ffb060", 0, 11, 1.6), spot: null }));
    scene.add(...this.#lights.map((l) => l.light));
  }

  add(at: Vector3, reach = 11, color = "#ffb060", day = 0): void { this.#spots.push({ at, reach, color, day }); }

  update(dt: number, focus: Vector3, level: number): void {
    const near = [...this.#spots].sort((a, b) => a.at.distanceToSquared(focus) - b.at.distanceToSquared(focus)).slice(0, this.#lights.length);
    for (const l of this.#lights) {
      const stays = l.spot !== null && near.includes(l.spot);
      if (!stays && l.light.intensity < 0.05) {
        l.spot = near.find((s) => !this.#lights.some((o) => o.spot === s)) ?? null;
        if (l.spot) { l.light.position.copy(l.spot.at); l.light.distance = l.spot.reach; l.light.color.set(l.spot.color); }
      }
      l.light.intensity = MathUtils.damp(l.light.intensity, l.spot !== null && near.includes(l.spot) ? Math.max(level, l.spot.day) * 9 : 0, stays ? 6 : 12, dt);
    }
  }
}
