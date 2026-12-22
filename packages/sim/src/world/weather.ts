import type { Season } from "@aqua/content";
import type { Weather } from "../contracts/simulation.ts";
import type { Rng } from "../core/rng.ts";

const ODDS: Readonly<Record<Season, Readonly<Record<Weather, number>>>> = {
  spring: { clear: 45, cloudy: 27, rain: 18, storm: 3, fog: 7 },
  summer: { clear: 48, cloudy: 18, rain: 20, storm: 12, fog: 2 },
  autumn: { clear: 38, cloudy: 32, rain: 18, storm: 4, fog: 8 },
  winter: { clear: 40, cloudy: 32, rain: 8, storm: 0, fog: 20 },
};

/** Horas a las que puede cambiar el clima. */
export const WEATHER_BLOCK_HOURS = 6;

export function rollWeather(season: Season, hour: number, rng: Rng): Weather {
  const entries = Object.entries(ODDS[season]) as [Weather, number][];
  // La niebla se disipa con el sol: solo puede empezar de noche o al amanecer.
  const usable = entries.filter(([weather]) => weather !== "fog" || hour < 6);
  let roll = rng.range(0, usable.reduce((sum, [, odds]) => sum + odds, 0));
  for (const [weather, odds] of usable) {
    roll -= odds;
    if (roll < 0) return weather;
  }
  return "clear";
}

const WEATHER_TEMP: Readonly<Record<Weather, number>> = { clear: 1, cloudy: -1, rain: -3, storm: -4, fog: -3 };

/** Mínima antes del amanecer y máxima a media tarde. */
export function airTemperature(seasonMeanC: number, hour: number, weather: Weather): number {
  return seasonMeanC - 4.5 * Math.cos(((hour - 3.5) / 24) * 2 * Math.PI) + WEATHER_TEMP[weather];
}
