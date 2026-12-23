import type { SaveFile, SaveStorage } from "@aqua/sim";

const PREFIX = "aqua-life/partida/", BACKUP = "aqua-life/respaldo/", PROBE = "aqua-life/sonda", BACKUP_EVERY_MS = 4 * 60_000;

/** Guarda en el navegador. Si está bloqueado, conserva la partida en memoria y lo declara en `persistent`. */
export class BrowserStorage implements SaveStorage {
  readonly persistent: boolean;
  readonly #memory = new Map<string, string>();
  readonly #store: Storage | null;
  readonly #backedUp = new Map<string, number>();

  constructor(store: Storage | null = availableStorage()) { this.#store = store; this.persistent = store !== null; }

  async read(slot: string): Promise<SaveFile | null> { return parse(this.#store ? this.#store.getItem(PREFIX + slot) : (this.#memory.get(slot) ?? null)); }
  /** La partida de unos minutos antes, por si la última quedó dañada. */
  async readBackup(slot: string): Promise<SaveFile | null> { return parse(this.#store?.getItem(BACKUP + slot) ?? null); }

  async write(slot: string, save: SaveFile): Promise<void> {
    const text = JSON.stringify(save);
    if (!this.#store) { this.#memory.set(slot, text); return; }
    this.#keepBackup(this.#store, slot);
    try { this.#store.setItem(PREFIX + slot, text); } catch (error) {
      // Sin espacio, el respaldo cede su lugar: importa más la partida de ahora
      if (this.#store.getItem(BACKUP + slot) === null) throw error;
      this.#store.removeItem(BACKUP + slot);
      this.#store.setItem(PREFIX + slot, text);
    }
  }

  /** Antes de escribir encima, aparta la partida anterior si se puede leer y el respaldo ya es viejo. */
  #keepBackup(store: Storage, slot: string): void {
    const now = Date.now(), previous = store.getItem(PREFIX + slot);
    if (previous === null || now - (this.#backedUp.get(slot) ?? Number.NEGATIVE_INFINITY) < BACKUP_EVERY_MS) return;
    try { parse(previous); store.setItem(BACKUP + slot, previous); this.#backedUp.set(slot, now); } catch (error) { console.warn("Sin respaldo de la partida", error); }
  }

  async list(): Promise<readonly string[]> {
    if (!this.#store) return [...this.#memory.keys()];
    return Array.from({ length: this.#store.length }, (_, i) => this.#store?.key(i) ?? "").filter((k) => k.startsWith(PREFIX)).map((k) => k.slice(PREFIX.length));
  }

  async remove(slot: string): Promise<void> { this.#store?.removeItem(PREFIX + slot); this.#store?.removeItem(BACKUP + slot); this.#memory.delete(slot); this.#backedUp.delete(slot); }
}

function parse(text: string | null): SaveFile | null {
  if (text === null) return null;
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== "object" || parsed === null || !("version" in parsed) || typeof parsed.version !== "number" || !("state" in parsed)) throw new Error("Guardado ilegible");
  return { version: parsed.version, state: parsed.state };
}

function availableStorage(): Storage | null {
  try { localStorage.setItem(PROBE, "1"); localStorage.removeItem(PROBE); return localStorage; } catch { return null; }
}
