import { describe, expect, it } from "vitest";

import { normalizeStudioBrushDynamicsSample } from "./studio-brush-dynamics-evaluate";

describe("studio brush dynamics spherical Apple Pencil tilt normalization", () => {
  it("derives continuous tiltMagnitude, tiltAzimuth, and W3C tiltX/tiltY from altitudeAngle and azimuthAngle", () => {
    const fortyFiveEast = normalizeStudioBrushDynamicsSample({
      pressure: 0.6,
      altitudeAngle: Math.PI / 4,
      azimuthAngle: 0,
    });

    expect(fortyFiveEast.hasTilt).toBe(true);
    expect(fortyFiveEast.tiltMagnitude).toBeCloseTo(0.5, 6);
    expect(fortyFiveEast.tiltAzimuth).toBeCloseTo(0, 6);
    expect(fortyFiveEast.tiltX).toBeCloseTo(45, 5);
    expect(fortyFiveEast.tiltY).toBeCloseTo(0, 5);

    const fineA = normalizeStudioBrushDynamicsSample({
      altitudeAngle: Math.PI / 3,
      azimuthAngle: Math.PI / 6,
    });
    const fineB = normalizeStudioBrushDynamicsSample({
      altitudeAngle: Math.PI / 3 - 0.004,
      azimuthAngle: Math.PI / 6 + 0.005,
    });

    expect(fineA.tiltMagnitude).toBeCloseTo(1 / 3, 6);
    expect(fineA.tiltAzimuth).toBeCloseTo(30, 5);
    expect(fineB.tiltMagnitude).toBeGreaterThan(fineA.tiltMagnitude);
    expect(fineB.tiltAzimuth).toBeGreaterThan(fineA.tiltAzimuth);
  });

  it("preserves explicit planar tiltX/tiltY when altitudeAngle stays at the perpendicular browser default", () => {
    const planarFallback = normalizeStudioBrushDynamicsSample({
      tiltX: 30,
      tiltY: 0,
      altitudeAngle: Math.PI / 2,
      azimuthAngle: 0,
    });

    expect(planarFallback.hasTilt).toBe(true);
    expect(planarFallback.tiltX).toBe(30);
    expect(planarFallback.tiltY).toBe(0);
    expect(planarFallback.tiltMagnitude).toBeCloseTo(30 / 90, 6);
    expect(planarFallback.tiltAzimuth).toBeCloseTo(0, 6);
  });

  it("reports zero tilt cleanly when perpendicular and clamps out-of-range spherical altitude", () => {
    const upright = normalizeStudioBrushDynamicsSample({
      altitudeAngle: Math.PI / 2,
      azimuthAngle: 1.2,
    });
    expect(upright.hasTilt).toBe(false);
    expect(upright.tiltMagnitude).toBe(0);
    expect(upright.tiltX).toBe(0);
    expect(upright.tiltY).toBe(0);
    expect(upright.tiltAzimuth).toBe(0);

    const flat = normalizeStudioBrushDynamicsSample({
      altitudeAngle: -0.5,
      azimuthAngle: Math.PI,
    });
    expect(flat.hasTilt).toBe(true);
    expect(flat.tiltMagnitude).toBe(1);
    expect(flat.tiltX).toBeCloseTo(-90, 5);
    expect(flat.tiltY).toBeCloseTo(0, 5);
    expect(Math.abs(flat.tiltAzimuth)).toBeCloseTo(180, 5);
  });
});
