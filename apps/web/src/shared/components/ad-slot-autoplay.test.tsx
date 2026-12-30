// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCarouselAutoplay } from "./use-carousel-autoplay";

import type { UseEmblaCarouselType } from "embla-carousel-react";

function createFakeEmbla() {
  const listeners = new Map<string, Set<() => void>>();
  const scrollNext = vi.fn();
  const api = {
    scrollNext,
    on: vi.fn((event: string, cb: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(cb);
    }),
    off: vi.fn((event: string, cb: () => void) => {
      listeners.get(event)?.delete(cb);
    }),
    emit: (event: string) => {
      listeners.get(event)?.forEach((cb) => cb());
    },
  };
  return { api, scrollNext };
}

function Harness({
  emblaApi,
  enabled,
  delayMs = 5200,
}: {
  emblaApi: UseEmblaCarouselType[1];
  enabled: boolean;
  delayMs?: number;
}) {
  const handlers = useCarouselAutoplay(emblaApi, enabled, delayMs);
  return (
    <aside data-testid="carousel" {...handlers}>
      <button type="button">첫째</button>
      <button type="button">둘째</button>
    </aside>
  );
}

let reduceMotionMatches = false;
let mediaListeners = new Set<(event: MediaQueryListEvent) => void>();

beforeEach(() => {
  vi.useFakeTimers();
  reduceMotionMatches = false;
  mediaListeners = new Set();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn(() => ({
      get matches() {
        return reduceMotionMatches;
      },
      addEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => mediaListeners.add(cb),
      removeEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => mediaListeners.delete(cb),
    })),
  });
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibilityState,
  });
});

let visibilityState: DocumentVisibilityState = "visible";

afterEach(() => {
  cleanup();
  visibilityState = "visible";
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useCarouselAutoplay", () => {
  it("활성 상태에서는 5.2초마다 다음 슬라이드로 넘어가고 언마운트 시 정리한다", () => {
    const { api, scrollNext } = createFakeEmbla();
    const { unmount } = render(
      <Harness emblaApi={api as unknown as UseEmblaCarouselType[1]} enabled />,
    );

    act(() => vi.advanceTimersByTime(5199));
    expect(scrollNext).toHaveBeenCalledTimes(0);

    act(() => vi.advanceTimersByTime(1));
    expect(scrollNext).toHaveBeenCalledTimes(1);

    act(() => vi.advanceTimersByTime(5200));
    expect(scrollNext).toHaveBeenCalledTimes(2);

    unmount();
    act(() => vi.advanceTimersByTime(10_400));
    expect(scrollNext).toHaveBeenCalledTimes(2);
    expect(api.off).toHaveBeenCalledWith("select", expect.any(Function));
  });

  it("마우스 호버·내부 포커스·문서 비가시 상태에서는 멈췄다가 해제 후 재개한다", () => {
    const { api, scrollNext } = createFakeEmbla();
    render(<Harness emblaApi={api as unknown as UseEmblaCarouselType[1]} enabled />);
    const container = screen.getByTestId("carousel");
    const [first, second] = screen.getAllByRole("button");

    fireEvent.mouseEnter(container);
    act(() => vi.advanceTimersByTime(10_400));
    expect(scrollNext).toHaveBeenCalledTimes(0);

    fireEvent.mouseLeave(container);
    act(() => vi.advanceTimersByTime(5200));
    expect(scrollNext).toHaveBeenCalledTimes(1);

    fireEvent.focus(first!);
    act(() => vi.advanceTimersByTime(10_400));
    expect(scrollNext).toHaveBeenCalledTimes(1);

    // 같은 캐러셀 내부 버튼으로 포커스가 이동해도 멈춘 상태를 유지한다.
    fireEvent.blur(first!, { relatedTarget: second });
    act(() => vi.advanceTimersByTime(5200));
    expect(scrollNext).toHaveBeenCalledTimes(1);

    fireEvent.blur(second!, { relatedTarget: document.body });
    act(() => vi.advanceTimersByTime(5200));
    expect(scrollNext).toHaveBeenCalledTimes(2);

    act(() => {
      visibilityState = "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
    });
    act(() => vi.advanceTimersByTime(10_400));
    expect(scrollNext).toHaveBeenCalledTimes(2);

    act(() => {
      visibilityState = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
    });
    act(() => vi.advanceTimersByTime(5200));
    expect(scrollNext).toHaveBeenCalledTimes(3);
  });

  it("prefers-reduced-motion: reduce에서는 자동 전환하지 않는다", () => {
    reduceMotionMatches = true;
    const { api, scrollNext } = createFakeEmbla();
    render(<Harness emblaApi={api as unknown as UseEmblaCarouselType[1]} enabled />);

    act(() => vi.advanceTimersByTime(20_000));
    expect(scrollNext).not.toHaveBeenCalled();
  });

  it("수동 select 이벤트가 오면 타이머를 처음부터 다시 계산한다", () => {
    const { api, scrollNext } = createFakeEmbla();
    render(<Harness emblaApi={api as unknown as UseEmblaCarouselType[1]} enabled />);

    act(() => vi.advanceTimersByTime(4000));
    act(() => api.emit("select"));
    act(() => vi.advanceTimersByTime(4000));
    expect(scrollNext).toHaveBeenCalledTimes(0);

    act(() => vi.advanceTimersByTime(1200));
    expect(scrollNext).toHaveBeenCalledTimes(1);
  });

  it("모바일 pointerDown 중에는 멈추고 pointerUp·settle·reInit 이후 재개하며 해제 시 구독을 정리한다", () => {
    const { api, scrollNext } = createFakeEmbla();
    const { unmount } = render(
      <Harness emblaApi={api as unknown as UseEmblaCarouselType[1]} enabled />,
    );

    act(() => api.emit("pointerDown"));
    act(() => vi.advanceTimersByTime(10_400));
    expect(scrollNext).toHaveBeenCalledTimes(0);

    act(() => api.emit("pointerUp"));
    act(() => vi.advanceTimersByTime(5200));
    expect(scrollNext).toHaveBeenCalledTimes(1);

    act(() => api.emit("pointerDown"));
    act(() => vi.advanceTimersByTime(10_400));
    expect(scrollNext).toHaveBeenCalledTimes(1);

    act(() => api.emit("settle"));
    act(() => vi.advanceTimersByTime(5200));
    expect(scrollNext).toHaveBeenCalledTimes(2);

    act(() => api.emit("reInit"));
    act(() => vi.advanceTimersByTime(5200));
    expect(scrollNext).toHaveBeenCalledTimes(3);

    unmount();
    for (const evt of ["select", "pointerDown", "pointerUp", "settle", "reInit"]) {
      expect(api.off).toHaveBeenCalledWith(evt, expect.any(Function));
    }
  });

  it("드래그와 호버·포커스·비가시 상태가 겹쳐도 손을 떼기 전에는 다시 시작하지 않는다", () => {
    const { api, scrollNext } = createFakeEmbla();
    render(<Harness emblaApi={api as unknown as UseEmblaCarouselType[1]} enabled />);
    const container = screen.getByTestId("carousel");
    const first = screen.getAllByRole("button")[0]!;

    // Hover begins before pointerDown; the pointer subscription must remain active.
    fireEvent.mouseEnter(container);
    act(() => api.emit("pointerDown"));
    fireEvent.focus(first);
    fireEvent.mouseLeave(container);
    fireEvent.blur(first, { relatedTarget: document.body });
    act(() => vi.advanceTimersByTime(10_400));
    expect(scrollNext).not.toHaveBeenCalled();

    act(() => {
      visibilityState = "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
    });
    act(() => {
      visibilityState = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
    });
    act(() => vi.advanceTimersByTime(10_400));
    expect(scrollNext).not.toHaveBeenCalled();

    act(() => api.emit("pointerUp"));
    act(() => vi.advanceTimersByTime(5199));
    expect(scrollNext).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(scrollNext).toHaveBeenCalledTimes(1);
  });

  it("prefers-reduced-motion 실시간 변경 이벤트에 맞춰 멈추고 다시 시작한다", () => {
    const { api, scrollNext } = createFakeEmbla();
    render(<Harness emblaApi={api as unknown as UseEmblaCarouselType[1]} enabled />);

    act(() => {
      reduceMotionMatches = true;
      mediaListeners.forEach((cb) => cb({ matches: true } as MediaQueryListEvent));
    });
    act(() => vi.advanceTimersByTime(10_400));
    expect(scrollNext).toHaveBeenCalledTimes(0);

    act(() => {
      reduceMotionMatches = false;
      mediaListeners.forEach((cb) => cb({ matches: false } as MediaQueryListEvent));
    });
    act(() => vi.advanceTimersByTime(5200));
    expect(scrollNext).toHaveBeenCalledTimes(1);
  });

  it("matchMedia 미지원·emblaApi 없음·delayMs<=0에서도 예외 없이 동작한다", () => {
    Object.defineProperty(window, "matchMedia", { configurable: true, value: undefined });
    const { rerender } = render(<Harness emblaApi={undefined} enabled />);
    act(() => vi.advanceTimersByTime(10_400));

    const { api, scrollNext } = createFakeEmbla();
    rerender(<Harness emblaApi={api as unknown as UseEmblaCarouselType[1]} enabled delayMs={0} />);
    act(() => vi.advanceTimersByTime(10_400));
    expect(scrollNext).toHaveBeenCalledTimes(0);

    rerender(<Harness emblaApi={api as unknown as UseEmblaCarouselType[1]} enabled delayMs={5200} />);
    act(() => vi.advanceTimersByTime(5200));
    expect(scrollNext).toHaveBeenCalledTimes(1);
  });
});
