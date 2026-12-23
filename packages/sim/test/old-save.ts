/** Deja una partida actual como se guardaba antes de la versión 7: sin mochila propia, con sus cosas sueltas y una sola caña. */
export function flattenBag(state: Record<string, unknown>): void {
  const { rodId, catch: fish, backpackId, baits, activeBait } = state["bag"] as Record<string, unknown>;
  Object.assign(state, { rodId, catch: fish, backpackId, baits, activeBait });
  delete state["bag"];
}
