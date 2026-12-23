import { Color, IcosahedronGeometry, InstancedMesh, MeshStandardMaterial, Object3D, Vector3 } from "three";
import type { Object3D as Root } from "three";

const MAX = 44;
interface Puff { readonly at: Vector3; readonly drift: Vector3; age: number; life: number; size: number }

/** Polvo de las ruedas en la tierra, humo del escape y del ahumadero. */
export class Dust {
  readonly #mesh = new InstancedMesh(new IcosahedronGeometry(1, 1), new MeshStandardMaterial({ color: "#ffffff", transparent: true, opacity: 0.32, roughness: 1, depthWrite: false }), MAX);
  readonly #puffs: Puff[] = Array.from({ length: MAX }, () => ({ at: new Vector3(), drift: new Vector3(), age: 1, life: 1, size: 0 }));
  readonly #dummy = new Object3D();
  #next = 0;

  constructor(scene: Root) {
    this.#mesh.frustumCulled = false;
    this.#mesh.renderOrder = 3;
    for (let i = 0; i < MAX; i++) this.#mesh.setColorAt(i, new Color("#b59a78"));
    this.#mesh.visible = false;
    scene.add(this.#mesh);
  }

  puff(at: Vector3, size: number, color: string, rise: number, lasts = 1): void {
    const i = this.#next, p = this.#puffs[i];
    this.#next = (i + 1) % MAX;
    if (!p) return;
    p.at.copy(at); p.drift.set((Math.random() - 0.5) * 0.7, rise, (Math.random() - 0.5) * 0.7); p.age = 0; p.life = (0.8 + Math.random() * 0.6) * lasts; p.size = size;
    this.#mesh.setColorAt(i, new Color(color));
    if (this.#mesh.instanceColor) this.#mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number): void {
    let alive = false;
    this.#puffs.forEach((p, i) => {
      p.age += dt;
      const t = p.age / p.life, live = t < 1;
      alive ||= live;
      p.at.addScaledVector(p.drift, dt);
      this.#dummy.position.copy(p.at);
      // Crece y se cierra: así desaparece sin ordenar transparencias
      this.#dummy.scale.setScalar(live ? p.size * (0.35 + t * 1.3) * Math.min(1, (1 - t) * 2.4) : 0);
      this.#dummy.updateMatrix();
      this.#mesh.setMatrixAt(i, this.#dummy.matrix);
    });
    this.#mesh.visible = alive;
    this.#mesh.instanceMatrix.needsUpdate = true;
  }
}
