import { items } from "@aqua/content";
import type { GameSnapshot } from "@aqua/sim";
import { money } from "./dom.ts";

export interface Goal { readonly title: string; readonly text: string; readonly progress: number | null }

const price = (id: string): number => (items.find((item) => item.id === id)?.price ?? 0) * 100;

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
  if (s.gear.rodId === "rod_basic") return saving("rod_fiber", "Estrena una caña de fibra", "Llega más lejos y aguanta más.");
  if (s.gear.backpackId === null) return saving("pack_large", "Consigue la mochila con hielera", "El pescado fresco vale más.");
  if (s.gear.rodId === "rod_fiber") return saving("rod_carbon", "Ahorra para la caña de carbono", "La necesitas para los peces grandes.");
  if (s.log["gar"] === undefined) return { title: "Encuentra al pejelagarto", text: "Sale en lo hondo, entre las 17:00 y las 23:00. Prueba con el señuelo.", progress: null };
  if (caught < 6) return { title: "Completa la libreta", text: `Conoces ${caught} de las 6 especies del lago. Cambia de hora, de fondo y de carnada.`, progress: caught / 6 };
  return { title: "El lago ya no tiene secretos", text: "Conoces las seis especies. Ahora, a romper tus récords.", progress: 1 };
}
