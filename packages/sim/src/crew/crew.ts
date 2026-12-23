import { city, crew as rules, economy, farm as farmDef } from "@aqua/content";
import type { ProcessDef, RegionId, RoleDef, RoleId, ShiftId, SkillId, TaskDef, TaskId, TraitDef } from "@aqua/content";
import { comfortableCount, crateId, FARM_STEP_MINUTES, farmableSpecies, flowsOf, getSite, harvest, pondOf, pondView, sitesIn, speciesIn, stock } from "../aquaculture/farm.ts";
import type { FarmState, PondState } from "../aquaculture/farm.ts";
import { MARKET_SHARE } from "../aquaculture/growth.ts";
import type { CandidateView, CrewLogEntry, CrewLogKind, CrewView, JobView, PondView, SellPlan, WorkerView } from "../contracts/simulation.ts";
import { MINUTES_PER_DAY } from "../core/clock.ts";
import type { Rng } from "../core/rng.ts";

type ReadyPond = Extract<PondView, { phase: "ready" }>;

export interface Candidate {
  id: string;
  name: string;
  bun: boolean;
  /** Semilla del aspecto: la interpreta el cliente. */
  look: number;
  role: RoleId;
  trait: string;
  skills: Partial<Record<SkillId, number>>;
  pace: number;
  /** Nivel de responsabilidad, de 0 a 1. */
  care: number;
  wage: number;
}
export interface Job { task: TaskId; siteId: string | null; startedAt: number; until: number; vehicleId: string | null; /** A quién orienta el encargado. */ withId: string | null; /** El viaje sigue hasta la capital. */ capital?: boolean; /** Pasa por la otra granja, que no tiene quien maneje. */ detour?: boolean }
export interface Worker extends Candidate {
  shift: ShiftId;
  /** Descansa sin goce de sueldo hasta que se le llame. */
  resting: boolean;
  /** Tareas activas, en orden de preferencia. */
  tasks: TaskId[];
  mood: number;
  daysWorked: number;
  hiredDay: number;
  guidedUntil: number;
  lateUntil: number;
  /** Trabajó en algún momento del día: es lo que se paga. */
  workedToday: boolean;
  unpaidDays: number;
  job: Job | null;
  done: number;
  mistakes: number;
}
export interface Orders { sellTo: SellPlan; feedSacks: number; harvest: boolean; /** Qué sembrar en cada estanque: una especie, "same" o "none". */ restock: Record<string, string>; reserveCents: number; process: boolean }
export interface CrewState {
  workers: Worker[];
  board: Candidate[];
  boardDay: number;
  /** Se pagó un anuncio: mañana llegan candidatos nuevos. */
  advertised: boolean;
  nextId: number;
  orders: Orders;
  log: CrewLogEntry[];
  /** Última medición de cada estanque hecha por el personal. */
  readings: Record<string, number>;
  checked: Record<string, number>;
  /** Estanques que alguien dejó sin atender, y hasta cuándo nadie se da cuenta. */
  skipped: Record<string, number>;
  /** Crías que salieron de la última cosecha del personal. Se usan el mismo día. */
  nursery: { speciesId: string; count: number; until: number } | null;
  lastSpecies: Record<string, string>;
  warned: Record<string, number>;
}

export interface Errand { readonly kind: "delivered" | "city_sale" | "capital_sale" | "bought_feed" | "serviced"; readonly kg: number; readonly cents: number }

/** Lo que el personal necesita del resto del juego. Las reglas del dinero y del mercado viven afuera. */
export interface CrewHost {
  readonly farm: FarmState;
  money(): number;
  /** Lo que el personal puede gastar: respeta el fondo que pidió el dueño y, como mínimo, la raya de hoy de los dos equipos. */
  spare(): number;
  pay(cents: number, reason: "wages" | "purchase"): void;
  feedPond(pond: PondState, kg: number): void;
  exchangeWater(siteId: string): boolean;
  treat(siteId: string): boolean;
  feedRoomKg(): number;
  standOpen(): boolean;
  /** Vende a don Chuy todo lo que haya junto a la bodega. */
  sellAtGate(): { cents: number; kg: number } | null;
  /** Kilos que hoy se podrían entregar de pedidos abiertos. */
  dueKg(): number;
  /** Kilos que se pueden vender sin tocar lo apartado para pedidos próximos. */
  looseKg(): number;
  /** Vehículo libre en la granja con el que se puede ir y volver. `null` si no hay. */
  freeVehicle(): string | null;
  hasVehicle(): boolean;
  /** Carga y sale. Dice si le conviene seguir hasta la capital y si pasa por la otra granja. */
  depart(vehicleId: string, worker: Worker): { readonly capital: boolean; readonly detour: boolean };
  /** A la otra granja, sin chofer propio, se le acaba el alimento. */
  otherHungry(): boolean;
  /** Lo que hizo en la ciudad: entregar, vender, cargar gasolina y comprar alimento. */
  errands(vehicleId: string, worker: Worker, slip: boolean, capital: boolean): readonly Errand[];
  comeBack(vehicleId: string): void;
  /** Hay camión de peces vivos en la granja: la cosecha espera viva. */
  liveTank(): boolean;
  /** Sala de proceso libre y los kilos que conviene meter, sin tocar lo apartado para pedidos. */
  plantLot(): { readonly process: ProcessDef; readonly speciesId: string; readonly kg: number } | null;
  startPlant(speciesId: string, kg: number): boolean;
  report(entry: CrewLogEntry): void;
  quit(worker: Worker): void;
}

const LOG_SIZE = 40, NEVER = -MINUTES_PER_DAY * 10;
const clamp = (v: number, low = 0, high = 1): number => Math.min(high, Math.max(low, v));
const mean = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
export const roleOf = (id: RoleId): RoleDef => { const r = rules.roles.find((k) => k.id === id); if (!r) throw new Error(`Puesto desconocido: ${id}`); return r; };
export const taskOf = (id: TaskId): TaskDef => { const t = rules.tasks.find((k) => k.id === id); if (!t) throw new Error(`Tarea desconocida: ${id}`); return t; };
const traitOf = (id: string): TraitDef => { const t = rules.traits.find((k) => k.id === id); if (!t) throw new Error(`Rasgo desconocido: ${id}`); return t; };
const skillsFor = (role: RoleDef): SkillId[] => [...new Set(role.tasks.map((t) => taskOf(t).skill))];
const pickOne = <T>(rng: Rng, list: readonly T[]): T => { const item = list[Math.floor(rng.next() * list.length)]; if (item === undefined) throw new Error("Lista vacía"); return item; };

export function newCrew(): CrewState {
  return {
    workers: [], board: [], boardDay: -99, advertised: false, nextId: 1, log: [], readings: {}, checked: {}, skipped: {}, nursery: null, lastSpecies: {}, warned: {},
    orders: { sellTo: "best", feedSacks: rules.orders.feedSacks, harvest: true, restock: {}, reserveCents: rules.orders.reserve * 100, process: true },
  };
}

/** Lo que pide alguien con ese oficio: sube a medida que aprende. */
export function fairWage(w: Pick<Candidate, "role" | "skills">): number {
  const main = taskOf(roleOf(w.role).tasks[0] ?? "feed").skill, skill = 0.7 * (w.skills[main] ?? 0) + 0.3 * mean(Object.values(w.skills));
  return Math.round((economy.workerDailyWage[w.role] * (rules.wage.base + rules.wage.perSkill * skill)) / 5) * 5;
}

function makeCandidate(state: CrewState, role: RoleDef, rng: Rng, others: readonly Worker[]): Candidate {
  const taken = new Set([...state.workers, ...state.board, ...others].map((p) => p.name)), free = rules.names.filter((n) => !taken.has(n.name)), who = pickOne(rng, free.length > 0 ? free : rules.names), trait = pickOne(rng, rules.traits);
  const main = taskOf(role.tasks[0] ?? "feed").skill;
  const skills = Object.fromEntries(skillsFor(role).map((s) => [s, clamp(rng.range(...rules.skill) * (s === main ? 1 : 0.75) + (trait.skill ?? 0), 0.08, 0.95)]));
  const base = { id: `w${state.nextId++}`, name: who.name, bun: who.bun, look: Math.floor(rng.next() * 1000), role: role.id, trait: trait.id, skills, pace: rng.range(...rules.pace) * trait.pace, care: clamp(rng.range(...rules.care) + trait.care, 0.1, 0.97) };
  return { ...base, wage: fairWage(base) };
}

/** Papelitos nuevos en el tablón. Siempre hay al menos un ayudante. */
export function refreshBoard(state: CrewState, day: number, rng: Rng, away: readonly Worker[] = []): void {
  state.board = [];
  state.boardDay = day;
  state.advertised = false;
  for (let i = 0; i < rules.board.size; i++) {
    let roll = rng.next() * rules.roles.reduce((sum, r) => sum + r.odds, 0);
    const others = rules.roles.filter((r) => !state.board.some((c) => c.role === r.id && r.id !== "helper"));
    const role = i === 0 ? roleOf("helper") : (others.find((r) => (roll -= r.odds) <= 0) ?? others[0] ?? roleOf("helper"));
    state.board.push(makeCandidate(state, role, rng, away));
  }
}

export function hire(state: CrewState, candidate: Candidate, day: number): Worker {
  const worker: Worker = {
    ...candidate, shift: "morning", resting: false, tasks: [...roleOf(candidate.role).tasks], mood: rules.mood.start, daysWorked: 0, hiredDay: day, guidedUntil: 0, lateUntil: 0, workedToday: false, unpaidDays: 0, job: null, done: 0, mistakes: 0,
  };
  state.board = state.board.filter((c) => c !== candidate);
  state.workers.push(worker);
  return worker;
}

export function inShift(shift: ShiftId, hour: number): boolean {
  const [from, to] = rules.shifts[shift].hours;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

/** Lo que cuesta un día de todo el equipo, en centavos. */
export const payrollCents = (state: CrewState): number => state.workers.reduce((sum, w) => sum + (w.resting ? 0 : Math.round(w.wage * rules.shifts[w.shift].pay) * 100), 0);

// ---------- Qué falta por hacer ----------

interface Need { readonly task: TaskId; readonly siteId: string | null; readonly kg: number; readonly withId: string | null }

const readyPonds = (farm: FarmState, now: number): { view: ReadyPond; pond: PondState }[] => {
  const flows = flowsOf(farm, now);
  return sitesIn(farm.region).flatMap((site) => {
    const pond = farm.ponds[site.id], view = pondView(site, pond, now, flows[site.id]);
    return pond && view.phase === "ready" ? [{ view, pond }] : [];
  });
};
const plannedSpecies = (state: CrewState, siteId: string, region: RegionId): string | null => {
  const plan = state.orders.restock[siteId] ?? "same", id = plan === "same" ? state.lastSpecies[siteId] ?? null : plan;
  return id !== null && speciesIn(region).some((s) => s.id === id) ? id : null;
};
/** Kilos diarios que comen todos los estanques: con eso se sabe si la bodega alcanza. */
const dailyFeedKg = (farm: FarmState, now: number): number => readyPonds(farm, now).reduce((sum, { view }) => sum + (view.lot?.dailyKg ?? 0), 0);
const cratesKg = (farm: FarmState): number => farm.crates.reduce((sum, c) => sum + c.kg, 0);
export const feedTargetKg = (state: CrewState, farm: FarmState, now: number): number => (state.orders.feedSacks === 0 ? 0 : Math.max(state.orders.feedSacks * economy.feed.sackKg, dailyFeedKg(farm, now) * rules.orders.feedDays));

/** Todo lo pendiente en la granja, sin decidir quién lo hace. */
function pending(state: CrewState, host: CrewHost, now: number): Need[] {
  const { farm } = host, needs: Need[] = [], add = (task: TaskId, siteId: string | null = null, kg = 0, withId: string | null = null): void => { needs.push({ task, siteId, kg, withId }); };
  const hour = (now % MINUTES_PER_DAY) / 60, halfDay = MINUTES_PER_DAY * 0.42;
  for (const { view, pond } of readyPonds(farm, now)) {
    const { lot, siteId } = view, ignored = (state.skipped[siteId] ?? 0) > now;
    if (lot) {
      state.lastSpecies[siteId] = lot.speciesId;
      const thirsty = view.feeder !== null && view.feeder.hours.length > 0;
      if (!ignored && farm.storeKg > 0.5 && (thirsty ? (view.feeder?.kg ?? 0) < farmDef.feederKg * 0.25 : lot.dailyKg > 0 && lot.roomKg > lot.dailyKg * 0.6)) add("feed", siteId);
      if (state.orders.harvest && lot.avgG >= MARKET_SHARE * (farmableSpecies.find((s) => s.id === lot.speciesId)?.farm.harvestG ?? Infinity)) add("harvest", siteId, (lot.count * lot.avgG) / 1000);
      if (now - (state.readings[siteId] ?? NEVER) > halfDay) add("water", siteId);
      if (now - (state.checked[siteId] ?? NEVER) > halfDay) add("health", siteId);
    } else if (plannedSpecies(state, siteId, farm.region) !== null && host.standOpen()) add("stock", siteId);
    if (view.dead > 0 || pond.feedKg > Math.max(1, (lot?.dailyKg ?? 0) * 0.9)) add("clean", siteId);
  }
  if (state.orders.process && host.plantLot() !== null) add("process", null, host.plantLot()?.kg ?? 0);
  const loose = farm.crates.filter((c) => !c.packed && !c.sick && !c.form).reduce((sum, c) => sum + c.kg, 0);
  if (loose > 0.5) add("pack", null, Math.min(loose, rules.packing.maxKg));
  if (wantsTrip(state, host, now) && hour >= rules.haul.leaveHours[0] && hour < rules.haul.leaveHours[1] && host.freeVehicle() !== null) add("haul");
  if (wantsOrder(state, host, now)) add("manage");
  if (wantsGateSale(state, host)) add("manage", null, cratesKg(farm));
  for (const w of state.workers) if (w.role !== "manager" && working(w, now) && w.guidedUntil - now < 60 && w.job?.task !== "haul") add("manage", null, 0, w.id);
  return needs;
}
const drives = (state: CrewState): boolean => state.workers.some((w) => !w.resting && w.tasks.includes("haul"));
function wantsTrip(state: CrewState, host: CrewHost, now: number): boolean {
  // La cosecha recién sacada espera a que la clasifiquen, si alguien lo tiene entre lo primero de su lista
  if (host.farm.crates.some((c) => !c.packed && !c.sick && !c.form && c.freshness > 0.6) && state.workers.some((w) => w.job?.task === "pack" || (working(w, now) && w.job?.task !== "haul" && w.tasks.slice(0, 3).includes("pack")))) return false;
  // Primero se llena la sala de proceso, si hay quien la atienda; lo que no quepa sí viaja
  if (state.orders.process && host.plantLot() !== null && state.workers.some((w) => w.tasks.includes("process") && working(w, now) && w.job?.task !== "haul")) return false;
  const low = host.farm.storeKg < feedTargetKg(state, host.farm, now) * 0.5 && host.feedRoomKg() >= economy.feed.sackKg * 2 && host.spare() > economy.feed.sackPrice * 200;
  return low || host.otherHungry() || host.dueKg() > 0 || (state.orders.sellTo !== "hold" && state.orders.sellTo !== "granja" && host.looseKg() >= rules.haul.minKg);
}
/** Un costal del pueblo puesto en la bodega, en centavos. Subirlo a la sierra cuesta más. */
const orderPrice = (farm: FarmState): number => (farmDef.feed.villageSackPrice + farmDef.regions[farm.region].deliveryFee) * 100;
/** El encargado pide costales al pueblo: a diario si nadie maneja, y solo de urgencia si hay chofer. */
function wantsOrder(state: CrewState, host: CrewHost, now: number): boolean {
  if (state.workers.some((w) => w.job?.task === "haul")) return false;
  const day = dailyFeedKg(host.farm, now), least = drives(state) && host.hasVehicle() ? day * 0.5 : feedTargetKg(state, host.farm, now) * 0.5;
  return day > 0 && state.orders.feedSacks > 0 && host.farm.storeKg < least && host.standOpen() && host.feedRoomKg() >= economy.feed.sackKg && host.spare() >= orderPrice(host.farm);
}
function wantsGateSale(state: CrewState, host: CrewHost): boolean {
  const { sellTo } = state.orders;
  // Don Chuy no sube a la sierra
  if (host.farm.region !== "valley") return false;
  return cratesKg(host.farm) > 1 && (sellTo === "granja" || (sellTo !== "hold" && !(drives(state) && host.hasVehicle())));
}

// ---------- Trabajar ----------

const working = (w: Worker, now: number): boolean => !w.resting && inShift(w.shift, ((now - 1) % MINUTES_PER_DAY) / 60) && now >= w.lateUntil;
const skillOf = (w: Worker, task: TaskId): number => w.skills[taskOf(task).skill] ?? 0.1;
export const paceOf = (w: Worker, task: TaskId): number => w.pace * (0.85 + 0.3 * skillOf(w, task)) * (0.85 + 0.2 * w.mood);

export function mistakeOdds(w: Worker, task: TaskId, now: number, waiting: number): number {
  const { errors } = rules;
  return clamp((errors.floor + errors.unskilled * (1 - skillOf(w, task)) * (1.1 - w.care)) * (w.role === "manager" ? 1 : w.guidedUntil > now ? errors.guided : errors.alone) * (1 + errors.perPending * Math.max(0, waiting - errors.calmPending)), 0, 0.6);
}

/** Media hora de trabajo. `now` es el minuto en que termina el paso. */
export function stepCrew(state: CrewState, host: CrewHost, now: number, rng: Rng): void {
  if (state.nursery && now > state.nursery.until) state.nursery = null;
  const say = (kind: CrewLogKind, w: Worker | null, more: Partial<CrewLogEntry> = {}): void => {
    const entry: CrewLogEntry = { at: now, kind, workerId: w?.id ?? null, name: w?.name ?? null, siteId: null, kg: 0, cents: 0, speciesId: null, region: host.farm.region, ...more };
    state.log = [...state.log, entry].slice(-LOG_SIZE);
    host.report(entry);
  };
  /** Avisos que se repetirían cada media hora: uno por día basta. */
  const warn = (kind: CrewLogKind, w: Worker): void => { if ((state.warned[kind] ?? NEVER) > now - MINUTES_PER_DAY) return; state.warned[kind] = now; say(kind, w); };

  for (const w of state.workers) {
    const minute = (now - FARM_STEP_MINUTES) % MINUTES_PER_DAY;
    if (!w.resting && minute === rules.shifts[w.shift].hours[0] * 60 && rng.chance(rules.lateOdds * (traitOf(w.trait).late ?? 1) * (1.4 - w.care))) { w.lateUntil = now + 60 + Math.floor(rng.next() * 3) * 30; say("late", w); }
    const { job } = w;
    if (job?.task === "haul") { stepTrip(state, host, w, job, now, rng, say); continue; }
    if (!working(w, now)) { w.job = null; continue; }
    w.workedToday = true;
    if (job && now < job.until) continue;
    if (job) { w.job = null; finish(state, host, w, job, now, rng, say, warn); }
    const needs = pending(state, host, now).filter((n) => !state.workers.some((o) => o.job && o.job.task === n.task && o.job.siteId === n.siteId && o.job.withId === n.withId));
    const mine = needs.filter((n) => w.tasks.includes(n.task)), next = w.tasks.flatMap((t) => mine.filter((n) => n.task === t))[0];
    if (!next) {
      if (w.tasks.includes("haul") && host.hasVehicle() && host.freeVehicle() === null && wantsTrip(state, host, now)) warn("no_truck", w);
      if (w.tasks.includes("feed") && host.farm.storeKg <= 0.5 && readyPonds(host.farm, now).some(({ view }) => view.lot)) warn("no_feed", w);
      continue;
    }
    const def = taskOf(next.task), vehicleId = next.task === "haul" ? host.freeVehicle() : null;
    if (next.task === "haul") { if (vehicleId === null) continue; const { capital, detour } = host.depart(vehicleId, w); w.job = { task: "haul", siteId: null, startedAt: now, until: now + rules.haul.legMinutes, vehicleId, withId: null, capital, detour }; say("left", w); continue; }
    w.job = { task: next.task, siteId: next.siteId, startedAt: now, until: now + Math.max(FARM_STEP_MINUTES / 2, (def.minutes + def.perKg * next.kg) / paceOf(w, next.task)), vehicleId: null, withId: next.withId };
  }
}

type Say = (kind: CrewLogKind, w: Worker | null, more?: Partial<CrewLogEntry>) => void;

function learn(w: Worker, task: TaskId, now: number, weight = 1): void {
  const { skill } = taskOf(task), have = w.skills[skill] ?? 0.1;
  w.skills[skill] = have + (1 - have) * rules.learn * weight * (traitOf(w.trait).learn ?? 1) * (w.guidedUntil > now ? rules.guide.learn : 1);
  w.done++;
}
const waitingFor = (state: CrewState, host: CrewHost, w: Worker, now: number): number => pending(state, host, now).filter((n) => w.tasks.includes(n.task)).length;

const legOf = (job: Job): number => rules.haul.legMinutes + (job.detour ? rules.haul.detourMinutes : 0);
/** Lo que tarda entre llegar a la ciudad y emprender el regreso. */
const awayMinutes = (job: Job): number => rules.haul.cityMinutes + (job.capital ? city.capital.outMinutes + city.capital.backMinutes + 60 : 0);

/** La ida, la vuelta por la ciudad y el regreso son un solo trabajo que se paga aunque termine el turno. */
function stepTrip(state: CrewState, host: CrewHost, w: Worker, job: Job, now: number, rng: Rng, say: Say): void {
  const legMinutes = legOf(job), cityMinutes = awayMinutes(job), gone = now - job.startedAt, before = gone - FARM_STEP_MINUTES, passed = (minute: number): boolean => before < minute && gone >= minute;
  w.workedToday = true;
  if (job.vehicleId === null) { w.job = null; return; }
  // En la capital se vende al llegar, no al volver
  if (passed(job.capital ? legMinutes + rules.haul.cityMinutes / 2 + city.capital.outMinutes + 30 : legMinutes + cityMinutes)) {
    const slip = rng.chance(mistakeOdds(w, "haul", now, 0));
    if (slip) { w.mistakes++; say("slip_haul", w); }
    for (const { kind, kg, cents } of host.errands(job.vehicleId, w, slip, job.capital ?? false)) say(kind, w, { kg, cents });
  }
  if (!passed(2 * legMinutes + cityMinutes)) return;
  host.comeBack(job.vehicleId);
  learn(w, "haul", now, 5);
  w.job = null;
  say("back", w);
}

function finish(state: CrewState, host: CrewHost, w: Worker, job: Job, now: number, rng: Rng, say: Say, warn: (kind: CrewLogKind, w: Worker) => void): void {
  const { farm } = host, { siteId } = job, site = siteId === null ? undefined : getSite(siteId), pond = siteId === null ? undefined : farm.ponds[siteId], view = site ? pondView(site, pond, now, flowsOf(farm, now)[site.id]) : null;
  const slip = rng.chance(mistakeOdds(w, job.task, now, waitingFor(state, host, w, now)));
  const oops = (kind: CrewLogKind, more: Partial<CrewLogEntry> = {}): void => { w.mistakes++; say(kind, w, { siteId, ...more }); };
  learn(w, job.task, now);
  if (job.task === "pack") return pack(farm, w, slip, oops, say);
  if (job.task === "process") {
    const lot = host.plantLot();
    // Quien falla corta mal y desperdicia una parte
    if (lot && host.startPlant(lot.speciesId, lot.kg)) { if (slip && farm.batch) { farm.batch.outKg *= 0.88; oops("slip_pack"); } say("processed", w, { kg: lot.kg, speciesId: lot.speciesId }); }
    return;
  }
  if (job.task === "manage") return manage(state, host, w, job, slip, now, oops, say);
  // El jugador pudo atender el estanque mientras tanto: entonces ya no hay nada que hacer
  if (siteId === null || !site || !pond || view?.phase !== "ready") return;
  const { lot } = view;
  switch (job.task) {
    case "feed": {
      if (!lot) return;
      if (slip && rng.chance(0.5)) { state.skipped[siteId] = now + 14 * 60; oops("slip_forgot"); return; }
      if (pond.feeder && pond.feeder.hours.length > 0) {
        const kg = Math.min(farmDef.feederKg - pond.feeder.kg, farm.storeKg);
        if (kg > 0.01) { host.feedPond(pond, kg); pond.feeder.kg += kg; }
        return;
      }
      const kg = Math.min(farm.storeKg, lot.roomKg * (1 + rules.craft.feedWaste * (1 - skillOf(w, "feed"))) + (slip ? lot.dailyKg * 1.2 : 0));
      if (kg <= 0.01) return;
      host.feedPond(pond, kg);
      pond.feedKg += kg;
      if (slip) oops("slip_overfed", { kg });
      return;
    }
    case "clean":
      pond.deadCount = pond.deadKg = 0;
      if (lot === null || pond.feedKg > lot.dailyKg * 0.5) pond.feedKg *= 0.2;
      return;
    case "water":
      state.readings[siteId] = now;
      if (view.flow) { if (slip) oops("slip_water"); else balanceGates(farm, now); return; }
      if (view.water.pollution <= 0.3 || view.exchangeInHours > 0) return;
      if (slip) { oops("slip_water"); return; }
      if (host.spare() < view.exchangeCents) { warn("no_money", w); return; }
      if (host.exchangeWater(siteId)) say("exchanged", w, { siteId, cents: view.exchangeCents });
      return;
    case "health":
      state.checked[siteId] = now;
      if (!lot || lot.sick === 0 || lot.treated) return;
      if (slip) { oops("slip_health"); return; }
      if (host.spare() < view.treatmentCents) { warn("no_money", w); return; }
      if (host.treat(siteId)) say("treated", w, { siteId, cents: view.treatmentCents });
      return;
    case "harvest": {
      const own = farm.hands;
      farm.hands = null;
      const result = harvest(farm, pond, 1, state.orders.sellTo === "best" && pond.sick === 0 && host.liveTank() ? "live" : undefined), born = farm.hands as FarmState["hands"];
      farm.hands = own;
      if (!result) return;
      if (born?.kind === "fry") state.nursery = { speciesId: born.speciesId, count: born.count, until: now + farmDef.fryBag.safeHours * 60 };
      const last = farm.crates.at(-1);
      if (last) { last.freshness = (last.form === "live" ? 0.95 : 1) - rules.craft.roughHarvest * (1 - skillOf(w, "harvest")); if (slip) last.kg *= 0.93; }
      if (slip) { oops("slip_harvest", { kg: result.kg * 0.07 }); }
      say("harvested", w, { siteId, speciesId: result.speciesId, kg: result.kg * (slip ? 0.93 : 1) });
      return;
    }
    case "stock": {
      const s = farmableSpecies.find((k) => k.id === plannedSpecies(state, siteId, farm.region));
      if (lot || !s) return;
      const fee = farmDef.regions[farm.region].deliveryFee * 100, want = Math.floor(comfortableCount(pondOf(site), s) * (slip ? 1.45 : 0.95)), free = state.nursery?.speciesId === s.id ? Math.min(want, state.nursery.count) : 0;
      const left = host.spare() - fee, bought = Math.min(want - free, Math.max(0, Math.floor(left / (s.farm.fryPrice * 100)))), count = free + bought;
      if (count < want * 0.4) { warn("no_money", w); return; }
      const cents = bought > 0 ? Math.round(bought * s.farm.fryPrice * 100) + fee : 0;
      if (cents > 0) host.pay(cents, "purchase");
      if (state.nursery && free > 0) state.nursery = null;
      stock(pond, { kind: "fry", speciesId: s.id, count, packed: count, ageHours: 0 }, now);
      if (slip) oops("slip_stock");
      say("stocked", w, { siteId, speciesId: s.id, kg: count, cents });
      return;
    }
    case "haul": return;
  }
}

/** Abre más la compuerta donde hay más kilos de pez, sin dejar ningún canal seco. */
function balanceGates(farm: FarmState, now: number): void {
  const ponds = sitesIn(farm.region).flatMap((site) => { const p = farm.ponds[site.id]; return p && p.readyAt <= now ? [{ p, load: (p.count * p.avgG) / 1000 / pondOf(site).areaM2 }] : []; }), most = Math.max(0.01, ...ponds.map((o) => o.load));
  for (const { p, load } of ponds) p.gate = Math.round((0.25 + 0.75 * (load / most)) * 20) / 20;
}

/** Separa por talla, lava y pone hielo nuevo. */
function pack(farm: FarmState, w: Worker, slip: boolean, oops: (kind: CrewLogKind, more?: Partial<CrewLogEntry>) => void, say: Say): void {
  let room = rules.packing.maxKg, done = 0;
  for (const c of [...farm.crates]) {
    if (c.packed || c.sick || c.form || room < 0.5) continue;
    const kg = Math.min(c.kg, room);
    room -= kg; done += kg;
    if (kg < c.kg - 0.01) { farm.crates.push({ ...c, id: crateId(farm), kg: c.kg - kg }); c.kg = kg; }
    c.packed = true;
    if (slip) c.freshness = Math.max(0, c.freshness - 0.18);
  }
  if (done < 0.5) return;
  if (slip) oops("slip_pack");
  say("packed", w, { kg: done });
}

function manage(state: CrewState, host: CrewHost, w: Worker, job: Job, slip: boolean, now: number, oops: (kind: CrewLogKind, more?: Partial<CrewLogEntry>) => void, say: Say): void {
  const mate = job.withId === null ? undefined : state.workers.find((o) => o.id === job.withId);
  if (mate) { mate.guidedUntil = Math.max(mate.guidedUntil, now + rules.guide.managerHours * 60); return; }
  if (wantsOrder(state, host, now)) {
    const price = orderPrice(host.farm), need = (drives(state) && host.hasVehicle() ? dailyFeedKg(host.farm, now) : feedTargetKg(state, host.farm, now)) - host.farm.storeKg;
    const sacks = Math.min(Math.ceil(need / economy.feed.sackKg) + (slip ? 3 : 0), Math.floor(host.feedRoomKg() / economy.feed.sackKg), Math.floor((host.spare()) / price));
    if (sacks < 1) return;
    host.pay(sacks * price, "purchase");
    host.farm.storeKg += sacks * economy.feed.sackKg;
    if (slip) oops("slip_order");
    say("ordered", w, { kg: sacks * economy.feed.sackKg, cents: sacks * price });
    return;
  }
  if (!wantsGateSale(state, host)) return;
  const sale = host.sellAtGate();
  if (sale) say("sold", w, { kg: sale.kg, cents: sale.cents });
}

/** Amanece: se pagan salarios, cambia el ánimo y llegan candidatos. */
export function stepCrewDay(state: CrewState, host: CrewHost, day: number, now: number, rng: Rng, away: readonly Worker[] = []): void {
  const { mood } = rules;
  for (const w of [...state.workers]) {
    if (!w.workedToday) continue;
    w.workedToday = false;
    w.daysWorked++;
    const due = Math.round(w.wage * rules.shifts[w.shift].pay) * 100, paid = host.money() >= due;
    if (paid) { host.pay(due, "wages"); w.unpaidDays = 0; } else w.unpaidDays++;
    const short = fairWage(w) > w.wage * mood.fairGap;
    w.mood = clamp(paid ? (short ? Math.max(Math.min(w.mood, w.wage < fairWage(w) * mood.insult ? 0 : mood.patience), w.mood - mood.underpaid) : Math.min(Math.max(mood.best, w.mood), w.mood + mood.rise)) : w.mood - mood.unpaid);
    const entry = (kind: CrewLogKind): CrewLogEntry => ({ at: now, kind, workerId: w.id, name: w.name, siteId: null, kg: 0, cents: due, speciesId: null, region: host.farm.region });
    if (w.mood < mood.quitBelow && w.job?.task !== "haul") {
      state.workers = state.workers.filter((o) => o !== w);
      state.log = [...state.log, entry("quit")].slice(-LOG_SIZE);
      host.quit(w);
    } else if (!paid) { state.log = [...state.log, entry("unpaid")].slice(-LOG_SIZE); host.report(entry("unpaid")); }
    else if (short && w.daysWorked % 4 === 0) { state.log = [...state.log, entry("raise")].slice(-LOG_SIZE); host.report(entry("raise")); }
  }
  if (host.farm.region === "valley" && (state.advertised || day - state.boardDay >= rules.board.days)) refreshBoard(state, day, rng, away);
}

// ---------- Lo que se ve ----------

function jobView(job: Job, now: number): JobView {
  const legMinutes = legOf(job), cityMinutes = awayMinutes(job), gone = now - job.startedAt;
  if (job.task === "haul") {
    const leg = gone < legMinutes ? "out" : gone < legMinutes + cityMinutes ? "city" : "back";
    return { task: "haul", siteId: null, withId: null, vehicleId: job.vehicleId, capital: job.capital ?? false, detour: job.detour ?? false, leg, progress: clamp(leg === "out" ? gone / legMinutes : leg === "city" ? (gone - legMinutes) / cityMinutes : (gone - legMinutes - cityMinutes) / legMinutes), minutesLeft: Math.max(0, 2 * legMinutes + cityMinutes - gone) };
  }
  return { task: job.task, siteId: job.siteId, withId: job.withId, vehicleId: null, leg: null, capital: false, detour: false, progress: clamp(gone / Math.max(1, job.until - job.startedAt)), minutesLeft: Math.max(0, job.until - now) };
}

const candidateView = (c: Candidate): CandidateView => ({ id: c.id, name: c.name, bun: c.bun, look: c.look, role: c.role, trait: c.trait, skills: c.skills, pace: c.pace, care: c.care, wage: c.wage });
export function crewView(state: CrewState, region: RegionId, day: number, now: number): CrewView {
  return {
    region,
    workers: state.workers.map((w): WorkerView => ({
      ...candidateView(w), shift: w.shift, resting: w.resting, tasks: w.tasks, mood: w.mood, daysWorked: w.daysWorked, guided: w.guidedUntil > now, unpaidDays: w.unpaidDays, done: w.done, mistakes: w.mistakes, fairWage: fairWage(w), slipOdds: mistakeOdds(w, w.tasks[0] ?? roleOf(w.role).tasks[0] ?? "feed", now, 0),
      present: w.job?.task === "haul" || working(w, now + 1), late: !w.resting && inShift(w.shift, (now % MINUTES_PER_DAY) / 60) && now < w.lateUntil, job: w.job && jobView(w.job, now), payCents: Math.round(w.wage * rules.shifts[w.shift].pay) * 100,
    })),
    board: state.board.map(candidateView), boardInDays: Math.max(0, state.boardDay + rules.board.days - day), advertised: state.advertised, orders: state.orders, log: state.log, readings: state.readings,
  };
}
