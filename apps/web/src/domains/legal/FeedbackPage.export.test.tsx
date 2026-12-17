// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildFeedbackBoardSearch,
  buildFeedbackPostsCsv,
  hydrateFeedbackBoardFilters,
} from "./feedback-board-csv";
import { FeedbackPage } from "./FeedbackPage";

vi.mock("./feedback/use-feedback-feed", () => ({
  useFeedbackFeed: () => ({
    items: [],
    loading: false,
    loadingMore: false,
    hasMore: false,
    error: "",
    moreError: "",
    canManage: false,
    apiReady: true,
    refresh: vi.fn(),
    loadMore: vi.fn(),
    update: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/feedback");
});

describe("FeedbackPage CSV & URL filter sync", () => {
  it("hydrates board filters and builds formula-safe UTF-8 BOM CSV", () => {
    const base = { category: "all", progress: "all", query: "", mine: false, tag: "a11y" } as const;
    const hydrated = hydrateFeedbackBoardFilters(base, "?type=bug&category=idea&progress=planned&q=브러시");
    expect(hydrated.category).toBe("idea");
    expect(hydrated.progress).toBe("planned");
    expect(hydrated.query).toBe("브러시");
    expect(buildFeedbackBoardSearch("?type=bug", hydrated)).toContain("type=bug");
    expect(buildFeedbackBoardSearch("?type=bug", hydrated)).toContain("category=idea");

    const csv = buildFeedbackPostsCsv(
      [
        {
          id: "fb-1",
          category: "bug",
          progress: "received",
          status: "open",
          title: "=CRASH()",
          text: "body",
          author: { id: "u1", name: "작성자" },
          voteCount: 3,
          viewerVoted: false,
          replyCount: 1,
          createdAt: "2026-12-01T00:00:00Z",
          answeredAt: null,
        },
      ],
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=CRASH()");
  });

  it("renders without Router and syncs category filter to URL", () => {
    window.history.replaceState(null, "", "/feedback?category=idea&q=단축키");
    render(<FeedbackPage />);

    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("단축키");
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: /필터 주소 복사/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /목록 CSV/ })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: /필터 초기화/ }));
    expect(window.location.search).toBe("");
  });
});
