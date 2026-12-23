// El viaje completo con la interfaz real y al volante: ir a San Jacinto en bicicleta, comprar, volver cargado, estrenar moto y camioneta, vender la cosecha y retomar la partida a medio camino.
// Uso: CHROME_PATH=/usr/bin/google-chrome node tools/playtest/city.mjs [carpeta de capturas] [bici|moto|camioneta|ciudad|apuros]
// Los cinco tramos no dependen entre sí: se pueden correr al mismo tiempo, cada uno con su nombre.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { build } from "esbuild";
import { openGame } from "./browser.mjs";

const [, , out, only] = process.argv, PARTS = ["bici", "moto", "camioneta", "ciudad", "apuros"], runs = (part) => !only || only === part;
if (out) await mkdir(out, { recursive: true });
// El camino es el mismo del juego: se compila su módulo para que el conductor lo siga
const bundled = await build({ stdin: { contents: 'export { ROAD, ROAD_LENGTH, alongRoad } from "./apps/web/src/world/route.ts";', resolveDir: process.cwd() }, bundle: true, format: "esm", write: false });
const { ROAD_LENGTH, alongRoad } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`);
const lane = (toCity) => { const points = []; for (let s = 6; s < ROAD_LENGTH - 4; s += 4) { const p = alongRoad(s, toCity ? -1.5 : 1.5); points.push([p.x, p.z]); } return toCity ? points : points.reverse(); };

const game = await openGame({ port: 4395 + Math.max(0, PARTS.indexOf(only)) });
const { page, step, snapshot, place } = game;
const shot = async (name) => { if (out) await game.shot(`${out}/ciudad-${name}.jpg`); };
const vehicle = async (id) => (await snapshot()).travel.vehicles.find((v) => v.id === id);
const press = async (key) => { await page.keyboard.press(key); await step(0.15); };
const click = async (focus) => { await page.click(`[data-focus="${focus}"]`, { timeout: 5000 }); };

/** Maneja con las teclas por los puntos dados y se detiene en el último. Devuelve lo que tardó y el peor golpe. */
const drive = (points, stop = true, limit = 400) => page.evaluate(([path, brake, most]) => {
  const { aqua } = window, held = new Set(), key = (code, down) => { if (held.has(code) === down) return; if (down) held.add(code); else held.delete(code); window.dispatchEvent(new window.KeyboardEvent(down ? "keydown" : "keyup", { code })); };
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  let at = 0, seconds = 0, last = aqua.player.position.clone(), speed = 0, top = 0, still = 0;
  for (; seconds < most; seconds += 1 / 30) {
    const { x, z } = aqua.player.position, ahead = 4 + speed * 0.5;
    while (at < path.length - 1 && Math.hypot(path[at][0] - x, path[at][1] - z) < ahead) at++;
    const [gx, gz] = path[at], turn = wrap(Math.atan2(gx - x, gz - z) - aqua.player.facing), end = path.at(-1), left = Math.hypot(end[0] - x, end[1] - z);
    let bend = 0;
    for (let k = at; k < Math.min(path.length - 2, at + 7); k++) bend = Math.max(bend, Math.abs(wrap(Math.atan2(path[k + 2][0] - path[k + 1][0], path[k + 2][1] - path[k + 1][1]) - Math.atan2(path[k + 1][0] - path[k][0], path[k + 1][1] - path[k][1]))) / 4);
    const safe = Math.min(Math.sqrt(4 / Math.max(0.004, bend)), brake ? Math.sqrt(2 * 3 * Math.max(0, left - 1.2)) + 0.6 : 99);
    if (brake && left < 2.2) { key("KeyW", false); key("KeyA", false); key("KeyD", false); key("Space", true); if (speed < 0.1) break; }
    else { key("KeyW", speed < safe); key("KeyS", speed > safe * 1.15); key("KeyA", turn > 0.05); key("KeyD", turn < -0.05); if (!brake && at === path.length - 1 && left < ahead) break; }
    aqua.update(1 / 30);
    speed = aqua.player.position.distanceTo(last) * 30; last = aqua.player.position.clone(); top = Math.max(top, speed);
    still = speed < 0.05 ? still + 1 / 30 : 0;
    if (still > 6) break;
  }
  if (brake) for (const code of [...held]) key(code, false);
  return { seconds: Math.round(seconds), top: Math.round(top * 3.6), x: +aqua.player.position.x.toFixed(1), z: +aqua.player.position.z.toFixed(1), left: Math.round(Math.hypot(path.at(-1)[0] - aqua.player.position.x, path.at(-1)[1] - aqua.player.position.z)), held: [...held] };
}, [points, stop, limit]);
const arrived = (trip, where) => { console.log(where, JSON.stringify(trip)); assert.ok(trip.left < 4, `No llegó: ${where}`); };
const CRATES = "[{ id: 'crate-9', speciesId: 'tilapia', kg: 110, avgG: 520, freshness: 1, sick: false }]", PICKUP = "s.moneyCents = 500000; s.travel.owned.pickup = { fuelL: 4, condition: 0.8, km: 120, at: null, base: "valley", cargo: { sacks: 0, gear: {}, crates: [], fry: null } }";
/** Prepara la partida guardada y la continúa. */
const edit = async (change) => {
  await page.evaluate((text) => { const save = window.structuredClone(window.aqua.sim.save()); new Function("s", text)(save.state); window.localStorage.setItem("aqua-life/partida/principal", JSON.stringify(save)); window.aqua.sim = null; }, change);
  await game.reload();
  await step(0.3);
};
const board = async (id) => { const v = await vehicle(id), side = id === "pickup" ? 1.6 : 0.9, at = v.at ?? HOME_AT[id]; await place(at.x + Math.cos(at.yaw) * side, at.z - Math.sin(at.yaw) * side, at.yaw); await step(0.2); await press("KeyE"); assert.equal((await snapshot()).travel.driving, id, `No subió a ${id}`); };
const HOME_AT = { bicycle: { x: 17.6, z: -7.7, yaw: 0.5 }, motorcycle: { x: 19.6, z: -7.3, yaw: 0.45 }, pickup: { x: 23.4, z: -5.9, yaw: 0.2 } };
const YARD_OUT = [[21, -2], [27, 0.5], [34, 0.8]], FRONT = [[628, -31.5], [642, -31.8], [656, -27.6]], HOME = [[40, 0.6], [30, 0.4], [24, -4]];

try {
  await page.addInitScript(() => { window.addEventListener("pagehide", (e) => { if (window.aqua?.sim === null) e.stopImmediatePropagation(); }, true); });
  await page.click(".cover button");
  await step(0.5);
  if (runs("bici")) {
  await edit("s.moneyCents = 120000; s.log = { tilapia: { count: 3, bestKg: 0.6 } };");

  // Ida en bicicleta
  await place(18.8, -7.9, -1.5);
  await step(0.4);
  await shot("01-patio");
  await press("KeyE");
  assert.equal((await snapshot()).travel.driving, "bicycle", "No montó la bicicleta");
  await step(0.5);
  await shot("02-montado");
  const outbound = [...YARD_OUT, ...lane(true)];
  await drive(outbound.slice(0, 45), false);
  await shot("03-camino");
  arrived(await drive([...outbound.slice(45), ...FRONT]), "bicicleta a la ciudad");
  assert.equal((await snapshot()).travel.visitedCity, true);
  await shot("04-llegada");
  await press("KeyE");
  assert.equal((await snapshot()).travel.driving, null, "No bajó");

  // La carga limita de verdad: en bicicleta cabe un costal
  await place(657, -23.4, Math.PI * 0 + 0);
  await step(0.6);
  await shot("05-forrajera");
  await press("KeyE");
  await shot("06-comprar-alimento");
  assert.equal(await page.isDisabled('[data-focus="more-sacks"]'), true, "La bicicleta aceptó más de un costal");
  await click("buy-sacks");
  assert.equal((await vehicle("bicycle")).cargo.sacks, 1);
  await page.keyboard.press("Escape");
  await step(0.3);
  await place(656, -26.4, 3.1);
  await step(0.2);
  await press("KeyC");
  await shot("07-hoja-de-carga");
  await page.keyboard.press("Escape");
  await board("bicycle");
  arrived(await drive([[650, -28], [640, -28.6], ...lane(false), ...HOME]), "bicicleta de regreso");
  await press("KeyC");
  await click("un-feed");
  assert.equal((await snapshot()).farm.storeKg, 25, "No descargó en la bodega");
  await page.keyboard.press("Escape");
  await press("KeyE");
  await page.keyboard.press("KeyI");
  await click("tab-map").catch(() => page.click("text=Mapa"));
  await shot("08-mapa");
  await page.keyboard.press("Escape");

  }

  // Motocicleta: se compra en Robles, tras llegar en autobús
  if (runs("moto")) {
  await edit("s.moneyCents = 2200000;");
  await place(45.2, 3.2, 0);
  await step(0.4);
  await shot("09-parada");
  await page.keyboard.press("KeyE");
  await page.waitForFunction(() => window.aqua.mode === "sleep");
  await page.waitForFunction(() => window.aqua.mode === "play", null, { timeout: 15_000 });
  assert.ok(await page.evaluate(() => window.aqua.player.position.x > 600), "El autobús no llegó");
  await step(0.3);
  await shot("10-autobus");
  await page.evaluate(() => { const { sim } = window.aqua; while (sim.snapshot().date.hour < 9) sim.advance(5); });
  const dealer = await page.evaluate(() => { const d = window.aqua.spots.shops.dealer; return [d.x, d.z]; });
  await place(dealer[0], dealer[1], Math.PI);
  await step(0.5);
  await shot("11-agencia");
  await press("KeyE");
  await shot("12-comprar-vehiculo");
  await click("buy-motorcycle");
  await click("buy-pickup");
  await page.keyboard.press("Escape");
  await step(0.5);
  assert.ok(await vehicle("motorcycle") && await vehicle("pickup"), "No compró los vehículos");
  await shot("13-entregadas");
  await board("motorcycle");
  const before = await vehicle("motorcycle");
  await drive([[640, -36], [632, -32], [622, -29], ...lane(false).slice(0, 60)], false);
  await shot("14-moto");
  arrived(await drive([...lane(false).slice(60), ...HOME]), "moto al valle");
  const after = await vehicle("motorcycle");
  assert.ok(after.fuelL < before.fuelL && after.condition < before.condition, "Manejar no gastó");
  await press("KeyE");

  }

  // Camioneta con la cosecha entera
  if (runs("camioneta")) {
  await edit(`${PICKUP}; s.farm.crates = ${CRATES};`);
  await board("pickup");
  await press("KeyC");
  await click("up-tilapia");
  await shot("15-subir-cosecha");
  assert.ok((await vehicle("pickup")).cargoKg > 100, "No subió la cosecha");
  await page.keyboard.press("Escape");
  await step(0.3);
  await shot("16-camioneta-cargada");
  await drive([...YARD_OUT, ...lane(true).slice(0, 80)], false);
  await shot("17-carretera");
  // Se guarda a medio camino y se retoma manejando
  await press("Escape");
  await page.click("text=Guardar");
  const midway = await page.evaluate(() => window.aqua.player.position.x);
  await game.reload();
  await step(0.3);
  assert.equal((await snapshot()).travel.driving, "pickup", "No se retomó al volante");
  assert.ok(Math.abs((await page.evaluate(() => window.aqua.player.position.x)) - midway) < 3, "No se retomó donde iba");
  const near = lane(true), from = near.findIndex((p) => p[0] > midway + 4), pump = await page.evaluate(() => { const d = window.aqua.spots.shops.fuel; return [d.x, d.z]; });
  arrived(await drive([...near.slice(from), [622, -31], [pump[0] + 3.5, pump[1] - 5]]), "camioneta a la gasolinera");
  await press("KeyF");
  await shot("18-gasolinera");
  await click("l-full");
  await click("fill");
  assert.ok((await vehicle("pickup")).fuelL > 40, "No llenó el tanque");
  await page.keyboard.press("Escape");
  // Sale de reversa, girando hacia la calle
  await page.keyboard.down("KeyS"); await page.keyboard.down("KeyD"); await step(3.2); await page.keyboard.up("KeyD"); await page.keyboard.up("KeyS");
  arrived(await drive([[642, -31.8], [670, -31.8], [690, -27.8]]), "camioneta a la pescadería");
  await press("KeyE");
  const fish = await page.evaluate(() => { const d = window.aqua.spots.shops.fish; return [d.x, d.z]; });
  await place(fish[0], fish[1], 0);
  await step(0.4);
  await press("KeyE");
  await shot("19-pescaderia");
  const money = (await snapshot()).moneyCents;
  await click("sell-pickup");
  assert.ok((await snapshot()).moneyCents > money + 200_000, "La ciudad no pagó la cosecha");
  await page.keyboard.press("Escape");
  }

  // La ciudad de día y de noche
  if (runs("ciudad")) {
  await edit(`${PICKUP}; s.travel.owned.pickup.at = { x: 690, z: -33.4, yaw: -1.57 }; s.travel.visitedCity = true;`);
  await place(680, -46, 0.4);
  await step(3);
  await shot("20-plaza");
  await page.keyboard.press("KeyI");
  await page.click("text=Vehículos");
  await shot("21-libreta-vehiculos");
  await page.keyboard.press("Escape");
  await page.evaluate(() => { const { sim } = window.aqua; while (sim.snapshot().date.hour !== 20) sim.advance(5); });
  await board("pickup");
  await step(1.5);
  await shot("22-noche-ciudad");
  await drive([[670, -33], [640, -31.6], [622, -30], ...lane(false).slice(0, 40)], false);
  await shot("23-noche-carretera");
  await drive(lane(false).slice(40, 44));
  }
  // Lo que sale mal: motor gastado, tanque vacío, grúa, taller y equipo pesado
  if (runs("apuros")) {
  await edit(`${PICKUP}; Object.assign(s.travel.owned.pickup, { fuelL: 0.35, condition: 0.2 }); s.travel.visitedCity = true;`);
  await page.evaluate(() => { window.stalls = 0; window.aqua.sim.on("vehicle.stalled", () => { window.stalls++; }); });
  await board("pickup");
  const trip = await drive([...YARD_OUT, ...lane(true)], true, 60);
  console.log("sin gasolina", JSON.stringify(trip), "apagones", await page.evaluate(() => window.stalls));
  assert.equal((await vehicle("pickup")).fuelL, 0, "No se acabó el combustible");
  assert.ok(trip.left > 250, "Sin combustible solo se puede empujar despacio");
  await shot("30-sin-gasolina");
  await page.keyboard.press("KeyI");
  await page.click("text=Vehículos");
  await click("tow-pickup");
  await page.waitForFunction(() => window.aqua.mode === "play", null, { timeout: 15_000 });
  await step(0.4);
  const towed = await snapshot();
  assert.equal(towed.travel.driving, null);
  assert.equal(towed.moneyCents, 500_000 - 22_000, "La grúa no cobró");
  assert.ok((await vehicle("pickup")).fuelL >= 1.5 && (await vehicle("pickup")).at === null, "La grúa no la trajo");
  await shot("31-de-vuelta");
  await edit("s.travel.owned.pickup.at = { x: 627, z: -46, yaw: 3.1 }; s.moneyCents = 900000;");
  await page.evaluate(() => { const { sim } = window.aqua; while (sim.snapshot().date.hour < 9) sim.advance(5); });
  await place(621, -57, Math.PI);
  await step(0.4);
  await press("KeyE");
  await shot("32-taller");
  await click("service");
  assert.equal((await vehicle("pickup")).condition, 1, "El servicio no la reparó");
  await page.keyboard.press("Escape");
  await edit("s.travel.owned.pickup.at = { x: 670, z: -27.8, yaw: 1.57 };");
  const gear = await page.evaluate(() => { const d = window.aqua.spots.shops.gear; return [d.x, d.z]; });
  await place(gear[0], gear[1], 0);
  await step(0.4);
  await shot("33-ferreteria");
  await press("KeyE");
  await shot("34-comprar-equipo");
  const heavy = page.locator("[data-focus=buy-aerator_paddle], .row.item:has-text(\"Aireador\") button").first();
  await heavy.click();
  assert.ok((await vehicle("pickup")).cargoKg > 0, "El equipo pesado no subió a la camioneta");
  await page.keyboard.press("Escape");
  await step(0.3);
  await place(668, -26, 2.6);
  await step(0.4);
  await shot("35-equipo-cargado");
  }
  assert.deepEqual(game.problems, [], "Hubo avisos en la consola");
  console.log("Viajes completos");
} catch (error) {
  console.log("Falló:", error.message);
  await shot("fallo").catch(() => undefined);
  console.log(JSON.stringify((await snapshot()).travel), await page.evaluate(() => [window.aqua.mode, window.aqua.player.position]), game.problems.slice(0, 5));
  throw error;
} finally {
  await game.close();
}
