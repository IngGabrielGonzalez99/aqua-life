import type { SaveFile, SaveStorage } from "@aqua/sim";

const PREFIX = "aqua-life/partida/";

/** Guarda en el navegador. Si está bloqueado, conserva la partida en memoria y lo declara en `persistent`. */
export class BrowserStorage implements SaveStorage {
  readonly persistent: boolean;
  readonly #memory = new Map<string, string>();
  readonly #store: Storage | null;

  constructor(store: Storage | null = availableStorage()) { this.#store = store; this.persistent = store !== null; }

  async read(slot: string): Promise<SaveFile | null> {
    const text = this.#store ? this.#store.getItem(PREFIX + slot) : (this.#memory.get(slot) ?? null);
    if (text === null) return null;
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || !("version" in parsed) || typeof parsed.version !== "number" || !("state" in parsed)) throw new Error("Guardado ilegible");
    return { version: parsed.version, state: parsed.state };
  }

  async write(slot: string, save: SaveFile): Promise<void> {
    const text = JSON.stringify(save);
    if (this.#store) this.#store.setItem(PREFIX + slot, text);
    else this.#memory.set(slot, text);
  }

  async list(): Promise<readonly string[]> {
    if (!this.#store) return [...this.#memory.keys()];
    return Array.from({ length: this.#store.length }, (_, i) => this.#store?.key(i) ?? "").filter((k) => k.startsWith(PREFIX)).map((k) => k.slice(PREFIX.length));
  }

  async remove(slot: string): Promise<void> { this.#store?.removeItem(PREFIX + slot); this.#memory.delete(slot); }
}

function availableStorage(): Storage | null {
  try { const probe = `${PREFIX}prueba`; localStorage.setItem(probe, "1"); localStorage.removeItem(probe); return localStorage; } catch { return null; }
}
