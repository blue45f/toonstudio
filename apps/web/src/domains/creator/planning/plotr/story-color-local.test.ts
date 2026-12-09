import { describe, expect, it } from "vitest";
import { colorStoryRgba, countStoryColorRegions } from "./story-color-local";
import { colorTestInput, colorTestLineart } from "./story-color-test-fixtures";

describe("실제 원본 크기의 A–F 로컬 채색", () => {
  it("A/B 위치별 색과 네 개 실제 RGBA 레이어를 만들고 원본 픽셀을 변경하지 않는다", async () => {
    const image = colorTestLineart(), before = image.data.slice(), input = await colorTestInput("local", image);
    const result = colorStoryRgba(image, input); const base = result.layers.find(layer => layer.role === "base");
    if (!base) throw new Error("밑색 레이어 누락");
    expect(result.layers.map(layer => [layer.role, layer.blendMode, layer.clipping, layer.locked])).toEqual([["lineart", "multiply", false, true], ["highlight", "screen", true, false], ["shadow", "multiply", true, false], ["base", "normal", false, false]]);
    expect(Array.from(base.imageData.data.slice((40 * 160 + 40) * 4, (40 * 160 + 40) * 4 + 3))).toEqual(input.palettes[0]?.baseRgb);
    expect(Array.from(base.imageData.data.slice((40 * 160 + 120) * 4, (40 * 160 + 120) * 4 + 3))).toEqual(input.palettes[1]?.baseRgb);
    expect(image.data).toEqual(before); expect(result.statistics.painted).toBeGreaterThan(8000); expect(result.statistics.shadow).toBeGreaterThan(100); expect(result.statistics.highlight).toBeGreaterThan(100);
    expect(result.composite.width).toBe(160); expect(result.composite.height).toBe(80);
  });
  it("평면 채색 선택은 빈 명암·하이라이트를 실제 투명 픽셀로 내보낸다", async () => {
    const image = colorTestLineart(), input = await colorTestInput("local", image);
    const result = colorStoryRgba(image, { ...input, settings: { ...input.settings, shading: "flat" } });
    for (const layer of result.layers.filter(layer => layer.role === "shadow" || layer.role === "highlight")) expect(layer.imageData.data.some((value, index) => index % 4 === 3 && value !== 0)).toBe(false);
    expect(result.statistics.shadow).toBe(0); expect(result.statistics.highlight).toBe(0); expect(result.statistics.painted).toBeGreaterThan(0);
  });
  it("세로 원고는 축소 없이 타일 채색하고 모든 실제 레이어의 원래 크기를 보존한다", async () => {
    const image = colorTestLineart(280, 840), input = await colorTestInput("local", image);
    const result = colorStoryRgba(image, { ...input, marks: [{ label: "A", x: .25, y: .2 }, { label: "B", x: .75, y: .2 }] });
    expect(result.statistics.tiles).toBeGreaterThan(1); expect(result.layers.every(layer => layer.imageData.width === 280 && layer.imageData.height === 840 && layer.imageData.data.length === 280 * 840 * 4)).toBe(true);
  });
  it("노이즈 영역 8192개 초과를 픽셀 엔진의 개별 영역 할당 전에 거절한다", () => {
    const width = 182, height = 182, data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const value = x % 2 === 0 && y % 2 === 0 ? 255 : 0; data.set([value, value, value, 255], (y * width + x) * 4); }
    expect(() => countStoryColorRegions({ width, height, data }, 185)).toThrow(/8192/u);
  });
  it("원본 크기·마킹·팔레트 대응이 틀리면 성공 이미지로 표시하지 않는다", async () => {
    const image = colorTestLineart(), input = await colorTestInput("local", image);
    expect(() => colorStoryRgba({ ...image, width: 80 }, input)).toThrow(/해상도/u);
    expect(() => colorStoryRgba(image, { ...input, marks: [] })).toThrow();
    const palettes = input.palettes.map(palette => palette.label === "F" ? { ...palette, reference: input.source } : palette);
    expect(() => colorStoryRgba(image, { ...input, palettes })).toThrow(/F 참조/u);
    expect(() => countStoryColorRegions({ ...image, data: image.data.slice(4) }, 185)).toThrow(/RGBA/u);
  });
});
