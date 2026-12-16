// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioProject, readStudioProjectLibrary } from "../project/project-library-store";
import { StudioFirstActionStartSurface } from "./StudioFirstActionStartSurface";
import {
  getInflightFirstActionCountForTests,
  resetFirstActionRequestCacheForTests,
} from "./studio-first-action-port";

describe("StudioFirstActionStartSurface (첫 3초 시작 표면)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetFirstActionRequestCacheForTests();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("로딩·빈 상태·실패 상태(복구 버튼 포함)와 최근 작업 1클릭 이어그리기를 명확히 구분한다", () => {
    const retrySpy = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <StudioFirstActionStartSurface locale="ko" recent={{ status: "loading" }} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("status").textContent).toContain("최근 작업을 불러오고");

    rerender(
      <MemoryRouter>
        <StudioFirstActionStartSurface locale="ko" recent={{ status: "empty" }} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/원하는 포맷을 고르면/)).toBeTruthy();

    rerender(
      <MemoryRouter>
        <StudioFirstActionStartSurface
          locale="ko"
          recent={{ status: "failed", message: "최근 목록을 읽지 못했어요" }}
          onRetryRecent={retrySpy}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    expect(retrySpy).toHaveBeenCalledTimes(1);

    rerender(
      <MemoryRouter>
        <StudioFirstActionStartSurface
          locale="ko"
          recent={{ status: "ready", title: "1화 콘티", href: "/studio/p/p1/d/d1", updatedLabel: "방금" }}
        />
      </MemoryRouter>,
    );
    const resumeLink = screen.getByRole("link", { name: /이어서 그리기: 1화 콘티/ });
    expect(resumeLink.getAttribute("href")).toBe("/studio/p/p1/d/d1");
  });

  it("4대 포맷 스타터를 제공하며 더블클릭 시 멱등성(1건만 생성)을 지키고 첫 행동 텔레메트리를 기록한다", () => {
    const markSpy = vi.spyOn(performance, "mark");
    const onNavigate = vi.fn();
    render(
      <MemoryRouter>
        <StudioFirstActionStartSurface locale="ko" recent={{ status: "empty" }} onNavigateHref={onNavigate} />
      </MemoryRouter>,
    );
    expect(markSpy).toHaveBeenCalledWith("studio:first-action-ready");

    for (const fmt of ["webtoon", "cuttoon", "illustration", "motion-toon"]) {
      expect(document.querySelector(`[data-studio-starter-format="${fmt}"]`)).toBeTruthy();
    }

    const webtoonBtn = document.querySelector<HTMLButtonElement>('[data-studio-starter-format="webtoon"]')!;
    fireEvent.click(webtoonBtn);
    fireEvent.click(webtoonBtn);

    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(1);
  });

  it("저장소 쓰기 실패 시 기존 작품을 보존한 채 복구 가능한 경고를 표시한다", () => {
    const existing = createStudioProject(window.localStorage, { id: "keep-me", title: "보존 작품", kind: "webtoon" });
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });

    render(
      <MemoryRouter>
        <StudioFirstActionStartSurface locale="ko" recent={{ status: "empty" }} />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-studio-starter-format="cuttoon"]')!);
    expect(screen.getByRole("alert").textContent).toContain("기존 작업은 안전");
    spy.mockRestore();
    expect(readStudioProjectLibrary(window.localStorage).projects).toContainEqual(existing);
  });

  it("언마운트 후 다시 시작 화면으로 돌아와도 이전 요청 캐시에 막히지 않고 새 작품을 생성한다", () => {
    const firstNav = vi.fn();
    const firstView = render(
      <MemoryRouter>
        <StudioFirstActionStartSurface locale="ko" recent={{ status: "empty" }} onNavigateHref={firstNav} />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-studio-starter-format="webtoon"]')!);
    expect(firstNav).toHaveBeenCalledTimes(1);
    const firstHref = firstNav.mock.calls[0]![0] as string;
    firstView.unmount();

    // Unmount immediately settles the in-flight cache entry instead of leaking or colliding across mounts.
    expect(getInflightFirstActionCountForTests()).toBe(0);

    const secondNav = vi.fn();
    render(
      <MemoryRouter>
        <StudioFirstActionStartSurface locale="ko" recent={{ status: "empty" }} onNavigateHref={secondNav} />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-studio-starter-format="webtoon"]')!);
    expect(secondNav).toHaveBeenCalledTimes(1);
    const secondHref = secondNav.mock.calls[0]![0] as string;
    expect(secondHref).not.toBe(firstHref);
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(2);
  });
});
