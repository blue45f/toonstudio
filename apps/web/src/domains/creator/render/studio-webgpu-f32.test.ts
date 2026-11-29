import { describe, expect, it } from "vitest";

import { STUDIO_WEBGPU_F32_MIN_NORMAL, toStudioWebGpuF32 } from "./studio-webgpu-f32";

describe("toStudioWebGpuF32", () => {
  it("f32 로 반올림하고 정규수는 그대로 둔다", () => {
    expect(toStudioWebGpuF32(0.1)).toBe(Math.fround(0.1));
    expect(toStudioWebGpuF32(1)).toBe(1);
    expect(toStudioWebGpuF32(-0.75)).toBe(-0.75);
    expect(toStudioWebGpuF32(STUDIO_WEBGPU_F32_MIN_NORMAL)).toBe(2 ** -126);
    expect(toStudioWebGpuF32(-STUDIO_WEBGPU_F32_MIN_NORMAL)).toBe(-(2 ** -126));
  });

  it("-0 과 비정규 f32 는 +0 으로 접는다(비정규 수를 0 으로 다루는 장치와 같게)", () => {
    for (const value of [-0, 1e-40, -1e-40, 2 ** -149, -(2 ** -149), 2 ** -127, 1e-300]) {
      expect(Object.is(toStudioWebGpuF32(value), 0)).toBe(true);
    }
    // f32 로 반올림하면 최소 정규수가 되는 값은 0 으로 접지 않는다.
    expect(toStudioWebGpuF32(2 ** -126 - 2 ** -160)).toBe(2 ** -126);
  });

  it("유한하지 않거나 f32 범위를 넘으면 null 이다", () => {
    for (const value of [Number.NaN, Infinity, -Infinity, 1e39, -1e39]) {
      expect(toStudioWebGpuF32(value)).toBeNull();
    }
  });
});
