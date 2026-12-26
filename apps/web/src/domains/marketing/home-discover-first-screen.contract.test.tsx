// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DiscoverHubPage } from "@/domains/catalog/DiscoverHubPage";
import type { DiscoverHomeSnapshot } from "@/domains/catalog/discover-home";
import { useI18n } from "@/shared/lib/i18n";
import type { Title } from "@/shared/lib/types";

import { ReferenceCreatorDashboard } from "./ReferenceCreatorDashboard";

const resource = vi.hoisted(() => ({ read: vi.fn(), reload: vi.fn() }));
vi.mock("@/platform/use-api-resource", () => ({ useApiResource: resource.read }));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/shared/components/section", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/components/section")>()),
  Rail: ({ children, ariaLabel }: { children: ReactNode; ariaLabel?: string }) => (
    <div role="list" aria-label={ariaLabel}>{children}</div>
  ),
}));
vi.mock("@/shared/components/title-card", () => ({
  TitleCard: ({ title }: { title: Title }) => <a href={`/title/${title.slug}`}>{title.title}</a>,
}));

const ROOT = process.cwd();
const initialLanguage = useI18n.getState().lang;

function readRepo(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), "utf8");
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//gu, "");
}

function extractOklchHues(css: string): number[] {
  const hues: number[] = [];
  for (const match of css.matchAll(/oklch\(\s*[0-9.]+\s+[0-9.]+\s+([0-9.]+)/gu)) {
    const hue = Number.parseFloat(match[1] ?? "");
    if (Number.isFinite(hue)) hues.push(hue);
  }
  return hues;
}

function makeTitle(id: string, overrides: Partial<Title> = {}): Title {
  return {
    id,
    slug: `slug-${id}`,
    type: "webtoon",
    title: `대표 작품 ${id}`,
    author: `작가 ${id}`,
    genres: ["판타지", "액션"],
    tags: ["성장"],
    synopsis: "첫 화면 테스트용 작품",
    cover: ["oklch(0.55 0.14 28)", "oklch(0.32 0.10 245)"],
    coverImage: `https://example.test/cover-${id}.webp`,
    status: "ongoing",
    ageRating: "12",
    releaseYear: 2026,
    availability: [],
    stats: {
      views: 10000,
      likes: 500,
      bookmarks: 300,
      ratingAvg: 4.8,
      ratingCount: 40,
      ratingDist: [0, 0, 1, 7, 32],
      rankDelta: 1,
      trendingScore: 90,
      completionRate: 80,
      bingeIndex: 82,
    },
    ...overrides,
  };
}

function makeLargeSnapshot(): DiscoverHomeSnapshot {
  const many = Array.from({ length: 10 }, (_, idx) => makeTitle(`story-${idx + 1}`));
  return {
    spotlight: makeTitle("lead", { title: "첫 번째 대표작", author: "하늘", genres: ["로맨스"] }),
    featured: many.slice(0, 5),
    todayDay: "금",
    todayReleases: many,
    topRated: many.slice(0, 6),
    waitFree: many.slice(0, 4),
    newest: many.slice(0, 4),
    genres: ["로맨스", "판타지", "액션", "일상"],
    stats: { titles: 60234, platforms: 20, genres: 18 },
    generatedAt: "2026-12-20T00:00:00.000Z",
  };
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  resource.read.mockReset();
  resource.reload.mockReset();
  resource.read.mockReturnValue({
    data: makeLargeSnapshot(),
    loading: false,
    error: null,
    reload: resource.reload,
  });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
});

describe("홈(/)과 탐색(/discover) 첫 화면 1결정 계약", () => {
  it("홈(/)은 1개의 주 행동(그리기)과 3장의 시각 카드를 유지하고 베타 0원 고지를 보존한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/"]}>
        <ReferenceCreatorDashboard />
      </MemoryRouter>,
    );

    const dashboard = container.querySelector<HTMLElement>('[data-first-screen-decision="home"]');
    expect(dashboard).not.toBeNull();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);

    const hero = container.querySelector<HTMLElement>('[data-home-band="hero"]');
    expect(hero?.querySelectorAll('[data-tone="fill"]')).toHaveLength(1);
    expect(hero?.querySelector('[data-primary-decision="draw"]')).not.toBeNull();
    expect(screen.getByText("베타 운영 중 · 지금은 결제 없음 · 1인 개발")).toBeTruthy();

    const startBand = container.querySelector<HTMLElement>('[data-home-band="start"]');
    expect(startBand?.getAttribute("data-first-screen-cards")).toBe("3");
    const cards = within(startBand!).getAllByRole("link");
    expect(cards.length).toBeLessThanOrEqual(3);
    expect(cards).toHaveLength(3);
  });

  it("탐색(/discover) 첫 화면은 1차 검색 행동과 최대 3장의 썸네일 우선 대표 카드·1줄 캡션만 노출한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/discover"]}>
        <DiscoverHubPage />
      </MemoryRouter>,
    );

    const hero = container.querySelector<HTMLElement>('[data-first-screen-decision="discover"]');
    expect(hero).not.toBeNull();

    // 1차 검색 행동 버튼은 입력 전에도 보이고, 보이는 텍스트("검색")가 접근성 이름("작품 검색")에 포함된다.
    const submitBtn = within(hero!).getByRole("button", { name: "작품 검색" });
    expect(submitBtn.getAttribute("data-primary-decision")).toBe("discover-search");
    expect(submitBtn.textContent?.trim()).toBe("검색");

    // 대표 시각 카드는 스냅샷이 10편 이상이어도 최대 3장이다.
    const reel = within(hero!).getByTestId("discover-cover-reel");
    expect(reel.getAttribute("data-featured-card-count")).toBe("3");
    const cards = reel.querySelectorAll<HTMLElement>('[data-discover-featured-card="true"]');
    expect(cards).toHaveLength(3);
    expect(cards[0]?.querySelector(".discover-reel__title")?.textContent).toBe("첫 번째 대표작");
    expect(cards[0]?.querySelector(".discover-reel__meta")?.textContent).toBe("로맨스 · 평점 4.8");

    // 장르 그림 목록은 첫 화면 밖 접힘(<details>)으로 내려간다.
    expect(hero?.querySelector('[data-slot="genre-pictures"]')).toBeNull();

    // 하단 모든 보조 공개는 기본 닫힘·단일 깊이(<details details> 0건)다.
    const allDisclosures = container.querySelectorAll<HTMLDetailsElement>("details");
    expect(allDisclosures.length).toBeGreaterThanOrEqual(5);
    for (const disclosure of allDisclosures) {
      expect(disclosure.open).toBe(false);
    }
    expect(container.querySelectorAll("details details")).toHaveLength(0);
  });

  it("탐색(/discover) 영어 모드에서는 첫 화면·접힌 요약·대표 카드 캡션에 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    resource.read.mockReturnValue({
      data: {
        ...makeLargeSnapshot(),
        spotlight: makeTitle("en-lead", { title: "Starlight Courier", author: "Haneul", genres: ["로맨스"] }),
        featured: [
          makeTitle("en-2", { title: "Midnight Ink", author: "Mina", genres: ["판타지"] }),
          makeTitle("en-3", { title: "Harbor Sketch", author: "Joon", genres: ["액션"] }),
        ],
      },
      loading: false,
      error: null,
      reload: resource.reload,
    });

    const { container } = render(
      <MemoryRouter initialEntries={["/discover"]}>
        <DiscoverHubPage />
      </MemoryRouter>,
    );

    const hero = container.querySelector<HTMLElement>('[data-first-screen-decision="discover"]');
    const submitBtn = within(hero!).getByRole("button", { name: "Search stories" });
    expect(submitBtn.textContent?.trim()).toBe("Search");
    expect(hero?.textContent ?? "").not.toMatch(/[가-힣]/u);
    const bottomTools = screen.getByTestId("discover-bottom-tools");
    expect(bottomTools.textContent ?? "").not.toMatch(/[가-힣]/u);

    // 장르 접기를 펼쳤을 때도 영문 모드에 한글이 없다.
    const genreDisclosure = screen.getByText("Browse by genre").closest("details")!;
    genreDisclosure.open = true;
    fireEvent(genreDisclosure, new Event("toggle"));
    expect(genreDisclosure.textContent ?? "").not.toMatch(/[가-힣]/u);
  });

  it("수정된 홈·탐색 CSS는 원시 색·보라(270~320°)·transition: all·backdrop-filter 0건이며 감속·고대비 가드를 갖춘다", () => {
    for (const file of [
      "apps/web/src/domains/marketing/home-scene-reel/home-cover.css",
      "apps/web/src/domains/marketing/home-bands/home-bands.css",
      "apps/web/src/domains/catalog/discover-cover-reel.css",
    ]) {
      const css = stripComments(readRepo(file));
      expect(css.match(/#[0-9a-fA-F]{3,8}\b/gu) ?? [], `${file} raw hex`).toEqual([]);
      expect(css.match(/\b(?:rgba?|hsla?)\s*\(/gu) ?? [], `${file} rgb/hsl`).toEqual([]);
      expect(css.match(/transition(?:-property)?\s*:\s*[^;]*\ball\b/gu) ?? [], `${file} transition: all`).toEqual([]);
      expect(css.match(/backdrop-filter\s*:/gu) ?? [], `${file} backdrop-filter`).toEqual([]);
      expect(extractOklchHues(css).filter((hue) => hue >= 270 && hue <= 320), `${file} violet hues`).toEqual([]);
      expect(css, `${file} reduced motion`).toContain("@media (prefers-reduced-motion: reduce)");
      expect(css, `${file} forced colors`).toContain("@media (forced-colors: active)");
    }
  });
});
