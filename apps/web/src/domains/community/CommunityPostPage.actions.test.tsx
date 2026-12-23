// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommunityPostPage } from "./CommunityPostPage";

const mocks = vi.hoisted(() => ({
  delete: vi.fn(),
  shareable: true,
  state: {
    userId: "author-1" as string | null,
    sessionToken: "tok-1" as string | null,
  },
}));

const postFixture = {
  id: "post-42",
  scope: "title" as const,
  targetId: "moon-knight",
  targetLabel: "달의 기사",
  kind: "talk" as const,
  title: "3화 연출 복선 정리",
  text: "장면 구도 해설입니다.",
  tags: ["연출해석", "배경"],
  images: [],
  author: { id: "author-1", name: "독자", avatar: "oklch(0.6 0.1 200)" },
  createdAt: "2026-10-01T00:00:00.000Z",
  replyCount: 5,
  replies: [],
};

vi.mock("./use-community-resource", () => ({
  useCommunityResource: () => ({
    data: postFixture,
    loading: false,
    error: null,
    notFound: false,
    reload: vi.fn(),
  }),
}));

vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
}));

vi.mock("@/platform/api", () => ({
  api: { delete: mocks.delete },
}));

vi.mock("./components/fan-cafe-panel", () => ({
  FanPostImages: () => null,
  FanPostReplySection: () => <div data-testid="reply-section" />,
}));

vi.mock("./components/post-report-form", () => ({
  PostReportForm: () => null,
}));

vi.mock("@/shared/components/share-page-button", () => ({
  SharePageButton: () => null,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  translateCurrentStaticSourceText: (_domain: string, _lang: string, text: string) => text,
  useBilingual: () => (ko: string) => ko,
}));

vi.mock("@/shared/lib/public-share-policy", () => ({
  canShareCommunityPost: () => mocks.shareable,
  compactPublicShareDescription: (_value: unknown, fallback: string) => fallback,
}));

async function chooseMore(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.shareable = true;
  mocks.state.userId = "author-1";
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CommunityPostPage modal delete confirmation, tag search links & jump to replies", () => {
  it("opens accessible delete confirmation dialog instead of native confirm and preserves 2 board links", async () => {
    mocks.delete.mockResolvedValue({});
    render(
      <MemoryRouter initialEntries={["/community/post/post-42"]}>
        <Routes>
          <Route path="/community/post/:id" element={<CommunityPostPage />} />
          <Route path="*" element={<div data-testid="board-destination" />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getAllByRole("link", { name: "작품 · 달의 기사" })).toHaveLength(2);
    expect(screen.getByTestId("community-post-tag-연출해석").getAttribute("href")).toBe(
      "/search?q=%EC%97%B0%EC%B6%9C%ED%95%B4%EC%84%9D",
    );

    await chooseMore("글 삭제");
    const dialog = await screen.findByTestId("community-post-delete-dialog");
    expect(within(dialog).getByText("이 글을 삭제할까요?")).toBeTruthy();
    expect(mocks.delete).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(screen.queryByTestId("community-post-delete-dialog")).toBeNull();
    expect(mocks.delete).not.toHaveBeenCalled();

    await chooseMore("글 삭제");
    fireEvent.click(await screen.findByTestId("community-post-confirm-delete"));
    await waitFor(() => expect(mocks.delete).toHaveBeenCalledWith("/community/posts/post-42", expect.anything()));
  });

  it("copies shareable URL and jumps to replies section cleanly", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;

    render(
      <MemoryRouter initialEntries={["/community/post/post-42"]}>
        <Routes>
          <Route path="/community/post/:id" element={<CommunityPostPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await chooseMore("글 주소 복사");
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/community/post/post-42");

    fireEvent.click(screen.getByRole("button", { name: "답하기" }));
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });
});
