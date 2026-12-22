import { IcosahedronGeometry, InstancedMesh, MeshBasicMaterial, Object3D, Vector3 } from "three";
import type { Color, Scene } from "three";

interface Drop { readonly at: Vector3; readonly velocity: Vector3; life: number; size: number; floor: number }

/** Gotas de las salpicaduras. Una sola malla instanciada. */
export class Droplets {
  readonly #drops: Drop[] = Array.from({ length: 90 }, () => ({ at: new Vector3(), velocity: new Vector3(), life: 0, size: 0, floor: 0 }));
  readonly #mesh = new InstancedMesh(new IcosahedronGeometry(1, 0), new MeshBasicMaterial({ transparent: true, opacity: 0.8 }), 90);
  readonly #dummy = new Object3D();
  #next = 0;
  #active = false;

  constructor(scene: Scene) { this.#mesh.frustumCulled = false; this.#mesh.count = 0; scene.add(this.#mesh); }

  /** `level` es la altura del agua: 0 en el lago. */
  splash(x: number, z: number, power: number, level = 0): void {
    const count = Math.round(8 + power * 22);
    for (let i = 0; i < count; i++) {
      const drop = this.#drops[this.#next];
      this.#next = (this.#next + 1) % this.#drops.length;
      if (drop === undefined) continue;
      const a = Math.random() * 6.28, out = (0.25 + Math.random() * 0.9) * (0.5 + power);
      drop.at.set(x + Math.cos(a) * 0.05, level + 0.02, z + Math.sin(a) * 0.05);
      drop.floor = level;
      drop.velocity.set(Math.cos(a) * out, (1.1 + Math.random() * 1.9) * (0.55 + power * 0.8), Math.sin(a) * out);
      drop.life = 1;
      drop.size = (0.008 + Math.random() * 0.016) * (0.8 + power * 0.7);
    }
    this.#active = true;
  }

  update(dt: number, light: Color): void {
    if (!this.#active) return;
    this.#mesh.material.color.copy(light).multiplyScalar(0.8).addScalar(0.06);
    let alive = 0;
    for (const drop of this.#drops) {
      if (drop.life <= 0) continue;
      drop.velocity.y -= 9.8 * dt;
      drop.at.addScaledVector(drop.velocity, dt);
      if (drop.at.y < drop.floor) { drop.life = 0; continue; }
      this.#dummy.position.copy(drop.at);
      this.#dummy.scale.set(drop.size, drop.size * (1 + Math.abs(drop.velocity.y) * 0.35), drop.size);
      this.#dummy.updateMatrix();
      this.#mesh.setMatrixAt(alive++, this.#dummy.matrix);
    }
    this.#mesh.count = alive;
    this.#mesh.instanceMatrix.needsUpdate = true;
    this.#active = alive > 0;
  }
}
