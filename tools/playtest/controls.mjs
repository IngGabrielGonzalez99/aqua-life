// Juega con un mando simulado y cambia una tecla: node tools/playtest/controls.mjs carpeta
import assert from "node:assert/strict";
import { openGame } from "./browser.mjs";
const out = process.argv[2] ?? "/tmp", game = await openGame({ port: 4470 }), { page, step, snapshot, place } = game;
const BUTTONS = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, l3: 10, up: 12, down: 13, left: 14, right: 15 };
await page.evaluate(() => {
  window.mando = { connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  Object.defineProperty(window.navigator, "getGamepads", { value: () => [window.mando] });
});
const hold = (name, on = true) => page.evaluate(([i, v]) => { window.mando.buttons[i] = { pressed: v, value: v ? 1 : 0 }; }, [BUTTONS[name], on]);
const press = async (name) => { await hold(name); await step(0.05); await hold(name, false); await step(0.05); };
const axes = (...values) => page.evaluate((v) => { window.mando.axes = v; }, values);
const mode = () => page.evaluate(() => window.aqua.mode), focus = () => page.evaluate(() => document.activeElement?.textContent ?? ""), panel = () => page.evaluate(() => document.querySelector(".panel")?.getAttribute("aria-label") ?? null);
const spot = () => page.evaluate(() => { const { x, z } = window.aqua.player.position; return { x, z }; });

await press("a");
assert.equal(await mode(), "play", "A empieza la partida desde la portada");
// Caminar, correr y mirar
await place(12, 24, -2.2); await step(0.3);
let from = await spot(); await axes(0, -1, 0, 0); await step(1); let to = await spot(); const walked = Math.hypot(to.x - from.x, to.z - from.z);
await press("l3"); await step(0.4); from = await spot(); await step(1); to = await spot();
console.log("caminando", walked.toFixed(1), "corriendo", Math.hypot(to.x - from.x, to.z - from.z).toFixed(1));
assert.ok(walked > 1 && Math.hypot(to.x - from.x, to.z - from.z) > walked * 1.4, "la palanca camina y L3 corre");
await axes(0, 0, 0, 0); const yaw = await page.evaluate(() => window.aqua.rig.yaw); await axes(0, 0, 1, 0); await step(0.3); await axes(0, 0, 0, 0);
assert.notEqual(await page.evaluate(() => window.aqua.rig.yaw), yaw, "la palanca derecha gira la cámara");
await step(0.2);
assert.match(await page.evaluate(() => document.querySelector(".prompt").textContent), /Palanca/, "los avisos nombran el mando");
// Paneles: abrir, cambiar de pestaña, mover el foco y cerrar
await press("view"); assert.equal(await panel(), "Libreta");
await press("rb"); assert.equal(await page.evaluate(() => document.querySelector("[role=tab][aria-selected=true]").textContent), "Empresa");
await press("b"); assert.equal(await mode(), "play", "B cierra");
await press("menu"); const first = await focus(); await press("down"); assert.notEqual(await focus(), first, "la cruceta mueve el foco");
await page.focus("#op-music"); await press("right"); assert.equal(await page.evaluate(() => JSON.parse(window.localStorage.getItem("aqua-life/opciones")).music), 0.5, "la cruceta mueve los volúmenes");
await game.shot(`${out}/mando-opciones.jpg`);
await press("menu"); assert.equal(await mode(), "play");
// Barra: RB pasa a un espacio vacío y LB regresa a la caña
await press("rb"); assert.equal((await snapshot()).gear.inHand, null); await press("lb"); assert.equal((await snapshot()).gear.inHand, "rod_basic");
// Lanzar con RT
await place(8, -8, 3.14);
await page.evaluate(() => { const a = window.aqua; for (const [x, z, f] of [[8, 2, -1.2], [2, 2, -1.57], [4, 1.5, -1.57]]) { a.player.place(x, z, f); a.rig.yaw = f; a.update(1 / 30); if (/lanzar/.test(document.querySelector(".prompt").textContent)) return; } });
await hold("rt"); await step(0.7); await hold("rt", false); await step(1.6);
assert.equal((await snapshot()).fishing.phase, "waiting", "RT lanza la línea"); await press("b"); assert.equal((await snapshot()).fishing.phase, "idle", "B la recoge");
// Cambiar una tecla
await page.evaluate(() => { window.mando.connected = false; });
await page.keyboard.press("Escape"); await step(0.1); await page.click("text=Controles"); await page.click("[data-focus=key-bag]"); await page.keyboard.press("KeyB");
assert.equal(await page.textContent("[data-focus=key-bag]"), "B"); await game.shot(`${out}/controles.jpg`);
await page.click("[data-focus=key-bag]"); await page.keyboard.press("Escape"); assert.equal(await mode(), "panel", "Esc cancela el cambio sin cerrar el menú");
await page.keyboard.press("Escape"); await step(0.1); await page.keyboard.press("KeyB"); await step(0.1); assert.equal(await panel(), "Libreta", "la tecla nueva abre la mochila");
assert.deepEqual(game.problems, []);
console.log("Mando y teclas, sin errores de consola"); await game.close();
