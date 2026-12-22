export type Season = "spring" | "summer" | "autumn" | "winter";
export type RegionId = "valley" | "highlands";
export type Range = readonly [min: number, max: number];

export interface FarmProfile {
  readonly fryG: number;
  readonly harvestG: number;
  readonly maxG: number;
  /** Días de juego de alevín a talla de cosecha en condiciones óptimas. */
  readonly growthDays: number;
  /** Kilos de alimento por kilo ganado. */
  readonly fcr: number;
  readonly fryPrice: number;
  readonly tempC: { readonly optimal: Range; readonly limits: Range };
  /** Oxígeno disuelto en mg/L. */
  readonly o2: { readonly comfort: number; readonly critical: number };
  readonly maxPerM2: number;
  readonly diseaseResistance: number;
  readonly reproduction: number;
}

export interface SpeciesDef {
  readonly id: string;
  readonly name: string;
  readonly rarity: "common" | "uncommon" | "rare";
  readonly farmable: boolean;
  readonly region: RegionId;
  readonly wildWeightKg: Range;
  readonly price: { readonly wholesale: number; readonly retail: number };
  readonly demandKgPerDay: number;
  readonly seasonPeak: Season;
  readonly farm?: FarmProfile;
}

export interface VehicleDef {
  readonly id: string;
  readonly name: string;
  readonly price: number;
  readonly cargoKg: number;
  readonly speedKmh: number;
  readonly kmPerLiter: number | null;
  readonly servicePerKm: number;
  readonly tankL: number;
  readonly refrigerated: boolean;
  readonly liveWell: boolean;
}

export interface PondDef {
  readonly id: string;
  readonly name: string;
  readonly areaM2: number;
  readonly depthM: number;
  readonly price: number;
  readonly upkeepPerDay: number;
}

export interface EconomyDef {
  readonly startingMoney: number;
  readonly feed: { readonly sackKg: number; readonly sackPrice: number };
  readonly fuelPricePerLiter: number;
  readonly cityDistanceKm: number;
  readonly workerDailyWage: { readonly helper: number; readonly technician: number; readonly manager: number };
  readonly market: { readonly saturationK: number; readonly dailyRecovery: number; readonly noise: number; readonly seasonSwing: number };
  readonly regionLicense: number;
  /** Un contrato compra una cuota fija a precio estable, fuera de la saturación del mercado. */
  readonly contracts: { readonly kgPerDay: number; readonly priceFactor: number; readonly maxActive: number };
  readonly calendar: { readonly daysPerSeason: number; readonly seasons: readonly Season[]; readonly realSecondsPerGameHour: number };
  readonly climateC: Readonly<Record<RegionId, Readonly<Record<Season, number>>>>;
}
