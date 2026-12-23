import * as THREE from "three";

import { sanitizeWardrobeMetrics, type WardrobeMetrics } from "./studio-vrm-wardrobe";
import type {
  StudioVrmXpbdSkirtMetrics,
  StudioVrmXpbdSkirtVec3,
  StudioVrmXpbdSkirtWaistFrame,
} from "./studio-vrm-xpbd-skirt";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

export interface SkirtRigBoneNodes {
  readonly hips: THREE.Object3D;
  readonly spine: THREE.Object3D;
  readonly leftUpperLeg: THREE.Object3D;
  readonly rightUpperLeg: THREE.Object3D;
  readonly leftLowerLeg: THREE.Object3D;
  readonly rightLowerLeg: THREE.Object3D;
  readonly leftFoot: THREE.Object3D | null;
  readonly rightFoot: THREE.Object3D | null;
}

export interface SampledSkirtRig {
  readonly waist: StudioVrmXpbdSkirtWaistFrame;
  readonly points: {
    readonly leftUpperLeg: StudioVrmXpbdSkirtVec3;
    readonly rightUpperLeg: StudioVrmXpbdSkirtVec3;
    readonly leftLowerLeg: StudioVrmXpbdSkirtVec3;
    readonly rightLowerLeg: StudioVrmXpbdSkirtVec3;
    readonly leftFoot: StudioVrmXpbdSkirtVec3 | null;
    readonly rightFoot: StudioVrmXpbdSkirtVec3 | null;
  };
}

/** `useFrame` 핫루프에서 스커트 리깅 프레임을 힙 할당 없이 샘플링하는 재사용 스크래치. */
export interface StudioVrmXpbdSkirtRigScratch {
  readonly hips: THREE.Vector3;
  readonly spine: THREE.Vector3;
  readonly leftUpperLeg: THREE.Vector3;
  readonly rightUpperLeg: THREE.Vector3;
  readonly leftLowerLeg: THREE.Vector3;
  readonly rightLowerLeg: THREE.Vector3;
  readonly leftFoot: THREE.Vector3;
  readonly rightFoot: THREE.Vector3;
  readonly right: THREE.Vector3;
  readonly up: THREE.Vector3;
  readonly forward: THREE.Vector3;
  readonly center: THREE.Vector3;
  readonly values: Float32Array;
  readonly quantized: Int32Array;
}

export function createStudioVrmXpbdSkirtRigScratch(): StudioVrmXpbdSkirtRigScratch {
  return {
    hips: new THREE.Vector3(),
    spine: new THREE.Vector3(),
    leftUpperLeg: new THREE.Vector3(),
    rightUpperLeg: new THREE.Vector3(),
    leftLowerLeg: new THREE.Vector3(),
    rightLowerLeg: new THREE.Vector3(),
    leftFoot: new THREE.Vector3(),
    rightFoot: new THREE.Vector3(),
    right: new THREE.Vector3(),
    up: new THREE.Vector3(),
    forward: new THREE.Vector3(),
    center: new THREE.Vector3(),
    values: new Float32Array(30),
    quantized: new Int32Array(30),
  };
}

function isFiniteVec3(v: THREE.Vector3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

function readSceneLocalInto(
  scene: THREE.Object3D,
  node: THREE.Object3D,
  out: THREE.Vector3,
): boolean {
  node.getWorldPosition(out);
  scene.worldToLocal(out);
  return isFiniteVec3(out);
}

function writeF32Vec3(out: Float32Array, offset: number, vec: THREE.Vector3): void {
  out[offset] = Math.fround(vec.x);
  out[offset + 1] = Math.fround(vec.y);
  out[offset + 2] = Math.fround(vec.z);
}

/**
 * 스커트 리깅 포인트를 사전 할당 스크래치에 기록한다(할당 0건).
 * 유효한 경우 기록된 스칼라 개수(`24` | `27` | `30`)를, 비유한/퇴화 프레임이면 `0`을 반환한다.
 */
export function sampleSkirtRigIntoScratch(
  scene: THREE.Object3D,
  nodes: SkirtRigBoneNodes,
  metrics: WardrobeMetrics,
  scratch: StudioVrmXpbdSkirtRigScratch,
): number {
  scene.updateMatrixWorld(true);
  if (
    !readSceneLocalInto(scene, nodes.hips, scratch.hips)
    || !readSceneLocalInto(scene, nodes.spine, scratch.spine)
    || !readSceneLocalInto(scene, nodes.leftUpperLeg, scratch.leftUpperLeg)
    || !readSceneLocalInto(scene, nodes.rightUpperLeg, scratch.rightUpperLeg)
    || !readSceneLocalInto(scene, nodes.leftLowerLeg, scratch.leftLowerLeg)
    || !readSceneLocalInto(scene, nodes.rightLowerLeg, scratch.rightLowerLeg)
  ) {
    return 0;
  }
  const hasLeftFoot = nodes.leftFoot !== null;
  const hasRightFoot = nodes.rightFoot !== null;
  if (hasLeftFoot && !readSceneLocalInto(scene, nodes.leftFoot!, scratch.leftFoot)) return 0;
  if (hasRightFoot && !readSceneLocalInto(scene, nodes.rightFoot!, scratch.rightFoot)) return 0;

  scratch.right.copy(scratch.leftUpperLeg).sub(scratch.rightUpperLeg).normalize();
  scratch.up.copy(scratch.spine).sub(scratch.hips);
  scratch.up.addScaledVector(scratch.right, -scratch.up.dot(scratch.right)).normalize();
  scratch.forward.copy(scratch.right).cross(scratch.up).normalize();
  if (
    !isFiniteVec3(scratch.right) || !isFiniteVec3(scratch.up) || !isFiniteVec3(scratch.forward)
    || scratch.right.lengthSq() < 0.99 || scratch.up.lengthSq() < 0.99 || scratch.forward.lengthSq() < 0.99
  ) {
    return 0;
  }
  scratch.center.copy(scratch.hips).addScaledVector(scratch.up, metrics.hipsToSpine * 0.55);

  const out = scratch.values;
  writeF32Vec3(out, 0, scratch.center);
  writeF32Vec3(out, 3, scratch.right);
  writeF32Vec3(out, 6, scratch.up);
  writeF32Vec3(out, 9, scratch.forward);
  writeF32Vec3(out, 12, scratch.leftUpperLeg);
  writeF32Vec3(out, 15, scratch.rightUpperLeg);
  writeF32Vec3(out, 18, scratch.leftLowerLeg);
  writeF32Vec3(out, 21, scratch.rightLowerLeg);
  let cursor = 24;
  if (hasLeftFoot) {
    writeF32Vec3(out, cursor, scratch.leftFoot);
    cursor += 3;
  }
  if (hasRightFoot) {
    writeF32Vec3(out, cursor, scratch.rightFoot);
    cursor += 3;
  }
  return cursor;
}

/** 스크래치 좌표가 이전 양자화 값과 일치하는지 무할당으로 비교하고, 변경 시 `lastQuantized`를 갱신한다. */
export function syncQuantizedSkirtRigScratch(
  values: Float32Array,
  count: number,
  lastQuantized: Int32Array,
  hasPrevious: boolean,
): boolean {
  let unchanged = hasPrevious;
  for (let i = 0; i < count; i += 1) {
    const quantized = Math.round(values[i]! * 100_000) | 0;
    if (unchanged && lastQuantized[i] !== quantized) {
      unchanged = false;
    }
    lastQuantized[i] = quantized;
  }
  return unchanged;
}

/** 변경된 프레임에서만 호출되는 결정적 시그니처 문자열 포맷터. */
export function formatSkirtPoseSignature(
  quantized: Int32Array,
  count: number,
  bodyHashLo: number,
  bodyHashHi: number,
): string {
  let out = "";
  for (let i = 0; i < count; i += 1) {
    out = i === 0 ? String(quantized[i]!) : `${out},${quantized[i]!}`;
  }
  return `${out}|body=${bodyHashLo.toString(16)}:${bodyHashHi.toString(16)}`;
}

function clampMetric(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function toVec3Tuple(vector: THREE.Vector3): StudioVrmXpbdSkirtVec3 {
  return [Math.fround(vector.x), Math.fround(vector.y), Math.fround(vector.z)];
}

function sceneLocalPosition(scene: THREE.Object3D, node: THREE.Object3D): THREE.Vector3 | null {
  const world = node.getWorldPosition(new THREE.Vector3());
  const local = scene.worldToLocal(world);
  return isFiniteVec3(local) ? local : null;
}

export function sampleSkirtRigFrame(
  scene: THREE.Object3D,
  nodes: SkirtRigBoneNodes,
  metrics: WardrobeMetrics,
  readPosition: (node: THREE.Object3D) => THREE.Vector3 | null = (node) => sceneLocalPosition(scene, node),
): SampledSkirtRig | null {
  scene.updateMatrixWorld(true);
  const hips = readPosition(nodes.hips);
  const spine = readPosition(nodes.spine);
  const leftUpperLeg = readPosition(nodes.leftUpperLeg);
  const rightUpperLeg = readPosition(nodes.rightUpperLeg);
  const leftLowerLeg = readPosition(nodes.leftLowerLeg);
  const rightLowerLeg = readPosition(nodes.rightLowerLeg);
  const leftFoot = nodes.leftFoot ? readPosition(nodes.leftFoot) : null;
  const rightFoot = nodes.rightFoot ? readPosition(nodes.rightFoot) : null;
  if (
    !hips || !spine || !leftUpperLeg || !rightUpperLeg || !leftLowerLeg || !rightLowerLeg
    || (nodes.leftFoot && !leftFoot) || (nodes.rightFoot && !rightFoot)
  ) return null;

  const right = leftUpperLeg.clone().sub(rightUpperLeg).normalize();
  const suppliedUp = spine.clone().sub(hips);
  const up = suppliedUp.addScaledVector(right, -suppliedUp.dot(right)).normalize();
  const forward = right.clone().cross(up).normalize();
  if (
    !isFiniteVec3(right) || !isFiniteVec3(up) || !isFiniteVec3(forward)
    || right.lengthSq() < 0.99 || up.lengthSq() < 0.99 || forward.lengthSq() < 0.99
  ) return null;
  const center = hips.clone().addScaledVector(up, metrics.hipsToSpine * 0.55);
  return {
    waist: {
      center: toVec3Tuple(center),
      right: toVec3Tuple(right),
      up: toVec3Tuple(up),
      forward: toVec3Tuple(forward),
    },
    points: {
      leftUpperLeg: toVec3Tuple(leftUpperLeg),
      rightUpperLeg: toVec3Tuple(rightUpperLeg),
      leftLowerLeg: toVec3Tuple(leftLowerLeg),
      rightLowerLeg: toVec3Tuple(rightLowerLeg),
      leftFoot: leftFoot ? toVec3Tuple(leftFoot) : null,
      rightFoot: rightFoot ? toVec3Tuple(rightFoot) : null,
    },
  };
}

/** Reconstruct rest rotations in scratch matrices; equipping clothes never resets the user's pose. */
export function sampleCanonicalSkirtRestRig(
  vrm: VRM,
  nodes: SkirtRigBoneNodes,
  metrics: WardrobeMetrics,
): SampledSkirtRig | null {
  const restRotations = new Map<THREE.Object3D, THREE.Quaternion>();
  for (const [name, pose] of Object.entries(vrm.humanoid.rawRestPose ?? {})) {
    const node = vrm.humanoid.getRawBoneNode(name as VRMHumanBoneName);
    if (node && pose?.rotation) restRotations.set(node, new THREE.Quaternion(...pose.rotation));
  }
  const matrices = new Map<THREE.Object3D, THREE.Matrix4>([[vrm.scene, new THREE.Matrix4()]]);
  const matrixFor = (node: THREE.Object3D): THREE.Matrix4 | null => {
    const cached = matrices.get(node);
    if (cached) return cached;
    if (!node.parent) return null;
    const parent = matrixFor(node.parent);
    if (!parent) return null;
    const local = new THREE.Matrix4().compose(node.position, restRotations.get(node) ?? node.quaternion, node.scale);
    const matrix = parent.clone().multiply(local);
    matrices.set(node, matrix);
    return matrix;
  };
  return sampleSkirtRigFrame(vrm.scene, nodes, metrics, (node) => {
    const matrix = matrixFor(node);
    if (!matrix) return null;
    const point = new THREE.Vector3().setFromMatrixPosition(matrix);
    return isFiniteVec3(point) ? point : null;
  });
}

export function deriveStudioVrmXpbdSkirtMetrics(
  rawMetrics: WardrobeMetrics,
): StudioVrmXpbdSkirtMetrics {
  const metrics = sanitizeWardrobeMetrics(rawMetrics);
  const upperLeg = (metrics.upperLeg.left.len + metrics.upperLeg.right.len) * 0.5;
  const lowerLeg = (metrics.lowerLeg.left.len + metrics.lowerLeg.right.len) * 0.5;
  const legLength = clampMetric(upperLeg + lowerLeg, 0.1, 2.2);
  const hipsHeight = clampMetric(legLength + metrics.ankleH, 0.1, 2.8);
  const estimatedHeadLength = clampMetric(metrics.shoulderW * 0.64, 0.08, 0.42);
  const totalHeight = clampMetric(
    hipsHeight + metrics.hipsToSpine + metrics.spineToNeck + estimatedHeadLength,
    0.35,
    3.5,
  );
  return Object.freeze({
    totalHeight,
    headUnits: clampMetric(totalHeight / estimatedHeadLength, 1.5, 14),
    hipsHeight,
    legLength,
    shoulderSpan: clampMetric(metrics.shoulderW, 0.03, 1.2),
  });
}
