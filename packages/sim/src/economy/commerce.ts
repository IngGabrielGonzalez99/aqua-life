import { company as companyDef, crew, economy, farm as farmDef, market, species } from "@aqua/content";
import type { BuyerDef, ClientDef, MarketEventDef, RegionId, SpeciesDef, StallLevel, UpgradeDef } from "@aqua/content";
import { goodsKey, parseGoods } from "../aquaculture/farm.ts";
import type { Crate } from "../aquaculture/farm.ts";
import { MARKET_SHARE } from "../aquaculture/growth.ts";
import type { MarketNews } from "../contracts/simulation.ts";
import { MINUTES_PER_DAY, toCalendar } from "../core/clock.ts";
import type { Rng } from "../core/rng.ts";
import { iceOf } from "../vehicles/vehicles.ts";
import { newCompany } from "./company.ts";
import type { CompanyState } from "./company.ts";
import { quoteSale } from "./market.ts";
import type { MarketSlot } from "./market.ts";

export interface Deal { id: string; clientId: string; /** Especie, o "especie:presentación". */ speciesId: string; kg: number; every: number; deliveries: number; minG: number; minFresh: number; centsPerKg: number }
export interface Offer extends Deal { expiresDay: number }
export interface Contract extends Deal { dueDay: number; done: number; missed: number }
export interface StallState { level: StallLevel; crates: Crate[]; todayCents: number; todayKg: number; last: { day: number; kg: number; salesCents: number; feesCents: number } | null }

export interface CommerceState {
  /** Humor del mercado por especie. 1 = precio normal. */
  trends: Record<string, number>;
  /** Mayoreo de los últimos días, en pesos por kilo. */
  history: Record<string, number[]>;
  rivals: Record<string, { speciesId: string; kg: number; day: number }>;
  shock: { id: string; untilDay: number } | null;
  offers: Offer[];
  contracts: Contract[];
  nextId: number;
  reputation: Record<string, number>;
  /** Entregas cumplidas con cualquier cliente. */
  delivered: number;
  stall: StallState | null;
  /** Minuto en que queda lista cada obra de almacén. */
  upgrades: Record<string, number>;
  company: CompanyState;
}

const speciesOf = (id: string): SpeciesDef => { const s = species.find((k) => k.id === id); if (!s) throw new Error(`Especie desconocida: ${id}`); return s; };
export const buyerOf = (id: string): BuyerDef | undefined => market.buyers.find((b) => b.id === id);
export const clientOf = (id: string): ClientDef | undefined => market.clients.find((c) => c.id === id);
export const upgradeOf = (id: string): UpgradeDef | undefined => market.upgrades.find((u) => u.id === id);
const whole = (rng: Rng, [low, high]: readonly [number, number]): number => Math.floor(rng.range(low, high + 1));
const pick = <T>(rng: Rng, list: readonly T[]): T => { const item = list[Math.floor(rng.next() * list.length)]; if (item === undefined) throw new Error("Lista vacía"); return item; };
export const sizeShare = (crate: Crate): number => crate.avgG / (speciesOf(crate.speciesId).farm?.harvestG ?? crate.avgG);

export function newCommerce(day: number): CommerceState {
  return {
    trends: {}, history: {}, shock: null, offers: [], contracts: [], nextId: 1, delivered: 0, stall: null, upgrades: {}, company: newCompany(),
    reputation: Object.fromEntries(market.clients.map((c) => [c.id, market.contracts.startReputation])),
    // La primera cosecha de cada competidor da tiempo a conocer el mercado
    rivals: Object.fromEntries(market.rivals.map((r, i) => [r.id, { speciesId: r.species[0] ?? "tilapia", kg: r.kg[0], day: day + 9 + i * 5 }])),
  };
}

// ---------- Precios ----------

const calendarOf = (day: number) => toCalendar(day * MINUTES_PER_DAY, economy.calendar);
export function eventOn(day: number): MarketEventDef | null {
  const { season, dayOfSeason } = calendarOf(day);
  return market.events.find((e) => e.season === season && dayOfSeason >= e.from && dayOfSeason <= e.to) ?? null;
}
const shockDef = (state: CommerceState) => (state.shock ? market.shocks.list.find((s) => s.id === state.shock?.id) ?? null : null);

/** Lo que multiplica al precio base de una especie en un día. */
function priceFactor(state: CommerceState, speciesId: string, day: number, channel: "wholesale" | "retail"): number {
  const shock = shockDef(state), event = eventOn(day);
  return (state.trends[speciesId] ?? 1) * (shock && (shock.species === null || shock.species.includes(speciesId)) ? shock.factor : 1) * (event?.[channel] ?? 1);
}

/** Por qué un comprador no acepta una caja. */
export function refusal(rule: { readonly minFresh: number; readonly minSize: number; readonly takesSick: boolean; readonly accepts: BuyerDef["accepts"] }, crate: Crate): "wrong_form" | "sick" | "not_fresh" | "too_small" | null {
  return !rule.accepts.includes(crate.form ?? "whole") ? "wrong_form" : crate.sick && !rule.takesSick ? "sick" : crate.freshness < rule.minFresh ? "not_fresh" : sizeShare(crate) < rule.minSize - 1e-6 ? "too_small" : null;
}
const quality = (crate: Crate): number => Math.min(1, sizeShare(crate) / MARKET_SHARE) ** 0.5 * (0.35 + 0.65 * crate.freshness) * (crate.sick ? farmDef.sickFactor : 1) * (crate.packed ? crew.packing.quality : 1);

/** Cotiza cajas con un comprador, sobre una copia de su saturación. */
export function priceCrates(state: CommerceState, buyer: BuyerDef, crates: readonly Crate[], markets: Readonly<Record<string, MarketSlot>>, day: number): { cents: number; markets: Record<string, MarketSlot> } {
  const next = { ...markets }, seal = state.company.seal !== null && companyDef.seal.buyers.includes(buyer.id) ? 1 + companyDef.seal.bonus : 1, { season } = calendarOf(day), depth = buyer.depth * (eventOn(day)?.demand ?? 1);
  let cents = 0;
  for (const crate of crates) {
    const def = speciesOf(crate.speciesId), form = crate.form && market.forms[crate.form], key = `${buyer.id}:${goodsKey(crate)}`, slot = next[key] ?? { backlogKg: 0, trend: 1 };
    const pesos = quoteSale({ ...def, demandKgPerDay: def.demandKgPerDay * depth * (form?.demand ?? 1) }, buyer.channel, crate.kg, { ...slot, trend: priceFactor(state, crate.speciesId, day, buyer.channel) }, season, economy.market);
    cents += Math.round(100 * pesos * buyer.factor * (form?.value ?? 1) * seal * quality(crate));
    next[key] = { ...slot, backlogKg: slot.backlogKg + crate.kg };
  }
  return { cents, markets: next };
}

/** Mayoreo del día sin saturación: la referencia que da la radio. */
export function wholesaleToday(state: CommerceState, speciesId: string, day: number): number {
  const def = speciesOf(speciesId);
  return def.price.wholesale * (calendarOf(day).season === def.seasonPeak ? 1 + economy.market.seasonSwing : 1) * priceFactor(state, speciesId, day, "wholesale");
}

// ---------- Paso diario ----------

export interface CommerceEvents {
  rivalSold(rivalId: string, speciesId: string, kg: number): void;
  shock(id: string): void;
  offer(clientId: string): void;
  missed(contract: Contract, penaltyCents: number, cancelled: boolean): void;
}

/** Amanece: cambian los precios, cosechan los competidores, vencen pedidos y llegan nuevos. */
export function stepCommerceDay(state: CommerceState, markets: Record<string, MarketSlot>, day: number, rng: Rng, events: CommerceEvents): void {
  const { trend, shocks, rivals, rivalry } = market;
  for (const s of species) state.trends[s.id] = 1 + ((state.trends[s.id] ?? 1) - 1) * (1 - trend.pull) + (rng.next() - 0.5) * 2 * trend.noise;
  if (state.shock && day > state.shock.untilDay) state.shock = null;
  if (state.shock === null && rng.chance(shocks.dailyChance)) {
    const def = pick(rng, shocks.list);
    state.shock = { id: def.id, untilDay: day + whole(rng, def.days) - 1 };
    events.shock(def.id);
  }
  for (const def of rivals) {
    if (state.company.level < (def.minLevel ?? 0)) continue;
    const plan = state.rivals[def.id];
    if (plan && plan.day > day) continue;
    if (plan) {
      for (const [buyer, share] of [["ciudad", rivalry.cityShare], ["central", 1 - rivalry.cityShare]] as const) {
        const key = `${buyer}:${plan.speciesId}`, slot = markets[key] ?? { backlogKg: 0, trend: 1 };
        markets[key] = { ...slot, backlogKg: slot.backlogKg + plan.kg * share };
      }
      events.rivalSold(def.id, plan.speciesId, plan.kg);
    }
    state.rivals[def.id] = { speciesId: pick(rng, def.species), kg: Math.round(rng.range(...def.kg)), day: day + whole(rng, def.every) };
  }
  for (const s of species) state.history[s.id] = [...(state.history[s.id] ?? []), Math.round(wholesaleToday(state, s.id, day) * 10) / 10].slice(-trend.historyDays);
  stepContracts(state, day, rng, events);
}

function stepContracts(state: CommerceState, day: number, rng: Rng, events: CommerceEvents): void {
  const rules = market.contracts;
  state.offers = state.offers.filter((o) => o.expiresDay >= day);
  for (const id of Object.keys(state.reputation)) if ((state.reputation[id] ?? 0) < rules.startReputation) state.reputation[id] = (state.reputation[id] ?? 0) + 1;
  for (const c of [...state.contracts]) {
    if (c.dueDay >= day) continue;
    c.missed++;
    c.dueDay += c.every;
    state.reputation[c.clientId] = Math.max(0, (state.reputation[c.clientId] ?? 0) - rules.missReputation);
    const cancelled = c.missed >= 2 || c.done + c.missed >= c.deliveries;
    if (cancelled) state.contracts = state.contracts.filter((k) => k !== c);
    events.missed(c, Math.round(c.kg * c.centsPerKg * rules.penalty), cancelled);
  }
  if (state.offers.length >= rules.maxOffers || !rng.chance(state.offers.length === 0 ? 1 : rules.offerChance)) return;
  const clients = market.clients.filter((c) => state.delivered >= c.afterDeliveries && state.company.level >= (c.minLevel ?? 0) && (c.region !== "highlands" || state.company.highlands) && (!c.seal || state.company.seal !== null) && (state.reputation[c.id] ?? 0) >= 15 && state.offers.filter((o) => o.clientId === c.id).length < 2);
  if (clients.length === 0) return;
  const client = pick(rng, clients);
  state.offers.push(makeOffer(state, client, day, rng));
  events.offer(client.id);
}

function makeOffer(state: CommerceState, client: ClientDef, day: number, rng: Rng): Offer {
  const taken = new Set(state.offers.filter((o) => o.clientId === client.id).map((o) => o.speciesId)), free = client.species.filter((id) => !taken.has(id));
  const speciesId = pick(rng, free.length > 0 ? free : client.species), goods = parseGoods(speciesId), def = speciesOf(goods.speciesId), trust = Math.max(0, (state.reputation[client.id] ?? 0) - market.contracts.startReputation) / (100 - market.contracts.startReputation);
  const [low, high] = client.kg, kg = Math.round((low + (high - low) * Math.min(1, rng.next() * 0.6 + trust * 0.5)) / (high > 100 ? 10 : 1)) * (high > 100 ? 10 : 1);
  return {
    id: `p${state.nextId++}`, clientId: client.id, speciesId, kg, every: whole(rng, client.every), deliveries: whole(rng, client.deliveries), minG: Math.round((def.farm?.harvestG ?? 500) * client.minSize * MARKET_SHARE / 10) * 10, minFresh: client.minFresh,
    centsPerKg: Math.round(def.price.wholesale * (goods.form ? market.forms[goods.form].value : 1) * rng.range(...client.factor) * (1 + market.contracts.reputationBonus * trust)) * 100, expiresDay: day + market.contracts.offerDays,
  };
}

/** La primera fecha deja tiempo para juntar la entrega. */
export function signOffer(state: CommerceState, offer: Offer, day: number): Contract {
  const { id, clientId, speciesId, kg, every, deliveries, minG, minFresh, centsPerKg } = offer, contract: Contract = { id, clientId, speciesId, kg, every, deliveries, minG, minFresh, centsPerKg, dueDay: day + Math.max(5, offer.every), done: 0, missed: 0 };
  state.offers = state.offers.filter((o) => o !== offer);
  state.contracts.push(contract);
  return contract;
}

/** Separa de unas cajas lo que pide un contrato. `null` si no alcanza. */
export function pickForContract(contract: Contract, crates: readonly Crate[]): { left: Crate[]; kg: number } | null {
  let need = contract.kg;
  const left = crates.map((c) => {
    if (goodsKey(c) !== contract.speciesId || c.sick || c.avgG < contract.minG - 0.5 || c.freshness < contract.minFresh) return c;
    const take = Math.min(need, c.kg);
    need -= take;
    return { ...c, kg: c.kg - take };
  }).filter((c) => c.kg > 0.01);
  return need > 0.05 ? null : { left, kg: contract.kg };
}
/** Lo que hay en unas cajas que sirva para un contrato, en kilos. */
export const readyKg = (contract: Deal, crates: readonly Crate[]): number => crates.reduce((sum, c) => sum + (goodsKey(c) === contract.speciesId && !c.sick && c.avgG >= contract.minG - 0.5 && c.freshness >= contract.minFresh ? c.kg : 0), 0);

/** Deja constancia de una entrega. Devuelve si fue la última. */
export function recordDelivery(state: CommerceState, c: Contract): boolean {
  const rules = market.contracts;
  c.done++;
  c.dueDay += c.every;
  state.delivered++;
  const finished = c.done + c.missed >= c.deliveries;
  state.reputation[c.clientId] = Math.min(100, (state.reputation[c.clientId] ?? 0) + rules.deliverReputation + (finished && c.missed === 0 ? rules.doneReputation : 0));
  if (finished) state.contracts = state.contracts.filter((k) => k !== c);
  return finished;
}

// ---------- Puesto en el mercado ----------

export const newStall = (): StallState => ({ level: "fair", crates: [], todayCents: 0, todayKg: 0, last: null });
export const stallKg = (stall: StallState): number => stall.crates.reduce((sum, c) => sum + c.kg, 0);

/** Menudeo del día con el precio elegido, en pesos por kilo de pescado fresco. */
export function stallPrice(state: CommerceState, speciesId: string, level: StallLevel, day: number): number {
  const def = speciesOf(speciesId);
  return def.price.retail * (calendarOf(day).season === def.seasonPeak ? 1 + economy.market.seasonSwing : 1) * priceFactor(state, speciesId, day, "retail") * market.stall.levels[level].price;
}
/** Kilos que se venderían hoy de una especie si no faltara. */
export function stallDemand(state: CommerceState, speciesId: string, level: StallLevel, day: number, recentRival: boolean): number {
  return speciesOf(speciesId).demandKgPerDay * market.stall.demandShare * market.stall.levels[level].demand * (eventOn(day)?.demand ?? 1) * (recentRival ? market.rivalry.stallDemand : 1);
}

/** Media hora de mercado: pasa gente y se lleva lo que hay. */
export function stepStall(state: CommerceState, day: number, hour: number, hours: number, rivalSpecies: ReadonlySet<string>, rng: Rng): void {
  const { stall } = state, [open, close] = market.stall.hours;
  if (stall === null) return;
  if (hour >= open && hour < close) for (const speciesId of new Set(stall.crates.map((c) => c.speciesId))) {
    const unit = stallPrice(state, speciesId, stall.level, day);
    let want = (stallDemand(state, speciesId, stall.level, day, rivalSpecies.has(speciesId)) * hours / (close - open)) * rng.range(0.5, 1.5);
    for (const crate of stall.crates) {
      if (crate.speciesId !== speciesId || want <= 0) continue;
      // El pescado cansado se queda más tiempo en la mesa
      const kg = Math.min(crate.kg, want * (0.3 + 0.7 * crate.freshness));
      want -= kg;
      crate.kg -= kg;
      stall.todayKg += kg;
      stall.todayCents += Math.round(kg * unit * quality(crate) * 100);
    }
  }
  for (const c of stall.crates) c.freshness = Math.max(0, c.freshness - hours / (farmDef.crateFreshnessHours * market.stall.iceFactor * iceOf(c)));
  stall.crates = stall.crates.filter((c) => c.kg > 0.01);
}

/** Cierra la caja del puesto: descuenta renta y comisión. */
export function closeStallDay(stall: StallState, day: number): { salesCents: number; feesCents: number; kg: number } {
  const result = { salesCents: stall.todayCents, feesCents: Math.round(stall.todayCents * market.stall.commission) + market.stall.rentPerDay * 100, kg: stall.todayKg };
  stall.last = { day, ...result };
  stall.todayCents = stall.todayKg = 0;
  return result;
}

// ---------- Almacén ----------

const ready = (state: CommerceState, now: number, region?: RegionId): readonly UpgradeDef[] => market.upgrades.filter((u) => (state.upgrades[u.id] ?? Infinity) <= now && (region === undefined || (u.region ?? "valley") === region));
/** Sala de proceso terminada en esa granja. */
export const plantIn = (state: CommerceState, now: number, region: RegionId): UpgradeDef | undefined => ready(state, now, region).find((u) => u.process);
export const feedCapacityKg = (state: CommerceState, now: number, region: RegionId): number => farmDef.regions[region].storeKg + ready(state, now, region).reduce((sum, u) => sum + u.feedKg, 0);
export const coldCapacityKg = (state: CommerceState, now: number, region: RegionId): number => ready(state, now, region).reduce((sum, u) => sum + u.crateKg, 0);
export const powerCents = (state: CommerceState, now: number): number => ready(state, now).reduce((sum, u) => sum + u.powerPerDay * 100, 0);

/** El pez vivo que ya no aguanta en la tina se vuelve pescado entero. */
export function settleLive(crate: Crate): void { if (crate.freshness > 0.4) return; delete crate.form; crate.freshness = 0.8; }

/** El hielo se derrite; lo que cabe en el cuarto frío aguanta mucho más. */
export function ageStore(crates: readonly Crate[], state: CommerceState, now: number, hours: number, region: RegionId): void {
  let room = coldCapacityKg(state, now, region);
  const keep = Math.max(1, ...ready(state, now, region).map((u) => u.keep));
  for (const crate of crates) {
    if (crate.form === "live") { crate.freshness -= (0.6 * hours) / farmDef.liveTankHours; settleLive(crate); continue; }
    const cold = crate.kg > 0 ? Math.min(1, room / crate.kg) : 0;
    room = Math.max(0, room - crate.kg);
    crate.freshness = Math.max(0, crate.freshness - (hours / farmDef.crateFreshnessHours) * (cold / keep + (1 - cold) / iceOf(crate)));
  }
}

// ---------- Noticias ----------

/** Especies que un competidor acaba de vender en la ciudad. */
export function rivalSpecies(recent: readonly { readonly speciesId: string; readonly day: number }[], day: number): ReadonlySet<string> { return new Set(recent.filter((r) => day - r.day < market.rivalry.stallDays).map((r) => r.speciesId)); }

export function newsOf(state: CommerceState, day: number): readonly MarketNews[] {
  const news: MarketNews[] = [], shock = shockDef(state), today = eventOn(day), { noticeDays } = market.rivalry;
  if (shock && state.shock) news.push({ kind: "shock", title: shock.name, text: shock.text, inDays: 0, lastDays: state.shock.untilDay - day + 1, good: shock.factor > 1, speciesId: null });
  if (today) { let last = 1; while (eventOn(day + last) === today) last++; news.push({ kind: "event", title: today.name, text: today.text, inDays: 0, lastDays: last, good: true, speciesId: null }); }
  for (let d = 1; d <= 5; d++) { const e = eventOn(day + d); if (e && e !== today) { news.push({ kind: "event", title: e.name, text: e.text, inDays: d, lastDays: e.to - e.from + 1, good: true, speciesId: null }); break; } }
  for (const def of market.rivals) {
    const plan = state.rivals[def.id];
    if (plan && state.company.level >= (def.minLevel ?? 0) && plan.day - day <= noticeDays) news.push({ kind: "rival", title: def.name, text: `Va a sacar unos ${Math.round(plan.kg / 10) * 10} kg de ${speciesOf(plan.speciesId).name.toLowerCase()} a la ciudad.`, inDays: plan.day - day, lastDays: 0, good: false, speciesId: plan.speciesId });
  }
  return news;
}
