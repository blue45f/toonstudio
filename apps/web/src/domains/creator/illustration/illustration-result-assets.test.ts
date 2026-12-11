import { describe, expect, it } from "vitest";

import { extractIllustrationInk, retainIllustrationHistory } from "./illustration-result-assets";
import type { IllustrationRenderedResult } from "./illustration-workbench-bridge";

describe("투명 선화와 작업 이력의 실제 데이터", () => {
  it("흰색은 투명해지고 색 선과 반투명 경계는 흰 바탕 합성에서 원본을 보존한다", () => {
    const pixels = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 200, 96, 128, 180, 111, 128, 128, 128, 255]);
    const original = new Uint8ClampedArray(pixels);
    const result = extractIllustrationInk({ width: 4, height: 1, data: pixels });
    expect(Array.from(result.data.slice(0, 4))).toEqual([0, 0, 0, 0]);
    expect(Array.from(result.data.slice(4, 8))).toEqual([0, 0, 0, 200]);
    for (let offset = 0; offset < pixels.length; offset += 4) {
      for (let channel = 0; channel < 3; channel += 1) {
        const before = pixels[offset + channel] * pixels[offset + 3] / 255 + 255 - pixels[offset + 3];
        const after = result.data[offset + channel] * result.data[offset + 3] / 255 + 255 - result.data[offset + 3];
        expect(Math.abs(before - after)).toBeLessThanOrEqual(1);
      }
    }
    expect(pixels).toEqual(original);
  });

  it("최근 네 결과와 실제 문자열 메모리 예산을 함께 지킨다", () => {
    const result = (dataUrl: string): IllustrationRenderedResult => ({ model: "fixture", previewDataUrl: dataUrl,
      layers: [{ name: "결과", dataUrl, width: 1, height: 1, blendMode: "normal" }] });
    const entries = Array.from({ length: 6 }, (_, id) => ({ id, result: result("image-" + id) }));
    expect(retainIllustrationHistory(entries).map((entry) => entry.id)).toEqual([0, 1, 2, 3]);
    const huge = { id: 7, result: result("x".repeat(17 * 1024 * 1024)) };
    expect(retainIllustrationHistory([huge, ...entries]).map((entry) => entry.id)).toEqual([0, 1, 2]);
    const oversizedSource = { id: 8, result: result("tiny"), sourceDataUrl: "s".repeat(17 * 1024 * 1024) };
    expect(retainIllustrationHistory([oversizedSource])).toHaveLength(0);
  });
});
