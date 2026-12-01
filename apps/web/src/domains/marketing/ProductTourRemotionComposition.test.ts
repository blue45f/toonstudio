import { describe, expect, it } from "vitest";

import {
  productTourBgmGainAtFrame,
  productTourCaptionAtFrame,
} from "./product-tour-remotion-timeline";

const fps = 30;

describe("ProductTourRemotionComposition", () => {
  it("ducks the score during narration and restores it after release", () => {
    expect(productTourBgmGainAtFrame(0, fps)).toBe(1);
    expect(productTourBgmGainAtFrame(Math.round(1 * fps), fps)).toBeCloseTo(0.24, 4);
    expect(productTourBgmGainAtFrame(Math.round(5.3 * fps), fps)).toBeGreaterThan(0.24);
    expect(productTourBgmGainAtFrame(Math.round(7 * fps), fps)).toBe(1);
  });

  it("selects localized captions from the same narration cue source", () => {
    expect(productTourCaptionAtFrame(Math.round(1 * fps), fps, "ko")).toContain("툰스튜디오");
    expect(productTourCaptionAtFrame(Math.round(1 * fps), fps, "en")).toContain("ToonStudio");
    // 새 타이밍: 1번 큐 자막은 5.568초에 끝나고 2번 큐는 7.768초에 시작하므로 6초에는 자막이 없다.
    expect(productTourCaptionAtFrame(Math.round(6 * fps), fps, "ko")).toBeNull();
  });
});
