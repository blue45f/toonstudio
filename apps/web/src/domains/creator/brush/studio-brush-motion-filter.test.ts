/**
 * 모션 필터링(Procreate Stabilization › Motion Filtering·Expression) 시험: 반경 안 흔들림은 지우고, 넘는 움직임은 넘은 만큼 따라가고,
 * Expression 은 지운 몫을 되돌린다. 일반 계획과 인과 적층이 같은 좌표를 보고, 0 이면 예전 획 그대로다.
 */
import { describe, expect, it } from "vitest";

import { normalizeStudioBrushDynamicsSettings, planStudioDynamicBrush } from "./studio-brush-dynamics";
import {
  filterStudioBrushMotionPoints,
  filterStudioBrushSampleMotion,
  STUDIO_BRUSH_MOTION_FILTER_RADIUS_PX,
  studioBrushMotionFilterFields,
  studioBrushMotionFilterStep,
} from "./studio-brush-motion-filter";

describe("studioBrushMotionFilterFields", () => {
  it("양이 0 이면 두 키 모두 없고, Expression 도 0 이면 키가 없다", () => {
    expect(studioBrushMotionFilterFields({})).toEqual({});
    expect(studioBrushMotionFilterFields({ motionFilter: 0, motionFilterExpression: 0.5 })).toEqual({});
    expect(studioBrushMotionFilterFields({ motionFilter: 0.5 })).toEqual({ motionFilter: 0.5 });
    expect(studioBrushMotionFilterFields({ motionFilter: 2, motionFilterExpression: 0.25 }))
      .toEqual({ motionFilter: 1, motionFilterExpression: 0.25 });
  });

  it("정규화된 동역학 설정에 그대로 실린다", () => {
    const settings = normalizeStudioBrushDynamicsSettings({ motionFilter: 0.5, motionFilterExpression: 0.2 });
    expect(settings.motionFilter).toBe(0.5);
    expect(settings.motionFilterExpression).toBe(0.2);
    expect(normalizeStudioBrushDynamicsSettings({})).not.toHaveProperty("motionFilter");
  });
});

describe("studioBrushMotionFilterStep", () => {
  const radius = STUDIO_BRUSH_MOTION_FILTER_RADIUS_PX;

  it("반경 안 흔들림은 지우고, 넘는 움직임은 넘은 만큼만 따라간다", () => {
    expect(studioBrushMotionFilterStep(0, 0, radius * 0.5, 0, 1, 0)).toEqual([0, 0]);
    const [x, y] = studioBrushMotionFilterStep(0, 0, radius + 3, 0, 1, 0);
    expect(x).toBeCloseTo(3, 12);
    expect(y).toBe(0);
  });

  it("Expression 1 이면 입력 그대로, 0.5 면 지운 몫의 절반을 되돌린다", () => {
    expect(studioBrushMotionFilterStep(0, 0, 4, 0, 1, 1)).toEqual([4, 0]);
    expect(studioBrushMotionFilterStep(0, 0, 4, 0, 1, 0.5)[0]).toBeCloseTo(2, 12);
  });

  it("양 0 은 입력을 그대로 돌려준다", () => {
    expect(studioBrushMotionFilterStep(0, 0, 3, 4, 0, 0)).toEqual([3, 4]);
  });
});

describe("일반 계획과 인과 적층", () => {
  const wobble = [0, 0, 2, 1, 4, -1, 30, 0.5, 31, -0.5, 60, 0];

  it("점 배열 필터와 샘플 단위 필터가 같은 좌표를 낸다", () => {
    const series = filterStudioBrushMotionPoints(wobble, 0.75, 0.1);
    let previous = { x: wobble[0]!, y: wobble[1]! };
    for (let index = 2; index < wobble.length; index += 2) {
      const next = filterStudioBrushSampleMotion(previous, { x: wobble[index]!, y: wobble[index + 1]! }, 0.75, 0.1);
      expect(next.x).toBe(series[index]);
      expect(next.y).toBe(series[index + 1]);
      previous = next;
    }
  });

  it("양 0 이면 계획이 예전과 같고, 켜면 반경 안 흔들림이 사라진다", () => {
    const base = { points: wobble, pressures: wobble.filter((_, index) => index % 2 === 0).map(() => 0.6) };
    const off = planStudioDynamicBrush({ ...base, settings: { motionFilter: 0 } });
    const legacy = planStudioDynamicBrush(base);
    expect(off.dabs.map((dab) => [dab.x, dab.y])).toEqual(legacy.dabs.map((dab) => [dab.x, dab.y]));
    const filtered = filterStudioBrushMotionPoints(wobble, 1, 0);
    expect(filtered.slice(0, 6)).toEqual([0, 0, 0, 0, 0, 0]);
  });
});
