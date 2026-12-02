// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InfiniteScrollFooter } from "@/shared/components/infinite-scroll-footer";
import { useInfiniteScrollSentinel } from "./use-infinite-scroll-sentinel";

interface ObserverInstance {
  readonly callback: IntersectionObserverCallback;
  readonly options?: IntersectionObserverInit;
  readonly observe: ReturnType<typeof vi.fn>;
  readonly disconnect: ReturnType<typeof vi.fn>;
}

function installObserverStub() {
  const instances: ObserverInstance[] = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe = vi.fn();
      disconnect = vi.fn();
      constructor(
        callback: IntersectionObserverCallback,
        options?: IntersectionObserverInit,
      ) {
        instances.push({
          callback,
          options,
          observe: this.observe,
          disconnect: this.disconnect,
        });
      }
    },
  );
  return {
    instances,
    latest: () => {
      const last = instances.at(-1);
      if (!last) throw new Error("IntersectionObserver가 생성되지 않았습니다.");
      return last;
    },
    emit: (isIntersecting: boolean, index?: number) => {
      const target = index === undefined ? instances.at(-1) : instances[index];
      if (!target) throw new Error("IntersectionObserver 인스턴스를 찾지 못했습니다.");
      target.callback(
        [{ isIntersecting } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    },
  };
}

function ListHarness({
  total = 36,
  step = 12,
  isLoading = false,
  disabled = false,
  error = null,
  onLoadSpy,
  cooldownMs = 160,
}: {
  readonly total?: number;
  readonly step?: number;
  readonly isLoading?: boolean;
  readonly disabled?: boolean;
  readonly error?: string | null;
  readonly onLoadSpy?: () => void;
  readonly cooldownMs?: number;
}) {
  const [count, setCount] = useState(Math.min(step, total));
  const hasMore = count < total;
  const { sentinelRef, isEnd, triggerManualLoad } = useInfiniteScrollSentinel({
    hasMore,
    isLoading,
    disabled,
    itemCount: count,
    cooldownMs,
    onLoadMore: () => {
      onLoadSpy?.();
      setCount((prev) => Math.min(total, prev + step));
    },
  });

  return (
    <div>
      <output data-testid="shown-count">{count}</output>
      <InfiniteScrollFooter
        sentinelRef={sentinelRef}
        hasMore={hasMore}
        isLoading={isLoading}
        isEnd={isEnd}
        error={error}
        shownCount={count}
        totalCount={total}
        onLoadMore={triggerManualLoad}
      />
    </div>
  );
}

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("useInfiniteScrollSentinel & InfiniteScrollFooter", () => {
  it("기본 rootMargin(320px 0px)으로 하단 센티넬 교차 시 다음 배치를 자동 로드하고 끝에서 안내를 표시한다", () => {
    const stub = installObserverStub();
    render(<ListHarness total={24} step={12} />);

    expect(screen.getByTestId("shown-count").textContent).toBe("12");
    expect(stub.latest().options?.rootMargin).toBe("320px 0px");
    expect(stub.latest().observe).toHaveBeenCalledTimes(1);

    act(() => {
      stub.emit(true);
    });

    expect(screen.getByTestId("shown-count").textContent).toBe("24");
    expect(screen.getByText("모든 항목을 확인했어요")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /더 불러오기/ })).toBeNull();
    expect(stub.latest().disconnect).toHaveBeenCalled();
  });

  it("같은 교차 구간에서 중복 콜백이 연속 발생해도 1회만 로드하고, 이탈 후 재진입 시 다음 배치를 로드한다", () => {
    vi.useFakeTimers();
    const stub = installObserverStub();
    const onLoadMore = vi.fn();

    function Controlled({ count }: { readonly count: number }) {
      const { sentinelRef } = useInfiniteScrollSentinel({
        hasMore: true,
        itemCount: count,
        cooldownMs: 160,
        onLoadMore,
      });
      return <div ref={sentinelRef} data-testid="sentinel" />;
    }

    render(<Controlled count={12} />);

    act(() => {
      stub.emit(true);
      stub.emit(true);
      stub.emit(true);
    });
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    // 센티넬이 화면 밖으로 밀려난 뒤 다시 진입하면 쿨다운 없이 즉시 다음 배치 로드
    act(() => {
      stub.emit(false);
      stub.emit(true);
    });
    expect(onLoadMore).toHaveBeenCalledTimes(2);
  });

  it("로딩 중·비활성화 상태에서는 교차가 발생해도 중복 호출하지 않고 언마운트 시 옵저버를 정리한다", () => {
    const stub = installObserverStub();
    const onLoadSpy = vi.fn();

    const { rerender, unmount } = render(
      <ListHarness total={36} step={12} isLoading={false} onLoadSpy={onLoadSpy} />,
    );
    const firstObserver = stub.latest();

    rerender(<ListHarness total={36} step={12} isLoading onLoadSpy={onLoadSpy} />);
    expect(firstObserver.disconnect).toHaveBeenCalled();
    expect(screen.getByTestId("infinite-scroll-loading-pill")).toBeTruthy();

    act(() => {
      stub.emit(true, 0);
    });
    expect(onLoadSpy).not.toHaveBeenCalled();

    rerender(<ListHarness total={36} step={12} disabled onLoadSpy={onLoadSpy} />);
    act(() => {
      stub.emit(true, 0);
    });
    expect(onLoadSpy).not.toHaveBeenCalled();

    unmount();
    expect(firstObserver.disconnect).toHaveBeenCalled();
  });

  it("IntersectionObserver가 없어도 키보드·접근성 폴백 '더 불러오기' 버튼이 44px 이상으로 동작한다", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    render(<ListHarness total={24} step={12} />);

    const fallbackButton = screen.getByRole("button", { name: /더 불러오기/ });
    expect(fallbackButton.className).toContain("min-h-11");
    expect(screen.getByTestId("shown-count").textContent).toBe("12");

    fireEvent.click(fallbackButton);
    expect(screen.getByTestId("shown-count").textContent).toBe("24");
    expect(screen.getByText("모든 항목을 확인했어요")).toBeTruthy();
  });

  it("넓은 화면에서 배치 추가 후 센티넬이 계속 교차 중이면 쿨다운 뒤 옵저버를 재연결한다", () => {
    vi.useFakeTimers();
    const stub = installObserverStub();
    render(<ListHarness total={36} step={12} cooldownMs={120} />);

    expect(stub.instances).toHaveLength(1);
    act(() => {
      stub.emit(true);
    });
    expect(screen.getByTestId("shown-count").textContent).toBe("24");

    act(() => {
      vi.advanceTimersByTime(125);
    });
    expect(stub.instances).toHaveLength(2);

    act(() => {
      stub.emit(true);
    });
    expect(screen.getByTestId("shown-count").textContent).toBe("36");
    expect(screen.getByText("모든 항목을 확인했어요")).toBeTruthy();
  });

  it("오류가 있으면 자동 로드를 멈추고 alert와 재시도 버튼을 표시한다", () => {
    const stub = installObserverStub();
    const onLoadMore = vi.fn();

    function ErrorHarness() {
      const { sentinelRef } = useInfiniteScrollSentinel({
        hasMore: true,
        disabled: true,
        itemCount: 12,
        onLoadMore,
      });
      return (
        <InfiniteScrollFooter
          sentinelRef={sentinelRef}
          hasMore
          error="추가 목록을 불러오지 못했어요."
          onLoadMore={onLoadMore}
        />
      );
    }

    render(<ErrorHarness />);
    expect(stub.instances).toHaveLength(0);
    expect(screen.getByRole("alert").textContent).toContain("추가 목록을 불러오지 못했어요.");
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it("항목이 0개일 때는 목록 끝 안내를 표시하지 않는다", () => {
    render(<ListHarness total={0} step={12} />);
    expect(screen.queryByText("모든 항목을 확인했어요")).toBeNull();
  });
});
