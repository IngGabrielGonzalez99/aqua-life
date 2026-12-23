import { company as rules, economy } from "@aqua/content";
import type { CompanyLevelDef } from "@aqua/content";
import { comfortableCount, farmableSpecies, pondOf, sitesIn } from "../aquaculture/farm.ts";
import type { FarmState } from "../aquaculture/farm.ts";
import type { AuditFault, CompanyView, DayAccount } from "../contracts/simulation.ts";
import type { Rng } from "../core/rng.ts";

export interface LoanState { principalCents: number; /** Lo que falta por pagar, con intereses. */ owedCents: number; perDayCents: number; late: number }
export interface SealState { nextAudit: number; strikes: number; last: { day: number; passed: boolean; fault: AuditFault | null; siteId: string | null } | null }
export interface CompanyState {
  level: number;
  loan: LoanState | null;
  /** Pagos fallados en toda la partida: la caja popular tiene memoria. */
  lateEver: number;
  seal: SealState | null;
  /** Concesión de agua en la sierra. */
  highlands: boolean;
  lastTax: { day: number; cents: number } | null;
}
export const newCompany = (): CompanyState => ({ level: 0, loan: null, lateEver: 0, seal: null, highlands: false, lastTax: null });

export function levelOf(level: number): CompanyLevelDef {
  const def = rules.levels[level];
  if (def === undefined) throw new Error(`Nivel de empresa desconocido: ${level}`);
  return def;
}

/** Lo que se ha logrado de verdad y cuenta para subir de nivel. */
export interface Milestones { readonly soldKg: number; readonly delivered: number; readonly staff: number; readonly highlandPonds: number }
export const missing = (def: CompanyLevelDef, have: Milestones): boolean => (Object.keys(def.needs) as (keyof Milestones)[]).some((k) => have[k] < (def.needs[k] ?? 0));

export function newLoan(cents: number): LoanState {
  const owedCents = Math.round(cents * (1 + rules.loan.interest));
  return { principalCents: cents, owedCents, perDayCents: Math.ceil(owedCents / rules.loan.days), late: 0 };
}

/** Ganancia de la estación que acaba, antes de impuestos. Lo que se invierte en la granja cuenta como gasto. */
export function seasonProfit(accounts: readonly DayAccount[], day: number): number {
  const from = day - economy.calendar.daysPerSeason, sum = (values: Readonly<Record<string, number>>): number => Object.values(values).reduce((a, b) => a + b, 0);
  return accounts.filter((a) => a.day >= from && a.day < day).reduce((total, a) => total + sum(a.sales) - sum(a.costs as Record<string, number>) + (a.costs.tax ?? 0) + (a.costs.loan ?? 0), 0);
}

export interface AuditResult { readonly fault: AuditFault | null; readonly siteId: string | null }
/** Lo que mira la inspección: agua, salud y espacio. */
export function audit(farms: readonly FarmState[], now: number): AuditResult {
  for (const farm of farms) for (const site of sitesIn(farm.region)) {
    const p = farm.ponds[site.id];
    if (p === undefined || p.readyAt > now) continue;
    const s = farmableSpecies.find((k) => k.id === p.speciesId), crowding = s ? p.count / comfortableCount(pondOf(site), s) : 0;
    const fault: AuditFault | null = p.sick > 0 && now >= p.treatedUntil ? "sick" : p.pollution > rules.seal.maxPollution ? "dirty" : crowding > rules.seal.maxCrowding ? "crowded" : null;
    if (fault) return { fault, siteId: site.id };
  }
  return { fault: null, siteId: null };
}
export const nextAudit = (day: number, rng: Rng): number => day + Math.round(rng.range(...rules.seal.auditEvery));

export function companyView(state: CompanyState, have: Milestones, day: number, accounts: readonly DayAccount[]): CompanyView {
  const def = levelOf(state.level), next = rules.levels[state.level + 1] ?? null, { daysPerSeason } = economy.calendar, taxDay = (Math.floor(day / daysPerSeason) + 1) * daysPerSeason;
  return {
    level: state.level, name: def.name, maxStaff: def.staff, maxContracts: def.contracts, highlands: state.highlands,
    next: next && { name: next.name, text: next.text, priceCents: next.price * 100, needs: (Object.keys(next.needs) as (keyof Milestones)[]).map((id) => ({ id, have: have[id], need: next.needs[id] ?? 0 })), ready: !missing(next, have) },
    loan: state.loan && { owedCents: state.loan.owedCents, perDayCents: state.loan.perDayCents, late: state.loan.late }, loanLimitCents: state.lateEver >= rules.loan.badAfter ? 0 : def.loan * 100,
    seal: state.seal && { auditInDays: state.seal.nextAudit - day, strikes: state.seal.strikes, last: state.seal.last },
    tax: def.tax === 0 ? null : { share: def.tax, inDays: taxDay - day, estimateCents: Math.max(0, Math.round(seasonProfit(accounts, day + 1 + (daysPerSeason - 1 - (day % daysPerSeason))) * def.tax)) }, lastTax: state.lastTax,
  };
}
