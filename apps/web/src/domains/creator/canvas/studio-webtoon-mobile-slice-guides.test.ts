import { describe, expect, it } from "vitest";
import { webtoonMobileViewportFrames, webtoonSmartSlicePreviewLines } from "../workspace/webtoon-guides";

describe("studio-webtoon-guides 9:16 mobile frame & smart slice overlays", () => {
  it("generates centered 9:16 mobile viewport frames along vertical scroll height", () => {
    const frames = webtoonMobileViewportFrames(800, 3200);
    expect(frames.length).toBeGreaterThanOrEqual(2);
    expect(frames[0]!.width).toBe(752);
    expect(frames[0]!.height).toBe(Math.round((752 * 16) / 9));
    expect(frames[0]!.label).toBe("9:16 모바일 #1");
  });

  it("shifts horizontal smart slice preview lines away from overlapping bubbles", () => {
    const lines = webtoonSmartSlicePreviewLines(
      3200,
      [{ type: "bubble", x: 120, y: 1230, width: 220, height: 140 }],
      1280,
    );
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines[0]!.y).toBeLessThanOrEqual(1224);
    expect(lines[0]!.status).toBe("obstacle-avoided");
  });
});
