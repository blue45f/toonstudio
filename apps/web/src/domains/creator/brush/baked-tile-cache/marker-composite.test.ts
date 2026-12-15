import { describe, expect, it } from "vitest";

import { studioLiveCompositeMode } from "./incremental-delta-stroke-buffer";
import { compositeRgbaPixelInto } from "./layer-stroke-bitmap-baker";

describe("마커 합성", () => {
  it("같은 불투명도를 겹쳐도 더 진해지지 않고 색은 섞인다", () => {
    const marker = new Uint8ClampedArray([255, 0, 0, 128]);
    compositeRgbaPixelInto(marker, 0, 0, 0, 255, 128, { mode: "marker" });
    expect(marker[3]).toBe(128);
    expect(marker[2]).toBeGreaterThan(0);
    expect(marker[0]).toBeLessThan(255);

    const sourceOver = new Uint8ClampedArray([255, 0, 0, 128]);
    compositeRgbaPixelInto(sourceOver, 0, 0, 0, 255, 128, { mode: "source-over" });
    expect(sourceOver[3]).toBeGreaterThan(marker[3]);
  });

  it("레이어 합성이 마커면 긋는 중에도 마커 합성을 쓴다", () => {
    expect(studioLiveCompositeMode("marker", "source-over", "source-over")).toBe("marker");
    expect(studioLiveCompositeMode(undefined, "kubelka-munk", "source-over")).toBe("kubelka-munk");
  });

  it("빈 칸에는 찍은 불투명도만 남긴다", () => {
    const dst = new Uint8ClampedArray(4);
    compositeRgbaPixelInto(dst, 0, 8, 16, 32, 90, { mode: "marker" });
    expect(dst[3]).toBe(90);
    expect(dst[0]).toBe(8);
  });
});
