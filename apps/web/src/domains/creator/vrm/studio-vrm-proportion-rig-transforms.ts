import * as THREE from "three";

// glTF stores transforms as float32, so an exact uniform scale can arrive 1-2 ULPs apart
// (1 / 1.00000012 / 1). Admit that noise; keep materially non-uniform hierarchies fail-closed.
// Non-neutral writes collapse the admitted noise back to one scalar so it is never amplified.
const SCALE_EPSILON = 1e-6;
export const TRANSFORM_EPSILON = 1e-12;
const QUATERNION_UNIT_EPSILON = 1e-6;

/** 슬라이더 연속 갱신 시 `Matrix4`/`Vector3` 임시 객체 할당을 제거하는 모듈 스크래치. */
const _scratchMatrix = new THREE.Matrix4();
const _scratchScale = new THREE.Vector3();

export function allFinite(values: readonly number[]) {
  for (let i = 0; i < values.length; i += 1) {
    if (!Number.isFinite(values[i])) return false;
  }
  return true;
}

export function isFiniteVector3(v: THREE.Vector3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

export function isUniformPositiveScale(scale: THREE.Vector3) {
  if (!isFiniteVector3(scale) || scale.x <= 0 || scale.y <= 0 || scale.z <= 0) return false;
  const magnitude = Math.max(Math.abs(scale.x), Math.abs(scale.y), Math.abs(scale.z));
  const spread = Math.max(scale.x, scale.y, scale.z) - Math.min(scale.x, scale.y, scale.z);
  return spread <= SCALE_EPSILON * magnitude;
}

function isUnitQuaternion(quaternion: THREE.Quaternion) {
  if (
    !Number.isFinite(quaternion.x) ||
    !Number.isFinite(quaternion.y) ||
    !Number.isFinite(quaternion.z) ||
    !Number.isFinite(quaternion.w)
  ) {
    return false;
  }
  return Math.abs(quaternion.lengthSq() - 1) <= QUATERNION_UNIT_EPSILON;
}

export function isFiniteInvertibleMatrix(matrix: THREE.Matrix4) {
  const determinant = matrix.determinant();
  return (
    allFinite(matrix.elements) &&
    Number.isFinite(determinant) &&
    Math.abs(determinant) > TRANSFORM_EPSILON
  );
}

function hasAutoUpdatedInvertibleLocalMatrix(node: THREE.Object3D) {
  if (node.matrixAutoUpdate !== true || node.matrixWorldAutoUpdate !== true) return false;
  return isFiniteInvertibleMatrix(
    _scratchMatrix.compose(node.position, node.quaternion, node.scale),
  );
}

function hasSafeTransform(node: THREE.Object3D) {
  return (
    isFiniteVector3(node.position) &&
    isUnitQuaternion(node.quaternion) &&
    isUniformPositiveScale(node.scale) &&
    hasAutoUpdatedInvertibleLocalMatrix(node)
  );
}

/**
 * True when a non-uniform scale on `node` cannot reach anything rotatable below it. Humanoid
 * membership is not the test (an accessory/spring hierarchy below a head would still inherit
 * shear from a rotation). Safety means every immediate child cancels the non-uniform part
 * **without rotating** -- what the generated avatar's inverse-scale `HairRoot` pivot does.
 * A node with no children passes vacuously.
 */
export function containsNonUniformScale(node: THREE.Object3D) {
  if (isUniformPositiveScale(node.scale)) return true;
  for (let i = 0; i < node.children.length; i += 1) {
    const child = node.children[i]!;
    if (!isUnitQuaternion(child.quaternion)) return false;
    if (Math.abs(child.quaternion.w) < 1 - QUATERNION_UNIT_EPSILON) return false;
    _scratchScale.set(
      node.scale.x * child.scale.x,
      node.scale.y * child.scale.y,
      node.scale.z * child.scale.z,
    );
    if (!isUniformPositiveScale(_scratchScale)) return false;
  }
  return true;
}

/**
 * A leaf bone (no humanoid bone beneath it) may carry a non-uniform rest scale -- the sculpting
 * convention (`studio-vrm-humanoid-rig.ts`): shape lives on leaves so no rotated child inherits
 * shear. Everything else must still be finite, positive and invertible.
 */
function hasSafeLeafTransform(node: THREE.Object3D) {
  return (
    isFiniteVector3(node.position) &&
    isUnitQuaternion(node.quaternion) &&
    isFiniteVector3(node.scale) &&
    node.scale.x > 0 &&
    node.scale.y > 0 &&
    node.scale.z > 0 &&
    hasAutoUpdatedInvertibleLocalMatrix(node)
  );
}

export function classifyProportionFrame(
  node: THREE.Object3D,
  root: THREE.Object3D,
  carriesBones: boolean,
  allowUnmodifiedSourceRig: boolean,
) {
  if (node === root) return hasSafeLeafTransform(node) ? "editable" : "invalid";
  if (!carriesBones) return hasSafeLeafTransform(node) && containsNonUniformScale(node) ? "editable" : "invalid";
  if (hasSafeTransform(node)) return "editable";
  if (allowUnmodifiedSourceRig && hasSafeLeafTransform(node)) {
    // 오리온 양쪽 대퇴의 축별 차이는 최대 0.0031%다. 원본 재생에만 0.01%까지 허용한다.
    const { x, y, z } = node.scale;
    const max = Math.max(x, y, z);
    if (max - Math.min(x, y, z) <= max * 0.0001) return "original";
  }
  return "invalid";
}

export type OwnedTransform = {
  readonly node: THREE.Object3D;
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  readonly scale: THREE.Vector3;
};

export function allocateOwnedTransformBuffer(
  root: THREE.Object3D,
  captures: readonly { readonly node: THREE.Object3D }[],
): readonly OwnedTransform[] {
  const out: OwnedTransform[] = [
    { node: root, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: new THREE.Vector3() },
  ];
  for (let i = 0; i < captures.length; i += 1) {
    out.push({
      node: captures[i]!.node,
      position: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      scale: new THREE.Vector3(),
    });
  }
  return out;
}

export function captureOwnedTransformsInto(
  buffer: readonly OwnedTransform[],
): readonly OwnedTransform[] {
  for (let i = 0; i < buffer.length; i += 1) {
    const entry = buffer[i]!;
    entry.position.copy(entry.node.position);
    entry.quaternion.copy(entry.node.quaternion);
    entry.scale.copy(entry.node.scale);
  }
  return buffer;
}

export function restoreOwnedTransforms(
  root: THREE.Object3D,
  transforms: readonly OwnedTransform[],
): void {
  for (let i = 0; i < transforms.length; i += 1) {
    const transform = transforms[i]!;
    transform.node.position.copy(transform.position);
    transform.node.quaternion.copy(transform.quaternion);
    transform.node.scale.copy(transform.scale);
    transform.node.updateMatrix();
  }
  root.updateMatrixWorld(true);
}
