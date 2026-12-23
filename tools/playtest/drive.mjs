/** Maneja con las teclas por los puntos dados y se detiene en el último. Devuelve lo que tardó y el peor golpe. */
export const driver = (page) => (points, stop = true, limit = 400) => page.evaluate(([path, brake, most]) => {
  const { aqua } = window, held = new Set(), key = (code, down) => { if (held.has(code) === down) return; if (down) held.add(code); else held.delete(code); window.dispatchEvent(new window.KeyboardEvent(down ? "keydown" : "keyup", { code })); };
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  let at = 0, seconds = 0, last = aqua.player.position.clone(), speed = 0, top = 0, still = 0;
  for (; seconds < most; seconds += 1 / 30) {
    const { x, z } = aqua.player.position, ahead = 4 + speed * 0.5;
    while (at < path.length - 1 && Math.hypot(path[at][0] - x, path[at][1] - z) < ahead) at++;
    const [gx, gz] = path[at], turn = wrap(Math.atan2(gx - x, gz - z) - aqua.player.facing), end = path.at(-1), left = Math.hypot(end[0] - x, end[1] - z);
    let bend = 0;
    for (let k = at; k < Math.min(path.length - 2, at + 7); k++) bend = Math.max(bend, Math.abs(wrap(Math.atan2(path[k + 2][0] - path[k + 1][0], path[k + 2][1] - path[k + 1][1]) - Math.atan2(path[k + 1][0] - path[k][0], path[k + 1][1] - path[k][1]))) / 4);
    const safe = Math.min(Math.sqrt(4 / Math.max(0.004, bend)), brake ? Math.sqrt(2 * 3 * Math.max(0, left - 1.2)) + 0.6 : 99);
    if (brake && left < 2.2) { key("KeyW", false); key("KeyA", false); key("KeyD", false); key("Space", true); if (speed < 0.1) break; }
    else { key("KeyW", speed < safe); key("KeyS", speed > safe * 1.15); key("KeyA", turn > 0.05); key("KeyD", turn < -0.05); if (!brake && at === path.length - 1 && left < ahead) break; }
    aqua.update(1 / 30);
    speed = aqua.player.position.distanceTo(last) * 30; last = aqua.player.position.clone(); top = Math.max(top, speed);
    still = speed < 0.05 ? still + 1 / 30 : 0;
    if (still > 6) break;
  }
  if (brake) for (const code of [...held]) key(code, false);
  return { seconds: Math.round(seconds), top: Math.round(top * 3.6), x: +aqua.player.position.x.toFixed(1), z: +aqua.player.position.z.toFixed(1), left: Math.round(Math.hypot(path.at(-1)[0] - aqua.player.position.x, path.at(-1)[1] - aqua.player.position.z)), held: [...held] };
}, [points, stop, limit]);
