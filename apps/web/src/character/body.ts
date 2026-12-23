import type { BufferGeometry, Color } from "three";
import { Bone, MeshStandardMaterial, Skeleton, SkinnedMesh } from "three";
import { finish } from "../render/surface.ts";
import { addClothes, bulkOf } from "./clothes.ts";
import type { Garment, Wardrobe } from "./clothes.ts";
import { addFace } from "./face.ts";
import type { BeardStyle } from "./face.ts";
import type { Shape } from "./frame.ts";
import { addHair } from "./hair.ts";
import type { HairStyle } from "./hair.ts";
import { addHat } from "./headwear.ts";
import type { HatStyle } from "./headwear.ts";
import { BONES, BONE_NAMES, shade, SkinBuilder } from "./skin-builder.ts";
import type { BoneName } from "./skin-builder.ts";

/** Todo lo que hace falta para dibujar a una persona. */
export interface Outfit extends Wardrobe {
  readonly shape: Shape;
  readonly skin: Color; readonly eyes: Color;
  readonly hair: Garment<HairStyle>; readonly beard: BeardStyle; readonly freckles: boolean; readonly glasses: Color | null;
  readonly hat: Garment<HatStyle> | null;
}
/** De cerca se ven dedos, pestañas y costuras; `plain` es para quien se mira de lejos. */
export type Detail = "fine" | "plain";

function buildGeometry(o: Outfit, detail: Detail): BufferGeometry {
  const b = new SkinBuilder(), fine = detail === "fine";
  addFace(b, o.shape, { skin: o.skin, eyes: o.eyes, brows: shade(o.hair.color, 0.82), beard: o.beard, beardColor: shade(o.hair.color, 0.9), freckles: o.freckles && fine, glasses: o.glasses }, fine);
  addHair(b, o.shape, o.hair.style, o.hair.color, o.hat !== null, bulkOf(o), fine);
  if (o.hat) addHat(b, o.shape, o.hat.style, o.hat.color, fine);
  addClothes(b, o.shape, o, o.skin, fine);
  return b.build();
}

/** El mismo para todas las personas y lo que llevan puesto. */
export const bodyMaterial = finish(new MeshStandardMaterial({ vertexColors: true }), "cloth");

export interface Body { readonly mesh: SkinnedMesh; readonly bones: Readonly<Record<BoneName, Bone>>; /** Lo que lleva puesto. */ outfit: Outfit }

export function createBody(outfit: Outfit, detail: Detail): Body {
  const bones = Object.fromEntries(BONE_NAMES.map((name) => { const bone = new Bone(); bone.name = name; return [name, bone]; })) as Record<BoneName, Bone>;
  for (const name of BONE_NAMES) {
    const [parent, x, y, z] = BONES[name];
    if (parent === null) { bones[name].position.set(x, y, z); continue; }
    const [, px, py, pz] = BONES[parent];
    bones[name].position.set(x - px, y - py, z - pz);
    bones[parent].add(bones[name]);
  }
  const mesh = new SkinnedMesh(buildGeometry(outfit, detail), bodyMaterial);
  mesh.add(bones.hips);
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(BONE_NAMES.map((n) => bones[n])));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return { mesh, bones, outfit };
}

/** Cambia de aspecto sin soltar los huesos: la animación sigue donde iba. */
export function dressBody(body: Body, outfit: Outfit, detail: Detail): void {
  body.mesh.geometry.dispose();
  body.mesh.geometry = buildGeometry(outfit, detail);
  body.outfit = outfit;
}
