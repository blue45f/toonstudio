// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { mountInkPreview } from "./studio-ink-preview";

function setup() {
  const area = document.createElement("div");
  const canvas = document.createElement("canvas");
  const lineTo = vi.fn();
  const clearRect = vi.fn();
  const ctx = { setTransform: vi.fn(), clearRect, lineTo, moveTo: vi.fn(), stroke: vi.fn(), beginPath: vi.fn() };
  vi.spyOn(area, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 200));
  vi.spyOn(canvas, "getContext").mockImplementation(((id: string) => (id === "2d" ? ctx : null)) as unknown as typeof canvas.getContext);
  const preview = mountInkPreview(area, canvas);
  const getPredictedEvents = vi.fn(() => [
    { pointerId: 2, timeStamp: 101, clientX: 99, clientY: 100 },
    { pointerId: 1, timeStamp: 108, clientX: 12, clientY: 20 },
    { pointerId: 1, timeStamp: 117, clientX: 16, clientY: 20 },
  ]);
  const event = { pointerId: 1, pointerType: "pen", isTrusted: true, isPrimary: true, buttons: 1,
    clientX: 10, clientY: 20, timeStamp: 100, getPredictedEvents } as unknown as PointerEvent;
  const style = { diameterCss: 4, previewAllowed: true, color: "black" };
  return { event, style, preview, lineTo, clearRect, getPredictedEvents };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("승인 표본 전용 프리뷰", () => {
  it("승인된 펜의 16ms 이내 예측만 표시하고 24ms 뒤 더티 영역만 지운다", () => {
    vi.useFakeTimers();
    const { event, style, preview, lineTo, clearRect } = setup();
    preview.begin("a", event, style, false);
    preview.move("b", event, style, []);
    preview.move("a", event, style, null);
    expect(lineTo).not.toHaveBeenCalled();
    preview.move("a", event, style, []);
    expect(lineTo.mock.calls).toEqual([[12, 20]]);
    vi.advanceTimersByTime(24);
    expect(clearRect.mock.calls).toEqual([[6, 16, 10, 8]]);
    preview.dispose();
  });

  it("위임 경로가 실패해도 같은 획에서 예측을 중복 표시하지 않는다", async () => {
    const updateInkTrailStartPoint = vi.fn(() => { throw new Error("lost"); });
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("navigator", { ink: { requestPresenter: async () => ({ updateInkTrailStartPoint }) } });
    const { event, style, preview, getPredictedEvents } = setup();
    await Promise.resolve();
    preview.begin("a", event, style, true);
    preview.move("a", event, style, []);
    preview.move("a", event, style, []);
    expect(updateInkTrailStartPoint).toHaveBeenCalledOnce();
    expect(getPredictedEvents).not.toHaveBeenCalled();
    preview.dispose();
  });
});
