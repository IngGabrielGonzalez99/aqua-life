// Recorrido del personal: contratar en el tablón, orientar, dar instrucciones y dejar la granja sola una semana.
// Uso: CHROME_PATH=/usr/bin/google-chrome node tools/playtest/crew.mjs carpeta [equipo|viaje|semana]
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { openGame } from "./browser.mjs";
import { guard, look, openFarm } from "./crew-save.mjs";

const [out = "/tmp", only = "todo"] = process.argv.slice(2), runs = (name) => only === "todo" || only === name;
await mkdir(out, { recursive: true });
const PORTS = { equipo: 4451, viaje: 4452, semana: 4453, todo: 4454 }, game = await openGame({ port: PORTS[only] });
const { page, step, snapshot, place } = game, shot = (name) => game.shot(`${out}/personal-${name}.jpg`);
const at = (id) => page.evaluate((who) => { const { crewScene } = window.aqua, p = crewScene.bodyAt(who); return { x: p.x, y: p.y, z: p.z, yaw: crewScene.yawOf(who) }; }, id);
const beside = async (id) => { const p = await at(id), a = p.yaw; /* por la espalda: de frente está el agua */ await place(p.x - Math.sin(a) * 1.2, p.z - Math.cos(a) * 1.2, a); await step(0.25); };
const crate = (kg, packed) => ({ id: "h900", speciesId: "tilapia", kg, freshness: 1, sick: false, avgG: 400, packed });

try {
  await page.click(".cover button");
  await step(0.3);
  await guard(game);

  if (runs("equipo")) {
    await openFarm(game, { ponds: 2, team: [], edit: (s) => { s.totalMinutes = 1440 * 3 + 7 * 60; for (const p of Object.values(s.farm.ponds)) p.gutKg = p.count > 150 ? 12 : 6; } });
    await step(0.5);
    assert.match(await page.textContent(".goal"), /Contrata ayuda/, "La meta no propone contratar");
    const board = await page.evaluate(() => window.aqua.crewScene.boardPoint);
    await place(board.x, board.z, 3.4); await step(0.4);
    await page.keyboard.press("KeyE");
    await shot("1-tablon");
    const helper = page.locator(".seeker", { hasText: "Ayudante" }).first();
    // El primer tablón siempre trae a quien dé de comer
    await helper.locator("button").click();
    const [first] = (await snapshot()).crew.workers;
    assert.equal(first?.role, "helper", "No se contrató al ayudante");
    await page.click("[data-focus=ad]");
    assert.equal((await snapshot()).crew.advertised, true, "No se puso el anuncio");
    await page.keyboard.press("Escape");
    // Llega caminando desde el camino y encuentra su lugar entre los obstáculos
    for (let i = 0; i < 240 && !(await snapshot()).crew.workers[0].job; i++) await step(1);
    await step(14);
    const { crew, farm } = await snapshot(), { job } = crew.workers[0], p = await at(first.id), pond = farm.ponds.find((k) => k.siteId === job?.siteId);
    assert.ok(job && pond, `No tiene tarea: ${JSON.stringify(crew.workers[0])}`);
    const deck = await page.evaluate((id) => window.aqua.deckOf(id), job.siteId);
    assert.ok(Math.hypot(p.x - deck.x, p.z - deck.z) < 1, `No llegó a la tarima del ${pond.name}: ${JSON.stringify(p)}`);
    await look(game, `${out}/personal-2-tarea.jpg`, [p.x + 3, p.y + 1.8, p.z + 3, p.x, p.y + 1, p.z]);
    await beside(first.id);
    assert.match(await page.textContent(".prompt"), /Orientar a/, "No se puede hablar con la persona");
    await page.keyboard.press("KeyE");
    const before = (await snapshot()).crew.workers[0].slipOdds;
    await page.click("[data-focus=guide]");
    assert.ok((await snapshot()).crew.workers[0].slipOdds < before / 2, "Orientar no baja los errores");
    await page.click("[data-focus=shift-evening]"); await page.click("[data-focus=wage-more]"); await page.click("[data-focus=up-harvest]");
    const w = (await snapshot()).crew.workers[0];
    assert.deepEqual([w.shift, w.wage, w.tasks[0]], ["evening", first.wage + 5, "harvest"], "La ficha no cambió turno, salario u orden");
    await shot("3-ficha");
    await page.keyboard.press("Escape"); await page.keyboard.press("KeyI"); await page.click("[data-focus=tab-crew]");
    await page.click("[data-focus=sell-granja]"); await page.click("[data-focus=more-sacks]"); await page.click("[data-focus=plan-site_old-carp]");
    const { orders } = (await snapshot()).crew;
    assert.deepEqual([orders.sellTo, orders.feedSacks, orders.restock.site_old], ["granja", 9, "carp"], "Las instrucciones no se guardaron");
    await shot("4-libreta");
    await page.click(`[data-focus=open-${first.id}]`); await page.click("[data-focus=fire]"); await page.click("[data-focus=fire]");
    assert.equal((await snapshot()).crew.workers.length, 0, "No se pudo despedir");
    await page.keyboard.press("Escape");
    console.log("Equipo: contratar, llegar, trabajar, orientar, turno, salario, tareas, instrucciones y despido, bien");
  }

  if (runs("viaje")) {
    await openFarm(game, { team: ["helper", "driver"], edit: (s) => { s.totalMinutes = 1440 * 3 + 5 * 60 + 55; s.farm.crates = [crate(140, true)]; } });
    const legs = new Set(), before = (await snapshot()).moneyCents;
    let last = null, jumps = 0;
    for (let i = 0; i < 400; i++) {
      await step(0.5);
      const s = await snapshot(), driver = s.crew.workers.find((w) => w.role === "driver"), leg = driver.job?.leg ?? null, truck = await page.evaluate(() => { const d = window.aqua.fleet.drive("pickup"); return { x: d.x, z: d.z, speed: d.speed }; });
      if (last && Math.hypot(truck.x - last.x, truck.z - last.z) > 25) jumps++;
      last = truck;
      if (leg !== null && !legs.has(leg) && (leg !== "out" || driver.job.progress > 0.25)) {
        legs.add(leg);
        const p = await at(driver.id);
        if (leg === "city") { await place(738, -27, 3.6); await step(0.8); await look(game, `${out}/personal-6-central.jpg`, [737.5, p.y + 1.9, -27.2, 731, p.y + 0.7, -34.5], 50); await place(17, -5, 0); await step(0.1); }
        else if (leg === "out") await look(game, `${out}/personal-5-sale.jpg`, [p.x + 8, p.y + 2.6, p.z + 5, p.x, p.y + 0.8, p.z], 50);
      }
      if (legs.size === 3 && leg === null) break;
    }
    const s = await snapshot(), truck = s.travel.vehicles.find((v) => v.id === "pickup");
    assert.deepEqual([...legs], ["out", "city", "back"], "El viaje no se completó");
    assert.equal(jumps, 0, `La camioneta saltó ${jumps} veces`);
    assert.ok(s.moneyCents > before + 100_000, "No vendió la cosecha");
    assert.equal(truck.outWith, null, "La camioneta no volvió");
    assert.ok(await page.evaluate(() => window.aqua.fleet.nearest(23.4, -5.9, 2)), "La camioneta no quedó en su lugar");
    console.log(`Viaje: ida, venta y regreso sin saltos, ${((s.moneyCents - before) / 100).toFixed(0)} pesos más`);
  }

  if (runs("semana")) {
    // Nadie toca nada: solo pasa el tiempo, primero jugando a la velocidad máxima y después durmiendo
    await openFarm(game, { team: ["helper", "technician", "driver", "manager"], edit: (s) => { s.rng = 7; s.crew.workers.forEach((w) => { w.guidedUntil = 0; }); } });
    const start = await snapshot(), kinds = new Map();
    await page.evaluate(() => { window.aqua.sim.on("crew.report", (e) => { (window.kinds ??= []).push(e.kind); }); });
    await place(17, -5.6, 0.6);
    await page.keyboard.press("KeyT"); await page.keyboard.press("KeyT");
    await step(130, 1 / 15);
    await shot("7-primer-dia");
    for (let day = 0; day < 7; day++) await page.evaluate(() => { const { sim } = window.aqua; sim.dispatch("time.sleep", {}); });
    await step(1);
    for (const k of await page.evaluate(() => window.kinds)) kinds.set(k, (kinds.get(k) ?? 0) + 1);
    const end = await snapshot(), alive = end.farm.ponds.map((p) => p.lot?.count ?? 0), gain = (end.moneyCents - start.moneyCents) / 100;
    console.log(`Semana sin jugador: ${(end.date.day - start.date.day)} días, ${gain.toFixed(0)} pesos, peces por estanque ${alive.join(", ")}`);
    console.log([...kinds].map(([k, n]) => `${k} ${n}`).join(", "));
    assert.ok(end.date.day - start.date.day >= 7, "No pasó una semana");
    assert.ok(gain > 0, "La granja perdió dinero");
    assert.equal(end.crew.workers.length, 4, "Alguien renunció");
    assert.ok(end.farm.ponds.every((p) => p.phase !== "ready" || p.lot === null || (p.lot.hunger < 1 && p.lot.count > p.lot.stocked * 0.85)), "Los peces pasaron hambre o murieron");
    await page.keyboard.press("KeyI"); await page.click("[data-focus=tab-crew]"); await shot("8-bitacora");
    await page.keyboard.press("Escape");
  }
  assert.deepEqual(game.problems, [], game.problems.join("\n"));
  console.log("Recorrido del personal completo, sin errores de consola");
} catch (error) {
  await shot("fallo").catch(() => undefined);
  throw error;
} finally { await game.close(); }
