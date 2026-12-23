// Escaleras, porches, muelles y tarimas: se sube a pie a cada uno y nadie se mete debajo.
// Uso: CHROME_PATH=/usr/bin/google-chrome node tools/playtest/steps.mjs carpeta
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fromLocal } from "../../apps/web/src/world/buildings.ts";
import { HOUSE } from "../../apps/web/src/world/heightfield.ts";
import { CABIN, PIER } from "../../apps/web/src/world/sierra-layout.ts";
import { openGame } from "./browser.mjs";

const [, , out = "/tmp"] = process.argv;
await mkdir(out, { recursive: true });
const game = await openGame({ port: 4570 }), { page, step, place } = game;
const at = () => page.evaluate(() => { const { x, y, z } = window.aqua.player.position; return { x, y, z, floor: window.aqua.colliders.floorAt(x, z) }; });

/** Camina hacia un punto desde muchos lados, andando y corriendo. Devuelve cuántas veces quedó bajo una tarima y cuántas llegó. */
const approach = (goal, reach, spots) => page.evaluate(([to, r, list]) => {
  const { player, colliders } = window.aqua, result = { arrived: 0, tried: 0, under: 0, stuck: [] };
  for (const running of [false, true]) for (const [x, z] of list) {
    if (!colliders.isOpen(x, z, 0.28)) continue;
    player.place(x, z, 0); result.tried++;
    let there = false;
    for (let t = 0; t < 8 && !there; t += 1 / 60) {
      const { position: p } = player;
      player.update(1 / 60, Math.atan2(to.x - p.x, to.z - p.z), running);
      const deck = colliders.platformAt(p.x, p.z);
      if (deck && p.y < deck.top - 0.62 && deck.top - colliders.floorAt(p.x, p.z, p.y) < 1.9) result.under++;
      there = Math.hypot(to.x - p.x, to.z - p.z) < r;
    }
    if (there) result.arrived++; else result.stuck.push([x.toFixed(1), z.toFixed(1)]);
  }
  return result;
}, [goal, reach, spots]);
const fan = (base, from, to, rows) => rows.flatMap((lz) => Array.from({ length: 9 }, (_, i) => { const p = fromLocal(base, from + (i / 8) * (to - from), lz); return [p.x, p.z]; }));

try {
  await page.click(".cover button"); await step(0.3);

  // La casa, con el teclado: de la orilla a la puerta, y de regreso
  const start = fromLocal(HOUSE, -0.9, 7), door = fromLocal(HOUSE, -0.4, 3);
  await place(start.x, start.z, HOUSE.yaw + Math.PI); await step(0.2);
  await page.keyboard.down("KeyW"); await step(1.2); await game.shot(`${out}/escalones-1.jpg`); await step(2.4); await page.keyboard.up("KeyW"); await step(0.6);
  const top = await at();
  assert.ok(Math.hypot(top.x - door.x, top.z - door.z) < 1, "No llegó a la puerta con W");
  assert.ok(Math.abs(top.y - top.floor) < 0.02, "No pisa el porche");
  assert.match(await page.textContent(".prompt"), /Dormir/); await game.shot(`${out}/escalones-2.jpg`);
  await page.keyboard.down("KeyS"); await step(3.5); await page.keyboard.up("KeyS"); await step(0.5);
  const down = await at(); assert.ok(down.y < 0.5 && Math.abs(down.y - down.floor) < 0.02, "No bajó del porche");

  // Desde el frente se llega siempre; desde los lados, nadie acaba bajo las tablas
  const front = await approach(door, 0.6, fan(HOUSE, -1.1, 0.7, [5.6, 5.9]));
  assert.equal(front.arrived, front.tried, `No sube la escalera desde ${JSON.stringify(front.stuck)}`); assert.ok(front.tried > 10);
  const around = await approach(door, 0.6, fan(HOUSE, -4.4, 4.4, [1, 3, 5, 7]));
  assert.equal(front.under + around.under, 0, "Se metió debajo del porche");
  const cabin = await approach(fromLocal(CABIN, -0.2, 3.1), 0.6, fan(CABIN, -1.2, 1.2, [5, 6]));
  assert.equal(cabin.under, 0); assert.equal(cabin.arrived, cabin.tried, `No sube al porche de la cabaña desde ${JSON.stringify(cabin.stuck)}`);
  const pier = await approach({ x: PIER.x + PIER.length - 1, z: PIER.z }, 0.5, [-0.5, 0, 0.5].map((k) => [PIER.x - 3, PIER.z + k]));
  assert.equal(pier.arrived, pier.tried, "No se llega a la punta del muelle de la laguna"); assert.ok(pier.tried > 0);

  // A cada tarima se sube por algún lado, salvo las que siguen a otra
  const unreachable = await page.evaluate(() => {
    const { player, colliders } = window.aqua, all = colliders.platforms, missed = [];
    for (const f of all) {
      const c = Math.cos(f.yaw), s = Math.sin(f.yaw); let tried = 0, on = false;
      for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const t of [-0.6, 0, 0.6]) {
        const lx = sx ? sx * (f.halfX + 1.3) : t * f.halfX, lz = sz ? sz * (f.halfZ + 1.3) : t * f.halfZ, x = f.x + lx * c + lz * s, z = f.z - lx * s + lz * c, yaw = Math.atan2(-(sx * c + sz * s), sx * s - sz * c);
        if (on || !colliders.isOpen(x, z, 0.28)) continue;
        tried++; player.place(x, z, yaw);
        for (let i = 0; i < 240 && !on; i++) { player.update(1 / 60, yaw, false); on = colliders.platformAt(player.position.x, player.position.z) === f && Math.abs(player.position.y - f.top) < 0.1; }
      }
      if (tried > 0 && !on) missed.push([f.x.toFixed(1), f.z.toFixed(1)]);
    }
    return missed;
  });
  assert.deepEqual(unreachable, [], "Hay tarimas a las que no se puede subir");
  assert.deepEqual(game.problems, []);
  console.log(`Escaleras y muelles bien: casa ${front.arrived}/${front.tried}, cabaña ${cabin.arrived}/${cabin.tried}, muelle ${pier.arrived}/${pier.tried}, alrededor ${around.arrived}/${around.tried} sin meterse debajo`);
} catch (error) { await game.shot(`${out}/escalones-falla.jpg`).catch(() => undefined); throw error; } finally { await game.close(); }
