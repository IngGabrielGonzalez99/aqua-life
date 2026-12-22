// Uso: node tools/style-frame/render.mjs [salida.jpg]
import { build } from "esbuild";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { writeFile } from "node:fs/promises";

const out = process.argv[2] ?? "docs/arte/cuadro-de-estilo.jpg";
const bundle = await build({ entryPoints: [fileURLToPath(new URL("./scene.js", import.meta.url))], bundle: true, write: false, format: "esm" });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.setContent("<!doctype html><style>body{margin:0}</style>");
  await page.addScriptTag({ content: bundle.outputFiles[0].text, type: "module" });
  await page.waitForFunction(() => window.done === true, null, { timeout: 180_000 }).catch(() => { throw new Error(errors.join("\n") || "El render no terminó"); });
  if (errors.length > 0) throw new Error(errors.join("\n"));
  const data = await page.evaluate(() => document.querySelector("canvas").toDataURL("image/jpeg", 0.92));
  await writeFile(out, Buffer.from(data.split(",")[1], "base64"));
  console.log(out, await page.evaluate(() => window.stats));
} finally {
  await browser.close();
}
