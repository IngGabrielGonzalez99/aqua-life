// Abre la versión compilada en Chrome sin ventana, con el reloj del juego en manos de la prueba.
import { chromium } from "playwright";
import { preview } from "vite";
import { fileURLToPath } from "node:url";

export async function openGame({ width = 1280, height = 720, port = 4391, creator = false } = {}) {
  const server = await preview({ root: fileURLToPath(new URL("../../apps/web", import.meta.url)), preview: { port }, logLevel: "error" });
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width, height } });
  // Las pruebas de otras cosas aceptan el personaje que ya viene elegido, con el mismo botón que usaría cualquiera
  if (!creator) await page.addInitScript(() => { new window.MutationObserver(() => { document.querySelector('.fitting [data-focus="wear"]')?.click(); }).observe(document, { childList: true, subtree: true }); });
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/GPU stall|swiftshader/i.test(m.text())) problems.push(m.text()); });
  const crashed = new Promise((_, reject) => page.once("pageerror", (e) => reject(e)));
  crashed.catch(() => undefined);
  await page.goto(`http://localhost:${port}/?prueba`);
  await Promise.race([crashed, page.waitForFunction(() => { if (document.querySelector(".cover [role=alert]") && !window.aqua?.stage) throw new Error("no arrancó"); return window.aqua?.stage && document.querySelector(".cover button"); }, null, { timeout: 90_000 }).catch(() => { throw new Error(problems.join("\n") || "El juego no arrancó"); })]);
  await page.evaluate(() => document.fonts.ready);
  return {
    page, problems,
    snapshot: () => page.evaluate(() => window.aqua.sim.snapshot()),
    /** Coloca al jugador mirando hacia `facing`. */
    place: (x, z, facing) => page.evaluate(([px, pz, f]) => { window.aqua.player.place(px, pz, f); window.aqua.rig.yaw = f; }, [x, z, facing]),
    /** Vuelve a la portada, recarga la página y continúa la partida guardada. */
    reload: async () => { await page.reload({ timeout: 90_000 }); await page.waitForFunction(() => document.querySelector(".cover button")?.textContent === "Continuar", null, { timeout: 60_000 }); await page.click("text=Continuar"); },
    /** Avanza segundos de juego sin dibujar. */
    step: (seconds, dt = 1 / 30) => page.evaluate(([s, d]) => { for (let t = 0; t < s; t += d) window.aqua.update(d); }, [seconds, dt]),
    shot: async (path) => { await page.evaluate(() => { window.aqua.render(); }); await page.screenshot({ path, type: "jpeg", quality: 88 }); },
    close: async () => { await browser.close(); await server.close(); },
  };
}
