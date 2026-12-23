import { city, company, economy, items, market, species, vehicles } from "@aqua/content";
import type { RegionId, TaskId } from "@aqua/content";
import { readyKg } from "@aqua/sim";
import type { GameSnapshot } from "@aqua/sim";
import { money } from "./dom.ts";
import { isEating } from "./farm-panels.ts";
import { crewIn, farmIn, goodsLabel, legendOf, openRegions, TELLERS, theSite } from "./words.ts";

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
    const ready = readyKg(due, [...s.farm.crates, ...s.sierra.farm.crates, ...s.travel.vehicles.flatMap((v) => v.cargo.crates)]), what = `${due.kg} kg de ${goodsLabel(due.speciesId).toLowerCase()}`, where = due.at === "capital" ? "a la capital" : due.at === "fonda" ? "a la fonda de la sierra" : `a ${city.name}`;
    return { title: `Entrega para ${due.client}`, text: `${what}, a más tardar ${due.dueInDays <= 0 ? "hoy" : due.dueInDays === 1 ? "mañana" : "en dos días"}. ${ready >= due.kg ? `Ya los tienes: llévalos ${where}.` : `Te faltan ${Math.ceil(due.kg - ready)} kg que sirvan.`}`, urgent: ready >= due.kg || due.dueInDays <= 0, progress: Math.min(1, ready / due.kg) };
  }
  if (!s.travel.visitedCity || s.farm.ponds.every((p) => p.phase === "wild") || s.ledger.soldKg < 40) return null;
  if (!stall && s.commerce.company.level < 1 && !s.ledger.days.some((d) => d.sales["puesto"])) return { title: "Vende por tu cuenta", text: "En el mercado municipal se renta el Puesto 7. Al menudeo cada kilo deja más.", urgent: false, progress: null };
  const { loan } = s.commerce.company;
  if (loan && s.moneyCents < loan.perDayCents * 2) return { title: "Junta para el abono", text: `Cada amanecer se pagan ${money(loan.perDayCents)} del préstamo. Si no alcanza, hay recargo.`, urgent: true, progress: Math.min(1, s.moneyCents / (loan.perDayCents * 2)) };
  if (contracts.length === 0 && s.commerce.offers > 0 && s.travel.vehicles.some((v) => v.capacityKg > 30) && !s.ledger.days.some((d) => d.sales["pedidos"])) return { title: "Consigue un pedido fijo", text: "Hay propuestas en la libreta, en Pedidos. El precio queda asegurado aunque el mercado baje.", urgent: false, progress: null };
  const cold = market.upgrades.find((u) => u.id === "coldroom");
  if (cold && s.travel.vehicles.some((v) => v.id === "pickup") && !upgrades.some((u) => u.id === cold.id)) return { title: "Construye el cuarto frío", text: `Guarda la cosecha hasta que el precio suba. Se encarga en El Anzuelo. Llevas ${money(s.moneyCents)} de ${money(cold.price * 100)}.`, urgent: false, progress: Math.min(1, s.moneyCents / (cold.price * 100)) };
  return null;
}

/** El paso siguiente de la empresa: primero los papeles, después la sierra, los camiones y el proceso. */
function firmGoal(s: GameSnapshot): FarmGoal | null {
  const { company: firm, upgrades } = s.commerce, { next } = firm, owns = (id: string): boolean => upgrades.some((u) => u.id === id), save = (title: string, cents: number, ready: string, why: string): FarmGoal => ({ title, text: s.moneyCents >= cents ? `Ya te alcanza. ${ready}` : `${why} Llevas ${money(s.moneyCents)} de ${money(cents)}.`, urgent: false, progress: Math.min(1, s.moneyCents / cents) });
  if (!s.travel.visitedCity || s.ledger.soldKg < (company.levels[1]?.needs.soldKg ?? 0) * 0.5) return null;
  if (firm.level < 2 && next) {
    if (next.ready) return save(`Conviértete en ${next.name.toLowerCase()}`, next.priceCents, `Tramítalo en la caja popular de ${city.name}.`, next.text);
    const [lag] = [...next.needs].sort((a, b) => a.have / a.need - b.have / b.need), share = lag ? lag.have / lag.need : 1;
    return { title: `Prepárate para ser ${next.name.toLowerCase()}`, text: lag?.id === "soldKg" ? `Vende ${Math.ceil(lag.need - lag.have)} kg más de pescado.` : lag?.id === "delivered" ? `Cumple ${Math.ceil(lag.need - lag.have)} entregas más. Hay propuestas en la libreta, en Pedidos.` : "Contrata a alguien más: la gente deja sus datos en el tablón.", urgent: false, progress: share };
  }
  if (!firm.highlands) return save("Abre la granja de la sierra", economy.regionLicense * 100, `La concesión de agua se tramita en la caja popular de ${city.name}.`, "La trucha vale más del doble que la tilapia y crece en agua corriente.");
  const canals = s.sierra.farm.ponds.filter((p) => p.phase !== "wild"), cheapest = Math.min(...s.sierra.farm.ponds.map((p) => (p.phase === "wild" ? p.price * 100 : Number.POSITIVE_INFINITY)));
  if (canals.length === 0) return save("Construye tu primer canal", cheapest, "Escoge una terraza junto al arroyo, en la sierra.", "La trucha necesita un canal de concreto con agua del arroyo.");
  if (canals.some((p) => p.phase === "ready" && !p.lot) && canals.every((p) => p.phase !== "ready" || !p.lot)) return { title: "Siembra trucha", text: `La Forrajera El Costal, en ${city.name}, vende las crías. Llévalas pronto: el oxígeno de la bolsa se acaba.`, urgent: false, progress: null };
  if (!s.travel.vehicles.some((v) => v.longHaul)) { const cost = vehiclePrice("truck"); return save("Ahorra para un camión", cost, `Compara los tres en Vehículos Robles, en ${city.name}.`, "Lleva toneladas y es lo único que llega a la capital."); }
  if (!owns("plant") && !owns("smokehouse")) { const smoke = market.upgrades.find((u) => u.id === "smokehouse"); return save("Procesa tu cosecha", (smoke?.price ?? 0) * 100, "El ahumadero y la sala de fileteado se encargan en El Anzuelo.", "Ahumada o en filete se vende aparte y se paga mejor."); }
  if (!firm.seal) return save("Consigue el Sello Agua Limpia", company.seal.price * 100, "Se pide en la caja popular.", `Con el sello pagan ${Math.round(company.seal.bonus * 100)}% más, mientras pases las revisiones.`);
  if (next) { const [lag] = next.needs.filter((n) => n.have < n.need); return next.ready ? save(`Conviértete en ${next.name}`, next.priceCents, "Tramítalo en la caja popular.", next.text) : { title: `Rumbo a ${next.name}`, text: `${next.text} Lo que falta está en la libreta, en Empresa.`, urgent: false, progress: lag ? lag.have / lag.need : 1 }; }
  return null;
}

/** Alguien del equipo ya se encarga: no hace falta pedírselo al jugador. */
const covers = (s: GameSnapshot, task: TaskId, region: RegionId = "valley"): boolean => crewIn(s, region).workers.some((w) => !w.resting && w.tasks.includes(task));
const teamSells = (s: GameSnapshot): boolean => s.crew.orders.sellTo !== "hold" && (covers(s, "manage") || (covers(s, "haul") && s.travel.vehicles.some((v) => v.tankL > 0)));

/** Con varios estanques ya no alcanzan las manos: contratar y, el primer día, orientar. */
function crewGoal(s: GameSnapshot): FarmGoal | null {
  const { workers } = s.crew, ponds = s.farm.ponds.filter((p) => p.phase === "ready").length, fresh = workers.find((w) => w.daysWorked === 0 && w.present && !w.guided && w.role !== "manager" && w.job?.task !== "haul");
  if (fresh) return { title: `Orienta a ${fresh.name.split(" ")[0] ?? ""}`, text: "Acércate y presiona E. Con instrucciones falla mucho menos y aprende más rápido.", urgent: false, progress: null };
  if (workers.length === 0 && s.sierra.crew.workers.length === 0 && ponds >= 2 && s.moneyCents > 60_000) return { title: "Contrata ayuda", text: "En el tablón de avisos, junto al puesto de doña Meche, hay gente que busca trabajo.", urgent: false, progress: null };
  return null;
}

/** El primer lote se guía paso a paso; después solo se avisa de lo que no puede esperar. */
function farmGoal(s: GameSnapshot): FarmGoal | null {
  const { hands, ponds, crates } = s.farm, step = (title: string, text: string, urgent = true, progress: number | null = null): FarmGoal => ({ title, text, urgent, progress });
  if (hands?.kind === "feed") return step("Lleva el costal a la bodega", "Es el cobertizo que está al este de la casa.");
  if (hands?.kind === "fry") {
    const { speciesId } = hands, cold = species.find((x) => x.id === speciesId)?.region === "highlands", places = cold ? s.sierra.farm.ponds : ponds, ready = places.find((p) => p.phase === "ready" && !p.lot), building = places.find((p) => p.phase === "building");
    return ready ? step("Suelta los alevines", `Llévalos al ${ready.name.toLowerCase()}${cold ? ", en la sierra" : ""}. Quedan ${Math.floor(hands.hoursLeft)} horas de oxígeno en la bolsa.`) : step("Los alevines necesitan agua", building ? `${cold ? "El canal" : "El estanque"} estará listo en ${Math.ceil(building.hoursLeft)} horas.` : `No tienes un ${cold ? "canal" : "estanque"} libre donde soltarlos.`);
  }
  // Con cuarto frío no corre prisa: el jugador decide cuándo vender
  if (crates.length > 0 && s.commerce.coldKg === 0 && !teamSells(s)) { const [from, to] = market.buyers.find((b) => b.id === "granja")?.hours ?? [8, 18]; return step("Vende la cosecha", `Don Chuy compra junto a su camioneta, en el camino, de ${from}:00 a ${to}:00.${s.travel.visitedCity ? ` En ${city.name} pagan más: compara en la libreta, en Mercado.` : ""}`); }
  const active = ponds.filter((p) => p.phase === "ready"), lots = active.filter((p) => p.lot), building = ponds.find((p) => p.phase === "building");
  if (active.length === 0 && !building) {
    const old = ponds.find((p) => p.siteId === "site_old"), cost = old?.phase === "wild" ? old.price * 100 : 0;
    return step("Restaura el estanque viejo", s.moneyCents >= cost ? "Ya te alcanza. Está al este de la casa, pasando la bodega." : `Criar deja más que pescar. Llevas ${money(s.moneyCents)} de ${money(cost)}.`, false, Math.min(1, s.moneyCents / cost));
  }
  if (lots.length === 0 && s.sierra.farm.ponds.every((p) => p.phase === "wild") && !(covers(s, "stock") && active.some((p) => (s.crew.orders.restock[p.siteId] ?? "none") !== "none"))) return building && active.length === 0 ? step("Prepárate para la siembra", `El estanque queda en ${Math.ceil(building.hoursLeft)} horas. Consigue alimento con doña Meche.`, false) : step("Siembra tu estanque", "Doña Meche vende alevines en la pestaña Granja de su puesto.", false);
  for (const region of openRegions(s)) {
    const farm = farmIn(s, region), stocked = farm.ponds.filter((p) => p.phase === "ready").filter((p) => p.lot), where = region === "highlands" ? " de la sierra" : "", { orders } = crewIn(s, region), at = (name: string): string => `${theSite(name).replace(/^el /, "")}${where && !name.toLowerCase().includes("sierra") ? where : ""}`;
    const sick = stocked.find((p) => p.lot && p.lot.sick > 0 && !p.lot.treated), hungry = stocked.find((p) => p.lot !== null && p.lot.hunger > 0.8 && !isEating(p.lot, p.feedKg) && !((p.feeder?.kg ?? 0) > 0 && (p.feeder?.hours.length ?? 0) > 0)), ripe = stocked.find((p) => p.lot?.stage === "market"), foul = stocked.find((p) => p.water.pollution > 0.5);
    const choking = stocked.find((p) => p.lot && p.water.o2 < (species.find((x) => x.id === p.lot?.speciesId)?.farm?.o2.critical ?? 0));
    if (choking) return step("Se asfixian los peces", region === "highlands" ? `Abre la compuerta del ${at(choking.name)}: cada hora mueren más.` : `Recambia agua en el ${at(choking.name)} o prende un aireador.`);
    if (sick && !covers(s, "health", region)) return step("Hay peces enfermos", `Revisa el ${at(sick.name)} antes de que se contagien.`);
    if (ripe && !(covers(s, "harvest", region) && orders.harvest)) return step("Lote listo para cosechar", `Los peces del ${at(ripe.name)} ya dan la talla.`);
    if (hungry && !(covers(s, "feed", region) && farm.storeKg > 0)) return step("Da de comer", farm.storeKg > 0 ? `Los peces del ${at(hungry.name)} tienen hambre. Acércate y presiona F.` : region === "highlands" ? "No queda alimento en la sierra. Lleva costales en un vehículo." : "No queda alimento. Lo venden en el puesto, también fiado.");
    if (foul && !covers(s, "water", region)) return step("El agua se ensució", region === "highlands" ? `Abre más la compuerta del ${at(foul.name)}, o cosecha una parte.` : `Recambia agua en el ${at(foul.name)}.`);
  }
  return null;
}

/** El siguiente paso se deduce de la partida: no hay misiones que guardar ni que se desincronicen. */
export function currentGoal(s: GameSnapshot): Goal {
  const caught = species.filter((x) => x.region === "valley" && s.log[x.id]).length, saving = (id: string, title: string, why: string): Goal => {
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
  const owed = s.legends.find((l) => l.owed), prize = legendOf(owed?.id ?? "");
  if (prize) return { title: `Cuenta que viste a ${prize.name}`, text: `Hay un premio de ${money(prize.prize * 100)} esperándote ${TELLERS[prize.teller].place}.`, progress: null };
  if (s.gear.bestRodId === "rod_basic" && s.farm.ponds.every((p) => p.phase === "wild")) return saving("rod_fiber", "Estrena una caña de fibra", "Llega más lejos y aguanta más.");
  if (farm) return farm;
  if (crew) return crew;
  if (travel && !s.travel.visitedCity) return travel;
  if (s.gear.backpackId === null && s.ledger.soldKg < 200) return saving("pack_large", "Consigue la mochila con hielera", "El pescado fresco vale más.");
  const firm = firmGoal(s);
  // Antes de pensar en la empresa hacen falta la camioneta y el cuarto frío, o que ya no falten
  if (firm && s.commerce.company.next?.ready && s.commerce.company.level < 2) return firm;
  if (trade) return trade;
  if (firm && (s.commerce.company.level >= 1 || !travel || s.commerce.company.next?.ready)) return firm;
  if (travel) return travel;
  if (firm) return firm;
  if (s.gear.bestRodId === "rod_fiber") return saving("rod_carbon", "Ahorra para la caña de carbono", "La necesitas para los peces grandes.");
  if (s.log["gar"] === undefined) return { title: "Encuentra al pejelagarto", text: "Sale en lo hondo, entre las 17:00 y las 23:00. Prueba con el señuelo.", progress: null };
  if (caught < 6) return { title: "Completa la libreta", text: `Conoces ${caught} de las 6 especies del lago. Cambia de hora, de fondo y de carnada.`, progress: caught / 6 };
  const chased = s.legends.find((l) => l.heard && l.count === 0), legend = legendOf(chased?.id ?? ""), rumor = legendOf(s.legends.find((l) => l.count === 0 && (legendOf(l.id)?.region === "valley" || s.commerce.company.highlands))?.id ?? "");
  if (legend) return { title: `Busca a ${legend.name}`, text: legend.clue, progress: null };
  if (rumor) return { title: "Hay un rumor en el agua", text: `Pesca un poco más y pregunta ${TELLERS[rumor.teller].place}.`, progress: null };
  return { title: "El lago ya no tiene secretos", text: "Conoces las seis especies y sus leyendas. Ahora, a romper tus récords.", progress: 1 };
}
