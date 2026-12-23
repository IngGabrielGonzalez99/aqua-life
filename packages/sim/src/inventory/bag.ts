/**
 * Lo que carga una persona: pescado, cañas, carnada y su barra rápida.
 * Va junto y aparte de la granja y del dinero para que, en cooperativo, cada quien tenga la suya.
 */
import type { CatchStack } from "../contracts/simulation.ts";

export const BAR_SLOTS = 5;

export interface Bag {
  catch: CatchStack[];
  /** Cañas propias. Al estrenar una, las anteriores se quedan en la mochila. */
  rods: string[];
  /** La que se usa al sacar la caña: la última que se tuvo en la mano. */
  rodId: string;
  backpackId: string | null;
  baits: Record<string, number>;
  activeBait: string | null;
  bar: (string | null)[];
  /** Espacio de la barra que se tiene en la mano. Vacío o nulo son las manos libres. */
  held: number | null;
}

export const newBag = (): Bag => ({
  catch: [], rods: ["rod_basic"], rodId: "rod_basic", backpackId: null, baits: {}, activeBait: null,
  bar: ["rod_basic", ...Array.from({ length: BAR_SLOTS - 1 }, () => null)], held: 0,
});

export const heldItem = (bag: Bag): string | null => (bag.held === null ? null : bag.bar[bag.held] ?? null);
export const isSlot = (slot: number): boolean => Number.isInteger(slot) && slot >= 0 && slot < BAR_SLOTS;

/** Pone un artículo en un espacio. Si ya estaba en otro, los dos se intercambian. Lo que se tiene en la mano sigue en la mano aunque cambie de lugar. */
export function place(bag: Bag, slot: number, itemId: string | null): void {
  const inHand = heldItem(bag), from = itemId === null ? -1 : bag.bar.indexOf(itemId);
  if (from >= 0) bag.bar[from] = bag.bar[slot] ?? null;
  bag.bar[slot] = itemId;
  const moved = inHand === null ? -1 : bag.bar.indexOf(inHand);
  if (moved >= 0) bag.held = moved;
  syncRod(bag);
}

/** Un artículo recién comprado toma el primer espacio libre. Con la barra llena se queda en la mochila. */
export function placeFree(bag: Bag, itemId: string): void {
  const slot = bag.bar.indexOf(null);
  if (slot >= 0 && !bag.bar.includes(itemId)) bag.bar[slot] = itemId;
}

/** Una caña nueva ocupa el lugar de la que se venía usando. */
export function addRod(bag: Bag, rodId: string): void {
  const slot = bag.bar.indexOf(bag.rodId);
  bag.rods.push(rodId);
  if (slot >= 0) bag.bar[slot] = rodId; else placeFree(bag, rodId);
  bag.rodId = rodId;
}

export function hold(bag: Bag, slot: number | null): void {
  bag.held = slot;
  syncRod(bag);
}

function syncRod(bag: Bag): void {
  const item = heldItem(bag);
  if (item !== null && bag.rods.includes(item)) bag.rodId = item;
}

/** Quita de la barra lo que ya no se tiene, como una carnada que se acabó. */
export function prune(bag: Bag, owned: (itemId: string) => boolean): void {
  bag.bar = Array.from({ length: BAR_SLOTS }, (_, i) => { const id = bag.bar[i] ?? null; return id !== null && owned(id) ? id : null; });
}
