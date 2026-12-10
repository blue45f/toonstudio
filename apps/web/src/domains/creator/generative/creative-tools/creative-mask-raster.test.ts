import { describe, expect, it, vi } from "vitest";
import { copyCreativeMaskToOutput, normalizeCreativeMaskPixels } from "./creative-mask-raster";

describe("부분 편집 마스크의 실제 출력 픽셀", () => {
  it("투명한 원본 RGB와 반투명 잔여를 보호 영역으로 만들고 선택된 픽셀만 흰색으로 보낸다", () => {
    const pixels = new Uint8ClampedArray([
      255, 0, 0, 0,
      10, 200, 30, 127,
      10, 200, 30, 128,
      0, 0, 0, 255,
    ]);
    expect(normalizeCreativeMaskPixels(pixels)).toBe(true);
    expect(Array.from(pixels)).toEqual([
      0, 0, 0, 255,
      0, 0, 0, 255,
      255, 255, 255, 255,
      255, 255, 255, 255,
    ]);
  });

  it("완전히 지워졌거나 빈 선택은 흰 픽셀 존재로 오인하지 않는다", () => {
    expect(normalizeCreativeMaskPixels(new Uint8ClampedArray())).toBe(false);
    const erased = new Uint8ClampedArray([255, 255, 255, 0, 255, 255, 255, 64]);
    expect(normalizeCreativeMaskPixels(erased)).toBe(false);
    expect(Array.from(erased)).toEqual([0, 0, 0, 255, 0, 0, 0, 255]);
  });

  it("끝부분의 선택도 누락하지 않고 원본 높이를 작은 띠로 나눠 같은 위치에 복사한다", () => {
    const getImageData = vi.fn((x: number, y: number, width: number, height: number): ImageData => {
      const data = new Uint8ClampedArray(width * height * 4);
      if (y === 64) data[data.length - 1] = 255;
      return { width, height, data, colorSpace: "srgb" };
    });
    const output: { pixels: ImageData; x: number; y: number }[] = [];
    const putImageData = vi.fn((pixels: ImageData, x: number, y: number) => { output.push({ pixels, x, y }); });
    // 테스트는 픽셀 읽기·쓰기 경계만 제공하며 브라우저 합성 결과와 구분한다.
    const layer = { getImageData } as unknown as CanvasRenderingContext2D;
    const target = { putImageData } as unknown as CanvasRenderingContext2D;
    expect(copyCreativeMaskToOutput(layer, target, 5, 70)).toBe(true);
    expect(getImageData.mock.calls).toEqual([[0, 0, 5, 32], [0, 32, 5, 32], [0, 64, 5, 6]]);
    expect(output.map(({ x, y }) => [x, y])).toEqual([[0, 0], [0, 32], [0, 64]]);
    expect(Array.from(output.at(-1)?.pixels.data.slice(-4) ?? [])).toEqual([255, 255, 255, 255]);
    expect(Array.from(output[0]?.pixels.data.slice(0, 4) ?? [])).toEqual([0, 0, 0, 255]);
  });
});
