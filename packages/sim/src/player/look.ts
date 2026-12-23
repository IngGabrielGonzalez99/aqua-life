import { wardrobe } from "@aqua/content";
import type { ChoiceDef, GarmentDef, GarmentField, Look, LookField, TraitField } from "@aqua/content";
import type { Rng } from "../core/rng.ts";

const TRAITS = Object.keys(wardrobe.choices) as TraitField[], GARMENTS = Object.keys(wardrobe.garments) as GarmentField[];
export const LOOK_FIELDS: readonly LookField[] = [...TRAITS, ...GARMENTS.flatMap((g): LookField[] => [g, `${g}Color`])];

/** El personaje con el que empezó el juego: lo llevan las partidas anteriores al creador. */
export const newLook = (): Look => { const first = wardrobe.presets[0]; if (!first) throw new Error("Falta el personaje inicial"); return { ...first.look }; };

const garmentOf = (field: GarmentField, look: Look): GarmentDef | undefined => wardrobe.garments[field].find((g) => g.id === look[field]);
const isGarment = (field: LookField): field is GarmentField => (GARMENTS as readonly string[]).includes(field);

/** Lo que se puede elegir en un campo, con lo que ya trae puesto. Los colores dependen de la prenda. */
export function lookChoices(field: LookField, look: Look): readonly ChoiceDef[] {
  if (isGarment(field)) return wardrobe.garments[field];
  if (field in wardrobe.choices) return wardrobe.choices[field as TraitField];
  const colors = garmentOf(field.replace("Color", "") as GarmentField, look)?.colors ?? [];
  return colors.flatMap((id) => wardrobe.cloths.find((c) => c.id === id) ?? []);
}

/** Hay prendas que ya incluyen otra: el vadeador trae sus botas. */
export const isReplaced = (field: GarmentField, look: Look): boolean => GARMENTS.some((g) => garmentOf(g, look)?.replaces?.includes(field) === true);

/** Cambia un campo. Si la prenda nueva no existe en ese color, toma el primero que tenga. */
export function changeLook(look: Look, field: LookField, id: string): Look { return fixLook({ ...look, [field]: id }); }

/** Lo que no se reconozca vuelve al valor inicial: un aspecto dañado nunca impide abrir la partida. */
export function fixLook(value: unknown): Look {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Partial<Record<LookField, unknown>>, look: Record<LookField, string> = newLook();
  for (const field of LOOK_FIELDS) {
    const list = lookChoices(field, look), wanted = raw[field];
    if (list.length === 0) { if (wardrobe.cloths.some((c) => c.id === wanted)) look[field] = wanted as string; }
    else look[field] = (list.find((c) => c.id === wanted) ?? list.find((c) => c.id === look[field]) ?? list[0])?.id ?? look[field];
  }
  return look;
}
export const isLook = (value: Look): boolean => { const fixed = fixLook(value); return LOOK_FIELDS.every((f) => fixed[f] === value[f]); };

/** Un vecino al azar. No todo pesa igual: la mayoría no lleva lentes, y la ropa de una misma persona no se repite de color. */
export function randomLook(rng: Rng): Look {
  const one = (list: readonly ChoiceDef[]): string | undefined => list[Math.floor(rng.next() * list.length)]?.id, any = (field: LookField, look: Look): string => one(lookChoices(field, look)) ?? look[field];
  let look = newLook();
  for (const field of TRAITS) look = changeLook(look, field, any(field, look));
  if (look.figure === "curved" || rng.chance(0.4)) look = changeLook(look, "beard", "none");
  if (rng.chance(0.75)) look = changeLook(look, "glasses", "none");
  if (rng.chance(0.75)) look = changeLook(look, "freckles", "no");
  // El tinte de fantasía es raro
  if (look.hairColor === "teal" && rng.chance(0.7)) look = changeLook(look, "hairColor", "black");
  const used = new Set<string>();
  for (const field of GARMENTS) {
    look = changeLook(look, field, any(field, look));
    if ((field === "hat" && rng.chance(0.4)) || (field === "layer" && (look.top === "raincoat" || rng.chance(0.4)))) look = changeLook(look, field, "none");
    const color = `${field}Color` as const, fresh = lookChoices(color, look).filter((c) => !used.has(c.id));
    if (fresh.length > 0) look = changeLook(look, color, one(fresh) ?? look[color]);
    if (look[field] !== "none") used.add(look[color]);
  }
  return look;
}
