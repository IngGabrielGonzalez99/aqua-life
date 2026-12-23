import type { RodDef } from "@aqua/content";
import type { Rng } from "../core/rng.ts";

export interface FightState {
  /** 0 = floja, 1 = a punto de romper. */
  readonly tension: number;
  readonly distanceM: number;
  readonly stamina: number;
  readonly running: boolean;
  readonly runSeconds: number;
  readonly slackSeconds: number;
  readonly overSeconds: number;
}

export type FightOutcome = "fighting" | "landed" | "line_snapped" | "escaped";

export const LANDING_DISTANCE_M = 1.2;
const SNAP_AFTER_S = 0.35;
const SLACK_ESCAPE_S = 2.6;
const SLACK_LEVEL = 0.08;
const LINE_SPARE_M = 14;
/** Un pez muy resistente no se entrega con más aliento que este: al verse cerca vuelve a correr. */
const YIELD_STAMINA = 0.3, BOLT_SECONDS = 1.7;

export function startFight(distanceM: number): FightState {
  return { tension: 0.35, distanceM, stamina: 1, running: true, runSeconds: 1.2, slackSeconds: 0, overSeconds: 0 };
}

/**
 * Un paso del forcejeo. El pez alterna carreras y descansos: tirar durante una carrera carga la línea,
 * soltar siempre la deja floja. Al cansarse, las carreras se acortan. `grit` mayor que 1 lo cansa más despacio.
 */
export function stepFight(state: FightState, pulling: boolean, strength: number, rod: RodDef, castDistanceM: number, dt: number, rng: Rng, grit = 1): { state: FightState; outcome: FightOutcome } {
  let { running, runSeconds } = state;
  runSeconds -= dt;
  if (runSeconds <= 0) {
    running = !running;
    runSeconds = running ? rng.range(0.7, 1.9) * (0.45 + 0.55 * state.stamina) : rng.range(0.9, 2) * (1.5 - 0.6 * state.stamina);
  }
  const force = (strength / rod.strength) * (0.45 + 0.55 * state.stamina) * (running ? 1 : 0.35);
  const target = pulling ? 0.3 + 0.95 * force : running ? 0.42 * force : 0;
  const rate = target > state.tension ? 2.1 : 2.8;
  const tension = Math.max(0, state.tension + (target - state.tension) * Math.min(1, rate * dt));

  const reelIn = pulling ? 2.3 * rod.reelSpeed * (1 - 0.8 * Math.min(1, force)) : 0;
  const runOut = running ? 2.4 * strength * state.stamina * (pulling ? 0.35 : 1) : 0;
  const distanceM = state.distanceM + (runOut - reelIn) * dt;
  const stamina = Math.max(0, state.stamina - dt * (pulling ? 0.09 : 0.035) * (1.25 - 0.6 * strength) * (Math.min(1.5, rod.strength / strength) / grit));

  const overSeconds = tension >= 0.97 ? state.overSeconds + dt : 0;
  const slackSeconds = tension < SLACK_LEVEL ? state.slackSeconds + dt : 0;
  const next: FightState = { tension: Math.min(1, tension), distanceM, stamina, running, runSeconds, slackSeconds, overSeconds };
  if (overSeconds > SNAP_AFTER_S) return { state: next, outcome: "line_snapped" };
  if (slackSeconds > SLACK_ESCAPE_S || distanceM > castDistanceM + LINE_SPARE_M) return { state: next, outcome: "escaped" };
  if (grit > 1 && distanceM <= LANDING_DISTANCE_M && stamina > YIELD_STAMINA) return { state: { ...next, distanceM: LANDING_DISTANCE_M, running: true, runSeconds: BOLT_SECONDS }, outcome: "fighting" };
  return { state: next, outcome: distanceM <= LANDING_DISTANCE_M ? "landed" : "fighting" };
}
