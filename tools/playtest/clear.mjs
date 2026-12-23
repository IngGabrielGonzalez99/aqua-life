// Nada de lo que se dibuja estorba en la carretera ni en la terracería: revisa la escena pieza por pieza, tenga choque o no.
// Uso: CHROME_PATH=/usr/bin/google-chrome node tools/playtest/clear.mjs carpeta
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { ROAD, SPUR } from "../../apps/web/src/world/route.ts";
import { openGame } from "./browser.mjs";

const [, , out = "/tmp"] = process.argv;
await mkdir(out, { recursive: true });
const game = await openGame({ port: 4585 }), { page, step, place, shot } = game;
/** x, z, altura y medio ancho libre de cada tramo. */
const lane = [...ROAD.map((p) => [p.x, p.z, p.y, 2.2]), ...SPUR.map((p) => [p.x, p.z, p.y, 1.7])];

try {
  await page.click(".cover button"); await step(0.5);
  const blocking = await page.evaluate((points) => {
    const cells = new Map(), key = (x, z) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`, found = [], { scene } = window.aqua.stage;
    for (const p of points) cells.set(key(p[0], p[1]), [...(cells.get(key(p[0], p[1])) ?? []), p]);
    const inLane = (x, y, z) => { for (let i = -8; i <= 8; i += 8) for (let j = -8; j <= 8; j += 8) for (const [px, pz, py, half] of cells.get(key(x + i, z + j)) ?? []) if (Math.hypot(px - x, pz - z) < half && y > py + 0.6 && y < py + 3.2) return true; return false; };
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      const at = o.geometry?.attributes.position;
      if (!o.isMesh || o.isSkinnedMesh || !at) return;
      const m = o.matrixWorld.clone(), v = o.position.clone();
      for (let k = 0; k < (o.isInstancedMesh ? o.count : 1); k++) {
        if (o.isInstancedMesh) { o.getMatrixAt(k, m); m.premultiply(o.matrixWorld); if (Math.hypot(m.elements[0], m.elements[1], m.elements[2]) < 0.01) continue; }
        let hits = 0, where = null;
        for (let i = 0; i < at.count; i++) { v.fromBufferAttribute(at, i).applyMatrix4(m); if (inLane(v.x, v.y, v.z)) { hits++; where ??= [v.x, v.y, v.z].map((n) => +n.toFixed(1)); } }
        if (hits > 0) found.push({ hits, where });
      }
    });
    return found;
  }, lane);
  await place(50, -0.4, 1.7); await step(0.8); await shot(`${out}/camino-despejado.jpg`);
  assert.deepEqual(blocking, [], "Hay algo a media calle");
  assert.deepEqual(game.problems, []);
  console.log("La carretera y la terracería están despejadas.");
} finally { await game.close(); }
