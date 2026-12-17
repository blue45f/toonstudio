// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { signalStudioCanvasHistory, STUDIO_CANVAS_HISTORY_EVENT } from "./studio-canvas-history-feedback";

describe("원고 히스토리 표시의 편집기 범위", () => {
  it("되돌림과 다시 실행을 각각 실행한 편집기에만 알린다", () => {
    const first = document.createElement("div");
    const second = document.createElement("div");
    const local = vi.fn((event: Event) => (event as CustomEvent).detail);
    const other = vi.fn();
    const global = vi.fn();
    first.addEventListener(STUDIO_CANVAS_HISTORY_EVENT, local);
    second.addEventListener(STUDIO_CANVAS_HISTORY_EVENT, other);
    document.addEventListener(STUDIO_CANVAS_HISTORY_EVENT, global);
    try {
      signalStudioCanvasHistory(first, "undo");
      signalStudioCanvasHistory(first, "redo");
      signalStudioCanvasHistory(null, "redo");
      expect(local.mock.results.map(({ value }) => value)).toEqual(["undo", "redo"]);
      expect(other).not.toHaveBeenCalled();
      expect(global).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener(STUDIO_CANVAS_HISTORY_EVENT, global);
    }
  });
});
