// Lo que cuesta dibujar cada lugar del viaje y simularlo: node tools/playtest/cost.mjs
import { openGame } from "./browser.mjs";
const game = await openGame({ port: 4440 });
await game.page.click(".cover button");
const PLACES = { muelle: [8, 2, -1.2], granja: [22, -2, 0.8], salida: [48, 0, 1.57], bosque: [150, -52, 1.6], mirador: [300, 40, 1.57], puente: [490, -69, 1.57], entrada: [600, -34, 1.57], calle: [650, -30, 1.57], plaza: [680, -60, 0], mercado: [707.3, -25, 0], central: [724, -31, 2.6], sierra: [309, 296, 0.5], canales: [330, 327, 0.6], laguna: [343, 291, 0.3], subida: [300, 200, 0] };
for (const [name, [x, z, yaw]] of Object.entries(PLACES)) {
  const cost = await game.page.evaluate(([px, pz, facing]) => {
    const { aqua } = window, { renderer } = aqua.stage;
    aqua.player.place(px, pz, facing); aqua.rig.yaw = facing; aqua.rig.snap(aqua.player.position, 1.5);
    for (let k = 0; k < 4; k++) aqua.update(1 / 30);
    aqua.render();
    const start = window.performance.now();
    for (let k = 0; k < 120; k++) aqua.update(1 / 60);
    return { llamadas: renderer.info.render.calls, triangulos: renderer.info.render.triangles, visibles: aqua.stats().visibleTriangles, msPorCuadroSinDibujar: +((window.performance.now() - start) / 120).toFixed(2) };
  }, [x, z, yaw]);
  console.log(name.padEnd(9), JSON.stringify(cost));
}
await game.close();
