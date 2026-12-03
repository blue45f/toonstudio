import { describe, expect, it } from "vitest";

import {
  computeStudioSelectionBorderCoverage,
  hasStudioSelectionBorderCoverage,
  isStudioSelectionBorderDrawGeometry,
  parseStudioSelectionBorderHexColor,
  planStudioSelectionBorderDrawMask,
  studioSelectionBorderDrawPadding,
  studioSelectionBorderOverlayPixels,
  type StudioSelectionBorderDrawGeometry,
} from "./studio-selection-border-draw";

import type { PixelSelection } from "../studio-selection-tools";

/** 여백 포함 마스크: [x0, x1) × [y0, y1) 칸을 255 로 채운다(좌표는 캔버스 기준). */
function rectMask(geometry: StudioSelectionBorderDrawGeometry, x0: number, y0: number, x1: number, y1: number, value = 255) {
  const padding = studioSelectionBorderDrawPadding(geometry);
  const width = geometry.width + padding * 2;
  const alpha = new Uint8ClampedArray(width * (geometry.height + padding * 2));
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) alpha[(y + padding) * width + x + padding] = value;
  }
  return alpha;
}

const row = (coverage: Uint8ClampedArray, width: number, y: number) => [...coverage.subarray(y * width, (y + 1) * width)];

describe("선택 테두리 덮임 계산", () => {
  const base = { width: 12, height: 12, widthPx: 2, canvasEdge: true } as const;

  it("안쪽·중앙·바깥쪽이 경계를 기준으로 선 폭만큼 칠한다", () => {
    const inside = { ...base, placement: "inside" } as const;
    expect(row(computeStudioSelectionBorderCoverage(rectMask(inside, 3, 3, 9, 9), inside), 12, 6))
      .toEqual([0, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 0]);
    const outside = { ...base, placement: "outside" } as const;
    expect(row(computeStudioSelectionBorderCoverage(rectMask(outside, 3, 3, 9, 9), outside), 12, 6))
      .toEqual([0, 255, 255, 0, 0, 0, 0, 0, 0, 255, 255, 0]);
    const center = { ...base, placement: "center" } as const;
    expect(row(computeStudioSelectionBorderCoverage(rectMask(center, 3, 3, 9, 9), center), 12, 6))
      .toEqual([0, 0, 255, 255, 0, 0, 0, 0, 255, 255, 0, 0]);
  });

  it("소수 선 폭은 띠 끝 픽셀을 일부만 덮고, 모서리는 둥글게 남는다", () => {
    const geometry = { ...base, widthPx: 1.5, placement: "outside" } as const;
    const coverage = computeStudioSelectionBorderCoverage(rectMask(geometry, 3, 3, 9, 9), geometry);
    expect(row(coverage, 12, 6).slice(0, 4)).toEqual([0, 128, 255, 0]);
    // (1,2)는 선택 모서리 (3,3)에서 √5 떨어져 일부만 덮인다.
    expect(coverage[2 * 12 + 1]).toBeGreaterThan(0);
    expect(coverage[2 * 12 + 1]).toBeLessThan(255);
  });

  it("경계 픽셀의 부분 알파는 안·밖 몫으로 나눠 중앙 테두리가 빈틈없이 덮는다", () => {
    const geometry = { ...base, widthPx: 2, placement: "center" } as const;
    const mask = rectMask(geometry, 3, 3, 9, 9);
    const soft = rectMask(geometry, 2, 3, 3, 9, 100);
    for (let index = 0; index < mask.length; index += 1) mask[index] = Math.max(mask[index]!, soft[index]!);
    const coverage = computeStudioSelectionBorderCoverage(mask, geometry);
    expect(coverage[6 * 12 + 2]).toBe(255);
    const inside = { ...geometry, placement: "inside" } as const;
    expect(computeStudioSelectionBorderCoverage(mask, inside)[6 * 12 + 2]).toBe(100);
  });

  it("캔버스 가장자리를 켜면 캔버스 밖을 선택 밖으로 보고, 끄면 그 가장자리에서 잘라 낸다", () => {
    const on = { ...base, placement: "inside" } as const;
    const full = computeStudioSelectionBorderCoverage(rectMask(on, 0, 0, 12, 12), on);
    expect(row(full, 12, 6)).toEqual([255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255]);
    const off = { ...on, canvasEdge: false } as const;
    const padding = studioSelectionBorderDrawPadding(off);
    expect(padding).toBe(4);
    const none = computeStudioSelectionBorderCoverage(rectMask(off, -padding, -padding, 12 + padding, 12 + padding), off);
    expect(hasStudioSelectionBorderCoverage(none)).toBe(false);
    // 캔버스 밖까지 이어진 선택은 안쪽 경계만 캔버스 안에 남는다.
    const clipped = computeStudioSelectionBorderCoverage(rectMask(off, -padding, 3, 9, 9), off);
    expect(row(clipped, 12, 6)).toEqual([0, 0, 0, 0, 0, 0, 0, 255, 255, 0, 0, 0]);
  });

  it("크기·선 폭·위치·마스크 길이가 어긋나면 계산하지 않는다", () => {
    const geometry = { ...base, placement: "inside" } as const;
    for (const invalid of [
      { widthPx: 0 }, { widthPx: 129 }, { widthPx: Number.NaN }, { width: 0 }, { height: 1.5 },
      { placement: "around" as never }, { canvasEdge: "yes" as never }, { width: 8192, canvasEdge: false },
    ]) {
      expect(isStudioSelectionBorderDrawGeometry({ ...geometry, ...invalid })).toBe(false);
    }
    expect(isStudioSelectionBorderDrawGeometry({ ...geometry, width: 8192, height: 2 })).toBe(true);
    expect(() => computeStudioSelectionBorderCoverage(new Uint8ClampedArray(3), geometry)).toThrow(RangeError);
    expect(() => computeStudioSelectionBorderCoverage(new Uint8ClampedArray(144), { ...geometry, widthPx: 0 })).toThrow(RangeError);
  });
});

describe("선택 테두리 마스크 계획", () => {
  const selection: PixelSelection = {
    subpaths: [{ mode: "add", points: [{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 0.5 }] }],
    featherPx: 6,
    invert: false,
  };

  it("페더 없이 여백만큼 옮기고 뒤집기를 반영한다", () => {
    const geometry = { width: 10, height: 20, widthPx: 3, placement: "outside", canvasEdge: false } as const;
    const plan = planStudioSelectionBorderDrawMask(selection, geometry, { flipX: true })!;
    expect(plan).toMatchObject({ width: 20, height: 30, featherPx: 0, invert: false });
    expect(plan.steps[0]!.points).toEqual([[15, 5], [10, 5], [10, 15]]);
    const flat = planStudioSelectionBorderDrawMask(selection, { ...geometry, canvasEdge: true }, { flipY: true })!;
    expect(flat).toMatchObject({ width: 10, height: 20 });
    expect(flat.steps[0]!.points).toEqual([[0, 20], [5, 20], [5, 10]]);
    expect(planStudioSelectionBorderDrawMask({ subpaths: [], featherPx: 0, invert: false }, geometry)).toBeNull();
  });
});

describe("선택 테두리 색", () => {
  it("16진 색을 읽고 덧그림 RGBA 를 만든다", () => {
    expect(parseStudioSelectionBorderHexColor("#7c5cfc")).toEqual({ r: 124, g: 92, b: 252, a: 1 });
    expect(parseStudioSelectionBorderHexColor(" #F0a8 ")).toEqual({ r: 255, g: 0, b: 170, a: 136 / 255 });
    expect(parseStudioSelectionBorderHexColor("#12345678")?.a).toBeCloseTo(0x78 / 255);
    expect(parseStudioSelectionBorderHexColor("red")).toBeNull();
    expect(parseStudioSelectionBorderHexColor("#12345")).toBeNull();
    const pixels = studioSelectionBorderOverlayPixels(new Uint8ClampedArray([0, 255, 128]), { r: 10, g: 20, b: 30, a: 0.5 });
    expect([...pixels]).toEqual([0, 0, 0, 0, 10, 20, 30, 128, 10, 20, 30, 64]);
  });
});
