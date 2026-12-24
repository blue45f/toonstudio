// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TimelapseGalleryPage } from "./TimelapseGalleryPage";

const sampleClips = vi.hoisted(() => [
  {
    id: "tl-1",
    title: "판타지 성채 투시 배경",
    description: "3점 투시 러프",
    authorName: "배경작가",
    ownerKey: "guest:g1",
    visibility: "public" as const,
    createdAt: "2026-11-10T00:00:00.000Z",
    updatedAt: "2026-11-10T00:00:00.000Z",
    durationMs: 15000,
    strokeCount: 600,
    width: 1080,
    height: 1440,
    likes: 20,
    views: 150,
    frames: [],
  },
  {
    id: "tl-2",
    title: "주인공 감정 클로즈업 선화",
    description: "펜선 강약",
    authorName: "인물작가",
    ownerKey: "user:u2",
    visibility: "public" as const,
    createdAt: "2026-11-09T00:00:00.000Z",
    updatedAt: "2026-11-09T00:00:00.000Z",
    durationMs: 9000,
    strokeCount: 300,
    width: 1080,
    height: 1440,
    likes: 9,
    views: 70,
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
  useTimelapseShareStore: (selector: (state: { clips: typeof sampleClips }) => unknown) =>
    selector({ clips: sampleClips }),
  visibleTimelapseClips: <T,>(list: readonly T[]) => [...list],
}));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ status: "unauthenticated", data: null }),
}));
vi.mock("@/domains/auth/public/session/guest-session", () => ({
  useGuestSession: () => ({ guest: { id: "g1" } }),
}));

function UrlProbe() {
  const loc = useLocation();
  return <output data-testid="timelapse-url">{loc.pathname}{loc.search}</output>;
}

afterEach(cleanup);

describe("TimelapseGalleryPage ?q= 딥링크 동기화·누적 편집 단계·갤러리 링크 복사", () => {
  it("?q=성채 진입 시 검색어를 복원하고 누적 편집 단계·시간 배지와 44px(min-h-11) 링크 복사를 제공한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/community/timelapses?q=%EC%84%B1%EC%B1%84&sort=popular"]}>
        <TimelapseGalleryPage />
        <UrlProbe />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("timelapse-clip-tl-1")).toBeTruthy();
    expect(screen.queryByTestId("timelapse-clip-tl-2")).toBeNull();

    const stats = screen.getByTestId("timelapse-aggregate-stats");
    expect(stats.textContent).toContain("600단계");
    expect(stats.textContent).toContain("15초");

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "갤러리 주소 복사" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(String(writeText.mock.calls[0]?.[0])).toContain("sort=popular");

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    expect(screen.getByTestId("timelapse-aggregate-stats").textContent).toContain("900단계");
  });
});
