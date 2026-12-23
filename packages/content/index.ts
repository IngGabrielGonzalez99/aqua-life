import speciesJson from "./data/species.json" with { type: "json" };
import vehiclesJson from "./data/vehicles.json" with { type: "json" };
import pondsJson from "./data/ponds.json" with { type: "json" };
import economyJson from "./data/economy.json" with { type: "json" };
import fishingJson from "./data/fishing.json" with { type: "json" };
import farmJson from "./data/farm.json" with { type: "json" };
import cityJson from "./data/city.json" with { type: "json" };
import marketJson from "./data/market.json" with { type: "json" };
import itemsJson from "./data/items.json" with { type: "json" };
import companyJson from "./data/company.json" with { type: "json" };
import crewJson from "./data/crew.json" with { type: "json" };
import legendsJson from "./data/legends.json" with { type: "json" };
import wardrobeJson from "./data/wardrobe.json" with { type: "json" };
import type { CityDef, CompanyDef, CrewDef, EconomyDef, FarmDef, FishingDef, ItemDef, LegendDef, MarketDef, PondDef, SpeciesDef, VehicleDef, WardrobeDef } from "./types.ts";

export type * from "./types.ts";

// TypeScript infiere los JSON con tipos anchos (string, number[]); la validez real la comprueba content.test.ts.
export const species = speciesJson as unknown as readonly SpeciesDef[];
export const vehicles = vehiclesJson as readonly VehicleDef[];
export const ponds = pondsJson as readonly PondDef[];
export const economy = economyJson as unknown as EconomyDef;
export const fishing = fishingJson as unknown as FishingDef;
export const legends = legendsJson as unknown as readonly LegendDef[];
export const items = itemsJson as unknown as readonly ItemDef[];
export const farm = farmJson as unknown as FarmDef;
export const city = cityJson as unknown as CityDef;
export const market = marketJson as unknown as MarketDef;
export const company = companyJson as unknown as CompanyDef;
export const crew = crewJson as unknown as CrewDef;
export const wardrobe = wardrobeJson as unknown as WardrobeDef;
