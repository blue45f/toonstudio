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
});
