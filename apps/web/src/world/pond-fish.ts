import type { Vector3 } from "three";
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, MathUtils, MeshStandardMaterial, Object3D } from "three";
import type { LotView } from "@aqua/sim";
import { fishGeometry, fishLength } from "../fishing/fish-model.ts";
import { angleDelta } from "../player/player.ts";
import { pondLevel, siteShape } from "./heightfield.ts";
import type { Site } from "./heightfield.ts";

const MAX_FISH = 70, MAX_DEAD = 14;
const { clamp, damp, lerp } = MathUtils;

interface Swimmer { x: number; z: number; y: number; yaw: number; pitch: number; speed: number; phase: number; readonly a: number; readonly r: number; readonly pace: number; readonly size: number; readonly depth: number }

/** Material del pez con el coleteo hecho en la tarjeta gráfica: cada pez trae su fase. */
const swimMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1, side: 2 });
swimMaterial.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 swim;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nfloat back = .5 - position.x; transformed.z += sin(swim.x + position.x * 5.) * swim.y * back * back;");
};

export interface FishMood { /** Dónde flota la comida, si hay. */ readonly food: Vector3 | null; /** El jugador, si está en la orilla. */ readonly visitor: Vector3 | null; readonly o2: number; readonly comfortO2: number }

/** Los peces de un estanque: cada uno nada, y la etapa y el estado del lote deciden cómo. */
export class PondFish {
  readonly mesh: InstancedMesh;
  readonly dead: InstancedMesh;
  readonly speciesId: string;
  /** Un pez rompió la superficie. */
  onSurface: (x: number, z: number, power: number) => void = () => undefined;
  readonly #site: Site;
  readonly #level: number;
  readonly #swim = new InstancedBufferAttribute(new Float32Array(MAX_FISH * 2), 2);
  readonly #fish: Swimmer[];
  readonly #dummy = new Object3D();
  #time = Math.random() * 50;
  #shownKg = 0;

  constructor(site: Site, speciesId: string) {
    this.#site = site;
    this.#level = pondLevel(site);
    this.speciesId = speciesId;
    const geometry = fishGeometry(speciesId).clone();
    this.#swim.setUsage(DynamicDrawUsage);
    geometry.setAttribute("swim", this.#swim);
    this.mesh = new InstancedMesh(geometry, swimMaterial, MAX_FISH);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.dead = new InstancedMesh(fishGeometry(speciesId), new MeshStandardMaterial({ vertexColors: true, color: "#cfcabc", roughness: 0.6, side: 2 }), MAX_DEAD);
    this.mesh.frustumCulled = this.dead.frustumCulled = false;
    this.mesh.count = this.dead.count = 0;
    this.#fish = Array.from({ length: MAX_FISH }, () => {
      const a = Math.random() * 6.28, r = Math.sqrt(Math.random());
      return { x: site.x + Math.cos(a) * r * site.rx * 0.6, z: site.z + Math.sin(a) * r * site.rz * 0.6, y: this.#level - 0.3, yaw: Math.random() * 6.28, pitch: 0, speed: 0.2, phase: Math.random() * 6, a, r, pace: 0.75 + Math.random() * 0.5, size: 0.86 + Math.random() * 0.28, depth: Math.random() };
    });
  }

  update(dt: number, lot: LotView | null, dead: number, mood: FishMood): void {
    this.#time += dt;
    this.#drawDead(lot, dead);
    if (lot === null) { this.mesh.count = 0; return; }
    const site = this.#site, t = this.#time, kg = lot.avgG / 1000;
    this.#shownKg = this.#shownKg === 0 ? kg : damp(this.#shownKg, kg, 2, dt);
    const share = clamp(lot.avgG / 500, 0, 1), exaggerate = lerp(1.9, 1.05, clamp(share * 2.5, 0, 1)), length = fishLength(lot.speciesId, this.#shownKg) * exaggerate;
    // Los pequeños van en bola y nerviosos; los grandes se reparten y nadan despacio
    const spread = { fry: 0.2, juvenile: 0.34, growout: 0.56, market: 0.7 }[lot.stage], cruise = { fry: 0.34, juvenile: 0.42, growout: 0.36, market: 0.26 }[lot.stage] * (1 - 0.55 * lot.sick) * (1 - 0.35 * lot.stress);
    const gasping = clamp((mood.comfortO2 * 0.8 - mood.o2) / (mood.comfortO2 * 0.35), 0, 1), hungry = lot.hunger > 0.45 && mood.visitor !== null;
    const cx = site.x + Math.cos(t * 0.09) * site.rx * 0.36, cz = site.z + Math.sin(t * 0.13) * site.rz * 0.34;
    const count = Math.min(MAX_FISH, lot.count);
    for (let i = 0; i < count; i++) {
      const f = this.#fish[i];
      if (f === undefined) continue;
      const sickly = i < lot.sick * count, gasp = gasping > 0 && i / count < gasping, eats = mood.food !== null && lot.hunger > 0.03 && !sickly;
      let tx = cx + Math.cos(f.a + t * 0.21 * f.pace) * f.r * site.rx * spread, tz = cz + Math.sin(f.a + t * 0.21 * f.pace) * f.r * site.rz * spread, pace = cruise * f.pace, depth = lerp(0.12, 0.5, f.depth) + share * 0.12;
      if (eats && mood.food) { const w = f.a + t * 2.2 * f.pace; tx = mood.food.x + Math.cos(w) * (0.15 + f.r * 0.75); tz = mood.food.z + Math.sin(w) * (0.15 + f.r * 0.75); pace = lerp(0.7, 1.5, lot.hunger) * f.pace; depth = 0.05 + f.depth * 0.18; }
      else if (hungry && mood.visitor && !gasp) { tx = mood.visitor.x + Math.cos(f.a) * f.r * 1.3; tz = mood.visitor.z + Math.sin(f.a) * f.r * 1.1; pace *= 1.3; depth = 0.08 + f.depth * 0.25; }
      else if (gasp) { pace *= 0.3; depth = 0.015; }
      if (sickly) { pace *= 0.4; depth = 0.06 + f.depth * 0.1; }
      // Dentro del estanque: el objetivo se acerca al centro hasta caber
      const q = siteShape(site, tx, tz);
      if (q > 0.8) { tx = site.x + ((tx - site.x) * 0.8) / q; tz = site.z + ((tz - site.z) * 0.8) / q; }
      const dx = tx - f.x, dz = tz - f.z, far = Math.hypot(dx, dz), before = f.yaw;
      if (far > 0.05) f.yaw += angleDelta(f.yaw, Math.atan2(-dz, dx)) * (1 - Math.exp(-(eats ? 5 : 1.9) * dt));
      f.speed = damp(f.speed, pace * clamp(0.35 + far, 0.35, 1.6), 2.4, dt);
      const nx = f.x + Math.cos(f.yaw) * f.speed * dt, nz = f.z - Math.sin(f.yaw) * f.speed * dt, edge = siteShape(site, nx, nz);
      if (edge < 0.86 || edge < siteShape(site, f.x, f.z)) { f.x = nx; f.z = nz; }
      const y = this.#level - depth * (site.canal ? 0.62 : 1) - length * 0.12, rise = y - f.y;
      f.y = damp(f.y, y, eats ? 4 : 1.2, dt);
      f.pitch = damp(f.pitch, gasp ? 0.6 : clamp(rise * 1.2, -0.4, 0.4), 3, dt);
      f.phase += dt * (3 + (f.speed / Math.max(0.05, length)) * 3.2);
      this.#dummy.position.set(f.x, f.y, f.z);
      this.#dummy.rotation.set(sickly ? 0.55 * Math.sin(t * 0.7 + f.a) : 0, f.yaw, f.pitch, "YXZ");
      this.#dummy.scale.setScalar(length * f.size);
      this.#dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.#dummy.matrix);
      this.#swim.setXY(i, f.phase, 0.16 + Math.min(0.2, Math.abs(angleDelta(before, f.yaw)) / Math.max(dt, 1e-3) * 0.05));
      if (eats && far < 0.9 && Math.random() < dt * 0.35 * (0.3 + share)) this.onSurface(f.x, f.z, 0.1 + 0.3 * share);
      else if (gasp && Math.random() < dt * 0.15) this.onSurface(f.x, f.z, 0);
    }
    // De vez en cuando uno rompe la superficie: se nota que el estanque está vivo
    if (Math.random() < dt * 0.12 * share) { const f = this.#fish[Math.floor(Math.random() * count)]; if (f) this.onSurface(f.x, f.z, 0.15 + 0.25 * share); }
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = this.#swim.needsUpdate = true;
  }

  #drawDead(lot: LotView | null, dead: number): void {
    const count = Math.min(MAX_DEAD, dead), length = fishLength(this.speciesId, Math.max(0.02, (lot?.avgG ?? this.#shownKg * 1000) / 1000)) * 1.15;
    for (let i = 0; i < count; i++) {
      const a = i * 2.4 + 0.6, r = 0.62 + (i % 5) * 0.05;
      this.#dummy.position.set(this.#site.x + Math.cos(a + Math.sin(this.#time * 0.05 + i) * 0.08) * this.#site.rx * r, this.#level + 0.004 + Math.sin(this.#time * 1.1 + i) * 0.006, this.#site.z + Math.sin(a) * this.#site.rz * r);
      this.#dummy.rotation.set(Math.PI / 2 + 0.25, a * 3, 0, "YXZ");
      this.#dummy.scale.setScalar(length);
      this.#dummy.updateMatrix();
      this.dead.setMatrixAt(i, this.#dummy.matrix);
    }
    this.dead.count = count;
    this.dead.instanceMatrix.needsUpdate = count > 0;
  }

  dispose(): void { this.mesh.removeFromParent(); this.dead.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.dispose(); this.dead.dispose(); }
}
