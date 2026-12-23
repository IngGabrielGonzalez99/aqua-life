import { crew as rules } from "@aqua/content";
import type { TaskId } from "@aqua/content";
import type { CandidateView, CrewLogEntry, CrewLogKind, WorkerView } from "@aqua/sim";
import { money } from "./dom.ts";
import { plural } from "./farm-panels.ts";

const kilos = (kg: number): string => `${kg < 10 ? kg.toFixed(1) : Math.round(kg)} kg`;
const FEMININE: Readonly<Record<string, string>> = { Técnico: "Técnica", Encargado: "Encargada", Rápido: "Rápida", Meticuloso: "Meticulosa", Trasnochador: "Trasnochadora" };
/** El nombre del puesto y de la manera de ser concuerda con la persona. */
const suited = (word: string, who: CandidateView): string => (who.bun ? FEMININE[word] ?? word : word);
export const roleName = (who: CandidateView): string => suited(rules.roles.find((r) => r.id === who.role)?.name ?? who.role, who);
export const traitName = (who: CandidateView): string => suited(rules.traits.find((t) => t.id === who.trait)?.name ?? who.trait, who);
export const taskName = (id: TaskId): string => rules.tasks.find((t) => t.id === id)?.name ?? id;
/** Nombre de pila: así se habla de ellos en la granja. */
export const firstName = (name: string): string => name.split(" ")[0] ?? name;

/** Lo que conviene avisar en el momento; lo demás queda en la bitácora. */
const LOUD: ReadonlySet<CrewLogKind> = new Set<CrewLogKind>(["harvested", "city_sale", "capital_sale", "sold", "delivered", "unpaid", "raise", "no_feed", "no_money", "no_truck", "slip_forgot", "slip_overfed", "slip_water", "slip_health", "slip_harvest", "slip_stock", "slip_pack", "slip_order", "slip_haul"]);
export const isLoud = (kind: CrewLogKind): boolean => LOUD.has(kind);
export const isSlip = (kind: CrewLogKind): boolean => kind.startsWith("slip_");
export const isTrouble = (kind: CrewLogKind): boolean => isSlip(kind) || kind === "unpaid" || kind === "quit" || kind.startsWith("no_");

/** Una línea de la bitácora en palabras. `site` traduce la clave del estanque. */
export function crewLine(e: CrewLogEntry, site: (id: string) => string): string {
  const who = e.name === null ? "Tu equipo" : firstName(e.name), pond = e.siteId === null ? "estanque" : site(e.siteId).toLowerCase(), kg = kilos(e.kg), cash = money(e.cents), fish = e.speciesId ? plural(e.speciesId, Math.max(2, e.kg)) : "peces";
  switch (e.kind) {
    case "late": return `${who} va a llegar tarde`;
    case "left": return `${who} salió a San Jacinto`;
    case "back": return `${who} volvió de San Jacinto`;
    case "exchanged": return `${who} cambió el agua del ${pond} por ${cash}`;
    case "treated": return `${who} trató a los enfermos del ${pond} por ${cash}`;
    case "harvested": return `${who} cosechó ${kg} de ${fish} en el ${pond}`;
    case "stocked": return `${who} sembró ${Math.round(e.kg)} ${fish} en el ${pond}${e.cents > 0 ? ` por ${cash}` : ""}`;
    case "packed": return `${who} clasificó y empacó ${kg}`;
    case "processed": return `${who} metió ${kg} de ${fish} a la sala de proceso`;
    case "capital_sale": return `${who} vendió ${kg} en la capital por ${cash}`;
    case "ordered": return `${who} pidió ${kg} de alimento por ${cash}`;
    case "sold": return `${who} le vendió ${kg} a don Chuy por ${cash}`;
    case "city_sale": return `${who} vendió ${kg} en la ciudad por ${cash}`;
    case "delivered": return `${who} entregó un pedido de ${kg} por ${cash}`;
    case "bought_feed": return `${who} compró ${kg} de alimento en la ciudad por ${cash}`;
    case "serviced": return `${who} llevó el vehículo al taller por ${cash}`;
    case "quit": return `${who} renunció`;
    case "unpaid": return `No alcanzó para pagarle a ${who}. Le debes el día`;
    case "raise": return `${who} pide un aumento: ya sabe más de lo que gana`;
    case "no_feed": return `${who} no tiene alimento que servir. La bodega está vacía`;
    case "no_money": return `${who} no pudo comprar: tu reserva no lo permite`;
    case "no_truck": return `${who} no tiene en qué llevar la cosecha`;
    case "slip_forgot": return `${who} olvidó dar de comer en el ${pond}`;
    case "slip_overfed": return `${who} sirvió de más en el ${pond}: el agua se va a ensuciar`;
    case "slip_water": return `${who} midió mal el agua del ${pond} y no la cambió`;
    case "slip_health": return `${who} no notó a los enfermos del ${pond}`;
    case "slip_harvest": return `A ${who} se le escaparon ${kg} al cosechar el ${pond}`;
    case "slip_stock": return `${who} sembró de más en el ${pond}: van a estar apretados`;
    case "slip_pack": return `${who} puso poco hielo y la cosecha perdió frescura`;
    case "slip_order": return `${who} pidió más alimento del necesario`;
    case "slip_haul": return `${who} hizo malos tratos en la ciudad`;
  }
}

const DOING: Readonly<Record<TaskId, (pond: string) => string>> = {
  feed: (p) => `Da de comer en el ${p}`, harvest: (p) => `Cosecha el ${p}`, stock: (p) => `Siembra el ${p}`, clean: (p) => `Limpia el ${p}`, water: (p) => `Mide el agua del ${p}`, health: (p) => `Revisa a los peces del ${p}`,
  pack: () => "Clasifica y empaca la cosecha", process: () => "Prepara una tanda en la sala de proceso", haul: () => "Anda en San Jacinto", manage: () => "Hace cuentas y pedidos",
};
const time = (minutes: number): string => (minutes < 60 ? `${Math.max(1, Math.round(minutes))} min` : `${Math.floor(minutes / 60)} h${Math.round(minutes % 60) > 0 ? ` ${Math.round(minutes % 60)} min` : ""}`);
/** Qué hace en este momento, para leerlo de un vistazo. */
export function activity(w: WorkerView, site: (id: string) => string, mate: (id: string) => string | undefined): string {
  const { job } = w, [from] = rules.shifts[w.shift].hours;
  if (job?.task === "haul" && job.capital && job.leg === "city") return `Anda en la capital. Vuelve a San Jacinto en ${time(job.minutesLeft)}`;
  if (job?.task === "haul") return job.leg === "out" ? `Va camino a San Jacinto. Llega en ${time(job.minutesLeft)}` : job.leg === "city" ? "Vende y compra en San Jacinto" : `Ya viene de regreso. Llega en ${time(job.minutesLeft)}`;
  if (w.resting) return "Descansa hasta que le avises";
  if (w.late) return "Se le hizo tarde";
  if (!w.present) return `En su casa. Entra a las ${from}:00`;
  if (!job) return "Con todo al día";
  const other = job.withId === null ? undefined : mate(job.withId);
  return other ? `Orienta a ${firstName(other)}` : DOING[job.task](job.siteId === null ? "" : site(job.siteId).toLowerCase());
}
