// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { bindStudioCanvasContextRecovery } from "./studio-canvas-context-recovery";

function testLayer() {
  const canvas = document.createElement("canvas");
  const setTransform = vi.fn();
  const getContext = vi.fn(() => ({ setTransform }));
  Object.defineProperty(canvas, "getContext", { value: getContext });
  const batchDraw = vi.fn();
  return {
    canvas, setTransform, getContext, batchDraw,
    getCanvas: () => ({ _canvas: canvas, getPixelRatio: () => 2.625, setPixelRatio: vi.fn() }),
    getNativeCanvasElement: () => canvas,
  };
}

describe("작화 캔버스 컨텍스트 복구", () => {
  it("버블링하지 않는 복구 이벤트에서 해당 레이어의 DPR 변환을 먼저 복원한다", () => {
    const viewport = document.createElement("div");
    const recovered = testLayer();
    const unaffected = testLayer();
    viewport.append(recovered.canvas, unaffected.canvas);
    const dispose = bindStudioCanvasContextRecovery(viewport, () => ({
      getLayers: () => [recovered, unaffected],
    }));
    const lost = new Event("contextlost", { cancelable: true });
    recovered.canvas.dispatchEvent(lost);
    expect(lost.defaultPrevented).toBe(false);
    expect(recovered.batchDraw).not.toHaveBeenCalled();
    recovered.canvas.dispatchEvent(new Event("contextrestored"));
    expect(recovered.getContext).toHaveBeenCalledWith("2d");
    expect(recovered.setTransform).toHaveBeenCalledExactlyOnceWith(2.625, 0, 0, 2.625, 0, 0);
    expect(recovered.batchDraw).toHaveBeenCalledOnce();
    expect(recovered.setTransform.mock.invocationCallOrder[0]).toBeLessThan(recovered.batchDraw.mock.invocationCallOrder[0]);
    expect(unaffected.batchDraw).not.toHaveBeenCalled();
    dispose();
  });

  it("레이어가 교체되면 이전 캔버스·다른 오버레이·정리 이후 이벤트를 무시한다", () => {
    const viewport = document.createElement("div");
    const before = testLayer();
    const after = testLayer();
    const overlay = document.createElement("canvas");
    viewport.append(before.canvas, overlay);
    let layer = before;
    const dispose = bindStudioCanvasContextRecovery(viewport, () => ({ getLayers: () => [layer] }));
    viewport.append(after.canvas);
    layer = after;
    before.canvas.dispatchEvent(new Event("contextrestored"));
    overlay.dispatchEvent(new Event("contextrestored"));
    after.canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(before.batchDraw).not.toHaveBeenCalled();
    expect(after.batchDraw).not.toHaveBeenCalled();
    after.canvas.dispatchEvent(new Event("contextrestored"));
    expect(after.batchDraw).toHaveBeenCalledOnce();
    dispose();
    after.canvas.dispatchEvent(new Event("contextrestored"));
    expect(after.batchDraw).toHaveBeenCalledOnce();
  });
  it("모바일이 백그라운드에서 복귀하면 현재 레이어의 DPR과 그리기를 복구한다", () => {
    const viewport = document.createElement("div");
    const old = testLayer();
    const current = testLayer();
    const outside = testLayer();
    viewport.append(old.canvas, current.canvas);
    const overlay = document.createElement("canvas");
    viewport.append(overlay);
    const original = Object.getOwnPropertyDescriptor(document, "visibilityState");
    let state: DocumentVisibilityState = "visible";
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    let layers = [old];
    const dispose = bindStudioCanvasContextRecovery(viewport, () => ({ getLayers: () => layers }));
    try {
      document.dispatchEvent(new Event("visibilitychange"));
      expect(old.batchDraw).not.toHaveBeenCalled();
      state = "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
      expect(old.batchDraw).not.toHaveBeenCalled();
      layers = [current, outside];
      state = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
      expect(current.setTransform).toHaveBeenCalledExactlyOnceWith(2.625, 0, 0, 2.625, 0, 0);
      expect(current.batchDraw).toHaveBeenCalledOnce();
      expect(current.setTransform.mock.invocationCallOrder[0]).toBeLessThan(current.batchDraw.mock.invocationCallOrder[0]);
      expect(old.batchDraw).not.toHaveBeenCalled();
      expect(outside.batchDraw).not.toHaveBeenCalled();
      document.dispatchEvent(new Event("visibilitychange"));
      expect(current.batchDraw).toHaveBeenCalledOnce();
    } finally {
      dispose();
      if (original) Object.defineProperty(document, "visibilityState", original);
      else Reflect.deleteProperty(document, "visibilityState");
    }
  });

  it("뒤로 가기 캐시 복원만 다시 그리며 해제 후에는 반응하지 않는다", () => {
    const viewport = document.createElement("div");
    const layer = testLayer();
    viewport.append(layer.canvas);
    const dispose = bindStudioCanvasContextRecovery(viewport, () => ({ getLayers: () => [layer] }));
    const show = (persisted: boolean) => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted }));
    try {
      show(false);
      expect(layer.batchDraw).not.toHaveBeenCalled();
      show(true);
      expect(layer.setTransform).toHaveBeenCalledExactlyOnceWith(2.625, 0, 0, 2.625, 0, 0);
      expect(layer.batchDraw).toHaveBeenCalledOnce();
    } finally {
      dispose();
    }
    show(true);
    expect(layer.batchDraw).toHaveBeenCalledOnce();
  });

});
