// El creador de personaje con la interfaz: elegir, probarse todo, deshacer, cancelar, guardar y cambiarse en casa.
// Uso: CHROME_PATH=/usr/bin/google-chrome node tools/playtest/wardrobe.mjs carpeta
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { wardrobe } from "../../packages/content/index.ts";
import { fromLocal } from "../../apps/web/src/world/buildings.ts";
import { HOUSE } from "../../apps/web/src/world/heightfield.ts";
import { openGame } from "./browser.mjs";

const [, , out = "/tmp"] = process.argv;
await mkdir(out, { recursive: true });
const game = await openGame({ port: 4580, creator: true }), { page, step, snapshot } = game;
const shot = (name) => game.shot(`${out}/aspecto-${name}.jpg`), look = async () => (await snapshot()).look, mode = () => page.evaluate(() => window.aqua.mode);
const click = async (focus) => { await page.click(`[data-focus="${focus}"]`, { timeout: 5000 }); await step(0.07); };
/** El juego avanza en vivo: las fotos se toman una por cuadro. */
const photos = async () => { for (let i = 0; i < 40 && (await page.locator("img[data-photo]").count()) > 0; i++) await step(0.4); assert.equal(await page.locator("img[data-photo]").count(), 0, "Quedaron opciones sin foto"); };
const tab = async (id) => { await click(`tab-${id}`); await photos(); };
const stored = () => page.evaluate(() => Object.keys(window.localStorage).filter((k) => k.startsWith("aqua-life/partida")).map((k) => window.localStorage.getItem(k)));
const pressed = (field) => page.locator(`[data-focus^="${field}-"][aria-pressed="true"]`).count();
const start = async () => { await page.click('.cover button:text-is("Empezar")'); await step(0.1); };

try {
  // Entrar y salir no crea ninguna partida
  await start(); assert.equal(await mode(), "dress"); await photos(); await shot("01-personajes");
  await page.evaluate(() => { window.dispatchEvent(new window.Event("pagehide")); });
  await click("back"); assert.equal(await mode(), "title"); assert.deepEqual(await stored(), [], "Mirar el creador escribió una partida");
  await start(); await page.keyboard.press("Escape"); await step(0.1); assert.equal(await mode(), "title", "Esc no regresa a la portada");

  // Cada personaje y cada opción de cada campo se puede elegir y queda marcada
  await start();
  for (const p of wardrobe.presets) { await click(`who-${p.id}`); assert.equal(await page.getAttribute(`[data-focus="who-${p.id}"]`, "aria-pressed"), "true", p.name); }
  await click("who-lucia");
  let tried = 0;
  for (const id of ["body", "face", "hair", "hat", "top", "bottom"]) {
    await tab(id); await shot(`02-${id}`);
    const options = await page.$$eval(".fitting .body [data-focus]", (all) => all.map((el) => el.dataset.focus));
    for (const option of options) {
      if ((await page.locator(`[data-focus="${option}"]`).count()) === 0) continue; // Los colores cambian con la prenda
      await click(option); tried++;
      assert.equal(await page.getAttribute(`[data-focus="${option}"]`, "aria-pressed"), "true", `No se pudo elegir ${option}`);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.focus), option, "Se perdió el foco al elegir");
    }
    await photos();
  }
  assert.ok(tried > 80, `Solo se probaron ${tried} opciones`);
  // El vadeador trae sus botas
  await click("bottom-waders"); assert.equal(await page.locator('[data-focus^="shoes-"]').count(), 0); assert.match(await page.textContent(".fitting .body"), /ya trae sus propias botas/); await shot("03-vadeador");
  await click("bottom-shorts"); assert.equal(await pressed("shoes"), 1);
  // Deshacer regresa paso a paso
  await tab("hair"); await click("hair-bob"); await click("hair-afro"); await click("undo"); assert.equal(await page.getAttribute('[data-focus="hair-bob"]', "aria-pressed"), "true");
  for (let i = 0; i < 12; i++) await click("random");
  await photos(); await shot("04-azar");

  // Girar, acercar y arrastrar
  const box = await page.locator(".fitting").boundingBox();
  await click("turn-1"); await step(0.6);
  await page.mouse.move(box.width * 0.75, 300); await page.mouse.down(); await page.mouse.move(box.width * 0.9, 300, { steps: 4 }); await page.mouse.up(); await page.mouse.wheel(0, -300); await step(0.8); await shot("05-de-espaldas");

  // Empezar así: la persona elegida es la que aparece en el juego y en el guardado
  await tab("who"); await click("who-nadia"); await click("wear"); await step(0.6);
  const nadia = wardrobe.presets.find((p) => p.id === "nadia").look;
  assert.equal(await mode(), "play"); assert.deepEqual(await look(), nadia); await page.waitForTimeout(900); assert.equal(await page.locator(".flash").count(), 0); await shot("06-en-el-juego");
  await page.keyboard.press("Escape"); await step(0.1); await click("title"); await page.waitForTimeout(200);
  await page.reload(); await page.waitForSelector(".cover button", { timeout: 90_000 }); await page.click('.cover button:text-is("Continuar")'); await step(0.6);
  assert.deepEqual(await look(), nadia, "El aspecto no se guardó");

  // En casa: se llega caminando a la puerta y F abre el creador
  await page.evaluate(([from, door]) => { const { player } = window.aqua; player.place(from.x, from.z, 0); for (let t = 0; t < 8 && Math.hypot(door.x - player.position.x, door.z - player.position.z) > 1; t += 1 / 60) player.update(1 / 60, Math.atan2(door.x - player.position.x, door.z - player.position.z), false); }, [fromLocal(HOUSE, -0.4, 8), fromLocal(HOUSE, -0.4, 2.9)]);
  await step(0.3); assert.match(await page.textContent(".hud"), /Cambiarte/, "No se ofrece cambiarse en la puerta"); await shot("07-puerta");
  await page.keyboard.press("KeyF"); await step(0.3); assert.equal(await mode(), "dress"); await photos(); await shot("08-en-casa");
  const before = await snapshot();
  await click("top-hoodie"); await page.keyboard.press("Escape"); await step(0.2);
  assert.equal(await mode(), "play"); assert.deepEqual(await look(), nadia, "Cancelar cambió la ropa");
  await page.keyboard.press("KeyF"); await step(0.2); await click("top-hoodie"); await click("wear"); await step(0.4);
  const after = await snapshot();
  assert.equal(after.look.top, "hoodie"); assert.equal(after.moneyCents, before.moneyCents); assert.ok(after.date.hour === before.date.hour && after.date.minute - before.date.minute <= 3, "Cambiarse gastó tiempo"); assert.equal(await mode(), "play"); await shot("09-cambiada");

  // Desde la mochila, y se vuelve a la mochila
  await page.keyboard.press("KeyI"); await step(0.2); await shot("10-mochila");
  await click("dress"); await step(0.2); await tab("hat"); await click("hat-beanie"); await click("wear"); await step(0.2);
  assert.equal(await mode(), "panel"); assert.equal((await look()).hat, "beanie"); await page.keyboard.press("Escape"); await step(0.2); assert.equal(await mode(), "play");

  // Solo con teclado, y con un mando
  await page.keyboard.press("KeyF"); await step(0.2);
  await page.focus('[data-focus="tab-bottom"]'); await page.keyboard.press("Enter"); await step(0.1); await page.keyboard.press("Tab"); await page.keyboard.press("Tab"); await page.keyboard.press("Enter"); await step(0.1);
  assert.notDeepEqual(await page.evaluate(() => document.activeElement.dataset.focus), undefined); await page.keyboard.press("Escape"); await step(0.2);
  await page.evaluate(() => { const pad = { connected: true, mapping: "standard", index: 0, id: "mando", axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; Object.defineProperty(window.navigator, "getGamepads", { value: () => [pad], configurable: true }); window.mando = pad; });
  const button = async (i) => { await page.evaluate((k) => { window.mando.buttons[k] = { pressed: true, value: 1 }; }, i); await step(0.1); await page.evaluate((k) => { window.mando.buttons[k] = { pressed: false, value: 0 }; }, i); await step(0.1); };
  await page.keyboard.press("KeyF"); await step(0.3); assert.equal(await mode(), "dress");
  await button(5); assert.equal(await page.getAttribute('[data-focus="tab-bottom"]', "aria-selected"), "true", "RB no pasa a la siguiente pestaña");
  await button(15); await button(13); await button(0); await page.evaluate(() => { window.mando.axes[2] = 1; }); await step(0.6); await shot("11-mando"); await page.evaluate(() => { window.mando.axes[2] = 0; });
  await button(1); assert.equal(await mode(), "play", "B no sale del creador");

  // Ventana angosta: la hoja pasa abajo y la persona queda completa arriba
  await page.setViewportSize({ width: 620, height: 900 }); await page.keyboard.press("KeyF"); await step(1); await photos(); await shot("12-angosta");
  assert.deepEqual(await page.evaluate(() => { const p = document.querySelector(".fitting .panel").getBoundingClientRect(); return [p.right <= window.innerWidth + 1, p.bottom <= window.innerHeight + 1, document.querySelector(".fitting .panel").scrollWidth <= p.width + 1]; }), [true, true, true]);
  assert.deepEqual(game.problems, []);
  console.log(`El creador funciona: ${tried} opciones probadas.`);
} catch (error) { await shot("falla").catch(() => undefined); throw error; } finally { await game.close(); }
