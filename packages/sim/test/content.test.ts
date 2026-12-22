import { describe, expect, it } from "vitest";
import { economy, ponds, species, vehicles } from "@aqua/content";

describe("datos del juego", () => {
  it("no repite identificadores", () => {
    for (const list of [species, vehicles, ponds]) {
      const ids = list.map((entry) => entry.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it.each(species)("$name tiene rangos coherentes", (s) => {
    expect(s.wildWeightKg[0]).toBeLessThan(s.wildWeightKg[1]);
    expect(s.price.retail).toBeGreaterThan(s.price.wholesale);
    expect(economy.calendar.seasons).toContain(s.seasonPeak);
    expect(s.farm !== undefined).toBe(s.farmable);
    if (s.farm === undefined) return;
    const { fryG, harvestG, maxG, tempC, o2 } = s.farm;
    expect(fryG).toBeLessThan(harvestG);
    expect(harvestG).toBeLessThan(maxG);
    expect(tempC.limits[0]).toBeLessThan(tempC.optimal[0]);
    expect(tempC.optimal[1]).toBeLessThan(tempC.limits[1]);
    expect(o2.critical).toBeLessThan(o2.comfort);
  });

  it.each(species.filter((s) => s.farm !== undefined))("criar $name deja margen al mayoreo", (s) => {
    const f = s.farm;
    if (f === undefined) return;
    const feedPerKg = economy.feed.sackPrice / economy.feed.sackKg;
    const cost = f.fryPrice + ((f.harvestG - f.fryG) / 1000) * f.fcr * feedPerKg;
    expect((f.harvestG / 1000) * s.price.wholesale).toBeGreaterThan(cost * 1.5);
  });

  it("cada vehículo de carga lleva más que el anterior y cuesta más", () => {
    const line = vehicles.filter((v) => !v.refrigerated && !v.liveWell);
    for (let i = 1; i < line.length; i++) {
      expect(line[i]?.price).toBeGreaterThan(line[i - 1]?.price ?? 0);
      expect(line[i]?.cargoKg).toBeGreaterThan(line[i - 1]?.cargoKg ?? 0);
    }
  });
});
