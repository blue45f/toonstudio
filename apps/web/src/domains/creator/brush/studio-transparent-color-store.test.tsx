// @vitest-environment jsdom

import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setStudioPenErases } from "./studio-pen-erase-store";
import {
  isStudioTransparentColorActive,
  planStudioTransparentColorToggle,
  setStudioTransparentColorActive,
  subscribeStudioTransparentColor,
  useStudioPaintColorState,
  useStudioSurfaceDrawMode,
  useStudioTransparentColorActive,
  useStudioTransparentColorToolSync,
} from "./studio-transparent-color-store";

import type { DrawMode } from "../workspace/editor-tool-model";

afterEach(() => {
  cleanup();
  setStudioTransparentColorActive(false);
  setStudioPenErases(false);
});

function Probe() {
  return <output>{useStudioTransparentColorActive() ? "투명색" : "원래 색"}</output>;
}

describe("투명색으로 칠하기 상태", () => {
  it("처음에는 꺼져 있고, 켜고 끌 때 화면이 따라 바뀐다", () => {
    render(<Probe />);
    expect(screen.getByRole("status").textContent).toBe("원래 색");

    act(() => setStudioTransparentColorActive(true));
    expect(isStudioTransparentColorActive()).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("투명색");

    act(() => setStudioTransparentColorActive(false));
    expect(screen.getByRole("status").textContent).toBe("원래 색");
  });

  it("바뀔 때만 알리고, 구독을 끊으면 더 알리지 않는다", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeStudioTransparentColor(listener);

    setStudioTransparentColorActive(false);
    expect(listener).not.toHaveBeenCalled();
    setStudioTransparentColorActive(true);
    setStudioTransparentColorActive(true);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    setStudioTransparentColorActive(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("펜으로 투명색을 칠하는 중에만 끄고, 지우개나 다른 도구에서는 켠다", () => {
    const pen = { tool: "draw", drawMode: "pen" };
    expect(planStudioTransparentColorToggle(pen)).toBe(true);

    setStudioTransparentColorActive(true);
    expect(planStudioTransparentColorToggle(pen)).toBe(false);
    expect(planStudioTransparentColorToggle({ tool: "draw", drawMode: "eraser" })).toBe(true);
    expect(planStudioTransparentColorToggle({ tool: "select", drawMode: "pen" })).toBe(true);
  });

  it("어떤 길로든 색을 정하면 꺼지고 고른 색으로 칠한다", () => {
    const { result } = renderHook(() => useStudioPaintColorState("#111111"));
    expect(result.current[0]).toBe("#111111");
    const pick = result.current[1];

    // 지금 색을 다시 골라도 색을 고른 것이다.
    for (const [update, expected] of [["#ff0000", "#ff0000"], ["#ff0000", "#ff0000"], [(now: string) => `${now}80`, "#ff000080"]] as const) {
      act(() => setStudioTransparentColorActive(true));
      act(() => pick(update));
      expect(isStudioTransparentColorActive()).toBe(false);
      expect(result.current).toEqual([expected, pick]);
    }
  });

  it("펜이 아닌 도구로 옮기면 꺼지고, 펜 안에서는 켜진 채로 남는다", () => {
    const start: { tool: string; drawMode: DrawMode } = { tool: "draw", drawMode: "pen" };
    const { rerender } = renderHook(({ tool, drawMode }) => useStudioTransparentColorToolSync(tool, drawMode), { initialProps: start });
    for (const next of [{ tool: "draw", drawMode: "eraser" }, { tool: "draw", drawMode: "lasso-fill" }, { tool: "select", drawMode: "pen" }] as const) {
      rerender(start);
      act(() => setStudioTransparentColorActive(true));
      rerender({ ...start });
      expect(isStudioTransparentColorActive()).toBe(true);
      rerender(next);
      expect(isStudioTransparentColorActive()).toBe(false);
    }
  });

  it("펜의 뒤쪽으로 지우는 동안에도 지우개일 때와 같은 표면을 쓰고, 펜이 아닌 도구로 옮기면 돌아온다", () => {
    const start: { tool: string; drawMode: DrawMode } = { tool: "draw", drawMode: "pen" };
    const { result, rerender } = renderHook(({ tool, drawMode }) => {
      useStudioTransparentColorToolSync(tool, drawMode);
      return useStudioSurfaceDrawMode(tool, drawMode);
    }, { initialProps: start });
    act(() => setStudioPenErases(true));
    expect(result.current).toBe("eraser");
    rerender({ tool: "select", drawMode: "pen" });
    rerender(start);
    expect(result.current).toBe("pen");
  });

  it("펜으로 투명색을 칠하는 동안에만 화면이 지우개일 때와 같은 표면을 쓴다", () => {
    const start: { tool: string; drawMode: DrawMode } = { tool: "draw", drawMode: "pen" };
    const { result, rerender } = renderHook(({ tool, drawMode }) => useStudioSurfaceDrawMode(tool, drawMode), { initialProps: start });
    expect(result.current).toBe("pen");
    act(() => setStudioTransparentColorActive(true));
    expect(result.current).toBe("eraser");
    rerender({ tool: "draw", drawMode: "shape" });
    expect(result.current).toBe("shape");
    rerender({ tool: "select", drawMode: "pen" });
    expect(result.current).toBe("pen");
  });
});
