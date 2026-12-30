import { describe, expect, it } from "vitest";

import {
  addStudioPressureCurvePoint,
  isStudioPressureCurveMonotone,
  moveStudioPressureCurvePoint,
  normalizeStudioPressureCurvePoints,
  removeStudioPressureCurvePoint,
  studioPressureCurvePreset,
  studioPressureCurvePresetIds,
  studioPressureCurveToProfile,
  toggleStudioPressureCurveCorner,
  STUDIO_PRESSURE_CURVE_MAX_INTERIOR_POINTS,
} from "./studio-pressure-curve-editor";
import { studioStylusPressureProfileMap } from "./studio-stylus-pressure-profile";

describe("studio-pressure-curve-editor", () => {
  it("프리셋 5종이 모두 단조 곡선이다", () => {
    for (const id of studioPressureCurvePresetIds()) {
      const points = studioPressureCurvePreset(id);
      expect(isStudioPressureCurveMonotone(points)).toBe(true);
    }
    expect(studioPressureCurvePresetIds()).toContain("s-curve");
  });

  it("정규화는 정렬·단조·간격을 강제한다", () => {
    const points = normalizeStudioPressureCurvePoints([
      { input: 0.7, output: 0.9 },
      { input: 0.2, output: 0.1 },
      { input: 0.5, output: 0.4 },
      { input: 0.5, output: 0.99 },
    ]);
    expect(isStudioPressureCurveMonotone(points)).toBe(true);
    expect(points[0]).toEqual({ input: 0, output: 0 });
    expect(points.at(-1)).toEqual({ input: 1, output: 1 });
    for (let i = 1; i < points.length; i += 1) {
      expect(points[i]!.input - points[i - 1]!.input).toBeGreaterThanOrEqual(0.014);
    }
  });

  it("포인트 추가는 정렬 위치에 삽입된다", () => {
    const base = studioPressureCurvePreset("linear");
    const result = addStudioPressureCurvePoint(base, 0.5, 0.6);
    expect(result.applied).toBe(true);
    expect(result.points).toHaveLength(3);
    expect(result.points[1]).toMatchObject({ input: 0.5, output: 0.6 });
    expect(isStudioPressureCurveMonotone(result.points)).toBe(true);
  });

  it("엔드포인트 근처 추가와 개수 초과는 거부된다", () => {
    const base = studioPressureCurvePreset("linear");
    expect(addStudioPressureCurvePoint(base, 0.005, 0.5).applied).toBe(false);
    expect(addStudioPressureCurvePoint(base, 0.999, 0.5).applied).toBe(false);
    let points = base;
    for (let i = 0; i < STUDIO_PRESSURE_CURVE_MAX_INTERIOR_POINTS; i += 1) {
      const result = addStudioPressureCurvePoint(points, 0.1 + i * 0.12, 0.1 + i * 0.12);
      points = result.points;
    }
    expect(addStudioPressureCurvePoint(points, 0.95, 0.95).applied).toBe(false);
  });

  it.each([0.49, 0.5, 0.51])("기존 각진 점 근처에 새 점을 추가하지 않는다 · %s", input => {
    const added = addStudioPressureCurvePoint(studioPressureCurvePreset("linear"), 0.5, 0.4);
    const corner = toggleStudioPressureCurveCorner(added.points, 1);
    const rejected = addStudioPressureCurvePoint(corner.points, input, 0.8);
    expect(rejected.applied).toBe(false);
    expect(rejected.points).toEqual(corner.points);
    expect(rejected.points[1]).toEqual({ input: 0.5, output: 0.4, corner: true });
    expect(addStudioPressureCurvePoint(corner.points, 0.52, 0.6).applied).toBe(true);
  });

  it("이동은 이웃을 넘지 못하고 단조를 유지한다", () => {
    const base = addStudioPressureCurvePoint(
      studioPressureCurvePreset("linear"), 0.5, 0.5,
    ).points;
    const moved = moveStudioPressureCurvePoint(base, 1, 0.9, 0.1);
    expect(moved.applied).toBe(true);
    expect(moved.points[1]!.input).toBeLessThan(1 - 0.015);
    expect(isStudioPressureCurveMonotone(moved.points)).toBe(true);
    // 엔드포인트 이동 불가
    expect(moveStudioPressureCurvePoint(base, 0, 0.3, 0.3).applied).toBe(false);
    expect(moveStudioPressureCurvePoint(base, 2, 0.3, 0.3).applied).toBe(false);
  });

  it("삭제는 엔드포인트를 보호한다", () => {
    const base = addStudioPressureCurvePoint(
      studioPressureCurvePreset("linear"), 0.5, 0.5,
    ).points;
    const removed = removeStudioPressureCurvePoint(base, 1);
    expect(removed.applied).toBe(true);
    expect(removed.points).toHaveLength(2);
    expect(removeStudioPressureCurvePoint(base, 0).applied).toBe(false);
    expect(removeStudioPressureCurvePoint(base, 99).applied).toBe(false);
  });

  it("프로파일 변환 후 매핑이 곡선을 따른다", () => {
    const points = studioPressureCurvePreset("s-curve");
    const profile = studioPressureCurveToProfile(points);
    expect(studioStylusPressureProfileMap(0, profile)).toBe(0);
    expect(studioStylusPressureProfileMap(1, profile)).toBe(1);
    const mid = studioStylusPressureProfileMap(0.5, profile);
    expect(mid).toBeCloseTo(0.5, 1);
    // s-curve: 낮은 입력은 억제, 높은 입력은 증폭
    expect(studioStylusPressureProfileMap(0.25, profile)).toBeLessThan(0.25);
    expect(studioStylusPressureProfileMap(0.75, profile)).toBeGreaterThan(0.75);
  });

  it("deadZone/saturation 옵션이 전달된다", () => {
    const profile = studioPressureCurveToProfile(studioPressureCurvePreset("linear"), {
      deadZone: 0.05,
      saturation: 0.95,
    });
    expect(profile.deadZone).toBeCloseTo(0.05, 10);
    expect(profile.saturation).toBeCloseTo(0.95, 10);
  });

  it("각진 점은 이웃 구간을 직선으로 잇는다", () => {
    const added = addStudioPressureCurvePoint(studioPressureCurvePreset("linear"), 0.5, 0.2);
    const corner = toggleStudioPressureCurveCorner(added.points, 1);
    expect(corner.points[1]?.corner).toBe(true);
    const profile = studioPressureCurveToProfile(corner.points);
    expect(studioStylusPressureProfileMap(0.25, profile)).toBeCloseTo(0.1, 2);
    const smooth = toggleStudioPressureCurveCorner(corner.points, 1);
    expect(smooth.points[1]?.corner).toBeUndefined();
  });

  it("각진 점을 옮겨도 꺾임, 다른 점, 기존 보정 범위를 유지한다", () => {
    const before = toggleStudioPressureCurveCorner(studioPressureCurvePreset("inking"), 2).points;
    const moved = moveStudioPressureCurvePoint(before, 2, 0.3, 0.4);
    expect(moved.points).toEqual(before.map((point, index) => index === 2
      ? { input: 0.3, output: 0.4, corner: true }
      : point));
    expect(before[2]).toEqual({ input: 0.24, output: 0.34, corner: true });
    const profile = studioPressureCurveToProfile(moved.points, { deadZone: 0.1, saturation: 0.9 });
    expect(profile).toMatchObject({ deadZone: 0.1, saturation: 0.9 });
    expect(profile.points[2]?.corner).toBe(true);
    expect(studioStylusPressureProfileMap(0.1 + 0.8 * 0.19, profile)).toBeCloseTo(0.22, 5);
  });

  it.each([0, 1])("입력 %s까지 끌어도 각진 점이 끝점에 흡수되지 않는다", (input) => {
    const added = addStudioPressureCurvePoint(studioPressureCurvePreset("linear"), 0.5, 0.4);
    const corner = toggleStudioPressureCurveCorner(added.points, 1);
    const moved = moveStudioPressureCurvePoint(corner.points, 1, input, 0.3);
    expect(moved.points).toHaveLength(3);
    expect(moved.points[1]).toMatchObject({ output: 0.3, corner: true });
    expect(studioPressureCurveToProfile(moved.points).points).toEqual(moved.points);
  });

  it("이웃 점과 이미 최소 간격이면 점을 합치지 않고 세로로만 옮긴다", () => {
    const points = normalizeStudioPressureCurvePoints([
      { input: 0.1, output: 0.25 },
      { input: 0.115, output: 0.5, corner: true },
      { input: 0.13, output: 0.75 },
    ]);
    const moved = moveStudioPressureCurvePoint(points, 2, 1, 0.6);
    expect(moved.points).toHaveLength(5);
    expect(moved.points[2]).toEqual({ input: 0.115, output: 0.6, corner: true });
  });
});
