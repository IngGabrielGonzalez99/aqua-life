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
  /** Aguanta la carretera a la capital. */
  readonly longHaul?: boolean;
}

export interface PondDef {
  readonly id: string;
  readonly name: string;
  readonly areaM2: number;
  readonly depthM: number;
  readonly price: number;
  readonly upkeepPerDay: number;
  /** Solo los canales: litros por segundo que admite. El agua del arroyo pasa de largo y trae el oxígeno. */
  readonly maxLps?: number;
}

export interface EconomyDef {
  readonly startingMoney: number;
  /** Con lo que empieza una partida de prueba, donde todo está al alcance. */
  readonly trialMoney: number;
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

/** Quien cuenta la historia de un pez legendario y paga por saber que es cierta. */
export type TellerId = "meche" | "chuy" | "perla" | "fonda" | "anzuelo";
export type WeatherId = "clear" | "cloudy" | "rain" | "storm" | "fog";

/** Un pez único, con nombre. No se vende: se saca, se suelta y vuelve más grande. */
export interface LegendDef {
  readonly id: string;
  readonly name: string;
  /** Qué clase de pez es. */
  readonly kind: string;
  readonly region: RegionId;
  readonly weightKg: Range;
  /** Aparece entre estas horas, con uno de estos climas. */
  readonly hours: Range;
  readonly weather: readonly WeatherId[];
  readonly bait: string;
  readonly minDepthM: number;
  /** Probabilidad de que aparezca un día en que se cumple lo demás. */
  readonly chance: number;
  /** Puede pasar de 1, que es el más fuerte de los peces comunes. */
  readonly strength: number;
  /** Cuántas veces más aguanta que un pez común de su fuerza, siempre mayor que 1. */
  readonly grit: number;
  readonly windowSeconds: number;
  /** Días que descansa después de que lo sacan. */
  readonly restDays: number;
  readonly prize: number;
  readonly teller: TellerId;
  /** Capturas que hacen falta para que le cuenten la historia al jugador. */
  readonly afterCatches: number;
  readonly tale: string;
  readonly clue: string;
  readonly thanks: string;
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
export interface SiteDef { readonly id: string; readonly name: string; /** Cómo se llama antes de excavarlo. */ readonly land: string; readonly pondId: string; readonly buildHours: number; /** Sin región, está en el valle. */ readonly region?: RegionId; /** Nivel de empresa que hace falta para construir. */ readonly minLevel?: number }

/** Cada región tiene su bodega, su patio y su camino. `x` y `z` son el centro de la granja en el mundo. */
export interface RegionDef { readonly name: string; readonly x: number; readonly z: number; /** Hasta qué distancia del centro un vehículo está en la granja. */ readonly reachM: number; readonly storeKg: number; readonly deliveryFee: number; readonly kmToCity: number }
/** El arroyo de la sierra: el caudal cambia con la estación y se reparte entre los canales abiertos. */
export interface StreamDef {
  readonly flowLps: Readonly<Record<Season, number>>;
  /** Oxígeno (mg/L) que gasta cada kilo de pez con un litro por segundo. */
  readonly o2PerKg: number;
  /** Parte de la suciedad que se lleva cada vuelta completa de agua. */
  readonly renewal: number;
  /** Cuánto sigue el agua a la temperatura del aire. */
  readonly airShare: number;
  readonly dry: { readonly chance: number; readonly factor: number; readonly days: Range };
}

export interface FarmDef {
  readonly sites: readonly SiteDef[];
  readonly regions: Readonly<Record<RegionId, RegionDef>>;
  readonly stream: StreamDef;
  /** Horas que aguanta un pez vivo en la tina de espera. */
  readonly liveTankHours: number;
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
  /** Viaje al mercado grande. No se maneja: el camión se va por la carretera y regresa. */
  readonly capital: { readonly name: string; readonly km: number; readonly outMinutes: number; readonly backMinutes: number; readonly toll: number; /** Allá solo compran con factura: nivel de empresa que las da. */ readonly minLevel: number; /** Horas en que conviene salir. */ readonly hours: Range };
}

/** Cómo se vende: "whole" es entero y en hielo. */
export type ProductForm = "fillet" | "smoked" | "live";
export interface FormDef { readonly name: string; /** Kilos de producto por kilo de pescado. */ readonly yield: number; /** Precio por kilo respecto al entero. */ readonly value: number; /** Demanda respecto al entero. */ readonly demand: number; /** Cuántas veces más dura en hielo. */ readonly keep: number }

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
  readonly accepts: readonly ("whole" | ProductForm)[];
}
export type StallLevel = "low" | "fair" | "high";
/** Quien pide entregas periódicas a precio fijo. */
export interface ClientDef {
  readonly id: string;
  readonly name: string;
  /** Comprador en cuyo local se entrega. */
  readonly at: string;
  /** Especies, o "especie:presentación". */
  readonly species: readonly string[];
  readonly kg: Range;
  readonly every: Range;
  readonly deliveries: Range;
  readonly factor: Range;
  readonly minFresh: number;
  readonly minSize: number;
  /** Entregas cumplidas con otros clientes antes de que se fije en ti. */
  readonly afterDeliveries: number;
  readonly minLevel?: number;
  /** Solo aparece cuando ya se trabaja en esa región. */
  readonly region?: RegionId;
  /** Exige el sello de calidad. */
  readonly seal?: boolean;
}
export interface RivalDef { readonly id: string; readonly name: string; readonly species: readonly string[]; readonly every: Range; readonly kg: Range; readonly minLevel?: number }
export interface MarketEventDef { readonly id: string; readonly name: string; readonly text: string; readonly season: Season; /** Días de la estación, contando desde 0. */ readonly from: number; readonly to: number; readonly wholesale: number; readonly retail: number; readonly demand: number }
export interface ShockDef { readonly id: string; readonly name: string; readonly text: string; readonly factor: number; readonly days: Range; /** `null` = todas. */ readonly species: readonly string[] | null }
/** Transformación por tandas. */
export interface ProcessDef { readonly form: ProductForm; readonly species: readonly string[]; readonly maxKg: number; readonly hours: number; readonly hoursPerKg: number; readonly costPerKg: number }
/** Obra de almacén o de proceso en la granja. */
export interface UpgradeDef { readonly id: string; readonly name: string; readonly description: string; readonly price: number; readonly buildHours: number; readonly feedKg: number; readonly crateKg: number; /** Cuántas veces más dura la cosecha dentro. */ readonly keep: number; readonly powerPerDay: number; readonly minLevel?: number; readonly region?: RegionId; readonly process?: ProcessDef }

export interface MarketDef {
  readonly buyers: readonly BuyerDef[];
  readonly forms: Readonly<Record<ProductForm, FormDef>>;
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

// ---------- Empresa ----------

/** Escalón de la empresa. `needs` son metas cumplidas de verdad, no solo dinero. */
export interface CompanyLevelDef {
  readonly id: string; readonly name: string; readonly text: string; readonly price: number;
  readonly needs: { readonly soldKg?: number; readonly delivered?: number; readonly staff?: number; readonly highlandPonds?: number };
  readonly staff: number; readonly contracts: number; /** Préstamo máximo. */ readonly loan: number; /** Parte de la ganancia de la estación que se paga de impuestos. */ readonly tax: number;
}
export interface CompanyDef {
  readonly levels: readonly CompanyLevelDef[];
  readonly loan: { readonly amounts: readonly number[]; readonly interest: number; readonly days: number; readonly lateFee: number; /** Pagos fallados con los que ya no prestan. */ readonly badAfter: number };
  readonly seal: { readonly price: number; readonly minLevel: number; readonly bonus: number; readonly auditEvery: Range; readonly maxPollution: number; readonly maxCrowding: number; readonly strikes: number; readonly buyers: readonly string[] };
}

// ---------- Personal ----------

export type RoleId = "helper" | "technician" | "driver" | "manager";
export type SkillId = "field" | "water" | "packing" | "driving" | "command";
export type ShiftId = "morning" | "evening" | "night";
export type TaskId = "feed" | "harvest" | "stock" | "clean" | "water" | "health" | "pack" | "process" | "haul" | "manage";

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
  readonly haul: { readonly legMinutes: number; readonly cityMinutes: number; readonly leaveHours: Range; readonly minKg: number; /** Desde este oficio reparte la carga entre compradores. */ readonly splitSkill: number; readonly serviceBelow: number; readonly stallKg: number; /** Hora límite para salir rumbo a la capital. */ readonly capitalBefore: number; /** Lo que añade a cada trayecto pasar por la otra granja. */ readonly detourMinutes: number };
  readonly orders: { readonly reserve: number; readonly feedSacks: number; /** Días de alimento que procuran tener, aunque el mínimo pedido sea menor. */ readonly feedDays: number };
  readonly names: readonly { readonly name: string; readonly bun: boolean }[];
}

// ---------- Aspecto del jugador ----------

/** Lo que se elige de una lista. Los tonos traen su color. */
export type TraitField = "build" | "figure" | "face" | "skin" | "eyes" | "hair" | "hairColor" | "beard" | "freckles" | "glasses";
export type GarmentField = "hat" | "top" | "layer" | "bottom" | "shoes";
export type LookField = TraitField | GarmentField | `${GarmentField}Color`;
/** Aspecto completo: un identificador por campo. No cambia ninguna regla del juego. */
export type Look = Readonly<Record<LookField, string>>;
export interface ChoiceDef { readonly id: string; readonly name: string; readonly hex?: string }
export interface GarmentDef { readonly id: string; readonly name: string; /** Telas en que existe. */ readonly colors: readonly string[]; /** Prendas que ya trae incluidas. */ readonly replaces?: readonly GarmentField[] }
export interface WardrobeDef {
  readonly cloths: readonly Required<ChoiceDef>[];
  readonly choices: Readonly<Record<TraitField, readonly ChoiceDef[]>>;
  readonly garments: Readonly<Record<GarmentField, readonly GarmentDef[]>>;
  /** Personajes listos para elegir. El primero es el de siempre. */
  readonly presets: readonly { readonly id: string; readonly name: string; readonly about: string; readonly look: Look }[];
}
