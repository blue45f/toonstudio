// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Title } from "@/shared/lib/types";

import { RandomPage } from "./RandomPage";

const api = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/platform/api", () => ({ apiFetch: api.fetch }));
vi.mock("@/shared/navigation/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/shared/components/title-card", () => ({
  TitleCard: ({ title }: { title: Title }) => <article data-testid="picked-card">{title.title}</article>,
}));

function makeTitle(slug: string, name: string): Title {
  return {
    id: slug,
    slug,
    type: "webtoon",
    title: name,
    author: "작가",
    genres: ["판타지"],
    tags: [],
    synopsis: "소개",
    cover: ["var(--color-panel)", "var(--color-canvas)"],
    status: "ongoing",
    ageRating: "all",
    releaseYear: 2026,
    availability: [{ platformId: "naver-webtoon", pricing: "free" }],
    stats: {
      views: 100,
      likes: 10,
      bookmarks: 5,
      ratingAvg: 4.7,
      ratingCount: 20,
      ratingDist: [0, 0, 0, 4, 16],
      rankDelta: 0,
      trendingScore: 70,
      completionRate: 80,
      bingeIndex: 75,
    },
  };
}

function jsonResponse(body: unknown) {
  return { ok: true, status: 200, json: () => Promise.resolve(body) };
}

beforeEach(() => {
  api.fetch.mockReset();
});

afterEach(cleanup);

describe("RandomPage 최근 뽑기 기록 복원 및 2편 맞비교 브리지", () => {
  it("다시 뽑기 시 이전 후보를 기록 스트립에 보존하고 클릭 한 번으로 즉시 복원 및 맞비교 링크를 제공한다", async () => {
    const first = makeTitle("ocean-train", "바다 열차");
    const second = makeTitle("cloud-tower", "구름의 탑");

    api.fetch
      .mockResolvedValueOnce(jsonResponse({ slug: first.slug }))
      .mockResolvedValueOnce(jsonResponse({ title: first }))
      .mockResolvedValueOnce(jsonResponse({ slug: second.slug }))
      .mockResolvedValueOnce(jsonResponse({ title: second }));

    render(
      <MemoryRouter initialEntries={["/random"]}>
        <RandomPage />
      </MemoryRouter>,
    );

    expect((await screen.findByTestId("picked-card")).textContent).toBe("바다 열차");
    expect(screen.queryByTestId("random-pick-history")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "다시 뽑기" }));
    expect((await screen.findByTestId("picked-card")).textContent).toBe("구름의 탑");

    const historyStrip = screen.getByTestId("random-pick-history");
    expect(historyStrip).toBeTruthy();

    const compareLink = screen.getByTestId("random-compare-recent-link");
    expect(compareLink.className).toContain("min-h-11");
    expect(compareLink.getAttribute("href")).toBe("/compare?a=cloud-tower&b=ocean-train");

    const restoreFirstBtn = screen.getByTestId("random-history-item-ocean-train");
    expect(restoreFirstBtn.className).toContain("min-h-11");
    fireEvent.click(restoreFirstBtn);
    expect(screen.getByTestId("picked-card").textContent).toBe("바다 열차");
  });
});
