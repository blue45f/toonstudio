import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyCreativeRasterOperation, assertCreativeRaster, CREATIVE_RASTER_HISTORY_LIMIT,
  decodeCreativeRaster, readCreativeRaster, renderCreativeRaster, type CreativeRaster, type CreativeRasterOperation,
} from "./creative-raster";

const source = (): CreativeRaster => ({
  width: 2, height: 3,
  data: new Uint8ClampedArray([1, 11, 21, 255, 2, 12, 22, 254, 3, 13, 23, 253, 4, 14, 24, 252, 5, 15, 25, 251, 6, 16, 26, 250]),
});
const labels = (raster: CreativeRaster) => Array.from(raster.data).filter((_, index) => index % 4 === 0);
afterEach(() => vi.unstubAllGlobals());

describe("로컬 이미지 편집의 실제 픽셀 변환", () => {
  it("직사각형을 양방향 90도로 회전하고 원본·알파를 보존한다", () => {
    const original = source(); const before = original.data.slice();
    const clockwise = applyCreativeRasterOperation(original, { type: "rotate", direction: "clockwise" });
    expect([clockwise.width, clockwise.height]).toEqual([3, 2]);
    expect(labels(clockwise)).toEqual([5, 3, 1, 6, 4, 2]);
    expect(Array.from(clockwise.data).filter((_, i) => i % 4 === 3)).toEqual([251, 253, 255, 250, 252, 254]);
    const restored = applyCreativeRasterOperation(clockwise, { type: "rotate", direction: "counterclockwise" });
    expect(restored).toEqual(original);
    expect(labels(applyCreativeRasterOperation(original, { type: "rotate", direction: "counterclockwise" }))).toEqual([2, 4, 6, 1, 3, 5]);
    expect(original.data).toEqual(before);
  });

  it("수평·수직 반전의 픽셀 순서를 유지한다", () => {
    expect(labels(applyCreativeRasterOperation(source(), { type: "flip", axis: "horizontal" }))).toEqual([2, 1, 4, 3, 6, 5]);
    expect(labels(applyCreativeRasterOperation(source(), { type: "flip", axis: "vertical" }))).toEqual([5, 6, 3, 4, 1, 2]);
  });

  it("지정한 영역만 잘라 새로운 픽셀 배열로 반환한다", () => {
    const original = source();
    const result = applyCreativeRasterOperation(original, { type: "crop", x: 1, y: 1, width: 1, height: 2 });
    expect([result.width, result.height]).toEqual([1, 2]); expect(labels(result)).toEqual([4, 6]);
    result.data[0] = 200; expect(original.data[12]).toBe(4);
  });

  it("투명한 파란 픽셀이 확대된 빨간 가장자리에 번지지 않는다", () => {
    const raster = { width: 2, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 0]) };
    const result = applyCreativeRasterOperation(raster, { type: "resize", width: 3, height: 1 });
    expect(Array.from(result.data)).toEqual([255, 0, 0, 255, 255, 0, 0, 128, 0, 0, 0, 0]);
    expect(Array.from(raster.data)).toEqual([255, 0, 0, 255, 0, 0, 255, 0]);
  });

  it("채도 0은 휘도로 바꾸고 원래 투명도는 그대로 둔다", () => {
    const raster = { width: 1, height: 1, data: new Uint8ClampedArray([255, 0, 0, 64]) };
    const result = applyCreativeRasterOperation(raster, { type: "adjust", exposure: 0, contrast: 1, saturation: 0 });
    expect(Array.from(result.data)).toEqual([54, 54, 54, 64]);
    expect(Array.from(raster.data)).toEqual([255, 0, 0, 64]);
  });

  it("노출과 대비를 실제 RGB에 적용하고 중립 보정은 픽셀을 유지한다", () => {
    const raster = { width: 1, height: 1, data: new Uint8ClampedArray([50, 100, 200, 99]) };
    expect(Array.from(applyCreativeRasterOperation(raster, { type: "adjust", exposure: 1, contrast: 1, saturation: 1 }).data)).toEqual([100, 200, 255, 99]);
    expect(Array.from(applyCreativeRasterOperation(raster, { type: "adjust", exposure: 0, contrast: 0, saturation: 1 }).data)).toEqual([128, 128, 128, 99]);
    const neutral = applyCreativeRasterOperation(raster, { type: "adjust", exposure: 0, contrast: 1, saturation: 1 });
    expect(neutral).toEqual(raster); expect(neutral.data).not.toBe(raster.data);
  });

  it("단색 키의 페더를 기존 알파와 곱하고 RGB를 변경하지 않는다", () => {
    const raster = { width: 3, height: 1, data: new Uint8ClampedArray([255, 255, 255, 255, 245, 245, 245, 128, 200, 200, 200, 64]) };
    const result = applyCreativeRasterOperation(raster, { type: "remove-color", color: [255, 255, 255], tolerance: 0, feather: 20 });
    expect(Array.from(result.data)).toEqual([255, 255, 255, 0, 245, 245, 245, 64, 200, 200, 200, 64]);
    expect(Array.from(raster.data).filter((_, i) => i % 4 === 3)).toEqual([255, 128, 64]);
  });

  it("명령 이력을 원본부터 재현해 되돌리기 결과를 정확히 복원한다", () => {
    const original = source();
    const operations: CreativeRasterOperation[] = [{ type: "rotate", direction: "clockwise" }, { type: "crop", x: 1, y: 0, width: 2, height: 2 }];
    expect(labels(renderCreativeRaster(original, operations))).toEqual([3, 1, 4, 2]);
    expect(labels(renderCreativeRaster(original, operations.slice(0, 1)))).toEqual([5, 3, 1, 6, 4, 2]);
    expect(renderCreativeRaster(original, [])).toBe(original);
    expect(() => renderCreativeRaster(original, Array.from({ length: CREATIVE_RASTER_HISTORY_LIMIT + 1 }, () => operations[0]))).toThrow("creative-raster:history");
  });
});

describe("파일·크기·잘못된 입력 경계", () => {
  it.each([0, -1, 1.5, NaN, Infinity, 4097])("잘못된 출력 너비 %s를 할당 전에 거부한다", (width) => {
    expect(() => applyCreativeRasterOperation(source(), { type: "resize", width, height: 1 })).toThrow("creative-raster:dimensions");
  });
  it("총 픽셀 상한과 불완전한 RGBA를 거부한다", () => {
    expect(() => applyCreativeRasterOperation(source(), { type: "resize", width: 4096, height: 4096 })).toThrow("creative-raster:dimensions");
    expect(() => assertCreativeRaster({ width: 2, height: 1, data: new Uint8ClampedArray(7) })).toThrow("creative-raster:pixels");
  });
  it.each([{ x: -1, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 3 }, { x: 0.2, y: 0 }])("영역 밖 자르기 %j를 거부한다", (position) => {
    expect(() => applyCreativeRasterOperation(source(), { type: "crop", ...position, width: 1, height: 1 })).toThrow("creative-raster:crop");
  });
  it("NaN·과도한 노출·잘못된 색·페더를 거부한다", () => {
    expect(() => applyCreativeRasterOperation(source(), { type: "adjust", exposure: 4, contrast: 1, saturation: 1 })).toThrow("creative-raster:operation");
    expect(() => applyCreativeRasterOperation(source(), { type: "adjust", exposure: 0, contrast: NaN, saturation: 1 })).toThrow("creative-raster:operation");
    expect(() => applyCreativeRasterOperation(source(), { type: "remove-color", color: [-1, 0, 0], tolerance: 0, feather: 0 })).toThrow("creative-raster:operation");
    expect(() => applyCreativeRasterOperation(source(), { type: "remove-color", color: [0, 0, 0], tolerance: 0, feather: 129 })).toThrow("creative-raster:operation");
  });
  it("외부 URL·SVG·잘못된 base64를 네트워크 요청 없이 거부한다", async () => {
    const network = vi.fn(); vi.stubGlobal("fetch", network);
    for (const value of ["https://example.com/image.png", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/png;base64,a", "data:image/png;base64,!!!!"]) {
      await expect(decodeCreativeRaster(value)).rejects.toThrow("creative-raster:format");
    }
    expect(network).not.toHaveBeenCalled();
  });
  it("12MiB를 넘는 파일과 MIME 불일치를 브라우저 이미지 해독 전에 거부한다", async () => {
    const oversized = new File(["x"], "large.png", { type: "image/png" });
    Object.defineProperty(oversized, "size", { value: 12 * 1024 * 1024 + 1 });
    await expect(readCreativeRaster(oversized)).rejects.toThrow("12MB");
    await expect(readCreativeRaster(new File(["<svg/>"], "vector.svg", { type: "image/svg+xml" }))).rejects.toThrow("지원하지");
    const broken = new File(["bad"], "broken.png", { type: "image/png" });
    Object.defineProperty(broken, "arrayBuffer", { value: async () => new TextEncoder().encode("bad").buffer });
    await expect(readCreativeRaster(broken)).rejects.toThrow("헤더");
  });
});

