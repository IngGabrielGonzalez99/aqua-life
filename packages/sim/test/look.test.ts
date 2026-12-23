import { describe, expect, it } from "vitest";
import { wardrobe } from "@aqua/content";
import type { GarmentField, Look, LookField } from "@aqua/content";
import { changeLook, createRng, createSimulation, isReplaced, LOOK_FIELDS, lookChoices, newLook, randomLook } from "@aqua/sim";
import type { SaveFile } from "@aqua/sim";

const GARMENTS = Object.keys(wardrobe.garments) as GarmentField[];
const valid = (look: Look): boolean => LOOK_FIELDS.every((f) => { const list = lookChoices(f, look); return list.length === 0 || list.some((c) => c.id === look[f]); });

describe("guardarropa", () => {
  it("no repite identificadores y todas las telas existen", () => {
    for (const list of [wardrobe.cloths, wardrobe.presets, ...Object.values(wardrobe.choices), ...Object.values(wardrobe.garments)]) expect(new Set(list.map((o) => o.id)).size).toBe(list.length);
    const cloths = wardrobe.cloths.map((c) => c.id);
    for (const g of Object.values(wardrobe.garments).flat()) for (const c of g.colors) expect(cloths).toContain(c);
  });

  it("los personajes listos usan opciones reales y son distintos", () => {
    for (const p of wardrobe.presets) expect(valid(p.look), p.id).toBe(true);
    expect(new Set(wardrobe.presets.map((p) => JSON.stringify(p.look))).size).toBe(wardrobe.presets.length);
    expect(newLook()).toEqual(wardrobe.presets[0]?.look);
  });
});

describe("aspecto del jugador", () => {
  it("se cambia, se guarda y vuelve igual", () => {
    const sim = createSimulation({ seed: 2 }), look = wardrobe.presets[4]?.look as Look, before = sim.snapshot();
    expect(sim.dispatch("player.dress", { look })).toMatchObject({ ok: true });
    expect(createSimulation({ save: sim.save() }).snapshot().look).toEqual(look);
    // No altera nada más
    expect({ ...sim.snapshot(), look: before.look }).toEqual(before);
  });

  it("acepta todas las opciones de todos los campos", () => {
    const sim = createSimulation({ seed: 2 });
    for (const field of LOOK_FIELDS) for (const { id } of lookChoices(field, newLook())) expect(sim.dispatch("player.dress", { look: changeLook(newLook(), field, id) }), `${field} ${id}`).toMatchObject({ ok: true });
    for (const g of GARMENTS) for (const { id } of wardrobe.garments[g]) { const look = changeLook(newLook(), g, id), color: LookField = `${g}Color`; for (const c of lookChoices(color, look)) expect(sim.dispatch("player.dress", { look: changeLook(look, color, c.id) }), `${g} ${id} ${c.id}`).toMatchObject({ ok: true }); }
  });

  it("rechaza lo que no existe", () => {
    const sim = createSimulation({ seed: 2 });
    for (const bad of [{ ...newLook(), top: "armadura" }, { ...newLook(), topColor: "straw" }, { ...newLook(), skin: "" }]) expect(sim.dispatch("player.dress", { look: bad })).toMatchObject({ ok: false, error: "unknown_id" });
    expect(sim.snapshot().look).toEqual(newLook());
  });

  it("al cambiar de prenda conserva el color si existe en ella", () => {
    const shirt = changeLook(changeLook(newLook(), "top", "tee"), "topColor", "charcoal");
    expect(changeLook(shirt, "top", "hoodie").topColor).toBe("charcoal");
    expect(changeLook(shirt, "top", "raincoat").topColor).toBe("yellow");
  });

  it("el vadeador ya trae botas", () => {
    expect(isReplaced("shoes", newLook())).toBe(false);
    expect(isReplaced("shoes", changeLook(newLook(), "bottom", "waders"))).toBe(true);
  });

  it("las partidas anteriores abren con el personaje de siempre, y un aspecto dañado no las bloquea", () => {
    const save = createSimulation({ seed: 7 }).save(), old = { ...(save.state as unknown as Record<string, unknown>) };
    delete old["look"];
    expect(createSimulation({ save: { version: 8, state: old } as unknown as SaveFile }).snapshot().look).toEqual(newLook());
    const broken = { ...newLook(), hat: "corona", topColor: 4 };
    expect(createSimulation({ save: { ...save, state: { ...(save.state as object), look: broken } } as unknown as SaveFile }).snapshot().look).toEqual(newLook());
  });

  it("al azar siempre sale alguien válido y variado", () => {
    const rng = createRng(11), looks = Array.from({ length: 300 }, () => randomLook(rng));
    expect(looks.every(valid)).toBe(true);
    expect(new Set(looks.map((l) => JSON.stringify(l))).size).toBeGreaterThan(295);
    for (const g of GARMENTS) for (const { id } of wardrobe.garments[g]) expect(looks.some((l) => l[g] === id), `${g} ${id}`).toBe(true);
    // Nadie sale vestido de un solo color
    expect(looks.filter((l) => l.topColor === l.bottomColor).length).toBeLessThan(12);
  });
});
