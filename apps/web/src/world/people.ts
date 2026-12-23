import { Color, MathUtils, Vector3 } from "three";
import type { Object3D } from "three";
import { Character } from "../character/character.ts";
import { neighbor } from "../character/casting.ts";
import type { Neighbor } from "../character/casting.ts";
import { angleDelta } from "../player/player.ts";
import { PAL } from "../render/palette.ts";
import type { CitySpots, KeeperId, ShopId } from "./city.ts";
import type { Colliders } from "./colliders.ts";

const hex = (c: string): Color => new Color(c), SKINS = ["#b07a55", "#9c6644", "#8f5d3e", "#c08a64"].map(hex), HAIRS = ["#2c221d", "#1f1a18", "#5a534d", "#3d2a20"].map(hex);
const outfit = (shirt: string, trousers: string, i: number, extra: Partial<Neighbor> = {}): Neighbor => ({ shirt: hex(shirt), trousers: hex(trousers), boots: PAL.trunk, skin: SKINS[i % 4] as Color, hair: HAIRS[(i * 3) % 4] as Color, hat: null, apron: null, bun: false, build: 1, ...extra });
const KEEPERS: Readonly<Record<KeeperId, Neighbor>> = {
  feed: outfit("#c9b27a", "#4a5a3c", 1, { hat: PAL.straw, build: 1.12 }), gear: outfit("#5f7f94", "#3b3a40", 2, { apron: hex("#7a4a30"), build: 1.05 }), fish: outfit("#e8e0cc", "#4a4f58", 0, { apron: hex("#dfe7e4"), bun: true, build: 1.1 }),
  fuel: outfit("#b8402e", "#2f3a4a", 3, { hat: hex("#b8402e") }), dealer: outfit("#e4dcc6", "#37424f", 0, { build: 1.08 }),
  market: outfit("#b3475a", "#4d4038", 1, { apron: hex("#dfe7e4"), bun: true, build: 1.06 }), portal: outfit("#f0ead8", "#33383d", 2, { apron: hex("#8c3f2b"), hat: hex("#f0ead8") }), central: outfit("#8a9a5a", "#4a4236", 3, { hat: PAL.straw, build: 1.18 }),
  office: outfit("#dfe3e2", "#2f3c4c", 0, { bun: true, build: 1.02 }), fonda: outfit("#7f9a6a", "#4a3a34", 1, { apron: hex("#e6d3ae"), bun: true, build: 1.14 }),
};
/** Vendedores de los demás puestos del mercado: dan ambiente. */
const VENDORS: readonly Neighbor[] = [outfit("#d08a4a", "#54483a", 2, { apron: hex("#7fa04a"), bun: true }), outfit("#6a8f9c", "#3f3a35", 0, { hat: PAL.straw, build: 1.1 }), outfit("#c98a96", "#4d5b52", 3, { bun: true, apron: hex("#e6dcc4") })];
/** Vueltas a pie por las banquetas y la plaza. */
const WALKS: readonly { readonly path: readonly (readonly [number, number])[]; readonly look: Neighbor; readonly pace: number }[] = [
  { path: [[663.5, -36.2], [696.5, -36.2], [696.5, -70.2], [663.5, -70.2]], look: outfit("#d8b45a", "#5b4a68", 1, { bun: true }), pace: 1.15 },
  { path: [[696, -69.4], [672, -65], [668, -48], [690, -41]], look: outfit("#6f8f6a", "#40464f", 2, { hat: PAL.straw, build: 1.06 }), pace: 0.95 },
  { path: [[646, -23.6], [735, -23.6]], look: outfit("#a34f35", "#3e4f63", 3), pace: 1.35 },
  { path: [[730, -24.2], [650, -24.2]], look: outfit("#c98a96", "#4d5b52", 0, { bun: true, build: 1.04 }), pace: 1.1 },
  { path: [[652.7, -38], [652.7, -72]], look: outfit("#4f7a78", "#5a4632", 1, { hat: PAL.wood }), pace: 1.0 },
  { path: [[707.3, -23.6], [707.3, -20.6], [704, -19.4], [704.2, -15.6], [709.4, -15.6], [709.6, -20.6], [710.4, -23.6]], look: outfit("#9c6f8a", "#3d4650", 2, { bun: true, build: 1.05 }), pace: 0.9 },
  { path: [[713.6, -23.8], [713.4, -20.9], [707.8, -20.6], [703.9, -18.4], [703.9, -23.6]], look: outfit("#e2d6b4", "#5d6b4a", 1, { hat: PAL.wood }), pace: 0.85 },
  { path: [[676, -47], [684, -47], [688, -59], [672, -59]], look: outfit("#e0d3b0", "#7a3f34", 2, { bun: true }), pace: 0.9 },
];

interface Walker { readonly body: Character; readonly path: readonly (readonly [number, number])[]; readonly at: Vector3; readonly pace: number; readonly id: string; next: number; yaw: number; speed: number; rest: number }

/** Tenderos en su mostrador y gente que pasea. Solo se mueven cuando el jugador anda en la ciudad. */
export class People {
  readonly #keepers: { readonly id: KeeperId; readonly body: Character; readonly yaw: number }[] = [];
  readonly #vendors: { readonly body: Character; readonly yaw: number }[] = [];
  readonly #walkers: Walker[] = [];
  readonly #colliders: Colliders;

  constructor(scene: Object3D, colliders: Colliders, spots: CitySpots) {
    this.#colliders = colliders;
    for (const id of Object.keys(KEEPERS) as KeeperId[]) {
      const p = spots.keepers[id], body = new Character(neighbor(KEEPERS[id]));
      body.root.position.set(p.x, colliders.floorAt(p.x, p.z), p.z); body.root.rotation.y = p.yaw; body.root.visible = false;
      if (id === "fuel") colliders.addCircle(p.x, p.z, 0.28);
      this.#keepers.push({ id, body, yaw: p.yaw }); scene.add(body.root);
    }
    spots.vendors.forEach((p, i) => {
      const look = VENDORS[i];
      if (!look) return;
      const body = new Character(neighbor(look));
      body.root.position.set(p.x, colliders.floorAt(p.x, p.z), p.z); body.root.rotation.y = p.yaw; body.root.visible = false;
      this.#vendors.push({ body, yaw: p.yaw }); scene.add(body.root);
    });
    WALKS.forEach((w, i) => {
      const body = new Character(neighbor(w.look)), [x, z] = w.path[0] ?? [0, 0];
      body.root.visible = false; scene.add(body.root);
      this.#walkers.push({ body, path: w.path, at: new Vector3(x, colliders.floorAt(x, z), z), pace: w.pace, id: `persona-${i}`, next: 1, yaw: 0, speed: 0, rest: 0 });
    });
  }

  update(dt: number, player: Vector3, camera: Vector3, vehicleSpeed: number, open: (shop: ShopId) => boolean, night: number): void {
    const inTown = player.x > 575, inHills = player.z > 240, floorAt = (x: number, z: number, y: number): number => this.#colliders.floorAt(x, z, y), base = { effort: 0, pulling: false, lineDirection: null, floorAt, watch: player } as const;
    for (const k of this.#keepers) {
      const { root } = k.body, away = Math.hypot(camera.x - root.position.x, camera.z - root.position.z);
      root.visible = (k.id === "fonda" ? inHills : inTown) && away < 70 && open(k.id);
      if (!root.visible) continue;
      // Voltea a ver a quien se acerca
      const dx = player.x - root.position.x, dz = player.z - root.position.z, look = Math.hypot(dx, dz) < 5 ? k.yaw + MathUtils.clamp(angleDelta(k.yaw, Math.atan2(dx, dz)), -0.6, 0.6) : k.yaw;
      root.rotation.y += angleDelta(root.rotation.y, look) * (1 - Math.exp(-4 * dt));
      k.body.update(dt, { ...base, speed: 0, stance: k.id === "fuel" || k.id === "dealer" || k.id === "central" ? "free" : "counter" });
    }
    for (const v of this.#vendors) {
      const { root } = v.body;
      root.visible = inTown && Math.hypot(camera.x - root.position.x, camera.z - root.position.z) < 34 && open("market");
      if (root.visible) v.body.update(dt, { ...base, speed: 0, stance: "counter" });
    }
    this.#walkers.forEach((w, i) => {
      const out = inTown && (night < 0.6 || i % 3 === 0);
      w.body.root.visible = out && Math.hypot(camera.x - w.at.x, camera.z - w.at.z) < 85;
      if (!out) { this.#colliders.setMoving(w.id, null); return; }
      const [gx, gz] = w.path[w.next] ?? [w.at.x, w.at.z], dx = gx - w.at.x, dz = gz - w.at.z, left = Math.hypot(dx, dz), near = Math.hypot(player.x - w.at.x, player.z - w.at.z), wait = near < (vehicleSpeed > 1 ? 4.5 : 1.3) || w.rest > 0;
      w.rest = Math.max(0, w.rest - dt);
      if (left < 0.4) { w.next = (w.next + 1) % w.path.length; if (Math.random() < 0.45) w.rest = 2 + Math.random() * 5; }
      w.speed = MathUtils.damp(w.speed, wait ? 0 : w.pace, 6, dt);
      const goal = near < 3 && wait && w.rest <= 0 ? Math.atan2(player.x - w.at.x, player.z - w.at.z) : wait ? w.yaw : Math.atan2(dx, dz);
      w.yaw += angleDelta(w.yaw, goal) * (1 - Math.exp(-5 * dt));
      const step = w.speed * dt, free = this.#colliders.push(w.at.x + Math.sin(w.yaw) * step, w.at.z + Math.cos(w.yaw) * step, 0.26, w.id);
      w.at.set(free.x, MathUtils.damp(w.at.y, this.#colliders.floorAt(free.x, free.z, w.at.y), 14, dt), free.z);
      this.#colliders.setMoving(w.id, { x: w.at.x, z: w.at.z, yaw: 0, halfX: 0.17, halfZ: 0.17 });
      w.body.root.position.copy(w.at); w.body.root.rotation.y = w.yaw;
      if (w.body.root.visible) w.body.update(dt, { ...base, speed: w.speed, stance: "free" });
    });
  }
}
