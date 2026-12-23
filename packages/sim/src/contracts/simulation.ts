import type { Look, ProductForm, RegionId, RoleId, Season, ShiftId, SkillId, StallLevel, TaskId, TellerId, WeatherId } from "@aqua/content";
import type { CalendarDate } from "../core/clock.ts";
import type { DeathCause } from "../aquaculture/farm.ts";
import type { Stage, WaterState } from "../aquaculture/growth.ts";
import type { Result } from "../core/result.ts";

/**
 * Frontera del juego. Un cliente (Three.js hoy, Unity o Unreal después) solo puede:
 * enviar comandos, avanzar el tiempo, leer instantáneas y escuchar eventos.
 */
export interface Simulation {
  /** Avanza en pasos fijos; el sobrante se guarda para la llamada siguiente. */
  advance(realSeconds: number): void;
  dispatch<K extends keyof Commands>(type: K, payload: Commands[K]): Result<void, CommandError>;
  snapshot(): GameSnapshot;
  /** Dinero que daría vender ahora esas piezas, en centavos. */
  quoteCatch(stackIds: readonly string[]): number;
  /** Lo que pagaría un comprador ahora mismo, antes de descontar el crédito, o por qué no compra. */
  quoteSale(buyerId: string, from: GoodsPlace, shares: SaleShares): SaleQuote;
  /** Lo mismo para un viaje a la capital, contando la frescura que se pierde en el camino. */
  quoteCapital(vehicleId: string, shares: SaleShares): CapitalQuote;
  /** Precios, noticias, pedidos y almacén. Se calcula al pedirlo: es para las pantallas, no para cada cuadro. */
  market(): MarketView;
  on<K extends keyof GameEvents>(type: K, handler: (event: GameEvents[K]) => void): () => void;
  save(): SaveFile;
}

export type CommandError =
  | "not_enough_money"
  | "not_enough_space"
  | "not_available_here"
  | "already_owned"
  | "closed"
  | "wrong_state"
  | "unknown_id"
  | "hands_full"
  | "hands_empty"
  | "no_rod"
  | "too_soon"
  | "nothing_to_do"
  | "no_credit"
  | "no_fuel"
  | "no_vehicle"
  | "sick"
  | "not_fresh"
  | "too_small"
  | "too_little"
  /** Ese comprador no quiere esa presentación. */
  | "wrong_form"
  /** Hace falta subir de nivel la empresa. */
  | "no_papers"
  | "too_many"
  /** Un trabajador anda con ese vehículo. */
  | "vehicle_out";

/** Dónde está la mercancía: "farm" (junto a la bodega del valle), "sierra" (junto a la de la sierra), "pack" (mochila) o el identificador de un vehículo. */
export type GoodsPlace = string;
/** Parte de cada especie o "especie:presentación" que se vende, de 0 a 1. Lo que no aparece no se vende. */
export type SaleShares = Readonly<Record<string, number>>;
export interface SaleQuote { readonly cents: number; readonly kg: number; readonly refused: CommandError | null }

/** Punto del mundo. Lo mide y lo interpreta el cliente; las reglas solo lo guardan. */
export interface Place { readonly x: number; readonly z: number; readonly yaw: number }

/** Comandos del juego. Cada fase añade los suyos sin cambiar los existentes. */
export interface Commands {
  "time.setSpeed": { readonly speed: TimeSpeed };
  "time.sleep": Record<string, never>;
  /** Cambia el aspecto del jugador. No cuesta ni altera ninguna regla. */
  "player.dress": { readonly look: Look };
  /** La profundidad la mide el cliente en su terreno; las reglas solo la usan para elegir especie. */
  "fishing.cast": { readonly distanceM: number; readonly depthM: number; /** Aguas donde cae el anzuelo. Sin decirlo, el lago del valle. */ readonly region?: RegionId; /** Pez legendario junto al que cayó, según el cliente. */ readonly legendId?: string | null };
  "fishing.hook": Record<string, never>;
  "fishing.reel": { readonly pulling: boolean };
  /** Qué hacer con el pez en la mano. */
  "fishing.resolve": { readonly keep: boolean };
  "fishing.cancel": Record<string, never>;
  "inventory.discard": { readonly stackId: string };
  /** Toma en la mano lo que haya en ese espacio de la barra. Vacío o nulo: manos libres. */
  "inventory.hold": { readonly slot: number | null };
  /** Cambia lo que va en un espacio de la barra. Nulo lo deja vacío. */
  "inventory.arrange": { readonly slot: number; readonly itemId: string | null };
  "inventory.useBait": { readonly itemId: string | null };
  "shop.sellCatch": { readonly stackIds: readonly string[] };
  "shop.buy": { readonly itemId: string };
  /** Un costal al hombro o llevado a la bodega. A crédito se descuenta de la próxima cosecha. */
  "shop.buyFeed": { readonly deliver: boolean; readonly credit: boolean };
  "shop.buyFry": { readonly speciesId: string; readonly count: number };
  "farm.build": { readonly siteId: string };
  "farm.deposit": { readonly region?: RegionId };
  /** Deja lo que se lleva en las manos. Se pierde. */
  "farm.dropHands": Record<string, never>;
  "farm.stock": { readonly siteId: string };
  "farm.feed": { readonly siteId: string; readonly kg: number };
  "farm.exchangeWater": { readonly siteId: string };
  "farm.treat": { readonly siteId: string };
  "farm.removeDead": { readonly siteId: string };
  "farm.install": { readonly siteId: string; readonly itemId: string };
  "farm.fillFeeder": { readonly siteId: string };
  "farm.setFeeder": { readonly siteId: string; readonly hours: readonly number[]; readonly ration: number };
  /** `live` los pasa a la tina de espera: hace falta el camión de peces vivos en esa granja. */
  "farm.harvest": { readonly siteId: string; readonly share: number; readonly live?: boolean };
  /** Compuerta de un canal, de 0 a 1. */
  "farm.setGate": { readonly siteId: string; readonly gate: number };
  /** Mete una tanda a la sala de proceso de esa granja. */
  "plant.start": { readonly region: RegionId; readonly speciesId: string; readonly kg: number };
  "vehicle.buy": { readonly vehicleId: string; /** Dónde lo entregan. */ readonly at: Place };
  "vehicle.board": { readonly vehicleId: string };
  "vehicle.leave": { readonly at: Place };
  /** Tramo recorrido, en kilómetros del juego. El cliente mueve; las reglas cobran combustible y desgaste. */
  "vehicle.drive": { readonly km: number; readonly offroad: boolean };
  "vehicle.bump": { readonly speedKmh: number };
  "vehicle.refuel": { readonly vehicleId: string; readonly liters: number };
  "vehicle.service": { readonly vehicleId: string };
  /** La grúa lo deja junto a la casa con un poco de combustible. Si no alcanza el dinero, cobra lo que haya. */
  "vehicle.tow": { readonly vehicleId: string; readonly to?: RegionId };
  /** Pasa al vehículo lo que se lleva en brazos, o al revés. */
  "cargo.stow": { readonly vehicleId: string };
  "cargo.take": { readonly vehicleId: string; readonly what: "feed" | "fry" };
  /** Entre la bodega y el vehículo. `amount` son costales, piezas de equipo o kilos de cosecha. */
  "cargo.load": { readonly vehicleId: string; readonly what: CargoKind; readonly amount: number; readonly region?: RegionId };
  "cargo.unload": { readonly vehicleId: string; readonly what: CargoKind; readonly amount: number; readonly region?: RegionId };
  /** Sin vehículo se lleva en brazos lo que se pueda. */
  "city.buyFeed": { readonly sacks: number; readonly vehicleId: string | null };
  "city.buyFry": { readonly speciesId: string; readonly count: number; readonly vehicleId: string | null };
  "city.buy": { readonly itemId: string; readonly vehicleId: string | null };
  /** Obra de almacén: la levantan en la granja. */
  "city.order": { readonly upgradeId: string };
  "market.sell": { readonly buyerId: string; readonly from: GoodsPlace; readonly shares: SaleShares };
  "contract.sign": { readonly offerId: string };
  "contract.deliver": { readonly contractId: string; readonly vehicleId: string };
  /** Renta un puesto en el mercado. La persona que lo atiende cobra comisión. */
  "stall.rent": Record<string, never>;
  /** Solo se deja vacío. */
  "stall.quit": Record<string, never>;
  "stall.stock": { readonly vehicleId: string; readonly speciesId: string; readonly kg: number };
  "stall.takeBack": { readonly vehicleId: string };
  "stall.setPrice": { readonly level: StallLevel };
  "crew.hire": { readonly candidateId: string };
  /** Paga un anuncio: al día siguiente cambia el tablón. */
  "crew.advertise": Record<string, never>;
  /** Se le liquida el día. */
  "crew.dismiss": { readonly workerId: string };
  "crew.setShift": { readonly workerId: string; readonly shift: ShiftId };
  /** Sus tareas activas, en orden de preferencia. */
  "crew.setTasks": { readonly workerId: string; readonly tasks: readonly TaskId[] };
  "crew.setWage": { readonly workerId: string; readonly wage: number };
  "crew.setResting": { readonly workerId: string; readonly resting: boolean };
  /** El jugador orienta a alguien que está trabajando. */
  "crew.guide": { readonly workerId: string };
  /** Lo pasa al equipo de otra granja. */
  "crew.assign": { readonly workerId: string; readonly region: RegionId };
  "crew.setOrders": Partial<OrdersView> & { readonly region?: RegionId };
  /** Sube de nivel la empresa. */
  "company.upgrade": Record<string, never>;
  "company.borrow": { readonly amount: number };
  "company.repay": { readonly amountCents: number };
  "company.seal": Record<string, never>;
  /** Concesión de agua para abrir la granja de la sierra. */
  "company.openHighlands": Record<string, never>;
  /** El camión va a la capital, vende lo indicado, entrega pedidos y regresa. */
  /** Platica con un vecino: cuenta las historias que toquen y paga las que ya se cumplieron. */
  "legend.talk": { readonly teller: TellerId };
  "travel.capital": { readonly vehicleId: string; readonly shares: SaleShares };
  "travel.bus": { readonly to: "city" | "valley" | "highlands" };
  "world.place": { readonly at: Place; readonly inCity: boolean };
}
/** "feed", "crates", "crates:especie", "crates:especie:presentación" o el identificador de un equipo de estanque. */
export type CargoKind = string;

export type TimeSpeed = 0 | 1 | 3 | 6;

export type LostReason = "too_early" | "too_late" | "line_snapped" | "escaped";

export interface GameEvents {
  "time.dayStarted": { readonly day: number; readonly season: Season };
  "weather.changed": { readonly weather: Weather };
  "fishing.nibble": Record<string, never>;
  "fishing.bite": { readonly windowSeconds: number };
  "fishing.hooked": { readonly strength: number; readonly legendId: string | null };
  "fishing.caught": { readonly speciesId: string; readonly weightKg: number; readonly isRecord: boolean; readonly isNew: boolean };
  "fishing.lost": { readonly reason: LostReason };
  /** El pez dejó de pasear y va hacia el anzuelo. */
  "legend.lured": { readonly legendId: string };
  /** Pasó junto al anzuelo sin hacer caso. */
  "legend.ignored": { readonly legendId: string; readonly why: "bait" | "depth" };
  /** Se escapó: no vuelve hasta la próxima vez que le toque salir. */
  "legend.fled": { readonly legendId: string };
  "legend.caught": { readonly legendId: string; readonly weightKg: number; readonly isFirst: boolean };
  "legend.heard": { readonly legendId: string };
  "legend.paid": { readonly legendId: string; readonly cents: number };
  "money.changed": { readonly deltaCents: number; readonly balanceCents: number; readonly reason: MoneyReason };
  "farm.built": { readonly siteId: string };
  "farm.deaths": { readonly siteId: string; readonly count: number; readonly cause: DeathCause };
  "farm.sick": { readonly siteId: string };
  "farm.cured": { readonly siteId: string };
  "farm.sized": { readonly siteId: string };
  "farm.feederEmpty": { readonly siteId: string };
  "farm.fryLost": { readonly count: number };
  "farm.harvested": { readonly siteId: string; readonly live: boolean; readonly speciesId: string; readonly count: number; readonly kg: number; readonly fry: number; readonly costCents: number };
  "farm.stream": { readonly dry: boolean; readonly days: number };
  "plant.done": { readonly region: RegionId; readonly speciesId: string; readonly form: ProductForm; readonly kg: number };
  "company.level": { readonly level: number };
  "company.audit": { readonly passed: boolean; readonly fault: AuditFault | null; readonly siteId: string | null; readonly lost: boolean };
  "company.tax": { readonly cents: number };
  "company.loanPaid": Record<string, never>;
  "company.loanLate": { readonly feeCents: number };
  "farm.creditPaid": { readonly cents: number };
  "market.shock": { readonly id: string };
  "market.rivalSold": { readonly rivalId: string; readonly speciesId: string; readonly kg: number };
  "contract.offered": { readonly clientId: string };
  "contract.delivered": { readonly clientId: string; readonly cents: number; readonly finished: boolean };
  "contract.missed": { readonly clientId: string; readonly penaltyCents: number; readonly cancelled: boolean };
  "stall.closed": { readonly kg: number; readonly netCents: number };
  "upgrade.ready": { readonly upgradeId: string };
  "vehicle.bought": { readonly vehicleId: string };
  "vehicle.stalled": { readonly vehicleId: string };
  "vehicle.empty": { readonly vehicleId: string };
  "vehicle.worn": { readonly vehicleId: string };
  "crew.report": CrewLogEntry;
  "crew.quit": { readonly workerId: string; readonly name: string };
  "inventory.changed": { readonly usedKg: number; readonly capacityKg: number };
}

export type MoneyReason = "sale" | "purchase" | "farm" | "upkeep" | "vehicle" | "stall" | "penalty" | "wages" | "company" | "loan" | "tax" | "prize";
export type AuditFault = "sick" | "dirty" | "crowded";

export interface DealView { readonly id: string; readonly clientId: string; readonly client: string; /** Comprador en cuyo local se entrega. */ readonly at: string; readonly speciesId: string; readonly kg: number; readonly every: number; readonly deliveries: number; readonly minG: number; readonly minFresh: number; readonly centsPerKg: number }
export interface OfferView extends DealView { readonly expiresInDays: number }
export interface ContractView extends DealView { readonly dueInDays: number; readonly done: number; readonly missed: number; /** Ya reciben la siguiente entrega. */ readonly open: boolean }
export interface StallView { readonly level: StallLevel; readonly crates: readonly CrateView[]; readonly kg: number; readonly capacityKg: number; readonly todayCents: number; readonly todayKg: number; readonly last: { readonly day: number; readonly kg: number; readonly salesCents: number; readonly feesCents: number } | null }
export interface UpgradeView { readonly id: string; readonly ready: boolean; readonly progress: number; readonly hoursLeft: number }
/** Lo del comercio que se ve o se avisa todo el tiempo. */
export interface CommerceView { readonly contracts: readonly ContractView[]; readonly offers: number; readonly stall: StallView | null; readonly upgrades: readonly UpgradeView[]; readonly coldKg: number; readonly company: CompanyView }
export interface CompanyView {
  readonly level: number; readonly name: string; readonly maxStaff: number; readonly maxContracts: number;
  /** Ya tiene la concesión de agua en la sierra. */
  readonly highlands: boolean;
  readonly next: { readonly name: string; readonly text: string; readonly priceCents: number; readonly needs: readonly { readonly id: "soldKg" | "delivered" | "staff" | "highlandPonds"; readonly have: number; readonly need: number }[]; readonly ready: boolean } | null;
  readonly loan: { readonly owedCents: number; readonly perDayCents: number; readonly late: number } | null; readonly loanLimitCents: number;
  readonly seal: { readonly auditInDays: number; readonly strikes: number; readonly last: { readonly day: number; readonly passed: boolean; readonly fault: AuditFault | null; readonly siteId: string | null } | null } | null;
  readonly tax: { readonly share: number; readonly inDays: number; /** Con lo ganado hasta hoy en la estación. */ readonly estimateCents: number } | null;
  readonly lastTax: { readonly day: number; readonly cents: number } | null;
}
/** Lo que dejaría un viaje a la capital. */
export interface CapitalQuote { readonly cents: number; readonly kg: number; readonly costCents: number; readonly fuelL: number; /** Pedidos que se entregarían de paso. */ readonly dealsCents: number; readonly refused: CommandError | null; /** Frescura media al llegar. */ readonly arrival: number }
export interface MarketNews { readonly kind: "event" | "shock" | "rival"; readonly title: string; readonly text: string; /** 0 = hoy. */ readonly inDays: number; readonly lastDays: number; readonly good: boolean; readonly speciesId: string | null }
export interface PriceView {
  readonly speciesId: string;
  /** Mayoreo de hoy, en pesos por kilo. */
  readonly today: number;
  /** Respecto al precio normal de la especie. */
  readonly level: number;
  readonly history: readonly number[];
  /** Lo que paga cada comprador hoy por el siguiente kilo fresco y de talla, con lo que ya compró. */
  readonly buyers: Readonly<Record<string, number>>;
  readonly stall: number;
  /** Kilos que vendería hoy un puesto a precio justo. */
  readonly stallKg: number;
}
export interface MarketView {
  readonly prices: readonly PriceView[];
  readonly news: readonly MarketNews[];
  readonly offers: readonly OfferView[];
  readonly reputation: Readonly<Record<string, number>>;
  readonly delivered: number;
}
/** Un día de cuentas, en centavos. */
export interface DayAccount { readonly day: number; readonly sales: Readonly<Record<string, number>>; readonly costs: Readonly<Partial<Record<MoneyReason, number>>>; readonly kg: number }

export type HandsView = { readonly kind: "feed"; readonly kg: number } | { readonly kind: "fry"; readonly speciesId: string; readonly count: number; /** Horas que aguantan sin bajas. */ readonly hoursLeft: number };
export interface CrateView { readonly id: string; readonly speciesId: string; readonly kg: number; readonly avgG: number; readonly freshness: number; readonly sick: boolean; /** Clasificada y con hielo nuevo. */ readonly packed?: boolean; readonly form?: ProductForm }

/** Qué se hace con la cosecha: "best" = la lleva el chofer, "granja" = se vende a don Chuy, "hold" = se guarda. */
export type SellPlan = "best" | "granja" | "hold";
export interface OrdersView { readonly sellTo: SellPlan; readonly feedSacks: number; readonly harvest: boolean; /** Por estanque: una especie, "same" o "none". */ readonly restock: Readonly<Record<string, string>>; readonly reserveCents: number; /** Mandar a la sala de proceso lo que no va a un pedido. */ readonly process: boolean }
export type CrewLogKind =
  | "late" | "left" | "back" | "exchanged" | "treated" | "harvested" | "stocked" | "packed" | "processed" | "capital_sale" | "ordered" | "sold" | "city_sale" | "delivered" | "bought_feed" | "serviced" | "quit" | "unpaid" | "raise" | "no_feed" | "no_money" | "no_truck"
  | "slip_forgot" | "slip_overfed" | "slip_water" | "slip_health" | "slip_harvest" | "slip_stock" | "slip_pack" | "slip_order" | "slip_haul";
/** Una línea de la bitácora. En `stocked`, `kg` son peces. */
export interface CrewLogEntry { readonly at: number; readonly kind: CrewLogKind; readonly workerId: string | null; readonly name: string | null; readonly siteId: string | null; readonly kg: number; readonly cents: number; readonly speciesId: string | null; /** En cuál granja. Si falta, el valle. */ readonly region?: RegionId }
export interface CandidateView { readonly id: string; readonly name: string; readonly bun: boolean; readonly look: number; readonly role: RoleId; readonly trait: string; readonly skills: Readonly<Partial<Record<SkillId, number>>>; readonly pace: number; readonly care: number; readonly wage: number }
export interface JobView { readonly task: TaskId; readonly siteId: string | null; readonly withId: string | null; readonly vehicleId: string | null; readonly leg: "out" | "city" | "back" | null; /** Va hasta la capital. */ readonly capital: boolean; /** Pasa también por la otra granja. */ readonly detour: boolean; readonly progress: number; readonly minutesLeft: number }
export interface WorkerView extends CandidateView {
  readonly shift: ShiftId; readonly resting: boolean; readonly tasks: readonly TaskId[]; readonly mood: number; readonly daysWorked: number; readonly guided: boolean; readonly unpaidDays: number; readonly done: number; readonly mistakes: number;
  /** Lo que ganaría en otro lado con lo que ya sabe. */
  readonly fairWage: number;
  /** Probabilidad de fallar su tarea principal si no se le junta el trabajo. */
  readonly slipOdds: number;
  readonly present: boolean; readonly late: boolean; readonly job: JobView | null; readonly payCents: number;
}
export interface CrewView { readonly region: RegionId; readonly workers: readonly WorkerView[]; readonly board: readonly CandidateView[]; readonly boardInDays: number; readonly advertised: boolean; readonly orders: OrdersView; readonly log: readonly CrewLogEntry[]; /** Minuto en que el personal midió cada estanque. */ readonly readings: Readonly<Record<string, number>> }

export interface LotView {
  readonly speciesId: string;
  readonly count: number;
  readonly stocked: number;
  readonly avgG: number;
  readonly stage: Stage;
  readonly stress: number;
  readonly sick: number;
  readonly treated: boolean;
  readonly ageDays: number;
  /** Con el agua de ahora y sin que falte alimento. */
  readonly daysLeft: number;
  readonly dailyKg: number;
  readonly hunger: number;
  /** Lo que todavía comerían sin desperdiciar. */
  readonly roomKg: number;
  /** 1 = la densidad máxima cómoda. */
  readonly crowding: number;
  readonly costCents: number;
}
interface SiteView { readonly region: RegionId; readonly siteId: string; readonly name: string; readonly pondId: string; readonly areaM2: number; readonly volumeM3: number }
export type PondView = SiteView & (
  | { readonly phase: "wild"; readonly price: number; readonly buildHours: number; readonly minLevel: number }
  | { readonly phase: "building"; readonly progress: number; readonly hoursLeft: number }
  | {
    readonly phase: "ready"; /** Solo en los canales. */ readonly flow: { readonly lps: number; readonly maxLps: number; readonly gate: number } | null; readonly water: WaterState; readonly lot: LotView | null; readonly feedKg: number; readonly dead: number; readonly aerator: boolean;
    readonly feeder: { readonly kg: number; readonly hours: readonly number[]; readonly ration: number } | null;
    readonly exchangeInHours: number; readonly exchangeCents: number; readonly treatmentCents: number;
  });
export interface FarmView {
  readonly region: RegionId;
  /** Hay camión de peces vivos en esta granja: se puede cosechar vivo. */
  readonly liveTank: boolean;
  readonly streamLps: number;
  /** El arroyo viene bajo. */
  readonly dry: boolean;
  readonly batch: { readonly speciesId: string; readonly form: ProductForm; readonly inKg: number; readonly outKg: number; readonly progress: number; readonly hoursLeft: number } | null;
  readonly hands: HandsView | null;
  readonly storeKg: number;
  readonly storeCapacityKg: number;
  readonly creditCents: number;
  /** Equipo comprado y sin instalar, más el estuche de medición. */
  readonly equipment: Readonly<Record<string, number>>;
  readonly ponds: readonly PondView[];
  readonly crates: readonly CrateView[];
}

export interface CargoView { readonly sacks: number; readonly gear: Readonly<Record<string, number>>; readonly crates: readonly CrateView[]; readonly fry: { readonly speciesId: string; readonly count: number; readonly hoursLeft: number } | null }
export interface VehicleView {
  readonly id: string;
  readonly name: string;
  readonly fuelL: number;
  readonly tankL: number;
  readonly condition: number;
  readonly km: number;
  /** `null` = en su lugar junto a la casa. */
  readonly at: Place | null;
  /** En qué granja está su lugar. */
  readonly base: RegionId;
  readonly liveWell: boolean;
  readonly refrigerated: boolean;
  readonly longHaul: boolean;
  readonly cargo: CargoView;
  readonly cargoKg: number;
  readonly capacityKg: number;
  readonly serviceCents: number;
  /** Quién anda con él, si no es el jugador. */
  readonly outWith: string | null;
  readonly towCents: number;
}
export interface TravelView {
  readonly driving: string | null;
  readonly place: Place | null;
  readonly visitedCity: boolean;
  readonly vehicles: readonly VehicleView[];
  readonly cityOpen: boolean;
  readonly fuelOpen: boolean;
}

export type Weather = WeatherId;

/** Datos planos y serializables: sirven igual para la interfaz, el guardado y otro motor. */
export interface GameSnapshot {
  readonly totalMinutes: number;
  readonly date: CalendarDate;
  readonly speed: TimeSpeed;
  readonly weather: Weather;
  readonly airTempC: number;
  readonly moneyCents: number;
  /** Cómo se ve el jugador. */
  readonly look: Look;
  readonly standOpen: boolean;
  readonly inventory: { readonly usedKg: number; readonly capacityKg: number; readonly catch: readonly CatchStack[] };
  readonly gear: { /** La caña que se usa. */ readonly rodId: string; readonly rods: readonly string[]; /** La mejor que se tiene, aunque esté guardada. */ readonly bestRodId: string;
    readonly bar: readonly (string | null)[]; readonly held: number | null; /** Artículo en la mano, o nulo con las manos libres u ocupadas en otra cosa. */ readonly inHand: string | null; readonly backpackId: string | null; readonly baits: Readonly<Record<string, number>>; readonly activeBait: string | null };
  readonly fishing: FishingState;
  readonly farm: FarmView;
  /** La granja de la sierra. Existe siempre; se puede usar con la concesión. */
  readonly sierra: { readonly farm: FarmView; readonly crew: CrewView; readonly coldKg: number; readonly airTempC: number };
  readonly travel: TravelView;
  /** El acopiador compra en la granja en este momento. */
  readonly buyerHere: boolean;
  readonly commerce: CommerceView;
  readonly crew: CrewView;
  readonly log: Readonly<Record<string, CatchRecord>>;
  readonly legends: readonly LegendView[];
  readonly ledger: Ledger;
}

export interface CatchStack {
  readonly stackId: string;
  readonly speciesId: string;
  readonly weightKg: number;
  /** 1 = recién capturado, 0 = echado a perder. */
  readonly freshness: number;
}

export interface CatchRecord {
  readonly count: number;
  readonly bestKg: number;
}

export interface LegendView {
  readonly id: string;
  /** Ya le contaron la historia. */
  readonly heard: boolean;
  readonly count: number;
  readonly bestKg: number;
  /** Anda ahora mismo en sus aguas. */
  readonly here: boolean;
  /** Lo sacó y todavía no se lo cuenta a quien ofreció el premio. */
  readonly owed: boolean;
}

export interface Ledger {
  readonly earnedCents: number;
  readonly spentCents: number;
  readonly soldKg: number;
  readonly today: { readonly day: number; readonly earnedCents: number; readonly spentCents: number };
  /** Los últimos días con movimiento. */
  readonly days: readonly DayAccount[];
}

export type FishingState =
  | { readonly phase: "idle" }
  | { readonly phase: "waiting"; readonly distanceM: number }
  | { readonly phase: "bite"; readonly distanceM: number; readonly secondsLeft: number }
  | { readonly phase: "reeling"; readonly tension: number; readonly distanceM: number; readonly running: boolean; readonly stamina: number }
  | { readonly phase: "landed"; /** Especie o pez legendario. */ readonly speciesId: string; readonly weightKg: number; readonly fits: boolean; /** Un legendario solo se puede soltar. */ readonly legend: boolean };

export interface SaveFile {
  readonly version: number;
  readonly state: unknown;
}
