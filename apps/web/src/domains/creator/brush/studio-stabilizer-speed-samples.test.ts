import { describe, expect, it } from "vitest";

import { STABILIZER_MAX } from "../studio-brush";
import {
  createStudioStrokeStabilizerState,
  stabilizeStudioStrokeSample,
} from "./studio-stroke-stabilizer";
import {
  normalizeStudioStabilizerSpeedSamples,
  stabilizerStrengthForSpeedSamples,
  STUDIO_STABILIZER_FAST_SPEED_PX_PER_MS,
  STUDIO_STABILIZER_SLOW_SPEED_PX_PER_MS,
} from "./studio-stabilizer-speed-samples";

describe("stabilizer speed samples", () => {
  it("느린 기준 이하는 느린 강도, 빠른 기준 이상은 빠른 강도, 그 사이는 직선이다", () => {
    const samples = { slow: 8, fast: 2 };
    expect(stabilizerStrengthForSpeedSamples(samples, 0)).toBe(8);
    expect(stabilizerStrengthForSpeedSamples(samples, STUDIO_STABILIZER_SLOW_SPEED_PX_PER_MS)).toBe(8);
    expect(stabilizerStrengthForSpeedSamples(samples, STUDIO_STABILIZER_FAST_SPEED_PX_PER_MS)).toBe(2);
    expect(stabilizerStrengthForSpeedSamples(samples, 4)).toBe(2);
    const mid = (STUDIO_STABILIZER_SLOW_SPEED_PX_PER_MS + STUDIO_STABILIZER_FAST_SPEED_PX_PER_MS) / 2;
    expect(stabilizerStrengthForSpeedSamples(samples, mid)).toBeCloseTo(5, 8);
  });

  it("범위를 벗어난 강도는 0과 상한 안으로 가두고, 유한하지 않은 쌍은 무시한다", () => {
    expect(stabilizerStrengthForSpeedSamples({ slow: 40, fast: -3 }, 0)).toBe(STABILIZER_MAX);
    expect(stabilizerStrengthForSpeedSamples({ slow: 40, fast: -3 }, 9)).toBe(0);
    expect(normalizeStudioStabilizerSpeedSamples(null)).toBeNull();
    expect(normalizeStudioStabilizerSpeedSamples({ slow: Number.NaN, fast: 2 })).toBeNull();
    expect(normalizeStudioStabilizerSpeedSamples({ slow: 8, fast: 2 })).toEqual({ slow: 8, fast: 2 });
  });

  it("속도 쌍이 없으면 기존 강도를 유지하고, 있으면 느린 획이 빠른 획보다 더 뒤처진다", () => {
    const start = createStudioStrokeStabilizerState({ x: 0, y: 0, timeStamp: 0 });
    const plainSlow = stabilizeStudioStrokeSample(start, { x: 1, y: 0, timeStamp: 16 }, {
      strength: 8,
      mode: "standard",
    });
    const plainFast = stabilizeStudioStrokeSample(start, { x: 64, y: 0, timeStamp: 16 }, {
      strength: 8,
      mode: "standard",
    });
    expect(plainSlow.effectiveStrength).toBe(8);
    expect(plainFast.effectiveStrength).toBe(8);

    const samples = { slow: 8, fast: 2 };
    const slow = stabilizeStudioStrokeSample(start, { x: 1, y: 0, timeStamp: 16 }, {
      strength: 4.5,
      mode: "standard",
      speedSamples: samples,
    });
    const fast = stabilizeStudioStrokeSample(start, { x: 64, y: 0, timeStamp: 16 }, {
      strength: 4.5,
      mode: "standard",
      speedSamples: samples,
    });
    expect(slow.effectiveStrength).toBeCloseTo(8, 8);
    expect(fast.effectiveStrength).toBeCloseTo(2, 8);
    expect(fast.point[0] / 64).toBeGreaterThan(slow.point[0]);
  });
});
