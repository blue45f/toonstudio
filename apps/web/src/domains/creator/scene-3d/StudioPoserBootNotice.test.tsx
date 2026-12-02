// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRef } from "react";

import { StudioPoserBootNotice } from "./StudioPoserBootNotice";

import { useI18n } from "@/shared/lib/i18n";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

function renderNotice(options: { readonly initialState?: string; readonly withBadge?: boolean } = {}) {
  const { initialState = "initializing", withBadge = true } = options;
  const onRetry = vi.fn();
  const onReturnToStudio = vi.fn();
  let badgeEl: HTMLSpanElement | null = null;
  function Harness() {
    const ref = useRef<HTMLDivElement | null>(null);
    return (
      <div ref={ref} data-testid="panel-wrap">
        {withBadge ? (
          <span
            ref={(el) => { badgeEl = el; }}
            data-testid="studio-poser-engine-status"
            data-engine-state={initialState}
          />
        ) : null}
        <StudioPoserBootNotice panelRef={ref} onRetry={onRetry} onReturnToStudio={onReturnToStudio} />
      </div>
    );
  }
  render(<Harness />);
  return {
    onRetry,
    onReturnToStudio,
    get badge() { return badgeEl; },
  };
}

describe("StudioPoserBootNotice", () => {
  it("준비 중에는 경과 시간에 따라 단계 문구를 바꾼다", async () => {
    vi.useFakeTimers();
    renderNotice();
    expect(screen.getByText("데생 인형을 불러오고 있어요.")).toBeTruthy();
    expect(screen.queryByText("오래 걸리고 있어요. 그래픽 초기화가 멈췄을 수 있어요.")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(2_600); });
    expect(screen.getByText("3D 장면을 준비하고 있어요.")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(2_500); });
    expect(screen.getByText("조금만 더 기다려 주세요 — 곧 열려요.")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(screen.getByText("오래 걸리고 있어요. 그래픽 초기화가 멈췄을 수 있어요.")).toBeTruthy();
    expect(screen.getByTestId("studio-poser-boot-retry")).toBeTruthy();
    expect(screen.getByTestId("studio-poser-boot-return-studio")).toBeTruthy();
  });

  it("10초가 넘으면 다시 준비하기·돌아가기가 동작한다", async () => {
    vi.useFakeTimers();
    const { onRetry, onReturnToStudio } = renderNotice();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_100); });
    fireEvent.click(screen.getByTestId("studio-poser-boot-retry"));
    expect(onRetry).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId("studio-poser-boot-return-studio"));
    expect(onReturnToStudio).toHaveBeenCalledOnce();
  });

  it("엔진이 준비되면 안내가 사라진다", async () => {
    const { badge } = renderNotice();
    expect(screen.getByTestId("studio-poser-boot-notice")).toBeTruthy();
    act(() => { badge?.setAttribute("data-engine-state", "ready"); });
    await waitFor(() => expect(screen.queryByTestId("studio-poser-boot-notice")).toBeNull());
  });

  it("오류 상태에서는 패널의 오류 화면에 맡기고 안내가 사라진다", async () => {
    const { badge } = renderNotice();
    act(() => { badge?.setAttribute("data-engine-state", "error"); });
    await waitFor(() => expect(screen.queryByTestId("studio-poser-boot-notice")).toBeNull());
  });

  it("배지가 없으면 준비 중으로 취급하고, 배지가 ready로 나타나면 사라진다", async () => {
    renderNotice({ withBadge: false });
    expect(screen.getByTestId("studio-poser-boot-notice")).toBeTruthy();
    const wrap = screen.getByTestId("panel-wrap");
    act(() => {
      const badge = document.createElement("span");
      badge.setAttribute("data-testid", "studio-poser-engine-status");
      badge.setAttribute("data-engine-state", "ready");
      wrap.appendChild(badge);
    });
    await waitFor(() => expect(screen.queryByTestId("studio-poser-boot-notice")).toBeNull());
  });
});
