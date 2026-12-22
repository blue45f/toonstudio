/**
 * 펜 떼기 꼬리(움직이며 펜을 떼면 선이 그 방향으로 조금 더 이어지며 사라지는 효과)의 계산만 본다.
 *
 * 공개 문서는 "펜을 뗀 뒤에도 선이 펜을 따라가며 가늘어진다"는 동작만 설명하고 공식·상수는 밝히지 않는다. 아래 기대값은 모두
 * ToonStudio 가 정한 규칙(뗄 때 속도의 100 ms 거리, 0.2 px/ms 아래는 없음, 24~72 ms 멈춤이면 줄어듦)을 손으로 계산한 값이다.
 */
import { describe, expect, it } from "vitest";

import { planStudioCausalDynamicBrushDepositsV3 } from "../workspace/causal-dynamic-brush-deposit";
import {
  normalizeStudioBrushDynamicsSettings,
  serializeStudioBrushDynamicsSettingsCanonical,
  studioBrushDynamicsPresetSettings,
  STUDIO_BRUSH_DYNAMICS_PRESETS,
} from "./studio-brush-dynamics";
import {
  STUDIO_BRUSH_LIFT_TAIL_TUNING,
  planStudioLiftTailSamples,
  studioBrushLiftTailField,
  type StudioLiftTailOptions,
  type StudioLiftTailSource,
} from "./studio-brush-lift-tail";

/** 가로로 8 ms 마다 10 px 씩 가는 여덟 점. 마지막 세 속도의 중앙값은 1.2 px/ms 다. */
const FLICK: StudioLiftTailSource = Object.freeze({
  points: Object.freeze([100, 50, 110, 50, 120, 50, 130, 50, 140, 50, 150, 50, 160, 50, 170, 50]),
  pressures: Object.freeze([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]),
  speeds: Object.freeze([0, 1.2, 1.2, 1.2, 1.2, 1.1, 1.2, 1.3]),
  sampleTimeOffsets: Object.freeze([0, 8, 16, 24, 32, 40, 48, 56]),
});
const LIFT: StudioLiftTailOptions = Object.freeze({ amount: 0.5, coordinateScale: 1, releaseTimeOffset: 64 });

function tailOf(source: Partial<StudioLiftTailSource> = {}, options: Partial<StudioLiftTailOptions> = {}) {
  const plan = planStudioLiftTailSamples({ ...FLICK, ...source }, { ...LIFT, ...options });
  if (plan.kind !== "tail") throw new Error(`꼬리가 있어야 하는데 없다: ${plan.reason}`);
  return plan;
}
function reasonOf(source: Partial<StudioLiftTailSource> = {}, options: Partial<StudioLiftTailOptions> = {}) {
  const plan = planStudioLiftTailSamples({ ...FLICK, ...source }, { ...LIFT, ...options });
  return plan.kind === "skip" ? plan.reason : `꼬리 ${plan.pressures.length}점`;
}
const xs = (points: readonly number[]) => points.filter((_, index) => index % 2 === 0);
const ys = (points: readonly number[]) => points.filter((_, index) => index % 2 === 1);
function expectClose(actual: readonly number[], expected: readonly number[]) {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((value, index) => expect(actual[index]).toBeCloseTo(value, 9));
}

describe("펜 떼기 꼬리 · 저장 값", () => {
  it("0~1 만 저장하고, 끔·음수·숫자가 아닌 값은 키 자체를 만들지 않는다", () => {
    expect(studioBrushLiftTailField(0.25)).toEqual({ liftTail: 0.25 });
    expect(studioBrushLiftTailField(1.5)).toEqual({ liftTail: 1 });
    for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "0.5", null, undefined]) {
      expect(studioBrushLiftTailField(value)).toEqual({});
    }
  });
});

describe("펜 떼기 꼬리 · 브러시 설정", () => {
  const canonical = serializeStudioBrushDynamicsSettingsCanonical;
  const preset = studioBrushDynamicsPresetSettings("ink-particle");

  it("쓰지 않으면 내장 브러시와 예전 문서의 정본 JSON 이 한 글자도 바뀌지 않는다", () => {
    for (const { id } of STUDIO_BRUSH_DYNAMICS_PRESETS) {
      expect(canonical(studioBrushDynamicsPresetSettings(id))).not.toContain("liftTail");
    }
    for (const liftTail of [undefined, 0, -1, Number.NaN]) {
      expect(canonical(normalizeStudioBrushDynamicsSettings({ ...preset, liftTail }))).toBe(canonical(preset));
    }
  });

  it("쓰면 0~1 로 저장되고 저장했다가 다시 읽어도 같다", () => {
    const settings = normalizeStudioBrushDynamicsSettings({ ...preset, liftTail: 1.5 });
    expect(settings.liftTail).toBe(1);
    expect(normalizeStudioBrushDynamicsSettings(JSON.parse(canonical(settings)))).toEqual(settings);
  });

  it("도장 브러시는 뗀 자리까지의 도장을 그대로 두고, 꼬리에는 끝으로 갈수록 작은 도장을 찍는다", () => {
    const settings = normalizeStudioBrushDynamicsSettings({
      ...preset, width: { base: 12, mappings: [{ source: "pressure", mode: "multiply", from: 0, to: 1 }] }, scatterRatio: 0,
    });
    const tail = tailOf({}, { amount: 1 });
    const drawn = (points: readonly number[], pressures: readonly number[]) => {
      const plan = planStudioCausalDynamicBrushDepositsV3({ points: [...points], pressures: [...pressures], settings });
      if (!plan.ok) throw new Error(plan.reason);
      return plan.dabs;
    };
    const before = drawn(FLICK.points, FLICK.pressures!);
    const after = drawn([...FLICK.points, ...tail.points], [...FLICK.pressures!, ...tail.pressures]);
    expect(after.slice(0, before.length)).toEqual(before);
    const extra = after.slice(before.length);
    expect(extra.length).toBeGreaterThan(3);
    expect(extra.at(-1)!.size).toBeLessThan(extra[0]!.size * 0.5);
    expect(extra.at(-1)!.x).toBeGreaterThan(FLICK.points.at(-2)! + 60);
  });
});

describe("펜 떼기 꼬리 · 길이와 모양", () => {
  it("움직이며 떼면 마지막 방향으로 곧게 이어지고 필압이 정확히 0 으로 끝난다", () => {
    // 0.5 × 100 ms × (1.2 − 0.2) px/ms = 50 px, 8 px 간격이면 여섯 점.
    const tail = tailOf();
    expectClose(xs(tail.points), [1, 2, 3, 4, 5, 6].map((step) => 170 + (50 * step) / 6));
    expectClose(ys(tail.points), [50, 50, 50, 50, 50, 50]);
    expectClose(tail.pressures, [5, 4, 3, 2, 1, 0].map((left) => (0.5 * left) / 6));
    expect(tail.pressures.at(-1)).toBe(0);
  });

  it("비스듬한 획도 마지막 방향을 그대로 잇는다", () => {
    const points = Array.from({ length: 8 }, (_, index) => [100 + 6 * index, 50 + 8 * index]).flat();
    const tail = tailOf({ points });
    expect(tail.points.at(-2)).toBeCloseTo(142 + 50 * 0.6, 9);
    expect(tail.points.at(-1)).toBeCloseTo(106 + 50 * 0.8, 9);
  });

  it("세기와 뗄 때 속도에 비례해 길어지고, 아주 빠른 속도는 상한에서 멈춘다", () => {
    const length = (source: Partial<StudioLiftTailSource>, amount: number) => tailOf(source, { amount }).points.at(-2)! - 170;
    expect(length({}, 1)).toBeCloseTo(100, 9);
    expect(length({ speeds: [0, 2.2, 2.2, 2.2, 2.2, 2.2, 2.2, 2.2] }, 0.5)).toBeCloseTo(100, 9);
    const fast = { speeds: [0, 40, 40, 40, 40, 40, 40, 40] };
    expect(length(fast, 1)).toBeCloseTo(240, 9);
    expect(tailOf(fast, { amount: 1 }).pressures).toHaveLength(STUDIO_BRUSH_LIFT_TAIL_TUNING.maxSamples);
    // 세기가 1 을 넘어도 1 과 같다.
    expect(length(fast, 7)).toBeCloseTo(240, 9);
  });

  it("길이는 화면 px 로 재므로 두 배로 확대하면 문서 길이는 반이고 점 수는 같다", () => {
    const zoomed = tailOf({}, { coordinateScale: 2 });
    expect(zoomed.points.at(-2)).toBeCloseTo(195, 9);
    expect(zoomed.pressures).toHaveLength(6);
    expect(tailOf({}, { coordinateScale: 1000 })).toEqual(tailOf({}, { coordinateScale: 64 }));
  });

  it("방향도 화면 12 px 구간에서 읽으므로 네 배로 확대하면 문서 끝 3 단위만 본다", () => {
    // 가로로 가다가 마지막 두 점만 45도로 꺾인다. 확대하지 않으면 꺾이기 전까지 함께 봐서 덜 기운다.
    const points = [90, 50, 100, 50, 110, 50, 120, 50, 130, 50, 140, 50, 142, 52, 144, 54];
    const slope = (coordinateScale: number) => {
      const tail = tailOf({ points }, { coordinateScale }).points;
      return (tail.at(-1)! - 54) / (tail.at(-2)! - 144);
    };
    expect(slope(4)).toBeCloseTo(1, 9);
    expect(slope(1)).toBeLessThan(0.5);
  });

  it("같은 입력이면 같은 결과를 내고 입력을 바꾸지 않는다", () => {
    const before = JSON.stringify(FLICK);
    expect(tailOf()).toEqual(tailOf());
    expect(JSON.stringify(FLICK)).toBe(before);
  });
});

describe("펜 떼기 꼬리 · 멈춤과 속도", () => {
  it("24 ms 까지는 그대로, 그 뒤로 줄다가 72 ms 부터는 없다", () => {
    expect(tailOf({}, { releaseTimeOffset: 80 }).points.at(-2)).toBeCloseTo(220, 9);
    // 48 ms 멈춤 → 반 길이 25 px, 세 점.
    const half = tailOf({}, { releaseTimeOffset: 104 });
    expect(half.points.at(-2)).toBeCloseTo(195, 9);
    expect(half.pressures).toHaveLength(3);
    expect(reasonOf({}, { releaseTimeOffset: 128 })).toBe("rested");
    expect(reasonOf({}, { releaseTimeOffset: 5000 })).toBe("rested");
  });

  it("펜을 뗀 시각에 찍힌 손떨림 보정 끝점은 움직임으로 치지 않는다", () => {
    // 보정이 켜진 획은 뗀 시각에 속도 0 인 따라잡기 점이 한두 개 붙는다.
    const caughtUp = tailOf({
      points: [...FLICK.points, 175, 50, 180, 50],
      pressures: [...FLICK.pressures, 0.5, 0.5],
      speeds: [...FLICK.speeds, 0, 0],
      sampleTimeOffsets: [...FLICK.sampleTimeOffsets, 64, 64],
    });
    expect(caughtUp.points.at(-2)).toBeCloseTo(230, 9);
    expect(reasonOf({ sampleTimeOffsets: [64, 64, 64, 64, 64, 64, 64, 64] })).toBe("rested");
  });

  it("제자리에서 필압만 바뀐 점은 움직임이 아니다", () => {
    // 마지막 움직임은 56 ms, 그 뒤 40 ms 동안 제자리 점만 왔다 → 96 ms 에 떼면 40 ms 멈춘 셈.
    const still = (releaseTimeOffset: number) => ({
      source: {
        points: [...FLICK.points, 170, 50, 170, 50],
        pressures: [...FLICK.pressures, 0.5, 0.5],
        speeds: [...FLICK.speeds, 0, 0],
        sampleTimeOffsets: [...FLICK.sampleTimeOffsets, 76, 90],
      },
      options: { releaseTimeOffset },
    });
    const partial = still(96);
    expect(tailOf(partial.source, partial.options).points.at(-2)).toBeCloseTo(170 + 50 * (1 - 16 / 48), 9);
    const rested = still(130);
    expect(reasonOf(rested.source, rested.options)).toBe("rested");
  });

  it("한참 멈췄다가 떼는 순간 살짝 흔들린 것은 멈추기 전 속도로 치지 않는다", () => {
    expect(reasonOf({
      points: [...FLICK.points, 170.4, 50],
      pressures: [...FLICK.pressures, 0.5],
      speeds: [...FLICK.speeds, 0.02],
      sampleTimeOffsets: [...FLICK.sampleTimeOffsets, 600],
    }, { releaseTimeOffset: 608 })).toBe("slow");
  });

  it("느린 획에는 꼬리가 없고, 한 번 튄 속도는 중앙값이 걸러 낸다", () => {
    expect(reasonOf({ speeds: [0, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2] })).toBe("slow");
    expect(tailOf({ speeds: [0, 1.2, 1.2, 1.2, 1.2, 1.2, 40, 1.2] })).toEqual(tailOf());
  });

  it("움직인 점이 둘뿐이면 느린 쪽 속도를 쓴다", () => {
    const tail = tailOf({
      points: [100, 50, 110, 50, 120, 50], pressures: [0.5, 0.5, 0.5], speeds: [0, 1, 1.6], sampleTimeOffsets: [0, 8, 16],
    }, { releaseTimeOffset: 24 });
    expectClose(xs(tail.points), [128, 136, 144, 152, 160]);
    expectClose(tail.pressures, [0.4, 0.3, 0.2, 0.1, 0]);
  });
});

describe("펜 떼기 꼬리 · 붙이지 않는 경우", () => {
  it("끔이거나 세기가 숫자가 아니면 아무것도 하지 않는다", () => {
    for (const amount of [0, -0.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(reasonOf({}, { amount })).toBe("off");
  });

  it("점이 셋보다 적거나 4 px 보다 짧거나 이미 거의 안 보이게 끝난 획은 그대로 둔다", () => {
    expect(reasonOf({ points: [100, 50, 110, 50], pressures: [0.5, 0.5], speeds: [0, 1.2], sampleTimeOffsets: [0, 8] }))
      .toBe("too-few-samples");
    expect(reasonOf({}, { amount: 0.03 })).toBe("too-short");
    expect(reasonOf({ pressures: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.01] })).toBe("faint");
  });

  it("끝 12 px 안에서 방향을 정할 수 없으면 엉뚱한 쪽으로 긋지 않는다", () => {
    // 전체가 9 px 뿐인 점찍기.
    expect(reasonOf({
      points: [100, 50, 103, 50, 106, 50, 109, 50], pressures: [0.5, 0.5, 0.5, 0.5],
      speeds: [0, 1.2, 1.2, 1.2], sampleTimeOffsets: [0, 8, 16, 24],
    }, { releaseTimeOffset: 32 })).toBe("ambiguous-direction");
    // 끝에서 되돌아온 갈고리: 12 px 전 점은 (133, 50), 끝 (130, 53) 까지 곧은 거리는 4.2 px 뿐이다.
    expect(reasonOf({
      points: [100, 50, 110, 50, 120, 50, 130, 50, 136, 50, 136, 53, 130, 53],
      pressures: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
      speeds: [0, 1.2, 1.2, 1.2, 1.2, 1.2, 1.2],
      sampleTimeOffsets: [0, 8, 16, 24, 32, 40, 48],
    }, { releaseTimeOffset: 56 })).toBe("ambiguous-direction");
  });

  it("끝에 같은 자리 점이 겹쳐 있어도 방향은 그 앞 움직임에서 읽는다", () => {
    const tail = tailOf({
      points: [...FLICK.points.slice(0, 14), 160, 50],
      speeds: [0, 1.2, 1.2, 1.2, 1.2, 1.2, 1.2, 0],
    });
    expect(tail.points.at(-2)).toBeCloseTo(210, 9);
    expect(tail.points.at(-1)).toBeCloseTo(50, 9);
  });

  it("짝이 안 맞거나 숫자가 아닌 입력에는 꼬리를 만들지 않는다", () => {
    expect(reasonOf({ points: FLICK.points.slice(0, 15) })).toBe("invalid-input");
    expect(reasonOf({ pressures: FLICK.pressures.slice(1) })).toBe("invalid-input");
    expect(reasonOf({ speeds: FLICK.speeds.slice(1) })).toBe("invalid-input");
    expect(reasonOf({ sampleTimeOffsets: FLICK.sampleTimeOffsets.slice(1) })).toBe("invalid-input");
    expect(reasonOf({ speeds: [0, 1.2, 1.2, 1.2, 1.2, 1.2, Number.NaN, 1.2] })).toBe("invalid-input");
    expect(reasonOf({ sampleTimeOffsets: [0, 8, 16, 24, 32, 40, Number.NaN, 56] })).toBe("invalid-input");
    expect(reasonOf({ pressures: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, Number.NaN] })).toBe("invalid-input");
    expect(reasonOf({ points: [...FLICK.points.slice(0, 14), Number.NaN, 50] })).toBe("invalid-input");
    for (const coordinateScale of [0, -1, Number.NaN]) expect(reasonOf({}, { coordinateScale })).toBe("invalid-input");
    expect(reasonOf({}, { releaseTimeOffset: Number.NaN })).toBe("invalid-input");
  });
});
