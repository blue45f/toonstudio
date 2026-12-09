import { describe, expect, it } from "vitest";
import type { StudioFreeRepairRaster } from "../studio-ai-free-image-repair";
import { constrainStudioAiLineartToSource, prepareStudioAiLineartSourceGuide } from "./studio-ai-lineart-source-guide";

function raster(width = 17, height = 9): StudioFreeRepairRaster {
  return { width, height, pixels: new Uint8ClampedArray(width * height * 4).fill(255) };
}
function point(value: StudioFreeRepairRaster, x: number, y: number, gray: number, alpha = 255): void {
  const offset = (y * value.width + x) * 4;
  value.pixels.set([gray, gray, gray, alpha], offset);
}
function pixel(value: StudioFreeRepairRaster, x: number, y: number): number[] {
  return Array.from(value.pixels.slice((y * value.width + x) * 4, (y * value.width + x + 1) * 4));
}
function guideOf(source: StudioFreeRepairRaster) {
  const guide = prepareStudioAiLineartSourceGuide(source);
  if (!guide) throw new Error("검증 원본에 윤곽이 있어야 한다");
  return guide;
}
function constrained(source: StudioFreeRepairRaster, generated: StudioFreeRepairRaster) {
  const result = constrainStudioAiLineartToSource(guideOf(source), generated);
  if (!result) throw new Error("원본을 따른 선화 결과가 있어야 한다");
  return result;
}

describe("원본 보존 선화의 실제 픽셀 경계", () => {
  it("원래 선을 유지하고 멀리 생긴 선을 지우며 가까운 선만 약하게 허용한다", () => {
    const source = raster();
    const generated = raster();
    for (let y = 1; y < 8; y += 1) {
      point(source, 4, y, 0);
      point(generated, 5, y, 0);
      point(generated, 13, y, 0);
    }
    const sourceBefore = source.pixels.slice();
    const generatedBefore = generated.pixels.slice();
    const result = constrained(source, generated);
    expect(pixel(result, 4, 4)).toEqual([0, 0, 0, 255]);
    const nearby = pixel(result, 5, 4);
    expect(nearby[0]).toBeGreaterThan(0);
    expect(nearby[0]).toBeLessThan(255);
    expect(nearby[1]).toBe(nearby[0]);
    expect(nearby[2]).toBe(nearby[0]);
    expect(nearby[3]).toBe(255);
    expect(pixel(result, 13, 4)).toEqual([255, 255, 255, 255]);
    expect(source.pixels).toEqual(sourceBefore);
    expect(generated.pixels).toEqual(generatedBefore);
    expect(result.pixels).not.toBe(source.pixels);
    expect(result.pixels).not.toBe(generated.pixels);
  });

  it("투명 RGB를 윤곽으로 오인하지 않고 부분 알파 선은 흰 바탕의 밝기로 보존한다", () => {
    const source = raster();
    const generated = raster();
    point(source, 3, 4, 0, 128);
    point(source, 13, 4, 0, 0);
    point(generated, 13, 4, 0);
    const result = constrained(source, generated);
    expect(pixel(result, 3, 4)).toEqual([127, 127, 127, 255]);
    expect(pixel(result, 13, 4)).toEqual([255, 255, 255, 255]);
  });

  it("밝기가 비슷해도 색이 나뉜 원본 경계를 유지한다", () => {
    const source = raster();
    const generated = raster();
    for (let y = 0; y < source.height; y += 1) for (let x = 0; x < source.width; x += 1) {
      source.pixels.set(x < 8 ? [255, 0, 0, 255] : [0, 76, 0, 255], (y * source.width + x) * 4);
    }
    point(generated, 8, 4, 0);
    point(generated, 2, 4, 0);
    const result = constrained(source, generated);
    expect(pixel(result, 8, 4)).toEqual([0, 0, 0, 255]);
    expect(pixel(result, 2, 4)).toEqual([255, 255, 255, 255]);
  });

  it("비정사각 원본의 위치와 크기를 그대로 사용한다", () => {
    const source = raster(5, 15);
    const generated = raster(5, 15);
    point(source, 1, 11, 0);
    point(generated, 3, 2, 0);
    const result = constrained(source, generated);
    expect([result.width, result.height]).toEqual([5, 15]);
    expect(pixel(result, 1, 11)).toEqual([0, 0, 0, 255]);
    expect(pixel(result, 3, 2)).toEqual([255, 255, 255, 255]);
  });

  it("선이 없는 단색·완전 투명 입력은 보존 모드로 처리하지 않는다", () => {
    for (const gray of [0, 120, 255]) {
      const source = raster();
      for (let y = 0; y < source.height; y += 1) for (let x = 0; x < source.width; x += 1) point(source, x, y, gray);
      expect(prepareStudioAiLineartSourceGuide(source)).toBeNull();
    }
    const transparent = raster();
    transparent.pixels.fill(0);
    expect(prepareStudioAiLineartSourceGuide(transparent)).toBeNull();
  });

  it("불완전한 버퍼나 다른 크기의 생성 결과를 적용하지 않는다", () => {
    expect(prepareStudioAiLineartSourceGuide({ width: 17, height: 9, pixels: new Uint8ClampedArray(4) })).toBeNull();
    const source = raster();
    point(source, 4, 4, 0);
    const guide = guideOf(source);
    expect(constrainStudioAiLineartToSource(guide, raster(9, 17))).toBeNull();
    expect(constrainStudioAiLineartToSource(guide, { ...source, pixels: new Uint8ClampedArray(4) })).toBeNull();
  });
});
