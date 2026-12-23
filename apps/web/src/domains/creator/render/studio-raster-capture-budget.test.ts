import { describe, expect, it } from "vitest";
import { assertStudioRasterCaptureBudget, fitsStudioRasterCapture, studioRasterCaptureBudget } from "./studio-raster-capture-budget";

describe("whole raster export device budget", () => {
  it("preserves verified desktop Chromium long strips and high-resolution print dimensions", () => {
    const budget = studioRasterCaptureBudget({ userAgent: "Chrome/130", deviceMemory: 8 });
    expect(fitsStudioRasterCapture(800, 20_000, budget)).toBe(true);
    expect(fitsStudioRasterCapture(6071, 8601, budget)).toBe(true);
    expect(fitsStudioRasterCapture(10_000, 10_000, budget)).toBe(true);
    expect(fitsStudioRasterCapture(10_000, 10_001, budget)).toBe(false);
    expect(() => assertStudioRasterCaptureBudget(16_384, 682_666, budget)).toThrow(/규격 분할 내보내기/u);
  });
  it("requires lower memory on mobile, iPad desktop UA, and small-memory machines", () => {
    for (const hint of [{ userAgent: "Android Chrome/130", deviceMemory: 8 }, { platform: "MacIntel", maxTouchPoints: 5 }, { deviceMemory: 2 }]) {
      const budget = studioRasterCaptureBudget(hint);
      expect(fitsStudioRasterCapture(1080, 8000, budget)).toBe(true);
      expect(fitsStudioRasterCapture(4096, 4096, budget)).toBe(true);
      expect(fitsStudioRasterCapture(4096, 4097, budget)).toBe(false);
    }
    expect(fitsStudioRasterCapture(6071, 8601, studioRasterCaptureBudget({ deviceMemory: 4 }))).toBe(false);
    expect(fitsStudioRasterCapture(800, 20_000, studioRasterCaptureBudget({ userAgent: "Safari" }))).toBe(false);
  });
});
