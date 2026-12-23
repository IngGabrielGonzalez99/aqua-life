import { MathUtils, Vector3 } from "three";
import type { Character } from "../character/character.ts";
import type { Colliders } from "../world/colliders.ts";
import { coldDepth } from "../world/sierra-layout.ts";
import { surfaceAt } from "../world/surfaces.ts";

const WALK = 1.9, RUN = 4.5;
const { damp } = MathUtils;

export const angleDelta = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export type Surface = "stone" | "grass" | "wood" | "water" | "sand";

/** Mueve al personaje por el mundo. No sabe nada de cámara ni de teclado. */
export class Player {
  readonly position = new Vector3();
  facing = 0;
  speed = 0;
  readonly #character: Character;
  readonly #colliders: Colliders;

  constructor(character: Character, colliders: Colliders) { this.#character = character; this.#colliders = colliders; }

  place(x: number, z: number, facing: number): void {
    this.position.set(x, this.#colliders.floorAt(x, z), z);
    this.facing = facing;
    this.speed = 0;
    this.#sync();
  }

  /** Va montado: el vehículo decide dónde está. */
  carry(x: number, y: number, z: number, facing: number): void { this.position.set(x, y, z); this.facing = facing; this.speed = 0; }

  /** `heading` es la dirección deseada en el mundo; `null` para detenerse. `load` reduce el paso al cargar algo. */
  update(dt: number, heading: number | null, running: boolean, load = 1): void {
    const { position } = this, wading = (Math.max(-position.y, coldDepth(position.x, position.z, position.y)) > 0.05 ? 0.6 : 1) * load;
    this.speed = damp(this.speed, heading === null ? 0 : (running ? RUN : WALK) * wading, heading === null ? 14 : 9, dt);
    if (heading !== null) this.turnTo(heading, dt, running ? 11 : 13);
    if (this.speed > 0.02) {
      const step = this.speed * dt, next = this.#colliders.move(position.x, position.y, position.z, Math.sin(this.facing) * step, Math.cos(this.facing) * step);
      const moved = Math.hypot(next.x - position.x, next.z - position.z);
      // Contra un muro las piernas se detienen en vez de patinar
      if (dt > 0 && moved < step * 0.5) this.speed = damp(this.speed, moved / dt, 18, dt);
      position.x = next.x;
      position.z = next.z;
    }
    position.y = damp(position.y, this.#colliders.floorAt(position.x, position.z, position.y), 14, dt);
    this.#sync();
  }

  turnTo(yaw: number, dt: number, rate = 10): void {
    this.facing += angleDelta(this.facing, yaw) * (1 - Math.exp(-rate * dt));
    this.#sync();
  }

  surface(): Surface {
    const { x, y, z } = this.position;
    if (x > 100 && surfaceAt(x, z) === "paved") return "stone";
    if (this.#colliders.platformAt(x, z) !== undefined) return "wood";
    return y < 0.02 || coldDepth(x, z, y) > 0.03 ? "water" : y < 0.45 ? "sand" : "grass";
  }

  #sync(): void { this.#character.root.position.copy(this.position); this.#character.root.rotation.set(0, this.facing, 0); }
}
