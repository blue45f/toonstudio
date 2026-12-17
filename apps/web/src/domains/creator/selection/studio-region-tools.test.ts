import { describe, expect, it } from "vitest";

import {
  brushRegionMask,
  buildDoodleStylePlan,
  invertRegionMask,
  lassoRegionMask,
  liquifyPushRegion,
  rectRegionMask,
  separateRegion,
  type RegionLayerPixels,
} from "./studio-region-tools";

function pixels(width: number, height: number): RegionLayerPixels {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    rgba[i * 4] = i;
    rgba[i * 4 + 1] = 100;
    rgba[i * 4 + 2] = 200;
    rgba[i * 4 + 3] = 255;
  }
  return { width, height, rgba };
}

describe("영역 선택 마스크", () => {
  it("사각 선택은 경계 밖을 잘라낸다", () => {
    const mask = rectRegionMask(4, 4, { x: -1, y: 1, w: 3, h: 2 });
    expect(mask.selectedPixels).toBe(4);
    expect(mask.coverage).toBeCloseTo(0.25);
  });

  it("올가미 선택은 다각형 안만 고른다", () => {
    const mask = lassoRegionMask(4, 4, [
      { x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 },
    ]);
    expect(mask.selectedPixels).toBe(4);
    expect(lassoRegionMask(4, 4, [{ x: 0, y: 0 }, { x: 1, y: 1 }]).selectedPixels).toBe(0);
  });

  it("브러시 선택은 중심이 가장 진하고 경계가 옅다", () => {
    const mask = brushRegionMask(9, 9, [[{ x: 4.5, y: 4.5 }]], 3);
    expect(mask.alpha[4 * 9 + 4]).toBe(255);
    expect(mask.alpha[4 * 9 + 7]).toBeGreaterThan(0);
    expect(mask.alpha[4 * 9 + 7]).toBeLessThan(255);
    expect(mask.alpha[0]).toBe(0);
  });

  it("반전 마스크는 선택 밖을 고른다", () => {
    const mask = rectRegionMask(2, 2, { x: 0, y: 0, w: 1, h: 2 });
    expect(invertRegionMask(mask).selectedPixels).toBe(2);
  });
});

describe("영역 분리", () => {
  const mask = rectRegionMask(2, 2, { x: 0, y: 0, w: 1, h: 2 });

  it("복사는 원본을 유지한다", () => {
    const source = pixels(2, 2);
    const result = separateRegion(source, mask, "copy");
    expect(result.remaining).toBe(source);
    expect(result.layer.rgba[3]).toBe(255);
    expect(result.layer.rgba[7]).toBe(0);
  });

  it("개체 분리는 원본에 배경을 남긴다", () => {
    const result = separateRegion(pixels(2, 2), mask, "object");
    expect(result.layer.rgba[3]).toBe(255);
    expect(result.remaining.rgba[3]).toBe(0);
    expect(result.remaining.rgba[7]).toBe(255);
    expect(result.summaryKo).toContain("배경");
  });

  it("배경만 남기기는 선택 밖을 복사한다", () => {
    const source = pixels(2, 2);
    const result = separateRegion(source, mask, "background-only");
    expect(result.remaining).toBe(source);
    expect(result.layer.rgba[3]).toBe(0);
    expect(result.layer.rgba[7]).toBe(255);
  });

  it("빈 선택과 크기 불일치는 거부한다", () => {
    expect(() => separateRegion(pixels(2, 2), rectRegionMask(2, 2, { x: 5, y: 5, w: 1, h: 1 }), "cut"))
      .toThrow("선택된 영역이 없어요");
    expect(() => separateRegion(pixels(3, 3), mask, "copy")).toThrow("크기가 맞지 않아요");
  });
});

describe("낙서 화풍 계획", () => {
  it("단가가 없으면 견적을 지어내지 않는다", () => {
    const plan = buildDoodleStylePlan({ mask: rectRegionMask(4, 4, { x: 0, y: 0, w: 2, h: 4 }) });
    expect(plan.estimatedCredits).toBeNull();
    expect(plan.requiresApproval).toBe(true);
    expect(plan.execution).toBe("server-pending");
    expect(plan.summaryKo).toContain("승인 전에는 실행하지 않아요");
  });

  it("단가가 있으면 영역 비율로 견적을 낸다", () => {
    const plan = buildDoodleStylePlan({
      mask: rectRegionMask(4, 4, { x: 0, y: 0, w: 2, h: 4 }),
      unitCredit: 10,
      strength: 2,
    });
    expect(plan.estimatedCredits).toBe(5);
    expect(plan.strength).toBe(1);
  });
});

describe("리퀴파이 밀기", () => {
  it("스트로크 방향으로 픽셀을 밀고 원본은 유지한다", () => {
    const source = pixels(16, 16);
    const result = liquifyPushRegion(source, [{ x: 4, y: 8 }, { x: 10, y: 8 }], 6, 0.8);
    expect(result.rgba).not.toEqual(source.rgba);
    expect(source.rgba[0]).toBe(0);
  });

  it("방향을 정할 수 없으면 그대로 돌려준다", () => {
    const source = pixels(4, 4);
    expect(liquifyPushRegion(source, [{ x: 1, y: 1 }], 3, 0.5)).toBe(source);
  });
});
