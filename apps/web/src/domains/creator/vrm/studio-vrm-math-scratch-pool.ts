/**
 * Preallocated 44-slot math scratch pool (16 Vector3 + 12 Quaternion + 8 Matrix4 + 8 Euler).
 * Disjoint lane slices eliminate per-frame allocations across nested VRM pose/IK/physics calls.
 */
import * as THREE from "three";

export const STUDIO_VRM_MATH_SCRATCH_COUNTS = Object.freeze({
  vec3: 16,
  quat: 12,
  mat4: 8,
  euler: 8,
  total: 44,
});

export interface StudioVrmMathScratchLane {
  readonly vec3: readonly THREE.Vector3[];
  readonly quat: readonly THREE.Quaternion[];
  readonly mat4: readonly THREE.Matrix4[];
  readonly euler: readonly THREE.Euler[];
}

const VEC3_POOL: readonly THREE.Vector3[] = Object.freeze(
  Array.from({ length: STUDIO_VRM_MATH_SCRATCH_COUNTS.vec3 }, () => new THREE.Vector3()),
);
const QUAT_POOL: readonly THREE.Quaternion[] = Object.freeze(
  Array.from({ length: STUDIO_VRM_MATH_SCRATCH_COUNTS.quat }, () => new THREE.Quaternion()),
);
const MAT4_POOL: readonly THREE.Matrix4[] = Object.freeze(
  Array.from({ length: STUDIO_VRM_MATH_SCRATCH_COUNTS.mat4 }, () => new THREE.Matrix4()),
);
const EULER_POOL: readonly THREE.Euler[] = Object.freeze(
  Array.from({ length: STUDIO_VRM_MATH_SCRATCH_COUNTS.euler }, () => new THREE.Euler()),
);

export const STUDIO_VRM_MATH_SCRATCH_POOL = Object.freeze({
  vec3: VEC3_POOL,
  quat: QUAT_POOL,
  mat4: MAT4_POOL,
  euler: EULER_POOL,
});

function lane(
  vStart: number,
  vEnd: number,
  qStart: number,
  qEnd: number,
  mStart: number,
  mEnd: number,
  eStart: number,
  eEnd: number,
): StudioVrmMathScratchLane {
  return Object.freeze({
    vec3: Object.freeze(VEC3_POOL.slice(vStart, vEnd)),
    quat: Object.freeze(QUAT_POOL.slice(qStart, qEnd)),
    mat4: Object.freeze(MAT4_POOL.slice(mStart, mEnd)),
    euler: Object.freeze(EULER_POOL.slice(eStart, eEnd)),
  });
}
/**
 * Disjoint scratch lanes partitioned by active call graph so nested callers never clobber slots.
 * - Grip chain: idleClearance -> propIk -> rigTwoBoneIk
 * - Full-body chain: fullBodyIk -> userIk -> rigTwoBoneIk
 * - Pose webcam chain: analyticalTwistSwingIk + poseSolver + boneSmoother
 */
export const STUDIO_VRM_MATH_SCRATCH_LANES = Object.freeze({
  rigTwoBoneIk: lane(0, 3, 0, 0, 0, 0, 0, 0),
  propIk: lane(3, 7, 0, 4, 0, 1, 0, 0),
  idleClearance: lane(7, 10, 4, 6, 1, 3, 0, 1),
  userIk: lane(7, 11, 3, 7, 1, 4, 1, 3),
  fullBodyIk: lane(11, 16, 7, 8, 4, 6, 3, 4),
  jointHandles: lane(12, 16, 8, 10, 6, 7, 4, 5),
  poserUtils: lane(11, 16, 8, 12, 6, 8, 5, 6),
  boneSmoother: lane(0, 0, 8, 10, 0, 0, 6, 8),
  poseSolver: lane(10, 16, 4, 8, 4, 5, 4, 5),
  springboneCore: lane(0, 6, 0, 4, 0, 0, 0, 0),
  analyticalTwistSwingIk: lane(0, 4, 10, 12, 0, 0, 0, 0),
});
