// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useStudioCanvasBudget } from "./useStudioCanvasBudget";

describe("useStudioCanvasBudget", () => {
  it("동일 viewport resize 이벤트는 새 예산 객체로 리렌더하지 않고 언마운트 시 지연 큐를 비운다", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
    const { result, rerender, unmount } = renderHook(
      ({ isDrawingStroke }: { isDrawingStroke: boolean }) => useStudioCanvasBudget({
        isMobile: false,
        leftPanelOpen: false,
        rightPanelOpen: true,
        densityMode: "simple",
        contextRowRequested: true,
        isDrawingStroke,
      }),
      { initialProps: { isDrawingStroke: false } },
    );
    const initialBudget = result.current.budget;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(result.current.budget).toBe(initialBudget);

    rerender({ isDrawingStroke: true });
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1200 });
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    unmount();
    expect(result.current.budget).toBe(initialBudget);
  });
});
