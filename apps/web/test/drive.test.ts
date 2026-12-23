import { describe, expect, it } from "vitest";
import { vehicles } from "@aqua/content";
import { performanceOf } from "@aqua/sim";
import { Drive } from "../src/vehicles/drive.ts";
import { Colliders } from "../src/world/colliders.ts";
import { groundHeight } from "../src/world/heightfield.ts";
import { alongRoad, BRIDGE, inCity, inStreet, ROAD_LENGTH, roadAt } from "../src/world/route.ts";
import { surfaceAt } from "../src/world/surfaces.ts";

const FRESH = { speed: 1, accel: 1, brake: 1 };
function setup(id: string) {
  const def = vehicles.find((v) => v.id === id);
  if (!def) throw new Error(id);
  const world = new Colliders();
  world.addPlatform({ x: BRIDGE.x, z: BRIDGE.z, yaw: 0, halfX: BRIDGE.halfLength + 0.4, halfZ: 3.8, top: BRIDGE.y });
  const drive = new Drive(def, { floorAt: (x, z, y) => world.floorAt(x, z, y), blocksWheels: (x, y, z) => world.blocksWheels(x, y, z), push: (x, z, r) => world.push(x, z, r), surfaceAt });
  return { def, drive, world };
}
/** Conductor prudente: mira adelante y frena si la curva lo pide. */
function follow(drive: Drive, grip: number, toCity: boolean, dt = 1 / 30): void {
  const here = roadAt(drive.x, drive.z), way = toCity ? 1 : -1, ahead = 5 + Math.abs(drive.speed) * 0.55, aim = alongRoad(here.s + way * ahead, toCity ? -1.5 : 1.5);
  const turn = Math.atan2(Math.sin(Math.atan2(aim.x - drive.x, aim.z - drive.z) - drive.yaw), Math.cos(Math.atan2(aim.x - drive.x, aim.z - drive.z) - drive.yaw));
  const bend = Math.max(...[10, 20, 32].map((d) => { const a = alongRoad(here.s + way * d), b = alongRoad(here.s + way * (d + 10)); return Math.abs(Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw))) / 10; })), safe = Math.sqrt((grip * 0.7) / Math.max(0.002, bend));
  drive.update(dt, { throttle: drive.speed > safe ? -1 : 1, steer: Math.max(-1, Math.min(1, turn * 3)), handbrake: false }, FRESH, "running");
}

describe("carretera", () => {
  it("es continua y su altura coincide con el terreno", () => {
    for (let s = 40; s < ROAD_LENGTH - 5; s += 3) {
      const p = alongRoad(s);
      if (Math.abs(p.x - BRIDGE.x) < BRIDGE.halfLength + 6) continue;
      expect(Math.abs(groundHeight(p.x, p.z) - p.y)).toBeLessThan(0.12);
    }
  });
  it("termina en la calle principal", () => { const end = alongRoad(ROAD_LENGTH); expect(inCity(end.x, end.z) && inStreet(end.x, end.z)).toBe(true); });
});

describe("sin quedarse atrapado", () => {
  it("el terreno llega a los dos extremos del puente", () => {
    for (const side of [-1, 1]) { const x = BRIDGE.x + side * (BRIDGE.halfLength + 0.5); expect(Math.abs(groundHeight(x, BRIDGE.z) - BRIDGE.y)).toBeLessThan(0.3); }
  });
  for (const id of ["bicycle", "pickup", "truck"]) it(`${id} sale en reversa de la orilla del río y del lago`, () => {
    for (const [x, z, yaw] of [[482, -80, Math.PI / 2], [18, -1, -Math.PI / 2], [18, 1, -2.2]] as const) {
      const { drive } = setup(id);
      drive.place(x, z, yaw);
      // A fondo contra la orilla, con volantazos, y luego de reversa
      for (let t = 0; t < 9; t += 1 / 30) drive.update(1 / 30, { throttle: 1, steer: Math.sin(t * 2), handbrake: false }, FRESH, "running");
      const from = { x: drive.x, z: drive.z };
      for (let t = 0; t < 6; t += 1 / 30) drive.update(1 / 30, { throttle: -1, steer: 0, handbrake: false }, FRESH, "running");
      expect(Math.hypot(drive.x - from.x, drive.z - from.z)).toBeGreaterThan(3);
    }
  });
});

describe("manejo", () => {
  for (const [id, atLeast, atMost] of [["bicycle", 85, 160], ["motorcycle", 35, 70], ["pickup", 30, 70]] as const) it(`${id} va y vuelve por la carretera sin salirse ni golpearse`, () => {
    const { def, drive } = setup(id);
    for (const toCity of [true, false]) {
      const start = alongRoad(toCity ? 8 : ROAD_LENGTH - 8);
      drive.place(start.x, start.z, start.yaw + (toCity ? 0 : Math.PI));
      let seconds = 0, worst = 0, hit = 0;
      while (seconds < 240 && (toCity ? roadAt(drive.x, drive.z).s < ROAD_LENGTH - 20 : roadAt(drive.x, drive.z).s > 14)) { follow(drive, def.handling.grip, toCity); seconds += 1 / 30; worst = Math.max(worst, roadAt(drive.x, drive.z).d); hit = Math.max(hit, drive.impact); }
      expect(seconds).toBeGreaterThan(atLeast);
      expect(seconds).toBeLessThan(atMost);
      expect(worst).toBeLessThan(4.2);
      expect(hit).toBe(0);
    }
  });

  it("cargada tarda más en alcanzar velocidad y en detenerse", () => {
    const run = (share: number): { reach: number; stop: number } => {
      const { def, drive } = setup("pickup"), perf = performanceOf(def, share, 1);
      drive.place(640, -30, Math.PI / 2);
      let reach = 0;
      while (drive.kmh < 40 && reach < 30) { drive.update(1 / 60, { throttle: 1, steer: 0, handbrake: false }, perf, "running"); reach += 1 / 60; }
      const from = drive.x;
      while (drive.speed > 0.2) drive.update(1 / 60, { throttle: -1, steer: 0, handbrake: false }, perf, "running");
      return { reach, stop: drive.x - from };
    };
    const empty = run(0), full = run(1);
    expect(full.reach).toBeGreaterThan(empty.reach * 1.5);
    expect(full.stop).toBeGreaterThan(empty.stop * 1.2);
  });

  it("un muro la detiene y avisa la fuerza del golpe", () => {
    const { drive, world } = setup("pickup");
    world.addBlock({ x: 700, z: -30, yaw: 0, halfX: 1, halfZ: 6 });
    drive.place(650, -30, Math.PI / 2);
    let hit = 0;
    for (let t = 0; t < 8; t += 1 / 60) { drive.update(1 / 60, { throttle: 1, steer: 0, handbrake: false }, FRESH, "running"); hit = Math.max(hit, drive.impact); }
    expect(hit).toBeGreaterThan(8);
    expect(drive.x).toBeLessThan(697);
  });

  it("no entra al lago ni al río", () => {
    const { drive } = setup("motorcycle");
    drive.place(490, -40, Math.PI / 2);
    for (let t = 0; t < 12; t += 1 / 60) drive.update(1 / 60, { throttle: 1, steer: 0, handbrake: false }, FRESH, "running");
    expect(groundHeight(drive.x, drive.z)).toBeGreaterThan(1.9);
  });

  it("en el campo va mucho más despacio", () => {
    const { drive } = setup("motorcycle");
    const p = alongRoad(150, 14);
    drive.place(p.x, p.z, p.yaw);
    for (let t = 0; t < 2; t += 1 / 60) drive.update(1 / 60, { throttle: 1, steer: 0, handbrake: false }, FRESH, "running");
    expect(drive.kmh).toBeLessThan(28);
    expect(drive.offroad).toBeGreaterThan(3);
  });
});
