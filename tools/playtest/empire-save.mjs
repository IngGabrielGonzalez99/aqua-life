// Partida del tramo final: las dos granjas abiertas, los tres camiones y la empresa con papeles.
import { openFarm, worker } from "./crew-save.mjs";

/** Canal con peces. */
export const race = (speciesId, count, avgG, more = {}) => ({
  startedAt: 0, readyAt: 0, tempC: 13, pollution: 0.05, speciesId, count, avgG, stress: 0.05, stocked: count, stockedAt: 0, gutKg: 0, feedKg: 0, sick: 0, treatedUntil: 0, deadCount: 0, deadKg: 0,
  aerator: false, feeder: null, exchangedAt: -1440, costCents: 0, ...more,
});
export const crate = (id, speciesId, kg, more = {}) => ({ id, speciesId, kg, avgG: 420, freshness: 1, sick: false, ...more });
export const vehicle = (base, crates = [], more = {}) => ({ fuelL: 80, condition: 1, km: 120, at: null, base, cargo: { sacks: 0, gear: {}, crates, fry: null }, ...more });

/** Hoy entrega la partida de la empresa grande; `edit` recibe el estado ya preparado. */
export const openEmpire = (game, { level = 2, canals = 3, trucks = true, works = true, edit = () => undefined } = {}) => openFarm(game, {
  ponds: 4, team: [],
  edit: (s) => {
    s.moneyCents = 9_000_000;
    s.totalMinutes = 1440 * 60 + 9 * 60;
    s.ledger.soldKg = 2600;
    Object.assign(s.commerce, { delivered: 14 });
    Object.assign(s.commerce.company, { level, highlands: level >= 2 });
    for (const r of Object.values(s.commerce.rivals)) r.day = 9999;
    if (works) for (const id of ["silo", "coldroom", "plant", "smokehouse", "sierra_cold"]) s.commerce.upgrades[id] = 0;
    s.sierra.storeKg = 180;
    [race("trout", 90, 25), race("trout", 85, 190), race("trout", 150, 330), race("trout", 140, 120)].slice(0, canals).forEach((p, i) => { s.sierra.ponds[["race_a", "race_b", "race_c", "race_d"][i]] = p; });
    if (trucks) Object.assign(s.travel.owned, { truck: vehicle("valley", [crate("t1", "tilapia", 420)]), reefer: vehicle("highlands", [crate("t2", "trout", 180, { form: "smoked", avgG: 330 }), crate("t3", "trout", 240, { avgG: 330 })]), livehaul: vehicle("highlands", [crate("t4", "trout", 160, { form: "live", avgG: 330 })]) });
    s.log = { tilapia: { count: 3, bestKg: 0.6 }, trout: { count: 2, bestKg: 0.7 } };
    edit(s);
  },
});
export { worker };
