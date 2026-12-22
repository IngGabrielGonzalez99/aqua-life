import { Matrix4, Quaternion, Vector3 } from "three";
import type { Object3D } from "three";

const root = new Vector3(), dir = new Vector3(), hinge = new Vector3(), joint = new Vector3(), side = new Vector3(), tip = new Vector3(), yAxis = new Vector3(), zAxis = new Vector3();
const basis = new Matrix4(), world = new Quaternion(), parentWorld = new Quaternion();

function orient(bone: Object3D, along: Vector3): void {
  yAxis.copy(along).negate();
  zAxis.crossVectors(hinge, yAxis).normalize();
  basis.makeBasis(hinge, yAxis, zAxis);
  world.setFromRotationMatrix(basis);
  bone.parent?.getWorldQuaternion(parentWorld);
  bone.quaternion.copy(parentWorld.invert().multiply(world));
  bone.updateWorldMatrix(false, false);
}

/**
 * Lleva el extremo de dos huesos hasta `target` (mundo). Los huesos apuntan a -Y en reposo y doblan sobre X.
 * `pole` indica hacia dónde sale la articulación; `bend` es 1 en rodillas y -1 en codos.
 */
export function solveTwoBone(upper: Object3D, lower: Object3D, target: Vector3, pole: Vector3, bend: 1 | -1, upperLength: number, lowerLength: number): void {
  upper.getWorldPosition(root);
  dir.subVectors(target, root);
  const reach = Math.min(dir.length(), (upperLength + lowerLength) * 0.999);
  dir.normalize();
  hinge.crossVectors(side.copy(dir).negate(), pole).multiplyScalar(bend);
  if (hinge.lengthSq() < 1e-6) hinge.set(1, 0, 0);
  hinge.normalize();
  const along = (upperLength ** 2 - lowerLength ** 2 + reach ** 2) / (2 * reach), out = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
  side.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  joint.copy(root).addScaledVector(dir, along).addScaledVector(side, out);
  tip.copy(root).addScaledVector(dir, reach);
  orient(upper, side.subVectors(joint, root).normalize());
  orient(lower, side.subVectors(tip, joint).normalize());
}
