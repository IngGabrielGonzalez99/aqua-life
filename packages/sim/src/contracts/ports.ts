import type { SaveFile } from "./simulation.ts";

/** Puertos que cada plataforma implementa. El simulador nunca importa una implementación concreta. */
export interface SaveStorage {
  read(slot: string): Promise<SaveFile | null>;
  write(slot: string, save: SaveFile): Promise<void>;
  list(): Promise<readonly string[]>;
  remove(slot: string): Promise<void>;
}

export interface Logger {
  warn(message: string, context?: Readonly<Record<string, unknown>>): void;
  error(message: string, context?: Readonly<Record<string, unknown>>): void;
}

export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

/** Preguntas espaciales de las reglas. El motor las responde con su propia escena o física. */
export interface WorldQuery {
  playerPosition(): Vec2;
  isWater(point: Vec2): boolean;
  isInsideZone(point: Vec2, zoneId: string): boolean;
}
