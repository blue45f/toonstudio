// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DrawingIntent } from "@/shared/navigation/drawing-intent";
import { useStudioDrawingIntent } from "./use-studio-drawing-intent";

afterEach(cleanup);

function setup(intent: DrawingIntent | null) {
  return {
    intent, documentKey: "page-a", ready: true, locked: false, fillActive: false, eyedropperActive: false,
    actions: {
      activatePrimaryCanvasTool: vi.fn(), activatePixelSelectionToolFromInspector: vi.fn(),
      disarmAllPixelTools: vi.fn(), executeQuickAction: vi.fn(),
    },
    openPanel: vi.fn(), selectHand: vi.fn(), showZoom: vi.fn(),
    setEraseToIntersection: vi.fn(),
    panels: { openInspectorRoute: vi.fn(), openStudioQuickAccessPalette: vi.fn() },
  };
}

describe("검색에서 고른 도구 복원", () => {
  it("벡터 지우개는 교점 모드를 켜기만 하고 선을 건드리지 않는다", () => {
    const options = setup("vector-eraser");
    renderHook(useStudioDrawingIntent, { initialProps: options, reactStrictMode: true });
    expect(options.actions.activatePrimaryCanvasTool).toHaveBeenCalledExactlyOnceWith("draw", "eraser", false, "launch");
    expect(options.setEraseToIntersection).toHaveBeenCalledExactlyOnceWith(true);
    expect(options.actions.executeQuickAction).not.toHaveBeenCalled();
  });

  it.each(["layers", "properties", "quick-access"] as const)("%s 에서는 요청한 창만 연다", intent => {
    const options = setup(intent);
    renderHook(useStudioDrawingIntent, { initialProps: options, reactStrictMode: true });
    if (intent === "quick-access") {
      expect(options.panels.openStudioQuickAccessPalette).toHaveBeenCalledOnce();
      expect(options.panels.openInspectorRoute).not.toHaveBeenCalled();
    } else {
      expect(options.panels.openInspectorRoute).toHaveBeenCalledExactlyOnceWith({ primary: intent }, undefined, { fromSearch: true });
      expect(options.panels.openStudioQuickAccessPalette).not.toHaveBeenCalled();
    }
    expect(options.actions.activatePrimaryCanvasTool).not.toHaveBeenCalled();
    expect(options.actions.executeQuickAction).not.toHaveBeenCalled();
  });

  it("복구가 끝난 뒤 최신 핸들러를 한 번만 호출하고 수동 선택을 덮어쓰지 않는다", () => {
    const first = setup("eraser");
    const { rerender } = renderHook(useStudioDrawingIntent, { initialProps: { ...first, ready: false }, reactStrictMode: true });
    expect(first.actions.activatePrimaryCanvasTool).not.toHaveBeenCalled();
    const current = setup("eraser");
    rerender(current);
    rerender({ ...current, ready: false });
    rerender(current);
    expect(first.actions.activatePrimaryCanvasTool).not.toHaveBeenCalled();
    expect(current.actions.activatePrimaryCanvasTool).toHaveBeenCalledExactlyOnceWith("draw", "eraser", false, "launch");
    rerender({ ...current, documentKey: "page-b" });
    expect(current.actions.activatePrimaryCanvasTool).toHaveBeenCalledTimes(2);
  });

  it.each(["bubble", "cut"] as const)("%s 메뉴만 열며 잠금이 풀려도 이전 명령은 재생하지 않는다", intent => {
    const options = setup(intent);
    const { rerender } = renderHook(useStudioDrawingIntent, { initialProps: { ...options, locked: true } });
    rerender(options);
    expect(options.openPanel).not.toHaveBeenCalled();
    rerender({ ...options, intent: null });
    rerender(options);
    expect(options.openPanel).toHaveBeenCalledExactlyOnceWith(intent);
    expect(options.actions.executeQuickAction).not.toHaveBeenCalled();
  });

  it.each([["fill", "advanced-fill"], ["eyedropper", "eyedropper"]] as const)(
    "%s 도구가 켜져 있으면 다시 꺼지지 않는다", (intent, action) => {
      const options = setup(intent);
      const { rerender } = renderHook(useStudioDrawingIntent, {
        initialProps: { ...options, fillActive: true, eyedropperActive: true },
      });
      expect(options.actions.executeQuickAction).not.toHaveBeenCalled();
      rerender({ ...options, documentKey: "page-b" });
      expect(options.actions.executeQuickAction).toHaveBeenCalledExactlyOnceWith(action);
    },
  );

  it.each(["lasso", "rect", "circle"] as const)("%s 도구를 선택하되 래스터 복제는 첫 조작까지 미룬다", intent => {
    const options = setup(intent);
    renderHook(useStudioDrawingIntent, { initialProps: options, reactStrictMode: true });
    expect(options.actions.activatePixelSelectionToolFromInspector).toHaveBeenCalledExactlyOnceWith(intent, "launch");
    expect(options.actions.activatePrimaryCanvasTool).not.toHaveBeenCalled();
  });

  it("화면 이동은 픽셀 도구를 해제하며 확대창은 그리기 상태를 그대로 둔다", () => {
    const options = setup("hand");
    const { rerender } = renderHook(useStudioDrawingIntent, { initialProps: options });
    expect(options.actions.disarmAllPixelTools).toHaveBeenCalledBefore(options.selectHand);
    expect(options.selectHand).toHaveBeenCalledOnce();
    rerender({ ...options, intent: "zoom" });
    expect(options.showZoom).toHaveBeenCalledOnce();
    expect(options.actions.disarmAllPixelTools).toHaveBeenCalledOnce();
    expect(options.actions.activatePrimaryCanvasTool).not.toHaveBeenCalled();
    rerender({ ...options, intent: "select" });
    expect(options.actions.activatePrimaryCanvasTool).toHaveBeenCalledExactlyOnceWith("select", undefined, false, "launch");
  });
});
