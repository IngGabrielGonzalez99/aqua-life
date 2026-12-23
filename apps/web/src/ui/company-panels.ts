import { city, company, economy } from "@aqua/content";
import type { CompanyView, DayAccount, GameSnapshot } from "@aqua/sim";
import { h, money, weight } from "./dom.ts";
import type { PanelKit } from "./farm-panels.ts";
import { pondIn } from "./words.ts";

/** Días con los que se calcula lo que cuesta un día normal. */
const RECENT_DAYS = 7;
/** Gastos que se repiten todos los días. Lo que se compra una vez no cuenta. */
const RUNNING = ["upkeep", "wages", "stall", "loan"] as const;
const NEEDS = { soldKg: "Pescado vendido", delivered: "Entregas cumplidas", staff: "Personas contratadas", highlandPonds: "Canales en la sierra" } as const;
const FAULTS = { sick: "peces enfermos sin tratar", dirty: "agua sucia", crowded: "demasiados peces" } as const;
type Loan = NonNullable<CompanyView["loan"]>;

const inDays = (n: number): string => (n <= 0 ? "hoy" : n === 1 ? "mañana" : `en ${n} días`);
const amount = (id: keyof typeof NEEDS, v: number): string => (id === "soldKg" ? weight(v) : `${Math.floor(v)}`);
const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** Cuánto cuesta un día normal y cuántos aguanta el dinero en mano sin vender nada. */
function runway(s: GameSnapshot): { readonly perDayCents: number; readonly days: number } {
  const recent = s.ledger.days.filter((d: DayAccount) => d.day < s.date.day && d.day >= s.date.day - RECENT_DAYS), span = Math.max(1, Math.min(RECENT_DAYS, s.date.day));
  const perDayCents = recent.reduce((sum, d) => sum + RUNNING.reduce((n, key) => n + (d.costs[key] ?? 0), 0), 0) / span;
  return { perDayCents, days: perDayCents > 0 ? Math.floor(s.moneyCents / perDayCents) : Number.POSITIVE_INFINITY };
}

/** Caja popular y pestaña Empresa: niveles, préstamo, sello, concesión e impuestos. */
export class CompanyPanels {
  readonly #kit: PanelKit;
  constructor(kit: PanelKit) { this.#kit = kit; }

  #button(label: string, focus: string, act: () => void, options: { main?: boolean; disabled?: boolean } = {}): HTMLButtonElement {
    return h("button", { class: options.main ? "main" : "", "data-focus": focus, disabled: options.disabled ?? false, onclick: () => { this.#kit.host.sound("tap"); act(); } }, label);
  }
  /** Qué dice un botón que cuesta dinero y si se puede usar. */
  #price(s: GameSnapshot, cents: number, label: string, blocked = ""): readonly [string, boolean] {
    const short = cents - s.moneyCents;
    return blocked ? [blocked, true] : short > 0 ? [`Te faltan ${money(short + 99)}`, true] : [label, false];
  }

  #needs(firm: CompanyView): HTMLElement[] {
    return firm.next ? firm.next.needs.map(({ id, have, need }) => h("div", { class: `trust${have >= need ? " done" : ""}` }, h("span", {}, NEEDS[id]), h("span", { class: "bar" }, h("i", { style: `transform:scaleX(${Math.min(1, have / need).toFixed(3)})` })), h("small", {}, have >= need ? "Cumplido" : `${amount(id, have)} de ${amount(id, need)}`))) : [];
  }
  #perks(level: number): string {
    const def = company.levels[level];
    return def ? `Hasta ${def.staff} personas, ${def.contracts} pedidos a la vez${def.loan > 0 ? ` y préstamos de ${money(def.loan * 100)}` : ""}. ${def.tax > 0 ? `Paga ${percent(def.tax)} de impuesto sobre la ganancia de cada estación.` : "No paga impuestos."}` : "";
  }
  #loanLine(loan: Loan): string { return `Debes ${money(loan.owedCents)}. Se abonan ${money(loan.perDayCents)} cada amanecer, durante ${Math.ceil(loan.owedCents / loan.perDayCents)} días más.${loan.late > 0 ? ` Has fallado ${loan.late === 1 ? "un pago" : `${loan.late} pagos`}.` : ""}`; }

  // ---------- Caja popular ----------

  office(s: GameSnapshot): HTMLElement {
    const firm = s.commerce.company, sim = this.#kit.host.sim(), open = s.travel.cityOpen, { seal, loan } = company, { next } = firm, run = (r: Parameters<PanelKit["run"]>[0]): void => { if (this.#kit.run(r)) this.#kit.host.farmSound("thud"); };
    const row = (title: string, text: (HTMLElement | string | null)[], ...actions: (HTMLElement | null)[]): HTMLElement => h("div", { class: "row deed" }, h("div", {}, h("strong", {}, title), ...text.map((t) => (typeof t === "string" ? h("small", {}, t) : t))), h("div", { class: "stack" }, ...actions));
    const [upText, upOff] = next ? this.#price(s, next.priceCents, `Registrar por ${money(next.priceCents)}`, next.ready ? "" : "Aún no cumples") : ["", true];
    const [sealText, sealOff] = this.#price(s, seal.price * 100, `Pedir el sello por ${money(seal.price * 100)}`, firm.level < seal.minLevel ? `Pide ser ${(company.levels[seal.minLevel]?.name ?? "").toLowerCase()}` : "");
    const [waterText, waterOff] = this.#price(s, economy.regionLicense * 100, `Tramitar por ${money(economy.regionLicense * 100)}`, firm.level < 2 ? `Pide ser ${(company.levels[2]?.name ?? "").toLowerCase()}` : "");
    const amounts = loan.amounts.filter((k) => k * 100 <= firm.loanLimitCents), debt = firm.loan;
    return h("section", { class: "panel paper", "aria-label": "Caja Popular San Jacinto" },
      h("header", {}, h("div", { style: "flex:1" }, h("h2", {}, "Caja Popular"), h("p", {}, `${open ? "Atiende doña Irma" : "Ahora está cerrado. Atiende doña Irma"}, de ${city.hours[0]}:00 a ${city.hours[1]}:00`)), h("p", { class: "purse num" }, money(s.moneyCents))),
      h("div", { class: "body" },
        h("h3", { class: "section" }, `Tu negocio: ${firm.name}`), h("p", { class: "soft tight" }, this.#perks(firm.level)),
        next ? row(`Siguiente nivel: ${next.name}`, [next.text, this.#perks(firm.level + 1), h("div", { class: "needs" }, ...this.#needs(firm))], this.#button(upText, "upgrade", () => { run(sim.dispatch("company.upgrade", {})); }, { main: true, disabled: upOff || !open })) : h("p", {}, "Ya no hay un nivel más alto en toda la región."),
        h("h3", { class: "section" }, "Préstamo"),
        debt ? row("Tu préstamo", [this.#loanLine(debt)], this.#button(s.moneyCents >= debt.owedCents ? `Liquidar ${money(debt.owedCents)}` : `Abonar ${money(Math.floor(s.moneyCents / 2 / 100) * 100)}`, "repay", () => { run(sim.dispatch("company.repay", { amountCents: s.moneyCents >= debt.owedCents ? debt.owedCents : Math.floor(s.moneyCents / 2 / 100) * 100 })); }, { disabled: !open || s.moneyCents < 200 }))
          : amounts.length === 0 ? h("p", {}, firm.level < 1 ? "La caja le presta solo a granjas registradas." : "Fallaste demasiados pagos: la caja ya no te presta.")
            : row("Dinero para crecer", [`Se paga en ${loan.days} días, con ${percent(loan.interest)} de interés. Si un día no alcanza, hay recargo de ${percent(loan.lateFee)}.`], h("div", { class: "choice" }, ...amounts.map((k) => this.#button(money(k * 100), `borrow-${k}`, () => { run(sim.dispatch("company.borrow", { amount: k })); }, { disabled: !open })))),
        h("h3", { class: "section" }, "Permisos"),
        firm.highlands ? row("Concesión de agua en la sierra", ["Es tuya. La granja está subiendo por el camino de La Sierra, y también llega el autobús."], h("span", { class: "calm" }, "Vigente"))
          : row("Concesión de agua en la sierra", ["Agua fría y corriente para criar trucha, que vale más del doble que la tilapia. Incluye cabaña, bodega y cuatro terrazas para canales."], this.#button(waterText, "highlands", () => { run(sim.dispatch("company.openHighlands", {})); }, { main: firm.level >= 2, disabled: waterOff || !open })),
        firm.seal ? row("Sello Agua Limpia", [this.#sealLine(s, firm.seal)], h("span", { class: firm.seal.strikes > 0 ? "alarm" : "calm" }, firm.seal.strikes > 0 ? "Con una falta" : "Vigente"))
          : row("Sello Agua Limpia", [`La ciudad y la capital pagan ${percent(seal.bonus)} más. Cada ${seal.auditEvery[0]} a ${seal.auditEvery[1]} días revisan sin avisar: con dos faltas por agua sucia, peces enfermos o apretados se pierde.`], this.#button(sealText, "seal", () => { run(sim.dispatch("company.seal", {})); }, { disabled: sealOff || !open }))),
      h("footer", {}, h("span", { role: "status" }, this.#kit.message()), this.#kit.close("Salir")));
  }

  #sealLine(s: GameSnapshot, seal: NonNullable<CompanyView["seal"]>): string {
    const { last } = seal, site = last?.siteId ? pondIn(s, last.siteId)?.name.toLowerCase() : undefined;
    return `${last ? `En la última revisión ${last.passed ? "todo estaba en orden" : `hallaron ${last.fault ? FAULTS[last.fault] : "una falta"}${site ? ` en: ${site}` : ""}`}.` : "Todavía no te revisan."} Mantén el agua clara, los peces sanos y sin apretarse.`;
  }

  // ---------- Libreta ----------

  notebook(s: GameSnapshot): HTMLElement[] {
    const firm = s.commerce.company, { perDayCents, days } = runway(s), { next, tax, loan } = firm, vehicles = s.travel.vehicles.filter((v) => v.longHaul).length;
    const ponds = [...s.farm.ponds, ...s.sierra.farm.ponds].filter((p) => p.phase !== "wild").length, staff = s.crew.workers.length + s.sierra.crew.workers.length;
    const mood = days < 5 ? "bad" : days < 12 ? "fair" : "good", reading = (label: string, value: string, note: string, tone = "good"): HTMLElement => h("div", { class: `reading ${tone}` }, h("dt", {}, label), h("dd", {}, h("strong", {}, value), h("small", {}, note)));
    return [h("p", { class: "lead" }, `${firm.name}. ${ponds === 0 ? "Todavía no crías peces" : `${ponds} ${ponds === 1 ? "criadero" : "criaderos"}`}, ${staff === 0 ? "sin personal" : staff === 1 ? "una persona" : `${staff} personas`}${vehicles > 0 ? ` y ${vehicles === 1 ? "un camión" : `${vehicles} camiones`}` : ""}.`),
      h("h3", { class: "section" }, "Caja"),
      h("dl", { class: "readings" },
        reading("Gasto de un día normal", money(perDayCents), "Salarios, mantenimiento, luz, puesto y préstamo, según la última semana. No incluye alimento."),
        reading("Sin vender nada aguantas", !Number.isFinite(days) || days > 200 ? "Sin problema" : days === 1 ? "Un día" : `${days} días`, mood === "bad" ? "Vende pronto o recorta gastos." : mood === "fair" ? "Cuida no gastar de golpe." : "Hay margen para invertir.", mood),
        ...(loan ? [reading("Préstamo", money(loan.owedCents), this.#loanLine(loan), loan.late > 0 ? "bad" : "good")] : []),
        ...(tax ? [reading("Impuesto de la estación", tax.estimateCents > 0 ? `Unos ${money(tax.estimateCents)}` : "Nada por ahora", `Se cobra ${inDays(tax.inDays)}: ${percent(tax.share)} de la ganancia. Lo que inviertes en la granja cuenta como gasto.`, tax.estimateCents > s.moneyCents ? "bad" : "good")] : [])),
      ...(next ? [h("h3", { class: "section" }, `Para ser ${next.name}`), h("p", {}, next.text), ...this.#needs(firm), h("p", { class: "soft" }, `El trámite cuesta ${money(next.priceCents)} en la caja popular de ${city.name}, frente a la plaza.`)] : [h("p", {}, "Llegaste al nivel más alto. Ahora se trata de que dure.")]),
      ...(firm.seal ? [h("h3", { class: "section" }, "Sello Agua Limpia"), h("p", {}, this.#sealLine(s, firm.seal))] : [])];
  }
}
