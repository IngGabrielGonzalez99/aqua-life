// Jugador al azar: aprieta de todo durante minutos de juego y busca errores, posiciones imposibles y guardados que no abren.
// node tools/playtest/monkey.mjs semilla [imperio]
import { createSimulation } from "@aqua/sim";
import { openGame } from "./browser.mjs";
import { openEmpire } from "./empire-save.mjs";
/** Primer dato que no coincide, con su ruta. La línea en el agua no se guarda, a propósito. */
function difference(a, b, path = "") {
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return a === b || path === "fishing.phase" || (typeof a === "number" && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b))) ? null : `${path}: ${JSON.stringify(b)} → ${JSON.stringify(a)}`;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) { const found = difference(a[key], b[key], path ? `${path}.${key}` : key); if (found) return found; }
  return null;
}
const seed = Number(process.argv[2] ?? 1), rich = process.argv[3] === "imperio";
const game = await openGame({ port: 4600 + (seed % 90), width: 960, height: 540 }), { page } = game;
if (rich) await openEmpire(game, {}); else await page.click(".cover button");
const report = await page.evaluate(async (seedIn) => {
  const { aqua } = window, SPOTS = [[8, 2], [22, -2], [20, -9], [30, 2], [36, 4], [48, 0], [650, -30], [690, -50], [707, -25], [724, -31], [309, 296], [330, 327], [343, 291], [300, 200]];
  let s = seedIn * 7919;
  const random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }, pick = (list) => list[Math.floor(random() * list.length)];
  const KEYS = ["KeyW", "KeyA", "KeyS", "KeyD", "KeyE", "KeyF", "KeyQ", "KeyR", "KeyG", "KeyC", "KeyV", "KeyI", "Tab", "Digit1", "Digit2", "Digit3", "KeyT", "Escape", "Space", "ShiftLeft", "KeyH", "KeyB", "KeyM", "ArrowLeft", "ArrowRight"];
  const key = (type, code) => { (document.activeElement ?? document.body).dispatchEvent(new window.KeyboardEvent(type, { code, key: code === "Escape" ? "Escape" : code === "Tab" ? "Tab" : code.replace(/Key|Digit/, "").toLowerCase(), bubbles: true, cancelable: true })); };
  const faults = [], seen = new Set(), note = (what) => { if (faults.length < 12) faults.push(what); }, started = window.performance.now();
  let actions = 0, clicks = 0;
  const saves = [];
  while (window.performance.now() - started < 25_000) {
    actions++;
    const roll = random();
    try {
      if (roll < 0.05) { const [x, z] = pick(SPOTS); if (aqua.mode === "play") aqua.player.place(x + random() * 6 - 3, z + random() * 6 - 3, random() * 6.28); }
      else if (roll < 0.62) { const code = pick(KEYS); key("keydown", code); for (let i = 0; i < 1 + random() * 25; i++) aqua.update(1 / 30); key("keyup", code); }
      else if (roll < 0.9) {
        const buttons = [...document.querySelectorAll("#ui button:not([disabled])")].filter((b) => b.offsetParent !== null && !/portada|Nueva partida|empezar de cero|Volver a cargar/i.test(b.textContent));
        if (buttons.length > 0) { const b = pick(buttons); b.click(); clicks++; for (const p of document.querySelectorAll(".panel")) seen.add(p.getAttribute("aria-label")); }
      } else { const canvas = document.querySelector("#view"), type = pick(["mousedown", "mouseup"]); canvas.dispatchEvent(new window.MouseEvent(type, { button: 0, bubbles: true })); window.dispatchEvent(new window.MouseEvent("mouseup", { button: 0, bubbles: true })); }
      for (let i = 0; i < 6; i++) aqua.update(1 / 30);
    } catch (error) { note(`${error.message} ${String(error.stack).split("\n")[1] ?? ""}`); }
    if (actions % 20 === 0) {
      const { position } = aqua.player, snap = aqua.sim.snapshot();
      if (![position.x, position.y, position.z].every(Number.isFinite)) { note("posición imposible"); break; }
      if (position.y < -6 || position.y > 90) note(`fuera del suelo en ${position.x.toFixed(1)}, ${position.y.toFixed(1)}, ${position.z.toFixed(1)}`);
      if (!Number.isFinite(snap.moneyCents) || !Number.isInteger(snap.moneyCents)) note(`dinero ${snap.moneyCents}`);
      const text = document.querySelector("#ui").textContent; if (/NaN|undefined|Infinity|\[object/.test(text)) note(`texto roto: ${text.match(/.{0,50}(NaN|undefined|Infinity|\[object).{0,40}/)?.[0]}`);
    }
    if (actions % 150 === 0) {
      saves.push({ save: JSON.stringify(aqua.sim.save()), seen: JSON.stringify(aqua.sim.snapshot()) });
    }
    if (actions % 40 === 0) await new Promise((done) => { window.setTimeout(done, 0); });
  }
  return { actions, clicks, saves, day: aqua.sim.snapshot().date.day, panels: [...seen], faults };
}, seed);
// Cada partida guardada a media acción tiene que abrir igual a como se dejó, salvo la línea en el agua, que se recoge
for (const { save, seen } of report.saves.splice(0)) { report.opened = (report.opened ?? 0) + 1; const change = difference(JSON.parse(JSON.stringify(createSimulation({ save: JSON.parse(save) }).snapshot())), { ...JSON.parse(seen), fishing: { phase: "idle" } }); if (change) report.faults.push(`al abrir la partida cambia ${change}`); }
report.faults = [...new Set(report.faults)].slice(0, 12);
console.log(JSON.stringify(report)); console.log(game.problems.slice(0, 6));
await game.close();
if (report.faults.length > 0 || game.problems.length > 0) process.exit(1);
