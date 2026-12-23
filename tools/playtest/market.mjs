// Vender de verdad, con la interfaz: los cinco compradores, un pedido, el puesto propio, el almacén y las cuentas.
// Uso: CHROME_PATH=/usr/bin/google-chrome node tools/playtest/market.mjs [carpeta de capturas] [ventas|puesto|almacen]
// Los tres tramos no dependen entre sí: se pueden correr al mismo tiempo, cada uno con su nombre.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { openGame } from "./browser.mjs";

const [, , out, only] = process.argv, PARTS = ["ventas", "puesto", "almacen"], runs = (part) => !only || only === part;
if (out) await mkdir(out, { recursive: true });
const game = await openGame({ port: 4410 + Math.max(0, PARTS.indexOf(only)) }), { page, step, snapshot, place } = game;
const shot = async (name) => { if (out) await game.shot(`${out}/mercado-${name}.jpg`); };
const press = async (key) => { await page.keyboard.press(key); await step(0.15); };
const click = async (focus) => { await page.click(`[data-focus="${focus}"]`, { timeout: 5000 }); };
const truck = async () => (await snapshot()).travel.vehicles.find((v) => v.id === "pickup");
const kg = (crates) => Math.round(crates.reduce((sum, c) => sum + c.kg, 0));
/** Prepara la partida guardada y la continúa. */
const edit = async (change) => {
  await page.evaluate((text) => { const save = window.structuredClone(window.aqua.sim.save()); new Function("s", text)(save.state); window.localStorage.setItem("aqua-life/partida/principal", JSON.stringify(save)); window.aqua.sim = null; }, change);
  await game.reload();
  await step(0.3);
};
/** Captura desde un punto libre, sin mover al jugador de donde está. */
const view = async (name, eye, target) => {
  if (!out) return;
  await page.evaluate(([e, t]) => { const { camera } = window.aqua.stage; camera.position.set(...e); camera.lookAt(...t); camera.updateMatrixWorld(); window.aqua.peek?.(camera.position); window.aqua.render(); }, [eye, target]);
  await page.screenshot({ path: `${out}/mercado-${name}.jpg`, type: "jpeg", quality: 85 });
};
/** Deja pasar el tiempo sin dibujar hasta la hora pedida. */
const until = (hour) => page.evaluate((h) => { const { aqua } = window; for (let i = 0; i < 1e5 && aqua.sim.snapshot().date.hour !== h; i++) aqua.sim.advance(0.5); aqua.update(0.03); }, hour);
const SPOTS = { fish: [692, -21.6, 0], market: [712.2, -17.4, 0], portal: [708, -51.3, Math.PI / 2], central: [729.8, -40.2, Math.PI] };
/** Camina hasta un local, con la camioneta estacionada enfrente. */
const visit = async (shop, text) => { const [x, z, yaw] = SPOTS[shop]; await place(x, z, yaw); await step(0.6); await page.waitForFunction((t) => document.querySelector(".prompt")?.textContent.includes(t), text, { timeout: 3000 }).catch(() => { throw new Error(`Sin aviso en ${shop}`); }); };
const parkAt = (x, z) => `s.travel.owned.pickup.at = { x: ${x}, z: ${z}, yaw: 1.57 };`;
const LOAD = "[{ id: 'a1', speciesId: 'tilapia', kg: 190, avgG: 510, freshness: 0.95, sick: false }, { id: 'a2', speciesId: 'carp', kg: 90, avgG: 1220, freshness: 0.9, sick: false }, { id: 'a3', speciesId: 'catfish', kg: 25, avgG: 420, freshness: 0.9, sick: false }]";
const PICKUP = `s.moneyCents = 900000; s.ledger.soldKg = 90; s.log = { tilapia: { count: 3, bestKg: 0.6 } }; s.travel.visitedCity = true; s.travel.owned.pickup = { fuelL: 40, condition: 0.9, km: 60, at: null, base: 'valley', cargo: { sacks: 0, gear: {}, crates: ${LOAD}, fry: null } };`;
const deal = "{ id: 'p90', clientId: 'perla', speciesId: 'tilapia', kg: 45, every: 5, deliveries: 3, minG: 440, minFresh: 0.5, centsPerKg: 5600";
const earned = async (act) => { const before = (await snapshot()).moneyCents; await act(); await step(0.1); return ((await snapshot()).moneyCents - before) / 100; };

try {
  await page.addInitScript(() => { window.addEventListener("pagehide", (e) => { if (window.aqua?.sim === null) e.stopImmediatePropagation(); }, true); });
  await page.click(".cover button");
  await step(0.4);

  if (runs("ventas")) {
    await edit(`${PICKUP} ${parkAt(692, -27.5)} s.totalMinutes = 9 * 60; s.commerce.contracts = [${deal}, dueDay: 1, done: 0, missed: 0 }]; s.commerce.offers = [${deal.replace("p90", "p91").replace("tilapia", "carp")}, expiresDay: 3 }];`);
    await visit("fish", "Vender en la pescadería");
    await press("KeyE");
    await shot("01-perla");
    const contract = await earned(() => click("deliver-p90"));
    assert.equal(contract, 45 * 56, "El pedido no pagó lo pactado");
    await click("sign-p91");
    assert.equal((await snapshot()).commerce.contracts.length, 2, "No firmó el pedido");
    await click("share-pickup:tilapia-0.25"); await click("share-pickup:carp-0"); await click("share-pickup:catfish-0");
    const perla = await earned(() => click("sell-pickup"));
    assert.ok(perla > 1000, "La Perla no pagó");
    await shot("02-perla-vendido");
    await press("Escape");

    await edit(parkAt(729, -31.5));
    await visit("central", "central de abastos");
    await press("KeyE");
    await shot("03-central");
    await click("share-pickup:catfish-0");
    const central = await earned(() => click("sell-pickup"));
    assert.ok(central > 6000, `La central pagó ${central}`);
    assert.equal(kg((await truck()).cargo.crates), 25);
    await press("Escape");

    await until(12);
    await edit(`${parkAt(702, -51)} s.travel.owned.pickup.cargo.crates.push({ id: 'b1', speciesId: 'tilapia', kg: 20, avgG: 520, freshness: 0.95, sick: false });`);
    await visit("portal", "El Portal");
    await press("KeyE");
    assert.match(await page.textContent(".panel"), /talla comercial/, "No explica por qué rechaza el bagre");
    await shot("04-portal");
    const portal = await earned(() => click("sell-pickup"));
    assert.ok(portal / 20 > 50, `El Portal pagó ${portal / 20} por kilo`);
    await press("Escape");
    await step(0.3);
    await shot("05-portal-calle");

    await press("KeyI");
    await click("tab-deals"); await shot("06-pedidos");
    await click("tab-market"); await shot("07-precios");
    await click("tab-accounts"); await shot("08-cuentas");
    await click("tab-calendar"); await shot("09-calendario");
    await click("tab-map"); await shot("10-mapa");
    await press("Escape");
    console.log("ventas", JSON.stringify({ contract, perla, central, portal }));
  }

  if (runs("puesto")) {
    await edit(`${PICKUP} ${parkAt(709, -27.5)} s.totalMinutes = 8 * 60 + 10;`);
    await visit("market", "Tu puesto");
    await shot("11-mercado");
    await press("KeyE");
    await shot("12-puesto-libre");
    await click("rent");
    await click("more-tilapia"); await click("stock-tilapia"); await click("stock-carp");
    await click("level-low");
    await shot("13-puesto");
    let s = await snapshot();
    assert.equal(s.commerce.stall.level, "low");
    assert.ok(s.commerce.stall.kg > 60, `En la mesa hay ${s.commerce.stall.kg}`);
    await press("Escape");
    await step(0.4);
    await shot("14-puesto-lleno");
    await view("14b-pasillo", [707.3, 8.2, -23.4], [706.6, 7.2, -12]);
    const before = s.moneyCents;
    await until(15);
    s = await snapshot();
    assert.ok(s.commerce.stall.last?.kg > 15, "El puesto no vendió");
    assert.ok(s.moneyCents > before, "El puesto no dejó dinero");
    await press("KeyE");
    await shot("15-puesto-cierre");
    const aboard = kg((await truck()).cargo.crates);
    await click("take-back");
    assert.ok(kg((await truck()).cargo.crates) > aboard, "No recogió lo que sobró");
    await click("quit");
    assert.equal((await snapshot()).commerce.stall, null);
    await press("Escape");
    console.log("puesto", JSON.stringify(s.commerce.stall.last));
  }

  if (runs("almacen")) {
    await edit(`${PICKUP} s.travel.owned.pickup.at = { x: 670, z: -27.5, yaw: 1.57 }; s.totalMinutes = 9 * 60;`);
    await place(669.6, -21.2, 0); await step(0.5);
    await press("KeyE");
    await page.locator('[data-focus="order-coldroom"]').scrollIntoViewIfNeeded();
    await shot("16-obras");
    await click("order-coldroom");
    await edit("s.moneyCents = 500000; s.totalMinutes += 60; s.commerce.upgrades.silo = s.totalMinutes + 400;");
    await place(25, -12.6, Math.PI); await step(3);
    await view("17-obra", [27.5, 9.5, -8.5], [24, 7.4, -19]);
    await until(8);
    await edit("s.travel.owned.pickup.at = null; s.farm.crates = [{ id: 'c1', speciesId: 'carp', kg: 130, avgG: 1200, freshness: 0.9, sick: false }]; s.farm.storeKg = 600;");
    const s = await snapshot();
    assert.ok(s.commerce.coldKg === 400 && s.farm.storeCapacityKg === 1200, "Las obras no quedaron listas");
    await place(26.5, -13.2, Math.PI); await step(3);
    await view("18-cuarto-frio", [28.5, 8.6, -10.5], [24.4, 7.2, -18.6]);
    // Subir una sola especie desde el cuarto frío
    await place(24.9, -5.6, 0); await step(0.3);
    await press("KeyC");
    await shot("19-carga");
    const aboard = kg((await truck()).cargo.crates.filter((c) => c.speciesId === "carp"));
    await click("up20-carp");
    assert.equal(kg((await truck()).cargo.crates.filter((c) => c.speciesId === "carp")), aboard + 20);
    await press("Escape");
    // Don Chuy sigue comprando en la granja
    await edit("s.totalMinutes = Math.floor(s.totalMinutes / 1440) * 1440 + 9 * 60;");
    const spot = await page.evaluate(() => window.aqua.buyerSpot);
    await place(spot.x + 0.9, spot.z - 1, 0); await step(0.4);
    await press("KeyE");
    await shot("20-don-chuy");
    const gate = await earned(() => click("sell-farm"));
    assert.ok(gate > 2500, `Don Chuy pagó ${gate}`);
    await press("Escape");
    console.log("almacen", JSON.stringify({ gate }));
  }
  assert.deepEqual(game.problems, [], "Hubo problemas en la consola");
  console.log("OK");
} finally { await game.close(); }
