import { city, crew, farm as farmDef, items, market, vehicles } from "@aqua/content";
import type { RegionId, VehicleDef } from "@aqua/content";
import { ageBag, sackKg } from "../aquaculture/farm.ts";
import type { Crate, Hands } from "../aquaculture/farm.ts";
import type { Place, TravelView, VehicleView } from "../contracts/simulation.ts";

type FryBag = Extract<Hands, { kind: "fry" }>;

export interface CargoState { sacks: number; gear: Record<string, number>; crates: Crate[]; fry: FryBag | null }
export interface VehicleState { fuelL: number; /** 1 = recién salido del taller, 0 = apenas camina. */ condition: number; km: number; /** `null` = en su lugar, en el patio de `base`. */ at: Place | null; base: RegionId; cargo: CargoState }
export interface TravelState { owned: Record<string, VehicleState>; driving: string | null; /** Dónde quedó el jugador al guardar. */ place: Place | null; visitedCity: boolean }

export function getVehicle(id: string): VehicleDef | undefined { return vehicles.find((v) => v.id === id); }
const emptyCargo = (): CargoState => ({ sacks: 0, gear: {}, crates: [], fry: null });
export const newVehicle = (def: VehicleDef, at: Place | null): VehicleState => ({ fuelL: def.startL, condition: 1, km: 0, at, base: "valley", cargo: emptyCargo() });
export function newTravel(): TravelState {
  const bicycle = getVehicle("bicycle");
  return { owned: bicycle ? { bicycle: newVehicle(bicycle, null) } : {}, driving: null, place: null, visitedCity: false };
}

export function gearKg(id: string): number { const item = items.find((i) => i.id === id); return item?.kind === "equipment" ? item.weightKg : 0; }
export const cargoKg = (c: CargoState): number =>
  c.sacks * sackKg + Object.entries(c.gear).reduce((sum, [id, n]) => sum + gearKg(id) * n, 0) + c.crates.reduce((sum, crate) => sum + crate.kg, 0) + (c.fry ? city.fryBagKg : 0);
export const loadShare = (def: VehicleDef, v: VehicleState): number => Math.min(1, cargoKg(v.cargo) / def.cargoKg);

export interface Performance { readonly speed: number; readonly accel: number; readonly brake: number }
/** Cuánto rinde respecto a lo nominal: la carga pesa al arrancar y al frenar; el descuido quita fuerza. */
export function performanceOf(def: VehicleDef, share: number, condition: number): Performance {
  const { weakBelow } = city.wear, worn = def.lifeKm > 0 ? Math.max(0, weakBelow - condition) / weakBelow : 0;
  return { speed: (1 - 0.14 * share) * (1 - 0.5 * worn), accel: (1 - 0.45 * share) * (1 - 0.45 * worn), brake: (1 - 0.3 * share) * (1 - 0.2 * worn) };
}

export interface DriveOutcome { readonly ranDry: boolean; /** Probabilidad de que el motor se apague en este tramo. */ readonly stallOdds: number }
/** Gasta combustible y desgasta según lo recorrido. Sin combustible no avanza nada. */
export function driveKm(def: VehicleDef, v: VehicleState, km: number, offroad: boolean): DriveOutcome {
  const share = loadShare(def, v), { wear } = city, before = v.fuelL;
  v.km += km;
  if (def.kmPerLiter !== null) v.fuelL = Math.max(0, v.fuelL - (km / def.kmPerLiter) * (1 + city.fuelLoaded * share) * (offroad ? 1.25 : 1));
  if (def.lifeKm > 0) v.condition = Math.max(0, v.condition - (km / def.lifeKm) * (1 + wear.loaded * share) * (offroad ? wear.offroad : 1));
  return { ranDry: before > 0 && v.fuelL === 0, stallOdds: def.lifeKm > 0 ? Math.max(0, wear.weakBelow - v.condition) * wear.stallPerKm * km : 0 };
}

export const serviceCents = (def: VehicleDef, v: VehicleState): number => Math.round((1 - v.condition) * def.lifeKm * def.servicePerKm * 100);

/** Cuánto más dura una caja bien empacada o ya procesada. */
export const iceOf = (crate: Crate): number => (crate.packed ? crew.packing.keep : 1) * (crate.form ? market.forms[crate.form].keep : 1);
/** La caja fría conserva la cosecha como un cuarto frío. */
const REEFER_KEEP = 10;
/** Horas que aguanta el pez vivo en los tanques del camión. */
const LIVE_TRUCK_HOURS = 60;

/** Los tanques solo llevan peces vivos, y los peces vivos solo viajan en tanques. */
export const canCarry = (def: VehicleDef, crate: Crate): boolean => def.liveWell === (crate.form === "live");
/** El vehículo está en la granja de esa región. */
export function isAt(v: VehicleState, region: RegionId): boolean {
  const { x, z, reachM } = farmDef.regions[region];
  return v.at === null ? v.base === region : Math.hypot(v.at.x - x, v.at.z - z) < reachM;
}

/** El hielo se derrite y los alevines respiran también dentro del vehículo. Devuelve las bolsas que se perdieron. */
export function ageCargo(state: TravelState, hours: number): number[] {
  const lost: number[] = [];
  for (const [id, v] of Object.entries(state.owned)) {
    const cold = getVehicle(id)?.refrigerated ? REEFER_KEEP : 1;
    for (const crate of v.cargo.crates) crate.freshness = crate.form === "live" ? Math.max(0.41, crate.freshness - (0.6 * hours) / LIVE_TRUCK_HOURS) : Math.max(0, crate.freshness - hours / (farmDef.crateFreshnessHours * Math.max(cold, iceOf(crate))));
    if (v.cargo.fry && !ageBag(v.cargo.fry, hours)) { lost.push(v.cargo.fry.packed); v.cargo.fry = null; }
  }
  return lost;
}

/** Pasa cajas de un sitio a otro hasta `maxKg`; la última se parte si no cabe entera. */
export function moveCrates(from: Crate[], to: Crate[], maxKg: number, newId: () => string): { left: Crate[]; movedKg: number } {
  const left: Crate[] = [];
  let room = maxKg;
  for (const crate of from) {
    const kg = Math.min(crate.kg, room);
    if (kg < 0.05) { left.push(crate); continue; }
    room -= kg;
    const whole = kg >= crate.kg - 1e-9, twin = to.find((c) => c.speciesId === crate.speciesId && c.form === crate.form && c.sick === crate.sick && !c.packed === !crate.packed && Math.abs(c.avgG - crate.avgG) < 0.5 && Math.abs(c.freshness - crate.freshness) < 1e-6);
    if (twin) twin.kg += kg;
    else to.push(whole ? crate : { ...crate, id: newId(), kg });
    if (!whole) left.push({ ...crate, kg: crate.kg - kg });
  }
  return { left, movedKg: maxKg - room };
}

export function travelView(state: TravelState, away: Readonly<Record<string, string>>, cityOpen: boolean, fuelOpen: boolean): TravelView {
  const list = vehicles.flatMap((def): VehicleView[] => {
    const v = state.owned[def.id];
    if (!v) return [];
    const { cargo } = v;
    return [{
      id: def.id, name: def.name, fuelL: v.fuelL, tankL: def.tankL, condition: v.condition, km: v.km, at: v.at, base: v.base, liveWell: def.liveWell, refrigerated: def.refrigerated, longHaul: def.longHaul ?? false, cargoKg: cargoKg(cargo), capacityKg: def.cargoKg, serviceCents: serviceCents(def, v), outWith: away[def.id] ?? null, towCents: def.towPrice * 100,
      cargo: { sacks: cargo.sacks, gear: cargo.gear, crates: cargo.crates, fry: cargo.fry ? { speciesId: cargo.fry.speciesId, count: cargo.fry.count, hoursLeft: Math.max(0, farmDef.fryBag.safeHours - cargo.fry.ageHours) } : null },
    }];
  });
  return { driving: state.driving, place: state.place, visitedCity: state.visitedCity, vehicles: list, cityOpen, fuelOpen };
}
