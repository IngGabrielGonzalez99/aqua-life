// Cría un lote completo con la interfaz real: restaurar, cargar alimento, sembrar, alimentar, medir, cosechar, vender y volver a cargar.
// Uso: CHROME_PATH=/usr/bin/google-chrome node tools/playtest/farm.mjs [carpeta de capturas]
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { openGame } from "./browser.mjs";

const out = process.argv[2];
if (out) await mkdir(out, { recursive: true });
const game = await openGame({ port: 4393 });
const { page, step, snapshot, place } = game;
const shot = async (name) => { if (out) await game.shot(`${out}/granja-${name}.jpg`); };
const SPOTS = { pond: [27.2, -2.9, 2.2], counter: [24.66, 5.5, Math.PI + 0.1], shed: [25.7, -10.1, Math.PI], buyer: [27.7, 4.9, 3], door: [18.2, -11.6, 2.8] };
const go = async (name) => { await place(...SPOTS[name]); await step(0.4); };
const pond = async () => (await snapshot()).farm.ponds[0];
/** Deja pasar horas de juego sin mover nada más. */
const hours = (n) => page.evaluate((count) => { const { sim } = window.aqua, end = sim.snapshot().totalMinutes + count * 60; while (sim.snapshot().totalMinutes < end) sim.advance(1); }, n);
const sleep = async () => { await go("door"); await page.keyboard.press("KeyE"); await page.waitForFunction(() => window.aqua.mode === "sleep"); await page.waitForFunction(() => window.aqua.mode === "play", null, { timeout: 15_000 }); };

try {
  await page.click(".cover button");
  await step(0.5);
  // Se empieza con lo que deja una semana de pesca: el recorrido de pesca ya lo prueba loop.mjs
  await page.evaluate(() => { const save = window.structuredClone(window.aqua.sim.save()); save.state.moneyCents = 210_000; save.state.log = { tilapia: { count: 3, bestKg: 0.6 } }; save.state.ledger.soldKg = 3; window.localStorage.setItem("aqua-life/partida/principal", JSON.stringify(save)); window.aqua.sim = null; }).catch(() => undefined);
  await page.addInitScript(() => { window.addEventListener("pagehide", (e) => { if (window.aqua?.sim === null) e.stopImmediatePropagation(); }, true); });
  await game.reload();
  assert.equal((await snapshot()).moneyCents, 210_000);

  await go("pond");
  await shot("1-abandonado");
  await page.keyboard.press("KeyE");
  await page.click("[data-focus=build]");
  assert.equal((await pond()).phase, "building", "No empezó la obra");
  await page.keyboard.press("Escape");
  await hours(2);
  await step(0.5);
  await shot("2-obra");

  await go("counter");
  await page.keyboard.press("KeyE");
  await page.click("[data-focus=tab-farm]");
  await shot("3-puesto");
  await page.click("[data-focus=sack-carry]");
  assert.equal((await snapshot()).farm.hands?.kind, "feed", "No cargó el costal");
  await step(0.6);
  await go("shed");
  await page.keyboard.press("KeyE");
  assert.equal((await snapshot()).farm.storeKg, 25, "No dejó el costal en la bodega");
  await go("counter");
  await page.keyboard.press("KeyE");
  for (const id of ["sack-credit", "sack-deliver", "sack-deliver"]) await page.click(`[data-focus=${id}]`);
  assert.equal((await snapshot()).farm.storeKg, 100);
  await page.click("[data-focus=buy-test_kit]");
  await hours(3);
  assert.equal((await pond()).phase, "ready", "La obra no terminó");
  await page.click("[data-focus=fry-tilapia]");
  await go("pond");
  await shot("4-listo");
  await page.keyboard.press("KeyE");
  await page.click("[data-focus=stock]");
  await step(2);
  assert.equal((await pond()).lot?.count, 100, "No soltó los alevines");
  await shot("5-alevines");

  let nights = 0;
  for (; nights < 22 && (await pond()).lot?.stage !== "market"; nights++) {
    await go("pond");
    await page.keyboard.press("KeyF");
    await step(2.2);
    const now = await pond();
    if (nights === 0) assert.ok(now.feedKg > 0 || now.lot.hunger < 0.9, "F no sirvió alimento");
    if (nights === 5) { await shot("6-comiendo"); await page.keyboard.press("KeyE"); await shot("7-hoja"); await page.keyboard.press("Escape"); }
    if (now.dead > 0) { await page.keyboard.press("KeyE"); await page.click("[data-focus=dead]"); await page.keyboard.press("Escape"); }
    if (now.water.pollution > 0.25) { await page.keyboard.press("KeyE"); await page.click("[data-focus=exchange]"); await step(0.2); }
    await sleep();
  }
  const grown = await pond();
  assert.equal(grown.lot?.stage, "market", `El lote no llegó a talla: ${JSON.stringify(grown.lot)}`);
  assert.ok(grown.lot.count > 80, `Murieron demasiados: quedan ${grown.lot.count}`);

  await hours(3);
  await go("pond");
  await shot("8-adultos");
  await page.keyboard.press("KeyE");
  await page.click("[data-focus=harvest]");
  await shot("9-cosechar");
  await page.click("[data-focus=net]");
  await step(1);
  const harvested = await snapshot();
  assert.ok(harvested.farm.crates[0].kg > 40, "No hay cosecha");
  assert.equal(harvested.farm.hands?.kind, "fry", "Un lote maduro debe dejar crías");
  await go("buyer");
  await page.keyboard.press("KeyE");
  await shot("10-acopiador");
  await page.click("[data-focus=sell-crates]");
  await page.keyboard.press("Escape");
  const paid = await snapshot();
  assert.ok(paid.moneyCents > harvested.moneyCents + 80_000, "Vender la cosecha no pagó");
  assert.equal(paid.farm.creditCents, 0, "No se cobró el crédito");
  await go("pond");
  await page.keyboard.press("KeyE");
  await page.click("[data-focus=stock]");
  await page.keyboard.press("Escape");
  await page.click("text=Guardar");
  const saved = await snapshot();
  await game.reload();
  assert.deepEqual((await snapshot()).farm, saved.farm, "La granja cambió al cargar");
  await step(1);
  assert.deepEqual(game.problems, [], "Hubo avisos en la consola");
  console.log(`Lote completo en ${nights} noches: ${(210_000 / 100).toFixed(0)} a ${(paid.moneyCents / 100).toFixed(0)} pesos`);
} finally {
  await game.close();
}
