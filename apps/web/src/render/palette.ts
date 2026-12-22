import { Color } from "three";

const HEX = {
  grassA: "#7f8f45", grassB: "#5c7539", grassDry: "#b09b55", soil: "#8a6a48", sand: "#c2a878", rock: "#82807a", rockDark: "#5f6163",
  pine: "#2f5140", pineLit: "#47694a", leafA: "#6d8a3c", leafB: "#8a9a42", leafWarm: "#b98a3c", trunk: "#5b4433",
  wood: "#8f6b4a", woodPale: "#ad8a62", roof: "#7a4636", wall: "#d9c7a3", metal: "#6f8b93", teal: "#4f7a78", canvasCloth: "#b9553b",
  skin: "#b07a55", shirt: "#a34f35", jean: "#3e4f63", leather: "#59402e", straw: "#cfae69", hair: "#2c221d", cream: "#e4d6b4", red: "#d8452c",
} as const;

export type ColorName = keyof typeof HEX;
/** Colores en espacio lineal, listos para atributos de vértice. No se deben mutar. */
export const PAL = Object.fromEntries(Object.entries(HEX).map(([name, hex]) => [name, new Color(hex)])) as unknown as Readonly<Record<ColorName, Color>>;
