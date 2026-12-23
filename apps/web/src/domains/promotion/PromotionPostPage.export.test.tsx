// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  PromotionComment,
  PromotionPost,
} from "@toonstudio/contracts/promotion";
import {
  buildPromotionPostSummaryCsv,
  filterPromotionComments,
} from "./promotion-post-csv";
import { PromotionPostPage } from "./PromotionPostPage";

import { useI18n } from "@/shared/lib/i18n";

const mocks = vi.hoisted(() => ({
  detail: vi.fn(),
  state: { userId: "creator-1" as string | null },
}));

vi.mock("@/platform/promotion-client", () => ({
  promotionClient: {
    detail: mocks.detail,
    save: vi.fn(),
    archive: vi.fn(),
    moderate: vi.fn(),
    report: vi.fn(),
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
  ThreadedCommentSection: ({ comments }: { comments: readonly PromotionComment[] }) => (
    <ul data-testid="promotion-comments">
      {comments.map((c) => (
        <li key={c.id}>{c.text}</li>
      ))}
    </ul>
  ),
}));

vi.mock("@/shared/components/share-dialog", () => ({
  ShareDialog: () => null,
}));

const samplePost: PromotionPost = {
  id: "promo-99",
  kind: "trailer",
  stage: "debut",
  genre: "판타지",
  title: "=신작 트레일러",
  seriesTitle: "+별빛의 연대기",
  description: "세로 스크롤 연출과 OST 트레일러입니다.",
  cover: "",
  videoUrl: "",
  readingUrl: "",
  contentWarning: "",
  tags: ["신작", "예고편"],
  rightsConfirmed: true,
  hidden: false,
  archived: false,
  saved: false,
  version: 1,
  createdAt: "2026-11-10T00:00:00.000Z",
  updatedAt: "2026-11-10T00:00:00.000Z",
  author: { id: "creator-1", name: "@별빛작가" },
};

const sampleComments: PromotionComment[] = [
  {
    id: "c-1",
    postId: "promo-99",
    parentId: null,
    text: "-연출이 정말 인상적이에요!",
    author: { id: "reader-1", name: "독자하나" },
    deleted: false,
    likes: 5,
    viewerLiked: false,
    createdAt: "2026-11-10T01:00:00.000Z",
    updatedAt: "2026-11-10T01:00:00.000Z",
  },
  {
    id: "c-2",
    postId: "promo-99",
    parentId: null,
    text: "삭제된 댓글 본문",
    author: { id: "reader-2", name: "독자둘" },
    deleted: true,
    likes: 0,
    viewerLiked: false,
    createdAt: "2026-11-10T02:00:00.000Z",
    updatedAt: "2026-11-10T02:00:00.000Z",
  },
];

describe("PromotionPostPage comment deep-link filter & public summary CSV export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    act(() => {
      useI18n.getState().setLang("ko");
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("filters non-deleted comments and neutralizes spreadsheet formulas in CSV", () => {
    expect(filterPromotionComments(sampleComments, "인상적")).toHaveLength(1);
    expect(filterPromotionComments(sampleComments, "삭제된")).toHaveLength(0);

    const csv = buildPromotionPostSummaryCsv(samplePost, sampleComments, true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'@별빛작가");
    expect(csv).toContain("'+별빛의 연대기 — =신작 트레일러");
    expect(csv).toContain("'-연출이 정말 인상적이에요!");
    expect(csv).not.toContain("삭제된 댓글 본문");

    const archivedCsv = buildPromotionPostSummaryCsv(
      { ...samplePost, archived: true },
      sampleComments,
      true,
    );
    expect(archivedCsv).not.toContain("별빛의 연대기");
  });

  it("applies ?commentQuery= deep-link filter and gates CSV export on shareable posts", async () => {
    const createObjectURL = vi.fn(() => "blob:promo-post");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    mocks.detail.mockResolvedValue({
      canManage: false,
      canModerate: false,
      post: samplePost,
      comments: sampleComments,
    });

    render(
      <MemoryRouter initialEntries={["/community/promote/promo-99?commentQuery=%EC%9D%B8%EC%83%81%EC%A0%81"]}>
        <Routes>
          <Route path="/community/promote/:id" element={<PromotionPostPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const input = await screen.findByTestId("promotion-comment-query-input");
    expect(input.className).toContain("min-h-11");
    expect(screen.getByTestId("promotion-comments").textContent).toContain("연출이 정말 인상적이에요");
    expect(screen.getByTestId("promotion-comments").textContent).not.toContain("삭제된 댓글 본문");

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const exportBtn = screen.getByRole("menuitem", { name: "소개 요약 CSV" });
    // 더보기 항목의 44px 높이는 scene.css의 .more-menu__item이 정한다.
    const sceneCss = readFileSync(`${process.cwd()}/apps/web/src/shared/components/scene/scene.css`, "utf8");
    expect(/\.more-menu__item \{[^}]*min-block-size: 2\.75rem/u.test(sceneCss)).toBe(true);
    expect(exportBtn.className).toContain("more-menu__item");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
