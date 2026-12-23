import type { Vector3 } from "three";
import type { PondView } from "@aqua/sim";
import type { Sky } from "../render/sky.ts";
import type { Colliders } from "./colliders.ts";
import type { Site } from "./heightfield.ts";
import type { PondWater } from "./pond-water.ts";

export interface Spot3 { readonly x: number; readonly z: number; readonly yaw: number }

/** Lo que la granja necesita de un estanque o un canal para mostrarlo y trabajarlo. */
export interface SiteScene {
  readonly site: Site;
  readonly level: number;
  readonly water: PondWater;
  readonly deckAt: Spot3;
  readonly feederAt: Vector3;
  onSplash: ((x: number, z: number, power: number) => void) | null;
  /** Ajusta obra, suelo y choques a la etapa en que va. */
  shape(view: PondView, colliders: Colliders): void;
  /** Agua que entra o red que sale: salpica un momento. */
  pour(): void;
  update(dt: number, time: number, view: PondView, sky: Sky, food: Vector3 | null, player: Vector3): void;
}
