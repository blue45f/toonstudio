// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Title } from "@/shared/lib/types";
import { useI18n } from "@/shared/lib/i18n";

import { DiscoverSpotlight } from "./DiscoverSpotlight";
import type { DiscoverHomeSnapshot } from "./discover-home";

vi.mock("@/shared/components/cover-image", () => ({
  CoverImage: ({ fallback }: { readonly fallback?: ReactNode }) => <>{fallback}</>,
}));

const original = useI18n.getState().lang;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: original });
  vi.restoreAllMocks();
});

function title(id: string, overrides: Partial<Title> = {}): Title {
  return {
    id,
    slug: `slug-${id}`,
    type: "webtoon",
    title: `작품 ${id}`,
    author: "작가",
    genres: ["로맨스", "드라마"],
    tags: [],
    synopsis: "줄거리",
    cover: ["oklch(0.45 0.14 35)", "oklch(0.28 0.1 75)"],
    status: "completed",
    ageRating: "all",
    releaseYear: 2024,
    availability: [],
    stats: {
      views: 0,
      likes: 0,
      bookmarks: 0,
      ratingAvg: 4.62,
      ratingCount: 10,
      ratingDist: [0, 0, 0, 0, 10],
      rankDelta: 0,
      trendingScore: 0,
      completionRate: 0,
      bingeIndex: 0,
    },
    ...overrides,
  };
}

function snapshot(overrides: Partial<DiscoverHomeSnapshot> = {}): DiscoverHomeSnapshot {
  return {
    spotlight: title("lead", { coverImage: "https://example.com/cover.jpg" }),
    featured: [title("f1"), title("f2"), title("f3")],
    topRated: [title("r1")],
    waitFree: [],
    newest: [],
    todayDay: "월",
    todayReleases: [],
    genres: [],
    stats: { titles: 1, platforms: 1, genres: 1 },
    generatedAt: "2026-09-30T00:00:00.000Z",
    ...overrides,
  };
}

function renderSpotlight(props: { snapshot: DiscoverHomeSnapshot | null; loading: boolean }) {
  return render(
    <MemoryRouter>
      <DiscoverSpotlight {...props} />
    </MemoryRouter>,
  );
}

describe("DiscoverSpotlight", () => {
  it("shows the lead story with its meta, rating and two more picks", () => {
    renderSpotlight({ snapshot: snapshot(), loading: false });
    const card = screen.getByRole("article", { name: "작품 lead" });
    expect(within(card).getByRole("link", { name: "작품 lead 작품 보기" }).getAttribute("href")).toBe("/title/slug-lead");
    expect(card.textContent).toContain("작가 · 로맨스·드라마 · 완결");
    expect(card.textContent).toContain("4.6");
    expect(card.querySelector('a[href*="/read/"]')).toBeNull();
    const disclosure = within(card).getByText("함께 추천하는 작품").closest("details");
    const storedPick = disclosure?.querySelector('a[href="/title/slug-f1"]');
    if (!disclosure || !storedPick) throw new Error("접힌 추가 추천이나 실제 작품 목적지가 없습니다.");
    // 닫힌 details는 자손 DOM을 지우지 않는다. 시각 비노출은 실제 브라우저에서 별도로 측정한다.
    expect(disclosure.open).toBe(false);
    expect(storedPick.closest("summary")).toBeNull();
    fireEvent.click(within(card).getByText("함께 추천하는 작품"));
    expect(disclosure.open).toBe(true);
    const more = within(card).getAllByRole("link").filter((link) => link.getAttribute("href") !== "/title/slug-lead");
    expect(more.map((link) => link.getAttribute("href"))).toEqual(["/title/slug-f1", "/title/slug-f2"]);
    expect(more[0]).toBe(storedPick);
    fireEvent.click(within(card).getByText("함께 추천하는 작품"));
    expect(disclosure.open).toBe(false);
    expect(disclosure.contains(storedPick)).toBe(true);
  });

  it("falls back to theme-token artwork instead of the story's warm cover colors", () => {
    const { container } = renderSpotlight({ snapshot: snapshot(), loading: false });
    const html = container.innerHTML;
    expect(html).toContain("var(--color-accent)");
    expect(html).not.toContain("oklch(0.45 0.14 35)");
  });

  it.each([
    { lang: "ko", hasMetadata: true, coverName: "로맨스 작품 lead 작가 표지로 작품 열기", actionName: "작품 lead 작품 보기", actionText: "작품 보기" },
    { lang: "en", hasMetadata: true, coverName: "로맨스 작품 lead 작가 Open story from the cover", actionName: "작품 lead View story", actionText: "View story" },
    { lang: "ko", hasMetadata: false, coverName: "STUDIO 작품 lead 표지로 작품 열기", actionName: "작품 lead 작품 보기", actionText: "작품 보기" },
    { lang: "en", hasMetadata: false, coverName: "STUDIO 작품 lead Open story from the cover", actionName: "작품 lead View story", actionText: "View story" },
  ] as const)("$lang 표지와 이동 링크 이름이 표시 문구를 포함한다 (장르·작가 제공 $hasMetadata)", ({ lang, hasMetadata, coverName, actionName, actionText }) => {
    useI18n.setState({ lang });
    renderSpotlight({
      snapshot: snapshot({ spotlight: title("lead", { author: hasMetadata ? "작가" : "", genres: hasMetadata ? ["로맨스", "드라마"] : [] }) }),
      loading: false,
    });
    const card = screen.getByRole("article", { name: "작품 lead" });
    const cover = within(card).getByRole("link", { name: coverName });
    const genre = within(cover).getByText(hasMetadata ? "로맨스" : "STUDIO");
    const heading = within(cover).getByText("작품 lead");
    const author = within(cover).queryByText("작가");
    expect(cover.getAttribute("href")).toBe("/title/slug-lead");
    expect(cover.textContent?.replace(/\s+/gu, " ").trim()).toBe(hasMetadata ? "로맨스 작품 lead 작가" : "STUDIO 작품 lead");
    expect(genre.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    if (hasMetadata) {
      if (!author) throw new Error("표지의 작가가 없습니다.");
      expect(heading.compareDocumentPosition(author) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    } else {
      expect(author).toBeNull();
    }
    const action = within(card).getByRole("link", { name: actionName });
    expect(action.textContent).toBe(actionText);
    expect(action.getAttribute("href")).toBe("/title/slug-lead");
  });

  it.each([
    { hasCover: false, author: "작가" },
    { hasCover: true, author: "작가" },
    { hasCover: false, author: "" },
    { hasCover: true, author: "" },
  ])("첫 추천 링크와 초점을 유지하고 같은 기본 그림을 재사용한다 (표지 제공 $hasCover, 작가 '$author')", ({ hasCover, author }) => {
    const opening = document.createElement("section");
    opening.id = "public-opening";
    opening.dataset.surface = "discover";
    opening.innerHTML = `<a href="/title/slug-lead" class="opening-pick"><strong>작품 lead</strong>${author ? `<span class="opening-author">${author}</span>` : ""}</a>`;
    document.body.prepend(opening);
    try {
      const { container, rerender } = renderSpotlight({ snapshot: null, loading: true });
      const authorLabel = author ? ` ${author}` : "";
      const link = within(container).getByRole("link", { name: `STUDIO 작품 lead${authorLabel} 표지로 작품 열기` });
      expect(link.getAttribute("href")).toBe("/title/slug-lead");
      if (author) expect(within(link).getByText(author)).toBeTruthy();
      else expect(within(link).queryByText("작가")).toBeNull();
      const poster = link.querySelector("img");
      expect(poster).toBeTruthy();
      expect(container.querySelector('.discover-spotlight-more[aria-hidden="true"]')).toBeTruthy();
      link.focus();
      opening.remove();
      const data = snapshot({ spotlight: title("lead", { author, ...(hasCover ? { coverImage: "https://example.com/cover.jpg" } : {}) }) });
      rerender(<MemoryRouter><DiscoverSpotlight snapshot={data} loading={false} /></MemoryRouter>);
      expect(within(container).getByRole("link", { name: `로맨스 작품 lead${authorLabel} 표지로 작품 열기` })).toBe(link);
      expect(document.activeElement).toBe(link);
      if (!hasCover) expect(link.querySelector("img")).toBe(poster);
      expect(container.querySelector('.discover-spotlight-more[aria-hidden="true"]')).toBeNull();
      expect(container.querySelector("details.discover-spotlight-more")).toBeTruthy();
      expect(container.textContent).toContain("4.6");
    } finally {
      opening.remove();
    }
  });

  it("shows a skeleton while loading and nothing when there is no pick", () => {
    const { rerender } = renderSpotlight({ snapshot: null, loading: true });
    expect(screen.getByRole("status", { name: "대표 작품을 불러오는 중" }).getAttribute("aria-busy")).toBe("true");
    rerender(
      <MemoryRouter>
        <DiscoverSpotlight snapshot={null} loading={false} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("article")).toBeNull();
  });

  it("supports switching sibling featured picks in place with ink-panel and tilt stage hooks", () => {
    renderSpotlight({ snapshot: snapshot(), loading: false });
    const card = screen.getByRole("article", { name: "작품 lead" });
    expect(card.getAttribute("data-ink-enter")).toBe("panel");
    expect(card.classList.contains("ink-stage-tilt")).toBe(true);

    const switcher = within(card).getByRole("group", { name: "대표 추천 전환" });
    const buttons = within(switcher).getAllByRole("button");
    expect(buttons).toHaveLength(3);
    expect(buttons[0]?.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(buttons[1]!);
    expect(buttons[1]?.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("article", { name: "작품 f1" })).toBeTruthy();
    expect(within(card).getByRole("link", { name: "작품 f1 작품 보기" }).getAttribute("href")).toBe("/title/slug-f1");
    expect(within(card).getByRole("link", { name: "로맨스 작품 f1 작가 표지로 작품 열기" }).getAttribute("href")).toBe("/title/slug-f1");
  });

  it("transfers DOM focus across switcher buttons on ArrowRight/ArrowLeft/Home/End and tracks pointer specular coordinates", () => {
    renderSpotlight({ snapshot: snapshot(), loading: false });
    const card = screen.getByRole("article", { name: "작품 lead" });
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 400,
      bottom: 240,
      width: 400,
      height: 240,
      toJSON: () => ({}),
    });

    fireEvent.pointerMove(card, { clientX: 300, clientY: 60, pointerType: "mouse" });
    expect(card.dataset.spotlightHover).toBe("true");
    expect(card.style.getPropertyValue("--spot-x")).toBe("75.0%");
    expect(card.style.getPropertyValue("--spot-y")).toBe("25.0%");

    fireEvent.pointerLeave(card);
    expect(card.dataset.spotlightHover).toBeUndefined();
    expect(card.style.getPropertyValue("--spot-x")).toBe("");

    const switcher = within(card).getByRole("group", { name: "대표 추천 전환" });
    const buttons = within(switcher).getAllByRole("button");
    buttons[0]!.focus();
    fireEvent.keyDown(buttons[0]!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(buttons[1]);
    expect(buttons[1]?.getAttribute("aria-pressed")).toBe("true");

    fireEvent.keyDown(buttons[1]!, { key: "End" });
    expect(document.activeElement).toBe(buttons[2]);
    expect(buttons[2]?.getAttribute("aria-pressed")).toBe("true");

    fireEvent.keyDown(buttons[2]!, { key: "Home" });
    expect(document.activeElement).toBe(buttons[0]);
    expect(buttons[0]?.getAttribute("aria-pressed")).toBe("true");
  });
});
