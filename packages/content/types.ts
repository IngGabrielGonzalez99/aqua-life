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
  readonly workerDailyWage: Readonly<Record<RoleId, number>>;
  readonly market: { readonly saturationK: number; readonly dailyRecovery: number; readonly noise: number; readonly seasonSwing: number };
  readonly regionLicense: number;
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
  /** Parte del precio que se paga por pescado enfermo, donde lo aceptan. */
  readonly sickFactor: number;
  /** Horas que dura la cosecha en hielo. */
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
  readonly bus: { readonly price: number; readonly minutes: number; readonly hours: Range };
  readonly tow: { readonly minutes: number; readonly reserveL: number };
  readonly fryBagKg: number;
  /** Lo que pesa menos que esto se lleva encima, sin vehículo. */
  readonly handCarryKg: number;
  readonly wear: { readonly offroad: number; readonly loaded: number; readonly weakBelow: number; readonly stallPerKm: number };
  /** Consumo extra con la carga completa. */
  readonly fuelLoaded: number;
}

/** Quien compra al momento. `factor` va sobre el mayoreo y `depth` dice cuánto aguanta antes de bajar el precio. */
export interface BuyerDef {
  readonly id: string;
  readonly name: string;
  readonly channel: "wholesale" | "retail";
  readonly factor: number;
  readonly depth: number;
  readonly hours: Range;
  readonly minKg: number;
  readonly minFresh: number;
  /** Parte de la talla de cosecha. */
  readonly minSize: number;
  readonly takesSick: boolean;
}
export type StallLevel = "low" | "fair" | "high";
/** Quien pide entregas periódicas a precio fijo. */
export interface ClientDef {
  readonly id: string;
  readonly name: string;
  /** Comprador en cuyo local se entrega. */
  readonly at: string;
  readonly species: readonly string[];
  readonly kg: Range;
  readonly every: Range;
  readonly deliveries: Range;
  readonly factor: Range;
  readonly minFresh: number;
  readonly minSize: number;
  /** Entregas cumplidas con otros clientes antes de que se fije en ti. */
  readonly afterDeliveries: number;
}
export interface RivalDef { readonly id: string; readonly name: string; readonly species: readonly string[]; readonly every: Range; readonly kg: Range }
export interface MarketEventDef { readonly id: string; readonly name: string; readonly text: string; readonly season: Season; /** Días de la estación, contando desde 0. */ readonly from: number; readonly to: number; readonly wholesale: number; readonly retail: number; readonly demand: number }
export interface ShockDef { readonly id: string; readonly name: string; readonly text: string; readonly factor: number; readonly days: Range; /** `null` = todas. */ readonly species: readonly string[] | null }
/** Obra de almacén en la granja. */
export interface UpgradeDef { readonly id: string; readonly name: string; readonly description: string; readonly price: number; readonly buildHours: number; readonly feedKg: number; readonly crateKg: number; /** Cuántas veces más dura la cosecha dentro. */ readonly keep: number; readonly powerPerDay: number }

export interface MarketDef {
  readonly buyers: readonly BuyerDef[];
  readonly trend: { readonly pull: number; readonly noise: number; readonly historyDays: number };
  readonly stall: { /** Se paga solo los días que abre con mercancía. */ readonly rentPerDay: number; readonly commission: number; readonly hours: Range; readonly capacityKg: number; /** Parte de la demanda diaria que pasa por el puesto. */ readonly demandShare: number; readonly iceFactor: number; readonly levels: Readonly<Record<StallLevel, { readonly price: number; readonly demand: number }>> };
  readonly contracts: {
    readonly maxActive: number; readonly maxOffers: number; readonly offerDays: number; readonly offerChance: number;
    /** Días antes de la fecha en que ya reciben la entrega. */
    readonly earlyDays: number;
    /** Parte del valor de la entrega que se cobra por fallar. */
    readonly penalty: number;
    readonly startReputation: number; readonly deliverReputation: number; readonly doneReputation: number; readonly missReputation: number;
    /** Lo que sube el precio con la confianza al máximo. */
    readonly reputationBonus: number;
  };
  readonly clients: readonly ClientDef[];
  readonly rivals: readonly RivalDef[];
  readonly rivalry: { readonly noticeDays: number; readonly cityShare: number; readonly stallDemand: number; readonly stallDays: number };
  readonly events: readonly MarketEventDef[];
  readonly shocks: { readonly dailyChance: number; readonly list: readonly ShockDef[] };
  readonly upgrades: readonly UpgradeDef[];
}

// ---------- Personal ----------

export type RoleId = "helper" | "technician" | "driver" | "manager";
export type SkillId = "field" | "water" | "packing" | "driving" | "command";
export type ShiftId = "morning" | "evening" | "night";
export type TaskId = "feed" | "harvest" | "stock" | "clean" | "water" | "health" | "pack" | "haul" | "manage";

export interface TaskDef { readonly id: TaskId; readonly name: string; readonly description: string; readonly skill: SkillId; /** Lo que tarda alguien de ritmo normal. */ readonly minutes: number; readonly perKg: number }
export interface RoleDef { readonly id: RoleId; readonly name: string; readonly description: string; /** En el orden en que las hace si no se le pide otra cosa. */ readonly tasks: readonly TaskId[]; readonly odds: number }
/** Manera de ser. `pace` multiplica el ritmo y `care` se suma a la responsabilidad. */
export interface TraitDef { readonly id: string; readonly name: string; readonly text: string; readonly pace: number; readonly care: number; readonly learn?: number; readonly skill?: number; readonly late?: number }

export interface CrewDef {
  readonly maxStaff: number;
  readonly board: { readonly size: number; /** Cada cuántos días cambian los papelitos. */ readonly days: number; readonly adPrice: number };
  readonly shifts: Readonly<Record<ShiftId, { readonly name: string; readonly hours: Range; readonly pay: number }>>;
  readonly skills: Readonly<Record<SkillId, string>>;
  readonly tasks: readonly TaskDef[];
  readonly roles: readonly RoleDef[];
  readonly traits: readonly TraitDef[];
  readonly skill: Range;
  readonly care: Range;
  readonly pace: Range;
  readonly wage: { readonly base: number; readonly perSkill: number; /** Límites de lo que se puede pagar, respecto al salario base del puesto. */ readonly least: number; readonly most: number };
  /** Probabilidad de fallar una tarea: baja con oficio, responsabilidad y orientación; sube con la carga pendiente. */
  readonly errors: { readonly floor: number; readonly unskilled: number; readonly alone: number; readonly guided: number; readonly perPending: number; readonly calmPending: number };
  /** Lo que cuesta el poco oficio aunque no falle: alimento tirado, cosecha golpeada y malos tratos al vender. */
  readonly craft: { readonly feedWaste: number; readonly roughHarvest: number; readonly bargain: Range };
  readonly guide: { readonly playerHours: number; readonly managerHours: number; readonly learn: number };
  readonly learn: number;
  readonly lateOdds: number;
  readonly mood: { readonly start: number; readonly best: number; readonly rise: number; readonly underpaid: number; /** Ánimo mínimo al que llega quien solo espera un aumento. */ readonly patience: number; /** Por debajo de esta parte de lo justo, se termina yendo. */ readonly insult: number; readonly unpaid: number; readonly quitBelow: number; readonly fairGap: number };
  readonly packing: { readonly quality: number; readonly keep: number; readonly maxKg: number };
  readonly haul: { readonly legMinutes: number; readonly cityMinutes: number; readonly leaveHours: Range; readonly minKg: number; /** Desde este oficio reparte la carga entre compradores. */ readonly splitSkill: number; readonly serviceBelow: number; readonly stallKg: number; /** Hasta qué distancia del centro de la granja va por el vehículo. */ readonly reachM: number };
  readonly orders: { readonly reserve: number; readonly feedSacks: number; /** Días de alimento que procuran tener, aunque el mínimo pedido sea menor. */ readonly feedDays: number };
  readonly names: readonly { readonly name: string; readonly bun: boolean }[];
}
