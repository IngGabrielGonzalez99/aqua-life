// Busca lugares donde un vehículo se quede atrapado: maneja sin cuidado desde cientos de puntos de las rutas y luego comprueba que alguna maniobra lo saque.
// Uso: CHROME_PATH=/usr/bin/google-chrome node tools/playtest/traps.mjs carpeta [pie|bicycle|motorcycle|pickup|truck|reefer|livehaul] [cuántos]
import assert from "node:assert/strict";
import { alongRoad, alongSpur, ROAD_LENGTH, SPUR_LENGTH } from "../../apps/web/src/world/route.ts";
import { openGame } from "./browser.mjs";
import { guard } from "./crew-save.mjs";
import { openEmpire, vehicle } from "./empire-save.mjs";

const WHEELS = ["bicycle", "motorcycle", "pickup", "truck", "reefer", "livehaul"], [, , , only, amount = "500"] = process.argv, ids = WHEELS.filter((v) => !only || v === only);
const starts = [];
for (let s = 4; s < ROAD_LENGTH; s += 6) starts.push(alongRoad(s, 0));
for (let s = 4; s < SPUR_LENGTH; s += 6) starts.push(alongSpur(s, 0));
for (let x = 610; x < 742; x += 6) starts.push({ x, z: -30, yaw: Math.PI / 2 }, { x, z: -28, yaw: Math.PI / 2 });
for (const [x, z] of [[658, -45], [658, -60], [658, -75], [680, -75], [702, -75], [702, -60], [702, -45], [625, -20], [635, -18], [630, -45], [624, -40], [638, -48], [24, -1], [20, 0], [16, 5], [30, 0], [309, 290], [306, 296], [311, 300], [308, 303], [313, 292]]) starts.push(...Array.from({ length: 5 }, () => ({ x, z })));

const game = await openGame({ port: 4560 + Math.max(0, WHEELS.indexOf(only)) });
await game.page.click(".cover button"); await game.step(0.3); await guard(game);
await openEmpire(game, { canals: 4, edit: (s) => { s.travel.owned = Object.fromEntries(WHEELS.map((v, i) => [v, vehicle(i % 2 ? "highlands" : "valley")])); } });
await game.step(0.5);
const traps = [];
if (!only || only === "pie") {
  // A pie: camina al azar por todos lados y comprueba que desde ahí se pueda ir a algún lado
  const found = await game.page.evaluate(([starts, amount]) => {
    const { colliders } = window.aqua, out = []; let seed = 11; const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const walk = (at, yaw, metres) => { for (let d = 0; d < metres; d += 0.12) { const next = colliders.move(at.x, at.y, at.z, Math.sin(yaw) * 0.12, Math.cos(yaw) * 0.12); at.x = next.x; at.z = next.z; at.y += (colliders.floorAt(at.x, at.z, at.y) - at.y) * 0.4; } };
    for (let n = 0; n < amount; n++) {
      const from = starts[Math.floor(rand() * starts.length)], free = colliders.push(from.x, from.z, 0.28), at = { x: free.x, z: free.z, y: colliders.floorAt(free.x, free.z) };
      for (let k = 0; k < 12; k++) {
        walk(at, rand() * Math.PI * 2, 1 + rand() * 9);
        let best = 0;
        for (let a = 0; a < 8 && best < 1; a++) { const probe = { ...at }; walk(probe, (a / 8) * Math.PI * 2, 2.4); best = Math.max(best, Math.hypot(probe.x - at.x, probe.z - at.z)); }
        if (best < 1) { out.push({ x: +at.x.toFixed(2), z: +at.z.toFixed(2), y: +at.y.toFixed(2), moved: +best.toFixed(2) }); break; }
      }
    }
    return out;
  }, [starts, Number(amount)]);
  console.log(`pie: ${found.length} atrapados de ${amount}`);
  for (const f of found.slice(0, 14)) console.log("  ", JSON.stringify(f));
  traps.push(...found);
}
for (const id of ids) {
  const found = await game.page.evaluate(([id, starts, amount]) => {
    const { fleet, colliders } = window.aqua, size = { bicycle: [1.75, 0.55], motorcycle: [2, 0.75], pickup: [4.7, 1.85] }[id] ?? [7.2, 2.3], reach = (size[0] - size[1]) / 2, drive = fleet.drive(id), perf = { speed: 1, accel: 1, brake: 1 }, out = [];
    let seed = 7; const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let n = 0; n < amount; n++) {
      const from = starts[Math.floor(rand() * starts.length)];
      // Un comienzo encima de una cerca o del agua no cuenta: ahí no llega nadie
      const yaw = (from.yaw ?? rand() * Math.PI * 2) + (rand() - 0.5) * 1.2 + (rand() < 0.5 ? Math.PI : 0), fits = [reach, 0, -reach].every((k) => { const px = from.x + Math.sin(yaw) * k, pz = from.z + Math.cos(yaw) * k, p = colliders.push(px, pz, size[1] / 2, id); return Math.hypot(p.x - px, p.z - pz) < 0.01 && !colliders.blocksWheels(px, colliders.floorAt(px, pz), pz); });
      if (!fits) { n--; continue; }
      drive.place(from.x, from.z, yaw);
      // Volantazos y acelerador a fondo, a veces en reversa
      for (let k = 0; k < 8; k++) { const input = { throttle: rand() < 0.8 ? 1 : -1, steer: rand() * 2 - 1, handbrake: false }; for (let t = 0; t < 1.6; t += 1 / 30) drive.update(1 / 30, input, perf, "running"); }
      if (![drive.x, drive.y, drive.z, drive.yaw].every(Number.isFinite)) { out.push({ bad: "valor inválido", from }); continue; }
      const at = [drive.x, drive.z, drive.yaw];
      let best = 0;
      // Lo que probaría cualquiera: hacia delante o hacia atrás, con el volante a cada lado, y combinarlos
      for (let k = 0; k < 18 && best < 4; k++) {
        const input = { throttle: k % 2 ? 1 : -1, steer: [0, 1, -1, 1, 0, -1, -1][k % 7], handbrake: false };
        for (let t = 0; t < (k < 6 ? 2.2 : 4.4) && best < 4; t += 1 / 30) { drive.update(1 / 30, input, perf, "running"); best = Math.max(best, Math.hypot(drive.x - at[0], drive.z - at[1])); }
      }
      if (best < 4) out.push({ x: +at[0].toFixed(1), z: +at[1].toFixed(1), yaw: +at[2].toFixed(2), moved: +best.toFixed(1), end: [+drive.x.toFixed(2), +drive.z.toFixed(2), +drive.yaw.toFixed(2)] });
    }
    return out;
  }, [id, starts, Number(amount)]);
  console.log(`${id}: ${found.length} atrapados de ${amount}`);
  for (const f of found.slice(0, 14)) console.log("  ", JSON.stringify(f));
  // Un rincón donde la carrocería entra justa se admite de vez en cuando: para eso está volver al camino
  if (found.length > amount * 0.01) traps.push(...found.map((f) => ({ id, ...f })));
  const pinned = found.sort((a, b) => a.moved - b.moved)[0];
  if (pinned) {
    await game.page.evaluate(([id, at]) => { const { aqua } = window, save = window.structuredClone(aqua.sim.save()); save.state.travel.driving = id; save.state.travel.place = at; save.state.travel.owned[id].fuelL = id === "bicycle" ? 0 : id === "motorcycle" ? 5 : 40; window.localStorage.setItem("aqua-life/partida/principal", JSON.stringify(save)); aqua.sim = null; }, [id, { x: pinned.end[0], z: pinned.end[1], yaw: pinned.end[2] }]);
    await game.reload(); await game.step(0.5);
    await game.page.keyboard.down("KeyW"); await game.step(4.5);
    const prompt = await game.page.textContent(".prompt"); await game.page.keyboard.up("KeyW");
    if (/Atorado/.test(prompt)) {
      await game.page.keyboard.press("KeyF");
      await game.page.waitForFunction(() => window.aqua.mode === "sleep"); await game.page.waitForFunction(() => window.aqua.mode === "play", null, { timeout: 9000 }); await game.step(0.3);
      const from = await game.page.evaluate((v) => { const d = window.aqua.fleet.drive(v); return [d.x, d.z]; }, id);
      await game.page.keyboard.down("KeyW"); await game.step(3); await game.page.keyboard.up("KeyW");
      const moved = await game.page.evaluate(([v, x, z]) => { const d = window.aqua.fleet.drive(v); return Math.hypot(d.x - x, d.z - z); }, [id, ...from]);
      console.log(`  F lo devolvió a ${from.map((n) => n.toFixed(1))} y siguió ${moved.toFixed(1)} m`);
      if (moved < 3) traps.push({ id, regreso: from, moved });
    } else console.log(`  salió solo: ${prompt}`);
  }
}
await game.close();
assert.equal(traps.length, 0, "Hay lugares de donde un vehículo no puede salir");
console.log("Ningún vehículo se queda atrapado");
