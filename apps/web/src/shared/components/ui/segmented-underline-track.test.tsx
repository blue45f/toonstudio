// @vitest-environment jsdom
import { useRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useUnderlineTrack } from "./segmented-underline-track";

/** jsdom에는 배치가 없어 줄의 넘침 폭을 글자 수로 흉내 낸다(탭 한 글자 = 10px, 줄 폭 100px). */
function Track({ initial, onMeasure }: { readonly initial: string; readonly onMeasure?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [label, setLabel] = useState(initial);
  useUnderlineTrack(ref, '[aria-selected="true"]', "a");
  return (
    <>
      <div
        ref={(node) => {
          ref.current = node;
          if (!node) return;
          Object.defineProperty(node, "clientWidth", { configurable: true, get: () => 100 });
          Object.defineProperty(node, "scrollWidth", { configurable: true, get: () => {
            onMeasure?.();
            return (node.textContent?.length ?? 0) * 10;
          } });
        }}
        data-testid="track"
        role="tablist"
      >
        <button type="button" role="tab" aria-selected="true">{label}</button>
      </div>
      <button type="button" onClick={() => setLabel(`${label} 12345678901234567890`)}>grow</button>
    </>
  );
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("밑줄 탭 줄의 넘침 흐림", () => {
  it("줄 크기가 그대로여도 탭 글자(개수 배지 등)가 늘면 끝 흐림을 다시 잰다", async () => {
    render(<Track initial="전체" />);
    const track = screen.getByTestId("track");
    expect(track.dataset.fadeEnd).toBe("false");
    await act(async () => {
      screen.getByRole("button", { name: "grow" }).click();
    });
    await waitFor(() => expect(track.dataset.fadeEnd).toBe("true"));
    expect(track.dataset.fadeStart).toBe("false");
  });

  it("스크롤·크기·글자 변경이 겹쳐도 한 프레임에 한 번 측정하고 제거 뒤에는 읽지 않는다", async () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 0;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frames.set(++nextFrame, callback);
      return nextFrame;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((frame) => { frames.delete(frame); });
    const resizeCallbacks: (() => void)[] = [];
    vi.stubGlobal("ResizeObserver", class implements ResizeObserver {
      constructor(callback: ResizeObserverCallback) { resizeCallbacks.push(() => callback([], this)); }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    });
    const measure = vi.fn();
    const { unmount } = render(<Track initial="전체" onMeasure={measure} />);
    const track = screen.getByTestId("track");
    measure.mockClear();
    await act(async () => {
      screen.getByRole("button", { name: "grow" }).click();
      fireEvent.scroll(track);
      for (const resize of resizeCallbacks) resize();
    });
    expect(measure).not.toHaveBeenCalled();
    act(() => {
      const pending = Array.from(frames.values());
      frames.clear();
      for (const callback of pending) callback(16);
    });
    expect(measure).toHaveBeenCalledTimes(1);
    expect(track.dataset.fadeEnd).toBe("true");
    track.scrollLeft = 100;
    fireEvent.scroll(track);
    unmount();
    expect(frames.size).toBe(0);
    expect(measure).toHaveBeenCalledTimes(1);
  });
});
