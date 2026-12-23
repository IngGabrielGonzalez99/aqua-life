// Barra rápida y mochila con teclado y ratón reales: node tools/playtest/inventory.mjs carpeta
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { openGame } from "./browser.mjs";
import { openEmpire } from "./empire-save.mjs";
const out = process.argv[2] ?? "/tmp/inventario";
mkdirSync(out, { recursive: true });
const game = await openGame({ port: 4399 }), { page, place, step, snapshot } = game;
const press = async (key) => { await page.keyboard.press(key); await step(0.4); }, gear = async () => (await snapshot()).gear;
const notice = () => page.evaluate(() => document.querySelector(".notice").textContent), focus = (id) => page.locator(`[data-focus="${id}"]`);
const shot = (name) => game.shot(`${out}/${name}.jpg`);
const stack = (i, speciesId, weightKg, freshness) => ({ stackId: `x${i}`, speciesId, weightKg, freshness });
page.setDefaultTimeout(6000);
await openEmpire(game, { edit: (s) => {
  s.totalMinutes = 1440 * 60 + 10 * 60; s.weather = "clear"; s.moneyCents = 184000;
  s.farm.equipment = { test_kit: 1 };
  Object.assign(s.bag, { rods: ["rod_basic", "rod_fiber"], rodId: "rod_fiber", bar: ["rod_fiber", "test_kit", null, null, null], held: 0, baits: { bait_worm: 9, bait_corn: 8 }, activeBait: "bait_worm",
    catch: [stack(1, "tilapia", 0.45, 0.95), stack(2, "tilapia", 0.5, 0.9), stack(3, "carp", 2.1, 0.7), stack(4, "catfish", 1.4, 0.3), stack(5, "sunfish", 0.2, 0.85)] });
} });
const lake = async () => { await place(-1.4, 2.8, -2.1); await step(1.2); await page.mouse.move(640, 300); };

await lake(); await shot("1-cana-en-mano");
await press("Digit3"); assert.equal((await gear()).inHand, null); await shot("2-manos-libres");
await page.mouse.down(); await step(0.5); await page.mouse.up(); await step(1);
assert.equal((await snapshot()).fishing.phase, "idle", "Lanzó sin caña"); assert.match(await notice(), /tecla 1/);
await press("Digit1"); await press("Digit1"); assert.equal((await gear()).held, null, "La misma tecla no guarda la caña");
await press("Digit1"); assert.equal((await gear()).inHand, "rod_fiber");

await press("KeyI"); await shot("3-mochila");
// Arrastrar: la caña de bambú y el maíz a la barra
await focus("tile-rod_basic").dragTo(focus("bar-2")); await focus("tile-bait_corn").dragTo(focus("bar-3"));
assert.deepEqual((await gear()).bar, ["rod_fiber", "test_kit", "rod_basic", "bait_corn", null]);
// Señalar y tecla; elegir y clic; de la barra a la mochila
await focus("tile-bait_worm").hover(); await page.keyboard.press("Digit5"); assert.equal((await gear()).bar[4], "bait_worm");
await focus("bar-4").dragTo(page.locator(".grid .slot").last()); assert.equal((await gear()).bar[4], null, "No salió de la barra");
await focus("tile-bait_worm").click(); await focus("bar-4").click(); assert.equal((await gear()).bar[4], "bait_worm");
await focus("tile-carp").dragTo(focus("bar-1")); assert.equal((await gear()).bar[1], "test_kit", "Un pez entró a la barra");
await focus("tile-tilapia").click(); await shot("4-pescado"); await focus("drop-x1").click(); assert.equal((await snapshot()).inventory.catch.length, 4);
await focus("bar-2").click(); await focus("use-rod").click(); assert.equal((await gear()).inHand, "rod_basic"); await shot("5-cambio-de-cana");
await press("KeyI"); assert.equal(await page.locator(".panel").count(), 0);

await press("Digit4"); assert.equal((await gear()).activeBait, "bait_corn"); assert.equal((await gear()).inHand, "rod_basic");
await press("Digit1");
// Con la línea en el agua no se cambia de mano
await lake(); await page.mouse.down(); await step(1); await page.mouse.up(); await step(2.2);
assert.equal((await snapshot()).fishing.phase, "waiting"); await press("Digit3"); assert.equal((await gear()).inHand, "rod_fiber"); await shot("6-pescando"); await press("KeyQ"); await step(1);
// Estuche junto a un estanque
const pond = await page.evaluate(() => { const { aqua } = window; for (let x = 0; x < 60; x += 1) for (let z = -50; z < 40; z += 1) for (const f of [0, 1.57, 3.14, -1.57]) { aqua.player.place(x, z, f); aqua.rig.yaw = f; aqua.update(0.01); if ([...document.querySelectorAll(".prompt")].some((p) => p.textContent.includes("Dar de comer"))) return [x, z, f]; } return null; });
assert.ok(pond, "No encontró un estanque"); await place(...pond); await step(0.6);
await press("Digit2"); await page.mouse.down(); await page.mouse.up(); assert.match(await notice(), /mg\/L/); await shot("7-estuche");
await press("Digit5"); await press("KeyT"); assert.equal((await snapshot()).speed, 3);
await game.reload(); assert.equal((await gear()).inHand, "test_kit", "No guardó lo que traía en la mano");
assert.deepEqual(game.problems, []); console.log("inventario: bien"); await game.close();
