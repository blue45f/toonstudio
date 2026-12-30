import { describe, expect, it } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";

import { PRIMITIVE_DEFS } from "../studio-background-3d-primitives";
import { applyStudioBg3dLensShiftToThreeCamera } from "./studio-bg3d-camera-application";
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

  const selection = { shotId: "long", angleId: "high", orbitId: "front-left", lensId: "wide" } as const;

  it.each([
    { pitchDeg: 24, fovDegrees: 56, horizonYRatio: 0.34 },
    { pitchDeg: -16, fovDegrees: 48, horizonYRatio: 0.73 },
    { pitchDeg: 0, fovDegrees: 40, horizonYRatio: 0.5 },
  ])("판독한 각도와 수평선을 렌더러 좌표에서 유지한다 ($pitchDeg°)", (measured) => {
    const view = computeStageCameraMatrixTransform({ ...selection, subjectCenter: [2, 1, -3], measured });
    const camera = new PerspectiveCamera(view.fovDegrees, 16 / 9);
    camera.position.set(...view.position);
    camera.lookAt(...view.target);
    camera.updateMatrixWorld();
    applyStudioBg3dLensShiftToThreeCamera(camera, view.lensShift);
    const forward = camera.getWorldDirection(new Vector3());
    expect(view.fovDegrees).toBe(measured.fovDegrees);
    expect(-Math.asin(forward.y) * 180 / Math.PI).toBeCloseTo(measured.pitchDeg, 6);
    expect(view.position[1]).toBeGreaterThanOrEqual(1.05);
    const horizon = forward.setY(0).add(camera.position).project(camera);
    expect((1 - horizon.y) / 2).toBeCloseTo(measured.horizonYRatio, 6);
  });

  it("같은 광각 범주에서도 판독한 화각으로 촬영 거리를 맞추고 잘못된 값은 프리셋으로 처리한다", () => {
    const framing = (fovDegrees: number) => computeStageCameraMatrixTransform({
      ...selection, measured: { fovDegrees, pitchDeg: 13, horizonYRatio: 0.32 },
    });
    const distance = (view: ReturnType<typeof framing>) =>
      new Vector3(...view.position).distanceTo(new Vector3(...view.target));
    expect(distance(framing(56)) / distance(framing(74)))
      .toBeCloseTo(Math.tan(37 * Math.PI / 180) / Math.tan(28 * Math.PI / 180), 6);
    for (const fov of [Number.NaN, Infinity, 0, 179]) {
      expect(framing(fov)).toEqual(computeStageCameraMatrixTransform(selection));
    }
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
