// Todas las rutas con cada medio de transporte, por la interfaz real: valle, San Jacinto y La Sierra en los dos sentidos, calles, patios, noche con lluvia y partida retomada a medio camino.
// Uso: CHROME_PATH=/usr/bin/google-chrome node tools/playtest/routes.mjs carpeta [pie|bicycle|motorcycle|pickup|truck|reefer|livehaul|pasaje|choferes]
// Mientras se mueve vigila que nadie se atore, se hunda, flote, salte de lugar o deje la cámara bajo tierra. Los tramos no dependen entre sí.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { HaulRoute } from "../../apps/web/src/crew/haul-route.ts";
import { alongRoad, alongSpur, JUNCTION, ROAD_LENGTH, SPUR_LENGTH } from "../../apps/web/src/world/route.ts";
import { REGIONS } from "../../apps/web/src/world/regions.ts";
import { SIERRA_STOP } from "../../apps/web/src/world/sierra-layout.ts";
import { openGame } from "./browser.mjs";
import { guard } from "./crew-save.mjs";
import { crate, openEmpire, vehicle } from "./empire-save.mjs";
import { pilot } from "./pilot.mjs";
import { planner } from "./plan.mjs";

const WHEELS = ["bicycle", "motorcycle", "pickup", "truck", "reefer", "livehaul"], PARTS = ["pie", ...WHEELS, "pasaje", "choferes"];
const [, , out = "/tmp", only] = process.argv;
await mkdir(out, { recursive: true });
const span = (from, to, at) => { const points = [], step = from < to ? 4 : -4; for (let s = from; step > 0 ? s < to : s > to; s += step) { const p = at(s); points.push([p.x, p.z]); } return points; };
/** Carril derecho de cada tramo. */
const east = (a, b) => span(a, b, (s) => alongRoad(s, -1.5)), west = (a, b) => span(a, b, (s) => alongRoad(s, 1.5));
const up = span(10, SPUR_LENGTH - 6, (s) => alongSpur(s, -1.2)), down = span(SPUR_LENGTH - 6, 10, (s) => alongSpur(s, 1.2));
const LEAVE_VALLEY = [[28, 0.6], [34, 0.8]], ENTER_VALLEY = [[34, 0.2], [27, -1]], ENTER_CITY = [[628, -31.5], [642, -31.8]], LEAVE_CITY = [[642, -28.4], [628, -28.4]], YARD = [309, 290];
const LEGS = {
  "del valle a la ciudad": [...LEAVE_VALLEY, ...east(8, ROAD_LENGTH - 4), ...ENTER_CITY],
  "de la ciudad al valle": [...LEAVE_CITY, ...west(ROAD_LENGTH - 6, 4), ...ENTER_VALLEY],
  "del valle a la sierra": [...LEAVE_VALLEY, ...east(8, JUNCTION - 12), ...up, YARD],
  "de la sierra a la ciudad": [...down, ...east(JUNCTION + 12, ROAD_LENGTH - 4), ...ENTER_CITY],
  "de la ciudad a la sierra": [...LEAVE_CITY, ...west(ROAD_LENGTH - 6, JUNCTION + 12), ...up, YARD],
  "de la sierra al valle": [...down, ...west(JUNCTION - 12, 4), ...ENTER_VALLEY],
};
/** Calle principal hasta la salida a la capital, vuelta a la plaza, patio de la gasolinera, el lote de enfrente y otra vez a la calle. */
const STREETS = [
  [[656, -31.8], [690, -31.8], [720, -31.8], [733, -31.5]], [[728, -28.2], [712, -28.2]], [[702, -44], [702, -66]], [[690, -75.5], [672, -75.5]], [[658, -64], [658, -44]], [[640, -22], [626, -18]], [[628, -40], [634, -46]], [[636, -31.8], [644, -31.8]],
];

async function ride(game, id) {
  const { page, step, snapshot } = game, go = pilot(page), plan = planner(page), faults = [];
  const owned = () => snapshot().then((s) => s.travel.vehicles.find((v) => v.id === id));
  const load = { bicycle: [], motorcycle: [crate("c1", "tilapia", 20)], pickup: [crate("c1", "tilapia", 380)], truck: [crate("c1", "tilapia", 1400)], reefer: [crate("c1", "trout", 1200)], livehaul: [crate("c1", "trout", 500, { form: "live" })] }[id];
  await openEmpire(game, { canals: 2, edit: (s) => {
    s.moneyCents = 40_000_000;
    s.travel.owned = Object.fromEntries(WHEELS.map((v) => [v, vehicle("valley", v === id ? load : [], v === "bicycle" ? { fuelL: 0 } : v === "motorcycle" ? { fuelL: 6 } : v === "pickup" ? { fuelL: 45 } : {})]));
  } });
  await step(0.5);
  const board = async () => {
    // Se acerca por el lado donde este es el más cercano, aunque haya otros estacionados junto
    const at = await page.evaluate((v) => {
      const { fleet, player, rig, colliders } = window.aqua, d = fleet.drive(v), c = Math.cos(d.yaw), s = Math.sin(d.yaw), spots = [];
      for (let a = -5; a <= 5; a += 0.3) for (let b = -2.2; b <= 2.2; b += 0.2) { const x = d.x + c * b + s * a, z = d.z - s * b + c * a, free = colliders.push(x, z, 0.3); if (Math.hypot(free.x - x, free.z - z) < 0.01 && fleet.nearest(x, z, 1.1) === v) spots.push([x, z, Math.hypot(a, b)]); }
      const best = spots.sort((p, q) => p[2] - q[2])[0];
      if (best) { player.place(best[0], best[1], d.yaw); rig.yaw = d.yaw; }
      return { x: d.x, z: d.z, found: spots.length };
    }, id);
    await step(0.3); await page.keyboard.press("KeyE"); await step(0.3);
    assert.equal((await snapshot()).travel.driving, id, `No subió a ${id} en ${JSON.stringify(at)}`);
  };
  const leave = async (where) => { await page.keyboard.press("KeyE"); await step(0.3); assert.equal((await snapshot()).travel.driving, null, `No bajó de ${id} ${where}`); };
  const travel = async (name, points, { from = null } = {}) => {
    const trip = await go(points, { id }), line = `${id} ${name}${from ?? ""}: ${trip.seconds} s, máxima ${trip.top} km/h, ${trip.metres} m, ${trip.backs} maniobras`;
    console.log(line, trip.faults.length > 0 ? JSON.stringify(trip.faults) : "");
    if (trip.left > 5) { faults.push(`${name}: se quedó a ${trip.left} m, en ${trip.x}, ${trip.z}`); await game.shot(`${out}/rutas-${id}-atorado-${faults.length}.jpg`); }
    faults.push(...trip.faults.map((f) => `${name}: ${f}`));
    return trip;
  };
  const wait = (hour) => page.evaluate((h) => { const { sim } = window.aqua; while (sim.snapshot().date.hour !== h) sim.advance(5); }, hour);
  const legs = Object.entries(LEGS);
  /** Sale del lugar donde está estacionado, con las maniobras que haga falta, y toma el camino. */
  const takeOff = async (name, points) => {
    const [[x, z], [nx, nz]] = points, goal = [x, z, Math.atan2(nx - x, nz - z)], way = await plan(id, goal, { margin: 0.35 }) ?? await plan(id, goal, { margin: 0.12 }) ?? await plan(id, goal, { margin: 0 });
    if (!way) { faults.push(`${name}: no hay cómo salir`); return; }
    if (way.swaps > 3) faults.push(`${name}: para salir hay que cambiar de marcha ${way.swaps} veces`);
    if (way.points.length > 2) await travel(`${name}, salida con ${way.swaps} cambios`, way.points);
  };
  /** En el valle los camiones no dan la vuelta en la vereda: se meten en reversa a su lugar, con los otros ya estacionados. */
  const park = async () => {
    if (!id.match(/truck|reefer|livehaul/)) return;
    const spot = REGIONS.valley.homes[id], goal = [spot.x, spot.z, spot.yaw], way = await plan(id, goal, { margin: 0.2 }) ?? await plan(id, goal, { margin: 0.05 });
    if (!way) { faults.push("no cabe en su lugar del valle"); return; }
    if (way.swaps > 3) faults.push(`para estacionarse en el valle hay que cambiar de marcha ${way.swaps} veces`);
    await travel(`se estaciona en el valle con ${way.swaps} cambios`, way.points);
  };
  const run = async ([name, points]) => { await board(); await takeOff(name, points); await travel(name, points); await leave(name); };

  await run(legs[0]);
  await game.shot(`${out}/rutas-${id}-ciudad.jpg`);
  await board();
  for (const [i, part] of STREETS.entries()) { await takeOff(`por las calles, tramo ${i + 1}`, part); await travel(`por las calles, tramo ${i + 1}`, part); }
  await leave("en la calle");
  await wait(21);
  // A medio camino, de noche, se cierra el juego y se retoma
  await board();
  const home = legs[1][1], half = Math.floor(home.length / 2);
  await takeOff("de la ciudad al valle", home);
  await travel("de la ciudad al valle, primera mitad de noche", home.slice(0, half));
  await game.shot(`${out}/rutas-${id}-noche.jpg`);
  const before = await owned();
  await page.evaluate(() => { window.aqua.rescue(); });
  await page.waitForTimeout(300);
  await game.reload(); await step(0.5);
  const after = await page.evaluate((v) => { const d = window.aqua.fleet.drive(v); return { driving: window.aqua.sim.snapshot().travel.driving, x: d.x, z: d.z }; }, id);
  if (after.driving !== id || Math.hypot(after.x - home[half - 1][0], after.z - home[half - 1][1]) > 6) faults.push(`al retomar la partida apareció en otro lado: ${JSON.stringify([before?.at, after])}`);
  await travel("de la ciudad al valle, retomada", home.slice(half)); await park(); await leave("en el valle");
  await run(legs[2]);
  await game.shot(`${out}/rutas-${id}-sierra.jpg`);
  // Desde su lugar en el patio de la sierra, con los demás vehículos guardados ahí
  await page.evaluate(() => { const s = window.structuredClone(window.aqua.sim.save()); for (const v of Object.values(s.state.travel.owned)) { v.at = null; v.base = "highlands"; } window.localStorage.setItem("aqua-life/partida/principal", JSON.stringify(s)); window.aqua.sim = null; });
  await game.reload(); await step(0.5);
  for (const leg of legs.slice(3)) await run(leg);
  await game.shot(`${out}/rutas-${id}-regreso.jpg`);
  return faults;
}

async function walk(game) {
  const { page, step } = game, faults = [], go = pilot(page);
  await openEmpire(game, { canals: 2 });
  await step(0.5);
  await game.place(28, 0.6, Math.PI / 2);
  for (const [name, points] of Object.entries(LEGS)) {
    const [x, z] = points[0]; await game.place(x, z, 0); await step(1);
    const trip = await go(points, { id: null });
    console.log(`a pie ${name}: ${trip.seconds} s, ${trip.metres} m`, trip.faults.length > 0 ? JSON.stringify(trip.faults) : "");
    if (trip.left > 5) faults.push(`a pie ${name}: se quedó a ${trip.left} m, en ${trip.x}, ${trip.z}`);
    faults.push(...trip.faults.map((f) => `a pie ${name}: ${f}`));
  }
  await game.place(655, -31.8, 0); await step(1);
  await go(STREETS.flat(), { id: null }).then((t) => { console.log(`a pie por las calles: ${t.seconds} s`); faults.push(...t.faults.map((f) => `a pie por las calles: ${f}`)); });
  return faults;
}

async function passenger(game) {
  const { page, step, snapshot } = game, faults = [];
  await openEmpire(game, { canals: 2, edit: (s) => { s.moneyCents = 40_000_000; } });
  await step(0.5);
  const stops = await page.evaluate(() => ({ city: window.aqua.spots.bus }));
  assert.ok(stops.city, "No hay parada en la ciudad");
  const free = async () => { await page.waitForFunction(() => window.aqua.mode === "play", null, { timeout: 20_000 }); await step(0.4); };
  // Cada parada lleva a las otras dos: la primera con E, la segunda con F
  const STOPS = { valley: { x: 45.2, z: 4.6 }, city: stops.city, highlands: SIERRA_STOP };
  for (const [from, key, to] of [["valley", "KeyE", "city"], ["city", "KeyE", "valley"], ["valley", "KeyF", "highlands"], ["highlands", "KeyE", "city"], ["city", "KeyF", "highlands"], ["highlands", "KeyF", "valley"]]) {
    await page.evaluate(() => { const { sim } = window.aqua; while (sim.snapshot().date.hour < 9 || sim.snapshot().date.hour > 15) sim.advance(5); });
    await game.place(STOPS[from].x, STOPS[from].z - 1.4, 0); await step(0.4);
    await page.keyboard.press(key);
    await page.waitForFunction(() => window.aqua.mode === "sleep", null, { timeout: 3000 }).catch(() => { throw new Error(`El autobús de ${from} a ${to} no salió: ${JSON.stringify(faults)}`); });
    await free();
    const at = await page.evaluate(() => { const { position } = window.aqua.player, p = window.aqua.colliders.push(position.x, position.z, 0.28); return { x: position.x, z: position.z, y: position.y, floor: window.aqua.colliders.floorAt(position.x, position.z, position.y + 0.3), stuck: Math.hypot(p.x - position.x, p.z - position.z) }; });
    if (Math.hypot(at.x - STOPS[to].x, at.z - STOPS[to].z) > 8 || at.stuck > 0.05 || Math.abs(at.y - at.floor) > 0.2) faults.push(`autobús de ${from} a ${to}: bajó mal, ${JSON.stringify(at)}`);
    // Al bajar puede caminar
    const start = at; await page.keyboard.down("KeyW"); await step(1.5); await page.keyboard.up("KeyW");
    const moved = await page.evaluate(([x, z]) => Math.hypot(window.aqua.player.position.x - x, window.aqua.player.position.z - z), [start.x, start.z]);
    if (moved < 0.8) faults.push(`autobús de ${from} a ${to}: al bajar solo avanzó ${moved.toFixed(1)} m`);
    console.log(`autobús de ${from} a ${to}: bien`);
  }
  assert.equal((await snapshot()).travel.driving, null);
  // A la capital con los tres camiones, y de ahí de regreso a la calle
  for (const [id, load] of [["truck", crate("c1", "trout", 600)], ["reefer", crate("c1", "trout", 500)], ["livehaul", crate("c1", "trout", 200, { form: "live" })], ["pickup", crate("c1", "tilapia", 200)]]) {
    await openEmpire(game, { canals: 2, edit: (s) => { s.totalMinutes = 1440 * 60 + 8 * 60; s.travel.owned = { [id]: vehicle("valley", [load], { fuelL: id === "pickup" ? 45 : 130 }) }; s.travel.driving = id; s.travel.place = { x: 726, z: -31.8, yaw: Math.PI / 2 }; } });
    await step(0.5);
    await pilot(page)([[728, -31.8], [732.5, -31.6]], { id });
    const hint = await page.textContent(".prompt");
    if (id === "pickup") { if (!/solo llegan los camiones/.test(hint)) faults.push(`capital con camioneta: dice «${hint}»`); continue; }
    if (!/Salir a la capital/.test(hint)) { faults.push(`capital con ${id}: dice «${hint}»`); continue; }
    const before = await snapshot();
    await page.keyboard.press("KeyF"); await page.click("[data-focus=go-capital]", { timeout: 5000 }); await free();
    const after = await snapshot();
    if (after.moneyCents <= before.moneyCents || after.travel.driving !== id) faults.push(`capital con ${id}: volvió mal, ${JSON.stringify([after.moneyCents - before.moneyCents, after.travel.driving])}`);
    const way = await planner(page)(id, [728, -28.2, -Math.PI / 2], { margin: 0.2 }), out = way && await pilot(page)([...way.points], { id }), back = out && await pilot(page)([[722, -28.2], [700, -28.2], [660, -28.2]], { id });
    if (!back || back.left > 5 || out.faults.length + back.faults.length > 0) faults.push(`capital con ${id}: al volver no pudo seguir, ${JSON.stringify([out, back])}`);
    console.log(`capital con ${id}: bien`);
  }
  return faults;
}

/** Las rutas de los choferes, medidas contra lo que de verdad estorba: no deben atravesar nada, ni con los demás vehículos guardados. */
async function drivers(game) {
  const faults = [];
  for (const region of ["valley", "highlands"]) {
    await openEmpire(game, { canals: 2, edit: (s) => { s.travel.owned = Object.fromEntries(WHEELS.map((v) => [v, vehicle(region)])); } });
    await game.step(0.5);
    for (const id of WHEELS.slice(2)) for (const detour of [false, true]) {
      const route = new HaulRoute(REGIONS[region].homes[id], region, detour, false), points = ["out", "back"].flatMap((leg) => Array.from({ length: 3001 }, (_, i) => { const p = route.at(leg, i / 3000); return [leg, p.x, p.z, p.yaw]; }));
      const worst = await game.page.evaluate(([list, v]) => {
        const { colliders } = window.aqua, [length, width] = v === "pickup" ? [4.7, 1.85] : [7.2, 2.3], reach = (length - width) / 2;
        let out = { depth: 0 };
        for (const [leg, x, z, yaw] of list) for (const k of [reach, 0, -reach]) { const px = x + Math.sin(yaw) * k, pz = z + Math.cos(yaw) * k, p = colliders.push(px, pz, width / 2 - 0.1, v), depth = colliders.blocksWheels(px, colliders.floorAt(px, pz), pz) ? 9 : Math.hypot(p.x - px, p.z - pz); if (depth > out.depth) out = { depth: +depth.toFixed(2), leg, x: Math.round(px), z: Math.round(pz) }; }
        return out;
      }, [points, id]);
      if (worst.depth > 0.2) faults.push(`chofer con ${id} desde ${region}${detour ? " pasando por la otra granja" : ""}: ${JSON.stringify(worst)}`);
    }
  }
  console.log("choferes: 16 rutas revisadas");
  return faults;
}

const chosen = PARTS.filter((p) => !only || only === p), found = [];
for (const part of chosen) {
  const game = await openGame({ port: 4520 + PARTS.indexOf(part) });
  try {
    await game.page.click(".cover button"); await game.step(0.3); await guard(game);
    found.push(...(part === "pie" ? await walk(game) : part === "choferes" ? await drivers(game) : part === "pasaje" ? await passenger(game) : await ride(game, part)));
    found.push(...game.problems.map((p) => `consola: ${p}`));
  } catch (e) { await game.shot(`${out}/rutas-${part}-fallo.jpg`).catch(() => undefined); throw e; } finally { await game.close(); }
}
assert.deepEqual(found, [], "Hay fallas en las rutas");
console.log("Rutas sin fallas");
