import { describe, expect, it } from "vitest";

import {
  createDefaultCharacterPoseConstraintProfile,
  normalizeCharacterQuaternion,
  solveCharacterPoseV2,
} from "./character-pose";

import type { CharacterPoseCandidateV2 } from "./character-pose";

function candidate(): CharacterPoseCandidateV2 {
  return {
    candidateId: "photo-1",
    generationId: 3,
    source: "photo",
    root: { position: [0, 0.2, 0], rotation: [0, 0, 0, 1] },
    bones: {
      leftUpperArm: [0, 0.7, 0, 0.7],
      leftLowerArm: [0, 1, 0, 0],
      leftUpperLeg: [0.2, 0, 0, 0.98],
    },
    confidence: {
      overall: 0.8,
      regions: { "left-arm": 0.9, "left-leg": 0.2 },
      joints: {},
    },
    contacts: [{
      id: "left-foot-ground",
      kind: "ground",
      bone: "leftFoot",
      target: [0, 0, 0],
      weight: 1,
      tolerance: 0.01,
    }],
    warnings: [],
  };
}

describe("character pose v2", () => {
  it("normalizes invalid quaternions safely", () => {
    expect(normalizeCharacterQuaternion([0, 0, 0, 0])).toEqual([0, 0, 0, 1]);
    const value = normalizeCharacterQuaternion([0, 2, 0, 2]);
    expect(Math.hypot(...value)).toBeCloseTo(1);
  });

  it("preserves unselected and low-confidence regions", () => {
    const result = solveCharacterPoseV2({
      candidate: candidate(),
      selectedRegions: ["left-arm", "left-leg"],
      currentBones: {
        leftUpperArm: [0, 0, 0, 1],
        leftUpperLeg: [0, 0, 0, 1],
      },
      footPositions: { leftFoot: [0, 0.12, 0] },
      profile: createDefaultCharacterPoseConstraintProfile(),
    });
    expect(result.appliedBones).toContain("leftUpperArm");
    expect(result.preservedBones).toContain("leftUpperLeg");
    expect(result.candidate.bones.leftUpperLeg).toEqual([0, 0, 0, 1]);
    expect(result.groundedBy).toBeCloseTo(-0.12);
    expect(result.candidate.root.position[1]).toBeCloseTo(0.08);
  });

  it("clamps excessive joint swing and reports broken contacts", () => {
    const value = candidate();
    const result = solveCharacterPoseV2({
      candidate: value,
      currentBones: {},
      footPositions: { leftFoot: [0.25, 0.25, 0] },
      profile: {
        ...createDefaultCharacterPoseConstraintProfile(),
        smoothing: 0,
        joints: [{
          bone: "leftLowerArm",
          maximumSwingRadians: Math.PI / 4,
          minimumTwistRadians: -Math.PI,
          maximumTwistRadians: Math.PI,
        }],
      },
    });
    const arm = result.candidate.bones.leftLowerArm!;
    expect(2 * Math.acos(Math.abs(arm[3]))).toBeLessThanOrEqual(Math.PI / 4 + 1e-6);
    expect(result.candidate.warnings.some((warning) => warning.includes("접점"))).toBe(true);
  });

  it("clamps joint twist to minimumTwistRadians and maximumTwistRadians while preserving swing", () => {
    const base = candidate();
    const twistOverMax = [0, Math.sin(Math.PI / 3), 0, Math.cos(Math.PI / 3)] as const; // +120 deg Y
    const twistUnderMin = [0, -Math.sin(Math.PI / 4), 0, Math.cos(Math.PI / 4)] as const; // -90 deg Y
    const result = solveCharacterPoseV2({
      candidate: {
        ...base,
        bones: {
          leftLowerArm: twistOverMax,
          rightLowerArm: twistUnderMin,
        },
        confidence: { overall: 1, regions: {}, joints: {} },
      },
      currentBones: {},
      profile: {
        ...createDefaultCharacterPoseConstraintProfile(),
        smoothing: 0,
        joints: [
          {
            bone: "leftLowerArm",
            maximumSwingRadians: Math.PI * 0.9,
            minimumTwistRadians: -Math.PI / 4,
            maximumTwistRadians: Math.PI / 4,
          },
          {
            bone: "rightLowerArm",
            maximumSwingRadians: Math.PI * 0.9,
            minimumTwistRadians: -Math.PI / 6,
            maximumTwistRadians: Math.PI / 4,
          },
        ],
      },
    });
    const leftArm = result.candidate.bones.leftLowerArm!;
    const rightArm = result.candidate.bones.rightLowerArm!;
    const leftTwist = 2 * Math.atan2(leftArm[1], leftArm[3]);
    const rightTwist = 2 * Math.atan2(rightArm[1], rightArm[3]);
    expect(leftTwist).toBeCloseTo(Math.PI / 4, 5);
    expect(rightTwist).toBeCloseTo(-Math.PI / 6, 5);
  });

  it("applies groundedBy offset to footPositions before evaluating contactErrors", () => {
    const base = candidate();
    const groundedSingle = solveCharacterPoseV2({
      candidate: base,
      currentBones: {},
      footPositions: { leftFoot: [0, 0.12, 0] },
      profile: createDefaultCharacterPoseConstraintProfile(),
    });
    expect(groundedSingle.groundedBy).toBeCloseTo(-0.12, 6);
    expect(groundedSingle.contactErrors["left-foot-ground"]).toBeCloseTo(0, 6);
    expect(groundedSingle.candidate.warnings).toEqual([]);

    const twoFeetResult = solveCharacterPoseV2({
      candidate: {
        ...base,
        contacts: [
          ...base.contacts,
          {
            id: "right-foot-ground",
            kind: "ground",
            bone: "rightFoot",
            target: [0.3, 0, 0],
            weight: 1,
            tolerance: 0.01,
          },
        ],
      },
      currentBones: {},
      footPositions: {
        leftFoot: [0, 0.12, 0],
        rightFoot: [0.3, 0.2, 0],
      },
      profile: createDefaultCharacterPoseConstraintProfile(),
    });
    expect(twoFeetResult.groundedBy).toBeCloseTo(-0.12, 6);
    expect(twoFeetResult.contactErrors["left-foot-ground"]).toBeCloseTo(0, 6);
    expect(twoFeetResult.contactErrors["right-foot-ground"]).toBeCloseTo(0.08, 6);
    expect(twoFeetResult.candidate.warnings).toEqual(["접점 right-foot-ground 오차 0.080m"]);
  });
});
