import { describe, expect, it } from "vitest";

import {
  SHOT_REVERSE_PRESETS,
  analyzeReferenceImagePixels,
  solveCameraFromShotObservation,
  solveCameraFromShotPreset,
} from "./studio-shot-reverse-camera";

function makeSyntheticCutRgba(options: {
  readonly width: number;
  readonly height: number;
  readonly horizonYRatio: number;
  readonly subjectBox: { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number };
}): Uint8ClampedArray {
  const { width, height, horizonYRatio, subjectBox } = options;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const horizonPx = Math.round(horizonYRatio * (height - 1));

  for (let y = 0; y < height; y += 1) {
    const isSky = y < horizonPx;
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const u = x / (width - 1);
      const v = y / (height - 1);
      const inSubject =
        u >= subjectBox.minX
        && u <= subjectBox.maxX
        && v >= subjectBox.minY
        && v <= subjectBox.maxY;

      if (inSubject) {
        // Dark crisp character silhouette against bright background
        rgba[idx] = 28;
        rgba[idx + 1] = 32;
        rgba[idx + 2] = 44;
        rgba[idx + 3] = 255;
      } else if (isSky) {
        rgba[idx] = 236;
        rgba[idx + 1] = 242;
        rgba[idx + 2] = 250;
        rgba[idx + 3] = 255;
      } else {
        rgba[idx] = 148;
        rgba[idx + 1] = 152;
        rgba[idx + 2] = 160;
        rgba[idx + 3] = 255;
      }
    }
  }
  return rgba;
}

describe("studio-shot-reverse-camera", () => {
  it("detects horizon ratio and foreground subject occupancy from 2D pixel buffers", () => {
    const lowHorizonRgba = makeSyntheticCutRgba({
      width: 64,
      height: 64,
      horizonYRatio: 0.78,
      subjectBox: { minX: 0.32, maxX: 0.68, minY: 0.16, maxY: 0.88 },
    });

    const analyzed = analyzeReferenceImagePixels(lowHorizonRgba, 64, 64);
    expect(analyzed.horizonRatio).toBeGreaterThan(0.65);
    expect(analyzed.occupancyRatio).toBeGreaterThan(0.3);
    expect(analyzed.subjectBoundsNorm.minX).toBeLessThan(0.4);
    expect(analyzed.subjectBoundsNorm.maxX).toBeGreaterThan(0.6);

    const solved = solveCameraFromShotObservation(analyzed);
    expect(solved.pitchDeg).toBeGreaterThan(5);
    expect(solved.cameraHeightMeters).toBeLessThan(solved.target[1]);
    expect(solved.equivalentFocalMm).toBeGreaterThanOrEqual(14);
    expect(solved.equivalentFocalMm).toBeLessThanOrEqual(200);
  });

  it("solves high-angle downward pitch when horizon lies in upper frame", () => {
    const highHorizonRgba = makeSyntheticCutRgba({
      width: 64,
      height: 64,
      horizonYRatio: 0.22,
      subjectBox: { minX: 0.4, maxX: 0.6, minY: 0.35, maxY: 0.75 },
    });

    const analyzed = analyzeReferenceImagePixels(highHorizonRgba, 64, 64);
    expect(analyzed.horizonRatio).toBeLessThan(0.35);

    const solved = solveCameraFromShotObservation(analyzed);
    expect(solved.pitchDeg).toBeLessThan(-5);
    expect(solved.cameraHeightMeters).toBeGreaterThan(solved.target[1]);
  });

  it("provides 5 directing presets with physically consistent camera parameters", () => {
    expect(SHOT_REVERSE_PRESETS).toHaveLength(5);
    const lowHero = solveCameraFromShotPreset("hero-low-angle");
    const closeUp = solveCameraFromShotPreset("telephoto-closeup");
    const highIso = solveCameraFromShotPreset("high-angle-isolation");
    const dutchAction = solveCameraFromShotPreset("wide-action-dutch");

    expect(lowHero.pitchDeg).toBeGreaterThan(0);
    expect(highIso.pitchDeg).toBeLessThan(0);
    expect(closeUp.equivalentFocalMm).toBeGreaterThan(lowHero.equivalentFocalMm);
    expect(closeUp.foreshorteningStrength).toBeLessThan(lowHero.foreshorteningStrength);
    expect(dutchAction.dutchRollDegrees).toBe(-10);
    expect(dutchAction.up).not.toEqual([0, 1, 0]);
  });

  it("화면 아래쪽에 있는 수평선과 직접 배치한 인물의 위치를 함께 유지한다", () => {
    const view = solveCameraFromShotObservation({
      horizonRatio: 0.87, occupancyRatio: 0.15, subjectBase: [4, 2, -3],
    });
    expect(view.target).toEqual([4, 2.891, -3]);
    expect(view.cameraHeightMeters).toBeCloseTo(2.22);
    const horizontal = Math.hypot(view.position[0] - 4, view.position[2] + 3);
    const horizon = 0.5 + (view.target[1] - view.position[1]) / (2 * horizontal * Math.tan(view.fovDegrees * Math.PI / 360));
    expect(horizon).toBeCloseTo(0.87, 3);
  });
});
