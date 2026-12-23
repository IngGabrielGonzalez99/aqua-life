import { crew as rules, economy, species } from "@aqua/content";
import type { RegionId, ShiftId, SkillId, TaskId } from "@aqua/content";
import { speciesIn } from "@aqua/sim";
import type { CandidateView, CrewLogEntry, GameSnapshot, OrdersView, WorkerView } from "@aqua/sim";
import { h, money } from "./dom.ts";
import { activity, crewLine, firstName, isTrouble, roleName, taskName, traitName } from "./crew-text.ts";
import type { PanelKit } from "./farm-panels.ts";
import { allWorkers, crewIn, farmIn, openRegions, pondIn, REGION_NAME, theSite } from "./words.ts";

const SHIFTS = Object.keys(rules.shifts) as ShiftId[], LOG_LINES = 14, WAGE_STEP = 5;
const hours = ([a, b]: readonly [number, number]): string => `${a}:00 a ${b}:00`;
const skillWord = (v: number): string => (v < 0.3 ? "Apenas empieza" : v < 0.5 ? "Se defiende" : v < 0.7 ? "Buen oficio" : v < 0.88 ? "Gran oficio" : "De lo mejor");
const careWord = (v: number): string => (v < 0.45 ? "Baja" : v < 0.62 ? "Regular" : v < 0.8 ? "Alta" : "Muy alta");
const paceWord = (v: number): string => (v < 0.93 ? "Pausado" : v < 1.07 ? "Normal" : v < 1.2 ? "Rápido" : "Muy rápido");
const moodWord = ({ mood: v, wage, fairWage }: WorkerView): readonly [string, "good" | "fair" | "bad"] => (v > 0.7 ? ["Le gusta trabajar aquí", "good"] : v > 0.4 ? ["Trabaja sin queja", "good"] : v > 0.22 ? [wage < fairWage ? "Quiere ganar más" : "Anda de malas", "fair"] : ["Piensa irse", "bad"]);
const oddsText = (v: number): string => (v < 0.02 ? "Casi nunca falla" : `Falla 1 de cada ${Math.max(2, Math.round(1 / v))} veces`);
const SELL_VALLEY: readonly (readonly [OrdersView["sellTo"], string, string])[] = [["best", "Donde paguen mejor", "En San Jacinto si alguien maneja; si no, a don Chuy"], ["granja", "A don Chuy", "Aquí mismo, a precio de mayoreo"], ["hold", "Guardarla", "Tú decides cuándo y a quién"]];

const SELL: Readonly<Record<RegionId, typeof SELL_VALLEY>> = { valley: SELL_VALLEY, highlands: [["best", "Donde paguen mejor", "En San Jacinto o en la capital, si alguien maneja. A la fonda la llevas tú"], ["hold", "Guardarla", "Tú decides cuándo y a quién"]] };

/** Tablón de avisos, ficha de cada trabajador y pestaña Personal de la libreta. */
export class CrewPanels {
  workerId = "";
  /** Se abrió hablando con la persona, no desde la libreta. */
  inPerson = false;
  #firing = false;
  /** Granja cuyas instrucciones se están viendo. */
  region: RegionId | null = null;
  readonly #kit: PanelKit;

  constructor(kit: PanelKit) { this.#kit = kit; }
  reset(): void { this.#firing = false; }

  #button(label: string, focus: string, act: () => void, options: { main?: boolean; disabled?: boolean; pressed?: boolean; plain?: boolean; first?: boolean; name?: string } = {}): HTMLButtonElement {
    return h("button", { class: options.main ? "main" : options.plain ? "plain" : "", "data-focus": focus, "data-first": options.first ?? false, disabled: options.disabled ?? false, "aria-pressed": options.pressed === undefined ? undefined : String(options.pressed), "aria-label": options.name, onclick: () => { this.#kit.host.sound("tap"); act(); } }, label);
  }
  #face(who: CandidateView): HTMLImageElement { return h("img", { class: "face", src: this.#kit.host.portrait(who), alt: `Retrato de ${who.name}`, draggable: "false" }); }
  #skills(who: CandidateView): HTMLElement {
    const own = new Set<SkillId>(rules.roles.find((r) => r.id === who.role)?.tasks.map((t) => rules.tasks.find((d) => d.id === t)?.skill ?? "field"));
    return h("div", { class: "skills" }, ...[...own].map((id) => { const v = who.skills[id] ?? 0, fill = h("i"); fill.style.transform = `scaleX(${v.toFixed(3)})`; return h("div", {}, h("span", {}, rules.skills[id]), h("div", { class: "bar" }, fill), h("small", {}, skillWord(v))); }));
  }

  // ---------- Tablón de avisos ----------

  board(s: GameSnapshot): HTMLElement {
    const { crew } = s, region = this.#kit.host.region(), staff = allWorkers(s).length, most = s.commerce.company.maxStaff, sim = this.#kit.host.sim(), full = staff >= most, left = crew.boardInDays;
    const paper = (c: CandidateView, i: number): HTMLElement => {
      const trait = rules.traits.find((t) => t.id === c.trait), role = rules.roles.find((r) => r.id === c.role), short = s.moneyCents < c.wage * 100;
      return h("article", { class: "seeker", "aria-label": c.name }, this.#face(c), h("h3", {}, c.name), h("p", { class: "job" }, roleName(c)), h("p", {}, role?.description ?? ""), this.#skills(c),
        h("p", { class: "quote" }, h("b", {}, traitName(c)), `. ${trait?.text ?? ""}`),
        h("p", { class: "ask" }, h("span", { class: "num" }, `$${c.wage}`), " al día"),
        this.#button(full ? "Equipo completo" : short ? "No alcanza para su día" : "Contratar", `hire-${c.id}`, () => { if (this.#kit.run(sim.dispatch("crew.hire", { candidateId: c.id }))) { if (region === "highlands") sim.dispatch("crew.assign", { workerId: c.id, region }); this.#kit.host.farmSound("thud"); this.#kit.say(`${firstName(c.name)} empieza ${region === "highlands" ? "aquí en la sierra, " : ""}en el turno de la mañana, de ${hours(rules.shifts.morning.hours)}. Puedes cambiárselo en la libreta, en Personal.`); } }, { main: true, disabled: full || short, first: i === 0 }));
    };
    return h("section", { class: "panel board", "aria-label": "Tablón de avisos" },
      h("header", {}, h("div", { style: "flex:1" }, h("h2", {}, "Se busca trabajo"), h("p", {}, `${staff} de ${most} personas en tu equipo${region === "highlands" ? ". Quien contrates aquí se queda en la sierra" : ""}`)), h("span", { class: "num purse" }, money(s.moneyCents))),
      h("div", { class: "body" }, crew.board.length === 0 ? h("p", { class: "empty" }, "Ya no quedan papelitos. Pronto llega más gente buscando trabajo.") : h("div", { class: "seekers" }, ...crew.board.map(paper))),
      h("footer", {}, h("span", { role: "status" }, this.#kit.message() || (crew.advertised ? "Tu anuncio ya está puesto: mañana llegan otros candidatos." : `Los papelitos cambian ${left <= 1 ? "mañana" : `en ${left} días`}.`)), h("div", { style: "display:flex;gap:.7rem" }, this.#kit.close("Cerrar"),
        this.#button(crew.advertised ? "Anuncio puesto" : `Poner un anuncio, $${rules.board.adPrice}`, "ad", () => { this.#kit.run(sim.dispatch("crew.advertise", {})); }, { disabled: crew.advertised || s.moneyCents < rules.board.adPrice * 100 }))));
  }

  // ---------- Ficha ----------

  #site(s: GameSnapshot): (id: string) => string { return (id) => pondIn(s, id)?.name ?? id; }
  #doing(w: WorkerView, s: GameSnapshot): string { return activity(w, this.#site(s), (id) => allWorkers(s).find((o) => o.id === id)?.name); }

  sheet(s: GameSnapshot): HTMLElement {
    const w = allWorkers(s).find((o) => o.id === this.workerId), region: RegionId = s.crew.workers.some((o) => o.id === this.workerId) ? "valley" : "highlands", regions = openRegions(s);
    if (!w) return h("section", { class: "panel paper clipboard", "aria-label": "Trabajador" }, h("header", {}, h("h2", {}, "Ya no trabaja aquí")), h("footer", {}, h("span", {}), this.#kit.close("Cerrar")));
    const { host } = this.#kit, sim = host.sim(), who = firstName(w.name), out = w.job?.task === "haul", [mood, tone] = moodWord(w), trait = rules.traits.find((t) => t.id === w.trait), manager = crewIn(s, region).workers.some((o) => o.role === "manager" && !o.resting);
    const run = (r: Parameters<PanelKit["run"]>[0]): boolean => this.#kit.run(r), base = economy.workerDailyWage[w.role], low = Math.ceil((base * rules.wage.least) / WAGE_STEP) * WAGE_STEP, high = Math.floor(base * rules.wage.most);
    const reading = (label: string, word: string, kind = "good", note = ""): HTMLElement => h("div", { class: `reading ${kind}` }, h("dt", {}, label), h("dd", {}, h("strong", {}, word), note ? h("small", {}, note) : null));
    const wage = (by: number) => (): void => { run(sim.dispatch("crew.setWage", { workerId: w.id, wage: w.wage + by })); };
    const guide = w.role === "manager" ? "Se organiza sin ayuda." : w.guided ? "Ya sabe qué toca hoy: falla menos y aprende más rápido." : manager ? "Tu encargado le va a dar instrucciones." : this.inPerson ? "Con una orientación al día falla cuatro veces menos." : `Acércate a ${who} para orientarle: así falla cuatro veces menos.`;
    return h("section", { class: "panel paper clipboard", "aria-label": w.name },
      h("header", {}, this.#face(w), h("div", { style: "flex:1" }, h("h2", {}, w.name), h("p", {}, `${roleName(w)}. ${w.daysWorked === 0 ? "Acaba de llegar" : w.daysWorked === 1 ? "Lleva un día contigo" : `Lleva ${w.daysWorked} días contigo`}.`)), h("p", { class: "ask" }, h("span", { class: "num" }, money(w.payCents)), " al día")),
      h("div", { class: "body" }, h("p", { class: "lead" }, `${this.#doing(w, s)}.`), h("div", { class: "columns" },
        h("div", {}, h("h3", { class: "section" }, "Oficio"), this.#skills(w),
          h("dl", { class: "readings traits", style: "margin-top:.9rem" }, reading("Ánimo", w.unpaidDays > 0 ? "Le debes dinero" : mood, w.unpaidDays > 0 ? "bad" : tone), reading("Productividad", paceWord(w.pace), "good"), reading("Responsabilidad", careWord(w.care), w.care < 0.45 ? "fair" : "good", trait ? `${traitName(w)}. ${trait.text}` : ""),
            reading("Supervisión", w.role === "manager" ? "No la necesita" : w.guided ? "Ya tiene instrucciones" : "Trabaja por su cuenta", w.guided || w.role === "manager" ? "good" : "fair", guide), reading("Errores", oddsText(w.slipOdds), w.slipOdds > 0.12 ? "bad" : w.slipOdds > 0.06 ? "fair" : "good", `${w.done} tareas hechas, ${w.mistakes} con error.`))),
        h("div", {}, h("h3", { class: "section" }, "Turno"),
          h("div", { class: "choice levels" }, ...SHIFTS.map((id) => { const { name, hours: range, pay } = rules.shifts[id], b = this.#button(name, `shift-${id}`, () => { run(sim.dispatch("crew.setShift", { workerId: w.id, shift: id })); }, { pressed: w.shift === id }); b.append(h("small", {}, `${hours(range)}${pay > 1 ? `, paga ${Math.round((pay - 1) * 100)}% más` : ""}`)); return b; })),
          ...(regions.length > 1 ? [h("h3", { class: "section" }, "Granja"), h("div", { class: "choice" }, ...regions.map((id) => this.#button(REGION_NAME[id], `farm-${id}`, () => { if (run(sim.dispatch("crew.assign", { workerId: w.id, region: id })) && this.inPerson) host.close(); }, { pressed: region === id, disabled: region === id || out })))] : []),
          h("h3", { class: "section" }, "Tareas"), h("p", { class: "soft tight" }, "Hace primero lo que está más arriba."), this.#tasks(w),
          h("h3", { class: "section" }, "Salario"), h("div", { class: "serve pay" }, h("div", { class: "stepper" }, this.#button("−", "wage-less", wage(-WAGE_STEP), { disabled: w.wage - WAGE_STEP < low, name: "Bajar el salario" }), h("span", { class: "num", "aria-live": "polite" }, `$${w.wage}`), this.#button("+", "wage-more", wage(WAGE_STEP), { disabled: w.wage + WAGE_STEP > high, name: "Subir el salario" })), h("small", {}, w.wage >= w.fairWage ? `Con lo que sabe vale $${w.fairWage}. Le pagas bien.` : `Con lo que sabe vale $${w.fairWage}. Si le pagas mucho menos, se va.`)),
          h("div", { class: "actions" }, this.#button(w.resting ? "Que vuelva a trabajar" : "Dar descanso sin goce", "rest", () => { run(sim.dispatch("crew.setResting", { workerId: w.id, resting: !w.resting })); }, { disabled: out }),
            this.#firing ? this.#button(`Sí, despedir a ${who}`, "fire", () => { if (!run(sim.dispatch("crew.dismiss", { workerId: w.id }))) return; if (this.inPerson) host.close(); else host.showCrew(); }, { main: true }) : this.#button("Despedir", "fire", () => { this.#firing = true; this.#kit.redraw(); }, { plain: true, disabled: out })))) ),
      h("footer", {}, h("span", { role: "status" }, this.#kit.message() || (out ? "Mientras anda en el camino no puedes despedirle ni darle descanso." : "")), h("div", { style: "display:flex;gap:.7rem" }, this.inPerson ? null : this.#button("Volver a la libreta", "back", () => { host.showCrew(); }), this.#kit.close("Cerrar"),
        w.role === "manager" || !this.inPerson ? null : this.#button(w.guided ? "Ya tiene instrucciones" : `Orientar a ${who}`, "guide", () => { if (run(sim.dispatch("crew.guide", { workerId: w.id }))) this.#kit.say(`${who} ya sabe qué hacer hoy.`); }, { main: true, first: true, disabled: w.guided || !w.present || out }))));
  }

  /** Tareas del puesto: las activas en orden y, al final, las que no hace. */
  #tasks(w: WorkerView): HTMLElement {
    const sim = this.#kit.host.sim(), all = rules.roles.find((r) => r.id === w.role)?.tasks ?? [], off = all.filter((t) => !w.tasks.includes(t)), set = (tasks: readonly TaskId[]): void => { this.#kit.run(sim.dispatch("crew.setTasks", { workerId: w.id, tasks })); };
    const line = (id: TaskId, i: number): HTMLElement => {
      const on = i >= 0, swap = [...w.tasks];
      if (on && i > 0) [swap[i - 1], swap[i]] = [id, w.tasks[i - 1] ?? id];
      return h("li", { class: on ? "" : "off" }, h("label", {}, h("input", { type: "checkbox", checked: on, "data-focus": `task-${id}`, onchange: () => { this.#kit.host.sound("tap"); set(on ? w.tasks.filter((t) => t !== id) : [...w.tasks, id]); } }), h("span", {}, h("strong", {}, taskName(id)), h("small", {}, rules.tasks.find((t) => t.id === id)?.description ?? ""))),
        on && i > 0 ? this.#button("Antes", `up-${id}`, () => { set(swap); }, { name: `Hacer ${taskName(id).toLowerCase()} antes` }) : h("span", {}));
    };
    return h("ol", { class: "tasks" }, ...w.tasks.map(line), ...off.map((id) => line(id, -1)));
  }

  // ---------- Libreta ----------

  notebook(s: GameSnapshot): HTMLElement[] {
    const regions = openRegions(s), region = this.region ?? this.#kit.host.region(), workers = allWorkers(s), here = crewIn(s, region);
    if (workers.length === 0) return [h("p", { class: "empty" }, "Trabajas sin ayuda. En el tablón de avisos, junto al puesto de doña Meche, la gente del pueblo deja sus datos: alguien puede dar de comer, cuidar el agua o llevar la cosecha mientras tú haces otra cosa."), ...this.#log(s)];
    const payroll = workers.filter((w) => !w.resting).reduce((n, w) => n + w.payCents, 0);
    return [
      h("p", { class: "lead" }, `${workers.length === 1 ? "Una persona trabaja contigo" : `${workers.length} personas trabajan contigo`}. La raya cuesta ${money(payroll)} al día y se paga al amanecer.`),
      ...(regions.length > 1 ? [h("div", { class: "choice view" }, ...regions.map((id) => this.#button(`${REGION_NAME[id]}, ${crewIn(s, id).workers.length}`, `crew-${id}`, () => { this.region = id; this.#kit.redraw(); }, { pressed: region === id })))] : []),
      ...(here.workers.length === 0 ? [h("p", {}, "Aquí no trabaja nadie. En la ficha de cada persona puedes pasarla a esta granja.")] : []),
      h("div", { class: "rows" }, ...here.workers.map((w) => {
        const [mood, tone] = moodWord(w), notes = [w.unpaidDays > 0 ? "Le debes dinero" : tone === "good" ? "" : mood, !w.guided && w.role !== "manager" && !w.resting && w.present ? "Sin supervisión" : ""].filter(Boolean).join(". ");
        return h("div", { class: "row hand" }, this.#face(w), h("div", {}, h("strong", {}, w.name), h("small", {}, `${roleName(w)}, turno de la ${rules.shifts[w.shift].name.toLowerCase()}. ${this.#doing(w, s)}.`), notes ? h("small", { class: "alarm" }, `${notes}.`) : null), h("span", { class: "num" }, money(w.payCents)), this.#button("Ver ficha", `open-${w.id}`, () => { this.workerId = w.id; this.inPerson = false; this.#kit.host.showWorker(w.id, false); }));
      })), ...this.#orders(s, region), ...this.#log(s, region)];
  }

  #orders(s: GameSnapshot, region: RegionId): HTMLElement[] {
    const { orders, workers } = crewIn(s, region), sim = this.#kit.host.sim(), set = (change: Partial<OrdersView>) => (): void => { this.#kit.run(sim.dispatch("crew.setOrders", { ...change, region })); }, has = (task: TaskId): boolean => workers.some((w) => w.tasks.includes(task) && !w.resting);
    const stepper = (id: string, value: number, text: string, by: number, high: number, change: (v: number) => Partial<OrdersView>, name: string): HTMLElement => h("div", { class: "stepper" }, this.#button("−", `less-${id}`, set(change(Math.max(0, value - by))), { disabled: value <= 0, name: `Menos ${name}` }), h("span", { class: "num", "aria-live": "polite" }, text), this.#button("+", `more-${id}`, set(change(Math.min(high, value + by))), { disabled: value >= high, name: `Más ${name}` }));
    const line = (label: string, note: string, control: HTMLElement): HTMLElement => h("div", { class: "order" }, h("div", {}, h("strong", {}, label), note ? h("small", {}, note) : null), control);
    const reserve = Math.round(orders.reserveCents / 100), ponds = farmIn(s, region).ponds.filter((p) => p.phase !== "wild"), plant = s.commerce.upgrades.find((u) => u.id === (region === "valley" ? "plant" : "smokehouse"));
    return [h("h3", { class: "section" }, openRegions(s).length > 1 ? `Instrucciones para ${REGION_NAME[region]}` : "Instrucciones para el equipo"),
      h("div", { class: "choice levels" }, ...SELL[region].map(([id, name, text]) => { const b = this.#button(name, `sell-${id}`, set({ sellTo: id }), { pressed: orders.sellTo === id }); b.append(h("small", {}, text)); return b; })),
      !has("haul") && !has("manage") && orders.sellTo !== "hold" ? h("p", { class: "soft tight" }, "Ahora nadie vende la cosecha: eso lo hacen un chofer o un encargado.") : h("span", {}),
      line("Alimento que no debe faltar", has("haul") || has("manage") ? "Costales en la bodega. Con muchos peces piden más." : "Lo compra un chofer o un encargado. Por ahora te toca a ti.", stepper("sacks", orders.feedSacks, `${orders.feedSacks}`, 1, 60, (v) => ({ feedSacks: v }), "costales")),
      line("Dinero que no deben tocar", "Con menos de esto no compran nada.", stepper("reserve", reserve, `$${reserve.toLocaleString("es-MX")}`, 100, 20_000, (v) => ({ reserveCents: v * 100 }), "reserva")),
      line("Cosechar cuando den la talla", has("harvest") ? "" : "Nadie tiene esa tarea ahora.", h("div", { class: "choice" }, this.#button("Sí", "auto-yes", set({ harvest: true }), { pressed: orders.harvest }), this.#button("No", "auto-no", set({ harvest: false }), { pressed: !orders.harvest }))),
      ...(plant ? [line(region === "valley" ? "Filetear la cosecha" : "Ahumar la trucha", has("process") ? "Lo que no va a un pedido pasa por la sala de proceso." : "Nadie tiene esa tarea ahora.", h("div", { class: "choice" }, this.#button("Sí", "process-yes", set({ process: true }), { pressed: orders.process }), this.#button("No", "process-no", set({ process: false }), { pressed: !orders.process })))] : []),
      ...ponds.map((p) => { const plan = orders.restock[p.siteId] ?? "none"; return line(`Resembrar ${theSite(p.name)}`, "", h("div", { class: "choice" }, ...[["none", "No"], ["same", "Lo mismo"], ...speciesIn(region).map((x) => [x.id, species.find((k) => k.id === x.id)?.name ?? x.id])].map(([id = "", name = ""]) => this.#button(name, `plan-${p.siteId}-${id}`, set({ restock: { ...orders.restock, [p.siteId]: id } }), { pressed: plan === id })))); })];
  }

  #log(s: GameSnapshot, region: RegionId = "valley"): HTMLElement[] {
    const lines = [...crewIn(s, region).log].reverse().slice(0, LOG_LINES), today = s.date.day, day = (e: CrewLogEntry): number => Math.floor(e.at / 1440), when = (e: CrewLogEntry): string => `${day(e) === today ? "Hoy" : day(e) === today - 1 ? "Ayer" : `Día ${day(e) + 1}`}, ${Math.floor((e.at % 1440) / 60)}:${String(Math.floor(e.at % 60)).padStart(2, "0")}`;
    if (lines.length === 0) return [];
    return [h("h3", { class: "section" }, "Bitácora"), h("ol", { class: "logbook" }, ...lines.map((e) => h("li", { class: isTrouble(e.kind) ? "bad" : "" }, h("time", {}, when(e)), h("span", {}, `${crewLine(e, this.#site(s))}.`))))];
  }
}
