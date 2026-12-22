// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CommunityCafe } from "@/shared/lib/types";

import { CafeDetailPage } from "./CafeDetailPage";
import { AUTH_MODAL_REQUEST_EVENT } from "@/shared/lib/auth-modal-intent";

const mocks = vi.hoisted(() => ({
  raw: vi.fn(),
  post: vi.fn(),
  delete: vi.fn(),
  state: {
    userId: "user-qa" as string | null,
    sessionToken: "token-qa" as string | null,
  },
}));

vi.mock("@/platform/api", () => ({
  api: { raw: mocks.raw, post: mocks.post, delete: mocks.delete },
  apiPath: (path: string) => path,
  getApiErrorMessage: async (_caught: unknown, fallback: string) => fallback,
}));
vi.mock("@/shared/lib/http-safe", () => ({
  safeParseJson: async (response: { json: () => Promise<unknown> }) => response.json(),
  resolveApiError: (_data: unknown, fallback: string) => fallback,
}));
vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
}));
vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: () => undefined,
  useMetaDescription: () => undefined,
  usePageSocialMeta: () => undefined,
}));
vi.mock("./components/fan-cafe-panel", () => ({
  FanCafePanel: () => <div data-testid="fan-cafe-panel" />,
}));
vi.mock("@/shared/components/share-page-button", () => ({
  SharePageButton: () => null,
}));

const publicCafeWithRules: CommunityCafe = {
  id: "cafe-rules-1",
  slug: "fantasy-writers",
  name: "판타지 연출 연구소",
  description: "판타지 웹툰 작화와 연출을 토론하는 공개 모임",
  genre: "판타지",
  kind: "creator",
  tags: ["연출", "배경"],
  visibility: "public",
  joinPolicy: "open",
  postingPolicy: "members",
  rules: [
    { id: "r1", title: "스포일러 말머리 필수", description: "최신화 언급 시 말머리를 달아주세요." },
    { id: "r2", title: "상호 존중", description: "비방 금지" },
    { id: "r3", title: "출처 표기", description: "참고 자료 출처 명시" },
    { id: "r4", title: "상업 스팸 금지", description: "무단 홍보 삭제" },
    { id: "r5", title: "질문 게시판 활용", description: "기술 질문은 말머리 사용" },
  ],
  status: "active",
  createdBy: "user-owner",
  ownerName: "연구소장",
  memberCount: 18,
  postCount: 42,
  createdAt: "2026-02-01T00:00:00.000Z",
  updatedAt: "2026-02-02T00:00:00.000Z",
  viewerIsMember: true,
  viewerRole: "member",
  viewerMembershipState: "member",
  viewerJoinRequestId: null,
  viewerCanViewContent: true,
  viewerCanManage: false,
  viewerCanModerate: false,
  viewerCanPost: true,
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function chooseMore(name: string) {
  fireEvent.keyDown(await screen.findByRole("button", { name: "더보기" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name }));
}

describe("CafeDetailPage discovery links, rules tools & share gating", () => {
  it("쿠키 인증 계정이 바뀌면 이전 그룹 정보를 지우고 권한을 다시 확인한다", async () => {
    const initial = { ...mocks.state };
    const view = () => <MemoryRouter initialEntries={["/community/cafes/fantasy-writers"]}>
      <Routes><Route path="/community/cafes/:slug" element={<CafeDetailPage />} /></Routes>
    </MemoryRouter>;
    try {
      mocks.state.sessionToken = null;
      mocks.raw.mockResolvedValueOnce({ status: 200, ok: true, json: async () => ({ ...publicCafeWithRules, visibility: "private" }) })
        .mockResolvedValueOnce({ status: 404, ok: false });
      const page = render(view());
      const heading = await screen.findByRole("heading", { level: 1 });
      expect(heading.textContent).toContain(publicCafeWithRules.name);
      mocks.state.userId = "other-user";
      page.rerender(view());
      expect(document.body.contains(heading)).toBe(false);
      await waitFor(() => expect(mocks.raw).toHaveBeenCalledTimes(2));
      expect(screen.queryByTestId("fan-cafe-panel")).toBeNull();
    } finally { Object.assign(mocks.state, initial); }
  });

  it("비로그인 가입 단추는 초대 주소를 떠나지 않고 로그인 창을 연다", async () => {
    const initial = { ...mocks.state };
    const requested = vi.fn();
    window.addEventListener(AUTH_MODAL_REQUEST_EVENT, requested);
    try {
      Object.assign(mocks.state, { userId: null, sessionToken: null });
      mocks.raw.mockResolvedValue({ status: 200, ok: true, json: async () => ({ ...publicCafeWithRules, viewerIsMember: false, viewerRole: null, viewerMembershipState: "none", viewerCanPost: false }) });
      render(<MemoryRouter initialEntries={["/community/cafes/fantasy-writers?invite=abc"]}>
        <Routes><Route path="/community/cafes/:slug" element={<CafeDetailPage />} /></Routes>
      </MemoryRouter>);
      fireEvent.click(await screen.findByRole("button", { name: "로그인하고 가입하기" }));
      expect(requested).toHaveBeenCalledOnce();
      expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(publicCafeWithRules.name);
    } finally {
      window.removeEventListener(AUTH_MODAL_REQUEST_EVENT, requested);
      Object.assign(mocks.state, initial);
    }
  });

  it("links genre and tags to /community/cafes filters, toggles >4 rules, and copies URL & rules summary", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    mocks.raw.mockResolvedValue({ status: 200, ok: true, json: async () => publicCafeWithRules });

    render(
      <MemoryRouter initialEntries={["/community/cafes/fantasy-writers?invite=WELCOME7"]}>
        <Routes>
          <Route path="/community/cafes/:slug" element={<CafeDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const genreLink = await screen.findByTestId("cafe-genre-filter-link");
    expect(genreLink.getAttribute("href")).toBe("/community/cafes?genre=%ED%8C%90%ED%83%80%EC%A7%80");
    expect(screen.getByTestId("cafe-tag-link-연출").getAttribute("href")).toBe(
      "/community/cafes?q=%EC%97%B0%EC%B6%9C",
    );

    expect(screen.queryByText(/5\. 질문 게시판 활용/)).toBeNull();
    fireEvent.click(screen.getByTestId("cafe-rules-toggle-btn"));
    expect(screen.getByText(/5\. 질문 게시판 활용/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("cafe-rules-copy-btn"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("[판타지 연출 연구소]");
    expect(String(writeText.mock.calls[0]?.[0])).toContain("5. 질문 게시판 활용");

    await chooseMore("커뮤니티 주소 복사");
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(String(writeText.mock.calls[1]?.[0])).toContain("/community/cafes/fantasy-writers");

    await chooseMore("초대 코드 링크 복사");
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(3));
    expect(String(writeText.mock.calls[2]?.[0])).toContain("?invite=WELCOME7");
  });

  it("hides public copy buttons when cafe is private and viewer is not moderator", async () => {
    mocks.raw.mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({ ...publicCafeWithRules, visibility: "private" as const }),
    });

    render(
      <MemoryRouter initialEntries={["/community/cafes/fantasy-writers?invite=SECRET1"]}>
        <Routes>
          <Route path="/community/cafes/:slug" element={<CafeDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { level: 1 });
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "탈퇴하기" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "커뮤니티 주소 복사" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "초대 코드 링크 복사" })).toBeNull();
  });
});
