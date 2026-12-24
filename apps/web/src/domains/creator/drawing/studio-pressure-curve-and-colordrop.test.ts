import { describe, expect, it } from "vitest";

import {
  PRESSURE_CURVE_PRESETS,
  evaluateEffectivePressure,
  evaluatePressureCurve,
} from "./studio-pressure-curve-and-colordrop";

describe("studio-pressure-curve-and-colordrop (AC-016 T3)", () => {
  it("T3: 베지어 압력 곡선이 경계값(0, 1)과 프리셋 특성(soft-ink > linear > firm-gpen)을 만족한다", () => {
    expect(evaluatePressureCurve(0, PRESSURE_CURVE_PRESETS.linear)).toBe(0);
    expect(evaluatePressureCurve(1, PRESSURE_CURVE_PRESETS.linear)).toBe(1);

    const midLinear = evaluatePressureCurve(0.5, PRESSURE_CURVE_PRESETS.linear);
    const midSoft = evaluatePressureCurve(0.5, PRESSURE_CURVE_PRESETS["soft-ink"]);
    const midFirm = evaluatePressureCurve(0.5, PRESSURE_CURVE_PRESETS["firm-gpen"]);

    expect(midSoft).toBeGreaterThan(midLinear);
    expect(midLinear).toBeGreaterThan(midFirm);

    const combined = evaluateEffectivePressure(
      0.5,
      PRESSURE_CURVE_PRESETS["soft-ink"],
      PRESSURE_CURVE_PRESETS["firm-gpen"],
    );
    expect(combined).toBeGreaterThan(0);
    expect(combined).toBeLessThan(1);
  });
});
