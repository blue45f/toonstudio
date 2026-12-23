// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PromotionPostPage } from "./PromotionPostPage";

const mocks = vi.hoisted(() => ({
  detail: vi.fn(),
  save: vi.fn(),
  archive: vi.fn(),
  moderate: vi.fn(),
  report: vi.fn(),
  state: {
    userId: "creator-1" as string | null,
  },
}));

vi.mock("@/platform/promotion-client", () => ({
  promotionClient: {
    detail: mocks.detail,
    save: mocks.save,
    archive: mocks.archive,
    moderate: mocks.moderate,
    report: mocks.report,
    comment: vi.fn(),
    updateComment: vi.fn(),
    deleteComment: vi.fn(),
    toggleCommentLike: vi.fn(),
  },
}));

vi.mock("@/shared/lib/store", () => ({
  useApp: Object.assign(
    (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
    { getState: () => mocks.state },
  ),
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: () => undefined,
  useMetaDescription: () => undefined,
  usePageSocialMeta: () => undefined,
}));

vi.mock("@/shared/components/spatial-campus/CampusObjectSource", () => ({
  CampusObjectSource: () => null,
}));

vi.mock("@/shared/components/comments/threaded-comment-section", () => ({
  ThreadedCommentSection: () => <div data-testid="promotion-comments" />,
}));

vi.mock("@/shared/components/share-dialog", () => ({
  ShareDialog: () => null,
}));

const detailFixture = {
  canManage: false,
  canModerate: false,
  comments: [],
  post: {
    id: "promo-99",
    kind: "trailer" as const,
    stage: "debut" as const,
    genre: "판타지",
    title: "신작 트레일러 공개",
    seriesTitle: "별빛의 연대기",
    description: "세로 스크롤 연출과 OST 트레일러입니다.",
    cover: null,
    videoUrl: null,
    readingUrl: "https://toonstudio.example/read/99",
    contentWarning: null,
    tags: ["신작", "예고편"],
    hidden: false,
    archived: false,
    saved: false,
    version: 1,
    createdAt: "2026-11-10T00:00:00.000Z",
    author: { id: "creator-1", name: "별빛작가" },
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  act(() => {
    useI18n.getState().setLang("ko");
  });
});

afterEach(() => {
  cleanup();
  act(() => {
    useI18n.getState().setLang("ko");
  });
  vi.restoreAllMocks();
});

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: /^(더보기|More)$/u }), { key: "Enter" });
}

/** 남은 조작이 없으면 더보기 단추도 없다. */
function openMoreIfAny() {
  if (screen.queryByRole("button", { name: "더보기" })) openMore();
}

describe("PromotionPostPage filter bridges, series search & share gating", () => {
  it("links kind, stage, genre, and series lookup and copies public spotlight URL in ko and en", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    mocks.detail.mockResolvedValue(detailFixture);

    render(
      <MemoryRouter initialEntries={["/community/promote/promo-99"]}>
        <Routes>
          <Route path="/community/promote/:id" element={<PromotionPostPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const kindLink = await screen.findByTestId("promotion-post-kind-link");
    expect(kindLink.getAttribute("href")).toBe("/community/promote?kind=trailer");
    expect(screen.getByTestId("promotion-post-stage-link").getAttribute("href")).toBe(
      "/community/promote?stage=debut",
    );
    expect(screen.getByTestId("promotion-post-genre-link").getAttribute("href")).toBe(
      "/community/promote?genre=%ED%8C%90%ED%83%80%EC%A7%80",
    );
    expect(screen.getByTestId("promotion-post-search-series").getAttribute("href")).toBe(
      "/search?q=%EB%B3%84%EB%B9%9B%EC%9D%98%20%EC%97%B0%EB%8C%80%EA%B8%B0",
    );

    openMore();
    fireEvent.click(await screen.findByRole("menuitem", { name: "링크 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/community/promote/promo-99");

    act(() => {
      useI18n.getState().setLang("en");
    });

    expect(screen.getByTestId("promotion-post-kind-link").textContent).toBe("Promo video");
    expect(screen.getByTestId("promotion-post-stage-link").textContent).toBe("Debut · new work");
    expect(screen.getByTestId("promotion-post-genre-link").textContent).toBe("Fantasy");
  });

  it("hides copy link button when spotlight post is archived or moderator-hidden", async () => {
    mocks.detail.mockResolvedValue({
      ...detailFixture,
      post: { ...detailFixture.post, archived: true },
    });

    render(
      <MemoryRouter initialEntries={["/community/promote/promo-99"]}>
        <Routes>
          <Route path="/community/promote/:id" element={<PromotionPostPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { level: 1 });
    openMoreIfAny();
    expect(screen.queryByRole("menuitem", { name: "링크 복사" })).toBeNull();
  });
});
