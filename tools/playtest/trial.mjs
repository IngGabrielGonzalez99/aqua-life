// La partida de prueba con la interfaz: abrirla desde la portada, comprarlo todo y volver a la propia sin que haya cambiado nada.
// Uso: CHROME_PATH=/usr/bin/google-chrome node tools/playtest/trial.mjs carpeta
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { city, farm, market } from "../../packages/content/index.ts";
import { openGame } from "./browser.mjs";
import { guard, openFarm } from "./crew-save.mjs";

const [, , out = "/tmp"] = process.argv;
await mkdir(out, { recursive: true });
const game = await openGame({ port: 4560 }), { page, step, snapshot, place } = game;
const shot = (name) => game.shot(`${out}/prueba-${name}.jpg`), press = async (key) => { await page.keyboard.press(key); await step(0.2); };
const click = async (focus) => { await page.click(`[data-focus="${focus}"]`, { timeout: 5000 }); await step(0.05); };
const cover = () => page.textContent(".cover"), choose = async (text) => { await page.click(`.cover button:text-is("${text}")`, { timeout: 5000 }); await page.waitForTimeout(150); };
const stored = () => page.evaluate(() => ["partida", "respaldo"].map((k) => window.localStorage.getItem(`aqua-life/${k}/principal`)));
const visit = async (shop) => { const p = await page.evaluate((id) => window.aqua.spots.shops[id], shop); await place(p.x, p.z, p.yaw + Math.PI); await step(0.6); await press("KeyE"); };
const toCover = async () => { await press("Escape"); await click("title"); await page.waitForSelector(".cover button"); await page.waitForTimeout(150); };
/** Pasa el tiempo hasta las diez de otro día. */
const morning = () => page.evaluate(() => { const { sim } = window.aqua, { day } = sim.snapshot().date; do sim.advance(20); while (sim.snapshot().date.day === day || sim.snapshot().date.hour !== 10); });

try {
  // Sin partida propia: la de prueba se ofrece, y volver no crea nada
  await choose("Partida de prueba");
  assert.match(await cover(), /Partida de prueba: día 1, \$10,000,000/);
  await choose("Volver a tu partida");
  assert.match(await cover(), /Una casa vieja/);
  assert.deepEqual(await stored(), [null, null], "Mirar la portada escribió una partida");

  // Una partida propia con granja y equipo
  await choose("Empezar"); await step(0.3); await guard(game);
  await openFarm(game); await step(2);
  await toCover();
  const mine = await stored(), before = await snapshot();
  assert.match(await cover(), /Tu partida: día/);
  await shot("01-portada");

  await choose("Partida de prueba"); await shot("02-antes-de-empezar");
  await choose("Empezar"); await step(1.5);
  let s = await snapshot();
  assert.equal(s.moneyCents, 1_000_000_000); assert.ok(s.farm.ponds.every((p) => p.phase === "wild"), "Heredó los estanques de la otra partida");
  await shot("03-empieza");
  await press("Escape"); assert.match(await page.textContent(".panel footer"), /Partida de prueba\. Se guarda sola/); await shot("04-pausa"); await press("Escape");
  await press("Tab"); await page.click('.panel [role="tab"]:has-text("Peces"), .panel button:has-text("Peces")'); await step(0.1);
  assert.doesNotMatch(await page.textContent(".panel"), /Un rumor/); await page.locator("text=Leyendas,").scrollIntoViewIfNeeded(); await shot("05-leyendas"); await press("Escape");

  // Todo lo que se compra, con los botones del juego
  await morning();
  await visit("dealer");
  for (const id of city.forSale) await click(`buy-${id}`);
  await shot("06-vehiculos"); await press("Escape");
  await visit("office"); await click("upgrade"); assert.equal((await snapshot()).commerce.company.level, 1); await press("Escape");
  await page.evaluate(() => { const { sim } = window.aqua; for (const c of sim.snapshot().crew.board.slice(0, 2)) sim.dispatch("crew.hire", { candidateId: c.id }); });
  await visit("office");
  for (const id of ["upgrade", "highlands", "seal"]) await click(id);
  await shot("07-empresa"); await press("Escape");
  const refused = await page.evaluate(([sites, works]) => { const { sim } = window.aqua; return [...sites.map((siteId) => [siteId, sim.dispatch("farm.build", { siteId })]), ...works.map((upgradeId) => [upgradeId, sim.dispatch("city.order", { upgradeId })])].filter(([, r]) => !r.ok); }, [farm.sites.map((x) => x.id), market.upgrades.map((x) => x.id)]);
  assert.deepEqual(refused, [], "Algo no se pudo construir");
  for (let i = 0; i < 3; i++) await morning();
  await step(0.5); await visit("office"); await click("upgrade");
  s = await snapshot();
  assert.equal(s.commerce.company.level, 3); assert.equal(s.travel.vehicles.length, city.forSale.length + 1);
  await press("Escape");
  await place(30, 6, -2.2); await step(1); await shot("08-granja-completa");

  // Se va a la portada manejando y desde la sierra: el caso más enredado para volver a la propia
  await page.evaluate(() => { const { x, z, yaw } = window.aqua.spots.delivery; window.aqua.player.place(x + 1.7, z, yaw); }); await step(0.5);
  await page.evaluate(() => { const { sim, player } = window.aqua, v = sim.snapshot().travel.vehicles.find((o) => o.id === "truck"); player.place(v.at.x + Math.cos(v.at.yaw) * 1.9, v.at.z - Math.sin(v.at.yaw) * 1.9, v.at.yaw); }); await step(0.4); await press("KeyE");
  assert.notEqual((await snapshot()).travel.driving, null, "No subió a ningún vehículo");
  await toCover();
  assert.match(await cover(), /Partida de prueba: día \d+, \$9,/); await shot("09-portada-prueba");
  assert.deepEqual(await stored(), mine, "La partida propia cambió mientras se jugaba la de prueba");
  const trial = await snapshot();

  await choose("Volver a tu partida");
  assert.deepEqual(await snapshot(), before, "La partida propia no volvió igual");
  await choose("Continuar");
  assert.equal(await page.locator(".delta, .notice.on").count(), 0, "Quedaron avisos de la otra partida"); await step(1.5);
  s = await snapshot();
  assert.equal(s.travel.driving, null); assert.equal(s.moneyCents, before.moneyCents); assert.equal(s.crew.workers.length, before.crew.workers.length); assert.equal(await page.evaluate(() => window.aqua.mode), "play");
  await place(30, 6, -2.2); await step(1); await shot("10-la-propia");

  // La de prueba sigue donde quedó, también tras recargar; empezar otra no toca la propia
  await toCover();
  const own = await stored();
  await page.reload(); await page.waitForSelector(".cover button", { timeout: 90_000 });
  assert.match(await cover(), /Tu partida: día/, "Al recargar no abre la partida propia");
  await choose("Partida de prueba"); assert.deepEqual(await snapshot(), trial, "La partida de prueba no se conservó");
  await step(0.2);
  assert.deepEqual(await page.evaluate(() => { const { travel } = window.aqua.sim.snapshot(), at = window.aqua.fleet.position(travel.driving); return [at.x.toFixed(1), at.z.toFixed(1)]; }), [trial.travel.place.x.toFixed(1), trial.travel.place.z.toFixed(1)], "El camión guardado en marcha no espera en su lugar");
  await choose("Nueva partida"); await step(0.2); assert.match(await cover(), /La tuya no se toca/); await shot("11-otra");
  await choose("Sí, empezar de cero"); await step(0.5);
  assert.equal((await snapshot()).moneyCents, 1_000_000_000);
  assert.deepEqual(await stored(), own, "Empezar otra prueba tocó la partida propia");
  assert.deepEqual(game.problems, []);
  console.log("La partida de prueba funciona y la propia queda igual.");
} catch (error) { await shot("falla").catch(() => undefined); throw error; } finally { await game.close(); }
