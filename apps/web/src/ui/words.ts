import { city, legends, market, species, vehicles } from "@aqua/content";
import type { LegendDef, ProductForm, RegionId, TellerId } from "@aqua/content";
import { parseGoods } from "@aqua/sim";
import type { CrewView, FarmView, GameSnapshot, PondView } from "@aqua/sim";

/** Nombres y partes de la partida que dependen de la granja, de la mercancía o del vehículo. */

export const REGION_NAME: Readonly<Record<RegionId, string>> = { valley: "El Valle", highlands: "La Sierra" };
export const farmIn = (s: GameSnapshot, region: RegionId): FarmView => (region === "valley" ? s.farm : s.sierra.farm);
export const crewIn = (s: GameSnapshot, region: RegionId): CrewView => (region === "valley" ? s.crew : s.sierra.crew);
export const coldIn = (s: GameSnapshot, region: RegionId): number => (region === "valley" ? s.commerce.coldKg : s.sierra.coldKg);
export const allPonds = (s: GameSnapshot): readonly PondView[] => [...s.farm.ponds, ...s.sierra.farm.ponds];
export const pondIn = (s: GameSnapshot, siteId: string): PondView | undefined => allPonds(s).find((p) => p.siteId === siteId);
export const allWorkers = (s: GameSnapshot): CrewView["workers"] => [...s.crew.workers, ...s.sierra.crew.workers];
/** Granjas que ya se pueden usar. */
export const openRegions = (s: GameSnapshot): readonly RegionId[] => (s.commerce.company.highlands ? ["valley", "highlands"] : ["valley"]);

const nameOf = (id: string): string => species.find((s) => s.id === id)?.name ?? id;
const FEMALE = new Set(["tilapia", "carp", "trout", "sunfish", "golden"]);
/** "Filete de tilapia", "Trucha ahumada", "Trucha viva". */
export function goodsName(speciesId: string, form?: ProductForm): string {
  const name = nameOf(speciesId), end = FEMALE.has(speciesId) ? "a" : "o";
  return form === "fillet" ? `Filete de ${name.toLowerCase()}` : form === "smoked" ? `${name} ahumad${end}` : form === "live" ? `${name} viv${end}` : name;
}
export const goodsLabel = (key: string): string => { const { speciesId, form } = parseGoods(key); return goodsName(speciesId, form); };
/** Clave del retrato de una mercancía. */
export const goodsPicture = (speciesId: string, form?: ProductForm): string => (form ? `${speciesId}:${form}` : speciesId);

export const legendOf = (id: string): LegendDef | undefined => legends.find((l) => l.id === id);
/** Quién cuenta cada historia: su nombre y dónde encontrarlo. */
export const TELLERS: Readonly<Record<TellerId, { readonly name: string; readonly place: string }>> = {
  meche: { name: "Doña Meche", place: "en el puesto de doña Meche" }, chuy: { name: "Don Chuy", place: "junto a la camioneta de don Chuy" }, perla: { name: "La dueña de La Perla", place: "en la pescadería La Perla" },
  fonda: { name: "La cocinera de la fonda", place: "en la fonda de la sierra" }, anzuelo: { name: "El dueño de El Anzuelo", place: "en la ferretería El Anzuelo" },
};

/** "el estanque chico", "la terraza de abajo". */
export const theSite = (name: string): string => name.startsWith("El ") ? name.toLowerCase() : `${name.startsWith("Terraza") ? "la" : "el"} ${name.toLowerCase()}`;

const isTruck = (id: string): boolean => vehicles.find((v) => v.id === id)?.longHaul === true;
/** "la camioneta", "el camión refrigerado". */
export const theVehicle = (id: string): string => `${isTruck(id) ? "el" : "la"} ${(vehicles.find((v) => v.id === id)?.name ?? id).toLowerCase()}`;
export const capital = (text: string): string => text.replace(/^./, (c) => c.toUpperCase());
export const gender = (id: string, male: string, female: string): string => (isTruck(id) ? male : female);

/** Dónde se le lleva a cada comprador. */
export const buyerPlace = (id: string): string => (id === "granja" || id === "fonda" ? market.buyers.find((b) => b.id === id)?.name ?? id : id === "capital" ? "la capital" : city.name);
