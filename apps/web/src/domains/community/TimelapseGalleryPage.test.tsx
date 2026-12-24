// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { TimelapseGalleryPage } from "./TimelapseGalleryPage";

const mockClips = vi.hoisted(() => [
  {
    id: "clip-1",
    title: "초장문 한국어 타임랩스 제목 — 배경 투시도 러프부터 셀 채색·조명 합성까지의 전 과정 기록",
    description: "클립 설명 텍스트",
    authorName: "작가하나",
    ownerKey: "guest:guest-1",
    visibility: "public" as const,
    createdAt: "2026-11-07T00:00:00.000Z",
    updatedAt: "2026-11-07T00:00:00.000Z",
    durationMs: 12000,
    strokeCount: 420,
    width: 1080,
    height: 1440,
    likes: 12,
    views: 95,
    frames: [],
  },
  {
    id: "clip-2",
    title: "캐릭터 선화 드로잉",
    description: "펜선 연습",
    authorName: "작가둘",
    ownerKey: "user:other-user",
    visibility: "public" as const,
    createdAt: "2026-11-06T00:00:00.000Z",
    updatedAt: "2026-11-06T00:00:00.000Z",
    durationMs: 8000,
    strokeCount: 210,
    width: 1080,
    height: 1440,
    likes: 5,
    views: 40,
    frames: [],
  },
]);

vi.mock("@/domains/creator/public/timelapse", () => ({
  TIMELAPSE_CLIP_SORT_OPTIONS: [
    { id: "latest", ko: "최신순", en: "Latest" },
    { id: "popular", ko: "인기순", en: "Popular" },
  ],
  TimelapseClipCard: ({ clip }: { readonly clip: { readonly id: string; readonly title: string } }) => (
    <article data-testid={`timelapse-clip-${clip.id}`}>{clip.title}</article>
  ),
  parseTimelapseClipSort: (raw: string | null) => (raw === "popular" ? "popular" : "latest"),
  sortTimelapseClips: <T,>(list: readonly T[]) => [...list],
  useTimelapseShareHydrated: () => true,
  useTimelapseShareStore: (selector: (state: { clips: typeof mockClips }) => unknown) =>
    selector({ clips: mockClips }),
  visibleTimelapseClips: <T,>(list: readonly T[]) => [...list],
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ status: "unauthenticated", data: null }),
}));

vi.mock("@/domains/auth/public/session/guest-session", () => ({
  useGuestSession: () => ({ guest: { id: "guest-1" } }),
}));

const initialI18n = useI18n.getState();

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState(initialI18n);
});

describe("TimelapseGalleryPage", () => {
  it("필터 묶음에 role='group'과 44px(min-h-11) 터치 타깃, 좁은 화면 간격, 초점 표시를 준다", () => {
    render(
      <MemoryRouter initialEntries={["/community/timelapses"]}>
        <TimelapseGalleryPage />
      </MemoryRouter>,
    );

    const filterControlsGroup = screen.getByRole("group", {
      name: /타임랩스 목록 필터 및 검색|Timelapse list filters and search/i,
    });
    expect(filterControlsGroup.className).toContain("gap-2");

    const mineChip = screen.getByTestId("timelapse-filter-mine-chip");
    expect(mineChip.className).toContain("min-h-11");
    expect(mineChip.className).toContain("focus-within:outline");

    const searchInput = screen.getByRole("searchbox");
    expect(searchInput.className).toContain("min-h-11");
  });

  it("«내 클립만»을 켜면 내 클립만 남고 선택 상태가 함께 바뀐다", () => {
    render(
      <MemoryRouter initialEntries={["/community/timelapses"]}>
        <TimelapseGalleryPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("timelapse-clip-clip-1")).toBeTruthy();
    expect(screen.getByTestId("timelapse-clip-clip-2")).toBeTruthy();

    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByTestId("timelapse-filter-mine-chip").getAttribute("data-state")).toBe("active");
    expect(screen.getByTestId("timelapse-clip-clip-1")).toBeTruthy();
    expect(screen.queryByTestId("timelapse-clip-clip-2")).toBeNull();
  });

  it.each(["ko", "en"] as const)("확인하지 않은 것을 보증하거나 적어 둔 그림을 분석처럼 보이지 않는다(%s)", (lang) => {
    useI18n.setState({ lang });
    const { container } = render(
      <MemoryRouter initialEntries={["/community/timelapses"]}>
        <TimelapseGalleryPage />
      </MemoryRouter>,
    );

    const page = container.cloneNode(true) as HTMLElement;
    page.querySelectorAll("article").forEach((card) => card.remove()); // 작가가 붙인 제목은 보지 않는다.
    const text = page.textContent ?? "";

    // 누가 어떤 도구로 그렸는지 확인하는 코드가 없다. 남의 작품에 서명이나 «AI 0%»를 붙이지 않는다.
    expect(text).not.toMatch(/C2PA|0%|서명|증빙|signature|proof/iu);
    // 어느 영상에서나 같은 그림이던 필압 막대와 5단계 공정, 소리만 바꾸던 배속.
    expect(text).not.toMatch(/필압|히트맵|5단계|배속|heatmap|5-stage|replay speed|rhythm/iu);
    // 영상에 담긴 것은 편집 단계다. 획을 세지 않으므로 획 수라고 적지 않는다.
    expect(screen.getByTestId("timelapse-aggregate-stats").textContent)
      .toBe(lang === "ko" ? "편집 630단계 · 20초" : "630 edit steps · 20s");
    if (lang === "en") expect(text).not.toMatch(/[가-힣]/u);
  });
});
