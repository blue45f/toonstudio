import { describe, expect, it } from "vitest";

import { normalizeStudioAiDrawingLayerPixels, studioAiDrawingReferencePixels } from "./studio-ai-drawing-layer-pixels";

const raster = (pixels: number[]) => ({ width: pixels.length / 4, height: 1, pixels: new Uint8ClampedArray(pixels) });

describe("AI 선화·그림자 결과 픽셀", () => {
  it("선화는 알파를 흰색에 한 번 합성한 불투명 회색 PNG 픽셀이다", () => {
    const result = normalizeStudioAiDrawingLayerPixels(raster([0, 0, 0, 128, 255, 255, 255, 255]), "lineart");
    expect(result?.pixels).toEqual(new Uint8ClampedArray([127, 127, 127, 255, 255, 255, 255, 255]));
  });
  it("그림자는 원본 RGB나 알파를 다시 곱하지 않는 흑색 매트다", () => {
    const result = normalizeStudioAiDrawingLayerPixels(raster([0, 0, 0, 128, 255, 255, 255, 255]), "shadow");
    expect(result?.pixels).toEqual(new Uint8ClampedArray([0, 0, 0, 128, 0, 0, 0, 0]));
  });
  it("모두 흰색·투명·불투명 검정인 결과와 잘못된 크기는 거절한다", () => {
    for (const pixels of [[255, 255, 255, 255], [0, 0, 0, 0], [0, 0, 0, 255]]) {
      for (const mode of ["lineart", "shadow"] as const) expect(normalizeStudioAiDrawingLayerPixels(raster(pixels), mode)).toBeNull();
    }
    expect(normalizeStudioAiDrawingLayerPixels({ width: 2, height: 1, pixels: new Uint8ClampedArray(4) }, "lineart")).toBeNull();
    expect(normalizeStudioAiDrawingLayerPixels({ width: 1025, height: 1025, pixels: new Uint8ClampedArray(0) }, "shadow")).toBeNull();
  });
  it("투명 패딩과 흰 패딩을 구분하고 보간에 투명 픽셀 RGB를 섞지 않는다", () => {
    const source = { width: 2, height: 4, pixels: new Uint8ClampedArray([
      255, 0, 0, 0, 0, 0, 0, 255, 255, 0, 0, 0, 0, 0, 0, 255,
      255, 0, 0, 0, 0, 0, 0, 255, 255, 0, 0, 0, 0, 0, 0, 255,
    ]) };
    const transparent = studioAiDrawingReferencePixels(source, 32, false);
    const white = studioAiDrawingReferencePixels(source, 32, true);
    expect(transparent).not.toBeNull(); expect(white).not.toBeNull();
    if (!transparent || !white) throw new Error("참조 픽셀 준비 실패");
    expect(transparent.pixels.slice(0, 4)).toEqual(new Uint8ClampedArray([0, 0, 0, 0]));
    expect(white.pixels.slice(0, 4)).toEqual(new Uint8ClampedArray([255, 255, 255, 255]));
    for (let index = 0; index < transparent.pixels.length; index += 4) {
      expect(transparent.pixels[index]).toBe(0);
      expect(transparent.pixels[index + 1]).toBe(0);
      expect(transparent.pixels[index + 2]).toBe(0);
      expect(white.pixels[index + 3]).toBe(255);
    }
  });
});
