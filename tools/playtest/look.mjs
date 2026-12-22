// Capturas desde puntos dados del mundo: node tools/playtest/look.mjs carpeta "x,y,z,tx,ty,tz[,hora]" ...
import { openGame } from "./browser.mjs";
const [out = "/tmp", ...views] = process.argv.slice(2);
const game = await openGame();
await game.page.click(".cover button");
for (const [i, view] of views.entries()) {
  const [x, y, z, tx, ty, tz, hour = 0] = view.split(",").map(Number);
  const stats = await game.page.evaluate(([x, y, z, tx, ty, tz, hour]) => {
    const { aqua } = window;
    if (hour) while (Math.abs(aqua.sim.snapshot().date.hour - hour) > 0.5) aqua.sim.advance(5);
    aqua.player.place(tx, tz, 0);
    for (let k = 0; k < 3; k++) aqua.update(0.03);
    const { camera, renderer } = aqua.stage;
    camera.position.set(x, y, z); camera.lookAt(tx, ty, tz); camera.fov = 52; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    aqua.peek?.(camera.position);
    aqua.render();
    return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, ground: aqua.player.position.y };
  }, [x, y, z, tx, ty, tz, hour]);
  console.log(i, JSON.stringify(stats));
  await game.page.screenshot({ path: `${out}/look-${i}.jpg`, type: "jpeg", quality: 85 });
}
if (game.problems.length) console.log(game.problems.slice(0, 5).join("\n"));
await game.close();
