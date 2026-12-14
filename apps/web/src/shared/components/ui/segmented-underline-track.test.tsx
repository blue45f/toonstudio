// @vitest-environment jsdom
import { useRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useUnderlineTrack } from "./segmented-underline-track";

interface TrackLayout {
  direction?: "ltr" | "rtl";
  width?: number;
  contentWidth?: number;
  activeOffset?: number;
  onRead?: () => void;
  onBoxRead?: () => void;
}

function box(left: number, width: number): DOMRect {
  return { x: left, y: 0, left, top: 0, right: left + width, bottom: 44, width, height: 44, toJSON: () => ({}) };
}

/** jsdom에서는 명시한 너비, 또는 탭 한 글자 = 10px로 가로 배치를 재현한다. */
function Track({ initial, layout = {} }: { readonly initial: string; readonly layout?: TrackLayout }) {
  const ref = useRef<HTMLDivElement>(null);
  const [label, setLabel] = useState(initial);
  useUnderlineTrack(ref, '[aria-selected="true"]', "a");
  return (
    <>
      <div
        ref={(node) => {
          ref.current = node;
          if (!node) return;
          Object.defineProperty(node, "clientWidth", { configurable: true, get: () => {
            layout.onRead?.();
            return layout.width ?? 100;
          } });
          Object.defineProperty(node, "scrollWidth", { configurable: true, get: () => {
            layout.onRead?.();
            return layout.contentWidth ?? (node.textContent?.length ?? 0) * 10;
          } });
          node.getBoundingClientRect = () => {
            layout.onBoxRead?.();
            return box(20, layout.width ?? 100);
          };
          node.scrollTop = 73;
        }}
        data-testid="track"
        role="tablist"
        style={{ direction: layout.direction }}
      >
        <button ref={(node) => {
          if (!node) return;
          node.getBoundingClientRect = () => {
            layout.onBoxRead?.();
            return box(20 + (layout.activeOffset ?? 0) - (ref.current?.scrollLeft ?? 0), 50);
          };
        }} type="button" role="tab" aria-selected="true">{label}</button>
      </div>
      <button type="button" onClick={() => setLabel(`${label} 12345678901234567890`)}>grow</button>
    </>
  );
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

function mockResize() {
  const callbacks: Array<() => void> = [];
  const disconnect = vi.fn();
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { callbacks.push(callback); }
    observe = vi.fn();
    disconnect = disconnect;
  });
  return { disconnect, notify: () => callbacks.forEach((callback) => callback()) };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("밑줄 탭 줄의 넘침 흐림", () => {
  it("줄 크기가 그대로여도 탭 글자(개수 배지 등)가 늘면 끝 흐림을 다시 잰다", async () => {
    const frames = mockFrames();
    render(<Track initial="전체" />);
    const track = screen.getByTestId("track");
    expect(track.dataset.fadeEnd).toBe("false");
    await act(async () => { screen.getByRole("button", { name: "grow" }).click(); });
    // MutationObserver가 예약한 다음 프레임에 글자 폭을 반영한다.
    act(() => { frames.flush(); });
    expect(track.dataset.fadeEnd).toBe("true");
    expect(track.dataset.fadeStart).toBe("false");
  });

  it("넘치지 않는 줄은 항목 위치를 재거나 스크롤하지 않는다", () => {
    const onRead = vi.fn();
    const onBoxRead = vi.fn();
    render(<Track initial="전체" layout={{ onRead, onBoxRead }} />);
    const track = screen.getByTestId("track");
    expect(onRead).toHaveBeenCalledTimes(2);
    expect(onBoxRead).not.toHaveBeenCalled();
    expect(track.scrollLeft).toBe(0);
    expect(track.dataset.fadeStart).toBe("false");
    expect(track.dataset.fadeEnd).toBe("false");
  });

  it("잘린 활성 항목만 가로로 보이게 하고 세로 위치와 기존 초점을 유지한다", () => {
    render(<button type="button">기존 초점</button>);
    const focused = screen.getByRole("button", { name: "기존 초점" });
    focused.focus();
    const onRead = vi.fn();
    const onBoxRead = vi.fn();
    render(<Track initial="전체" layout={{ contentWidth: 400, activeOffset: 280, onRead, onBoxRead }} />);
    const track = screen.getByTestId("track");
    expect(track.scrollLeft).toBe(255);
    expect(track.scrollTop).toBe(73);
    expect(document.activeElement).toBe(focused);
    expect(track.dataset.fadeStart).toBe("true");
    expect(track.dataset.fadeEnd).toBe("true");
    expect(onRead).toHaveBeenCalledTimes(2);
    expect(onBoxRead).toHaveBeenCalledTimes(2);
  });

  it.each([
    { activeOffset: -200, left: -225, fadeStart: "true" },
    { activeOffset: -280, left: -300, fadeStart: "false" },
  ])("RTL에서 가려진 활성 항목을 음수 위치 $left 에 드러낸다", ({ activeOffset, left, fadeStart }) => {
    const focused = document.activeElement;
    const onRead = vi.fn();
    render(<Track initial="현재 항목" layout={{ direction: "rtl", contentWidth: 400, activeOffset, onRead }} />);
    const track = screen.getByTestId("track");
    expect(onRead).toHaveBeenCalledTimes(2);
    const activeBox = screen.getByRole("tab").getBoundingClientRect();
    const trackBox = track.getBoundingClientRect();
    expect(track.scrollLeft).toBe(left);
    expect(activeBox.left).toBeGreaterThanOrEqual(trackBox.left);
    expect(activeBox.right).toBeLessThanOrEqual(trackBox.right);
    expect(track.dataset.fadeStart).toBe(fadeStart);
    expect(track.dataset.fadeEnd).toBe("true");
    expect(track.scrollTop).toBe(73);
    expect(document.activeElement).toBe(focused);
  });

  it("RTL 스크롤의 양 끝과 중간에서 잘린 물리적 좌우만 흐리게 한다", () => {
    const frames = mockFrames();
    const onRead = vi.fn();
    render(<Track initial="현재 항목" layout={{ direction: "rtl", contentWidth: 400, activeOffset: 50, onRead }} />);
    const track = screen.getByTestId("track");
    expect(onRead).toHaveBeenCalledTimes(2);
    expect(track.scrollLeft).toBe(0);
    expect(track.dataset.fadeStart).toBe("true");
    expect(track.dataset.fadeEnd).toBe("false");
    track.scrollLeft = -300;
    fireEvent.scroll(track);
    act(() => { frames.flush(); });
    expect(track.scrollLeft).toBe(-300);
    expect(track.dataset.fadeStart).toBe("false");
    expect(track.dataset.fadeEnd).toBe("true");
    track.scrollLeft = -150;
    fireEvent.scroll(track);
    act(() => { frames.flush(); });
    expect(track.scrollLeft).toBe(-150);
    expect(track.dataset.fadeStart).toBe("true");
    expect(track.dataset.fadeEnd).toBe("true");
    expect(onRead).toHaveBeenCalledTimes(6);
  });

  it("스크롤·크기·글자 변경이 이어져도 프레임마다 한 번만 재고 해제 뒤에는 갱신하지 않는다", async () => {
    const frames = mockFrames();
    const resize = mockResize();
    const onRead = vi.fn();
    const layout: TrackLayout = { contentWidth: 100, onRead };
    const { unmount } = render(<Track initial="전체" layout={layout} />);
    const track = screen.getByTestId("track");
    onRead.mockClear();
    // 폰트·배지로 항목 폭이 바뀌고 같은 프레임에 여러 알림이 오는 경우.
    layout.contentWidth = 300;
    fireEvent.scroll(track);
    resize.notify();
    await act(async () => { screen.getByRole("button", { name: "grow" }).click(); });
    expect(frames.frames.size).toBe(1);
    expect(onRead).not.toHaveBeenCalled();
    act(() => { frames.flush(); });
    expect(onRead).toHaveBeenCalledTimes(2);
    expect(track.dataset.fadeEnd).toBe("true");

    onRead.mockClear();
    resize.notify();
    expect(frames.frames.size).toBe(1);
    unmount();
    expect(frames.frames.size).toBe(0);
    expect(resize.disconnect).toHaveBeenCalled();
    resize.notify();
    act(() => { frames.flush(); });
    expect(onRead).not.toHaveBeenCalled();
    expect(frames.frames.size).toBe(0);
  });
});
