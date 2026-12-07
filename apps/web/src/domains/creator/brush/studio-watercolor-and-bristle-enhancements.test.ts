import { describe, expect, it } from "vitest";

import {
  applyVividWatercolorEdgeRgba,
  computePerBristleColorVariant,
  computeSpeedDynamicsSpacingAndAlphaThreshold,
  evaluateHandedTiltCurve,
  evaluateIndividualPressureCurve,
  evaluateRoughFeatherEdge,
  stepDualSpeedStrokeStabilizer,
} from "./studio-watercolor-and-bristle-enhancements";

describe("studio-watercolor-and-bristle-enhancements", () => {
  it("1~3. 선명 수채 경계 · 모별 색상 변주 · 거친 깃털 에지가 물리적으로 작동한다", () => {
    const [w, h] = [24, 24];
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 4; y < 20; y += 1) {
      for (let x = 4; x < 20; x += 1) {
        const off = (y * w + x) * 4;
        rgba[off] = 48;
        rgba[off + 1] = 132;
        rgba[off + 2] = 216;
        rgba[off + 3] = 160;
      }
    }
    const vivid = applyVividWatercolorEdgeRgba(rgba, w, h, { strength01: 0.9 });
    expect(vivid.vividEdgePixelCount).toBeGreaterThan(20);
    expect(vivid.edgeToInteriorContrastRatio).toBeGreaterThan(1.2);

    const b0 = computePerBristleColorVariant({ baseRgb: [190, 70, 50], bristleIndex: 0, bristleCount: 8, seed: 77 });
    const b3 = computePerBristleColorVariant({ baseRgb: [190, 70, 50], bristleIndex: 3, bristleCount: 8, seed: 77 });
    expect(b0).not.toEqual(b3);

    const featherCore = evaluateRoughFeatherEdge({ distNorm01: 0.3, angleRad: 0.5, x: 10, y: 12, featherWidth01: 0.35 });
    const featherOuter = evaluateRoughFeatherEdge({ distNorm01: 0.95, angleRad: 0.5, x: 10, y: 12, featherWidth01: 0.35 });
    expect(featherCore).toBe(1);
    expect(featherOuter).toBeLessThan(0.6);
  });

  it("4~6. 속도 연동 간격 · 알파 임계값 · 커스텀 필압 · 이중 손떨림 보정 · 왼손/오른손 기울기를 검증한다", () => {
    const slow = computeSpeedDynamicsSpacingAndAlphaThreshold({ baseSpacingPx: 4, velocityPxPerSec: 40, rawAlpha: 0.25, alphaThreshold01: 0.5, softKnee01: 0 });
    const fast = computeSpeedDynamicsSpacingAndAlphaThreshold({ baseSpacingPx: 4, velocityPxPerSec: 1200, rawAlpha: 0.72, alphaThreshold01: 0.5, softKnee01: 0 });
    expect(fast.effectiveSpacingPx).toBeGreaterThan(slow.effectiveSpacingPx * 2);
    expect(slow.thresholdedAlpha).toBe(0);
    expect(fast.thresholdedAlpha).toBe(0.72);

    const customLight = evaluateIndividualPressureCurve(0.5, {
      preset: "custom",
      customControlPoints: [{ x: 0, y: 0 }, { x: 0.4, y: 0.78 }, { x: 1, y: 1 }],
    });
    expect(customLight).toBeGreaterThan(0.75);

    const s0 = stepDualSpeedStrokeStabilizer({ prevState: null, rawX: 0, rawY: 0, dtMs: 16, lowSpeedSmooth01: 0.85, highSpeedFollow01: 0.95 });
    const slowStep = stepDualSpeedStrokeStabilizer({ prevState: s0.state, rawX: 2, rawY: 1.5, dtMs: 16, lowSpeedSmooth01: 0.85, highSpeedFollow01: 0.95 });
    const fastStep = stepDualSpeedStrokeStabilizer({ prevState: s0.state, rawX: 30, rawY: 0, dtMs: 16, lowSpeedSmooth01: 0.85, highSpeedFollow01: 0.95 });
    expect(fastStep.smoothingAlpha).toBeGreaterThan(slowStep.smoothingAlpha);

    const rightHand = evaluateHandedTiltCurve({ tiltXDeg: 40, tiltYDeg: 10, handedness: "right" });
    const leftHand = evaluateHandedTiltCurve({ tiltXDeg: 40, tiltYDeg: 10, handedness: "left" });
    expect(rightHand.tiltMagnitudeDeg).toBeCloseTo(leftHand.tiltMagnitudeDeg, 5);
    expect(Math.cos(rightHand.azimuthRad)).toBeCloseTo(-Math.cos(leftHand.azimuthRad), 5);
  });
});
