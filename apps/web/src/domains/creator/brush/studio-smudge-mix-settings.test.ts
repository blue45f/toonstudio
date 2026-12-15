/**
 * 문지르기 "색 섞기"·"가장자리 단단함" 설정 모듈 시험.
 *
 * - 정규화: 알 수 없는 방식·숫자가 아닌 단단함은 버리고, 단단함은 0..100 정수로 맞춘다.
 * - 저장소 객체: 스냅샷 동일성, 바뀔 때만 알림·저장.
 * - 기억: 주입한 가짜 저장소로 왕복·깨진 JSON·알 수 없는 방식·다른 버전·예외를 던지는 저장소를 본다.
 * - 획 옵션 변환: 기본값이면 빈 객체(= 설정이 생기기 전과 같은 요청)인지 본다.
 *
 * node 시험 환경에는 window 가 없어, 모듈이 공유하는 저장소는 기억 없이 메모리로만 움직인다.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createStudioSmudgeMixSettingsStore,
  DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS,
  getStudioSmudgeMixSettings,
  getStudioSmudgeStrokeMixOptions,
  isStudioSmudgeMixModel,
  normalizeStudioSmudgeMixSettings,
  setStudioSmudgeMixSettings,
  STUDIO_SMUDGE_HARDNESS_PERCENT_RANGE,
  STUDIO_SMUDGE_MIX_MODELS,
  STUDIO_SMUDGE_MIX_SETTINGS_STORAGE_KEY,
  STUDIO_SMUDGE_MIX_SETTINGS_VERSION,
  subscribeStudioSmudgeMixSettings,
} from "./studio-smudge-mix-settings";

import type { SmudgeMixModel } from "../workspace/smudge";
import type { PreferenceStorage, StorageResolver } from "@/shared/lib/browser-preferences";

const KEY = STUDIO_SMUDGE_MIX_SETTINGS_STORAGE_KEY;
const DEFAULTS = { mixModel: "rgb", hardnessPercent: 0 };

/** 메모리 저장소와, 그것을 돌려주는 해석기. 호출은 기록한다. */
function memoryStorage(initial?: string) {
  const items = new Map<string, string>(initial === undefined ? [] : [[KEY, initial]]);
  const storage = {
    getItem: vi.fn((key: string): string | null => items.get(key) ?? null),
    setItem: vi.fn((key: string, value: string): void => { items.set(key, value); }),
  } satisfies PreferenceStorage;
  const resolve = vi.fn<StorageResolver>(() => storage);
  return { storage, resolve, raw: (): string | undefined => items.get(KEY) };
}

function stored(value: unknown): string {
  return JSON.stringify(value);
}

afterEach(() => {
  setStudioSmudgeMixSettings(DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS);
});

describe("문지르기 색 섞기 설정 · 정규화", () => {
  it("기본값은 rgb · 단단함 0 % 이고, 방식 목록은 패널 순서 그대로다", () => {
    expect(DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS).toEqual(DEFAULTS);
    expect(Object.isFrozen(DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS)).toBe(true);
    expect(STUDIO_SMUDGE_MIX_MODELS).toEqual(["rgb", "pigment"]);
    expect(STUDIO_SMUDGE_HARDNESS_PERCENT_RANGE).toEqual({ min: 0, max: 100, step: 1 });
  });

  it("목록에 있는 방식만 방식으로 인정한다", () => {
    expect(isStudioSmudgeMixModel("rgb")).toBe(true);
    expect(isStudioSmudgeMixModel("pigment")).toBe(true);
    for (const value of ["", "RGB", "Pigment", "oil", "latent-pigment", 0, 1, null, undefined, {}, ["rgb"]]) {
      expect(isStudioSmudgeMixModel(value)).toBe(false);
    }
  });

  it("객체가 아니면 기본값이다", () => {
    for (const value of [undefined, null, 0, 40, "pigment", true, ["pigment", 40]]) {
      expect(normalizeStudioSmudgeMixSettings(value)).toEqual(DEFAULTS);
    }
  });

  it("알 수 없는 방식은 버리고 나머지 항목은 살린다", () => {
    expect(normalizeStudioSmudgeMixSettings({ mixModel: "oil", hardnessPercent: 35 }))
      .toEqual({ mixModel: "rgb", hardnessPercent: 35 });
    expect(normalizeStudioSmudgeMixSettings({ mixModel: 1, hardnessPercent: 35 }))
      .toEqual({ mixModel: "rgb", hardnessPercent: 35 });
    expect(normalizeStudioSmudgeMixSettings({ mixModel: "pigment" }))
      .toEqual({ mixModel: "pigment", hardnessPercent: 0 });
  });

  it.each([
    [40, 40],
    [40.4, 40],
    [40.5, 41],
    [99.6, 100],
    [100, 100],
    [100.4, 100],
    [150, 100],
    [1e9, 100],
    [0.4, 0],
    [-0.2, 0],
    [-5, 0],
    [-1e9, 0],
  ])("단단함 %s 은 0..100 정수 %s 가 된다", (input, expected) => {
    const { hardnessPercent } = normalizeStudioSmudgeMixSettings({ mixModel: "pigment", hardnessPercent: input });
    // toBe 는 Object.is 비교라 -0 이 새어 나오면 실패한다.
    expect(hardnessPercent).toBe(expected);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "40", null, undefined, [40], { value: 40 }, true])(
    "숫자가 아니거나 유한하지 않은 단단함 %s 은 버린다",
    (input) => {
      expect(normalizeStudioSmudgeMixSettings({ mixModel: "pigment", hardnessPercent: input }))
        .toEqual({ mixModel: "pigment", hardnessPercent: 0 });
    },
  );

  it("버린 항목은 넘겨받은 폴백 값을 쓴다", () => {
    const fallback = { mixModel: "pigment", hardnessPercent: 70 } as const;
    expect(normalizeStudioSmudgeMixSettings(null, fallback)).toEqual(fallback);
    expect(normalizeStudioSmudgeMixSettings({ mixModel: "oil", hardnessPercent: "x" }, fallback)).toEqual(fallback);
    expect(normalizeStudioSmudgeMixSettings({ mixModel: "rgb" }, fallback)).toEqual({ mixModel: "rgb", hardnessPercent: 70 });
    expect(normalizeStudioSmudgeMixSettings({ hardnessPercent: 12 }, fallback))
      .toEqual({ mixModel: "pigment", hardnessPercent: 12 });
  });
});

describe("문지르기 색 섞기 설정 · 저장소 객체", () => {
  it("값이 바뀌기 전까지 같은(얼린) 스냅샷을 돌려준다", () => {
    const store = createStudioSmudgeMixSettingsStore(() => undefined);
    const first = store.get();
    expect(first).toEqual(DEFAULTS);
    expect(store.get()).toBe(first);

    const next = store.set({ mixModel: "pigment" });
    expect(next).toEqual({ mixModel: "pigment", hardnessPercent: 0 });
    expect(next).not.toBe(first);
    expect(Object.isFrozen(next)).toBe(true);
    expect(store.get()).toBe(next);
    expect(store.get()).toBe(next);
  });

  it("일부만 바꾸면 나머지는 그대로다", () => {
    const store = createStudioSmudgeMixSettingsStore(() => undefined);
    store.set({ hardnessPercent: 40 });
    expect(store.get()).toEqual({ mixModel: "rgb", hardnessPercent: 40 });
    store.set({ mixModel: "pigment" });
    expect(store.get()).toEqual({ mixModel: "pigment", hardnessPercent: 40 });
    store.set({ hardnessPercent: 0 });
    expect(store.get()).toEqual({ mixModel: "pigment", hardnessPercent: 0 });
  });

  it("쓰는 값도 정규화한다 — 범위를 넘으면 자르고, 쓸 수 없는 값은 지금 값을 지킨다", () => {
    const store = createStudioSmudgeMixSettingsStore(() => undefined);
    expect(store.set({ hardnessPercent: 150 }).hardnessPercent).toBe(100);
    expect(store.set({ hardnessPercent: -3 }).hardnessPercent).toBe(0);
    expect(store.set({ hardnessPercent: 33.6 }).hardnessPercent).toBe(34);
    expect(store.set({ hardnessPercent: Number.NaN }).hardnessPercent).toBe(34);

    store.set({ mixModel: "pigment" });
    const unknownModel: string = "oil";
    expect(store.set({ mixModel: unknownModel as SmudgeMixModel })).toEqual({ mixModel: "pigment", hardnessPercent: 34 });
  });

  it("실제로 바뀔 때만 구독자에게 알리고, 구독을 끊으면 더 부르지 않는다", () => {
    const store = createStudioSmudgeMixSettingsStore(() => undefined);
    const listener = vi.fn();
    const other = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.subscribe(other);

    const before = store.get();
    expect(store.set({})).toBe(before);
    expect(store.set({ mixModel: "rgb", hardnessPercent: 0 })).toBe(before);
    expect(store.set({ hardnessPercent: 0.4 })).toBe(before); // 반올림하면 0 그대로다.
    expect(listener).not.toHaveBeenCalled();

    store.set({ mixModel: "pigment" });
    expect(listener).toHaveBeenCalledTimes(1);
    store.set({ hardnessPercent: 25 });
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    store.set({ hardnessPercent: 26 });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(other).toHaveBeenCalledTimes(3);
  });

  it("구독자는 알림을 받는 시점에 이미 새 값을 읽는다", () => {
    const store = createStudioSmudgeMixSettingsStore(() => undefined);
    const seen: unknown[] = [];
    store.subscribe(() => seen.push(store.get()));
    store.set({ mixModel: "pigment", hardnessPercent: 60 });
    expect(seen).toEqual([{ mixModel: "pigment", hardnessPercent: 60 }]);
  });
});

describe("문지르기 색 섞기 설정 · 브라우저에 기억", () => {
  it("버전이 붙은 키 하나를 쓴다", () => {
    expect(KEY).toBe("toonstudio:smudge-mix-settings:v1");
    expect(STUDIO_SMUDGE_MIX_SETTINGS_VERSION).toBe(1);
  });

  it("만들 때는 저장소에 닿지 않고, 처음 읽을 때 한 번만 읽는다", () => {
    const memory = memoryStorage(stored({ version: 1, mixModel: "pigment", hardnessPercent: 40 }));
    const store = createStudioSmudgeMixSettingsStore(memory.resolve);
    const listener = vi.fn();
    store.subscribe(listener);
    expect(memory.resolve).not.toHaveBeenCalled();
    expect(memory.storage.getItem).not.toHaveBeenCalled();

    expect(store.get()).toEqual({ mixModel: "pigment", hardnessPercent: 40 });
    expect(Object.isFrozen(store.get())).toBe(true);
    store.get();
    expect(memory.storage.getItem).toHaveBeenCalledTimes(1);
    expect(memory.storage.getItem).toHaveBeenCalledWith(KEY);
    // 읽기만으로는 쓰지도 알리지도 않는다.
    expect(memory.storage.setItem).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
  });

  it("쓴 값을 새 저장소 객체(= 다시 연 탭)가 그대로 읽는다", () => {
    const memory = memoryStorage();
    const first = createStudioSmudgeMixSettingsStore(memory.resolve);
    first.set({ mixModel: "pigment" });
    first.set({ hardnessPercent: 40 });
    expect(memory.raw()).toBe('{"version":1,"mixModel":"pigment","hardnessPercent":40}');
    expect(memory.storage.setItem).toHaveBeenCalledTimes(2);
    expect(memory.storage.setItem.mock.calls.every(([key]) => key === KEY)).toBe(true);

    const reopened = createStudioSmudgeMixSettingsStore(memory.resolve);
    expect(reopened.get()).toEqual({ mixModel: "pigment", hardnessPercent: 40 });

    // 기본값으로 되돌린 것도 기억한다.
    reopened.set(DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS);
    expect(memory.raw()).toBe('{"version":1,"mixModel":"rgb","hardnessPercent":0}');
    expect(createStudioSmudgeMixSettingsStore(memory.resolve).get()).toEqual(DEFAULTS);
  });

  it("값이 그대로면 저장소에 쓰지 않는다", () => {
    const memory = memoryStorage(stored({ version: 1, mixModel: "pigment", hardnessPercent: 40 }));
    const store = createStudioSmudgeMixSettingsStore(memory.resolve);
    store.set({ mixModel: "pigment" });
    store.set({ hardnessPercent: 40.2 });
    expect(memory.storage.setItem).not.toHaveBeenCalled();
    // 읽기 전에 바로 써도 먼저 저장된 값을 읽어 온 뒤 합친다.
    const fresh = createStudioSmudgeMixSettingsStore(memory.resolve);
    expect(fresh.set({ hardnessPercent: 41 })).toEqual({ mixModel: "pigment", hardnessPercent: 41 });
    expect(memory.raw()).toBe('{"version":1,"mixModel":"pigment","hardnessPercent":41}');
  });

  it.each([
    ["깨진 JSON", "{not json"],
    ["빈 문자열", ""],
    ["객체가 아닌 JSON(문자열)", '"pigment"'],
    ["객체가 아닌 JSON(배열)", '[{"version":1,"mixModel":"pigment","hardnessPercent":40}]'],
    ["객체가 아닌 JSON(null)", "null"],
    ["객체가 아닌 JSON(숫자)", "42"],
    ["버전이 없는 기록", stored({ mixModel: "pigment", hardnessPercent: 40 })],
    ["다른 버전의 기록", stored({ version: 2, mixModel: "pigment", hardnessPercent: 40 })],
    ["버전이 숫자가 아닌 기록", stored({ version: "1", mixModel: "pigment", hardnessPercent: 40 })],
  ])("%s 은 무시하고 기본값으로 시작하며, 다음에 쓸 때 덮어쓴다", (_label, raw) => {
    const memory = memoryStorage(raw);
    const store = createStudioSmudgeMixSettingsStore(memory.resolve);
    expect(store.get()).toEqual(DEFAULTS);
    expect(memory.raw()).toBe(raw);

    store.set({ hardnessPercent: 15 });
    expect(memory.raw()).toBe('{"version":1,"mixModel":"rgb","hardnessPercent":15}');
  });

  it("버전이 맞는 기록의 알 수 없는 방식·쓸 수 없는 단단함은 그 항목만 기본값으로 읽는다", () => {
    const read = (value: unknown) => createStudioSmudgeMixSettingsStore(memoryStorage(stored(value)).resolve).get();
    expect(read({ version: 1, mixModel: "oil", hardnessPercent: 35 })).toEqual({ mixModel: "rgb", hardnessPercent: 35 });
    expect(read({ version: 1, mixModel: "pigment", hardnessPercent: "35" })).toEqual({ mixModel: "pigment", hardnessPercent: 0 });
    expect(read({ version: 1, mixModel: "pigment", hardnessPercent: 250 })).toEqual({ mixModel: "pigment", hardnessPercent: 100 });
    expect(read({ version: 1, mixModel: "pigment", hardnessPercent: -4 })).toEqual({ mixModel: "pigment", hardnessPercent: 0 });
    expect(read({ version: 1, mixModel: "pigment", hardnessPercent: 12.5 })).toEqual({ mixModel: "pigment", hardnessPercent: 13 });
    expect(read({ version: 1 })).toEqual(DEFAULTS);
  });

  it("읽기·쓰기가 예외를 던지는 저장소여도 메모리 상태로 계속 움직인다", () => {
    const storage = {
      getItem: vi.fn((): string | null => { throw new DOMException("blocked", "SecurityError"); }),
      setItem: vi.fn((): void => { throw new DOMException("full", "QuotaExceededError"); }),
    } satisfies PreferenceStorage;
    const store = createStudioSmudgeMixSettingsStore(() => storage);
    const listener = vi.fn();
    store.subscribe(listener);

    expect(store.get()).toEqual(DEFAULTS);
    expect(storage.getItem).toHaveBeenCalledTimes(1);
    expect(store.set({ mixModel: "pigment", hardnessPercent: 55 })).toEqual({ mixModel: "pigment", hardnessPercent: 55 });
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(store.get()).toEqual({ mixModel: "pigment", hardnessPercent: 55 });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("저장소를 꺼내는 것부터 막힌 환경(접근하면 예외)에서도 기본값으로 시작해 메모리로 움직인다", () => {
    const resolve = vi.fn<StorageResolver>(() => { throw new DOMException("denied", "SecurityError"); });
    const store = createStudioSmudgeMixSettingsStore(resolve);
    expect(store.get()).toEqual(DEFAULTS);
    expect(store.set({ hardnessPercent: 80 })).toEqual({ mixModel: "rgb", hardnessPercent: 80 });
    expect(store.get()).toEqual({ mixModel: "rgb", hardnessPercent: 80 });
    expect(resolve).toHaveBeenCalledTimes(2); // 읽을 때 한 번, 쓸 때 한 번.
  });

  it("저장소가 없는 환경(해석기가 undefined)에서도 같다", () => {
    const store = createStudioSmudgeMixSettingsStore(() => undefined);
    expect(store.get()).toEqual(DEFAULTS);
    expect(store.set({ mixModel: "pigment" })).toEqual({ mixModel: "pigment", hardnessPercent: 0 });
  });

  it("저장소 객체끼리는 메모리 상태를 나누지 않는다(같은 저장소를 다시 읽어야 보인다)", () => {
    const memory = memoryStorage();
    const first = createStudioSmudgeMixSettingsStore(memory.resolve);
    const second = createStudioSmudgeMixSettingsStore(memory.resolve);
    expect(second.get()).toEqual(DEFAULTS);
    first.set({ mixModel: "pigment" });
    expect(second.get()).toEqual(DEFAULTS);
    expect(createStudioSmudgeMixSettingsStore(memory.resolve).get().mixModel).toBe("pigment");
  });
});

describe("문지르기 색 섞기 설정 · 모듈이 공유하는 저장소와 획 옵션", () => {
  it("window 가 없는 환경에서 기본값으로 시작하고 읽기·쓰기·구독이 움직인다", () => {
    expect(typeof window).toBe("undefined");
    expect(getStudioSmudgeMixSettings()).toEqual(DEFAULTS);
    const listener = vi.fn();
    const unsubscribe = subscribeStudioSmudgeMixSettings(listener);
    expect(setStudioSmudgeMixSettings({ mixModel: "pigment", hardnessPercent: 30 }))
      .toEqual({ mixModel: "pigment", hardnessPercent: 30 });
    expect(getStudioSmudgeMixSettings()).toEqual({ mixModel: "pigment", hardnessPercent: 30 });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("기본값이면 획 옵션이 빈 객체다(키가 하나도 없다)", () => {
    expect(getStudioSmudgeStrokeMixOptions()).toStrictEqual({});
    expect(Object.keys(getStudioSmudgeStrokeMixOptions())).toEqual([]);
  });

  it("단단함은 100 으로 나눈 0..1 로, 물감 방식은 mixModel 로 옮긴다", () => {
    setStudioSmudgeMixSettings({ mixModel: "pigment", hardnessPercent: 40 });
    expect(getStudioSmudgeStrokeMixOptions()).toStrictEqual({ hardness: 0.4, mixModel: "pigment" });

    setStudioSmudgeMixSettings({ mixModel: "rgb", hardnessPercent: 100 });
    expect(getStudioSmudgeStrokeMixOptions()).toStrictEqual({ hardness: 1 });

    setStudioSmudgeMixSettings({ mixModel: "rgb", hardnessPercent: 1 });
    expect(getStudioSmudgeStrokeMixOptions()).toStrictEqual({ hardness: 0.01 });
  });

  it("단단함 0 % 는 hardness 를 싣지 않는다 — 물감 방식이어도 같다", () => {
    setStudioSmudgeMixSettings({ mixModel: "pigment", hardnessPercent: 0 });
    expect(getStudioSmudgeStrokeMixOptions()).toStrictEqual({ mixModel: "pigment" });
    expect("hardness" in getStudioSmudgeStrokeMixOptions()).toBe(false);
  });

  it("어떤 % 값이든 코어가 받는 0..1 범위 안이다", () => {
    for (let percent = 1; percent <= 100; percent += 1) {
      setStudioSmudgeMixSettings({ hardnessPercent: percent });
      const { hardness } = getStudioSmudgeStrokeMixOptions();
      expect(hardness).toBe(percent / 100);
      expect(hardness).toBeGreaterThan(0);
      expect(hardness).toBeLessThanOrEqual(1);
    }
  });
});
