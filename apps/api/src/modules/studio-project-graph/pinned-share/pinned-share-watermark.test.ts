import { encodePng, Image } from "image-js";
import { describe, expect, it } from "vitest";

import { burnPinnedShareWatermark, inspectWatermarkRaster, supportsPinnedShareWatermark } from "./pinned-share-watermark";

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

  it("발급 전에 지원하지 않는 형식과 크기를 확인한다", () => {
    const metadata = { width: 64, height: 64, byteLength: 32, mediaType: "image/png" as const };
    expect(supportsPinnedShareWatermark(metadata)).toBe(true);
    expect(supportsPinnedShareWatermark({ ...metadata, mediaType: "image/webp" })).toBe(true);
    expect(supportsPinnedShareWatermark({ ...metadata, mediaType: "image/webp", width: 4097, height: 4097 })).toBe(false);
    expect(supportsPinnedShareWatermark({ ...metadata, byteLength: 32 * 1024 * 1024 })).toBe(false);
  });

  it("PNG 헤더 크기와 고정된 검수 페이지 크기가 일치해야 디코딩할 수 있다", () => {
    const bytes = encodePng(new Image(64, 64));
    expect(() => inspectWatermarkRaster({ bytes, mediaType: "image/png", width: 65, height: 64 })).toThrow();
    expect(inspectWatermarkRaster({ bytes, mediaType: "image/png", width: 64, height: 64 })).toEqual({ width: 64, height: 64 });
  });

  it("동기 PNG·JPEG 경로는 WebP 원본을 내보내지 않는다", () => {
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
