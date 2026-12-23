// Toca cada pieza sin bocinas y mide que suene, que no sature y que no se quede muda: node tools/playtest/music.mjs [carpeta para los WAV]
import { build } from "esbuild";
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const out = process.argv[2], SECONDS = 48, RATE = 32000;
const audio = fileURLToPath(new URL("../../apps/web/src/audio", import.meta.url));
const { outputFiles: [bundle] } = await build({ stdin: { contents: `export * from "./music.ts"; export * from "./instruments.ts";`, resolveDir: audio, loader: "ts" }, bundle: true, write: false, format: "iife", globalName: "kit" });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH }), page = await browser.newPage();
await page.addScriptTag({ content: bundle.text });
const SCENES = { dawn: ["valley", 6], day: ["valley", 12], dusk: ["valley", 18.5], night: ["valley", 23], rain: ["valley", 12, 1], town: ["city", 12], sierra: ["sierra", 12], pelea: ["valley", 12, 0, 0.8] };
let bad = 0;
await Promise.all(Object.entries(SCENES).map(async ([name, [place, hour, rain = 0, fight = null]]) => {
  const r = await page.evaluate(async ({ place, hour, rain, fight, SECONDS, RATE, keep }) => {
    const { Music, Instruments, echoOf } = window.kit, c = new window.OfflineAudioContext(2, SECONDS * RATE, RATE), noise = c.createBuffer(1, RATE * 4, RATE), d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // La misma cadena del juego con los volúmenes de fábrica, antes del limitador
    const bus = c.createGain(), wet = c.createGain(), hall = c.createConvolver(), master = c.createGain();
    bus.gain.value = 0.45 * 1.2; wet.gain.value = 0.34; hall.buffer = echoOf(c, 2.8); master.gain.value = 0.8;
    bus.connect(master); bus.connect(wet).connect(hall).connect(master); master.connect(c.destination);
    const music = new Music(c, new Instruments(c, noise), bus);
    for (let t = 0.1; t < SECONDS - 0.1; t += 0.1) void c.suspend(t).then(() => { music.update({ place, hour, rain }, fight); void c.resume(); });
    const buffer = await c.startRendering(), left = buffer.getChannelData(0), right = buffer.getChannelData(1), windows = [];
    let peak = 0;
    for (let i = 0; i < left.length; i += RATE) { let sum = 0; for (let k = i; k < i + RATE && k < left.length; k++) { const v = (left[k] + right[k]) / 2; sum += v * v; peak = Math.max(peak, Math.abs(left[k]), Math.abs(right[k])); } windows.push(Math.sqrt(sum / RATE)); }
    const sounding = windows.slice(4, 40);
    return { song: music.song, peak, rms: Math.sqrt(sounding.reduce((a, b) => a + b * b, 0) / sounding.length), silent: sounding.filter((w) => w < 0.0015).length, pcm: keep ? Array.from({ length: left.length }, (_, i) => Math.round(Math.max(-1, Math.min(1, left[i] * 3)) * 32767)) : null };
  }, { place, hour, rain, fight, SECONDS, RATE, keep: out !== undefined });
  const ok = r.peak < 0.9 && r.rms > 0.006 && r.silent < 4;
  if (!ok) bad++;
  console.log(name.padEnd(7), `pico ${r.peak.toFixed(2)}, nivel ${(20 * Math.log10(r.rms)).toFixed(1)} dB, segundos mudos ${r.silent}`, ok ? "" : "REVISAR");
  if (r.pcm) { const h = Buffer.alloc(44), n = r.pcm.length * 2; h.write("RIFF", 0); h.writeUInt32LE(36 + n, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(n, 40); await writeFile(`${out}/${name}.wav`, Buffer.concat([h, Buffer.from(Int16Array.from(r.pcm).buffer)])); }
}));
await browser.close();
if (bad > 0) process.exit(1);
