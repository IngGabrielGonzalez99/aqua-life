import { Color } from "three";
import { wardrobe } from "@aqua/content";
import type { GarmentField, Look } from "@aqua/content";
import { PAL } from "../render/palette.ts";
import type { Outfit } from "./body.ts";
import type { BottomStyle, LayerStyle, ShoeStyle, TopStyle } from "./clothes.ts";
import type { BeardStyle } from "./face.ts";
import type { FaceShape } from "./frame.ts";
import type { HairStyle } from "./hair.ts";
import type { HatStyle } from "./headwear.ts";

/** Los mismos rasgos base, empujados hacia un lado u otro. Los nombres son los del guardarropa. */
const FACES: Readonly<Record<string, FaceShape>> = {
  oval: { jaw: 0, cheek: 0, chin: 0, nose: 0, brow: 0, lips: 0 },
  square: { jaw: 1.1, cheek: 0.1, chin: 0.5, nose: 0.35, brow: 0.7, lips: -0.2 },
  round: { jaw: 0.75, cheek: 1.5, chin: -0.5, nose: 0.15, brow: -0.6, lips: 0.45 },
  fine: { jaw: -0.95, cheek: -0.2, chin: 0.1, nose: -0.55, brow: -0.5, lips: 0.1 },
  strong: { jaw: 0.3, cheek: 0.8, chin: 0.9, nose: 0.9, brow: 1, lips: 0.2 },
};
const BUILDS: Readonly<Record<string, number>> = { slim: 0.91, medium: 1, broad: 1.13 };
const GLASSES: Readonly<Record<string, Color>> = { black: new Color("#1d1d1f"), gold: new Color("#b98f45"), tortoise: new Color("#6b4022") };

const hexOf = (list: readonly { readonly id: string; readonly hex?: string }[], id: string): Color => new Color(list.find((o) => o.id === id)?.hex ?? "#808080");

/** Del aspecto guardado, que son puros nombres, a lo que se dibuja. */
export function outfitOf(look: Look): Outfit {
  const cloth = (field: GarmentField): Color => hexOf(wardrobe.cloths, look[`${field}Color`]), { choices } = wardrobe;
  return {
    shape: { build: BUILDS[look.build] ?? 1, curve: look.figure === "curved" ? 1 : 0, face: FACES[look.face] ?? (FACES["oval"] as FaceShape) },
    skin: hexOf(choices.skin, look.skin), eyes: hexOf(choices.eyes, look.eyes), hair: { style: look.hair as HairStyle, color: hexOf(choices.hairColor, look.hairColor) },
    beard: look.beard as BeardStyle, freckles: look.freckles === "yes", glasses: GLASSES[look.glasses] ?? null, hat: look.hat === "none" ? null : { style: look.hat as HatStyle, color: cloth("hat") },
    top: { style: look.top as TopStyle, color: cloth("top") }, bottom: { style: look.bottom as BottomStyle, color: cloth("bottom") }, shoes: { style: look.shoes as ShoeStyle, color: cloth("shoes") }, layer: { style: look.layer as LayerStyle, color: cloth("layer") }, apron: null,
  };
}

/** Lo que se decide de un vecino; rostro, peinado y telas salen de ahí mismo, siempre iguales para la misma persona. */
export interface Neighbor { readonly shirt: Color; readonly trousers: Color; readonly boots: Color; readonly skin: Color; readonly hair: Color; readonly hat: Color | null; readonly apron: Color | null; readonly bun: boolean; readonly build: number }
const LONG: readonly HairStyle[] = ["bun", "ponytail", "bob", "braid", "long", "curly", "bun"], CROP: readonly HairStyle[] = ["short", "parted", "quiff", "buzz", "curly", "short"], BEARDS: readonly BeardStyle[] = ["none", "mustache", "none", "short", "stubble", "none", "goatee", "full"], TOPS: readonly TopStyle[] = ["shirt", "plaid", "tee", "shirt", "striped", "plaid"];

export function neighbor(n: Neighbor, salt = 0): Outfit {
  let seed = (n.shirt.getHex() * 31 + n.trousers.getHex() * 7 + n.skin.getHex() + salt * 977) >>> 0;
  const pick = <T>(list: readonly T[]): T => { seed = (Math.imul(seed ^ (seed >>> 13), 0x5bd1e995) + 0x3c6ef372) >>> 0; return list[seed % list.length] as T; };
  const hat: HatStyle = n.hat === PAL.straw ? "straw" : n.hat === PAL.wood ? "felt" : n.apron ? "bandana" : "cap";
  return {
    shape: { build: n.build, curve: n.bun ? 1 : 0, face: pick(Object.values(FACES)) }, skin: n.skin, eyes: hexOf(wardrobe.choices.eyes, pick(["dark", "brown", "brown", "honey"])), hair: { style: pick(n.bun ? LONG : CROP), color: n.hair },
    beard: n.bun ? "none" : pick(BEARDS), freckles: false, glasses: pick([null, null, null, GLASSES["black"] ?? null, null]), hat: n.hat ? { style: hat, color: n.hat } : null,
    top: { style: pick(TOPS), color: n.shirt }, bottom: { style: pick(["jeans", "work"] as const), color: n.trousers }, shoes: { style: "boots", color: n.boots }, layer: { style: "none", color: n.shirt }, apron: n.apron,
  };
}
