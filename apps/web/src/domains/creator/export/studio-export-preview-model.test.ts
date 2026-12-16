import { describe, expect, it } from "vitest";

import {
  buildExportPlatformPreview,
  buildExportPrintPreview,
} from "./studio-export-preview-model";

const MB = 1024 * 1024;

describe("출고 미리보기 모델", () => {
  it("플랫폼 규격 미리보기: 슬라이스별 상태와 규격 폭 환산을 계산한다", () => {
    const preview = buildExportPlatformPreview({
      target: "webtoon-platform",
      format: "jpg",
      widthPx: 800,
      segmentHeightsPx: [1280, 2000],
      segmentBytes: [1 * MB, 3 * MB],
      platformId: "webtoon-canvas",
    });
    expect(preview.specWidthPx).toBe(800);
    expect(preview.widthOk).toBe(true);
    expect(preview.formatOk).toBe(true);
    expect(preview.frames[0]?.grade).toBe("pass");
    // 1280px 상한과 장당 2MB를 넘는 두 번째 파일
    expect(preview.frames[1]?.grade).toBe("blocked");
    expect(preview.overCount).toBe(1);
    expect(preview.frames[1]?.heightAtSpecWidthPx).toBe(2000);
  });

  it("플랫폼 프리셋이 없으면 대상 프로필 규격으로 본다", () => {
    const preview = buildExportPlatformPreview({
      target: "webtoon-platform",
      format: "webp",
      widthPx: 700,
      segmentHeightsPx: [3200],
      segmentBytes: null,
    });
    expect(preview.specWidthPx).toBe(800);
    expect(preview.widthOk).toBe(false);
    expect(preview.formatOk).toBe(true);
    expect(preview.frames[0]?.bytes).toBeNull();
  });

  it("인쇄 미리보기: 판형·도련·실효 해상도와 쪽 나눔을 계산한다", () => {
    const preview = buildExportPrintPreview({
      widthPx: 1800,
      heightPx: 12000,
      cuts: [
        { id: "cut-1", topY: 100, bottomY: 1500 },
        { id: "cut-2", topY: 3000, bottomY: 4500 },
      ],
    });
    expect(preview.trimWidthMm).toBe(152);
    expect(preview.trimHeightMm).toBe(225);
    expect(preview.bleedMm).toBe(3);
    // 1800px / (152mm) ≈ 301dpi
    expect(preview.effectiveDpi).toBeGreaterThanOrEqual(300);
    expect(preview.grade).toBe("pass");
    expect(preview.pageCount).toBeGreaterThan(1);
    expect(preview.pages[0]?.cutIds).toContain("cut-1");
    expect(preview.bleedRatioX).toBeGreaterThan(0);
    expect(preview.safeRatioX).toBeGreaterThan(preview.bleedRatioX);
  });

  it("폭이 좁으면 인쇄 해상도 경고를 낸다", () => {
    const preview = buildExportPrintPreview({
      widthPx: 800,
      heightPx: 3200,
      print: { presetId: "a5", dpi: 300 },
    });
    expect(preview.trimWidthMm).toBe(148);
    expect(preview.effectiveDpi).toBeLessThan(300);
    expect(preview.grade).not.toBe("pass");
  });
});
