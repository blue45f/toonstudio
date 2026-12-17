import { encodePng, Image } from "image-js";
import { describe, expect, it } from "vitest";

import { burnPinnedShareWatermark } from "./pinned-share-watermark";

describe("burnPinnedShareWatermark", () => {
  it("원본과 다른 PNG 파생본을 만들고 크기를 유지한다", () => {
    const data = new Uint8Array(64 * 64 * 4).fill(255);
    const original = Buffer.from(
      encodePng(new Image(64, 64, { data, colorModel: "RGBA" })),
    );
    const derivative = burnPinnedShareWatermark({
      bytes: original,
      mediaType: "image/png",
      width: 64,
      height: 64,
    });
    expect(derivative.equals(original)).toBe(false);
    expect([...derivative.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  });

  it("WebP는 원본 폴백 없이 실패한다", () => {
    expect(() =>
      burnPinnedShareWatermark({
        bytes: new Uint8Array([1, 2, 3]),
        mediaType: "image/webp",
        width: 1,
        height: 1,
      }),
    ).toThrow();
  });
});
