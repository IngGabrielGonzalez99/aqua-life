import type { Season } from "@aqua/content";
import type { CalendarDate } from "../core/clock.ts";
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
  /** Dinero que daría vender ahora esas piezas, en centavos. */
  quoteCatch(stackIds: readonly string[]): number;
  on<K extends keyof GameEvents>(type: K, handler: (event: GameEvents[K]) => void): () => void;
  save(): SaveFile;
}

export type CommandError =
  | "not_enough_money"
  | "not_enough_space"
  | "not_available_here"
  | "already_owned"
  | "closed"
  | "wrong_state"
  | "unknown_id";

/** Comandos de la Fase 1. Cada fase añade los suyos sin cambiar los existentes. */
export interface Commands {
  "time.setSpeed": { readonly speed: TimeSpeed };
  "time.sleep": Record<string, never>;
  /** La profundidad la mide el cliente en su terreno; las reglas solo la usan para elegir especie. */
  "fishing.cast": { readonly distanceM: number; readonly depthM: number };
  "fishing.hook": Record<string, never>;
  "fishing.reel": { readonly pulling: boolean };
  /** Qué hacer con el pez en la mano. */
  "fishing.resolve": { readonly keep: boolean };
  "fishing.cancel": Record<string, never>;
  "inventory.discard": { readonly stackId: string };
  "inventory.useBait": { readonly itemId: string | null };
  "shop.sellCatch": { readonly stackIds: readonly string[] };
  "shop.buy": { readonly itemId: string };
}

export type TimeSpeed = 0 | 1 | 3 | 6;

export type LostReason = "too_early" | "too_late" | "line_snapped" | "escaped";

export interface GameEvents {
  "time.dayStarted": { readonly day: number; readonly season: Season };
  "weather.changed": { readonly weather: Weather };
  "fishing.nibble": Record<string, never>;
  "fishing.bite": { readonly windowSeconds: number };
  "fishing.hooked": { readonly strength: number };
  "fishing.caught": { readonly speciesId: string; readonly weightKg: number; readonly isRecord: boolean; readonly isNew: boolean };
  "fishing.lost": { readonly reason: LostReason };
  "money.changed": { readonly deltaCents: number; readonly balanceCents: number; readonly reason: "sale" | "purchase" };
  "inventory.changed": { readonly usedKg: number; readonly capacityKg: number };
}

export type Weather = "clear" | "cloudy" | "rain" | "storm" | "fog";

/** Datos planos y serializables: sirven igual para la interfaz, el guardado y otro motor. */
export interface GameSnapshot {
  readonly totalMinutes: number;
  readonly date: CalendarDate;
  readonly speed: TimeSpeed;
  readonly weather: Weather;
  readonly airTempC: number;
  readonly moneyCents: number;
  readonly standOpen: boolean;
  readonly inventory: { readonly usedKg: number; readonly capacityKg: number; readonly catch: readonly CatchStack[] };
  readonly gear: { readonly rodId: string; readonly backpackId: string | null; readonly baits: Readonly<Record<string, number>>; readonly activeBait: string | null };
  readonly fishing: FishingState;
  readonly log: Readonly<Record<string, CatchRecord>>;
  readonly ledger: Ledger;
}

export interface CatchStack {
  readonly stackId: string;
  readonly speciesId: string;
  readonly weightKg: number;
  /** 1 = recién capturado, 0 = echado a perder. */
  readonly freshness: number;
}

export interface CatchRecord {
  readonly count: number;
  readonly bestKg: number;
}

export interface Ledger {
  readonly earnedCents: number;
  readonly spentCents: number;
  readonly soldKg: number;
  readonly today: { readonly day: number; readonly earnedCents: number; readonly spentCents: number };
}

export type FishingState =
  | { readonly phase: "idle" }
  | { readonly phase: "waiting"; readonly distanceM: number }
  | { readonly phase: "bite"; readonly distanceM: number; readonly secondsLeft: number }
  | { readonly phase: "reeling"; readonly tension: number; readonly distanceM: number; readonly running: boolean; readonly stamina: number }
  | { readonly phase: "landed"; readonly speciesId: string; readonly weightKg: number; readonly fits: boolean };

export interface SaveFile {
  readonly version: number;
  readonly state: unknown;
}
