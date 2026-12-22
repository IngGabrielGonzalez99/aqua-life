// Recorre el ciclo completo con ratón y teclado reales: pescar, guardar, vender, comprar, dormir y volver a cargar.
// Uso: CHROME_PATH=/usr/bin/google-chrome node tools/playtest/loop.mjs [carpeta de capturas]
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { openGame } from "./browser.mjs";

const out = process.argv[2];
if (out) await mkdir(out, { recursive: true });
const game = await openGame();
const { page, step } = game;
const shot = async (name) => { if (out) await game.shot(`${out}/${name}.jpg`); };
const snapshot = () => page.evaluate(() => window.aqua.sim.snapshot());
const place = (x, z, facing) => page.evaluate(([px, pz, f]) => { window.aqua.player.place(px, pz, f); window.aqua.rig.yaw = f; }, [x, z, facing]);
const mouse = async (down) => { await (down ? page.mouse.down() : page.mouse.up()); await page.waitForTimeout(20); };

/** Pesca hasta tener un pez en la mano. */
async function fish(label) {
  for (let attempt = 0; attempt < 12; attempt++) {
    await mouse(true);
    await step(1.1);
    if (label && attempt === 0) await shot(`${label}-1-apuntar`);
    await mouse(false);
    await step(1.8);
    let state = (await snapshot()).fishing;
    if (state.phase === "idle") continue;
    if (label && attempt === 0) await shot(`${label}-2-espera`);
    for (let i = 0; i < 400 && state.phase === "waiting"; i++) { await step(0.1); state = (await snapshot()).fishing; }
    if (state.phase !== "bite") continue;
    if (label) await shot(`${label}-3-pica`);
    let holding = true, frames = 0;
    await mouse(true);
    for (;;) {
      await step(0.1);
      state = (await snapshot()).fishing;
      if (state.phase !== "reeling") break;
      const want = state.running ? state.tension < 0.45 : state.tension < 0.78;
      if (want !== holding) { holding = want; await mouse(want); }
      if (label && ++frames === 25) await shot(`${label}-4-pelea`);
    }
    if (holding) await mouse(false);
    if (state.phase === "landed") return state;
  }
  throw new Error("No se pescó nada en doce intentos");
}

try {
  await page.mouse.move(640, 360);
  await page.click(".cover button");
  await step(1);
  await page.keyboard.down("KeyW");
  const before = await page.evaluate(() => window.aqua.player.position.toArray());
  await step(1);
  await page.keyboard.up("KeyW");
  const after = await page.evaluate(() => window.aqua.player.position.toArray());
  assert.ok(Math.hypot(after[0] - before[0], after[2] - before[2]) > 1, "W no mueve al personaje");

  await place(-1.4, 2.8, -2.1);
  await step(0.5);
  let kept = 0;
  for (let i = 0; i < 4; i++) {
    const { fits } = await fish(i === 0 ? "pesca" : null);
    await step(1.5);
    if (i === 0) await shot("pesca-5-captura");
    // El último se suelta para probar también esa rama
    const keep = fits && i < 3;
    await page.keyboard.press(keep ? "KeyE" : "KeyR");
    await step(0.6);
    if (keep) kept++;
    { const s = await snapshot(); assert.equal(s.inventory.catch.length, kept, `E no guardó el pez: ${JSON.stringify([s.fishing, s.inventory])}`); }
  }

  await page.keyboard.press("KeyI");
  await shot("libreta-mochila");
  await page.click("text=Peces");
  await shot("libreta-peces");
  await page.keyboard.press("Escape");

  const counter = await page.evaluate(() => { const s = { x: 24.5, z: 3.9, yaw: 0.1 }; return [s.x + Math.sin(s.yaw) * 1.6, s.z + Math.cos(s.yaw) * 1.6, s.yaw + Math.PI]; });
  await place(...counter);
  await step(1);
  await shot("puesto");
  await page.keyboard.press("KeyE");
  await shot("tienda-vender");
  const poor = (await snapshot()).moneyCents;
  await page.click("footer button.main");
  assert.ok((await snapshot()).moneyCents > poor, "Vender no pagó");
  await page.click("text=Comprar >> nth=0");
  await shot("tienda-comprar");
  // El dinero inicial no alcanza para la caña: se pesca lo que falte
  assert.ok(await page.locator("[data-focus=buy-rod_fiber]").isDisabled(), "La caña no debe alcanzarse el primer día");
  await page.click("[data-focus=buy-bait_corn]");
  assert.equal((await snapshot()).gear.activeBait, "bait_corn", "La carnada no se compró");
  await page.keyboard.press("Escape");

  await place(18.2, -11.6, 2.8);
  await step(1);
  await shot("casa");
  await page.keyboard.press("KeyE");
  await page.waitForTimeout(2300);
  await step(0.5);
  assert.equal((await snapshot()).date.day, 1, "Dormir no pasó al día siguiente");

  await page.keyboard.press("Escape");
  await shot("menu");
  await page.click("text=Guardar");
  const saved = await snapshot();
  await page.reload();
  await page.waitForFunction(() => document.querySelector(".cover button")?.textContent === "Continuar", null, { timeout: 60_000 });
  await page.click("text=Continuar");
  const loaded = await snapshot();
  for (const key of ["moneyCents", "totalMinutes", "weather"]) assert.equal(loaded[key], saved[key], `${key} cambió al cargar`);
  assert.deepEqual([loaded.gear, loaded.log, loaded.inventory], [saved.gear, saved.log, saved.inventory]);
  assert.deepEqual(game.problems, [], "Hubo avisos en la consola");
  console.log("Recorrido completo sin errores", await page.evaluate(() => { window.aqua.render(); return window.aqua.stats(); }));
} finally {
  await game.close();
}
