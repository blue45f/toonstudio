import { describe, expect, it } from "vitest";

import { focalLengthMmToVerticalFovDeg } from "../character-platform/sculpt-workspace/character-camera-optics-metrics";

import {
  computeFocalCoupledOutlineWidthPx,
  computeStageCameraSubjectDistanceMeters,
  verticalFovDegToFocalLengthMm,
} from "./studio-stage-focal-ink-coupling";

describe("studio-stage-focal-ink-coupling", () => {
  it("converts vertical FOV degrees back to 35mm full-frame equivalent focal length accurately", () => {
    for (const mm of [24, 35, 50, 85, 135]) {
      const fov = focalLengthMmToVerticalFovDeg(mm);
      expect(Math.abs(verticalFovDegToFocalLengthMm(fov) - mm)).toBeLessThanOrEqual(1);
    }
  });

  it("scales contour width thinner for wide long shots and bolder for telephoto close-ups", () => {
    const wideLongShot = computeFocalCoupledOutlineWidthPx({
      verticalFovDeg: focalLengthMmToVerticalFovDeg(24),
      cameraPosition: [0, 1.6, 6.2],
      cameraTarget: [0, 1.2, 0],
    });
    const standardMidShot = computeFocalCoupledOutlineWidthPx({
      verticalFovDeg: focalLengthMmToVerticalFovDeg(50),
      cameraPosition: [0, 1.5, 2.6],
      cameraTarget: [0, 1.25, 0],
    });
    const teleCloseUp = computeFocalCoupledOutlineWidthPx({
      verticalFovDeg: focalLengthMmToVerticalFovDeg(135),
      cameraPosition: [0, 1.52, 1.15],
      cameraTarget: [0, 1.48, 0],
    });

    expect(wideLongShot.recommendedWidthPx).toBeLessThan(standardMidShot.recommendedWidthPx);
    expect(standardMidShot.recommendedWidthPx).toBeLessThan(teleCloseUp.recommendedWidthPx);
    expect(wideLongShot.regime).toBe("anti-mud-thin");
    expect(standardMidShot.regime).toBe("balanced-mid");
    expect(teleCloseUp.regime).toBe("closeup-bold");
    expect(teleCloseUp.summaryKo).toContain("클로즈업 강조 태선");
  });

  it("clamps invalid camera distances and extreme contour widths safely within [0.6, 4.0]px", () => {
    expect(computeStageCameraSubjectDistanceMeters([0, 0, 0], [0, 0, 0])).toBe(0.4);
    const extremeClose = computeFocalCoupledOutlineWidthPx({
      verticalFovDeg: 8,
      cameraPosition: [0, 1.5, 0.1],
      cameraTarget: [0, 1.5, 0],
    });
    const extremeFar = computeFocalCoupledOutlineWidthPx({
      verticalFovDeg: 120,
      cameraPosition: [0, 1.5, 99],
      cameraTarget: [0, 1.5, 0],
    });
    expect(extremeClose.recommendedWidthPx).toBeLessThanOrEqual(4.0);
    expect(extremeFar.recommendedWidthPx).toBeGreaterThanOrEqual(0.6);
  });
});
