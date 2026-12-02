// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useStudioMobileSheetTransition } from "./useStudioMobileSheetTransition";

let frameQueue: FrameRequestCallback[];
function advanceFrame() {
  const current = frameQueue.splice(0);
  act(() => { for (const callback of current) callback(0); });
}

beforeEach(() => {
  frameQueue = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frameQueue.push(callback));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("deferred mobile inspector", () => {
  it("opens an undisputed request only after two layout frames", () => {
    const { result } = renderHook(() => useStudioMobileSheetTransition("page-a"));
    const beforeOpen = vi.fn();
    act(() => result.current.scheduleMobileSheet("props", beforeOpen));
    advanceFrame();
    expect(result.current.mobileSheet).toBeNull();
    expect(beforeOpen).not.toHaveBeenCalled();
    advanceFrame();
    expect(result.current.mobileSheet).toBe("props");
    expect(beforeOpen).toHaveBeenCalledOnce();
  });

  it.each([null, "draw"] as const)("does not reopen props after a newer intent sets %s", (next) => {
    const { result } = renderHook(() => useStudioMobileSheetTransition("page-a"));
    const staleFocus = vi.fn();
    act(() => result.current.scheduleMobileSheet("props", staleFocus));
    advanceFrame();
    act(() => result.current.setMobileSheet(() => next));
    advanceFrame();
    expect(result.current.mobileSheet).toBe(next);
    expect(staleFocus).not.toHaveBeenCalled();
  });

  it("allows a tool or document action to cancel a pending modal without changing the current sheet", () => {
    const { result } = renderHook(() => useStudioMobileSheetTransition("page-a"));
    const staleFocus = vi.fn();
    act(() => {
      result.current.setMobileSheet("draw");
      result.current.scheduleMobileSheet("props", staleFocus);
    });
    advanceFrame();
    act(() => result.current.cancelPendingMobileSheet());
    advanceFrame();
    expect(result.current.mobileSheet).toBe("draw");
    expect(staleFocus).not.toHaveBeenCalled();
  });

  it("also cancels when animation frames are unavailable", () => {
    vi.stubGlobal("requestAnimationFrame", undefined);
    vi.useFakeTimers();
    const { result } = renderHook(() => useStudioMobileSheetTransition("page-a"));
    const staleFocus = vi.fn();
    act(() => {
      result.current.scheduleMobileSheet("props", staleFocus);
      result.current.setMobileSheet(null);
      vi.runOnlyPendingTimers();
    });
    expect(result.current.mobileSheet).toBeNull();
    expect(staleFocus).not.toHaveBeenCalled();
  });

  it("honors only the newest deferred request", () => {
    const { result } = renderHook(() => useStudioMobileSheetTransition("page-a"));
    const staleFocus = vi.fn(), latestFocus = vi.fn();
    act(() => {
      result.current.scheduleMobileSheet("props", staleFocus);
      result.current.scheduleMobileSheet("pages", latestFocus);
    });
    advanceFrame();
    advanceFrame();
    expect(result.current.mobileSheet).toBe("pages");
    expect(staleFocus).not.toHaveBeenCalled();
    expect(latestFocus).toHaveBeenCalledOnce();
  });

  it("invalidates pending opens on document/viewport scope change and unmount", () => {
    const view = renderHook(({ scope }) => useStudioMobileSheetTransition(scope), { initialProps: { scope: "page-a" } });
    const staleFocus = vi.fn();
    act(() => view.result.current.scheduleMobileSheet("props", staleFocus));
    advanceFrame();
    view.rerender({ scope: "page-b" });
    advanceFrame();
    expect(view.result.current.mobileSheet).toBeNull();
    act(() => view.result.current.scheduleMobileSheet("props", staleFocus));
    view.unmount();
    advanceFrame();
    advanceFrame();
    expect(staleFocus).not.toHaveBeenCalled();
  });
});
