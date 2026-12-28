import * as THREE from "three";

import type { GarmentPart, Vec3, WardrobeMetrics } from "./studio-vrm-wardrobe";

const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);

/** 재단 때 측정한 좌우·깊이 단면을 원본 VRM 본의 로컬 좌표로 돌려놓는다. */
export function studioVrmGarmentPartMatrix(part: GarmentPart): THREE.Matrix4 {
  const rotation = new THREE.Quaternion();
  if (part.align) {
    const up = new THREE.Vector3(...part.align).normalize();
    const left = part.forward ? up.clone().cross(new THREE.Vector3(...part.forward)) : null;
    if (left && left.lengthSq() > 1e-8) {
      left.normalize();
      rotation.setFromRotationMatrix(new THREE.Matrix4().makeBasis(left, up, left.clone().cross(up)));
    } else if (up.lengthSq() > 1e-8) {
      rotation.setFromUnitVectors(part.shape.kind === "torus" ? FORWARD : UP, up);
    }
  }
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...part.offset), rotation,
    part.squash ? new THREE.Vector3(...part.squash) : new THREE.Vector3(1, 1, 1),
  );
}

/** 바지 윗단을 가슴과 같은 단면에 놓기 위해 척추의 원점·위·앞을 골반 좌표로 옮긴다. */
export function measureSpineInHips(
  hip: THREE.Object3D | null | undefined,
  spine: THREE.Object3D | null | undefined,
  up: THREE.Vector3 | null,
  forward: Vec3 | undefined,
): WardrobeMetrics["spineInHips"] {
  if (!hip || !spine || !up || !forward) return;
  const transform = hip.matrixWorld.clone().invert().multiply(spine.matrixWorld);
  if (!transform.elements.every(Number.isFinite) || Math.abs(transform.determinant()) < 1e-12) return;
  const origin = new THREE.Vector3().setFromMatrixPosition(transform);
  const localUp = up.clone().transformDirection(transform);
  const front = new THREE.Vector3(...forward).transformDirection(transform);
  if (!(localUp.lengthSq() > 0) || !(front.lengthSq() > 0) || Math.abs(front.dot(localUp)) > 0.999) return;
  return { origin: origin.toArray(), up: localUp.toArray(), forward: front.toArray() };
}
