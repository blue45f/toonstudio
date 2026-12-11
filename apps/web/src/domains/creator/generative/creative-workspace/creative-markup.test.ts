import { describe, expect, it } from "vitest";

import { applyCreativeEdit, isValidMarkup, replayCreativeEdits, type CreativeMarkup } from "./creative-markup";
import { CREATIVE_RASTER_HISTORY_LIMIT, CreativeRasterError, type CreativeRaster } from "./creative-raster";

const line: CreativeMarkup = { type: "markup", shape: "line", x1: 1, y1: 4, x2: 9, y2: 4, thickness: 1, color: "#a012fe" };
const source: CreativeRaster = { width: 11, height: 9, data: new Uint8ClampedArray(11 * 9 * 4) };
const ink = [160, 18, 254, 255];
function pixel(raster: CreativeRaster, x: number, y: number) {
  const at = (y * raster.width + x) * 4;
  return Array.from(raster.data.slice(at, at + 4));
}

describe("로컬 이미지 표시", () => {
  it("선을 지정한 위치에만 그리며 원본과 투명 영역을 보존한다", () => {
    const result = applyCreativeEdit(source, line);
    for (let y = 0; y < source.height; y += 1) for (let x = 0; x < source.width; x += 1) {
      expect(pixel(result, x, y)).toEqual(y === 4 && x >= 1 && x <= 9 ? ink : [0, 0, 0, 0]);
    }
    expect(source.data.every((v) => v === 0)).toBe(true);
  });

  it("불투명도와 숨은 색을 구분하고 중복된 꼭짓점을 한 번만 합성한다", () => {
    const data = new Uint8ClampedArray(source.data);
    for (let i = 0; i < data.length; i += 4) data.set([20, 10, 54, 255], i);
    const result = applyCreativeEdit({ ...source, data }, { ...line, thickness: 2 });
    expect(pixel(result, 3, 4)).toEqual(ink);
    expect(pixel(result, 3, 3)).toEqual([90, 14, 154, 255]);
    const box = applyCreativeEdit(source, { ...line, shape: "box", x1: 9, y1: 7, x2: 1, y2: 1, thickness: 2 });
    expect(pixel(box, 9, 1)).toEqual(ink);
    expect(pixel(box, 1, 8)).toEqual([160, 18, 254, 128]);
    expect(pixel(box, 5, 4)).toEqual([0, 0, 0, 0]);
  });

  it("뒤집은 화살촉과 화면 밖으로 나간 끝을 처리한다", () => {
    const arrow = applyCreativeEdit(source, { ...line, shape: "arrow", x1: 9, x2: 1 });
    expect(pixel(arrow, 5, 6)[3]).toBeGreaterThan(0);
    expect(pixel(arrow, 5, 2)[3]).toBeGreaterThan(0);
    expect(pixel(arrow, 1, 4)).toEqual(ink);
    const top = applyCreativeEdit(source, { ...line, shape: "arrow", y1: 0, y2: 0 });
    expect(pixel(top, 5, 2)[3]).toBeGreaterThan(0);
    expect(pixel(top, 5, 8)[3]).toBe(0);
  });

  it("회전·선·자르기는 순서대로 재생하고 단계 수를 제한한다", () => {
    const edited = replayCreativeEdits(source, [line, { type: "rotate", direction: "clockwise" }, { type: "crop", x: 4, y: 1, width: 1, height: 9 }]);
    for (let y = 0; y < 9; y += 1) expect(pixel(edited, 0, y)).toEqual(ink);
    expect(() => replayCreativeEdits(source, Array.from({ length: CREATIVE_RASTER_HISTORY_LIMIT + 1 }, () => line))).toThrow("creative-raster:history");
    expect(() => replayCreativeEdits(source, [{ type: "resize", width: 2, height: 2 }, line])).toThrow("creative-raster:operation");
  });

  it("빈 영역, 범위 밖 좌표·색·굵기 및 손상된 원본을 거절한다", () => {
    const invalid: Partial<CreativeMarkup>[] = [
      { x1: NaN }, { y1: Infinity }, { y1: 3.5 }, { y2: 9 }, { x2: -1 }, { x1: 11 },
      { x2: 1 }, { shape: "box" }, { color: "#abc" }, { color: "#zzzzzz" },
      { thickness: 0 }, { thickness: 65 }, { thickness: 1.5 },
    ];
    for (const change of invalid) {
      expect(isValidMarkup(source, { ...line, ...change })).toBe(false);
      expect(() => applyCreativeEdit(source, { ...line, ...change })).toThrow(CreativeRasterError);
    }
    expect(() => applyCreativeEdit({ ...source, width: 1234 }, line)).toThrow("creative-raster:pixels");
  });
});
