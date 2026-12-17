import { describe, expect, it } from "vitest";

import {
  CRAMPED_COLUMNS_TARGET_HEIGHT,
  MINIMUM_SETTINGS_HEIGHT,
  planStudioBrushStudioBodyLayout,
  ROOMY_COLUMNS_HEIGHT,
  type StudioBrushStudioBodyLayout,
  type StudioBrushStudioBodyMeasurements,
} from "./studio-brush-studio-body-layout";

type PlanRow = readonly [
  previewTop: number | null,
  tabRowTop: number | null,
  pinnedHeight: number,
  settingsMinHeight: number,
  columnsMinHeight: number | null,
];

function row(layout: StudioBrushStudioBodyLayout): PlanRow {
  return [layout.previewTop, layout.tabRowTop, layout.pinnedHeight, layout.settingsMinHeight, layout.columnsMinHeight];
}

function plan(bodyHeight: number, leadHeight: number, previewHeight: number, tabRowHeight: number): PlanRow {
  return row(planStudioBrushStudioBodyLayout({ bodyHeight, leadHeight, previewHeight, tabRowHeight }));
}

const NOTHING_PINNED: PlanRow = [null, null, 0, 0, null];

describe("planStudioBrushStudioBodyLayout", () => {
  it("실측한 화면 크기마다 정해 둔 배치를 낸다", () => {
    // 브라우저에서 잰 값이다. 세 칸 배치(폭 640px 이상)에서는 미리보기·탭 줄 높이가 세 칸 높이와 같고,
    // 붙이는 값은 계산만 되고 CSS가 쓰지 않는다.
    expect(plan(754, 316, 261, 61)).toEqual([0, 261, 322, 432, 0]); // 375×812
    expect(plan(609, 316, 261, 61)).toEqual([0, 261, 322, 287, 0]); // 375×667
    expect(plan(582, 316, 261, 61)).toEqual([0, 261, 322, 260, 0]); // 360×640
    expect(plan(510, 335, 280, 61)).toEqual([null, 0, 61, 449, 352]); // 320×568
    expect(plan(300, 330, 300, 300)).toEqual([null, null, 0, 300, 300]); // 844×390
    expect(plan(646, 330, 316, 316)).toEqual([null, 0, 316, 330, 0]); // 768×1024
    expect(plan(646, 227, 419, 419)).toEqual([null, 0, 419, 227, 0]); // 1440×900
  });

  it("설정이 최소 높이 이상 남을 때만 미리보기와 탭 줄을 함께 붙인다", () => {
    expect(MINIMUM_SETTINGS_HEIGHT).toBe(200);
    // 600 - 300 - 100 = 200: 함께 붙인다.
    expect(plan(600, 300, 300, 100)).toEqual([0, 300, 400, 200, 0]);
    // 599 - 300 - 100 = 199: 미리보기는 놓아 주고 탭 줄만 붙인다.
    expect(plan(599, 300, 300, 100)).toEqual([null, 0, 100, 499, 0]);
  });

  it("탭 줄만 붙여도 설정이 최소 높이보다 적으면 아무것도 붙이지 않는다", () => {
    // 300 - 100 = 200: 탭 줄만 붙인다.
    expect(plan(300, 20, 250, 100)).toEqual([null, 0, 100, 200, 0]);
    // 299 - 100 = 199: 아무것도 붙이지 않고 설정이 본문 높이 전체를 받는다.
    expect(plan(299, 20, 250, 100)).toEqual([null, null, 0, 299, 0]);
  });

  it("세 칸 묶음에 넉넉한 높이가 남으면 최소 높이를 두지 않고, 모자라면 본문 높이까지 키운다", () => {
    expect(ROOMY_COLUMNS_HEIGHT).toBe(240);
    // 640 - 400 = 240: 넉넉하다.
    expect(plan(640, 400, 100, 50)[4]).toBe(0);
    // 640 - 401 = 239: 모자라서 목표 높이(상한)까지 키운다.
    expect(plan(640, 401, 100, 50)[4]).toBe(CRAMPED_COLUMNS_TARGET_HEIGHT);
    // 300 - 61 = 239: 본문이 상한보다 낮으면 본문 높이만큼이다.
    expect(plan(300, 61, 100, 50)[4]).toBe(300);
  });

  it("세 칸 묶음의 목표 높이는 상한을 넘지 않는다", () => {
    expect(CRAMPED_COLUMNS_TARGET_HEIGHT).toBe(352);
    expect(plan(351, 300, 100, 50)[4]).toBe(351);
    expect(plan(352, 300, 100, 50)[4]).toBe(352);
    expect(plan(353, 300, 100, 50)[4]).toBe(352);
  });

  it("소수점 높이를 그대로 더한다", () => {
    expect(plan(754, 316.4, 260.75, 61.5)).toEqual([0, 260.75, 322.25, 431.75, 0]);
  });

  it("재지 못한 값이 하나라도 있으면 아무것도 붙이지 않고 NaN을 내지 않는다", () => {
    const valid = { bodyHeight: 754, leadHeight: 316, previewHeight: 261, tabRowHeight: 61 } as const;
    expect(row(planStudioBrushStudioBodyLayout(valid))).toEqual([0, 261, 322, 432, 0]);
    const keys = ["bodyHeight", "leadHeight", "previewHeight", "tabRowHeight"] as const;
    const invalidValues = [0, -1, -320, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, undefined];
    for (const key of keys) {
      for (const value of invalidValues) {
        const measurements: StudioBrushStudioBodyMeasurements = { ...valid, [key]: value };
        const layout = planStudioBrushStudioBodyLayout(measurements);
        expect(row(layout), `${key} = ${String(value)}`).toEqual(NOTHING_PINNED);
        expect(Object.values(layout).some((output) => Number.isNaN(output))).toBe(false);
      }
    }
    expect(row(planStudioBrushStudioBodyLayout({}))).toEqual(NOTHING_PINNED);
    expect(row(planStudioBrushStudioBodyLayout({ bodyHeight: 0, leadHeight: 0, previewHeight: 0, tabRowHeight: 0 }))).toEqual(NOTHING_PINNED);
  });
});
