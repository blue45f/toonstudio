import { beforeEach, describe, expect, it } from "vitest";

import { getSharedResourceCache, resetSharedResourceCacheForTest } from "@/shared/runtime/intelligent-resource-cache";

import {
  applyInstantImageFiltersCached,
  buildInstantCssFilterString,
  normalizeInstantImageFilterValues,
} from "./studio-instant-image-filters";

describe("studio-instant-image-filters", () => {
  beforeEach(() => {
    resetSharedResourceCacheForTest();
  });

  it("±5 중앙 스냅 및 5축 CSS 필터 문자열을 정확히 생성한다", () => {
    const snapped = normalizeInstantImageFilterValues({
      blurPx: 3.5,
      brightnessPct: 4,
      contrastPct: -5,
      saturatePct: 20,
      hueDeg: -3,
    });
    expect(snapped).toEqual({
      blurPx: 3.5,
      brightnessPct: 0,
      contrastPct: 0,
      saturatePct: 20,
      hueDeg: 0,
    });
    expect(buildInstantCssFilterString(snapped)).toBe("blur(3.5px) saturate(120%)");
  });

  it("RGBA 픽셀 필터 결과를 IntelligentResourceCache에 캐싱해 동일 입력 시 재계산을 생략한다", () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = 100;
      rgba[i + 1] = 120;
      rgba[i + 2] = 140;
      rgba[i + 3] = 255;
    }
    const opts = {
      layerKey: "panel-1",
      width: 4,
      height: 4,
      rgba,
      values: { blurPx: 0, brightnessPct: 25, contrastPct: 10, saturatePct: 0, hueDeg: 0 },
    };

    const first = applyInstantImageFiltersCached(opts);
    const second = applyInstantImageFiltersCached(opts);
    expect(first).toBe(second);
    expect(first[0]).toBeGreaterThan(100);
    expect(getSharedResourceCache().getStats().hits).toBeGreaterThanOrEqual(1);
  });
});
