/**
 * Conductor con teclado que sigue los puntos dados como lo haría una persona: si no le da la vuelta, mete reversa; si se atora, retrocede y lo anota.
 * Un punto con tercer valor -1 se recorre en reversa, como los que da `planner`.
 * `id` es el vehículo, o nulo a pie. Devuelve el recorrido y las fallas que vio en cada cuadro.
 */
export const pilot = (page) => (points, { id, limit = 900 }) => page.evaluate(([path, vehicle, most]) => {
  const { aqua } = window, DT = 1 / 30, held = new Set(), faults = [], drive = vehicle === null ? null : aqua.fleet.drive(vehicle), { colliders, player, stage } = aqua;
  const key = (code, down) => { if (held.has(code) === down) return; if (down) held.add(code); else held.delete(code); window.dispatchEvent(new window.KeyboardEvent(down ? "keydown" : "keyup", { code })); };
  const steer = (way) => { key("KeyA", way > 0); key("KeyD", way < 0); }, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const spots = new Map(), fault = (kind, more = "") => { const { x, z } = player.position, spot = `${kind} ${Math.round(x / 6)},${Math.round(z / 6)}`; if (spots.has(spot)) return; spots.set(spot, true); if (faults.length < 12) faults.push(`${kind} en ${x.toFixed(1)}, ${z.toFixed(1)} ${more}`.trim()); };
  const large = drive !== null && !["bicycle", "motorcycle"].includes(vehicle), radius = { bicycle: 2.4, motorcycle: 3, pickup: 5.4 }[vehicle] ?? (drive ? 8 : 0.5), end = path.at(-1);
  let at = 0, seconds = 0, speed = 0, top = 0, still = 0, metres = 0, backs = 0, back = 0, away = 0, tries = 0, last = player.position.clone();
  if (drive === null) key("ShiftLeft", true);
  for (; seconds < most; seconds += DT) {
    const { x, z } = player.position, ahead = drive ? 3.5 + Math.max(0, speed) * 0.5 : 1.6, facing = drive ? drive.yaw : player.facing;
    // En una maniobra llega casi al punto antes de cambiar de marcha
    const swaps = (k) => k < path.length - 1 && (path[k + 1][2] ?? 1) !== (path[k][2] ?? 1), parking = path[at].length > 2;
    // Un punto que ya quedó atrás también cuenta como pasado
    const passed = (k) => { const dx = path[k][0] - x, dz = path[k][1] - z, d = Math.hypot(dx, dz); return d < (swaps(k) ? 0.6 : parking ? 1.9 : ahead) || (parking && d < 3.5 && (dx * Math.sin(facing) + dz * Math.cos(facing)) * (path[k][2] ?? 1) < 0); };
    while (at < path.length - 1 && passed(at)) { const changed = swaps(at); at++; if (changed) break; }
    const gear = path[at][2] ?? 1, [gx, gz] = path[at], far = Math.hypot(gx - x, gz - z), turn = wrap(Math.atan2(gx - x, gz - z) - facing), left = Math.hypot(end[0] - x, end[1] - z), final = at === path.length - 1;
    if (final && left < (drive ? 3 : 1.7)) { key("KeyW", false); key("KeyS", false); steer(0); if (drive) key("Space", true); if (Math.abs(speed) < 0.15) break; }
    else if (!drive) { aqua.rig.yaw = Math.atan2(gx - x, gz - z); key("KeyW", true); }
    else if (gear < 0) {
      const behind = wrap(Math.atan2(gx - x, gz - z) - facing - Math.PI);
      key("Space", false); key("KeyW", speed < -1.8); key("KeyS", speed > -1.6); steer(Math.abs(behind) < 0.04 ? 0 : -behind);
    } else {
      let bend = 0;
      for (let k = Math.max(0, at - 1); k < Math.min(path.length - 2, at + 7); k++) { const a = path[k], b = path[k + 1], c = path[k + 2]; bend = Math.max(bend, Math.abs(wrap(Math.atan2(c[0] - b[0], c[1] - b[1]) - Math.atan2(b[0] - a[0], b[1] - a[1]))) / Math.max(2, Math.hypot(b[0] - a[0], b[1] - a[1]))); }
      const safe = Math.min(Math.sqrt(3.6 / Math.max(0.004, bend)), Math.sqrt(2 * 2.6 * Math.max(0, left - 2)) + 1, Math.abs(turn) > 0.7 ? 3 : Math.abs(turn) > 0.25 ? 6 : 99, parking ? 2.6 : 99);
      // El punto cae dentro del círculo que no alcanza a dar: hay que maniobrar
      const inside = Math.abs(turn) > 0.5 && far < 2 * radius * Math.abs(Math.sin(turn)) * 1.02 || Math.abs(turn) > 2.2;
      if (back <= 0 && inside && large && !parking) { back = 3.2; away = -Math.sign(turn); backs++; }
      if (back > 0) {
        back -= DT; key("Space", false); key("KeyW", false); key("KeyS", true); steer(away);
        if (Math.abs(turn) < 0.35 || (speed > -0.2 && back < 2.4)) back = 0;
      } else { key("KeyW", speed < safe); key("KeyS", speed > safe * 1.15); key("Space", false); steer(Math.abs(turn) < 0.05 ? 0 : turn); }
    }
    aqua.update(DT);
    const step = player.position.distanceTo(last), y = player.position.y;
    speed = drive ? drive.speed : step / DT; metres += step; top = Math.max(top, Math.abs(speed));
    if (![x, y, z, facing, speed].every(Number.isFinite)) { fault("valor inválido"); break; }
    if (step > Math.max(0.6, Math.abs(speed) * DT * 2 + 0.35)) fault("salto", `de ${step.toFixed(1)} m`);
    const floor = colliders.floorAt(player.position.x, player.position.z, y + 0.5);
    if (Math.abs(y - floor) > (large ? 0.6 : 0.4)) fault(y > floor ? "flota" : "se hunde", `${(y - floor).toFixed(2)} m`);
    if (drive && drive.impact > 2.2) fault("golpe", `a ${Math.round(drive.impact * 3.6)} km/h`);
    if (drive && (Math.abs(drive.pitch) > 0.45 || Math.abs(drive.roll) > 0.4)) fault("inclinado", `${drive.pitch.toFixed(2)}, ${drive.roll.toFixed(2)}`);
    const c = stage.camera.position, gap = c.distanceTo(player.position);
    if (c.y < colliders.floorAt(c.x, c.z, c.y) + 0.1) fault("cámara bajo tierra");
    if (gap < (large ? 3 : drive ? 1.8 : 0.9) && seconds > 1) fault("cámara encima", `a ${gap.toFixed(1)} m`);
    if (gap > 22) fault("cámara lejos", `a ${gap.toFixed(1)} m`);
    last = player.position.clone();
    still = Math.abs(speed) < 0.12 && !(final && left < 3) ? still + DT : 0;
    if (still > 1.4) { still = 0; tries++; fault("se atora", `intento ${tries}`); back = 2.2; away = -Math.sign(turn) || 1; if (tries > 8) break; }
  }
  for (const code of [...held]) key(code, false);
  aqua.update(DT);
  const { x, z } = player.position;
  return { seconds: Math.round(seconds), top: Math.round(top * 3.6), metres: Math.round(metres), backs, faults, x: +x.toFixed(1), z: +z.toFixed(1), left: Math.round(Math.hypot(end[0] - x, end[1] - z)) };
}, [points, id, limit]);
