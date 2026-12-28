// @vitest-environment jsdom
import { act, cleanup, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useVisibleInterval } from "./use-visible-interval";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useVisibleInterval", () => {
  it("숨겨진 탭에서는 타이머를 멈추고 주기 이상 지난 뒤 복귀하면 즉시 실행한다", () => {
    vi.useFakeTimers();
    const start = new Date("2026-12-27T00:00:00Z");
    vi.setSystemTime(start);
    let visibility: DocumentVisibilityState = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    const tick = vi.fn();

    const { unmount } = renderHook(() => useVisibleInterval(tick, 60_000));
    expect(vi.getTimerCount()).toBe(1);

    act(() => { vi.advanceTimersByTime(60_000); });
    expect(tick).toHaveBeenCalledTimes(1);

    visibility = "hidden";
    act(() => { fireEvent(document, new Event("visibilitychange")); });
    expect(vi.getTimerCount()).toBe(0);

    act(() => { vi.advanceTimersByTime(120_000); });
    expect(tick).toHaveBeenCalledTimes(1);

    visibility = "visible";
    act(() => { fireEvent(document, new Event("visibilitychange")); });
    expect(tick).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(1);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("복귀 시 경과 시간이 주기 미만이면 즉시 실행을 건너뛰고 타이머만 다시 시작한다", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-27T00:00:00Z"));
    let visibility: DocumentVisibilityState = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    const tick = vi.fn();

    renderHook(() => useVisibleInterval(tick, 60_000));
    visibility = "hidden";
    act(() => { fireEvent(document, new Event("visibilitychange")); });
    act(() => { vi.advanceTimersByTime(10_000); });
    visibility = "visible";
    act(() => { fireEvent(document, new Event("visibilitychange")); });
    expect(tick).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
  });

  it("disabled 상태에서는 타이머와 이벤트 구독을 만들지 않는다", () => {
    vi.useFakeTimers();
    const tick = vi.fn();
    renderHook(() => useVisibleInterval(tick, 60_000, { enabled: false, refreshOnFocus: true }));
    expect(vi.getTimerCount()).toBe(0);
    act(() => {
      vi.advanceTimersByTime(120_000);
      fireEvent(window, new Event("focus"));
    });
    expect(tick).not.toHaveBeenCalled();
  });

  it("refreshOnFocus와 refreshImmediatelyOnVisible 옵션은 복귀 직후 바로 갱신한다", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-27T00:00:00Z"));
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const tick = vi.fn();

    renderHook(() =>
      useVisibleInterval(tick, 60_000, {
        refreshOnFocus: true,
        refreshImmediatelyOnVisible: true,
      }),
    );
    act(() => {
      vi.advanceTimersByTime(1);
      fireEvent(window, new Event("focus"));
    });
    expect(tick).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(1);
      fireEvent(document, new Event("visibilitychange"));
    });
    expect(tick).toHaveBeenCalledTimes(2);
  });
});
