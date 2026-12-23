import { describe, expect, it, vi } from "vitest";

import { createRetouchPressureStore, DEFAULT_RETOUCH_PRESSURE, retouchPressureWeights } from "./retouch-pressure";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, values };
}

const rounded = (weights: { size?: number; strength?: number }) =>
  Object.fromEntries(Object.entries(weights).map(([key, value]) => [key, Number(value.toFixed(3))]));

describe("펜 필압이 픽셀 붓에 하는 일", () => {
  it("기본: 세게 누를수록 세기가 커지고 크기는 그대로다. 보통 힘(0.5)이면 고른 세기에 가깝다", () => {
    const weigh = retouchPressureWeights(DEFAULT_RETOUCH_PRESSURE);
    expect([0, 0.25, 0.5, 1].map((pressure) => rounded(weigh(pressure)))).toEqual([
      { strength: 0.3 }, { strength: 0.606 }, { strength: 0.825 }, { strength: 1 },
    ]);
  });

  it("작가가 고른 필압 곡선을 거친 뒤에 듣는다: 민감하게 고르면 같은 힘에 더 세다", () => {
    const at = (curve?: number) => retouchPressureWeights(DEFAULT_RETOUCH_PRESSURE, curve)(0.3).strength!;
    expect(at(0.65)).toBeGreaterThan(at(1));
    expect(at(1.8)).toBeLessThan(at(1));
    expect(at()).toBe(at(1));
  });

  it("마우스와 손가락처럼 필압이 없으면 아무 것도 바꾸지 않는다", () => {
    expect(retouchPressureWeights({ size: true, strength: true, minimumPercent: 0 })(undefined)).toEqual({});
  });

  it("크기와 세기를 따로 켜고 끈다. 둘 다 끄거나 최소가 100%면 필압을 읽지 않는다", () => {
    expect(rounded(retouchPressureWeights({ size: true, strength: false, minimumPercent: 20 })(0))).toEqual({ size: 0.2 });
    expect(retouchPressureWeights({ size: false, strength: false, minimumPercent: 20 })(0)).toEqual({});
    expect(retouchPressureWeights({ size: true, strength: true, minimumPercent: 100 })(0)).toEqual({});
  });

  it("붓마다 따로 기억하고, 다시 열면 이어 쓴다", () => {
    const storage = memoryStorage();
    const store = createRetouchPressureStore(() => storage), changed = vi.fn();
    store.subscribe(changed);
    store.set("smudge", { size: true, minimumPercent: 12.4 });
    store.set("smudge", { size: true });
    expect(store.get("smudge")).toEqual({ size: true, strength: true, minimumPercent: 12 });
    expect(store.get("wet-mix")).toBe(DEFAULT_RETOUCH_PRESSURE);
    expect(changed).toHaveBeenCalledOnce();

    const reopened = createRetouchPressureStore(() => storage);
    expect([reopened.get("smudge"), reopened.get("liquify")]).toEqual([{ size: true, strength: true, minimumPercent: 12 }, DEFAULT_RETOUCH_PRESSURE]);
  });

  it("저장된 값이 깨졌거나 저장소가 막혀도 기본값으로 쓴다", () => {
    const key = [...(() => { const storage = memoryStorage(); createRetouchPressureStore(() => storage).set("smudge", { size: true }); return storage.values.keys(); })()][0]!;
    for (const raw of ["{", "null", JSON.stringify({ version: 1, tools: { smudge: { size: "네", strength: 3, minimumPercent: Number.MAX_VALUE } } })]) {
      const got = createRetouchPressureStore(() => memoryStorage({ [key]: raw })).get("smudge");
      expect([got.size, got.strength]).toEqual([false, true]);
      expect(got.minimumPercent).toBeLessThanOrEqual(100);
    }
    const blocked = createRetouchPressureStore(() => { throw new Error("막힘"); });
    blocked.set("dodge-burn", { strength: false });
    expect(blocked.get("dodge-burn").strength).toBe(false);
  });
});
