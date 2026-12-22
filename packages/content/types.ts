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

/** Manejo en unidades físicas: cada motor de juego lo aplica a su propio modelo. */
export interface HandlingDef {
  /** Aceleración y frenado en m/s², vacío y sobre pavimento. */
  readonly accel: number;
  readonly brake: number;
  readonly reverseKmh: number;
  readonly turnRadiusM: number;
  /** Aceleración lateral máxima en m/s² antes de abrirse en la curva. */
  readonly grip: number;
  readonly lengthM: number;
  readonly widthM: number;
  /** Se inclina hacia dentro de la curva. */
  readonly leans: boolean;
}

export interface VehicleDef {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly price: number;
  readonly cargoKg: number;
  readonly speedKmh: number;
  readonly kmPerLiter: number | null;
  readonly servicePerKm: number;
  /** Kilómetros que aguanta sin servicio. 0 = no se desgasta. */
  readonly lifeKm: number;
  readonly tankL: number;
  /** Combustible con el que se entrega. */
  readonly startL: number;
  readonly towPrice: number;
  readonly handling: HandlingDef;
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

export interface BiteProfile {
  /** Peso relativo en el sorteo de especies, antes de hora, clima, profundidad y carnada. */
  readonly weight: number;
  readonly depthM: Range;
  /** Horas de actividad. Si la primera es mayor, el tramo cruza la medianoche. */
  readonly hours: Range;
  readonly rain: number;
  /** Fuerza de 0 a 1 de un ejemplar de tamaño medio. */
  readonly strength: number;
  readonly windowSeconds: number;
  /** Qué tanto pica fuera de su horario, de 0 a 1. Si falta, vale el general. */
  readonly offHours?: number;
}

export interface FishingDef {
  readonly bite: Readonly<Record<string, BiteProfile>>;
  readonly wait: { readonly minSeconds: number; readonly maxSeconds: number };
  readonly freshnessHours: number;
  readonly backpackKg: number;
  readonly villagePriceFactor: number;
  readonly standHours: Range;
}

interface ItemBase {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly price: number;
}
export interface RodDef extends ItemBase { readonly kind: "rod"; readonly tier: number; readonly strength: number; readonly castM: number; readonly reelSpeed: number }
export interface BackpackDef extends ItemBase { readonly kind: "backpack"; readonly tier: number; readonly capacityKg: number; readonly freshnessFactor: number }
export interface BaitDef extends ItemBase { readonly kind: "bait"; readonly uses: number; readonly attracts: Readonly<Record<string, number>> }
export interface EquipmentDef extends ItemBase { readonly kind: "equipment"; readonly role: "kit" | "aerator" | "feeder"; readonly weightKg: number }
export type ItemDef = RodDef | BackpackDef | BaitDef | EquipmentDef;

/** Terreno de la propiedad donde cabe un estanque. Su posición en el mundo la decide el cliente. */
export interface SiteDef { readonly id: string; readonly name: string; /** Cómo se llama antes de excavarlo. */ readonly land: string; readonly pondId: string; readonly buildHours: number }

export interface FarmDef {
  readonly sites: readonly SiteDef[];
  readonly feed: { readonly villageSackPrice: number; readonly deliveryFee: number; readonly storeKg: number; readonly creditSacks: number };
  /** Los alevines viajan en bolsa con oxígeno: aguantan sin bajas `safeHours` y ninguno pasa de `lastHours`. */
  readonly fryBag: { readonly safeHours: number; readonly lastHours: number };
  readonly exchange: { readonly share: number; readonly pricePerM3: number; readonly cooldownHours: number };
  readonly treatment: { readonly pricePerM3: number; readonly hours: number };
  readonly aeratorO2: number;
  readonly feederKg: number;
  readonly buyer: { readonly priceFactor: number; readonly hours: Range; readonly sickFactor: number };
  readonly crateFreshnessHours: number;
}

export interface CityDef {
  readonly name: string;
  readonly forSale: readonly string[];
  readonly hours: Range;
  readonly fuelHours: Range;
  /** Desde `bulkSacks` costales en la misma compra, cada uno cuesta `bulkPrice`. */
  readonly feed: { readonly bulkSacks: number; readonly bulkPrice: number };
  readonly fryFactor: number;
  readonly gearFactor: number;
  readonly fish: { readonly priceFactor: number };
  readonly bus: { readonly price: number; readonly minutes: number; readonly hours: Range };
  readonly tow: { readonly minutes: number; readonly reserveL: number };
  readonly fryBagKg: number;
  /** Lo que pesa menos que esto se lleva encima, sin vehículo. */
  readonly handCarryKg: number;
  readonly wear: { readonly offroad: number; readonly loaded: number; readonly weakBelow: number; readonly stallPerKm: number };
  /** Consumo extra con la carga completa. */
  readonly fuelLoaded: number;
}
