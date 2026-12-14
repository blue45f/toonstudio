// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Profiler, StrictMode, useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useCatalogInkIndicator } from "./use-catalog-ink-indicator";

function Fixture({ selected = "one", visible = true }: { readonly selected?: string; readonly visible?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const ink = useCatalogInkIndicator(ref, selected, {
    activeSelector: '[aria-selected="true"]', itemSelector: "button", maxInsetPx: 0,
  });
  return <>{visible ? <div ref={ref} role="tablist" aria-label="작품 구간"
    onPointerMove={ink.onPointerMove} onPointerLeave={ink.onPointerLeave}
    onFocusCapture={ink.onFocusCapture} onBlurCapture={ink.onBlurCapture}>
    <button type="button" role="tab" data-item="one" aria-selected={selected === "one"}>첫 구간</button>
    <button type="button" role="tab" data-item="two" aria-selected={selected === "two"}>다음 구간</button>
    <span aria-hidden="true" data-testid="ink" style={ink.style} />
  </div> : null}<button type="button">다른 동작</button></>;
}

function mockLayout() {
  const layout = { secondWidth: 70 };
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const left = this.dataset.item === "two" ? 150 : 100;
    const width = this.dataset.item === "one" ? 50 : this.dataset.item === "two" ? layout.secondWidth : 240;
    return { x: left, y: 0, left, top: 0, right: left + width, bottom: 44, width, height: 44, toJSON: () => ({}) };
  });
  return layout;
}

function mockFrames() {
  let id = 0;
  const frames = new Map<number, FrameRequestCallback>();
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frames.set(++id, callback);
    return id;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((frame) => { frames.delete(frame); });
  return {
    frames,
    flush() {
      const pending = Array.from(frames.values());
      frames.clear();
      for (const callback of pending) callback(0);
    },
  };
}

const initialFonts = Object.getOwnPropertyDescriptor(document, "fonts");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (initialFonts) Object.defineProperty(document, "fonts", initialFonts);
  else Reflect.deleteProperty(document, "fonts");
});

describe("카탈로그 선택 밑줄", () => {
  it("로딩 뒤 같은 선택으로 나타난 탭에도 연결하고 사라진 DOM의 바인딩을 해제한다", async () => {
    mockLayout();
    const { rerender } = render(<Fixture visible={false} />);
    expect(screen.queryByRole("tablist")).toBeNull();
    rerender(<Fixture />);
    const tabs = screen.getByRole("tablist");
    expect(screen.getByTestId("ink").style.getPropertyValue("--ink-w")).toBe("50");
    await waitFor(() => expect(tabs.dataset.inkReady).toBe("true"));
    rerender(<Fixture visible={false} />);
    expect(tabs.hasAttribute("data-ink-ready")).toBe(false);
    rerender(<Fixture selected="two" />);
    expect(screen.getByTestId("ink").style.getPropertyValue("--ink-w")).toBe("70");
  });

  it("처음 선택한 구간과 외부 선택 변경의 실제 너비를 표시한다", () => {
    mockLayout();
    const { rerender } = render(<Fixture />);
    expect(screen.getByTestId("ink").style.getPropertyValue("--ink-w")).toBe("50");
    rerender(<Fixture selected="two" />);
    expect(screen.getByTestId("ink").style.getPropertyValue("--ink-x")).toBe("50px");
    expect(screen.getByTestId("ink").style.getPropertyValue("--ink-w")).toBe("70");
    expect(screen.getByRole("tab", { name: "다음 구간" }).getAttribute("aria-selected")).toBe("true");
  });

  it("포인터·키보드 미리보기는 선택을 바꾸지 않고 이탈하면 선택 위치로 돌아간다", () => {
    mockLayout();
    render(<Fixture />);
    const next = screen.getByRole("tab", { name: "다음 구간" });
    fireEvent.pointerMove(next);
    expect(screen.getByTestId("ink").style.getPropertyValue("--ink-w")).toBe("70");
    expect(next.getAttribute("aria-selected")).toBe("false");
    fireEvent.pointerLeave(screen.getByRole("tablist"));
    expect(screen.getByTestId("ink").style.getPropertyValue("--ink-w")).toBe("50");
    act(() => { next.focus(); });
    fireEvent.pointerLeave(screen.getByRole("tablist"));
    expect(screen.getByTestId("ink").style.getPropertyValue("--ink-w")).toBe("70");
    act(() => { screen.getByRole("button", { name: "다른 동작" }).focus(); });
    expect(screen.getByTestId("ink").style.getPropertyValue("--ink-w")).toBe("50");
  });

  it("크기 변경을 재측정하고 화면을 닫으면 관찰자·이벤트를 정리한다", async () => {
    const layout = mockLayout();
    const disconnect = vi.fn();
    vi.stubGlobal("ResizeObserver", class {
      observe = vi.fn();
      disconnect = disconnect;
    });
    const remove = vi.spyOn(window, "removeEventListener");
    const { unmount } = render(<Fixture selected="two" />);
    const tabs = screen.getByRole("tablist");
    layout.secondWidth = 110;
    fireEvent.resize(window);
    await waitFor(() => expect(screen.getByTestId("ink").style.getPropertyValue("--ink-w")).toBe("110"));
    await waitFor(() => expect(tabs.dataset.inkReady).toBe("true"));
    unmount();
    expect(disconnect).toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith("resize", expect.any(Function));
    expect(tabs.hasAttribute("data-ink-ready")).toBe(false);
  });

  it("같은 프레임의 크기 알림을 합치고 좌표가 같으면 다시 렌더링하지 않는다", () => {
    const layout = mockLayout();
    const frames = mockFrames();
    let notifyResize: () => void = () => undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { notifyResize = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
    });
    const rendered = vi.fn();
    render(<Profiler id="ink" onRender={rendered}><Fixture selected="two" /></Profiler>);
    act(() => { frames.flush(); });
    const measure = vi.mocked(HTMLElement.prototype.getBoundingClientRect);
    measure.mockClear();
    rendered.mockClear();

    fireEvent.resize(window);
    notifyResize();
    fireEvent.resize(window);
    expect(frames.frames.size).toBe(1);
    expect(measure).not.toHaveBeenCalled();
    act(() => { frames.flush(); });
    expect(measure).toHaveBeenCalledTimes(2);
    expect(rendered).not.toHaveBeenCalled();
    expect(screen.getByTestId("ink").style.getPropertyValue("--ink-w")).toBe("70");

    layout.secondWidth = 110;
    notifyResize();
    act(() => { frames.flush(); });
    expect(screen.getByTestId("ink").style.getPropertyValue("--ink-w")).toBe("110");
    expect(rendered).toHaveBeenCalledTimes(1);
  });

  it("폰트 완료를 예약된 크기 갱신에 합치고 닫힌 화면의 예약은 취소한다", async () => {
    const layout = mockLayout();
    const frames = mockFrames();
    let finishFonts: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => { finishFonts = resolve; });
    Object.defineProperty(document, "fonts", { configurable: true, value: { status: "loading", ready } });
    const { unmount } = render(<Fixture selected="two" />);
    act(() => { frames.flush(); });
    const measure = vi.mocked(HTMLElement.prototype.getBoundingClientRect);
    measure.mockClear();
    layout.secondWidth = 110;
    fireEvent.resize(window);
    await act(async () => { finishFonts?.(); await ready; });
    expect(frames.frames.size).toBe(1);
    act(() => { frames.flush(); });
    expect(measure).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("ink").style.getPropertyValue("--ink-w")).toBe("110");

    measure.mockClear();
    fireEvent.resize(window);
    expect(frames.frames.size).toBe(1);
    unmount();
    expect(frames.frames.size).toBe(0);
    act(() => { frames.flush(); });
    expect(measure).not.toHaveBeenCalled();
  });

  it("StrictMode 재연결 뒤에도 같은 좌표를 발행하지 않고 선택·표시 변경을 반영한다", () => {
    mockLayout();
    const frames = mockFrames();
    const observers = new Set<() => void>();
    vi.stubGlobal("ResizeObserver", class {
      observe = vi.fn();
      disconnect: () => void;
      constructor(callback: () => void) {
        observers.add(callback);
        this.disconnect = () => { observers.delete(callback); };
      }
    });
    const rendered = vi.fn();
    const fixture = (selected: string, visible = true) => <StrictMode>
      <Profiler id="ink" onRender={rendered}><Fixture selected={selected} visible={visible} /></Profiler>
    </StrictMode>;
    const { rerender } = render(fixture("one"));
    act(() => { frames.flush(); });
    expect(observers.size).toBe(1);
    expect(screen.getByTestId("ink").style.getPropertyValue("--ink-w")).toBe("50");
    rendered.mockClear();
    for (const notify of observers) notify();
    act(() => { frames.flush(); });
    expect(rendered).not.toHaveBeenCalled();

    rerender(fixture("two"));
    expect(screen.getByTestId("ink").style.getPropertyValue("--ink-w")).toBe("70");
    rerender(fixture("two", false));
    expect(observers.size).toBe(0);
    expect(frames.frames.size).toBe(0);
    rerender(fixture("two"));
    act(() => { frames.flush(); });
    expect(observers.size).toBe(1);
    expect(screen.getByTestId("ink").style.getPropertyValue("--ink-w")).toBe("70");
    expect(screen.getByRole("tablist").dataset.inkReady).toBe("true");
  });
});
