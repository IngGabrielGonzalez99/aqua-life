import { legends } from "@aqua/content";
import type { LegendDef } from "@aqua/content";
import type { LegendView, Weather } from "../contracts/simulation.ts";
import { MINUTES_PER_DAY } from "../core/clock.ts";
import { createRng } from "../core/rng.ts";
import type { Rng } from "../core/rng.ts";
import { inHours } from "./bite.ts";

/** Cada vez que se le vuelve a sacar pesa un poco más, hasta un tope sobre su peso inicial máximo. */
const GROWTH = [1.03, 1.08] as const, GROWTH_CAP = 1.35;

export interface LegendsState {
  /** Azar propio de la partida: decide qué días salen sin gastar el azar general. */
  salt: number;
  heard: string[];
  paid: string[];
  caught: Record<string, { count: number; bestKg: number }>;
  /** Minuto hasta el que no vuelve, por haber sido sacado o por haberse asustado. */
  away: Record<string, number>;
}

export const newLegends = (salt: number): LegendsState => ({ salt, heard: [], paid: [], caught: {}, away: {} });
export const legendOf = (id: string): LegendDef | undefined => legends.find((l) => l.id === id);

/** Día al que pertenece una salida: la que cruza la medianoche cuenta para el día en que empezó. */
const outingOf = (def: LegendDef, minutes: number): number => Math.floor((minutes - def.hours[0] * 60) / MINUTES_PER_DAY);

/** Si anda en sus aguas en este momento. */
export function isHere(state: LegendsState, def: LegendDef, minutes: number, weather: Weather): boolean {
  if (!inHours((minutes % MINUTES_PER_DAY) / 60, def.hours) || !def.weather.includes(weather) || minutes < (state.away[def.id] ?? 0)) return false;
  return createRng(state.salt ^ Math.imul(outingOf(def, minutes) + 1, 0x9e3779b1) ^ Math.imul(legends.indexOf(def) + 1, 0x85ebca6b)).next() < def.chance;
}

/** Se asustó: hoy ya no vuelve. */
export function scare(state: LegendsState, def: LegendDef, minutes: number): void {
  state.away[def.id] = (outingOf(def, minutes) + 1) * MINUTES_PER_DAY + def.hours[0] * 60;
}

export function weigh(state: LegendsState, def: LegendDef, rng: Rng): number {
  const best = state.caught[def.id]?.bestKg, [min, max] = def.weightKg, kg = best === undefined ? rng.range(min, max) : Math.min(max * GROWTH_CAP, best * rng.range(...GROWTH));
  return Math.round(kg * 100) / 100;
}

/** Anota la captura. Devuelve si es la primera. */
export function recordLegend(state: LegendsState, def: LegendDef, weightKg: number, minutes: number): boolean {
  const before = state.caught[def.id];
  state.caught[def.id] = { count: (before?.count ?? 0) + 1, bestKg: Math.max(before?.bestKg ?? 0, weightKg) };
  state.away[def.id] = minutes + def.restDays * MINUTES_PER_DAY;
  return before === undefined;
}

export const legendsView = (state: LegendsState, minutes: number, weather: Weather): readonly LegendView[] => legends.map((def) => {
  const record = state.caught[def.id];
  return { id: def.id, heard: state.heard.includes(def.id), count: record?.count ?? 0, bestKg: record?.bestKg ?? 0, here: isHere(state, def, minutes, weather), owed: record !== undefined && !state.paid.includes(def.id) };
});
