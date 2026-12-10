import { describe, expect, it } from "vitest";

import { estimateTextWidth, layoutBarLabels, niceAxis, wrapLabel } from "./chart-layout";

describe("niceAxis — 0부터 선형 축", () => {
  it("가장 큰 값을 덮는 가장 작은 고른 끝을 고른다", () => {
    expect(niceAxis(40)).toEqual({ max: 40, step: 10, ticks: [0, 10, 20, 30, 40] });
    expect(niceAxis(37).max).toBe(40);
    expect(niceAxis(20_000).max).toBe(20_000);
    expect(niceAxis(7).max).toBe(8);
    expect(niceAxis(0.62).max).toBeCloseTo(0.8);
  });

  it("값이 없거나 0·음수·비유한이면 끝 1(막대 길이 0)", () => {
    for (const value of [0, -3, Number.NaN, Number.POSITIVE_INFINITY]) expect(niceAxis(value)).toEqual({ max: 1, step: 1, ticks: [0, 1] });
  });

  it("축 끝은 언제나 가장 큰 값 이상이고 두 배를 넘지 않는다", () => {
    for (const value of [1, 3, 12, 99, 101, 999, 1234, 50_000]) {
      const { max } = niceAxis(value);
      expect(max).toBeGreaterThanOrEqual(value);
      expect(max).toBeLessThanOrEqual(value * 2);
    }
  });
});

describe("layoutBarLabels — 칸 밖 이름표 줄 쌓기", () => {
  it("겹치지 않으면 모두 첫 줄 자기 자리", () => {
    expect(layoutBarLabels([{ start: 0, width: 40 }, { start: 100, width: 40 }], 300)).toEqual([{ x: 0, row: 0 }, { x: 100, row: 0 }]);
  });

  it("겹치면 뒤 이름표가 다음 줄로 내려간다", () => {
    const placed = layoutBarLabels([{ start: 0, width: 80 }, { start: 40, width: 80 }, { start: 200, width: 40 }], 300);
    expect(placed.map((p) => p.row)).toEqual([0, 1, 0]);
  });

  it("고른 항목이 먼저 첫 줄을 차지한다", () => {
    const placed = layoutBarLabels([{ start: 0, width: 80 }, { start: 40, width: 80 }], 300, 8, 1);
    expect(placed[1]).toEqual({ x: 40, row: 0 });
    expect(placed[0]?.row).toBe(1);
  });

  it("판 끝을 넘는 이름표는 안쪽으로 당긴다", () => {
    expect(layoutBarLabels([{ start: 280, width: 60 }], 300)[0]).toEqual({ x: 240, row: 0 });
  });
});

describe("wrapLabel — 이름표 줄바꿈", () => {
  it("어절 단위로 줄을 바꾸고 어절을 쪼개지 않는다", () => {
    expect(wrapLabel("기다리면 무료 연재", 60, 13)).toEqual(["기다리면", "무료 연재"]);
    expect(wrapLabel("웹소설", 10, 13)).toEqual(["웹소설"]);
  });

  it("넓으면 한 줄", () => {
    expect(wrapLabel("Free  Creator", 400, 13)).toEqual(["Free Creator"]);
  });

  it("한글은 라틴보다 넓게 어림한다", () => {
    expect(estimateTextWidth("가나", 10)).toBe(20);
    expect(estimateTextWidth("ab", 10)).toBeCloseTo(11.2);
    expect(estimateTextWidth("12", 10)).toBeCloseTo(12.4);
  });
});
