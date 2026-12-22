import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, TorusGeometry, Vector3 } from "three";
import type { BufferAttribute, BufferGeometry } from "three";
import { cylinder, merge, paint, solid } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";

export const ROD_LENGTH = 2.5;
const LOOKS: Readonly<Record<string, { shaft: keyof typeof PAL; grip: keyof typeof PAL }>> = { rod_basic: { shaft: "straw", grip: "leather" }, rod_fiber: { shaft: "teal", grip: "wood" }, rod_carbon: { shaft: "rockDark", grip: "red" } };

/** Caña a lo largo de +Z con la empuñadura en el origen. Se curva hacia donde tira la línea. */
export class Rod {
  readonly group = new Group();
  readonly crank = new Group();
  #shaft: Mesh<BufferGeometry, MeshStandardMaterial> | null = null;
  #rest = new Float32Array();
  readonly #bend = new Vector3();

  setModel(id: string): void {
    this.group.clear();
    const look = LOOKS[id] ?? { shaft: "straw", grip: "leather" };
    const shaft = new CylinderGeometry(0.004, 0.0135, ROD_LENGTH, 6, 14, false).rotateX(Math.PI / 2).translate(0, 0, ROD_LENGTH / 2 - 0.2);
    const rings = Array.from({ length: 5 }, (_, i) => paint(new TorusGeometry(0.013 - i * 0.0014, 0.0025, 4, 8).translate(0, -0.014, 0.65 + i * 0.4), PAL.metal));
    this.#shaft = new Mesh(merge([paint(shaft, PAL[look.shaft], 0.1), ...rings]), new MeshStandardMaterial({ vertexColors: true, roughness: 0.45 }));
    this.#shaft.castShadow = true;
    this.#shaft.frustumCulled = false;
    this.#rest = new Float32Array(this.#shaft.geometry.getAttribute("position").array);
    const grip = solid([cylinder(0.018, 0.021, 0.42, 8, [0, 0, 0.02], PAL[look.grip], [Math.PI / 2, 0, 0]), cylinder(0.012, 0.012, 0.09, 6, [0, -0.05, 0.27], PAL.rockDark), cylinder(0.038, 0.038, 0.055, 10, [0, -0.105, 0.27], PAL.metal, [0, 0, Math.PI / 2])]);
    this.crank.clear();
    this.crank.position.set(0.045, -0.105, 0.27);
    this.crank.add(solid([cylinder(0.006, 0.006, 0.09, 5, [0.005, 0.04, 0], PAL.rockDark), cylinder(0.012, 0.012, 0.035, 6, [0.022, 0.08, 0], PAL.cream, [0, 0, Math.PI / 2])]));
    this.group.add(this.#shaft, grip, this.crank);
  }

  /** `bend` en metros de desplazamiento de la punta, en el espacio de la caña. */
  setBend(bend: Vector3): void {
    if (this.#shaft === null || bend.distanceToSquared(this.#bend) < 1e-7) return;
    this.#bend.copy(bend);
    const attribute = this.#shaft.geometry.getAttribute("position") as BufferAttribute, out = attribute.array as Float32Array;
    for (let i = 0; i < out.length; i += 3) {
      const z = this.#rest[i + 2] ?? 0, t = Math.max(0, z / (ROD_LENGTH - 0.2)) ** 2.1;
      out[i] = (this.#rest[i] ?? 0) + bend.x * t;
      out[i + 1] = (this.#rest[i + 1] ?? 0) + bend.y * t;
      out[i + 2] = z + bend.z * t;
    }
    attribute.needsUpdate = true;
  }

  tip(out: Vector3): Vector3 { return this.group.localToWorld(out.set(0, 0, ROD_LENGTH - 0.2).add(this.#bend)); }
}
