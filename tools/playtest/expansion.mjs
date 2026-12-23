// La expansión con la interfaz: papeles, segunda granja, proceso, camiones y viaje a la capital.
// Uso: CHROME_PATH=/usr/bin/google-chrome node tools/playtest/expansion.mjs carpeta [papeles|sierra|proceso|capital|laguna|camino|equipos]
// Los tramos no dependen entre sí: se pueden correr al mismo tiempo, cada uno con su nombre.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { openGame } from "./browser.mjs";
import { alongRoad, alongSpur, JUNCTION, SPUR_LENGTH } from "../../apps/web/src/world/route.ts";
import { guard, look, worker } from "./crew-save.mjs";
import { driver } from "./drive.mjs";
import { crate, openEmpire, race, vehicle } from "./empire-save.mjs";

const [, , out = "/tmp", only] = process.argv, PARTS = ["papeles", "sierra", "proceso", "capital", "laguna", "camino", "equipos"], runs = (part) => !only || only === part;
await mkdir(out, { recursive: true });
const game = await openGame({ port: 4480 + Math.max(0, PARTS.indexOf(only)) }), { page, step, snapshot, place } = game;
const shot = (name) => game.shot(`${out}/expansion-${name}.jpg`);
const press = async (key) => { await page.keyboard.press(key); await step(0.2); };
const click = async (focus) => { await page.click(`[data-focus="${focus}"]`, { timeout: 5000 }); await step(0.05); };
const prompt = (text) => page.waitForFunction((t) => document.querySelector(".prompt")?.textContent.includes(t), text, { timeout: 4000 }).catch(async () => { throw new Error(`No aparece «${text}», dice «${await page.textContent(".prompt")}»`); });
const panel = (name) => page.waitForSelector(`.panel[aria-label="${name}"]`, { timeout: 4000 });
/** Camina hasta un local de la ciudad o la fonda. */
const visit = async (shop, text) => { const p = await page.evaluate((id) => window.aqua.spots.shops[id], shop); await place(p.x, p.z, p.yaw + Math.PI); await step(0.6); await prompt(text); await press("KeyE"); };
/** Puerta de la cabaña, punta del muelle de la laguna y costado del camión de peces vivos. */
const CABIN_DOOR = [299.06, 313.35], PIER_END = [343.8, 291.4], LIVE_SIDE = [319.2, 306.6];
/** Los fundidos usan el reloj real: espera a poder caminar otra vez. */
const free = async () => { await page.waitForFunction(() => window.aqua.mode === "play", null, { timeout: 20_000 }); await step(0.4); };
const firm = async () => (await snapshot()).commerce.company;
const canal = async (id) => (await snapshot()).sierra.farm.ponds.find((p) => p.siteId === id);

try {
  await page.click(".cover button");
  await step(0.3);
  await guard(game);

  if (runs("papeles")) {
    // Una granja del valle que ya vendió lo suficiente: registrar, crecer, abrir la sierra y sembrar la primera trucha
    await openEmpire(game, { level: 0, canals: 0, trucks: false, works: false, edit: (s) => {
      Object.assign(s, { moneyCents: 5_000_000 }); s.ledger.soldKg = 2100; s.commerce.delivered = 7; s.commerce.company.highlands = false;
      s.crew.workers = [worker("helper", 0), worker("technician", 1), worker("manager", 2)]; s.sierra.storeKg = 0;
    } });
    await step(1);
    assert.match(await page.textContent(".goal"), /granja registrada/i, "La meta no lleva a la caja popular");
    await shot("01-meta");
    await visit("office", "Trámites y préstamos");
    await click("upgrade"); assert.equal((await firm()).level, 1, "No se registró la granja");
    await click("upgrade"); assert.equal((await firm()).level, 2, "No se hizo empresa");
    const before = (await snapshot()).moneyCents;
    await click("borrow-15000"); assert.equal((await snapshot()).moneyCents - before, 1_500_000, "La caja no prestó");
    await click("highlands"); assert.equal((await firm()).highlands, true, "No se abrió la sierra");
    await click("seal"); assert.ok((await firm()).seal, "No se obtuvo el sello");
    await shot("02-caja");
    await press("Escape");
    // La trucha se compra en la ciudad y viaja en la bolsa
    await visit("feed", "");
    await page.locator("[data-focus=fry-trout]").scrollIntoViewIfNeeded(); await shot("03-alevines");
    const cable = await page.evaluate(() => window.aqua.spots.bus);
    await press("Escape");
    // Primero el canal: sin él, las crías no tienen dónde vivir
    await place(cable.x, cable.z, 0); await step(0.5); await prompt("La Sierra"); await press("KeyF"); await free();
    let me = await page.evaluate(() => ({ x: window.aqua.player.position.x, z: window.aqua.player.position.z }));
    assert.ok(me.z > 252, "El autobús no llegó a la sierra");
    await step(0.5); await shot("04-llegada");
    await place(341, 339.2, 0); await step(0.5); await prompt("Ver la terraza"); await press("KeyE"); await shot("05-terraza");
    await click("build"); assert.equal((await canal("race_b")).phase, "building", "No empezó la obra del canal");
    await press("Escape"); await step(1); await place(335, 337.6, 0.7); await step(1); await shot("06-obra");
    // Se duerme en la cabaña y se amanece ahí mismo
    await place(...CABIN_DOOR, 0); await step(0.4); await prompt("cabaña"); await press("KeyE"); await page.waitForTimeout(900); await free();
    me = await page.evaluate(() => ({ x: window.aqua.player.position.x, z: window.aqua.player.position.z }));
    assert.ok(me.z > 252, "Dormir en la cabaña regresó al valle");
    assert.equal((await canal("race_b")).phase, "ready", "El canal no quedó listo al otro día");
    await page.evaluate(() => { while (window.aqua.sim.snapshot().date.hour < 9) window.aqua.sim.advance(1); });
    await visit("feed", ""); await click("fry-trout");
    const { hands } = (await snapshot()).farm;
    assert.equal(hands?.speciesId, "trout", "No se compraron crías de trucha"); await press("Escape");
    await place(cable.x, cable.z, 0); await step(0.5); await press("KeyF"); await free();
    await place(341, 339.2, 0); await step(0.6); await prompt("Soltar"); await press("KeyE"); await click("stock"); await step(4);
    assert.equal((await canal("race_b")).lot?.speciesId, "trout", "La trucha no quedó sembrada");
    await shot("07-siembra");
    await press("KeyI"); await click("tab-company"); await shot("08-empresa");
  }

  if (runs("sierra")) {
    await openEmpire(game, { canals: 3, trucks: false, edit: (s) => { s.sierra.ponds.race_c = race("trout", 150, 360); s.travel.owned.livehaul = vehicle("highlands"); s.sierraCrew.workers = []; } });
    await place(338.5, 329.6, 0); await step(0.8); await prompt("Trucha");
    const fed = (await canal("race_c")).lot.hunger;
    await press("KeyF"); await step(6);
    assert.ok((await canal("race_c")).feedKg > 0 || (await canal("race_c")).lot.hunger < fed, "La trucha no recibió alimento");
    await press("KeyE"); await panel("Canal de en medio");
    // La compuerta cambia el agua de verdad
    const open = (await canal("race_c")).flow.lps;
    await click("gate-0.25"); await step(0.5); assert.ok((await canal("race_c")).flow.lps < open, "La compuerta no cambió el caudal"); await click("gate-1");
    // La mitad con hielo y la otra mitad viva
    await click("harvest"); await click("kind-live"); await page.locator("[data-focus=net]").scrollIntoViewIfNeeded(); await shot("10-cosecha-viva");
    await click("net"); await step(5);
    const live = (await snapshot()).sierra.farm.crates.find((c) => c.form === "live");
    assert.ok(live && live.kg > 20, "No salió pez vivo");
    await shot("10-tina");
    // Del tanque de espera al camión, y de ahí a la fonda de enfrente
    await place(...LIVE_SIDE, 0); await step(0.5); await press("KeyC"); await panel("Carga: camión de peces vivos");
    await click("up-trout:live"); await shot("11-carga-viva");
    assert.ok((await snapshot()).travel.vehicles.find((v) => v.id === "livehaul").cargoKg > 20, "No subió el pez vivo");
    await press("Escape");
    // Con personal propio la sierra trabaja sola
    const board = await page.evaluate(() => window.aqua.crewScene.boardPoint);
    await place(board.x, board.z, -1.6); await step(0.4); await press("KeyE"); await page.locator(".seeker button").first().click();
    assert.equal((await snapshot()).sierra.crew.workers.length, 1, "La persona contratada no se quedó en la sierra");
    await press("Escape"); await step(20); await shot("12-personal-sierra");
    // Y se pesca en la laguna, con especies que en el valle no hay
    await place(...PIER_END, Math.PI / 2); await step(0.6); await prompt("lanzar"); await shot("13-laguna");
  }

  if (runs("laguna")) {
    // En la laguna se pesca igual que en el lago, con las especies de agua fría
    await openEmpire(game, { canals: 0, edit: (s) => { Object.assign(s.bag, { rods: ["rod_basic", "rod_fiber"], rodId: "rod_fiber", bar: ["rod_fiber", null, null, null, null] }); } });
    await place(...PIER_END, Math.PI / 2); await step(0.6); await prompt("lanzar"); await page.mouse.move(640, 360);
    let landed = null;
    for (let attempt = 0; attempt < 14 && !landed; attempt++) {
      await page.mouse.down(); await page.waitForTimeout(20); await step(0.8); await page.mouse.up(); await page.waitForTimeout(20); await step(1.8);
      let f = (await snapshot()).fishing;
      for (let i = 0; i < 400 && f.phase === "waiting"; i++) { await step(0.1); f = (await snapshot()).fishing; }
      if (f.phase !== "bite") continue;
      await page.mouse.down(); let holding = true;
      for (;;) { await step(0.1); f = (await snapshot()).fishing; if (f.phase !== "reeling") break; const want = f.running ? f.tension < 0.45 : f.tension < 0.78; if (want !== holding) { holding = want; await (want ? page.mouse.down() : page.mouse.up()); } }
      if (holding) await page.mouse.up();
      if (f.phase === "landed") landed = f;
    }
    assert.ok(landed, "No se pescó nada en la laguna");
    await step(1.4); await shot("14-pesca-laguna"); await press("KeyE");
    const { log } = await snapshot();
    assert.ok(["sucker", "golden"].some((id) => log[id]) || log.trout.count > 2, "Salió un pez que no vive en la laguna");
    // Por el arroyo se puede caminar sin quedarse atorado
    await place(350, 330, Math.PI / 2); await step(0.3); await page.keyboard.down("KeyW"); await step(3); await page.keyboard.up("KeyW"); await shot("15-arroyo");
  }

  if (runs("proceso")) {
    await openEmpire(game, { canals: 2, edit: (s) => { s.sierra.crates = [crate("a1", "trout", 65, { avgG: 360 })]; s.farm.crates = [crate("b1", "tilapia", 150, { avgG: 480 })]; } });
    await place(305.2, 315, 0.3); await step(0.6); await prompt("Ahumar trucha"); await press("KeyE"); await shot("20-ahumadero");
    await click("start-batch"); assert.ok((await snapshot()).sierra.farm.batch, "No encendió el ahumadero"); await press("Escape"); await step(3); await shot("21-ahumando");
    await place(36.4, 22.8, 0); await step(0.6); await prompt("Filetear"); await press("KeyE"); await shot("22-fileteado");
    await click("start-batch"); await press("Escape");
    await page.evaluate(() => { const { sim } = window.aqua; while (sim.snapshot().sierra.farm.batch || sim.snapshot().farm.batch) sim.advance(1); });
    const s = await snapshot(), smoked = s.sierra.farm.crates.find((c) => c.form === "smoked"), fillet = s.farm.crates.find((c) => c.form === "fillet");
    assert.ok(smoked && Math.abs(smoked.kg - 65 * 0.62) < 1.5, `Lo ahumado pesa ${smoked?.kg}`);
    assert.ok(fillet && Math.abs(fillet.kg - 150 * 0.45) < 2, `El filete pesa ${fillet?.kg}`);
    await place(24, -4.6, Math.PI); await step(1); await shot("23-bodega");
  }

  if (runs("capital")) {
    await openEmpire(game, { edit: (s) => { s.totalMinutes = 1440 * 60 + 8 * 60; s.travel.owned.reefer.at = { x: 724, z: -30, yaw: Math.PI / 2 }; s.travel.owned.truck.at = { x: 655, z: -28, yaw: Math.PI / 2 }; } });
    // Hasta el letrero, manejando
    await place(724, -28, Math.PI); await step(0.5); await prompt("Manejar el camión refrigerado"); await press("KeyE"); await step(0.6);
    await page.keyboard.down("KeyW");
    for (let i = 0; i < 60; i++) { await step(0.1); if ((await page.evaluate(() => window.aqua.player.position.x)) > 731) break; }
    await page.keyboard.up("KeyW"); await page.keyboard.down("Space"); await step(2.5); await page.keyboard.up("Space");
    await shot("30-letrero"); await prompt("Salir a la capital"); await press("KeyF"); await panel("Viaje a la capital"); await shot("31-viaje");
    const before = await snapshot();
    await click("share-capital:trout-0.5");
    await click("go-capital"); await free();
    const after = await snapshot(), left = after.travel.vehicles.find((v) => v.id === "reefer");
    assert.ok(after.moneyCents - before.moneyCents > 1_000_000, "El viaje no dejó dinero");
    assert.ok(after.totalMinutes - before.totalMinutes >= 240, "El viaje no tomó tiempo");
    assert.ok(Math.abs(left.cargo.crates.reduce((n, c) => n + c.kg, 0) - 120) < 3, "Volvió con otra carga");
    await step(1); await shot("32-regreso");
    await press("Escape"); if ((await page.evaluate(() => window.aqua.mode)) !== "play") await press("Escape");
    await press("KeyI"); await click("tab-accounts"); await shot("33-cuentas"); await click("tab-deals"); await shot("34-pedidos");
  }

  if (runs("camino")) {
    // Con el camión más pesado: del valle a la sierra por el ramal, y de regreso hasta la carretera
    await openEmpire(game, { canals: 2, edit: (s) => { s.travel.owned.truck.at = { x: 60, z: 0, yaw: Math.PI / 2 }; } });
    const drive = driver(page), up = [], down = [];
    for (let s = 40; s < JUNCTION - 12; s += 4) { const p = alongRoad(s, -1.5); up.push([p.x, p.z]); }
    for (let s = 8; s < SPUR_LENGTH - 6; s += 4) { const p = alongSpur(s, -1.2), q = alongSpur(SPUR_LENGTH - 6 - s, 1.2); up.push([p.x, p.z]); down.push([q.x, q.z]); }
    const start = await page.evaluate(() => window.aqua.fleet.drive("truck")); await place(start.x, start.z + 1.9, Math.PI); await step(0.5); await press("KeyE"); await step(0.5);
    const climb = up.length - 40;
    await drive(up.slice(0, climb), false); await shot("40-ramal");
    const there = await drive([...up.slice(climb), [309, 292]]); await step(0.5); await shot("41-patio-sierra");
    assert.ok(there.left < 5, `El camión se quedó a ${there.left} m de la sierra: ${JSON.stringify(there)}`);
    // Vuelta en tres tiempos, como la daría cualquiera en un patio con otros camiones
    for (const [keys, seconds] of [[["KeyS", "KeyA"], 4], [["KeyW", "KeyD"], 2.2], [["KeyS", "KeyA"], 3]]) { for (const k of keys) await page.keyboard.down(k); await step(seconds); for (const k of keys) await page.keyboard.up(k); }
    const back = await drive(down);
    assert.ok(back.left < 6, `El camión no bajó: ${JSON.stringify(back)}`);
    console.log(`Camino: ${there.seconds} s de subida, máxima ${there.top} km/h, y ${back.seconds} s de bajada`);
  }

  if (runs("equipos")) {
    // Las dos granjas con su gente: nadie toca nada durante una semana
    const crew = (from) => ["helper", "technician", "driver"].map((role, i) => ({ ...worker(role, i), id: `w${from + i}`, guidedUntil: 0 }));
    await openEmpire(game, { canals: 4, edit: (s) => {
      s.totalMinutes = 1440 * 60 + 6 * 60 + 30; s.crew.workers = [...crew(0), { ...worker("manager", 3), id: "w9", guidedUntil: 0 }]; s.sierraCrew.workers = [...crew(20), { ...worker("manager", 3), id: "w29", guidedUntil: 0 }];
      for (const id of Object.keys(s.sierra.ponds)) s.sierraCrew.orders.restock[id] = "same";
    } });
    await place(330, 327.4, -0.4); await step(24); await shot("50-equipo-sierra");
    const seen = new Set();
    for (let i = 0; i < 40; i++) { await step(1, 1 / 15); for (const w of (await snapshot()).sierra.crew.workers) if (w.job) seen.add(w.job.kind ?? w.job.task); }
    const [first] = (await snapshot()).sierra.crew.workers, p = await page.evaluate((id) => { const b = window.aqua.crewScene.bodyAt(id); return [b.x, b.y, b.z]; }, first.id);
    await look(game, `${out}/expansion-51-trabajando.jpg`, [p[0] + 4, p[1] + 2.4, p[2] - 5, p[0], p[1] + 0.8, p[2]]);
    assert.ok(p[1] > 40, "La gente de la sierra no está en la sierra");
    const before = await snapshot();
    for (let day = 0; day < 7; day++) { await page.evaluate(() => { window.aqua.sim.dispatch("time.sleep", {}); }); await step(1); }
    const after = await snapshot(), gain = (after.moneyCents - before.moneyCents) / 100;
    console.log(`Equipos: tareas en la sierra ${[...seen].join(", ")}; en una semana ${gain.toFixed(0)} pesos; peces ${[...after.farm.ponds, ...after.sierra.farm.ponds].map((k) => k.lot?.count ?? "-").join(", ")}`);
    assert.ok(seen.size > 0, "Nadie trabajó en la sierra"); assert.ok(gain > 0, "Las dos granjas perdieron dinero");
    assert.equal(after.sierra.crew.workers.length, 4, "Alguien renunció en la sierra");
    await press("KeyI"); await click("tab-crew"); await shot("52-bitacora");
  }

  assert.deepEqual(game.problems, [], "Hubo avisos en la consola");
  console.log(`Expansión: ${only ?? "todo"} correcto`);
} catch (error) {
  await game.shot(`${out}/expansion-fallo-${only ?? "todo"}.jpg`).catch(() => undefined);
  throw error;
} finally { await game.close(); }
