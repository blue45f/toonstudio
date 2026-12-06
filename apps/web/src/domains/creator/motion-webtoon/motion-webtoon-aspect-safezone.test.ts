import { describe, expect, it } from "vitest";

import {
  DEFAULT_MOTION_ASPECT_RATIO,
  MOTION_ASPECT_RATIO_IDS,
  MOTION_ASPECT_RATIO_PRESETS,
  computeSafeZoneRect,
  getMotionAspectRatioPreset,
  isMotionAspectRatioId,
  resolveMotionExportDimensions,
} from "./motion-webtoon-aspect-safezone";

describe("motion-webtoon-aspect-safezone", () => {
  it("지원하는 모든 화면비 프리셋(9:16, 3:4, 1:1)이 16배수 비디오·GIF 해상도와 정확한 종횡비를 가진다", () => {
    expect(DEFAULT_MOTION_ASPECT_RATIO).toBe("3:4");
    expect(MOTION_ASPECT_RATIO_IDS).toEqual(["9:16", "3:4", "1:1"]);

    const expectedRatios: Record<(typeof MOTION_ASPECT_RATIO_IDS)[number], number> = {
      "9:16": 9 / 16,
      "3:4": 3 / 4,
      "1:1": 1,
    };

    for (const id of MOTION_ASPECT_RATIO_IDS) {
      expect(isMotionAspectRatioId(id)).toBe(true);
      const preset = getMotionAspectRatioPreset(id);
      expect(preset.videoWidth % 16).toBe(0);
      expect(preset.videoHeight % 16).toBe(0);
      expect(preset.gifWidth % 16).toBe(0);
      expect(preset.gifHeight % 16).toBe(0);
      expect(preset.videoWidth / preset.videoHeight).toBeCloseTo(expectedRatios[id], 5);
      expect(preset.gifWidth / preset.gifHeight).toBeCloseTo(expectedRatios[id], 5);
    }

    expect(isMotionAspectRatioId("16:9")).toBe(false);
    expect(isMotionAspectRatioId(null)).toBe(false);
  });

  it("resolveMotionExportDimensions가 비디오/GIF 기본 해상도와 사용자 지정 오버라이드를 정확히 계산한다", () => {
    expect(resolveMotionExportDimensions("mp4", "9:16")).toEqual({ width: 720, height: 1280 });
    expect(resolveMotionExportDimensions("webm", "3:4")).toEqual({ width: 720, height: 960 });
    expect(resolveMotionExportDimensions("mp4", "1:1")).toEqual({ width: 720, height: 720 });
    expect(resolveMotionExportDimensions("gif", "9:16")).toEqual({ width: 432, height: 768 });
    expect(resolveMotionExportDimensions("gif", "3:4")).toEqual({ width: 480, height: 640 });
    expect(resolveMotionExportDimensions("gif", "1:1")).toEqual({ width: 480, height: 480 });
    expect(resolveMotionExportDimensions("gif", "9:16", 240, 320)).toEqual({
      width: 240,
      height: 320,
    });
  });

  it("computeSafeZoneRect가 9:16 릴스·쇼츠 우측 버튼 레일(15%)과 하단 캡션 바(20%)를 제외한 안전 사각형을 산출한다", () => {
    const rect916 = computeSafeZoneRect(720, 1280, "9:16");
    expect(rect916).toEqual({
      x: 36,
      y: 154,
      width: 576,
      height: 870,
      topInsetPx: 154,
      bottomInsetPx: 256,
      leftInsetPx: 36,
      rightInsetPx: 108,
    });
    expect(rect916.x + rect916.width).toBe(720 - 108);
    expect(rect916.y + rect916.height).toBe(1280 - 256);

    const rect1x1 = computeSafeZoneRect(720, 720, "1:1");
    expect(rect1x1.leftInsetPx).toBe(rect1x1.rightInsetPx);
    expect(MOTION_ASPECT_RATIO_PRESETS["9:16"].vttLinePercent).toEqual({ top: 14, bottom: 76 });
  });
});
