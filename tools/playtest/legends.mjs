// Los cinco peces legendarios con la interfaz real: oír la historia, ver la sombra, equivocarse de carnada, sacarlo, soltarlo y cobrar.
// Uso: CHROME_PATH=/usr/bin/google-chrome node tools/playtest/legends.mjs carpeta [abuela|goyo|machete|catrina|tonatiuh]
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { legends } from "../../packages/content/index.ts";
import { fromLocal } from "../../apps/web/src/world/buildings.ts";
import { TRUCK } from "../../apps/web/src/world/heightfield.ts";
import { isHere } from "../../packages/sim/src/index.ts";
import { openGame } from "./browser.mjs";
import { guard } from "./crew-save.mjs";
import { openEmpire } from "./empire-save.mjs";

const [, , out = "/tmp", only] = process.argv, chosen = legends.filter((l) => !only || l.id === only);
await mkdir(out, { recursive: true });
const game = await openGame({ port: 4500 + Math.max(0, legends.findIndex((l) => l.id === only)) }), { page, step, snapshot, place } = game;
const shot = (name) => game.shot(`${out}/leyenda-${name}.jpg`), press = async (key) => { await page.keyboard.press(key); await step(0.2); };
const mouse = async (down) => { await (down ? page.mouse.down() : page.mouse.up()); await page.waitForTimeout(15); };
const view = async (id) => (await snapshot()).legends.find((l) => l.id === id), notice = () => page.textContent(".notice");
const FRONT = { meche: [24.66, 5.49, 0.1 + Math.PI], chuy: null, perla: "fish", anzuelo: "gear", fonda: "fonda" };
const BUYER_SPOT = fromLocal(TRUCK, -2.75, 0.95), PIER = [343.8, 291.4], DOCK = [-1.6, 2.9];

/** Va con el vecino que sabe de este pez y abre su hoja. */
async function talk(def) {
  await page.evaluate((hour) => { const { sim } = window.aqua; while (sim.snapshot().date.hour !== hour) sim.advance(5); }, 10);
  const spot = FRONT[def.teller];
  if (Array.isArray(spot)) await place(...spot);
  else if (spot) { const p = await page.evaluate((id) => window.aqua.spots.shops[id], spot); await place(p.x, p.z, p.yaw + Math.PI); }
  else { await place(BUYER_SPOT.x + 0.3, BUYER_SPOT.z + 1.3, Math.PI); }
  await step(0.6);
  await press("KeyE");
  return (await page.locator(".tale").count()) > 0 ? page.textContent(".tale") : "";
}

/** Lanza junto a la sombra midiendo la fuerza del lance, como quien apunta con el círculo. */
async function castAt(rodM) {
  for (let i = 0; i < 25; i++) {
    const to = await page.evaluate(() => { const { x, z } = window.aqua.legend.position, me = window.aqua.player.position; return { yaw: Math.atan2(x - me.x, z - me.z), away: Math.hypot(x - me.x, z - me.z), seen: window.aqua.legend.visible }; });
    assert.ok(to.seen, "La sombra no se ve");
    if (to.away > rodM + 2) { await step(1); continue; }
    await page.evaluate((yaw) => { window.aqua.rig.yaw = yaw; window.aqua.rig.pitch = 0.3; }, to.yaw);
    await mouse(true);
    const power = Math.min(1, Math.max(0, (to.away - 2.6) / (rodM - 2.6))), seconds = Math.acos(1 - 2 * power) / 2.1;
    for (let t = 0; t < seconds; t += 1 / 30) await step(1 / 30);
    await mouse(false);
    await step(1.9);
    if ((await snapshot()).fishing.phase === "waiting") return;
  }
  throw new Error("No se pudo lanzar junto a la sombra");
}

try {
  await page.click(".cover button");
  await step(0.3);
  await guard(game);
  for (const def of chosen) {
    const [weather] = def.weather, salt = 77;
    // Un día en que toca que salga, con la caña buena y las dos carnadas
    const day = Array.from({ length: 60 }, (_, d) => 62 + d).find((d) => isHere({ salt, heard: [], paid: [], caught: {}, away: {} }, def, d * 1440 + def.hours[0] * 60 + 20, weather)), wrong = def.bait === "bait_corn" ? "bait_worm" : "bait_corn", start = def.hours[0] * 60 + 20;
    await openEmpire(game, { canals: 0, edit: (s) => {
      s.totalMinutes = (day - 1) * 1440 + 9 * 60; s.weather = weather; s.legends = { salt: salt, heard: [], paid: [], caught: {}, away: {} }; s.log = { tilapia: { count: 40, bestKg: 0.8 } };
      Object.assign(s.bag, { rods: ["rod_basic", "rod_carbon"], rodId: "rod_carbon", bar: ["rod_carbon", null, null, null, null], held: 0, catch: [], baits: { [def.bait]: 10, [wrong]: 10 }, activeBait: wrong });
    } });
    const story = await talk(def);
    assert.ok(story.includes(def.tale.slice(0, 40)), `${def.name}: el vecino no contó la historia: ${story}`);
    assert.equal((await view(def.id)).heard, true);
    await shot(`${def.id}-1-historia`);
    await press("Escape");
    // A la hora que le toca, en su agua
    await page.evaluate(([minute, sky]) => { const save = window.structuredClone(window.aqua.sim.save()); Object.assign(save.state, { totalMinutes: minute, weather: sky }); window.localStorage.setItem("aqua-life/partida/principal", JSON.stringify(save)); window.aqua.sim = null; }, [day * 1440 + start, weather]);
    await game.reload();
    const valley = def.region === "valley", from = valley ? DOCK : PIER;
    await place(...from, valley ? -2.3 : Math.PI / 2);
    await step(1);
    assert.equal((await view(def.id)).here, true, `${def.name} no salió`);
    await step(3.2); await shot(`${def.id}-2-lomo`);
    assert.match(await notice(), /enorme/i, "No se avisó que asomó el lomo");
    await step(2);
    await page.mouse.move(640, 360); await step(0.2);
    // Con otra carnada pasa de largo
    await castAt(22);
    assert.match(await notice(), /otra carnada/, `${def.name} no despreció la carnada equivocada: ${await notice()}`);
    await press("KeyQ"); await step(9);
    await page.evaluate((bait) => { window.aqua.sim.dispatch("inventory.useBait", { itemId: bait }); }, def.bait);
    assert.equal((await snapshot()).gear.activeBait, def.bait, "No se cambió la carnada");
    await castAt(22);
    assert.match(await notice(), /cambia de rumbo/, `${def.name} no hizo caso: ${await notice()}`);
    await step(2.5); await shot(`${def.id}-3-se-acerca`);
    let f = (await snapshot()).fishing;
    for (let i = 0; i < 200 && f.phase === "waiting"; i++) { await step(0.1); f = (await snapshot()).fishing; }
    assert.equal(f.phase, "bite", `${def.name} no picó`);
    await mouse(true);
    let holding = true, seconds = 0;
    for (;; seconds += 0.1) {
      await step(0.1); f = (await snapshot()).fishing;
      if (f.phase !== "reeling") break;
      const want = holding ? f.tension < 0.74 : f.tension < 0.42;
      if (want !== holding) { holding = want; await mouse(want); }
      if (Math.abs(seconds - 6) < 0.05) await shot(`${def.id}-4-pelea`);
    }
    if (holding) await mouse(false);
    assert.equal(f.phase, "landed", `${def.name} se escapó`);
    await step(1.6); await shot(`${def.id}-5-en-brazos`);
    await press("KeyE"); await step(1.2); await shot(`${def.id}-6-suelto`);
    f = await snapshot();
    assert.deepEqual([f.inventory.catch.length, f.fishing.phase, (await view(def.id)).count, (await view(def.id)).owed], [0, "idle", 1, true]);
    await press("KeyI"); await page.click(".notebook [data-focus=tab-fish]"); await page.locator(".body").evaluate((b) => { b.scrollTop = b.scrollHeight; }); await shot(`${def.id}-7-libreta`); await press("Escape");
    const thanks = await talk(def), paid = await view(def.id);
    await shot(`${def.id}-8-premio`);
    assert.ok(thanks.includes(def.thanks.slice(0, 20)) && !paid.owed, `${def.name}: no se pagó el premio: ${thanks}`);
    await press("Escape");
    assert.equal((await talk(def)), "", "Repite la historia o el premio");
    await press("Escape");
    console.log(`${def.name}: ${paid.bestKg} kg en ${Math.round(seconds)} s de pelea`);
  }
  assert.deepEqual(game.problems, [], "Hubo avisos en la consola");
} catch (error) {
  console.log("Falló:", error.message);
  await shot("fallo").catch(() => undefined);
  throw error;
} finally {
  await game.close();
}
