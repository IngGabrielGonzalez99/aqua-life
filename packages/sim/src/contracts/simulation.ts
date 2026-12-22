import type { Season } from "@aqua/content";
import type { Result } from "../core/result.ts";

/**
 * Frontera del juego. Un cliente (Three.js hoy, Unity o Unreal después) solo puede:
 * enviar comandos, avanzar el tiempo, leer instantáneas y escuchar eventos.
 */
export interface Simulation {
  /** Avanza en pasos fijos; el sobrante se guarda para la llamada siguiente. */
  advance(realSeconds: number): void;
  dispatch<K extends keyof Commands>(type: K, payload: Commands[K]): Result<void, CommandError>;
  snapshot(): GameSnapshot;
  on<K extends keyof GameEvents>(type: K, handler: (event: GameEvents[K]) => void): () => void;
  save(): SaveFile;
}

export type CommandError =
  | "not_enough_money"
  | "not_enough_space"
  | "not_available_here"
  | "wrong_state"
  | "unknown_id";

/** Comandos de la Fase 1. Cada fase añade los suyos sin cambiar los existentes. */
export interface Commands {
  "time.setSpeed": { readonly speed: TimeSpeed };
  "time.sleep": Record<string, never>;
  "fishing.cast": { readonly spotId: string; readonly power: number };
  "fishing.hook": Record<string, never>;
  "fishing.reel": { readonly pulling: boolean };
  "fishing.cancel": Record<string, never>;
  "inventory.discard": { readonly stackId: string };
  "shop.sellCatch": { readonly buyerId: string; readonly stackIds: readonly string[] };
  "shop.buy": { readonly shopId: string; readonly itemId: string; readonly quantity: number };
}

export type TimeSpeed = 0 | 1 | 3 | 6;

export interface GameEvents {
  "time.dayStarted": { readonly day: number; readonly season: Season };
  "weather.changed": { readonly weather: Weather };
  "fishing.bite": { readonly windowSeconds: number };
  "fishing.caught": { readonly speciesId: string; readonly weightKg: number; readonly isRecord: boolean };
  "fishing.lost": { readonly reason: "too_early" | "too_late" | "line_snapped" | "escaped" };
  "money.changed": { readonly delta: number; readonly balance: number; readonly reason: string };
  "inventory.changed": { readonly usedKg: number; readonly capacityKg: number };
}

export type Weather = "clear" | "cloudy" | "rain" | "storm" | "fog";

/** Datos planos y serializables: sirven igual para la interfaz, el guardado y otro motor. */
export interface GameSnapshot {
  readonly totalMinutes: number;
  readonly speed: TimeSpeed;
  readonly weather: Weather;
  readonly airTempC: number;
  readonly moneyCents: number;
  readonly inventory: { readonly usedKg: number; readonly capacityKg: number; readonly stacks: readonly ItemStack[] };
  readonly fishing: FishingState;
}

export interface ItemStack {
  readonly stackId: string;
  readonly itemId: string;
  readonly quantity: number;
  readonly weightKg: number;
  /** 1 = recién capturado. Solo existe en productos perecederos. */
  readonly freshness?: number;
}

export type FishingState =
  | { readonly phase: "idle" }
  | { readonly phase: "waiting"; readonly spotId: string }
  | { readonly phase: "bite"; readonly secondsLeft: number }
  | { readonly phase: "reeling"; readonly tension: number; readonly distanceM: number };

export interface SaveFile {
  readonly version: number;
  readonly rngState: number;
  readonly snapshot: GameSnapshot;
}
