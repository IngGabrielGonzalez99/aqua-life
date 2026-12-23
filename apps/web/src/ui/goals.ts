import { city, items, market, species, vehicles } from "@aqua/content";
import type { TaskId } from "@aqua/content";
import { readyKg } from "@aqua/sim";
import type { GameSnapshot } from "@aqua/sim";
import { money } from "./dom.ts";
import { isEating } from "./farm-panels.ts";

export interface Goal { readonly title: string; readonly text: string; readonly progress: number | null }

const price = (id: string): number => (items.find((item) => item.id === id)?.price ?? 0) * 100;

interface FarmGoal extends Goal { readonly urgent: boolean }

const vehiclePrice = (id: string): number => (vehicles.find((v) => v.id === id)?.price ?? 0) * 100;

/** Lo que pide el vehículo, y después el siguiente que conviene comprar. */
function travelGoal(s: GameSnapshot): FarmGoal | null {
  const { travel } = s, riding = travel.vehicles.find((v) => v.id === travel.driving), has = (id: string): boolean => travel.vehicles.some((v) => v.id === id);
  if (riding && riding.tankL > 0 && riding.fuelL < 0.7) return { title: "Carga combustible", text: riding.fuelL <= 0 ? "Se acabó. Bájate y pide la grúa desde la libreta, en Vehículos." : `Queda ${riding.fuelL.toFixed(1)} L. La gasolinera está a la entrada de ${city.name}.`, urgent: true, progress: null };
  if (riding && riding.cargo.sacks > 0) return { title: "Lleva la carga a la bodega", text: "Estaciónate junto al cobertizo y presiona C para descargar.", urgent: true, progress: null };
  if (!travel.visitedCity) return { title: `Conoce ${city.name}`, text: `Toma la bicicleta del patio, o el autobús, y sigue el camino hacia el este. Allá el alimento cuesta menos y pagan más.`, urgent: false, progress: null };
  const next = has("motorcycle") || has("pickup") ? (has("pickup") ? null : "pickup") : "motorcycle";
  if (!next) return null;
  const cost = vehiclePrice(next), enough = s.moneyCents >= cost;
  return { title: next === "pickup" ? "Ahorra para la camioneta" : "Ahorra para la motocicleta", text: enough ? "Ya te alcanza. La venden en Vehículos Robles, a la entrada de la ciudad." : `${next === "pickup" ? "Carga cosechas enteras y alimento de mayoreo." : "Lleva tres costales y llega en la mitad del tiempo."} Llevas ${money(s.moneyCents)} de ${money(cost)}.`, urgent: false, progress: Math.min(1, s.moneyCents / cost) };
}

/** Lo que pide el comercio: entregas por vencer y, con tiempo, el siguiente paso del negocio. */
function tradeGoal(s: GameSnapshot): FarmGoal | null {
  const { contracts, stall, upgrades } = s.commerce, due = [...contracts].sort((a, b) => a.dueInDays - b.dueInDays)[0];
  if (due && due.dueInDays <= 2) {
    const ready = readyKg(due, [...s.farm.crates, ...s.travel.vehicles.flatMap((v) => v.cargo.crates)]), what = `${due.kg} kg de ${(species.find((x) => x.id === due.speciesId)?.name ?? "").toLowerCase()}`;
    return { title: `Entrega para ${due.client}`, text: `${what}, a más tardar ${due.dueInDays <= 0 ? "hoy" : due.dueInDays === 1 ? "mañana" : "en dos días"}. ${ready >= due.kg ? `Ya los tienes: llévalos a ${city.name}.` : `Te faltan ${Math.ceil(due.kg - ready)} kg que sirvan.`}`, urgent: ready >= due.kg || due.dueInDays <= 0, progress: Math.min(1, ready / due.kg) };
  }
  if (!s.travel.visitedCity || s.farm.ponds.every((p) => p.phase === "wild") || s.ledger.soldKg < 40) return null;
  if (!stall && !s.ledger.days.some((d) => d.sales["puesto"])) return { title: "Vende por tu cuenta", text: "En el mercado municipal se renta el Puesto 7. Al menudeo cada kilo deja más.", urgent: false, progress: null };
  if (contracts.length === 0 && s.commerce.offers > 0 && s.travel.vehicles.some((v) => v.capacityKg > 30) && !s.ledger.days.some((d) => d.sales["pedidos"])) return { title: "Consigue un pedido fijo", text: "Hay propuestas en la libreta, en Pedidos. El precio queda asegurado aunque el mercado baje.", urgent: false, progress: null };
  const cold = market.upgrades.find((u) => u.id === "coldroom");
  if (cold && s.travel.vehicles.some((v) => v.id === "pickup") && !upgrades.some((u) => u.id === cold.id)) return { title: "Construye el cuarto frío", text: `Guarda la cosecha hasta que el precio suba. Se encarga en El Anzuelo. Llevas ${money(s.moneyCents)} de ${money(cold.price * 100)}.`, urgent: false, progress: Math.min(1, s.moneyCents / (cold.price * 100)) };
  return null;
}

/** Alguien del equipo ya se encarga: no hace falta pedírselo al jugador. */
const covers = (s: GameSnapshot, task: TaskId): boolean => s.crew.workers.some((w) => !w.resting && w.tasks.includes(task));
const teamSells = (s: GameSnapshot): boolean => s.crew.orders.sellTo !== "hold" && (covers(s, "manage") || (covers(s, "haul") && s.travel.vehicles.some((v) => v.tankL > 0)));

/** Con varios estanques ya no alcanzan las manos: contratar y, el primer día, orientar. */
function crewGoal(s: GameSnapshot): FarmGoal | null {
  const { workers } = s.crew, ponds = s.farm.ponds.filter((p) => p.phase === "ready").length, fresh = workers.find((w) => w.daysWorked === 0 && w.present && !w.guided && w.role !== "manager" && w.job?.task !== "haul");
  if (fresh) return { title: `Orienta a ${fresh.name.split(" ")[0] ?? ""}`, text: "Acércate y presiona E. Con instrucciones falla mucho menos y aprende más rápido.", urgent: false, progress: null };
  if (workers.length === 0 && ponds >= 2 && s.moneyCents > 60_000) return { title: "Contrata ayuda", text: "En el tablón de avisos, junto al puesto de doña Meche, hay gente que busca trabajo.", urgent: false, progress: null };
  return null;
}

/** El primer lote se guía paso a paso; después solo se avisa de lo que no puede esperar. */
function farmGoal(s: GameSnapshot): FarmGoal | null {
  const { hands, ponds, storeKg, crates } = s.farm, step = (title: string, text: string, urgent = true, progress: number | null = null): FarmGoal => ({ title, text, urgent, progress });
  if (hands?.kind === "feed") return step("Lleva el costal a la bodega", "Es el cobertizo que está al este de la casa.");
  if (hands?.kind === "fry") {
    const ready = ponds.find((p) => p.phase === "ready" && !p.lot), building = ponds.find((p) => p.phase === "building");
    return ready ? step("Suelta los alevines", `Llévalos al ${ready.name.toLowerCase()}. Quedan ${Math.floor(hands.hoursLeft)} horas de oxígeno en la bolsa.`) : step("Los alevines necesitan agua", building ? `El estanque estará listo en ${Math.ceil(building.hoursLeft)} horas.` : "No tienes un estanque libre donde soltarlos.");
  }
  // Con cuarto frío no corre prisa: el jugador decide cuándo vender
  if (crates.length > 0 && s.commerce.coldKg === 0 && !teamSells(s)) { const [from, to] = market.buyers.find((b) => b.id === "granja")?.hours ?? [8, 18]; return step("Vende la cosecha", `Don Chuy compra junto a su camioneta, en el camino, de ${from}:00 a ${to}:00.${s.travel.visitedCity ? ` En ${city.name} pagan más: compara en la libreta, en Mercado.` : ""}`); }
  const active = ponds.filter((p) => p.phase === "ready"), lots = active.filter((p) => p.lot), building = ponds.find((p) => p.phase === "building");
  if (active.length === 0 && !building) {
    const old = ponds.find((p) => p.siteId === "site_old"), cost = old?.phase === "wild" ? old.price * 100 : 0;
    return step("Restaura el estanque viejo", s.moneyCents >= cost ? "Ya te alcanza. Está al este de la casa, pasando la bodega." : `Criar deja más que pescar. Llevas ${money(s.moneyCents)} de ${money(cost)}.`, false, Math.min(1, s.moneyCents / cost));
  }
  if (lots.length === 0 && !(covers(s, "stock") && active.some((p) => (s.crew.orders.restock[p.siteId] ?? "none") !== "none"))) return building && active.length === 0 ? step("Prepárate para la siembra", `El estanque queda en ${Math.ceil(building.hoursLeft)} horas. Consigue alimento con doña Meche.`, false) : step("Siembra tu estanque", "Doña Meche vende alevines en la pestaña Granja de su puesto.", false);
  const sick = lots.find((p) => p.lot && p.lot.sick > 0 && !p.lot.treated), hungry = lots.find((p) => p.lot !== null && p.lot.hunger > 0.8 && !isEating(p.lot, p.feedKg) && !((p.feeder?.kg ?? 0) > 0 && (p.feeder?.hours.length ?? 0) > 0)), ripe = lots.find((p) => p.lot?.stage === "market"), foul = lots.find((p) => p.water.pollution > 0.5);
  if (sick && !covers(s, "health")) return step("Hay peces enfermos", `Revisa el ${sick.name.toLowerCase()} antes de que se contagien.`);
  if (ripe && !(covers(s, "harvest") && s.crew.orders.harvest)) return step("Lote listo para cosechar", `Los peces del ${ripe.name.toLowerCase()} ya dan la talla.`);
  if (hungry && !(covers(s, "feed") && storeKg > 0)) return step("Da de comer", storeKg > 0 ? `Los peces del ${hungry.name.toLowerCase()} tienen hambre. Acércate y presiona F.` : "No queda alimento. Lo venden en el puesto, también fiado.");
  if (foul && !covers(s, "water")) return step("El agua se ensució", `Recambia agua en el ${foul.name.toLowerCase()}.`);
  return null;
}

/** El siguiente paso se deduce de la partida: no hay misiones que guardar ni que se desincronicen. */
export function currentGoal(s: GameSnapshot): Goal {
  const caught = Object.keys(s.log).length, saving = (id: string, title: string, why: string): Goal => {
    const cost = price(id), enough = s.moneyCents >= cost;
    return { title, text: enough ? "Ya te alcanza. Doña Meche la tiene en su puesto." : `${why} Llevas ${money(s.moneyCents)} de ${money(cost)}.`, progress: Math.min(1, s.moneyCents / cost) };
  };
  if (caught === 0) return { title: "Saca tu primer pez", text: "Camina hasta el final del muelle y lanza la línea al lago.", progress: null };
  if (s.ledger.soldKg === 0) return s.inventory.catch.length === 0
    ? { title: "Junta algo para vender", text: "Guarda lo que pesques en la mochila.", progress: null }
    : { title: "Vende tu pesca", text: "Doña Meche compra en el puesto del camino, de 6:00 a 20:00.", progress: null };
  const farm = farmGoal(s), crew = crewGoal(s), travel = travelGoal(s), trade = tradeGoal(s);
  if (travel?.urgent) return travel;
  if (trade?.urgent) return trade;
  if (farm?.urgent) return farm;
  if (s.gear.rodId === "rod_basic" && s.farm.ponds.every((p) => p.phase === "wild")) return saving("rod_fiber", "Estrena una caña de fibra", "Llega más lejos y aguanta más.");
  if (farm) return farm;
  if (crew) return crew;
  if (travel && !s.travel.visitedCity) return travel;
  if (s.gear.backpackId === null) return saving("pack_large", "Consigue la mochila con hielera", "El pescado fresco vale más.");
  if (trade) return trade;
  if (travel) return travel;
  if (s.gear.rodId === "rod_fiber") return saving("rod_carbon", "Ahorra para la caña de carbono", "La necesitas para los peces grandes.");
  if (s.log["gar"] === undefined) return { title: "Encuentra al pejelagarto", text: "Sale en lo hondo, entre las 17:00 y las 23:00. Prueba con el señuelo.", progress: null };
  if (caught < 6) return { title: "Completa la libreta", text: `Conoces ${caught} de las 6 especies del lago. Cambia de hora, de fondo y de carnada.`, progress: caught / 6 };
  return { title: "El lago ya no tiene secretos", text: "Conoces las seis especies. Ahora, a romper tus récords.", progress: 1 };
}
