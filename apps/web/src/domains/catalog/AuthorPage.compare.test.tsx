// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { AuthorPage } from "./AuthorPage";

const resource = vi.hoisted(() => ({ read: vi.fn(), reload: vi.fn() }));
vi.mock("@/platform/use-api-resource", () => ({ useApiResource: resource.read }));
vi.mock("./local-catalog-fallback", async () => {
  const actual = await vi.importActual<typeof import("./local-catalog-fallback")>("./local-catalog-fallback");
  return { ...actual, useLocalCatalogFallback: (_path: string | null, state: unknown) => state };
});
vi.mock("@/domains/community/public/fan-cafe-panel", () => ({
  FanCafePanel: () => <div data-testid="author-fancafe" />,
}));
vi.mock("@/domains/author-notices/public/author-notices", () => ({
  AuthorNoticeSection: () => <div data-testid="author-notices" />,
}));
vi.mock("@/domains/newsletter/public/newsletter-subscribe-button", () => ({
  NewsletterSubscribeButton: () => <button type="button" className="min-h-11">구독</button>,
}));
vi.mock("@/shared/components/title-card", () => ({
  TitleCard: ({ title }: { title: { title: string; slug: string } }) => (
    <article data-testid={`work-card-${title.slug}`}>{title.title}</article>
  ),
}));

/** 더보기나 고르개를 열고 항목을 돌려준다. */
function menuItem(menu: string | RegExp, item: string | RegExp) {
  fireEvent.keyDown(screen.getByRole("button", { name: menu }), { key: "Enter" });
  return screen.getByRole("menuitem", { name: item });
}

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="author-location">{`${loc.pathname}${loc.search}`}</output>;
}

const SAMPLE_WORKS = [
  {
    id: "w1",
    slug: "alpha-novel",
    title: "알파 연대기",
    type: "webnovel",
    genres: ["판타지"],
    tags: [],
    availability: [],
    stats: { ratingAvg: 4.5, views: 200_000 },
  },
  {
    id: "w2",
    slug: "beta-toon",
    title: "베타 전기",
    type: "webtoon",
    genres: ["액션"],
    tags: [],
    availability: [],
    stats: { ratingAvg: 4.9, views: 800_000 },
  },
];

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  resource.read.mockReturnValue({
    data: {
      author: "윤작가",
      works: SAMPLE_WORKS,
      totalViews: 1_000_000,
      avg: 4.7,
      genres: ["판타지", "액션"],
      generatedAt: "2026-11-01T00:00:00.000Z",
      source: "catalog",
    },
    loading: false,
    error: null,
    notFound: false,
    reload: resource.reload,
  });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("AuthorPage 참여작 정렬·매체 필터·대표 2작 비교 브리지", () => {
  it("?sort=rating 정렬 순서에 맞춰 /compare?a=&b= 대표 2작 비교 링크와 포트폴리오 링크 복사를 갱신한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/author/%EC%9C%A4%EC%9E%91%EA%B0%80?sort=rating"]}>
        <Routes>
          <Route path="/author/:name" element={<><AuthorPage /><LocationProbe /></>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(menuItem("더보기", "대표 2작 비교").getAttribute("href")).toBe("/compare?a=beta-toon&b=alpha-novel");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    const filter = screen.getByRole("button", { name: /참여작 거르기와 순서$/u });
    expect(filter.textContent).toBe("전체 · 평점 높은 순");
    fireEvent.keyDown(filter, { key: "Enter" });
    expect(screen.getByRole("menuitemcheckbox", { name: "평점 높은 순" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "웹툰" }));
    expect(filter.textContent).toBe("웹툰 · 평점 높은 순");
    expect(screen.queryByTestId("work-card-alpha-novel")).toBeNull();
    expect(screen.getByTestId("work-card-beta-toon")).toBeTruthy();
    expect(screen.getByTestId("author-location").textContent).toContain("type=webtoon");

    fireEvent.click(menuItem("더보기", "주소 복사"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toContain("sort=rating");
  });

  it("표지는 12편까지 먼저 보이고 더 보기로 나머지를 편다", () => {
    const works = Array.from({ length: 15 }, (_, index) => ({ ...SAMPLE_WORKS[0], id: `many-${index}`, slug: `many-${index}`, title: `작품 ${index}` }));
    resource.read.mockReturnValue({
      data: { author: "윤작가", works, totalViews: 1, avg: 4, genres: [], generatedAt: "2026-11-01T00:00:00.000Z", source: "catalog" },
      loading: false, error: null, notFound: false, reload: resource.reload,
    });
    render(<MemoryRouter initialEntries={["/author/a"]}><Routes><Route path="/author/:name" element={<AuthorPage />} /></Routes></MemoryRouter>);
    expect(screen.getAllByTestId(/^work-card-/u)).toHaveLength(12);
    fireEvent.click(screen.getByRole("button", { name: "작품 3편 더 보기" }));
    expect(screen.getAllByTestId(/^work-card-/u)).toHaveLength(15);
  });
});
