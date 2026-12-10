import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getStudioWetMixModelPreference,
  isStudioWetMixModel,
  resetStudioWetMixModelPreference,
  setStudioWetMixModelPreference,
  STUDIO_WET_MIX_MODEL_DEFAULT,
  STUDIO_WET_MIX_MODELS,
  subscribeStudioWetMixModelPreference,
} from "./studio-wet-mix-model";
import { STUDIO_WET_MIX_PREFERENCE_STORAGE_KEY } from "./studio-wet-mix-preference-storage";

afterEach(() => resetStudioWetMixModelPreference());

describe("혼색 방식 계약", () => {
  it("네 방식을 패널 순서대로 두고 기본값은 기존 lerp 다", () => {
    expect(STUDIO_WET_MIX_MODELS).toEqual(["lerp", "spectral-wgm", "latent-pigment", "ryb"]);
    expect(STUDIO_WET_MIX_MODEL_DEFAULT).toBe("lerp");
    expect(getStudioWetMixModelPreference()).toBe("lerp");
    expect(Object.isFrozen(STUDIO_WET_MIX_MODELS)).toBe(true);
  });

  it("검증은 정확한 문자열만 받는다", () => {
    for (const model of STUDIO_WET_MIX_MODELS) expect(isStudioWetMixModel(model)).toBe(true);
    for (const value of ["Lerp", "latent", "", null, undefined, 1, {}]) expect(isStudioWetMixModel(value)).toBe(false);
  });
});

describe("탭 단위 현재 선택", () => {
  it("바뀔 때만 구독자에게 알리고 해지 뒤에는 알리지 않는다", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeStudioWetMixModelPreference(listener);
    expect(setStudioWetMixModelPreference("latent-pigment")).toBe("latent-pigment");
    expect(getStudioWetMixModelPreference()).toBe("latent-pigment");
    setStudioWetMixModelPreference("latent-pigment");
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    setStudioWetMixModelPreference("ryb");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("알 수 없는 값은 거부하고 현재 선택을 유지한다", () => {
    setStudioWetMixModelPreference("spectral-wgm");
    expect(() => setStudioWetMixModelPreference("kubelka")).toThrow(TypeError);
    expect(getStudioWetMixModelPreference()).toBe("spectral-wgm");
    resetStudioWetMixModelPreference();
    expect(getStudioWetMixModelPreference()).toBe("lerp");
  });
});

describe("브라우저에 기억하는 선택", () => {
  /** window.localStorage 자리에 메모리 저장소를 놓는다. 시험 환경(node)에는 window 가 없으므로 이 묶음 안에서만 저장소가 있다. */
  function stubBrowserStorage(initial?: string) {
    const items = new Map<string, string>(initial === undefined ? [] : [[STUDIO_WET_MIX_PREFERENCE_STORAGE_KEY, initial]]);
    const storage = {
      getItem: vi.fn((key: string): string | null => items.get(key) ?? null),
      setItem: vi.fn((key: string, value: string): void => { items.set(key, value); }),
    };
    vi.stubGlobal("window", { localStorage: storage });
    return { storage, raw: (): string | undefined => items.get(STUDIO_WET_MIX_PREFERENCE_STORAGE_KEY) };
  }

  /** 모듈을 새로 평가한다 — 저장소는 그대로 두고 탭을 다시 연 것과 같다. */
  async function reopen() {
    vi.resetModules();
    return import("./studio-wet-mix-model");
  }

  afterEach(() => {
    vi.doUnmock("./studio-wet-mix-preference-storage");
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("고른 방식을 저장하고, 다시 열면 그 방식으로 시작한다", async () => {
    const browser = stubBrowserStorage();
    const first = await reopen();
    expect(first.getStudioWetMixModelPreference()).toBe("lerp");
    expect(browser.storage.setItem).not.toHaveBeenCalled();

    first.setStudioWetMixModelPreference("latent-pigment");
    expect(browser.raw()).toBe('{"version":1,"mixModel":"latent-pigment"}');

    const second = await reopen();
    expect(second.getStudioWetMixModelPreference).not.toBe(first.getStudioWetMixModelPreference);
    expect(second.getStudioWetMixModelPreference()).toBe("latent-pigment");
  });

  it("저장된 선택은 한 번만 읽고, 불러올 때는 구독자에게 알리지도 다시 쓰지도 않는다", async () => {
    const browser = stubBrowserStorage('{"version":1,"mixModel":"ryb"}');
    const model = await reopen();
    const listener = vi.fn();
    model.subscribeStudioWetMixModelPreference(listener);
    expect(browser.storage.getItem).not.toHaveBeenCalled();

    expect(model.getStudioWetMixModelPreference()).toBe("ryb");
    expect(model.getStudioWetMixModelPreference()).toBe("ryb");
    expect(browser.storage.getItem).toHaveBeenCalledTimes(1);
    expect(browser.storage.getItem).toHaveBeenCalledWith(STUDIO_WET_MIX_PREFERENCE_STORAGE_KEY);
    expect(browser.storage.setItem).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
  });

  it("값을 읽기 전에 바꿔도 저장된 선택을 먼저 불러온다 — 같은 방식이면 바뀐 것이 없다", async () => {
    const browser = stubBrowserStorage('{"version":1,"mixModel":"ryb"}');
    const model = await reopen();
    const listener = vi.fn();
    model.subscribeStudioWetMixModelPreference(listener);

    expect(model.setStudioWetMixModelPreference("ryb")).toBe("ryb");
    expect(listener).not.toHaveBeenCalled();
    expect(browser.storage.setItem).not.toHaveBeenCalled();

    expect(model.setStudioWetMixModelPreference("spectral-wgm")).toBe("spectral-wgm");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(browser.raw()).toBe('{"version":1,"mixModel":"spectral-wgm"}');
  });

  it.each([
    ["알 수 없는 방식", '{"version":1,"mixModel":"kubelka"}'],
    ["대소문자가 다른 방식", '{"version":1,"mixModel":"RYB"}'],
    ["숫자", '{"version":1,"mixModel":3}'],
    ["null", '{"version":1,"mixModel":null}'],
    ["객체", '{"version":1,"mixModel":{"id":"ryb"}}'],
    ["방식이 빠진 기록", '{"version":1}'],
    ["깨진 JSON", '{"version":1,"mixModel":"ryb"'],
    ["다른 버전", '{"version":2,"mixModel":"ryb"}'],
  ])("저장된 값이 %s 이면 조용히 기본값(lerp)으로 시작하고, 그 뒤 고른 방식은 저장된다", async (_label, stored) => {
    const browser = stubBrowserStorage(stored);
    const model = await reopen();
    expect(model.getStudioWetMixModelPreference()).toBe("lerp");
    // 읽기만으로는 저장된 기록을 고치지 않는다.
    expect(browser.raw()).toBe(stored);

    model.setStudioWetMixModelPreference("ryb");
    expect((await reopen()).getStudioWetMixModelPreference()).toBe("ryb");
  });

  it("읽기·쓰기에서 예외를 던지는 저장소는 무시하고 메모리 상태로 움직인다", async () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => { throw new DOMException("blocked", "SecurityError"); },
        setItem: () => { throw new DOMException("full", "QuotaExceededError"); },
      },
    });
    const model = await reopen();
    const listener = vi.fn();
    model.subscribeStudioWetMixModelPreference(listener);
    expect(model.getStudioWetMixModelPreference()).toBe("lerp");
    expect(model.setStudioWetMixModelPreference("ryb")).toBe("ryb");
    expect(model.getStudioWetMixModelPreference()).toBe("ryb");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("알 수 없는 값을 고르면 거부하고 저장된 선택을 건드리지 않는다", async () => {
    const browser = stubBrowserStorage('{"version":1,"mixModel":"ryb"}');
    const model = await reopen();
    expect(() => model.setStudioWetMixModelPreference("kubelka")).toThrow(TypeError);
    expect(browser.storage.setItem).not.toHaveBeenCalled();
    expect(model.getStudioWetMixModelPreference()).toBe("ryb");
  });

  it("기본값으로 되돌리면 저장된 선택도 기본값이 된다", async () => {
    const browser = stubBrowserStorage('{"version":1,"mixModel":"ryb"}');
    const model = await reopen();
    model.resetStudioWetMixModelPreference();
    expect(model.getStudioWetMixModelPreference()).toBe("lerp");
    expect(browser.raw()).toBe('{"version":1,"mixModel":"lerp"}');
    expect((await reopen()).getStudioWetMixModelPreference()).toBe("lerp");
  });

  it.each<[string, string, (model: Awaited<ReturnType<typeof reopen>>) => void]>([
    ["방식을 고르면", "spectral-wgm", (model) => { model.setStudioWetMixModelPreference("spectral-wgm"); }],
    ["기본값으로 되돌리면", "lerp", (model) => { model.resetStudioWetMixModelPreference(); }],
  ])("저장된 기록의 질감 자리에 다시 쓸 수 없는 값이 있어도, %s 예외 없이 바뀌고 알리고 저장한다", async (_label, expected, change) => {
    // 읽을 수는 있지만 다시 직렬화하지는 못할 만큼 깊게 중첩된 배열(손으로 고친 기록이나 같은 출처의 다른 스크립트가 남길 수 있다).
    const browser = stubBrowserStorage(`{"version":1,"mixModel":"ryb","texture":${"[".repeat(100_000)}${"]".repeat(100_000)}}`);
    const model = await reopen();
    const listener = vi.fn();
    model.subscribeStudioWetMixModelPreference(listener);
    expect(model.getStudioWetMixModelPreference()).toBe("ryb");

    change(model);
    expect(model.getStudioWetMixModelPreference()).toBe(expected);
    expect(listener).toHaveBeenCalledTimes(1);
    // 옮길 수 없는 질감은 버리고 고른 방식만 남긴다.
    expect(browser.raw()).toBe(`{"version":1,"mixModel":"${expected}"}`);
    expect((await reopen()).getStudioWetMixModelPreference()).toBe(expected);
  });

  it("저장 계층이 예외를 던져도 선택을 바꾸면 구독자에게 알린다 — 화면이 메모리 선택과 어긋나지 않는다", async () => {
    vi.doMock("./studio-wet-mix-preference-storage", () => ({
      readStudioWetMixStoredModel: (): undefined => undefined,
      writeStudioWetMixStoredModel: (): boolean => { throw new Error("저장 계층 오류"); },
    }));
    const model = await reopen();
    const listener = vi.fn();
    model.subscribeStudioWetMixModelPreference(listener);

    // 저장 계층의 오류는 숨기지 않고 그대로 나오지만, 그 전에 알림은 간다.
    expect(() => model.setStudioWetMixModelPreference("ryb")).toThrow("저장 계층 오류");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(model.getStudioWetMixModelPreference()).toBe("ryb");
  });
});
