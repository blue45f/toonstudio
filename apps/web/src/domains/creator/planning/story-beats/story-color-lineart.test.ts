import { describe, expect, it } from "vitest";
import { extractStoryColorLineart, storyColorLineartMethodSchema } from "./story-color-lineart";
import { colorTestLineart } from "./story-color-test-fixtures";

describe("별도 로컬 선화의 실제 픽셀 처리", () => {
  it("명도 임계값은 어두운 픽셀을 검정/alpha로 옮기며 원본 RGBA를 바꾸지 않는다", () => {
    const input = colorTestLineart(), before = Uint8ClampedArray.from(input.data);
    const result = extractStoryColorLineart(input, "luminance-threshold", 185);
    expect(result.width).toBe(input.width); expect(result.height).toBe(input.height);
    expect(Array.from(result.data.slice((3 * input.width + 3) * 4, (3 * input.width + 3) * 4 + 4))).toEqual([0, 0, 0, 255]);
    expect(result.data[(20 * input.width + 20) * 4 + 3]).toBe(0); expect(input.data).toEqual(before); expect(result.data).not.toBe(input.data);
  });
  it("Sobel은 동일한 어두운 면 내부가 아니라 실제 밝기 경계를 추출한다", () => {
    const width = 16, height = 16, data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(x < 8 ? [0, 0, 0, 255] : [255, 255, 255, 255], (y * width + x) * 4);
    const result = extractStoryColorLineart({ width, height, data }, "sobel-edge", 100);
    expect(result.data[(8 * width + 3) * 4 + 3]).toBe(0); expect(result.data[(8 * width + 7) * 4 + 3]).toBe(255); expect(result.data[(8 * width + 8) * 4 + 3]).toBe(255); expect(result.data[(8 * width + 12) * 4 + 3]).toBe(0);
  });
  it("투명 영역을 검정으로 채우지 않고 입력 alpha를 보존한다", () => {
    const input = { width: 3, height: 1, data: new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 128, 255, 255, 255, 255]) };
    expect(Array.from(extractStoryColorLineart(input, "luminance-threshold", 185).data)).toEqual([0, 0, 0, 0, 0, 0, 0, 128, 0, 0, 0, 0]);
  });
  it("컬러 그림의 어두운 면도 추출되는 실제 임계값 방식을 숨기지 않는다", () => {
    const input = { width: 1, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255]) };
    expect(extractStoryColorLineart(input, "luminance-threshold", 185).data[3]).toBe(255);
    expect(extractStoryColorLineart(input, "luminance-threshold", 16).data[3]).toBe(0);
  });
  it("세로 원본을 자동 축소하지 않는다", () => {
    const input = colorTestLineart(32, 1024), result = extractStoryColorLineart(input, "sobel-edge", 100);
    expect([result.width, result.height, result.data.length]).toEqual([32, 1024, 32 * 1024 * 4]);
  });
  it("잘못된 픽셀·한도·방식·취소는 실제 출력 전에 실패한다", () => {
    const input = colorTestLineart(); expect(() => extractStoryColorLineart({ ...input, data: new Uint8ClampedArray(1) }, "sobel-edge", 185)).toThrow();
    expect(() => extractStoryColorLineart({ ...input, width: 8193 }, "sobel-edge", 185)).toThrow(/8192/u);
    expect(() => extractStoryColorLineart(input, "luminance-threshold", 0)).toThrow(); expect(storyColorLineartMethodSchema.safeParse("semantic-ai").success).toBe(false);
    const controller = new AbortController(); controller.abort(); expect(() => extractStoryColorLineart(input, "sobel-edge", 185, controller.signal)).toThrow();
  });
});
