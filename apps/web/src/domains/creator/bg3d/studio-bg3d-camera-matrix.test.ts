import { describe, expect, it } from "vitest";

import { PRIMITIVE_DEFS } from "../studio-background-3d-primitives";
import {
  STAGE_BLOCKOUT_PRIMITIVES,
  STAGE_CAMERA_ANGLE_SPECS,
  STAGE_CAMERA_LENS_SPECS,
  STAGE_CAMERA_ORBIT_SPECS,
  STAGE_CAMERA_SHOT_SPECS,
  buildAsymmetricExpressionMorphWeights,
  computeStageCameraMatrixTransform,
} from "./studio-bg3d-camera-matrix";

describe("studio-bg3d-camera-matrix", () => {
  it("defines 7 shots, 5 angles, 8 orbits, and 3 lens categories", () => {
    expect(STAGE_CAMERA_SHOT_SPECS).toHaveLength(7);
    expect(STAGE_CAMERA_ANGLE_SPECS).toHaveLength(5);
    expect(STAGE_CAMERA_ORBIT_SPECS).toHaveLength(8);
    expect(STAGE_CAMERA_LENS_SPECS).toHaveLength(3);
  });

  it("computes consistent framing distance and angle elevation for 4-axis presets", () => {
    const ecu = computeStageCameraMatrixTransform({
      shotId: "extreme-closeup",
      angleId: "eye-level",
      orbitId: "front",
      lensId: "standard",
    });
    const longShot = computeStageCameraMatrixTransform({
      shotId: "long",
      angleId: "birds-eye",
      orbitId: "back-right",
      lensId: "wide",
      subjectCenter: [1, 0, -2],
    });
    expect(ecu.fovDegrees).toBe(40);
    expect(ecu.position[2]).toBeLessThan(2);
    expect(longShot.fovDegrees).toBe(68);
    expect(longShot.target[0]).toBe(1);
    expect(longShot.target[2]).toBe(-2);
    expect(longShot.position[1]).toBeGreaterThan(ecu.position[1]);
  });

  it("배우의 실제 키와 회전에 따라 샷 거리와 촬영 방향을 함께 조정한다", () => {
    const view = computeStageCameraMatrixTransform({
      shotId: "bust",
      angleId: "eye-level",
      orbitId: "front",
      lensId: "standard",
      subjectCenter: [1, -5, 3],
      subjectHeightMeters: 3.4,
      subjectYawRadians: Math.PI / 2,
    });
    expect(view.target).toEqual([1, -2.416, 3]);
    expect(view.position).toEqual([5, -2.416, 3]);
  });

  it("maps asymmetric left/right eyebrow, eye, and mouth morph targets without bleed", () => {
    const weights = buildAsymmetricExpressionMorphWeights(
      [
        { key: "brow_l", name: "LeftBrowUp" },
        { key: "brow_r", name: "RightBrowUp" },
        { key: "wink_l", name: "Fcl_EYE_Close_L" },
        { key: "wink_r", name: "Fcl_EYE_Close_R" },
        { key: "mouth_happy", name: "Fcl_MTH_Happy" },
      ],
      { leftEyebrow: 0.75, rightEyebrow: 0, leftEye: 0.85, rightEye: 0, mouth: 0.6 },
    );
    expect(weights).toEqual([
      { key: "brow_l", weight: 0.75 },
      { key: "wink_l", weight: 0.85 },
      { key: "mouth_happy", weight: 0.6 },
    ]);
  });

  it("provides 9 blockout primitives backed by valid schema primitive definitions", () => {
    expect(STAGE_BLOCKOUT_PRIMITIVES).toHaveLength(9);
    for (const primitive of STAGE_BLOCKOUT_PRIMITIVES) {
      expect(PRIMITIVE_DEFS[primitive.schemaKind]).toBeDefined();
    }
  });
});
