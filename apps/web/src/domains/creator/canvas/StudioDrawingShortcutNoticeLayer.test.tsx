// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioDrawingShortcutNoticeStore } from "../brush/studio-drawing-shortcut-notice-store";
import { StudioDrawingShortcutNoticeLayer } from "./StudioDrawingShortcutNoticeLayer";

afterEach(() => { cleanup(); vi.useRealTimers(); });

function renderLayer() {
  const store = createStudioDrawingShortcutNoticeStore();
  render(
    <StudioDrawingShortcutNoticeLayer canvasOnlyMode={false} drawMode="pen" hasAutosave={false}
      noticeStore={store} quickShapeActive={false} tool="draw" />,
  );
  return store;
}

describe("단축키 안내", () => {
  it("누른 순간 그대로 뜨고(등장 움직임 없음) 유리·넘치는 그림자를 쓰지 않는다", () => {
    const store = renderLayer();
    act(() => { store.publish("펜으로 바꿨어요"); });
    const shown = screen.getByText("펜으로 바꿨어요");
    expect(shown.getAttribute("data-studio-shortcut-notice")).toBe("shown");
    expect(shown.className).not.toMatch(/animate-|backdrop-blur|shadow-lg/u);
    expect(shown.className).toContain("bg-panel");
  });

  it("사라질 때만 150ms 동안 옅어진 뒤 지운다", () => {
    vi.useFakeTimers();
    const store = renderLayer();
    let notice: ReturnType<typeof store.publish> = null;
    act(() => { notice = store.publish("지우개로 바꿨어요"); });
    act(() => { if (notice) store.clear(notice.id); });
    const leaving = screen.getByText("지우개로 바꿨어요");
    expect(leaving.getAttribute("data-studio-shortcut-notice")).toBe("leaving");
    expect(leaving.className).toContain("studio-shortcut-notice-leaving");
    expect(leaving.getAttribute("aria-hidden")).toBe("true");
    act(() => { vi.advanceTimersByTime(160); });
    expect(screen.queryByText("지우개로 바꿨어요")).toBeNull();
  });

  it("다음 안내로 바로 바뀌면 이전 안내를 남기지 않는다", () => {
    const store = renderLayer();
    act(() => { store.publish("펜"); });
    act(() => { store.publish("지우개"); });
    expect(screen.queryByText("펜")).toBeNull();
    expect(screen.getByText("지우개").getAttribute("data-studio-shortcut-notice")).toBe("shown");
  });
});
