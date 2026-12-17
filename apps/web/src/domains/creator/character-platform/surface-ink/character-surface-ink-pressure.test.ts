import { describe, expect, it } from "vitest";

import { filterStudioStrokeOneEuroV1 } from "../../brush/studio-stroke-one-euro";

import {
  CHARACTER_INK_DEFAULT_PRESSURE_MODE,
  CHARACTER_INK_SPEED_FILTER_DEFAULTS,
  CHARACTER_INK_VIRTUAL_PRESSURE_DEFAULTS,
  applyCharacterInkEndTaper,
  characterInkEndTaperFactors,
  characterInkHasRealPressure,
  characterInkPressureFromSpeed,
  characterInkUsesVirtualPressure,
  stepCharacterInkVirtualPressure,
  type CharacterInkPointerSample,
  type CharacterInkVirtualPressureState,
} from "./character-surface-ink-pressure";

/** 같은 속도(px/ms)로 오른쪽으로 긋는 표본. */
function drag(speed: number, count: number, intervalMs = 8, start: CharacterInkPointerSample = { x: 0, y: 0, timeStamp: 1_000 }): readonly CharacterInkPointerSample[] {
  return Array.from({ length: count }, (_, index) => ({ x: start.x + speed * intervalMs * index, y: start.y, timeStamp: start.timeStamp + intervalMs * index }));
}

function run(samples: readonly CharacterInkPointerSample[], initial: CharacterInkVirtualPressureState | null = null): { readonly pressures: readonly number[]; readonly state: CharacterInkVirtualPressureState | null } {
  let state = initial;
  const pressures: number[] = [];
  for (const sample of samples) {
    const step = stepCharacterInkVirtualPressure(state, sample);
    state = step.state;
    pressures.push(step.pressure);
  }
  return { pressures, state };
}

describe("화면 속도 → 필압", () => {
  it("느릴수록 굵고 빠를수록 가늘며, 0.22 ~ 0.9 안에 있다", () => {
    const { minimum, maximum, speedScale } = CHARACTER_INK_VIRTUAL_PRESSURE_DEFAULTS;
    expect([minimum, maximum, speedScale]).toEqual([0.22, 0.9, 0.7]);
    expect(characterInkPressureFromSpeed(0)).toBeCloseTo(0.9, 12);
    expect(characterInkPressureFromSpeed(0.7)).toBeCloseTo(0.22 + 0.68 / Math.E, 12);
    expect(characterInkPressureFromSpeed(100)).toBeCloseTo(0.22, 6);
    expect(characterInkPressureFromSpeed(-3)).toBeCloseTo(0.9, 12);
    expect(characterInkPressureFromSpeed(Number.NaN)).toBeCloseTo(0.9, 12);
    const speeds = [0, 0.1, 0.3, 0.7, 1.5, 3, 8];
    const pressures = speeds.map((speed) => characterInkPressureFromSpeed(speed));
    for (let index = 1; index < pressures.length; index += 1) expect(pressures[index]).toBeLessThan(pressures[index - 1] ?? 0);
  });
});

describe("가상 필압 한 걸음", () => {
  it("첫 점은 보통 빠르기의 필압에서 시작하고, 천천히 그으면 굵어지고 빠르게 그으면 가늘어진다", () => {
    const first = stepCharacterInkVirtualPressure(null, { x: 10, y: 20, timeStamp: 500 });
    expect(first.pressure).toBeCloseTo(characterInkPressureFromSpeed(0.7), 12);
    expect(first.state).not.toBeNull();

    const slow = run(drag(0.05, 40)).pressures;
    const fast = run(drag(3, 40)).pressures;
    expect(slow.at(-1) ?? 0).toBeGreaterThan(0.8);
    expect(fast.at(-1) ?? 1).toBeLessThan(0.3);
    for (const pressure of [...slow, ...fast]) {
      expect(pressure).toBeGreaterThanOrEqual(0.22);
      expect(pressure).toBeLessThanOrEqual(0.9);
    }
  });

  it("속도는 기존 1€ 필터(brush/studio-stroke-one-euro)로 거른다 — 한 번 튄 속도에 필압이 바로 따라가지 않는다", () => {
    const steady = run(drag(0.1, 30));
    const state = steady.state;
    expect(state).not.toBeNull();
    if (!state) return;
    const spike: CharacterInkPointerSample = { x: state.last.x + 24, y: state.last.y, timeStamp: state.last.timeStamp + 8 };
    const step = stepCharacterInkVirtualPressure(state, spike);
    const expected = filterStudioStrokeOneEuroV1(state.filter, { x: 3, y: 0, timeStamp: spike.timeStamp }, CHARACTER_INK_SPEED_FILTER_DEFAULTS);
    expect(step.state?.filter).toEqual(expected.state);
    expect(step.pressure).toBeCloseTo(characterInkPressureFromSpeed(expected.point[0]), 12);
    expect(step.pressure).toBeLessThan(steady.pressures.at(-1) ?? 0);
    expect(step.pressure).toBeGreaterThan(characterInkPressureFromSpeed(3));
    expect(CHARACTER_INK_SPEED_FILTER_DEFAULTS).toEqual({ minCutoffHz: 1.2, beta: 0.3, derivativeCutoffHz: 1 });
  });

  it("같거나 거꾸로 간 시각 · 숫자가 아닌 표본은 건너뛴다", () => {
    const { state, pressures } = run(drag(0.5, 5));
    expect(state).not.toBeNull();
    if (!state) return;
    const repeated = stepCharacterInkVirtualPressure(state, { x: state.last.x + 9, y: 0, timeStamp: state.last.timeStamp });
    expect(repeated.state).toBe(state);
    expect(repeated.pressure).toBe(pressures.at(-1));
    const backwards = stepCharacterInkVirtualPressure(state, { x: state.last.x + 9, y: 0, timeStamp: state.last.timeStamp - 4 });
    expect(backwards.state).toBe(state);
    const broken = stepCharacterInkVirtualPressure(state, { x: Number.NaN, y: 0, timeStamp: state.last.timeStamp + 8 });
    expect(broken.state).toBe(state);
    const unstarted = stepCharacterInkVirtualPressure(null, { x: 0, y: Number.POSITIVE_INFINITY, timeStamp: 0 });
    expect(unstarted.state).toBeNull();
    expect(unstarted.pressure).toBeCloseTo(characterInkPressureFromSpeed(0.7), 12);
  });
});

describe("양끝 자동 가늘기", () => {
  const line = (length: number, step = 2) => Array.from({ length: Math.floor(length / step) + 1 }, (_, index) => ({ x: index * step, y: 0 }));

  it("화면 거리 28 px 에 걸쳐 바닥 0.25 에서 1 까지 부드럽게 오르고, 가운데는 그대로다", () => {
    const factors = characterInkEndTaperFactors(line(100));
    expect(factors).toHaveLength(51);
    expect(factors[0]).toBeCloseTo(0.25, 12);
    expect(factors.at(-1)).toBeCloseTo(0.25, 12);
    expect(factors[14]).toBeCloseTo(1, 12);
    expect(factors[25]).toBeCloseTo(1, 12);
    expect(factors[7]).toBeCloseTo(0.25 + 0.75 * 0.5, 12);
    for (let index = 1; index <= 14; index += 1) expect(factors[index]).toBeGreaterThan(factors[index - 1] ?? 1);
    expect(factors.slice(0, 26)).toEqual([...factors.slice(25)].reverse());
  });

  it("짧은 획은 양쪽 경사가 겹쳐 작은 쪽을 쓰고, 빈 획 · 한 점도 다룬다", () => {
    const short = characterInkEndTaperFactors(line(20));
    expect(Math.max(...short)).toBeLessThan(1);
    expect(short[5]).toBeCloseTo(Math.max(...short), 12);
    expect(characterInkEndTaperFactors([])).toEqual([]);
    expect(characterInkEndTaperFactors([{ x: 3, y: 4 }])).toEqual([0.25]);
    const custom = characterInkEndTaperFactors(line(100), { rampPixels: 10, floor: 0.5 });
    expect(custom[0]).toBeCloseTo(0.5, 12);
    expect(custom[5]).toBeCloseTo(1, 12);
  });

  it("표면점의 필압에만 곱하고 다른 값은 그대로 둔다", () => {
    const anchors = line(100).map((_, index) => ({ triangleIndex: index, pressure: 0.8 }));
    const tapered = applyCharacterInkEndTaper(anchors, line(100));
    expect(tapered).toHaveLength(anchors.length);
    expect(tapered[0]).toEqual({ triangleIndex: 0, pressure: 0.2 });
    expect(tapered[25]?.pressure).toBeCloseTo(0.8, 12);
    expect(tapered.every((anchor, index) => anchor.triangleIndex === index)).toBe(true);
    expect(tapered[25]).toBe(anchors[25]);
    const fewerPoints = applyCharacterInkEndTaper(anchors.slice(0, 3), [{ x: 0, y: 0 }]);
    expect(fewerPoints.map((anchor) => anchor.pressure)).toEqual([0.2, 0.8, 0.8]);
  });
});

describe("실제 필압 펜 우회", () => {
  it("필압을 주는 펜만 실제 값을 쓰고, 설정을 끄면 흉내 내지 않는다", () => {
    expect(characterInkHasRealPressure({ pointerType: "pen", pressure: 0.6 })).toBe(true);
    expect(characterInkHasRealPressure({ pointerType: "pen", pressure: 0 })).toBe(false);
    expect(characterInkHasRealPressure({ pointerType: "pen", pressure: Number.NaN })).toBe(false);
    expect(characterInkHasRealPressure({ pointerType: "mouse", pressure: 0.5 })).toBe(false);
    expect(characterInkHasRealPressure({ pointerType: "touch", pressure: 0.5 })).toBe(false);
    expect(CHARACTER_INK_DEFAULT_PRESSURE_MODE).toBe("auto");
    expect(characterInkUsesVirtualPressure("auto", { pointerType: "mouse", pressure: 0.5 })).toBe(true);
    expect(characterInkUsesVirtualPressure("auto", { pointerType: "touch", pressure: 0 })).toBe(true);
    expect(characterInkUsesVirtualPressure("auto", { pointerType: "pen", pressure: 0.4 })).toBe(false);
    expect(characterInkUsesVirtualPressure("auto", { pointerType: "pen", pressure: 0 })).toBe(true);
    expect(characterInkUsesVirtualPressure("off", { pointerType: "mouse", pressure: 0.5 })).toBe(false);
  });
});
