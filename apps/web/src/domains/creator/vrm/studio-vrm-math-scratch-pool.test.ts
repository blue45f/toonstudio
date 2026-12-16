import { describe, expect, it } from "vitest";

import {
  STUDIO_VRM_MATH_SCRATCH_COUNTS,
  STUDIO_VRM_MATH_SCRATCH_LANES,
  STUDIO_VRM_MATH_SCRATCH_POOL,
  type StudioVrmMathScratchLane,
} from "./studio-vrm-math-scratch-pool";

function assertDisjoint(chain: readonly StudioVrmMathScratchLane[]) {
  const vec3Seen = new Set<object>();
  const quatSeen = new Set<object>();
  const mat4Seen = new Set<object>();
  const eulerSeen = new Set<object>();
  for (const l of chain) {
    for (const v of l.vec3) {
      expect(vec3Seen.has(v)).toBe(false);
      vec3Seen.add(v);
    }
    for (const q of l.quat) {
      expect(quatSeen.has(q)).toBe(false);
      quatSeen.add(q);
    }
    for (const m of l.mat4) {
      expect(mat4Seen.has(m)).toBe(false);
      mat4Seen.add(m);
    }
    for (const e of l.euler) {
      expect(eulerSeen.has(e)).toBe(false);
      eulerSeen.add(e);
    }
  }
}

describe("studio-vrm-math-scratch-pool", () => {
  it("preallocates exactly 44 math objects (16 Vector3 + 12 Quaternion + 8 Matrix4 + 8 Euler)", () => {
    expect(STUDIO_VRM_MATH_SCRATCH_COUNTS.vec3).toBe(16);
    expect(STUDIO_VRM_MATH_SCRATCH_COUNTS.quat).toBe(12);
    expect(STUDIO_VRM_MATH_SCRATCH_COUNTS.mat4).toBe(8);
    expect(STUDIO_VRM_MATH_SCRATCH_COUNTS.euler).toBe(8);
    expect(STUDIO_VRM_MATH_SCRATCH_COUNTS.total).toBe(44);
    expect(STUDIO_VRM_MATH_SCRATCH_POOL.vec3).toHaveLength(16);
    expect(STUDIO_VRM_MATH_SCRATCH_POOL.quat).toHaveLength(12);
    expect(STUDIO_VRM_MATH_SCRATCH_POOL.mat4).toHaveLength(8);
    expect(STUDIO_VRM_MATH_SCRATCH_POOL.euler).toHaveLength(8);
  });

  it("assigns strictly non-overlapping slots across nested solver chains", () => {
    const L = STUDIO_VRM_MATH_SCRATCH_LANES;
    assertDisjoint([L.idleClearance, L.propIk, L.rigTwoBoneIk]);
    assertDisjoint([L.fullBodyIk, L.userIk, L.rigTwoBoneIk]);
    assertDisjoint([L.jointHandles, L.userIk, L.rigTwoBoneIk]);
    assertDisjoint([L.poserUtils, L.propIk, L.rigTwoBoneIk]);
    assertDisjoint([L.poserUtils, L.userIk, L.rigTwoBoneIk]);
    assertDisjoint([L.poseSolver, L.boneSmoother, L.analyticalTwistSwingIk]);
    assertDisjoint([L.springboneCore, L.boneSmoother]);
  });

  it("every lane returns stable references inside the preallocated singleton pool", () => {
    const allVec3 = new Set<object>(STUDIO_VRM_MATH_SCRATCH_POOL.vec3);
    const allQuat = new Set<object>(STUDIO_VRM_MATH_SCRATCH_POOL.quat);
    const allMat4 = new Set<object>(STUDIO_VRM_MATH_SCRATCH_POOL.mat4);
    const allEuler = new Set<object>(STUDIO_VRM_MATH_SCRATCH_POOL.euler);
    for (const l of Object.values(STUDIO_VRM_MATH_SCRATCH_LANES)) {
      for (const v of l.vec3) expect(allVec3.has(v)).toBe(true);
      for (const q of l.quat) expect(allQuat.has(q)).toBe(true);
      for (const m of l.mat4) expect(allMat4.has(m)).toBe(true);
      for (const e of l.euler) expect(allEuler.has(e)).toBe(true);
    }
  });
});
