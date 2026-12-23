// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Title } from "@/shared/lib/types";
import { DiscoverShelves } from "./DiscoverShelves";
import type { DiscoverHomeSnapshot } from "./discover-home";

// 선반 제목은 formatI18nTemplate 같은 순수 함수도 쓰므로 실제 모듈을 두고 훅만 한국어로 고정한다.
vi.mock("@/shared/lib/i18n-bilingual-copy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/i18n-bilingual-copy")>()),
  useBilingual: () => (ko: string) => ko,
}));
vi.mock("@/shared/lib/i18n", async (importOriginal) => ({ ...await importOriginal<typeof import("@/shared/lib/i18n")>(), useT: () => () => "재시도" }));
vi.mock("@/shared/components/title-card", () => ({
  TitleCard: ({ title }: { title: Title }) => <a href={`/title/${title.slug}`}>{title.title}</a>,
}));
vi.mock("@/shared/components/section", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/components/section")>()),
  Rail: ({ children, ariaLabel }: { children: ReactNode; ariaLabel?: string }) => (
    <div role="list" aria-label={ariaLabel}>{children}</div>
  ),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function sampleTitle(id: string): Title {
  return {
    id,
    slug: id,
    type: "webtoon",
    title: `작품-${id}`,
    author: "작가",
    genres: ["판타지"],
    tags: [],
    synopsis: "",
    cover: ["oklch(0.52 0.14 32)", "oklch(0.32 0.08 240)"],
    status: "ongoing",
    ageRating: "all",
    releaseYear: 2025,
    availability: [],
    stats: {
      views: 100,
      likes: 10,
      bookmarks: 5,
      ratingAvg: 4.6,
      ratingCount: 10,
      ratingDist: [0, 0, 0, 2, 8],
      rankDelta: 0,
      trendingScore: 10,
      completionRate: 70,
      bingeIndex: 60,
    },
  };
}

function sampleSnapshot(): DiscoverHomeSnapshot {
  return {
    todayDay: "수",
    todayReleases: [sampleTitle("w1")],
    topRated: [sampleTitle("r1")],
    waitFree: [sampleTitle("f1")],
    newest: [sampleTitle("n1")],
    genres: ["판타지"],
    stats: { titles: 4, platforms: 1, genres: 1 },
    generatedAt: "2026-12-01T00:00:00Z",
  };
}

describe("탐색의 간결한 오류 안내", () => {
  it("실패 안내와 재시도를 보존하고 탐색 전용 레이아웃을 사용한다", () => {
    const retry = vi.fn();
    render(<DiscoverShelves snapshot={null} loading={false} error="offline" onRetry={retry} />);
    const alert = screen.getByRole("alert");
    expect(alert.querySelector("svg")).not.toBeNull();
    expect(within(alert).getAllByRole("button")).toHaveLength(1);
    expect(alert.textContent).toContain("추천 작품을 불러오지 못했어요");
    expect(alert.textContent).toContain("검색과 아래 탐색 도구는 그대로 쓸 수 있어요");
    fireEvent.click(within(alert).getByRole("button", { name: "재시도" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
  it("로딩 상태에는 오류 안내 대신 진행 상태를 표시한다", () => {
    render(<DiscoverShelves snapshot={null} loading error={null} onRetry={vi.fn()} />);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getAllByRole("status")).toHaveLength(2);
  });
  it("선반 제목과 전체 보기 링크는 바로 열고, 첫 줄을 포함한 카드는 스크롤이나 키보드 이동에 맞춰 준비한다", () => {
    const rows: IntersectionObserverCallback[] = [];
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(node: Element) {
        if (node.closest(".discover-shelf-section")) rows.push(this.callback);
      }
      disconnect = vi.fn();
    });

    render(
      <MemoryRouter>
        <DiscoverShelves snapshot={sampleSnapshot()} loading={false} error={null} onRetry={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: /연재|업데이트/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "작품-w1" })).toBeNull();
    expect(screen.getByRole("link", { name: /평점 랭킹 보기/ }).getAttribute("href")).toBe("/ranking?axis=rating");
    expect(screen.queryByText("작품-r1")).toBeNull();
    expect(screen.queryByText("작품-f1")).toBeNull();
    const revealSecond = (isIntersecting: boolean) => act(() => {
      rows[1]([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver);
    });
    revealSecond(true);
    const rated = screen.getByRole("link", { name: "작품-r1" });
    revealSecond(false);
    expect(screen.getByRole("link", { name: "작품-r1" })).toBe(rated);
    expect(screen.queryByText("작품-f1")).toBeNull();
    rated.focus();
    fireEvent.keyDown(rated, { key: "Tab", shiftKey: true });
    expect(screen.getByRole("link", { name: "작품-w1" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "작품-f1" })).toBeTruthy();
    expect(document.activeElement).toBe(rated);
  });

  it("하단 센티넬 교차 시 숨겨진 추천 선반을 자동으로 펼치고 수동 접기 후에는 자동 재확장을 멈춘다", () => {
    const callbacks: IntersectionObserverCallback[] = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe = vi.fn();
        disconnect = vi.fn();
        constructor(callback: IntersectionObserverCallback) {
          callbacks.push(callback);
        }
      },
    );

    render(
      <MemoryRouter>
        <DiscoverShelves snapshot={sampleSnapshot()} loading={false} error={null} onRetry={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.queryByRole("heading", { name: "최근 공개된 작품" })).toBeNull();
    fireEvent.keyDown(window, { key: "Tab" });
    const focusedCard = screen.getByRole("link", { name: "작품-w1" });
    focusedCard.focus();
    act(() => {
      callbacks.at(-1)?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });
    expect(screen.getByRole("heading", { name: "최근 공개된 작품" })).toBeTruthy();
    expect(screen.getByText("모든 항목을 확인했어요")).toBeTruthy();
    expect(screen.getByRole("link", { name: "작품-w1" })).toBe(focusedCard);
    expect(document.activeElement).toBe(focusedCard);

    fireEvent.click(screen.getByTestId("discover-shelves-more-toggle"));
    expect(screen.queryByRole("heading", { name: "최근 공개된 작품" })).toBeNull();
  });

  it("선반 주제 전환 버튼 그룹에서 방향키와 Home/End로 포커스와 선택 선반을 이동한다", () => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );

    render(
      <MemoryRouter>
        <DiscoverShelves snapshot={sampleSnapshot()} loading={false} error={null} onRetry={vi.fn()} />
      </MemoryRouter>,
    );

    const group = screen.getByRole("group", { name: "선반 주제 전환" });
    const buttons = within(group).getAllByRole("button");
    expect(buttons).toHaveLength(5);

    buttons[0]!.focus();
    fireEvent.keyDown(buttons[0]!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(buttons[1]);
    expect(buttons[1]?.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("link", { name: "작품-w1" })).toBeTruthy();

    fireEvent.keyDown(buttons[1]!, { key: "End" });
    expect(document.activeElement).toBe(buttons[4]);
    expect(buttons[4]?.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("link", { name: "작품-n1" })).toBeTruthy();

    fireEvent.keyDown(buttons[4]!, { key: "Home" });
    expect(document.activeElement).toBe(buttons[0]);
    expect(buttons[0]?.getAttribute("aria-pressed")).toBe("true");
  });
});
