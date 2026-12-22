import type { EconomyDef, Season } from "@aqua/content";

export const MINUTES_PER_DAY = 24 * 60;

export interface CalendarDate {
  readonly day: number;
  readonly dayOfSeason: number;
  readonly season: Season;
  readonly year: number;
  readonly hour: number;
  readonly minute: number;
}

/** Convierte los minutos de juego transcurridos (la única fuente de verdad del tiempo) en fecha. */
export function toCalendar(totalMinutes: number, calendar: EconomyDef["calendar"]): CalendarDate {
  const day = Math.floor(totalMinutes / MINUTES_PER_DAY);
  const minuteOfDay = totalMinutes - day * MINUTES_PER_DAY;
  const seasonIndex = Math.floor(day / calendar.daysPerSeason);
  const season = calendar.seasons[seasonIndex % calendar.seasons.length];
  if (season === undefined) throw new Error("El calendario no define estaciones");
  return {
    day,
    dayOfSeason: day % calendar.daysPerSeason,
    season,
    year: Math.floor(seasonIndex / calendar.seasons.length),
    hour: Math.floor(minuteOfDay / 60),
    minute: Math.floor(minuteOfDay % 60),
  };
}
