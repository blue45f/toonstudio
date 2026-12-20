/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useStudioVrmViewportBudget } from "./useStudioVrmViewportBudget";

let width = 390;
let height = 600;
let coarse = true;
let observerCallback: (() => void) | null = null;
const disconnect = vi.fn();
const query = new EventTarget();
const element = document.createElement("div");
const ref = { current: element };

beforeEach(() => {
  width = 390; height = 600; coarse = true;
  vi.useFakeTimers();
  vi.stubGlobal("devicePixelRatio", 3);
  vi.stubGlobal("matchMedia", () => ({ get matches() { return coarse; },
    addEventListener: query.addEventListener.bind(query), removeEventListener: query.removeEventListener.bind(query) }));
  vi.spyOn(element, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, width, height));
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { observerCallback = callback; }
    observe() {}
    disconnect = disconnect;
  });
  disconnect.mockClear();
  document.body.append(element);
});
afterEach(() => {
  cleanup(); element.remove(); observerCallback = null;
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
});

describe("VRM 작업면 예산 수명주기", () => {
  it("작업실 정지 화면만 보정하고 캡처·숨김·일반 편집에서는 원래 배율을 쓴다", () => {
    vi.stubGlobal("devicePixelRatio", 1);
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const hook = renderHook(({ capture, still }) => useStudioVrmViewportBudget(ref, capture, still), {
      initialProps: { capture: false, still: false },
    });
    expect(hook.result.current.stillDpr).toBeUndefined();
    hook.rerender({ capture: false, still: true });
    expect(hook.result.current.stillDpr).toBeGreaterThan(1);
    expect(hook.result.current.dpr).toBe(1);
    act(() => { visibility.mockReturnValue("hidden"); document.dispatchEvent(new Event("visibilitychange")); });
    expect(hook.result.current.stillDpr).toBeUndefined();
    act(() => { visibility.mockReturnValue("visible"); document.dispatchEvent(new Event("visibilitychange")); });
    expect(hook.result.current.stillDpr).toBeGreaterThan(1);
    hook.rerender({ capture: true, still: true });
    expect(hook.result.current.stillDpr).toBeUndefined();
    expect(hook.result.current.dpr).toBe(1);
    expect(hook.result.current.onCameraChange).toBeUndefined();
    hook.rerender({ capture: false, still: false });
    expect(hook.result.current.stillDpr).toBeUndefined();
  });
  it("카메라가 이동하는 동안에는 보정을 멈추고 마지막 이동 뒤에만 복원한다", async () => {
    vi.stubGlobal("devicePixelRatio", 1);
    const hook = renderHook(() => useStudioVrmViewportBudget(ref, false, true));
    const stillDpr = hook.result.current.stillDpr;
    expect(stillDpr).toBeGreaterThan(1);
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        hook.result.current.onCameraChange?.();
        await vi.advanceTimersByTimeAsync(150);
      });
      expect(hook.result.current.stillDpr).toBeUndefined();
      expect(hook.result.current.dpr).toBe(1);
    }
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    expect(hook.result.current.stillDpr).toBe(stillDpr);
    act(() => hook.result.current.onCameraChange?.());
    hook.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("휴대폰에서 연속으로 36번 돌려도 마지막 이동 180ms 뒤에 714×500으로 복귀한다", () => {
    vi.stubGlobal("devicePixelRatio", 1);
    width = 357; height = 250;
    const hook = renderHook(() => useStudioVrmViewportBudget(ref, false, true));
    for (let index = 0; index < 36; index++) {
      act(() => {
        if (index) vi.advanceTimersByTime(17);
        hook.result.current.onCameraChange?.();
      });
      expect(hook.result.current.stillDpr).toBeUndefined();
      expect(hook.result.current.dpr).toBe(1);
      expect(vi.getTimerCount()).toBe(1);
    }
    act(() => { vi.advanceTimersByTime(179); });
    expect(hook.result.current.stillDpr).toBeUndefined();
    act(() => { vi.advanceTimersByTime(1); });
    const scale = hook.result.current.stillDpr ?? 1;
    expect([width * scale, height * scale]).toEqual([714, 500]);
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each(["편집 모드", "캡처", "탭 숨김", "작업면 숨김"])("%s 전환 시 이전 이동과 예약을 즉시 정리한다", (reason) => {
    vi.stubGlobal("devicePixelRatio", 1);
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const hook = renderHook(({ capture, still }) => useStudioVrmViewportBudget(ref, capture, still), {
      initialProps: { capture: false, still: true },
    });
    function suspend(active: boolean) {
      if (reason === "탭 숨김") {
        act(() => {
          visibility.mockReturnValue(active ? "hidden" : "visible");
          document.dispatchEvent(new Event("visibilitychange"));
        });
      } else if (reason === "작업면 숨김") {
        width = active ? 0 : 390;
        act(() => { observerCallback?.(); vi.advanceTimersByTime(20); });
      } else hook.rerender({ capture: active && reason === "캡처", still: !(active && reason === "편집 모드") });
    }
    const stale = hook.result.current.onCameraChange;
    act(() => stale?.());
    expect(vi.getTimerCount()).toBe(1);
    suspend(true);
    expect(hook.result.current.onCameraChange).toBeUndefined();
    expect(hook.result.current.stillDpr).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    act(() => stale?.());
    suspend(false);
    act(() => stale?.());
    expect(hook.result.current.stillDpr).toBeGreaterThan(1);
    expect(vi.getTimerCount()).toBe(0);
    const current = hook.result.current.onCameraChange;
    act(() => current?.());
    expect(hook.result.current.stillDpr).toBeUndefined();
    hook.unmount();
    act(() => current?.());
    expect(vi.getTimerCount()).toBe(0);
  });
  it("터치 환경을 2배 상한으로 유지하고 큰 화면 크기 변경 시 픽셀 예산에 맞춰 다시 계산한다", async () => {
    const hook = renderHook(() => useStudioVrmViewportBudget(ref, false));
    expect(hook.result.current.dpr).toBe(2);
    width = 2000; height = 1500;
    await act(async () => { observerCallback?.(); await vi.advanceTimersByTimeAsync(30); });
    expect(width * height * hook.result.current.dpr ** 2).toBeLessThanOrEqual(1_500_000.001);
  });
  it("캡처 중에는 해상도를 바꾸지 않고 완료 후 최신 크기에 맞춘다", async () => {
    const hook = renderHook(({ capture }) => useStudioVrmViewportBudget(ref, capture), { initialProps: { capture: false } });
    hook.rerender({ capture: true });
    expect(disconnect).toHaveBeenCalled();
    width = 2000; height = 1500;
    await act(async () => { window.dispatchEvent(new Event("resize")); await vi.advanceTimersByTimeAsync(30); });
    expect(hook.result.current.dpr).toBe(2);
    hook.rerender({ capture: false });
    expect(hook.result.current.dpr).toBeLessThan(1);
  });
  it("숨겨진 탭과 다시 열린 탭의 표시 상태를 갱신한다", () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const hook = renderHook(() => useStudioVrmViewportBudget(ref, false));
    expect(hook.result.current.visible).toBe(true);
    act(() => { visibility.mockReturnValue("hidden"); document.dispatchEvent(new Event("visibilitychange")); });
    expect(hook.result.current.visible).toBe(false);
    act(() => { visibility.mockReturnValue("visible"); document.dispatchEvent(new Event("visibilitychange")); });
    expect(hook.result.current.visible).toBe(true);
  });
  it("언마운트 시 관찰자와 예약 측정을 정리한다", () => {
    const hook = renderHook(() => useStudioVrmViewportBudget(ref, false));
    act(() => { observerCallback?.(); });
    hook.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });
  it("초기 레이아웃 측정 전 0×0 크기여도 Retina·모바일 2배 초기 DPR을 1로 덮어쓰지 않는다", async () => {
    width = 0; height = 0;
    const hook = renderHook(() => useStudioVrmViewportBudget(ref, false));
    expect(hook.result.current.dpr).toBe(2);
    width = 372; height = 475;
    await act(async () => { observerCallback?.(); await vi.advanceTimersByTimeAsync(30); });
    expect(hook.result.current.dpr).toBe(2);
  });
});
