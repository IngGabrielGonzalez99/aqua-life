/**
 * Busca cómo sacar o meter un vehículo entre obstáculos con su radio de giro real. `goal` es [x, z] o [x, z, yaw].
 * Devuelve puntos [x, z, marcha] y cuántas veces cambia de marcha, o nulo si no cabe por ningún lado.
 */
export const planner = (page) => (id, goal, { from = null, margin = 0.12 } = {}) => page.evaluate(([vehicle, [gx, gz, gyaw = null], start, gap]) => {
  const { fleet, colliders } = window.aqua, drive = fleet.drive(vehicle), size = { bicycle: [1.75, 0.55, 2.4], motorcycle: [2, 0.75, 3], pickup: [4.7, 1.85, 5.4] }[vehicle] ?? [7.2, 2.3, 8], [length, width, turn] = size;
  const r = width / 2 + gap, reach = Math.max(0, length / 2 - width / 2), STEP = Math.max(0.9, turn * 0.19), SLICES = 72, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const fits = (x, z, yaw) => {
    const fx = Math.sin(yaw), fz = Math.cos(yaw), y = colliders.floorAt(x, z);
    return [reach, 0, -reach].every((k) => { const px = x + fx * k, pz = z + fz * k, out = colliders.push(px, pz, r, vehicle); return Math.hypot(out.x - px, out.z - pz) < 0.01; })
      && [reach, -reach].every((k) => !colliders.blocksWheels(x + fx * k, y, z + fz * k) && colliders.floorAt(x + fx * k, z + fz * k, y + 0.3) - y < 0.7 + Math.abs(k) * 0.5);
  };
  const [x0, z0, yaw0] = start ?? [drive.x, drive.z, drive.yaw], key = (x, z, yaw) => `${Math.round(x / 0.5)},${Math.round(z / 0.5)},${((Math.round((yaw / (Math.PI * 2)) * SLICES) % SLICES) + SLICES) % SLICES}`;
  const buckets = [[{ x: x0, z: z0, yaw: yaw0, gear: 1, cost: 0, prev: null, swaps: 0 }]], seen = new Map(), guess = (n) => Math.hypot(n.x - gx, n.z - gz);
  let count = 0;
  for (let b = 0; b < 900; b++) for (const n of buckets[b] ?? []) {
    const id = key(n.x, n.z, n.yaw) + n.gear;
    if (seen.has(id)) continue;
    seen.set(id, true);
    if (++count > 160_000) return null;
    if (guess(n) < 1.4 && (gyaw === null || Math.abs(wrap(n.yaw - gyaw)) < 0.3)) {
      const points = [];
      for (let p = n; p; p = p.prev) points.push([p.x, p.z, p.gear]);
      return { points: points.reverse(), swaps: n.swaps };
    }
    for (const gear of [1, -1]) for (const s of [-0.85, 0, 0.85]) {
      const d = STEP * gear, yaw = n.yaw + (d / turn) * s, mid = (n.yaw + yaw) / 2, x = n.x + Math.sin(mid) * d, z = n.z + Math.cos(mid) * d;
      if (Math.hypot(x - x0, z - z0) > 60 || seen.has(key(x, z, yaw) + gear) || !fits(x, z, yaw) || !fits((n.x + x) / 2, (n.z + z) / 2, mid)) continue;
      const swap = gear !== n.gear && n.prev ? 1 : 0, cost = n.cost + STEP * (gear < 0 ? 1.3 : 1) + swap * 5 + Math.abs(s) * 0.1, next = { x, z, yaw, gear, cost, prev: n, swaps: n.swaps + swap }, slot = Math.max(b, Math.floor((cost + guess(next)) * 2));
      (buckets[slot] ??= []).push(next);
    }
  }
  return null;
}, [id, goal, from, margin]);
